"""Record PCM from Yaku or play a short WAV through its ESP32."""

import argparse
from contextlib import nullcontext
from math import pi, sin, sqrt
import struct
import sys
import time
import wave
from pathlib import Path

from test_gota_states import GotaConnection, ProtocolError, discover_port, serial

RATE = 16000
RECORD_BYTES = RATE * 5 * 2
MAX_PLAY_FRAMES = RATE * 10


def read_wav(path):
    with wave.open(str(path), "rb") as wav:
        if (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) != (1, 2, RATE):
            raise ValueError("El WAV debe ser PCM mono de 16 bits a 16000 Hz.")
        frames = wav.getnframes()
        if not 1 <= frames <= MAX_PLAY_FRAMES:
            raise ValueError("El WAV debe contener entre una muestra y 10 segundos.")
        data = wav.readframes(frames)
        if len(data) != frames * 2:
            raise ValueError("WAV truncado.")
        return data


def save_wav(path, data):
    with wave.open(str(path), "wb") as wav:
        wav.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        wav.writeframes(data)


def tone():
    samples = bytearray()
    for segment, frequency in enumerate((440, 660, 880)):
        if segment:
            samples.extend(bytes(RATE // 4 * 2))
        frames = RATE // 3
        fade = RATE // 50
        for index in range(frames):
            envelope = min(index / fade, (frames - index - 1) / fade, 1.0)
            samples.extend(struct.pack("<h", int(10000 * envelope * sin(2*pi*frequency*index/RATE))))
    return bytes(samples)


def expect(connection, expected, timeout=5):
    line = connection.read_line(time.monotonic() + timeout)
    if line != expected.encode("ascii"):
        raise ProtocolError(f"Esperaba {expected!r}, recibido {line!r}.")
    print(expected, flush=True)


def record(connection, *, thinking=False):
    connection.send("AUDIO RECORD THINKING" if thinking else "AUDIO RECORD")
    expect(connection, "OK AUDIO RECORDING")
    expect(connection, f"OK AUDIO RECORD {RECORD_BYTES}", timeout=8)
    deadline = time.monotonic() + 25
    data = bytearray()
    while len(data) < RECORD_BYTES and time.monotonic() < deadline:
        data.extend(connection.serial.read(min(4096, RECORD_BYTES - len(data))))
    if len(data) != RECORD_BYTES:
        raise ProtocolError(f"Grabación incompleta: {len(data)}/{RECORD_BYTES} bytes.")
    expect(connection, "OK AUDIO DONE")
    return data


def play(connection, data, *, lips=False, on_play=None):
    started = time.perf_counter()
    with (connection.writer if getattr(connection, "hud", False) is True else nullcontext()):
        connection.send(f"AUDIO {'LIPS' if lips else 'PLAY'} {len(data)}")
        expect(connection, f"OK AUDIO RECEIVE {len(data)}")
        for offset in range(0, len(data), 4096):
            chunk = data[offset:offset + 4096]
            if connection.serial.write(chunk) != len(chunk):
                raise ProtocolError("Escritura PCM incompleta.")
        expect(connection, "OK AUDIO PLAYING")
    if on_play is not None:
        on_play()
    playing = time.perf_counter()
    expect(connection, "OK AUDIO DONE", timeout=len(data)/(2*RATE) + 5)
    return playing - started, time.perf_counter() - playing


def wait_idle(connection):
    # The HMI consumes the IDLE assignment on its next timer tick.
    deadline = time.monotonic() + 1.5
    while time.monotonic() < deadline:
        connection.send("STATUS")
        line = connection.read_line(deadline)
        if line == b"OK STATUS IDLE CONFIRMED":
            print("STATUS -> OK STATUS IDLE CONFIRMED", flush=True)
            return
        if line not in (b"OK STATUS SPEAKING CONFIRMED", b"OK STATUS LISTENING CONFIRMED"):
            raise ProtocolError(f"No se pudo comprobar el regreso a IDLE: {line!r}.")
        time.sleep(0.1)
    raise ProtocolError("La Nextion no regresó a IDLE a tiempo.")


def report_levels(data):
    samples = tuple(value for (value,) in struct.iter_unpack("<h", data))
    peak = max(map(abs, samples))
    rms = sqrt(sum(value * value for value in samples) / len(samples))
    clipped = sum(value in (-32768, 32767) for value in samples)
    print(f"{len(samples)} muestras, pico {peak}, RMS {rms:.1f}, saturadas {clipped}.", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", help="Puerto CH343, por ejemplo COM8")
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("tone", help="Reproduce tres tonos a bajo volumen")
    commands.add_parser("record").add_argument("output", type=Path)
    commands.add_parser("play").add_argument("input", type=Path)
    args = parser.parse_args()
    try:
        if args.action == "record" and args.output.exists():
            raise ValueError(f"El archivo ya existe: {args.output}")
        pcm = read_wav(args.input) if args.action == "play" else tone() if args.action == "tone" else None
        port = serial.Serial(baudrate=115200, timeout=0.1, write_timeout=2)
        port.dtr = False
        port.rts = False
        port.port = args.port or discover_port()
        with port:
            connection = GotaConnection(port)
            connection.wait_ready()
            if args.action == "record":
                pcm = record(connection)
                save_wav(args.output, pcm)
                report_levels(pcm)
                print(f"WAV guardado: {args.output}")
            else:
                play(connection, pcm)
            wait_idle(connection)
    except (OSError, ValueError, EOFError, wave.Error, serial.SerialException, ProtocolError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("Prueba interrumpida.", file=sys.stderr)
        return 130
    return 0


if __name__ == "__main__":
    sys.exit(main())
