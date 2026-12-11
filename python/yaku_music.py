"""Local playlist with paced PCM transfer and a single owner of COM."""

import argparse
from contextlib import nullcontext
from dataclasses import dataclass
from pathlib import Path
from queue import Full
import random
import re
import time

import av
import numpy as np

from gota_link import change_baud, enable_advanced_panel, open_link, set_state
from test_gota_states import ProtocolError
from yaku_acoustics import PROFILES, pcm16, rms, samples
from yaku_behavior import plain
from yaku_volume import read_preferences, update_preferences
from yaku_output import LaptopSink, route, scale
from yaku_studio_ipc import chat_event, publish

ROOT = Path(__file__).resolve().parents[1] / "assets" / "music"
BLOCK = 1024
FESTIVE_CYCLE_MS = 45_000
TITLES = ("Jingle Bells", "Noche de paz", "Deck the Halls", "We Wish You a Merry Christmas",
          "Joy to the World", "O Christmas Tree")


@dataclass(frozen=True)
class MusicCommand:
    action: str
    title: str = ""
    tracks: tuple[str, ...] = ()


def music_intent(text, *, music_volume=False):
    words = plain(text)
    words = re.sub(r"^(?:hola )?(?:yaku|yacu|iaku) ", "", words)
    words = re.sub(r"^(?:por favor |(?:me )?puedes )+", "", words)
    words = re.sub(r"(?: (?:por favor|yaku|yacu|iaku))+$", "", words)
    actions = {
        "siguiente cancion": "next", "cancion anterior": "previous",
        "pausa la musica": "pause", "continua la musica": "resume", "deten la musica": "stop",
        "reproduce musica aleatoria": "shuffle", "sube el volumen de la musica": "louder",
        "baja el volumen de la musica": "quieter",
    }
    if music_volume:
        actions.update({"sube el volumen": "louder", "baja el volumen": "quieter"})
    if words in actions:
        return MusicCommand(actions[words])
    if re.fullmatch(r"(?:pon|ponme|poner|reproduce|reproducir|toca|tocar) (?:un poco de )?(?:la )?musica(?: (?:navidena|de navidad|aleatoria))?", words):
        return MusicCommand("christmas" if words.endswith(("navidena", "navidad"))
                            else "shuffle" if words.endswith("aleatoria") else "play")
    if re.fullmatch(r"(?:deten|detener|para|parar|quita) (?:la )?musica", words):
        return MusicCommand("stop")
    if re.fullmatch(r"(?:pon|pasa|cambia a|pon la|pasa a la) siguiente(?: cancion)?", words):
        return MusicCommand("next")
    named = re.fullmatch(r"(?:pon|ponme|poner|reproduce|reproducir|toca) (.+)", words)
    if named and named[1] in {plain(path.stem) for path in songs()}:
        return MusicCommand("title", named[1])
    return None


def songs():
    return sorted((path for path in ROOT.iterdir() if path.is_file() and
                   path.suffix.casefold() in {".wav", ".mp3"}), key=lambda path: path.stem.casefold()) if ROOT.is_dir() else []


def blocks(path):
    """Read a limited chunk, condition it once per window and yield PCM blocks."""
    buffered = bytearray()
    gain = 1.

    def conditioned(data):
        nonlocal gain
        audio = samples(data)
        target = np.clip(.115 / max(rms(audio), .02), .4, 2)
        audio *= np.linspace(gain, target, len(audio), endpoint=False)
        gain = float(target)
        magnitude = np.abs(audio)
        compressed = np.minimum(magnitude, .19) + np.maximum(magnitude - .19, 0) / 3
        return pcm16(np.copysign(.70 * np.tanh(compressed / .70), audio))

    with av.open(str(path)) as source:
        resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
        for frame in source.decode(audio=0):
            for out in resampler.resample(frame):
                buffered.extend(out.to_ndarray().astype("<i2", copy=False).tobytes())
            while len(buffered) >= 16 * BLOCK:
                pcm = conditioned(bytes(buffered[:16 * BLOCK]))
                del buffered[:16 * BLOCK]
                yield from (pcm[i:i + BLOCK] for i in range(0, len(pcm), BLOCK))
        for out in resampler.resample(None):
            buffered.extend(out.to_ndarray().astype("<i2", copy=False).tobytes())
    if buffered:
        pcm = conditioned(bytes(buffered))
        yield from (pcm[i:i + BLOCK].ljust(BLOCK, b"\0") for i in range(0, len(pcm), BLOCK))


class Player:
    def __init__(self):
        self.queue = []
        self.index = 0
        self.audio = None
        self.festive_ms = 0
        self.paused = False
        self.position = 0
        self.last_request = read_preferences().get("music_request")

    def desktop_request(self, preferences):
        request = preferences.get("music_request")
        if isinstance(request, dict) and request != self.last_request:
            self.last_request = request
            if request.get("action") in {"play", "christmas", "shuffle", "pause", "stop", "resume", "next", "previous", "title", "playlist"}:
                return MusicCommand(request["action"], plain(request.get("title", "")),
                                    tuple(request.get("tracks", ())))
        return None

    def reset_audio(self):
        if self.audio is not None:
            self.audio.close()
        self.audio = None
        self.position = 0

    def perform(self, link, command, *, desktop=False, muted=False):
        while True:
            outcome = self._perform(link, command, desktop=desktop, muted=muted)
            if not isinstance(outcome, MusicCommand):
                return outcome
            command = outcome

    def _perform(self, link, command, *, desktop, muted):
        action = command.action
        if action in {"louder", "quieter"}:
            old = read_preferences().get("music_volume", .65)
            volume = min(1, max(0, old + (.10 if action == "louder" else -.10)))
            update_preferences(music_volume=volume)
            return f"Volumen de música al {round(volume * 100)} por ciento."
        if action == "stop":
            self.reset_audio()
            self.queue = []
            self.festive_ms = 0
            self.paused = False
            return "Música detenida."
        if action == "pause":
            return "La música está en pausa." if self.audio is not None else "No hay música en reproducción."
        if muted:
            return "La reproducción está desactivada en modo silencioso."
        if action in {"play", "christmas", "shuffle", "title", "playlist"}:
            available = songs()
            if action == "christmas":
                available = [path for path in available if path.stem in TITLES]
            elif action == "title":
                available = [path for path in available if plain(path.stem) == command.title]
            elif action == "shuffle":
                random.shuffle(available)
            elif action == "playlist":
                lookup = {path.stem: path for path in available}
                available = [lookup[title] for title in command.tracks if title in lookup]
            if not available:
                return "No encontré esa música en la biblioteca."
            self.reset_audio()
            self.queue, self.index = available, 0
            self.festive_ms = 0
        if not self.queue:
            return "No hay una lista de música seleccionada."
        if action in {"next", "previous"}:
            self.reset_audio()
            self.index = (self.index + (1 if action == "next" else -1)) % len(self.queue)
        if self.audio is None:
            self.audio = blocks(self.queue[self.index])
        print(f"Música: {self.queue[self.index].stem}", flush=True)
        try:
            if getattr(link, "hud", False) is True:
                title = self.queue[self.index].stem
                title = title.translate(str.maketrans({'"': "'", "\\": "/"}))
                title = "".join(char if 32 <= ord(char) <= 126 or 160 <= ord(char) <= 254
                                else " " for char in title).strip()
                title = (title[:42] + "...") if len(title) > 45 else title
                link.request(f"TITLE {title}", {b"OK TITLE"})
            with (link.writer if getattr(link, "hud", False) is True else nullcontext()):
                outcome, pending = self.transfer(link, desktop)
        except av.FFmpegError as exc:
            self.reset_audio()
            print(f"Error al decodificar música: {type(exc).__name__}", flush=True)
            return "No pude leer ese archivo de música."
        self.paused = outcome == "paused"
        if self.paused:
            return None
        self.reset_audio()
        if pending:
            return pending
        if outcome == "eof" and (self.index + 1 < len(self.queue) or
                                 getattr(link, "studio", False) is True and read_preferences().get("music_repeat")):
            return MusicCommand("next")
        return None

    def transfer(self, link, desktop):
        studio = getattr(link, "studio", False) is True
        mode = route() if studio else "yaku"
        try:
            if mode in ("laptop", "both"):
                with LaptopSink() as laptop:
                    return self.transfer_yaku(link, desktop, laptop, muted_hardware=mode=="laptop")
            return self.transfer_yaku(link, desktop, muted_hardware=mode=="silent")
        finally:
            if studio:
                publish(song=None)

    def music_status(self, link):
        if getattr(link, "studio", False) is True and self.queue:
            publish(song=self.queue[self.index].stem, music_seconds=self.position * .032,
                    session="Música", music_queue=[path.stem for path in self.queue[self.index:]])

    def transfer_yaku(self, link, desktop, laptop=None, *, muted_hardware=False):
        festive = bool(self.queue and self.queue[self.index].stem in TITLES and
                       read_preferences().get("festive_enabled", True)
                       and getattr(link, "hud", False) is True)
        if getattr(link, "hud", False) is True and getattr(link, "festive_music", None) is None:
            link.festive_music = link.request(
                "MUSIC CAPS", {b"OK MUSIC FESTIVE", b"OK MUSIC STANDARD", b"ERR INVALID_COMMAND"}
            ) == b"OK MUSIC FESTIVE"
        festive = festive and link.festive_music
        command = f"AUDIO MUSIC X {self.festive_ms}" if festive else "AUDIO MUSIC"
        link.request(command, {b"OK MUSIC 512"})
        self.music_status(link)
        studio = getattr(link, "studio", False) is True
        if studio and self.queue:
            chat_event("written", f"Reproduciendo {self.queue[self.index].stem}.")
        expected = "eof"
        request = None
        preferences = read_preferences()
        next_poll = 0.
        error = None
        previous_volume = None
        block_count = 0
        while True:
            line = link.read_line(time.monotonic() + 3)
            if line == b"OK MUSIC PAUSED":
                set_state(link, "LISTENING")
                if studio:
                    chat_event("written", "Música en pausa.")
                print(f"OK MUSIC PAUSED · {block_count} bloques enviados", flush=True)
                return "paused", None
            if line == b"OK MUSIC DONE":
                set_state(link, "IDLE")
                if error:
                    raise error
                print(f"OK MUSIC DONE · {block_count} bloques enviados", flush=True)
                return expected, request
            if line != b"BLOCK":
                raise ProtocolError(f"Error de reproducción musical: {line!r}")
            if studio and link.hud and getattr(link, "festive_music", False) and block_count % 32 == 12:
                # Read the installed panel through the existing diagnostic packet.
                link.serial.write(b"V")
                observed = link.read_line(time.monotonic() + 1)
                if observed and (match := re.fullmatch(rb"OK HUD VALUE (\d+)", observed)):
                    publish(visual=int(match[1]))
                if link.read_line(time.monotonic() + 1) != b"BLOCK":
                    raise ProtocolError("El ESP32 no reanudó el envío de música.")
            if time.monotonic() >= next_poll:
                preferences = read_preferences()
                next_poll = time.monotonic() + .12
                if desktop:
                    request = self.desktop_request(preferences)
                    if preferences.get("stop") or preferences.get("mode") == "silencioso":
                        request = MusicCommand("stop")
            if request is not None and request.action != "resume":
                expected = "control"
                packet = b"P" if request.action == "pause" else b"Q"
            else:
                request = None
                try:
                    block = next(self.audio)
                    profile = preferences.get("acoustic_profile", "interior")
                    volume = preferences.get("music_volume", .65) * PROFILES.get(profile, PROFILES["interior"])[1]
                    volume = np.clip(volume * preferences.get("yaku_volume", 1), 0, 1)
                    ramp = np.linspace(volume if previous_volume is None else previous_volume, volume, BLOCK // 2)
                    previous_volume = volume
                    output = (np.frombuffer(block, dtype="<i2") * ramp).astype("<i2")
                    packet = b"D" + (bytes(BLOCK) if muted_hardware else output.tobytes())
                    block_count += 1
                    self.position += 1
                    if laptop:
                        try:
                            laptop.write(scale(block, preferences.get("laptop_volume", 1) *
                                               preferences.get("laptop_music_volume", .65)), block=False)
                        except Full:
                            publish(audio_error="Búfer de laptop lleno durante la reproducción doble.")
                    if self.position % 8 == 1:
                        self.music_status(link)
                except StopIteration:
                    packet = b"Q"
                except (av.FFmpegError, OSError, ValueError) as exc:
                    error, packet = exc, b"Q"
            if link.serial.write(packet) != len(packet):
                raise ProtocolError("Escritura incompleta de música.")
            if festive and packet[:1] == b"D":
                self.festive_ms = (self.festive_ms + 32) % FESTIVE_CYCLE_MS


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", default="COM8")
    parser.add_argument("--track", choices=[path.stem for path in songs()])
    parser.add_argument("--list", action="store_true")
    parser.add_argument("--advanced-hmi", action="store_true")
    parser.add_argument("--face2", action="store_true", help="Muestra el título en Yaku 2.0")
    args = parser.parse_args()
    if args.list:
        print("\n".join(path.stem for path in songs()))
        return
    with open_link(args.port) as link:
        change_baud(link, 921600)
        if args.face2 or args.advanced_hmi:
            enable_advanced_panel(link, face2=args.face2)
        if args.face2:
            link.hud = link.request("HUD ON", {b"OK HUD"}) == b"OK HUD"
        result = Player().perform(link, MusicCommand("title", plain(args.track)) if args.track
                                  else MusicCommand("christmas"))
        if result:
            print(result)


if __name__ == "__main__":
    main()
