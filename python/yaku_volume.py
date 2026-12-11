"""Local volume preferences and a bounded speech compressor."""

import json
import os
from pathlib import Path
import re
import tempfile
import time
import unicodedata

import numpy as np

STATE = Path(__file__).resolve().parents[1] / ".yaku"
PREFERENCES = STATE / "preferences.json"
RUNTIME = STATE / "runtime.json"


def read_preferences():
    try:
        values = json.loads(PREFERENCES.read_text(encoding="utf-8"))
        return values if isinstance(values, dict) else {}
    except (OSError, ValueError):
        return {}


def write_state(path, values):
    STATE.mkdir(exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=STATE,
                                     delete=False) as handle:
        json.dump(values, handle)
    temporary = Path(handle.name)
    try:
        for attempt in range(5):
            try:
                os.replace(temporary, path)
                return
            except PermissionError:
                if attempt == 4:
                    raise
                time.sleep(.025)
    finally:
        temporary.unlink(missing_ok=True)


def update_preferences(**changes):
    write_state(PREFERENCES, read_preferences() | changes)


def volume_command(text, current):
    plain = "".join(c for c in unicodedata.normalize("NFD", text.lower())
                    if not unicodedata.combining(c))
    plain = plain.strip(" .¿?¡!")
    percent = re.fullmatch(r"(?:establece el volumen al|volumen al) (\d{1,3})\s*(?:%|por ciento)?", plain)
    spoken = re.fullmatch(r"(?:establece el volumen al|volumen al) (diez|veinte|treinta|cuarenta|"
                          r"cincuenta|sesenta|setenta|ochenta|noventa|cien)\s*(?:%|por ciento)?", plain)
    if spoken:
        tens = "diez veinte treinta cuarenta cincuenta sesenta setenta ochenta noventa cien".split()
        return (tens.index(spoken[1]) + 1) / 10, True
    if percent:
        value = int(percent[1])
        return min(value, 100) / 100, value <= 100
    commands = {"sube el volumen": min(1, current + .10), "baja el volumen": max(0, current - .10),
                "volumen maximo": 1, "cual es tu volumen actual": current}
    if plain in commands:
        return commands[plain], True
    return None


def condition(pcm, volume=1.0, gain=1.0):
    if not 0 <= volume <= 1 or not .5 <= gain <= 2:
        raise ValueError("Volumen 0–1 y ganancia 0,5–2.")
    audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
    if not audio.size:
        return b""
    active = audio[np.abs(audio) > .012]
    if active.size:
        rms = float(np.sqrt(np.mean(active ** 2)))
        audio *= min(3, .14 / rms)
    # Soft knee followed by a smooth ceiling, with unity behavior for quiet speech.
    magnitude = np.abs(audio)
    compressed = np.minimum(magnitude, .18) + np.maximum(magnitude - .18, 0) / 3
    limited = .70 * np.tanh(compressed * gain / .70)
    result = np.copysign(limited * volume, audio)
    return np.rint(result * 32767).astype("<i2").tobytes()
