import sys
import unittest
from contextlib import contextmanager
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

with patch.object(sys, "path", [str(Path(__file__).resolve().parents[1] / "python"), *sys.path]):
    import gota_link
    import yaku_listen
    from test_gota_states import ProtocolError


def device(port, serial, vid=0x1A86):
    return SimpleNamespace(device=port, serial_number=serial, vid=vid, pid=0x55D3)


class ReconnectTest(unittest.TestCase):
    def test_locked_tray_status_does_not_abort_reconnect(self):
        with (patch.object(yaku_listen, "write_state", side_effect=PermissionError("locked")),
              patch.object(yaku_listen, "behavior_log") as log):
            yaku_listen.desktop_state("reconectando")
        log.assert_called_once()

    def test_hello_can_recover_a_powered_esp32_at_streaming_baud(self):
        link = Mock()
        link.serial.write.side_effect = len
        link.read_line.side_effect = [b"READY"]
        times = iter([0, 1, 1, 1.1])
        with patch.object(gota_link.time, "monotonic", side_effect=lambda: next(times)):
            gota_link.recover_ready(link)
        self.assertEqual(link.serial.baudrate, 921600)
        self.assertEqual(link.serial.reset_input_buffer.call_count, 2)

    def test_downtimes_keep_identity_and_release_old_handle(self):
        for duration in (5, 15, 60):
            with self.subTest(duration=duration):
                clock = [0.]
                opened, closed, failures = [], [], []
                target = gota_link.DeviceIdentity("COM8")
                original = device("COM8", "target")
                returned = device("COM12", "TARGET")
                foreign = device("COM8", "foreign")

                def ports():
                    if not closed:
                        return [original]
                    return [foreign, returned] if clock[0] >= duration else [foreign]

                @contextmanager
                def open_fake(port, *, recover):
                    self.assertTrue(recover)
                    self.assertEqual(opened, closed)
                    opened.append(port)
                    try:
                        yield port
                    finally:
                        closed.append(port)

                def use_link(port):
                    if port == "COM8":
                        raise OSError("USB retirado")

                def sleep(seconds):
                    clock[0] += seconds

                with (patch.object(gota_link.list_ports, "comports", side_effect=ports),
                      patch.object(gota_link, "open_link", side_effect=open_fake),
                      patch.object(gota_link.time, "monotonic", side_effect=lambda: clock[0]),
                      patch.object(gota_link.time, "sleep", side_effect=sleep)):
                    gota_link.reconnect_sessions(target, use_link, lambda: False,
                                                 lambda _: failures.append(clock[0]))
                self.assertEqual(opened, ["COM8", "COM12"])
                self.assertEqual(opened, closed)
                self.assertEqual(failures, list(range(0, duration, 2)))
                self.assertGreaterEqual(clock[0], duration)
                self.assertLess(clock[0], duration + 2)

    def test_ambiguous_or_wrong_serial_is_rejected(self):
        target = gota_link.DeviceIdentity("COM8", "target")
        for ports in ([device("COM8", "foreign")],
                      [device("COM8", "target"), device("COM9", "target")],
                      [device("COM8", "target", vid=1)]):
            with patch.object(gota_link.list_ports, "comports", return_value=ports):
                with self.assertRaises(ProtocolError):
                    target.resolve()


if __name__ == "__main__":
    unittest.main()
