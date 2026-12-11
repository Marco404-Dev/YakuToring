import importlib.util
import re
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("gota", ROOT / "python" / "test_gota_states.py")
gota = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gota)


class FakeSerial:
    def __init__(self, reply=b""):
        self.reply = iter(bytes([value]) for value in reply)
        self.writes = []

    def read(self, size):
        return next(self.reply, b"")

    def write(self, data):
        self.writes.append(data)
        return len(data)


class ControllerTest(unittest.TestCase):
    def test_firmware_and_demo_match_installed_hmi(self):
        firmware = (ROOT / "firmware/GotaController/GotaController.ino").read_text()
        mapping = firmware.split("states[] = {", 1)[1].split("};", 1)[0]
        self.assertEqual(dict(zip(re.findall(r'"([A-Z]+)"', mapping), range(9))), gota.STATES)
        self.assertEqual(set(gota.DEMO), set(gota.STATES))
        self.assertEqual(gota.DEMO[0], gota.DEMO[-1])

    def test_ready_and_exact_confirmation(self):
        port = FakeSerial(b"boot log\r\nREADY\r\nOK STATE LISTENING CONFIRMED\r\n")
        connection = gota.GotaConnection(port)
        connection.wait_ready()
        connection.request("STATE LISTENING", {b"OK STATE LISTENING CONFIRMED"})
        self.assertEqual(port.writes, [b"STATE LISTENING\n"])

    def test_reports_timeout_invalid_response_and_reset(self):
        for reply, detail in [(b"", "Tiempo"), (b"ERR NEXTION_TIMEOUT SENT IDLE\r\n", "SENT"),
                              (b"READY\r\n", "Posible reinicio")]:
            with self.subTest(reply=reply):
                gota_connection = gota.GotaConnection(FakeSerial(reply))
                with patch.object(gota.time, "monotonic", side_effect=(i / 100 for i in range(400))):
                    with self.assertRaisesRegex(gota.ProtocolError, detail):
                        gota_connection.request("STATE IDLE", {b"OK STATE IDLE CONFIRMED"})

    def test_rejects_short_write(self):
        port = FakeSerial()
        port.write = lambda data: 1
        with self.assertRaisesRegex(gota.ProtocolError, "Escritura incompleta"):
            gota.GotaConnection(port).send("PING")

    def test_discovery_requires_unique_ch343(self):
        bridge = SimpleNamespace(device="COM8", vid=0x1A86, pid=0x55D3)
        with patch.object(gota.list_ports, "comports", return_value=[bridge]):
            self.assertEqual(gota.discover_port(), "COM8")
        with patch.object(gota.list_ports, "comports", return_value=[bridge, bridge]):
            with self.assertRaisesRegex(gota.ProtocolError, "único CH343"):
                gota.discover_port()
