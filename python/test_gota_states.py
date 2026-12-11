"""Control Yaku on a Windows ESP32 serial port."""

import argparse
import json
import sys
import time
from contextlib import contextmanager
from threading import Event, RLock, Thread
from pathlib import Path

import serial
from serial.tools import list_ports

MANIFEST = Path(__file__).resolve().parents[1] / "nextion" / "pictures.json"
STATES = {entry["name"]: entry["id"] for entry in json.loads(MANIFEST.read_text())["states"]}
DEMO = ("IDLE", "LISTENING", "THINKING", "SPEAKING", "HAPPY",
        "ALERT", "ERROR", "SLEEP", "STARTUP", "IDLE")
CH343 = (0x1A86, 0x55D3)


class ProtocolError(Exception):
    """An unexpected controller response or timeout."""


def discover_port():
    matches = sorted(port.device for port in list_ports.comports()
                     if (port.vid, port.pid) == CH343)
    if len(matches) != 1:
        ports = ", ".join(matches) or "ninguno"
        raise ProtocolError(f"Se necesita un único CH343. Detectados: {ports}. Usa --port COM8.")
    return matches[0]


class GotaConnection:
    def __init__(self, port):
        self.serial = port
        self.partial = bytearray()
        self.hud = False
        self.writer = RLock()

    @contextmanager
    def heartbeat(self):
        stop = Event()
        def pulse():
            while not stop.wait(.45):
                if self.writer.acquire(blocking=False):
                    try:
                        self.serial.write(b"\x1e")
                    except OSError:
                        return
                    finally:
                        self.writer.release()
        worker = Thread(target=pulse, daemon=True)
        if self.hud:
            worker.start()
        try:
            yield
        finally:
            stop.set()
            if self.hud:
                worker.join()

    def send(self, command):
        encoding = "latin-1" if self.hud and command.startswith("TITLE ") else "ascii"
        data = (command + "\n").encode(encoding)
        with self.writer:
            if self.serial.write(data) != len(data):
                raise ProtocolError(f"Escritura incompleta al enviar {command}.")

    def read_line(self, deadline):
        while time.monotonic() < deadline:
            byte = self.serial.read(1)
            if byte == b"\n":
                line = bytes(self.partial)
                self.partial.clear()
                return line.removesuffix(b"\r")
            if byte:
                self.partial.extend(byte)
                if len(self.partial) > 256:
                    self.partial.clear()
                    raise ProtocolError("Respuesta serie demasiado larga.")
        return None

    def wait_ready(self):
        deadline = time.monotonic() + 8
        next_hello = time.monotonic() + 1
        rom_banners = 0
        while time.monotonic() < deadline:
            line = self.read_line(min(deadline, next_hello))
            if line and line.startswith(b"ESP-ROM:"):
                rom_banners += 1
            if line == b"READY":
                print("READY", flush=True)
                return
            if time.monotonic() >= next_hello:
                # An ESP32 already running may have sent READY before COM opened.
                self.send("HELLO")
                next_hello = time.monotonic() + 1
        if rom_banners >= 2:
            raise ProtocolError(f"El ESP32 emitió {rom_banners} anuncios ROM sin llegar a READY.")
        raise ProtocolError("No se recibió READY. Comprueba el puerto y el firmware GotaController.")

    def request(self, command, expected):
        self.send(command)
        line = self.read_line(time.monotonic() + 2.5)
        if line is None:
            raise ProtocolError(f"Tiempo de espera agotado tras {command}.")
        if line == b"READY":
            raise ProtocolError(f"El ESP32 anunció READY durante {command}. Posible reinicio.")
        if line not in expected:
            raise ProtocolError(f"{command}: respuesta inesperada {line!r}.")
        print(f"{command} -> {line.decode('ascii')}", flush=True)
        return line


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", help="Puerto serie, por ejemplo COM8")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--state", type=str.upper, choices=STATES)
    mode.add_argument("--demo", action="store_true")
    mode.add_argument("--status", action="store_true")
    args = parser.parse_args()

    try:
        port_name = args.port or discover_port()
        connection = serial.Serial(baudrate=115200, timeout=0.1, write_timeout=1)
        connection.dtr = False
        connection.rts = False
        connection.port = port_name
        with connection:
            print(f"{port_name} · 115200 baudios", flush=True)
            gota = GotaConnection(connection)
            gota.wait_ready()
            gota.request("PING", {b"PONG"})
            if not args.status:
                for state in DEMO if args.demo else (args.state,):
                    gota.request(f"STATE {state}", {f"OK STATE {state} CONFIRMED".encode()})
                    if args.demo:
                        time.sleep(6)
            if args.demo:
                gota.request("STATUS", {b"OK STATUS IDLE CONFIRMED"})
            elif args.status:
                gota.request("STATUS", {f"OK STATUS {state} CONFIRMED".encode() for state in STATES})
    except (OSError, serial.SerialException, ProtocolError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("Prueba interrumpida.", file=sys.stderr)
        return 130
    return 0


if __name__ == "__main__":
    sys.exit(main())
