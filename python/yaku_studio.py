"""Loopback HTTP API owned by the tray. The existing agent alone owns COM."""
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
from pathlib import Path
import re
import subprocess
import threading
import tempfile
import time
from urllib.parse import unquote, urlsplit
from urllib.request import ProxyHandler, build_opener

from yaku_behavior import ACTIVITIES, DEFAULTS, MODES, PANEL_ACTIVITIES, PROFILES
from yaku_music import ROOT as MUSIC_ROOT, songs
from yaku_acoustics import PROFILES as ACOUSTIC
from voice_engines import VOICE_OPTIONS
from yaku_studio_ipc import STATUS, cancel, chat_history, enqueue, read_json, result
from yaku_volume import STATE, RUNTIME, read_preferences, update_preferences

ROOT = Path(__file__).resolve().parents[1]
PORT = 8765
ADDR = f"127.0.0.1:{PORT}"
ORIGIN = f"http://{ADDR}"
MANIFEST = json.loads((ROOT / "nextion/yaku2_manifest.json").read_text(encoding="utf-8"))
ORIGINAL_FRAMES = {int(p.name.split("_", 1)[0]): p
                   for p in (ROOT / "assets/animations/gota").glob("[0-9][0-9][0-9]_*.png")}
CHOICES = {"personality": PROFILES, "mode": MODES, "voice": VOICE_OPTIONS, "acoustic_profile": ACOUSTIC,
           "face_style": "ABC", "audio_output": ("yaku", "laptop", "both", "silent")}
RANGES = {"volume": (0, 1), "music_volume": (0, 1), "wake_sensitivity": (0, 1), "speed": (.75, 1.5),
          "pitch": (-25, 25), "brightness": (20, 100), "frequency": (.25, 3),
          "expression_intensity": (0, 1), "autonomous_sleep_seconds": (180, 3600),
          "sleep_seconds": (5, 3600), "laptop_volume": (0, 1), "yaku_volume": (0, 1),
          "laptop_music_volume": (0, 1), "laptop_voice_volume": (0, 1), "audio_delay_ms": (-500, 500),
          "temperature": (0, 1.5), "response_tokens": (40, 250), "history_turns": (1, 8),
          "windows_audio_device": (-1, 256), "activity_min": (1, 120), "activity_max": (1, 120),
          "activity_start_hour": (0, 23), "activity_end_hour": (0, 24), "activity_probability": (0, 1),
          "vad_threshold": (.3, .9), "silence_ms": (300, 2500), "max_seconds": (3, 25)}
BOOLEANS = {"muted", "autonomous", "wake_hola", "wake_yaku", "voice_chat", "music_repeat",
            "festive_enabled", "chat_diagnostics"}
TEXT = {"llm_model": 100, "custom_instructions": 700, "greeting": 180, "farewell": 180}
KEYS = CHOICES.keys() | RANGES.keys() | BOOLEANS | TEXT.keys() | {"activity_filter"}
PRESETS = {
    "Mascota": {"mode": "mascota", "personality": "juguetona", "audio_output": "yaku", "autonomous": True},
    "Presentación": {"mode": "presentacion", "personality": "profesional", "audio_output": "both",
                    "frequency": .5, "autonomous": True},
    "Nocturno": {"mode": "descanso", "personality": "tranquila", "audio_output": "yaku",
                  "volume": .25, "music_volume": .2, "frequency": .5, "autonomous": False},
    "Silencioso": {"mode": "silencioso", "audio_output": "silent", "autonomous": True},
    "Descanso": {"mode": "descanso", "personality": "tranquila", "autonomous": False},
}


def startup_link():
    return Path(os.environ.get("APPDATA", "")) / "Microsoft/Windows/Start Menu/Programs/Startup/Yaku.lnk"


def settings(data):
    if not isinstance(data, dict) or set(data) - KEYS:
        raise ValueError("La configuración contiene campos desconocidos.")
    for key, value in data.items():
        valid = (isinstance(value, str) and value in CHOICES[key] if key in CHOICES else
                 type(value) is bool if key in BOOLEANS else
                 isinstance(value, str) and len(value) <= TEXT[key] if key in TEXT else
                 isinstance(value, list) and len(value) <= 8 and
                 all(isinstance(item, str) and item in ACTIVITIES | PANEL_ACTIVITIES for item in value)
                 if key == "activity_filter" else
                 type(value) in (int, float) and RANGES[key][0] <= value <= RANGES[key][1])
        if key in ("response_tokens", "history_turns", "windows_audio_device",
                   "activity_start_hour", "activity_end_hour", "silence_ms"):
            valid = valid and type(value) is int
        if key == "llm_model":
            valid = valid and re.fullmatch(r"[\w./:-]+", value) and not value.endswith(("-cloud", ":cloud"))
        if not valid:
            raise ValueError(f"Valor inválido para {key}.")
    if {"activity_min", "activity_max"} & data.keys():
        merged = DEFAULTS | read_preferences() | data
        if merged["activity_min"] > merged["activity_max"]:
            raise ValueError("El intervalo mínimo supera al máximo.")
    return data


@lru_cache(maxsize=64)
def duration(path, modified):
    import av
    try:
        with av.open(str(path)) as source:
            return round(source.duration / av.time_base, 1) if source.duration else None
    except (OSError, av.FFmpegError):
        return None


class StudioHandler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def _allowed(self):
        return self.headers.get("Host") == ADDR and self.headers.get("Origin") in (None, ORIGIN)

    def _send(self, status, payload, kind="application/json; charset=utf-8", cache="no-store"):
        if not isinstance(payload, bytes):
            payload = json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if not self._allowed():
            return self._send(403, {"error": "Origen no permitido."})
        path = urlsplit(self.path).path
        if path == "/api/status":
            active, running = self.server.desired(), self.server.running()
            runtime = (read_json(RUNTIME, {}) if running else {}) or {"stage": "detenido"}
            event = read_json(STATUS, {})
            if event.get("pid") != runtime.get("pid") or runtime.get("stage") != "listo":
                event = {}
            return self._send(200, {"agent": runtime, "telemetry": event, "enabled": active})
        if path == "/api/chat":
            runtime = read_json(RUNTIME, {}) if self.server.running() else {}
            return self._send(200, {"events": chat_history(runtime.get("pid"))})
        if path == "/api/config":
            prefs = read_preferences()
            return self._send(200, {"values": {k: prefs[k] for k in KEYS if k in prefs},
                                    "choices": {k: list(v) for k, v in CHOICES.items()},
                                    "voices": VOICE_OPTIONS, "startup": startup_link().is_file(),
                                    "activities": {key: a.label for key, a in (ACTIVITIES | PANEL_ACTIVITIES).items()},
                                    "playlists": prefs.get("studio_playlists", {}),
                                    "presets": list(PRESETS) + list(prefs.get("studio_presets", {}))})
        if path == "/api/catalog":
            return self._send(200, {"visuals": MANIFEST["states"], "songs": [
                {"name": p.stem, "seconds": duration(p, p.stat().st_mtime)} for p in songs()]})
        if path == "/api/models":
            try:
                with build_opener(ProxyHandler({})).open("http://127.0.0.1:11434/api/tags", timeout=2) as response:
                    models = [m["name"] for m in json.load(response).get("models", [])
                              if not m["name"].endswith(("-cloud", ":cloud"))]
                return self._send(200, {"available": True, "models": models})
            except (OSError, ValueError):
                return self._send(200, {"available": False, "models": []})
        if path == "/api/outputs":
            try:
                import sounddevice
                outputs = [{"id": i, "name": d["name"]} for i, d in enumerate(sounddevice.query_devices())
                           if d["max_output_channels"] and i <= 256]
                return self._send(200, {"outputs": outputs})
            except Exception:
                return self._send(200, {"outputs": []})
        if path == "/api/logs":
            lines = []
            for name in ("behavior.log", "desktop.log"):
                log = STATE / name
                if log.is_file():
                    with log.open("rb") as stream:
                        stream.seek(max(0, log.stat().st_size - 32768))
                        lines.extend(stream.read(32768).decode("utf-8", errors="replace").splitlines())
            return self._send(200, {"lines": sorted(lines)[-120:]})
        if re.fullmatch(r"/api/result/[0-9a-f]{32}", path):
            return self._send(200, result(path.rsplit("/", 1)[-1]))
        pages = {"/": "index.html", "/studio.js": "studio.js", "/studio.css": "studio.css"}
        file = ROOT / "assets/studio" / pages[path] if path in pages else None
        if re.fullmatch(r"/frames/[0-4][0-9]{2}\.png", path):
            frame = int(path[-7:-4])
            if 51 <= frame <= 424:
                file = STATE / "yaku2-pictures" / path.rsplit("/", 1)[-1]
            elif 0 <= frame <= 50:
                file = ORIGINAL_FRAMES.get(frame)
        if file and file.is_file():
            return self._send(200, file.read_bytes(), mimetypes.guess_type(file)[0] or "application/octet-stream",
                              cache="private, max-age=3600" if path.startswith("/frames/") else "no-store")
        return self._send(404, {"error": "Recurso no encontrado."})

    def do_POST(self):
        if not self._allowed() or self.headers.get("X-Yaku-Studio") != "1":
            return self._send(403, {"error": "Solicitud no autorizada."})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            path = urlsplit(self.path).path
            if path == "/api/import" and self.headers.get_content_type() == "application/octet-stream":
                return self._import_song(length)
            if self.headers.get_content_type() != "application/json":
                raise ValueError("Formato de solicitud inválido.")
            if not 1 <= length <= 8192:
                raise ValueError("Solicitud demasiado larga o vacía.")
            data = json.loads(self.rfile.read(length))
            if path == "/api/config":
                update_preferences(**settings(data))
                return self._send(200, {"saved": True})
            if path == "/api/cancel" and isinstance(data, dict):
                token = data.get("id", "")
                if not isinstance(token, str) or not re.fullmatch(r"[0-9a-f]{32}", token):
                    raise ValueError("Solicitud inválida.")
                cancel(token)
                return self._send(202, {"accepted": True})
            if path == "/api/startup" and isinstance(data, dict) and type(data.get("enabled")) is bool:
                if data["enabled"]:
                    subprocess.run(["powershell", "-NoProfile", "-File",
                                    str(ROOT / "automation/Install-YakuShortcut.ps1"), "-Startup"],
                                   capture_output=True, check=True, timeout=15,
                                   creationflags=subprocess.CREATE_NO_WINDOW)
                else:
                    startup_link().unlink(missing_ok=True)
                return self._send(200, {"enabled": startup_link().is_file()})
            if path == "/api/preset" and isinstance(data, dict):
                name, mode = data.get("name"), data.get("mode")
                if not isinstance(name, str) or not 1 <= len(name.strip()) <= 40:
                    raise ValueError("Escribe un nombre de perfil válido.")
                name = name.strip()
                saved = read_preferences().get("studio_presets", {})
                if mode == "apply" and name in PRESETS | saved:
                    update_preferences(**settings((PRESETS | saved)[name]))
                elif mode == "save" and name not in PRESETS and (name in saved or len(saved) < 20):
                    prefs = read_preferences()
                    saved[name] = {key: prefs[key] for key in KEYS if key in prefs}
                    update_preferences(studio_presets=saved)
                elif mode == "delete" and name in saved:
                    del saved[name]
                    update_preferences(studio_presets=saved)
                else:
                    raise ValueError("No se puede aplicar ese cambio al perfil.")
                return self._send(200, {"saved": True})
            if path == "/api/playlist" and isinstance(data, dict):
                name = data.get("name")
                if not isinstance(name, str) or not 1 <= len(name.strip()) <= 40:
                    raise ValueError("Escribe un nombre de lista válido.")
                playlists = read_preferences().get("studio_playlists", {})
                name = name.strip()
                if data.get("delete") is True:
                    if name not in playlists:
                        raise ValueError("Lista inexistente.")
                    del playlists[name]
                else:
                    if len(playlists) >= 20 and name not in playlists:
                        raise ValueError("Se admiten hasta 20 listas.")
                    playlists[name] = self._tracks(data.get("tracks"))
                update_preferences(studio_playlists=playlists)
                return self._send(200, {"saved": True})
            if path != "/api/control" or not isinstance(data, dict):
                raise ValueError("Operación desconocida.")
            action = data.get("action")
            if action in ("start", "stop", "restart"):
                self.server.controls[action]()
                return self._send(202, {"accepted": True})
            if not self.server.running() or read_json(RUNTIME, {}).get("stage") != "listo":
                return self._send(409, {"error": "El agente todavía no está listo."})
            command = {"action": action}
            if action in ("chat", "voice_test"):
                text = data.get("text")
                if not isinstance(text, str) or not 1 <= len(text.strip()) <= 1000:
                    raise ValueError("Escribe entre 1 y 1000 caracteres.")
                command["text"] = text.strip()
                if action == "chat":
                    for key in ("speak", "scientific"):
                        if key in data:
                            if type(data[key]) is not bool:
                                raise ValueError("Opción de conversación inválida.")
                            command[key] = data[key]
            elif action == "replay":
                token = data.get("message")
                pid = read_json(RUNTIME, {}).get("pid")
                event = next((m for m in chat_history(pid)
                              if m["id"] == token and m["kind"] in ("spoken", "written")), None)
                if event is None:
                    raise ValueError("La respuesta ya no está disponible en esta sesión.")
                command["text"] = event["text"]
            elif action == "visual":
                ident, hold = data.get("id"), data.get("seconds", 8)
                if type(ident) is not int or not 0 <= ident <= 70 or type(hold) is not int or not 0 <= hold <= 60:
                    raise ValueError("Identificador o duración inválida.")
                command |= {"visual": ident, "seconds": hold}
            elif action == "music":
                instruction = data.get("command")
                tracks = []
                if instruction == "title":
                    title = data.get("title")
                    if title not in {path.stem for path in songs()}:
                        raise ValueError("Canción inexistente.")
                    command["title"] = title
                elif instruction == "playlist":
                    tracks = self._tracks(data.get("tracks"))
                elif instruction not in ("play", "christmas", "shuffle", "pause", "resume", "next", "previous", "stop"):
                    raise ValueError("Control musical inválido.")
                from uuid import uuid4
                update_preferences(music_request={"id": uuid4().hex, "action": instruction,
                                                  "title": command.get("title", ""), "tracks": tracks})
                return self._send(202, {"accepted": True})
            elif action not in ("wake", "listen", "idle", "sleep", "automatic", "clear", "reconnect", "ping", "mic_test"):
                raise ValueError("Operación desconocida.")
            return self._send(202, {"id": enqueue(command)})
        except (ValueError, OSError, TypeError, subprocess.SubprocessError) as exc:
            return self._send(400, {"error": str(exc)})

    @staticmethod
    def _tracks(tracks):
        library = {path.stem for path in songs()}
        if not isinstance(tracks, list) or not 1 <= len(tracks) <= 60 or any(
                not isinstance(track, str) or track not in library for track in tracks):
            raise ValueError("Selecciona de 1 a 60 pistas disponibles.")
        return tracks

    def _import_song(self, length):
        import av
        name = unquote(self.headers.get("X-Yaku-Filename", ""))
        name = name.strip()
        if not 44 <= length <= 32 * 1024 * 1024 or not re.fullmatch(r"[\w .()-]{1,85}\.(?i:wav|mp3)", name):
            raise ValueError("Usa un nombre válido y un WAV o MP3 de hasta 32 MB.")
        final = MUSIC_ROOT / name
        with tempfile.NamedTemporaryFile(dir=MUSIC_ROOT, suffix=".upload", delete=False) as file:
            temp = Path(file.name)
            try:
                remaining = length
                while remaining:
                    chunk = self.rfile.read(min(remaining, 64 * 1024))
                    if not chunk:
                        raise ValueError("Archivo incompleto.")
                    file.write(chunk)
                    remaining -= len(chunk)
            except BaseException:
                file.close()
                temp.unlink(missing_ok=True)
                raise
        try:
            with av.open(str(temp), format="wav" if final.suffix.lower()==".wav" else "mp3") as source:
                if not source.streams.audio or next(source.decode(audio=0), None) is None:
                    raise ValueError("El archivo no contiene audio decodificable.")
            # On Windows rename fails if the song already exists.
            temp.rename(final)
        except av.FFmpegError as exc:
            raise ValueError("No se pudo decodificar el archivo.") from exc
        finally:
            temp.unlink(missing_ok=True)
        return self._send(201, {"name": final.stem})


def start_server(desktop):
    server = ThreadingHTTPServer((ADDR.split(":")[0], PORT), StudioHandler)
    server.controls = {"start": desktop.start, "stop": desktop.stop, "restart": desktop.restart}
    server.desired = lambda: desktop.desired
    server.running = lambda: desktop.process is not None and desktop.process.poll() is None
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server
