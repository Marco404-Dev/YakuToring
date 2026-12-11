"""Shared serial session and binary link diagnostics for Yaku."""

import argparse
from contextlib import contextmanager
import hashlib
import random
import sys
import time

from gota_audio import expect
from test_gota_states import CH343, GotaConnection, ProtocolError, discover_port, list_ports, serial

BAUD_RATES = (115200, 230400, 460800, 921600)


def change_baud(link, baud):
    if link.serial.baudrate == baud:
        link.request("PING", {b"PONG"})
        return
    link.request(f"BAUD {baud}", {f"OK BAUD {baud}".encode("ascii")})
    link.serial.baudrate = baud
    time.sleep(0.15)
    link.request("PING", {b"PONG"})


class DeviceIdentity:
    """Follow the same CH343 by its USB serial number, regardless of COM number."""

    def __init__(self, preferred=None, usb_serial=None):
        self.preferred = preferred
        self.usb_serial = usb_serial

    def resolve(self):
        candidates = [port for port in list_ports.comports()
                      if (port.vid, port.pid) == CH343 and port.serial_number]
        if self.usb_serial:
            candidates = [port for port in candidates
                          if port.serial_number.casefold() == self.usb_serial.casefold()]
        elif self.preferred:
            candidates = [port for port in candidates
                          if port.device.casefold() == self.preferred.casefold()]
        if len(candidates) != 1:
            raise ProtocolError("CH343 de Yaku ausente o con identidad ambigua.")
        return candidates[0]


def recover_ready(link):
    # A locally powered ESP32 may keep its last baud rate after the USB cable is pulled.
    for rate in (BAUD_RATES[0], BAUD_RATES[-1]):
        link.serial.baudrate = rate
        link.serial.reset_input_buffer()
        link.partial.clear()
        probe = b"\nHELLO\n"
        if link.serial.write(probe) != len(probe):
            raise ProtocolError("Escritura incompleta durante el sondeo del ESP32.")
        deadline = time.monotonic() + .75
        while time.monotonic() < deadline:
            try:
                if link.read_line(deadline) == b"READY":
                    return
            except ProtocolError:
                # Ignore residual PCM or boot bytes from a session at another baud rate.
                continue
    raise ProtocolError("El ESP32 no respondió a HELLO en 115200 ni en 921600.")


def reconnect_sessions(identity, use_link, stopped, on_error):
    """Own at most one COM handle. Keep session setup and models outside retries."""
    while not stopped():
        attempt = time.monotonic()
        try:
            device = identity.resolve()
            with open_link(device.device, recover=True) as link:
                identity.usb_serial = device.serial_number
                use_link(link)
                return
        except (OSError, ProtocolError) as exc:
            if stopped():
                return
            on_error(exc)
        deadline = max(attempt + 2, time.monotonic())
        while not stopped() and (remaining := deadline - time.monotonic()) > 0:
            time.sleep(min(.2, remaining))


@contextmanager
def open_link(name=None, *, recover=False):
    port = serial.Serial(baudrate=BAUD_RATES[0], timeout=0.1, write_timeout=2)
    port.dtr = port.rts = False
    port.port = name or discover_port()
    with port:
        link = GotaConnection(port)
        if recover:
            recover_ready(link)
        else:
            link.wait_ready()
        lost = False
        try:
            yield link
        except (OSError, ProtocolError):
            # On a lost link close the handle without writing more commands.
            lost = True
            raise
        finally:
            if not lost and port.baudrate != BAUD_RATES[0]:
                try:
                    change_baud(link, BAUD_RATES[0])
                except (OSError, ProtocolError) as exc:
                    print(f"No se restableció 115200: {exc}. Reinicia el ESP32 para recuperarlo.",
                          file=sys.stderr)


def set_state(link, state):
    link.request(f"STATE {state}", {f"OK STATE {state} CONFIRMED".encode("ascii")})
    if getattr(link, "studio", False) is True:
        from yaku_stream import VISUAL_IDS
        from yaku_studio_ipc import publish
        publish(visual=VISUAL_IDS.get(state, {"STARTUP": 0, "LISTENING": 2, "SPEAKING": 4,
                                              "ALERT": 6, "ERROR": 7}.get(state)))


def enable_advanced_panel(link, *, face2=False):
    version = 3 if face2 else 2
    link.request(f"PANEL {version}", {f"OK PANEL {version}".encode()})
    try:
        if face2:
            show_visual(link, 14)
        else:
            set_state(link, "PELOTA")
    except ProtocolError:
        link.request("PANEL 1", {b"OK PANEL 1"})
        raise
    finally:
        set_state(link, "IDLE")


def show_visual(link, visual_id):
    if type(visual_id) is not int or not 0 <= visual_id <= 70:
        raise ValueError("Identificador visual fuera de rango.")
    link.request(f"VISUAL {visual_id}", {f"OK VISUAL {visual_id} CONFIRMED".encode()})
    if getattr(link, "studio", False) is True:
        from yaku_studio_ipc import publish
        publish(visual=visual_id)


def echo(link, payload):
    link.send(f"AUDIO ECHO {len(payload)}")
    expect(link, f"OK AUDIO RECEIVE {len(payload)}")
    start = time.perf_counter()
    for offset in range(0, len(payload), 4096):
        chunk = payload[offset:offset + 4096]
        if link.serial.write(chunk) != len(chunk):
            raise ProtocolError("Escritura incompleta durante la prueba de integridad.")
    expect(link, f"OK AUDIO ECHO {len(payload)}", timeout=35)
    result = bytearray()
    deadline = time.monotonic() + 30
    while len(result) < len(payload) and time.monotonic() < deadline:
        result.extend(link.serial.read(min(4096, len(payload) - len(result))))
    if result != payload:
        raise ProtocolError(f"Eco distinto del original ({len(result)}/{len(payload)} bytes).")
    expect(link, "OK AUDIO DONE")
    return time.perf_counter() - start


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port")
    parser.add_argument("--max-baud", type=int, choices=BAUD_RATES, default=BAUD_RATES[-1])
    parser.add_argument("--rounds", type=int, choices=(1, 2, 3), default=2)
    args = parser.parse_args()
    try:
        with open_link(args.port) as link:
            for baud in BAUD_RATES:
                if baud > args.max_baud:
                    break
                if baud != link.serial.baudrate:
                    change_baud(link, baud)
                for index in range(args.rounds):
                    payload = random.Random(2026 + index).randbytes(160000)
                    elapsed = echo(link, payload)
                    digest = hashlib.sha256(payload).hexdigest()
                    print(f"{baud}: {elapsed:.2f} s ida y vuelta, SHA-256 {digest}", flush=True)
    except (OSError, ProtocolError) as exc:
        print(f"Error de enlace: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
