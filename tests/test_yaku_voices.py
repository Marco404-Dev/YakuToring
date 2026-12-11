import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

with patch.object(sys, "path", [str(Path(__file__).resolve().parents[1] / "python"), *sys.path]):
    import gota_voice
    from voice_engines import EdgeWithPiper, voice_engine


class VoiceTest(unittest.TestCase):
    def test_offline_confirmation_is_not_cached_under_edge_voice(self):
        edge, piper, link = Mock(), Mock(), Mock()
        edge.synthesize.side_effect = [TimeoutError(), b"edge"]
        piper.synthesize.return_value = b"piper"
        engine = EdgeWithPiper(edge, piper, "Laura")
        args = SimpleNamespace(speed=1, volume=.7)
        with (
            patch.object(gota_voice, "SPEECH_CACHE", gota_voice.OrderedDict()),
            patch.object(gota_voice, "condition", side_effect=lambda pcm, *_: pcm),
            patch.object(gota_voice, "play", return_value=(0, 0)) as play,
            patch.object(gota_voice, "wait_idle"),
            patch("voice_engines.time.monotonic", side_effect=[10, 11, 12, 42]),
        ):
            for _ in range(4):
                gota_voice.play_reply(link, engine, "Hola", args, "confirmación")
        self.assertEqual([call.args[1] for call in play.call_args_list],
                         [b"piper", b"piper", b"edge", b"edge"])
        self.assertEqual(edge.synthesize.call_count, 2)

    def test_piper_reports_native_pitch_limitation(self):
        with self.assertRaisesRegex(ValueError, "tono 0"):
            voice_engine("es_MX-laura-high", pitch=5)
