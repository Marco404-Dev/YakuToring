"""Windows tray launcher using the project's virtual environment."""

import ctypes
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
import webbrowser
from urllib.error import URLError

from PIL import Image
import pystray

from voice_engines import PIPER_VOICE, VOICE_OPTIONS
from yaku_behavior import DEFAULTS, MODES, PROFILES
from yaku_acoustics import PROFILES as ACOUSTIC_PROFILES
from uuid import uuid4
from yaku_llm import Ollama
from yaku_volume import RUNTIME, STATE, read_preferences, update_preferences
from yaku_wake import DEFAULT_WAKE, WAKE_LEVELS
from yaku_studio import ORIGIN, start_server

ROOT = Path(__file__).resolve().parents[1]
ICON = ROOT / "assets/Yaku.ico"
LOG = STATE / "desktop.log"
FLAGS = subprocess.CREATE_NO_WINDOW


def log(message):
    with LOG.open("a", encoding="utf-8") as stream:
        stream.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {message}\n")


class Desktop:
    def __init__(self):
        self.process = None
        self.started_at = 0.0
        self.desired = False
        self.stop_signal = threading.Event()
        self.restarts = 0
        self.restart_requested = False
        self.index_lock = threading.Lock()
        with Image.open(ICON) as image:
            self.icon = pystray.Icon("Yaku", image.copy(), "Yaku", pystray.Menu(
                pystray.MenuItem("Abrir Yaku Studio", self.open_studio, default=True),
                pystray.MenuItem("Iniciar Yaku", self.start),
                pystray.MenuItem("Detener Yaku", self.stop),
                pystray.MenuItem("Reiniciar Yaku", self.restart),
                pystray.MenuItem("Silenciar micrófono", self.mute,
                                 checked=lambda _: bool(read_preferences().get("muted"))),
                pystray.MenuItem("Consultar estado", self.status),
                pystray.MenuItem("Ajustes rápidos", pystray.Menu(
                    pystray.MenuItem("Sensibilidad de activación", self.voice_options(
                        "wake_sensitivity", DEFAULT_WAKE, {value: name for name, value in WAKE_LEVELS.items()})),
                    pystray.MenuItem("Ajustar volumen", pystray.Menu(
                        *(pystray.MenuItem(f"{level} %", self.set_volume(level),
                                           checked=self.is_volume(level)) for level in (0, 25, 50, 70, 85, 100)))),
                    pystray.MenuItem("Voz", self.voice_options("voice", PIPER_VOICE, VOICE_OPTIONS)),
                    pystray.MenuItem("Velocidad de voz", self.voice_options("speed", 1, {
                        .85: "85 %", .95: "95 %", 1: "100 %", 1.10: "110 %", 1.25: "125 %",
                    })),
                    pystray.MenuItem("Tono de Edge", self.voice_options("pitch", 0, {
                        -15: "−15 Hz", -5: "−5 Hz", 0: "Original", 5: "+5 Hz", 15: "+15 Hz",
                    }), enabled=lambda _: read_preferences().get("voice", PIPER_VOICE).endswith("Neural")),
                    pystray.MenuItem("Personalidad", self.voice_options(
                        "personality", DEFAULTS["personality"], {key: key.title() for key in PROFILES})),
                    pystray.MenuItem("Modo", self.voice_options(
                        "mode", DEFAULTS["mode"], {key: key.title() for key in MODES})),
                    pystray.MenuItem("Actividades autónomas", self.toggle_behavior("autonomous"),
                                     checked=lambda _: read_preferences().get("autonomous", True)),
                    pystray.MenuItem("Frecuencia", self.voice_options(
                        "frequency", 1, {.5: "Baja", 1: "Normal", 1.75: "Alta"})),
                    pystray.MenuItem("Inicio de actividades", self.voice_options(
                        "attention_seconds", 20, {10: "10 segundos", 20: "20 segundos", 45: "45 segundos"})),
                    pystray.MenuItem("Tiempo para dormir", self.voice_options(
                        "autonomous_sleep_seconds", 300, {180: "3 minutos", 300: "5 minutos", 600: "10 minutos"})),
                    pystray.MenuItem("Brillo", self.voice_options(
                        "brightness", 100, {40: "40 %", 65: "65 %", 85: "85 %", 100: "100 %"})),
                    pystray.MenuItem("Intensidad de expresiones", self.voice_options(
                        "expression_intensity", 1, {0: "Discreta", .5: "Suave", 1: "Normal"})),
                    pystray.MenuItem("Sincronización labial", self.toggle_behavior("lip_sync"),
                                     checked=lambda _: read_preferences().get("lip_sync", False)),
                    pystray.MenuItem("Galería de animaciones", self.animation_gallery),
                    pystray.MenuItem("Perfil acústico", self.voice_options(
                        "acoustic_profile", "interior", {key: key.title() for key in ACOUSTIC_PROFILES})),
                    pystray.MenuItem("Volumen de música", self.voice_options(
                        "music_volume", .65, {0: "0 %", .25: "25 %", .50: "50 %", .65: "65 %", 1: "100 %"})),
                    pystray.MenuItem("Música", pystray.Menu(*(
                        pystray.MenuItem(label, self.music_control(action)) for label, action in (
                            ("Reproducir música", "play"), ("Música navideña", "christmas"), ("Mezclar canciones", "shuffle"),
                            ("Pausar", "pause"), ("Continuar", "resume"), ("Siguiente", "next"),
                            ("Anterior", "previous"), ("Detener", "stop"),
                        )))),
                    pystray.MenuItem("Usar TFT YakuInteractividad", self.toggle_panel,
                                     checked=lambda _: read_preferences().get("advanced_hmi", False)),
                    pystray.MenuItem("Usar TFT Yaku 2.0", self.toggle_face2,
                                     checked=lambda _: read_preferences().get("face2", False)),
                    pystray.MenuItem("Habla Yaku 2.0", self.voice_options(
                        "face_style", "B", {"A":"Solo ojos", "B":"Boca expresiva", "C":"Onda de voz"})),
                    pystray.MenuItem("Restaurar comportamiento predeterminado", self.reset_behavior),
                    pystray.MenuItem("Actualizar base de conocimiento", self.reindex),
                    pystray.MenuItem("Abrir registros", self.logs),
                )),
                pystray.MenuItem("Salir", self.exit),
            ))

    @staticmethod
    def open_studio(*_):
        webbrowser.open(ORIGIN)

    def ensure_ollama(self):
        try:
            with Ollama()._open("/api/version"):
                return
        except (OSError, URLError):
            executable = Path(os.environ["LOCALAPPDATA"]) / "Programs/Ollama/ollama.exe"
            subprocess.Popen([str(executable), "serve"], cwd=ROOT, creationflags=FLAGS,
                             env=os.environ | {"OLLAMA_HOST": "127.0.0.1:11434", "OLLAMA_NO_CLOUD": "1"},
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(15):
            time.sleep(.5)
            try:
                with Ollama()._open("/api/version"):
                    return
            except (OSError, URLError):
                continue
        raise RuntimeError("Ollama no respondió en localhost.")

    def start(self, *_):
        self.desired = True
        self.restarts = 0

    def stop(self, *_):
        self.desired = False
        update_preferences(stop=True)

    def restart(self, *_):
        self.stop()
        self.restart_requested = True

    def mute(self, *_):
        update_preferences(muted=not read_preferences().get("muted", False))
        self.icon.update_menu()

    def set_volume(self, level):
        def callback(*_):
            update_preferences(volume=level / 100)
            self.icon.update_menu()
        return callback

    def is_volume(self, level):
        return lambda _: round(100 * read_preferences().get("volume", 1)) == level

    def voice_options(self, field, default, options):
        def item(value, label):
            def choose(*_):
                if read_preferences().get(field, default) == value:
                    return
                update_preferences(**{field: value})
                if self.desired and field in {"voice", "speed", "pitch", "brightness", "face_style"}:
                    self.restart()
                self.icon.update_menu()

            return pystray.MenuItem(label, choose, radio=True,
                                    checked=lambda _: read_preferences().get(field, default) == value)

        return pystray.Menu(*(item(value, label) for value, label in options.items()))

    def toggle_behavior(self, field):
        def toggle(*_):
            update_preferences(**{field: not read_preferences().get(field, DEFAULTS[field])})
            self.icon.update_menu()
        return toggle

    def animation_gallery(self, *_):
        os.startfile(ROOT / "assets/animations/autonomia/index.html")

    def toggle_panel(self, *_):
        update_preferences(advanced_hmi=not read_preferences().get("advanced_hmi", False))
        if self.desired:
            self.restart()
        self.icon.update_menu()

    def toggle_face2(self, *_):
        update_preferences(face2=not read_preferences().get("face2", False))
        if self.desired:
            self.restart()
        self.icon.update_menu()

    def music_control(self, action):
        def request(*_):
            update_preferences(music_request={"action": action, "id": uuid4().hex})
        return request

    def reset_behavior(self, *_):
        update_preferences(**DEFAULTS)
        if self.desired:
            self.restart()
        self.icon.update_menu()

    def status(self, *_):
        running = self.process is not None and self.process.poll() is None
        muted = read_preferences().get("muted", False)
        stage = "detenido"
        if running:
            stage = "preparando"
            try:
                info = json.loads(RUNTIME.read_text(encoding="utf-8"))
                if RUNTIME.stat().st_mtime >= self.started_at:
                    stage = info["stage"]
            except (OSError, ValueError, KeyError):
                pass
        self.icon.notify(f"Estado: {stage}. Micrófono "
                         f"{'silenciado' if muted else 'habilitado'}.")

    def reindex(self, *_):
        def refresh():
            if not self.index_lock.acquire(blocking=False):
                return
            try:
                script = ROOT / "python/yaku_knowledge.py"
                result = subprocess.run([sys.executable, "-B", str(script), "sync", "--refresh"],
                                        cwd=ROOT, creationflags=FLAGS, capture_output=True)
                log(f"Actualización documental: código {result.returncode}.")
                self.icon.notify("Índice actualizado." if result.returncode == 0 else
                                 "No se pudo actualizar el índice.")
            except OSError:
                log("No se pudo iniciar la actualización documental.")
            finally:
                self.index_lock.release()
        threading.Thread(target=refresh, daemon=True).start()

    def logs(self, *_):
        os.startfile(LOG)

    def supervise(self):
        while not self.stop_signal.is_set() or self.process is not None:
            if self.process is not None and self.process.poll() is not None:
                code = self.process.returncode
                log(f"El proceso de Yaku terminó con código {code}.")
                self.process = None
                if self.desired:
                    if code == 2:
                        self.stop_signal.wait(10)
                    else:
                        self.restarts += 1
                        self.stop_signal.wait(2)
            if self.restart_requested and self.process is None:
                self.restart_requested = False
                self.start()
            if self.desired and self.process is None and self.restarts < 4:
                try:
                    self.ensure_ollama()
                    if not self.desired:
                        continue
                    update_preferences(stop=False)
                    self.started_at = time.time()
                    command = [sys.executable, str(ROOT / "python/yaku_listen.py"),
                               "--desktop", "--announce", "--demo"]
                    if port := os.getenv("YAKU_PREFERRED_PORT"):
                        command.extend(["--port", port])
                    self.process = subprocess.Popen(
                        command,
                        cwd=ROOT, creationflags=FLAGS, stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL)
                    log("Iniciado el proceso de voz. El registro no guarda audio ni transcripciones.")
                except (OSError, RuntimeError) as exc:
                    log(f"No se pudo iniciar: {exc}")
                    self.restarts += 1
                    self.stop_signal.wait(2)
            self.stop_signal.wait(.25) if not self.stop_signal.is_set() else time.sleep(.1)

    def exit(self, *_):
        self.stop()
        self.restart_requested = False
        self.stop_signal.set()
        if self.process is not None:
            try:
                self.process.wait(8)
            except subprocess.TimeoutExpired:
                self.process.terminate()
        self.icon.stop()


def main():
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateMutexW.restype = ctypes.c_void_p
    mutex = kernel.CreateMutexW(None, False, "Local\\YakuToringDesktop")
    if not mutex or ctypes.get_last_error() == 183:
        return
    STATE.mkdir(exist_ok=True)
    desktop = Desktop()
    try:
        server = start_server(desktop)
    except OSError as exc:
        log(f"No se pudo iniciar Yaku Studio: {exc}")
        server = None
    threading.Thread(target=desktop.supervise, daemon=True).start()
    desktop.start()
    try:
        desktop.icon.run()
    finally:
        if server:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    main()
