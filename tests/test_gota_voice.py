import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

PYTHON_DIR = Path(__file__).resolve().parents[1] / "python"
with patch.object(sys, "path", [str(PYTHON_DIR), *sys.path]):
    import gota_voice as voice
    from voice_engines import NoSpeech, Recognizer


class VoiceTest(unittest.TestCase):
    def test_greeting_is_predefined(self):
        self.assertEqual(voice.reply_for("¡Hola Gota! ¿Cómo estás?"), voice.GREETING)
        self.assertIn("no puedo consultar", voice.reply_for("Dame el pH del agua"))

    def test_recording_finishes_before_speaker_starts(self):
        trace = []
        link = Mock()
        recognizer = Mock()
        recognizer.transcribe.side_effect = lambda pcm: (trace.append("stt") or "hola", 0.2)
        with (
            patch("builtins.input", return_value=""),
            patch.object(voice, "set_state", side_effect=lambda link, state: trace.append(state)),
            patch.object(voice, "record", side_effect=lambda *a, **k: trace.append("mic") or b"\x01\x00"),
            patch.object(voice, "play_reply", side_effect=lambda *a: trace.append("speaker")),
        ):
            voice.conversation(link, recognizer, Mock(), SimpleNamespace(once=True))
        self.assertEqual(trace, ["IDLE", "mic", "THINKING", "stt", "speaker"])

    def test_rejects_silence_before_invoking_model(self):
        recognizer = Recognizer.__new__(Recognizer)
        recognizer.model = Mock()
        with self.assertRaises(NoSpeech):
            recognizer.transcribe(bytes(160000))
        recognizer.model.transcribe.assert_not_called()

    def test_rejects_vad_noise_without_inventing_text(self):
        recognizer = Recognizer.__new__(Recognizer)
        segment = SimpleNamespace(text="frase dudosa", no_speech_prob=0.05, avg_logprob=-2)
        recognizer.model = Mock()
        recognizer.model.transcribe.return_value = iter([segment]), SimpleNamespace(duration_after_vad=1)
        with self.assertRaises(NoSpeech):
            recognizer.transcribe(b"\x00\x02" * 80000)
        self.assertTrue(recognizer.model.transcribe.call_args.kwargs["vad_filter"])
        self.assertEqual(recognizer.model.transcribe.call_args.kwargs["language"], "es")
