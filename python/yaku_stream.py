"""Bounded serial PCM receiver and stateful Silero segmentation."""

from collections import deque
from math import ceil
from queue import Empty, Full, Queue
import struct
from threading import Lock, Thread
import time
import zlib

from gota_audio import expect
from test_gota_states import ProtocolError
from yaku_panel import ANIMATIONS

FRAME_SAMPLES = 512
FRAME_SECONDS = FRAME_SAMPLES / 16000
VISUAL_IDS = {"IDLE": 1, "THINKING": 3, "HAPPY": 5, "SLEEP": 8} | ANIMATIONS
ACKNOWLEDGEMENTS = frozenset(bytes([value]) for value in b"13589ABC!")


class AudioStream:
    def __init__(self, link):
        self.link = link
        self.queue = Queue(maxsize=512)
        self.sequence = 0
        self.error = None
        self.ended = False
        self.stopping = False
        self.touched = False
        self.touch_point = None
        self.confirmation = None
        self.write_lock = Lock()
        self.reader = Thread(target=self._receive, daemon=True)

    def __enter__(self):
        self.link.send("AUDIO STREAM")
        expect(self.link, "OK STREAM 16000 512")
        self.reader.start()
        return self

    def _read(self, length):
        data = bytearray()
        deadline = time.monotonic() + 1.5
        while len(data) < length and time.monotonic() < deadline:
            data.extend(self.link.serial.read(length - len(data)))
        if len(data) != length:
            raise ProtocolError("Trama de audio incompleta.")
        return bytes(data)

    def _receive(self):
        last_keepalive = 0
        try:
            while True:
                if time.monotonic() - last_keepalive >= 0.5:
                    with self.write_lock:
                        if not self.stopping:
                            self._write(b"K")
                    last_keepalive = time.monotonic()
                magic, sequence = struct.unpack("<4sI", self._read(8))
                if sequence != self.sequence:
                    raise ProtocolError(f"Salto de tramas: esperaba {self.sequence}, llegó {sequence}.")
                if magic == b"YEND":
                    self.ended = True
                    code, = struct.unpack("<I", self._read(4))
                    if code:
                        raise ProtocolError(f"El ESP32 cerró el flujo de audio con código {code}.")
                    return
                coordinates = magic[:3] == b"YXY"
                acknowledgement = magic[3:] if magic[:3] in {b"YAC", b"YAT", b"YXY"} else None
                if not (magic in (b"YPCM", b"YTCH") or acknowledgement in ACKNOWLEDGEMENTS or
                        (coordinates and acknowledgement == b"0")):
                    raise ProtocolError("Cabecera de audio inválida.")
                pcm = self._read(FRAME_SAMPLES * 2)
                location = self._read(4) if coordinates else b""
                crc, = struct.unpack("<I", self._read(4))
                checksum_header = struct.pack("<I", sequence)
                if magic != b"YPCM":
                    checksum_header = magic + checksum_header
                if crc != zlib.crc32(location, zlib.crc32(pcm, zlib.crc32(checksum_header))):
                    raise ProtocolError(f"CRC incorrecto en trama {sequence}.")
                self.sequence = (self.sequence + 1) & 0xffffffff
                if not self.stopping:
                    self.queue.put_nowait((pcm, coordinates or magic == b"YTCH" or magic[:3] == b"YAT",
                                           acknowledgement, struct.unpack("<HH", location) if location else None))
        except Full:
            self.error = ProtocolError("Python no procesó audio a tiempo y llenó su búfer.")
        except (OSError, ProtocolError) as exc:
            self.error = exc

    def _command(self, command):
        with self.write_lock:
            self._write(command)

    def _write(self, command):
        if self.link.serial.write(command) != len(command):
            raise ProtocolError("Orden de control de audio incompleta.")

    def next(self):
        if self.error:
            raise self.error
        try:
            pcm, self.touched, self.confirmation, self.touch_point = self.queue.get(timeout=2)
            return pcm
        except Empty as exc:
            raise self.error or ProtocolError("No llegan muestras del ESP32.") from exc

    def listening(self):
        self._command(b"L")

    def idle(self):
        self._command(b"I")

    def face(self, state, *, confirm=False):
        wire = bytes([(ord("a") - 1 if confirm else ord("0")) + VISUAL_IDS[state]])
        self._command(wire)
        return wire

    def __exit__(self, exc_type, *_):
        self.stopping = True
        try:
            if not self.ended and self.error is None:
                self._command(b"Q")
        except (OSError, ProtocolError):
            if exc_type is None:
                raise
        finally:
            self.reader.join(2)
        if exc_type is not None:
            return
        if self.error:
            raise self.error
        if not self.ended or self.reader.is_alive():
            # Discard bytes from the aborted stream before restoring text mode.
            time.sleep(0.25)
            self.link.serial.reset_input_buffer()
            raise ProtocolError("El ESP32 no confirmó el fin del flujo.")


class Silero:
    def __init__(self):
        import numpy as np
        from faster_whisper.vad import get_vad_model

        self.np = np
        self.session = get_vad_model().session
        self.hidden = np.zeros((1, 1, 128), dtype=np.float32)
        self.cell = np.zeros_like(self.hidden)
        self.context = np.zeros(64, dtype=np.float32)

    def probability(self, pcm):
        np = self.np
        samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
        batch = np.concatenate((self.context, samples))[None, :]
        result, self.hidden, self.cell = self.session.run(
            None, {"input": batch, "h": self.hidden, "c": self.cell})
        self.context = samples[-64:]
        return float(result.item())


class Segmenter:
    def __init__(self, threshold, silence_ms, max_seconds, *, pre_roll=10, onset=3, minimum=8):
        self.threshold = threshold
        self.pause_frames = ceil(silence_ms / (1000 * FRAME_SECONDS))
        self.limit_frames = ceil(max_seconds / FRAME_SECONDS)
        self.pre_roll = deque(maxlen=pre_roll)
        self.onset = onset
        self.minimum = minimum
        self.active = []
        self.consecutive = 0
        self.silent = 0
        self.voiced_frames = 0

    def feed(self, pcm, probability):
        threshold = self.threshold - 0.12 if self.active else self.threshold
        voiced = probability >= threshold
        if not self.active:
            self.pre_roll.append(pcm)
            self.consecutive = self.consecutive + 1 if voiced else 0
            if self.consecutive == self.onset:
                self.active = list(self.pre_roll)
                self.voiced_frames = self.consecutive
                self.pre_roll.clear()
            return None
        self.active.append(pcm)
        self.voiced_frames += voiced
        self.silent = 0 if voiced else self.silent + 1
        if self.silent < self.pause_frames and len(self.active) < self.limit_frames:
            return None
        # Keep 160 ms of trailing context and ignore isolated bursts.
        end = len(self.active) - max(0, self.silent - 5)
        result = b"".join(self.active[:end]) if self.voiced_frames >= self.minimum else b""
        self.active.clear()
        self.consecutive = self.silent = self.voiced_frames = 0
        return result
