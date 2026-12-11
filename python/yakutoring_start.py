"""Start the local dashboard and Yaku tray in a coordinated Windows session."""

import ctypes
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
import webbrowser
from urllib.request import ProxyHandler, Request, build_opener

from serial.tools import list_ports
from yaku_platform import CONFIG, Platform, ROOT

INSTALL = ROOT / ".yaku"
APP = ROOT
LOG = INSTALL / "launcher.log"
PYTHON_ML = Path(os.environ.get("YAKUTORING_PYTHON", APP / ".venv-ml/Scripts/python.exe"))
MODEL = "qwen3.5:4b"
FLAGS = subprocess.CREATE_NO_WINDOW
STUDIO = "http://127.0.0.1:8765"


def log(message):
    INSTALL.mkdir(exist_ok=True)
    with LOG.open("a", encoding="utf-8") as stream:
        print(time.strftime("%Y-%m-%d %H:%M:%S"), message, file=stream)


def is_open(port):
    with socket.socket() as probe:
        return probe.connect_ex(("127.0.0.1", port)) == 0


def own_backend(port):
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=1) as conn:
            conn.sendall(b"GET /healthz HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
            reply = conn.makefile("rb")
            headers = [reply.readline(1024) for _ in range(30)]
        return any(line.lower().strip() == b"x-yakutoring-installation: matew-local-20261209"
                   for line in headers)
    except OSError:
        return False


def start_platform():
    INSTALL.mkdir(exist_ok=True)
    credentials = APP / ".local/credenciales.txt"
    if not credentials.is_file() or not PYTHON_ML.is_file() or not (APP / "dist/index.html").is_file():
        raise RuntimeError("Faltan la instalación de Matew, las credenciales o el entorno ML.")
    node = shutil.which("node.exe")
    if not node:
        raise RuntimeError("Node.js no está en PATH.")
    ports = range(3013, 3020)
    port = next((candidate for candidate in ports if own_backend(candidate)), None)
    if port is None:
        port = next((candidate for candidate in ports if not is_open(candidate)), None)
        if port is None:
            raise RuntimeError("Puertos 3013 a 3019 ocupados.")
        env = os.environ | {
            "PORT": str(port), "YAKUTORING_HOST": "127.0.0.1",
            "YAKUTORING_SERIAL_MODE": "local", "YAKUTORING_PYTHON": str(PYTHON_ML),
            "YAKUTORING_AI_MODEL": MODEL,
        }
        with (INSTALL / "platform.log").open("ab") as output:
            child = subprocess.Popen([node, "server/index.js"], cwd=APP, env=env, creationflags=FLAGS,
                                     stdout=output, stderr=subprocess.STDOUT)
        for _ in range(60):
            if own_backend(port):
                break
            if child.poll() is not None:
                raise RuntimeError("El backend terminó. Revisa platform.log.")
            time.sleep(.5)
        else:
            raise RuntimeError("El backend no abrió su puerto. Revisa platform.log.")
    staging = CONFIG.with_suffix(".tmp")
    staging.write_text(json.dumps({"port": port, "credentials": str(credentials),
                                   "model": MODEL, "context": 8192}), encoding="utf-8")
    staging.replace(CONFIG)
    return Platform(port, credentials, role="admin")


def connect_receiver(platform):
    state = platform.get("/api/state")
    status = state["status"]
    if status.get("connected"):
        log(f"Receiver ya conectado en {status.get('path')}.")
        return
    expected = os.environ.get("YAKUTORING_RECEIVER_PORT")
    if not expected or not any(
        port.device.casefold() == expected.casefold() and (port.vid, port.pid) == (0x303A, 0x1001)
        for port in list_ports.comports()
    ):
        log("Selecciona el Receiver desde la plataforma o indica YAKUTORING_RECEIVER_PORT.")
        return
    state = platform.request("/api/connect", {"path": expected})
    log(f"Receiver {expected} conectado: {state.get('connected')}.")


def start_existing_studio():
    client = build_opener(ProxyHandler({}))
    try:
        with client.open(STUDIO + "/api/status", timeout=1) as response:
            status = json.load(response)
        if not isinstance(status.get("agent"), dict) or type(status.get("enabled")) is not bool:
            return False
        if not status["enabled"]:
            request = Request(STUDIO + "/api/control", b'{"action":"start"}', {
                "Origin": STUDIO, "Content-Type": "application/json", "X-Yaku-Studio": "1",
            })
            with client.open(request, timeout=2):
                pass
        return True
    except (OSError, ValueError):
        return False


def main():
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateMutexW.restype = ctypes.c_void_p
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    mutex = kernel.CreateMutexW(None, False, "Local\\YakuToringIntegratedLaunch")
    if not mutex:
        return
    try:
        if ctypes.get_last_error() == 183:
            return
        try:
            platform = start_platform()
            try:
                connect_receiver(platform)
            except (OSError, ValueError, KeyError) as exc:
                log(f"No se pudo conectar COM16: {exc}")
            webbrowser.open(platform.base)
        except (OSError, ValueError, RuntimeError) as exc:
            log(f"No se pudo iniciar la plataforma: {exc}")
        if not start_existing_studio():
            tray = ROOT / "python/yaku_desktop.py"
            with LOG.open("ab") as output:
                subprocess.Popen([sys.executable, "-B", str(tray)], cwd=ROOT, creationflags=FLAGS,
                                 env=os.environ | {"YAKU_LLM_MODEL": MODEL, "YAKU_OLLAMA_CONTEXT": "8192",
                                                   "YAKU_PREFERRED_PORT": "COM8"},
                                 stdout=output, stderr=subprocess.STDOUT)
            for _ in range(20):
                if is_open(8765):
                    break
                time.sleep(.25)
        webbrowser.open(STUDIO)
    finally:
        kernel.CloseHandle(mutex)


if __name__ == "__main__":
    main()
