"""Local scheduler for Yaku's visual behavior. Callers own the serial link."""

from collections import deque
from dataclasses import dataclass
from datetime import datetime
import random
import re
import unicodedata


@dataclass(frozen=True)
class Activity:
    label: str
    face: str
    category: str
    duration: tuple[float, float]
    weight: int


ACTIVITIES = {
    "atenta": Activity("observando y parpadeando", "IDLE", "básica", (2, 4), 6),
    "alegria": Activity("sonriendo", "HAPPY", "emocional", (.9, 2), 4),
    "concentracion": Activity("practicando mi expresión de concentración", "THINKING", "emocional", (1.3, 3), 3),
    "somnolencia": Activity("descansando con los ojos cerrados", "SLEEP", "básica", (1.2, 2.8), 2),
}
PANEL_ACTIVITIES = {
    "pelota": Activity("jugando con la pelota", "PELOTA", "recreativa", (4, 7), 6),
    "burbujas": Activity("observando burbujas", "BURBUJAS", "recreativa", (4, 8), 5),
    "planta": Activity("regando una planta", "PLANTA", "ambiental", (5, 9), 5),
    "sueno": Activity("soñando con burbujas", "SUENO", "descanso", (5, 9), 1),
}
PANEL_WEIGHTS = {
    "equilibrada": (1, 1, 1, 1),
    "juguetona": (3, 2, .6, .5),
    "tranquila": (.4, .8, 3, 2),
    "curiosa": (.75, 2, 2, .8),
    "profesional": (.15, .5, 2, .7),
}
PROFILES = {
    "equilibrada": (1, (1, 1, 1, 1)),
    "juguetona": (.65, (1, 3, .7, .6)),
    "tranquila": (1.6, (3, .8, .8, 2)),
    "curiosa": (.85, (1, 1, 3, .6)),
    "profesional": (2, (2, .25, 2, 1)),
}
MODES = ("mascota", "presentacion", "silencioso", "descanso")
DEFAULTS = {"personality": "equilibrada", "mode": "mascota", "autonomous": True,
            "frequency": 1.0, "attention_seconds": 20, "variety_seconds": 60,
            "drowsy_seconds": 180, "autonomous_sleep_seconds": 300, "lip_sync": False,
            "expression_intensity": 1.0, "brightness": 100,
            "activity_filter": tuple(ACTIVITIES | PANEL_ACTIVITIES), "activity_min": 4, "activity_max": 12,
            "activity_start_hour": 0, "activity_end_hour": 24, "activity_probability": 1.0}


class Behavior:
    def __init__(self, now, preferences=None, rng=None, *, test_cadence=False):
        self.rng = rng if rng is not None else random.Random()
        self.config = dict(DEFAULTS)
        self.configure(preferences or {})
        self.started = now
        self.next_at = now
        self.until = now
        self.history = deque(maxlen=3)
        self.activity = None
        self.interrupted = None
        self.forced_sleep = False
        self.test_cadence = test_cadence
        self.panel = False
        self.queued_activity = None

    def schedule(self, key, now):
        if self.panel and key in PANEL_ACTIVITIES:
            self.activity = None
            self.queued_activity = key
            self.next_at = now
            return True
        return False

    def catalog(self):
        return ACTIVITIES | PANEL_ACTIVITIES if self.panel else ACTIVITIES

    def configure(self, values):
        candidate = self.config | {k: values[k] for k in DEFAULTS if k in values}
        bounds = [candidate[name] for name in (
            "attention_seconds", "variety_seconds", "drowsy_seconds", "autonomous_sleep_seconds")]
        valid = (candidate["personality"] in PROFILES and candidate["mode"] in MODES
                 and isinstance(candidate["frequency"], (float, int))
                 and .25 <= candidate["frequency"] <= 3
                 and isinstance(candidate["expression_intensity"], (int, float))
                 and 0 <= candidate["expression_intensity"] <= 1
                 and set(candidate["activity_filter"]) <= set(ACTIVITIES | PANEL_ACTIVITIES)
                 and 1 <= candidate["activity_min"] <= candidate["activity_max"] <= 120
                 and 0 <= candidate["activity_start_hour"] <= 23
                 and 0 <= candidate["activity_end_hour"] <= 24
                 and 0 <= candidate["activity_probability"] <= 1
                 and all(isinstance(value, (int, float)) for value in bounds)
                 and 0 <= bounds[0] <= bounds[1] <= bounds[2] <= bounds[3] <= 3600)
        if valid:
            self.config = candidate

    def reset(self, now, *, sleep=False):
        self.started = self.next_at = self.until = now
        self.activity = None
        self.forced_sleep = sleep

    def interrupt(self):
        self.interrupted = self.activity
        self.activity = None

    def tick(self, now):
        elapsed = now - self.started
        catalog = self.catalog()
        if self.queued_activity:
            self.activity, self.queued_activity = self.queued_activity, None
            self.until = now + self.rng.uniform(*catalog[self.activity].duration)
            self.next_at = self.until + 5
            return catalog[self.activity].face
        if self.activity in PANEL_ACTIVITIES and now < self.until:
            return catalog[self.activity].face
        if self.forced_sleep or self.config["mode"] == "descanso" or elapsed >= self.config["autonomous_sleep_seconds"]:
            self.activity = None
            return "SLEEP"
        start, end = self.config["activity_start_hour"], self.config["activity_end_hour"]
        hour = datetime.now().hour
        within_hours = start <= hour < end if start <= end else hour >= start or hour < end
        if (not self.config["autonomous"] or not within_hours or
                elapsed < self.config["attention_seconds"]):
            self.activity = None
            return "IDLE"
        if self.activity is not None and now < self.until:
            return ACTIVITIES[self.activity].face
        self.activity = None
        if now < self.next_at:
            return "IDLE"
        probability = self.config["activity_probability"]
        if probability < 1 and self.rng.random() >= probability:
            self.next_at = now + self.rng.uniform(self.config["activity_min"], self.config["activity_max"])
            return "IDLE"
        keys = list(catalog)
        if elapsed < self.config["variety_seconds"]:
            keys.remove("somnolencia")
        if elapsed >= self.config["drowsy_seconds"]:
            keys = ["atenta", "somnolencia"] + (["sueno"] if self.panel else [])
        profile = "profesional" if self.config["mode"] == "presentacion" else self.config["personality"]
        scale, weights = PROFILES[profile]
        multipliers = dict(zip(ACTIVITIES, weights)) | dict(zip(PANEL_ACTIVITIES, PANEL_WEIGHTS[profile]))
        if profile == "profesional" or self.config["expression_intensity"] == 0:
            keys = [key for key in keys if key != "alegria"]
        if self.test_cadence:
            keys = [key for key in keys if key != "atenta"]
        keys = [key for key in keys if key in self.config["activity_filter"]]
        if not keys:
            return "IDLE"
        choices = [key for key in keys if key not in self.history]
        choices = choices or [key for key in keys if not self.history or key != self.history[-1]] or keys
        self.activity = self.rng.choices(choices, [
            catalog[key].weight * multipliers[key] *
            (self.config["expression_intensity"] if key == "alegria" else 1) for key in choices
        ])[0]
        self.history.append(self.activity)
        self.until = now + self.rng.uniform(*catalog[self.activity].duration)
        if self.test_cadence:
            self.next_at = now + self.rng.uniform(5, 10)
        else:
            self.next_at = self.until + self.rng.uniform(
                self.config["activity_min"], self.config["activity_max"]) * scale / self.config["frequency"]
        return catalog[self.activity].face


def plain(text):
    normalized = unicodedata.normalize("NFD", text.casefold())
    return " ".join(re.findall(r"\w+", "".join(c for c in normalized if not unicodedata.combining(c))))


def intent(text):
    words = plain(text).removeprefix("yaku ").removesuffix(" yaku")
    if words in {"buenas noches", "hasta luego", "duermete", "descansa", "eso es todo", "gracias"}:
        return "sleep", None
    if words in {"despierta", "sonrie", "que estas haciendo", "que animaciones puedes hacer", "cambia de personalidad"}:
        return words, None
    if words in {"juega", "juega con la pelota", "baila", "lee un libro", "juega con burbujas", "cuida la planta"}:
        key = {"juega": "pelota", "juega con la pelota": "pelota",
               "juega con burbujas": "burbujas", "cuida la planta": "planta"}.get(words)
        return ("animation", key) if key else ("pending", words)
    for field, prefix, options in (("mode", "activa el modo ", MODES),
                                   ("personality", "cambia a personalidad ", PROFILES)):
        value = words.removeprefix(prefix)
        if words.startswith(prefix) and value in options:
            return field, value
    return None


def reaction(text):
    words = plain(text)
    if any(term in words for term in ("pregunta dificil", "te equivocaste", "estoy triste")):
        return "THINKING"
    if any(term in words for term in ("buenos dias", "muy inteligente", "excelente trabajo",
                                      "cuentame un chiste", "quieres jugar")):
        return "HAPPY"
    return None
