import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import numpy as np

with patch.object(sys, "path", [str(Path(__file__).resolve().parents[1] / "python"), *sys.path]):
    from yaku_acoustics import input_filter, metrics, pcm16, rms, samples
    from yaku_music import BLOCK, MusicCommand, Player, blocks, music_intent, songs


class MusicTest(unittest.TestCase):
    def test_natural_music_commands_and_volume_scope(self):
        for phrase, action in {
            "Pon música": "play",
            "Pon música navideña": "christmas",
            "Hola Yacu, ¿puedes poner música de Navidad, por favor?": "christmas",
            "Ponme música navideña, Yaku": "christmas",
            "Siguiente canción": "next",
            "Detén la música": "stop",
            "Sube el volumen": "louder",
            "Baja el volumen": "quieter",
        }.items():
            with self.subTest(phrase=phrase):
                self.assertEqual(music_intent(phrase, music_volume=True), MusicCommand(action))
        self.assertIsNone(music_intent("¿Qué es la música navideña?"))
        self.assertIsNone(music_intent("Sube el volumen"))

    def test_catalog_and_bounded_blocks(self):
        self.assertGreaterEqual(len(songs()), 6)
        self.assertEqual(music_intent("Yaku, pon Jingle Bells"), MusicCommand("title", "jingle bells"))
        with self.subTest("all bundled tracks"):
            for track in songs():
                pcm = next(blocks(track))
                self.assertEqual(len(pcm), BLOCK)
                self.assertLessEqual(metrics(pcm)["peak_dbfs"], -3.09)

    def test_device_pause_preserves_next_block(self):
        player, link = Player(), Mock()
        player.audio = iter([bytes(BLOCK), b"\x01\0" * (BLOCK // 2)])
        link.serial.write = Mock(side_effect=len)
        link.read_line.side_effect = [b"BLOCK", b"OK MUSIC PAUSED", b"BLOCK", b"BLOCK", b"OK MUSIC DONE"]
        self.assertEqual(player.transfer(link, False)[0], "paused")
        self.assertEqual(player.transfer(link, False)[0], "eof")
        self.assertEqual([len(call.args[0]) for call in link.serial.write.call_args_list],
                         [BLOCK + 1, BLOCK + 1, 1])

    def test_festive_firmware_resumes_saved_visual_position(self):
        player, link = Player(), Mock()
        player.queue = [Path("Jingle Bells.wav")]
        player.audio = iter([bytes(BLOCK), bytes(BLOCK)])
        player.festive_ms = 19_984
        link.hud = True
        link.festive_music = None
        link.request.side_effect = [b"OK MUSIC FESTIVE"] + [None] * 4
        link.serial.write = Mock(side_effect=len)
        link.read_line.side_effect = [b"BLOCK", b"OK MUSIC PAUSED", b"BLOCK", b"OK MUSIC PAUSED"]
        self.assertEqual(player.transfer(link, False)[0], "paused")
        self.assertEqual(player.festive_ms, 20_016)
        self.assertEqual(player.transfer(link, False)[0], "paused")
        self.assertEqual([call.args[0] for call in link.request.call_args_list], [
            "MUSIC CAPS", "AUDIO MUSIC X 19984", "STATE LISTENING",
            "AUDIO MUSIC X 20016", "STATE LISTENING",
        ])

    def test_outdoor_filter_rejects_rumble_and_preserves_speech_band(self):
        t = np.arange(16000) / 16000
        rumble = pcm16(.05 * np.sin(2 * np.pi * 50*t))
        voice_band = pcm16(.05 * np.sin(2 * np.pi * 1400*t))
        self.assertLess(rms(samples(input_filter(rumble, "exterior"))), .2*rms(samples(rumble)))
        self.assertGreater(rms(samples(input_filter(voice_band, "exterior"))), .6*rms(samples(voice_band)))
