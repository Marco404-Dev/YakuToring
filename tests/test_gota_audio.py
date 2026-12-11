import io
import sys
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

PYTHON_DIR = Path(__file__).resolve().parents[1] / "python"
with patch.object(sys, "path", [str(PYTHON_DIR), *sys.path]):
    import gota_audio as audio


class AudioTest(unittest.TestCase):
    def test_tone_round_trips_as_pcm(self):
        data = audio.tone()
        self.assertEqual(len(data), 2 * (3 * (audio.RATE // 3) + 2 * (audio.RATE // 4)))
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "tone.wav"
            audio.save_wav(path, data)
            self.assertEqual(audio.read_wav(path), data)
            with wave.open(str(path), "rb") as wav:
                self.assertEqual((wav.getframerate(), wav.getsampwidth(), wav.getnchannels()),
                                 (16000, 2, 1))

    def test_record_payload_can_contain_control_text_and_newlines(self):
        payload = (b"\nOK AUDIO DONE\r\n\xff\x00" * audio.RECORD_BYTES)[:audio.RECORD_BYTES]
        replies = (b"OK AUDIO RECORDING\r\nOK AUDIO RECORD 160000\r\n" +
                   payload + b"OK AUDIO DONE\r\n")
        port = io.BytesIO(replies)
        port.write = lambda data: len(data)
        self.assertEqual(audio.record(audio.GotaConnection(port)), payload)

    def test_play_sends_raw_pcm_after_ready(self):
        replies = b"OK AUDIO RECEIVE 6\r\nOK AUDIO PLAYING\r\nOK AUDIO DONE\r\n"
        port = io.BytesIO(replies)
        writes = []
        port.write = lambda data: (writes.append(data), len(data))[1]
        pcm = b"\x00\n\xff\x00\x00\x80"
        audio.play(audio.GotaConnection(port), pcm)
        self.assertEqual(writes, [b"AUDIO PLAY 6\n", pcm])

    def test_idle_can_take_an_extra_nextion_tick(self):
        port = io.BytesIO(b"OK STATUS SPEAKING CONFIRMED\r\nOK STATUS IDLE CONFIRMED\r\n")
        writes = []
        port.write = lambda data: (writes.append(data), len(data))[1]
        with patch.object(audio.time, "sleep"):
            audio.wait_idle(audio.GotaConnection(port))
        self.assertEqual(writes, [b"STATUS\n", b"STATUS\n"])
