"""Regression checks for Studio's validated preferences and bounded command exchange."""
from pathlib import Path
import tempfile
import sys
import os
import unittest
from unittest.mock import patch

with patch.object(sys, "path", [str(Path(__file__).resolve().parents[1] / "python"), *sys.path]):
    import yaku_studio
    import yaku_studio_ipc


class StudioTest(unittest.TestCase):
    def test_configuration_rejects_untrusted_fields_and_invalid_modes(self):
        for values in ({"usb_serial": "replacement"}, {"audio_output": "network"},
                       {"volume": 1.1}, {"autonomous": 1}, {"llm_model": "tag:cloud"},
                       {"activity_filter": ["unknown"]}):
            with self.subTest(values=values), self.assertRaises(ValueError):
                yaku_studio.settings(values)
        values = {"audio_output": "both", "wake_sensitivity": .55, "activity_filter": ["atenta"]}
        self.assertEqual(yaku_studio.settings(values), values)

    def test_ipc_receipt_survives_isolated_publish_and_is_consumed_once(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(yaku_studio_ipc, "IPC", Path(folder)):
            token = yaku_studio_ipc.enqueue({"action": "visual", "visual": 60})
            self.assertIsNone(yaku_studio_ipc.result(token))
            command = yaku_studio_ipc.take()
            self.assertEqual(command["visual"], 60)
            yaku_studio_ipc.cancel(token)
            self.assertTrue(yaku_studio_ipc.cancelled(command))
            yaku_studio_ipc.complete(command, confirmed=True)
            self.assertEqual(yaku_studio_ipc.result(token), {"confirmed": True})
            self.assertFalse(yaku_studio_ipc.cancelled(command))
            self.assertIsNone(yaku_studio_ipc.result(token))

    def test_playlists_only_accept_library_titles(self):
        self.assertEqual(yaku_studio.StudioHandler._tracks(["Noche de paz"]), ["Noche de paz"])
        with self.assertRaises(ValueError):
            yaku_studio.StudioHandler._tracks(["../../outside.wav"])

    def test_history_is_chronological_and_scoped_to_agent(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(
                yaku_studio_ipc, "CHAT", Path(folder) / "chat.json"):
            yaku_studio_ipc.chat_event("mic", "¡Hola, Yacu!", activation=True)
            yaku_studio_ipc.chat_event("spoken", "¡Hola! ¿Qué necesitas?")
            yaku_studio_ipc.chat_event("web", "Pon música navideña")
            events = yaku_studio_ipc.chat_history(os.getpid())
            self.assertEqual([event["kind"] for event in events], ["mic", "spoken", "web"])
            self.assertEqual(len({event["id"] for event in events}), 3)
            self.assertEqual(yaku_studio_ipc.chat_history(os.getpid() + 1), [])
            yaku_studio_ipc.clear_chat()
            self.assertEqual(yaku_studio_ipc.chat_history(os.getpid()), [])
