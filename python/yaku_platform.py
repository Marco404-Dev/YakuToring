"""Authenticated, local-only environmental queries shared by voice and Studio."""

import csv
import io
import json
import math
import re
import unicodedata
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from http.cookiejar import CookieJar
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import HTTPCookieProcessor, HTTPRedirectHandler, ProxyHandler, Request, build_opener

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / ".yaku/platform-link.json"
LIMA = timezone(timedelta(hours=-5))
MEASUREMENTS = (
    ("temperature", "temperature_C", "temperatura del agua", "°C", r"temperatura"),
    ("ph", "pH", "pH", "", r"\bph\b"),
    ("conductivity", "conductivity_mS_cm", "conductividad eléctrica", "mS/cm", r"conductividad"),
    ("pressure", "pressure_hPa", "presión atmosférica", "hPa", r"presion"),
    ("od_estimado_mg_l", "OD_predicho_mg_L", "OD estimado por ML", "mg/L", r"oxigeno|\bod\b"),
)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class Platform:
    def __init__(self, port, credentials, role="operator"):
        self.base = f"http://127.0.0.1:{int(port)}"
        self.credentials = credentials
        self.role = role
        self.csrf = None
        self.client = build_opener(ProxyHandler({}), HTTPCookieProcessor(CookieJar()), NoRedirect())

    def request(self, path, payload=None, *, raw=False, timeout=3):
        data = json.dumps(payload).encode() if payload is not None else None
        headers = {"Content-Type": "application/json", "Origin": self.base}
        if self.csrf:
            headers["X-CSRF-Token"] = self.csrf
        with self.client.open(Request(self.base + path, data, headers), timeout=timeout) as reply:
            content = reply.read(16_000_001)
        if len(content) > 16_000_000:
            raise ValueError("Respuesta demasiado grande")
        return content.decode("utf-8-sig") if raw else json.loads(content)

    def login(self):
        for block in Path(self.credentials).read_text(encoding="utf-8-sig").split("\n\n"):
            fields = dict(line.split(": ", 1) for line in block.splitlines() if ": " in line)
            if fields.get("Usuario") == self.role:
                result = self.request("/api/auth/login", {
                    "username": fields["Usuario"], "password": fields["Contraseña"],
                })
                self.csrf = result["csrf"]
                return
        raise ValueError("Cuenta local ausente")

    def get(self, path, *, raw=False):
        if not self.csrf:
            self.login()
        try:
            return self.request(path, raw=raw)
        except HTTPError as exc:
            if exc.code != 401:
                raise
        self.login()
        return self.request(path, raw=raw)


def topic(question):
    plain = "".join(c for c in unicodedata.normalize("NFD", question.lower())
                    if not unicodedata.combining(c))
    selected = [field for field in MEASUREMENTS if re.search(field[4], plain)]
    if re.search(r"modelos? (disponibles?|instalados?)|que modelos|lista.*modelos", plain):
        return "models", selected
    if re.search(r"estado .*boya|(?:como esta|funciona|esta conectada).*boya|"
                 r"boya.*(conectada|funciona)|senal (lora|de la boya)|ultimo paquete", plain):
        return "status", selected
    if selected and re.search(r"ultima hora|ultimos? 60 minutos", plain):
        return "comparison", selected
    if re.search(r"equilibrio|saturacion|\bod fisic", plain) and MEASUREMENTS[-1] in selected:
        return "physical", selected
    if re.search(r"historial|historic[oa]s?|registros anteriores|ultimas (lecturas|mediciones)|\bayer\b", plain):
        return "history", selected
    current = re.search(r"actual|hoy|ahora|en vivo|tiempo real|ultim|cuanto (mide|marca|es)|cual es|dime", plain)
    conceptual = re.search(r"que es|como (se |lo )?(mide|calcula)|por que", plain)
    if current and (selected or re.search(r"lectura|medicion|sensores|boya", plain)) and not conceptual:
        return "current", selected
    return None, selected


def number(value):
    try:
        parsed = float(value)
        return parsed if math.isfinite(parsed) else None
    except (TypeError, ValueError):
        return None


def values(row, selected, *, history=False):
    result = []
    for key, column, label, unit, _ in selected:
        amount = number(row.get(column if history else key))
        precision = 3 if key == "conductivity" else 2
        if amount is None:
            result.append(f"{label} sin dato")
        else:
            formatted = f"{amount:.{precision}f}".replace(".", ",")
            result.append(f"{label}: {formatted} {unit}".rstrip())
    return "; ".join(result)


def local_time(value):
    try:
        return datetime.fromisoformat(value).astimezone(LIMA).strftime(
            "%d/%m/%Y a las %H:%M:%S, hora de Perú")
    except (TypeError, ValueError):
        return "hora desconocida"


def packet_age(value, now):
    try:
        return (now - datetime.fromisoformat(value)).total_seconds()
    except (TypeError, ValueError):
        return float("inf")


def describe_age(age):
    seconds = max(0, round(age))
    minutes, seconds = divmod(seconds, 60)
    if minutes == 1:
        return "hace un minuto" + (f" y {seconds} s" if seconds else "")
    return f"hace {minutes} minutos" if minutes else f"hace {seconds} segundos"


def buoy_status(platform, row, status, age, fresh, now):
    receiver = "Receptor conectado" if status.get("connected") else "Receptor desconectado"
    if not math.isfinite(age) or age < -5:
        return f"{receiver}. Aún no hay un paquete con hora válida en esta sesión."
    recent = "Último paquete" if fresh else "Sin datos recientes. Último paquete"
    try:
        alerts = platform.get("/api/environment/anomalies").get("events", [])
        active = sum(not alert.get("reviewed") and 0 <= now.timestamp() * 1000 - alert["lastAt"] <= 300000
                     for alert in alerts if number(alert.get("lastAt")) is not None)
        alert_text = f"Alertas sin revisar en los últimos cinco minutos: {active}."
    except (OSError, ValueError, KeyError, TypeError):
        alert_text = "No pude comprobar las alertas recientes."
    return (f"{receiver}. {recent} {describe_age(age)}. {alert_text} "
            f"{values(row, MEASUREMENTS)}. Consulta el detalle en Monitoreo.")


def compare_hour(rows, field, now, stale_seconds):
    key, _, label, unit, _ = field
    samples = [(packet_age(row.get("at"), now), number(row.get(key))) for row in rows]
    samples = sorted(((age, value) for age, value in samples
                      if 0 <= age <= 3600 and value is not None), reverse=True)
    if len(samples) < 2:
        return f"No hay dos lecturas válidas de {label} en la última hora de esta sesión."
    first, last = samples[0], samples[-1]
    precision = 3 if key == "conductivity" else 2
    def decimal(value):
        return f"{value:.{precision}f}".replace(".", ",")
    result = (f"{label}: de {decimal(first[1])} a {decimal(last[1])} {unit}".rstrip()
              + f". Cambio: {decimal(last[1] - first[1])}.")
    gaps = (3600 - first[0] > stale_seconds or last[0] > stale_seconds or
            any(a[0] - b[0] > stale_seconds for a, b in zip(samples, samples[1:])))
    coverage = " Hay tramos sin lecturas disponibles." if gaps else ""
    return f"{result} Comparé {len(samples)} lecturas válidas de esta sesión.{coverage}"


def answer(platform, mode, selected, question):
    if mode == "models":
        laboratory = platform.get("/api/laboratory/models")
        adaptive = platform.get("/api/adaptive/models")
        lab_names = ", ".join(laboratory.get("models", {}))
        items = adaptive if isinstance(adaptive, list) else adaptive.get("models", [])
        names = [item.get("label") or item.get("name") or item.get("id") or item.get("key")
                 for item in items if isinstance(item, dict)]
        return ("Modelos de laboratorio: " + (lab_names or "sin catálogo") +
                ". Modelos adaptativos: " + (", ".join(str(name) for name in names if name) or "sin catálogo") + ".")
    if mode == "history":
        rows = list(csv.DictReader(io.StringIO(platform.get("/api/ml/export.csv", raw=True))))
        dated = [row for row in rows if row.get("timestamp_utc")]
        date_match = re.search(r"\b\d{4}-\d{2}-\d{2}\b", question)
        requested_day = None
        if date_match:
            try:
                requested_day = datetime.fromisoformat(date_match[0]).date()
            except ValueError:
                return "Indica una fecha válida con año, mes y día."
        elif re.search(r"\bayer\b", question.lower()):
            requested_day = datetime.now(LIMA).date() - timedelta(days=1)
        elif re.search(r"\bhoy\b", question.lower()):
            requested_day = datetime.now(LIMA).date()
        if requested_day:
            dated = [row for row in dated
                     if datetime.fromisoformat(row["timestamp_utc"]).astimezone(LIMA).date() == requested_day]
        if re.search(r"\b(promedio|media|semana|mes)\b", question.lower()):
            return "Puedo consultar los últimos registros guardados y filtrar por día. Los promedios y rangos todavía no están disponibles."
        if not dated:
            return "La plataforma no devolvió registros históricos guardados."
        recent = sorted(dated, key=lambda row: row["timestamp_utc"])[-2:]
        details = " ".join(f'{values(row, selected or MEASUREMENTS[:4], history=True)}. '
                           f'Registro del {local_time(row["timestamp_utc"])} '
                           f'(lote {row.get("lote_id") or "sin identificar"}).' for row in reversed(recent))
        return details
    state = platform.get("/api/state")
    rows = state.get("readings", [])
    row = rows[-1] if rows else {}
    status = state.get("status", {})
    now = datetime.now(timezone.utc)
    age = packet_age(row.get("at"), now)
    stale_seconds = number(state.get("staleSeconds")) or 30
    fresh = status.get("connected") and -5 <= age <= stale_seconds
    if mode == "status":
        return buoy_status(platform, row, status, age, fresh, now)
    if mode == "comparison":
        return " ".join(compare_hour(rows, field, now, stale_seconds) for field in selected)
    if mode == "physical":
        if not fresh:
            return "No hay un paquete reciente para calcular el oxígeno de equilibrio."
        explicit = re.search(r"salinidad(?:\s+de)?\s+(\d+(?:[.,]\d+)?)\s*(?:g\s*/\s*kg|ppt)\b",
                             question.lower())
        salinity = float(explicit[1].replace(",", ".")) if explicit else number(row.get("salinity"))
        if salinity is None:
            return "Falta salinidad explícita en gramos por kilogramo. La conductividad no basta para calcular el OD de equilibrio con estas lecturas."
        try:
            result = platform.request("/api/integration/equilibrium", {
                "temperature": number(row.get("temperature")), "pressure": number(row.get("pressure")),
                "salinity": salinity,
            })
        except HTTPError as exc:
            if exc.code != 422:
                raise
            return "Las condiciones ingresadas están fuera del dominio del modelo físico."
        origin = "indicada en la consulta" if explicit else "del paquete"
        equilibrium = f"{result['equilibriumMgL']:.2f}".replace(".", ",")
        return (f"El modelo Benson–Krause calcula {equilibrium} mg/L de OD de equilibrio "
                f"con salinidad {origin} de {salinity:g} g/kg. Depende de la temperatura y presión reportadas. "
                "Es un cálculo físico.")
    if not row:
        return "YakuToring todavía no tiene lecturas de la boya en esta sesión."
    result = f"{values(row, selected or MEASUREMENTS)}."
    if not fresh:
        result = "Sin paquetes recientes. Último dato: " + result
    if MEASUREMENTS[-1] in (selected or MEASUREMENTS) and number(row.get("od_estimado_mg_l")) is not None:
        ml = state.get("ml", {}).get("liveOD") or {}
        description = "Es una estimación experimental de ML."
        if ml.get("packet") == row.get("packet") and "fuera" in ml.get("status", "").lower():
            description += " Las entradas quedaron fuera del rango del modelo."
        result += " " + description
    timing = f"Paquete recibido {describe_age(age)}." if math.isfinite(age) and age >= -5 else "Hora del paquete no disponible."
    return f"{result} {timing}"


@lru_cache(maxsize=2)
def platform_session(port, credentials):
    return Platform(port, credentials)


def local_config():
    try:
        return json.loads(CONFIG.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return {}


def platform_answer(question):
    mode, selected = topic(question)
    if not mode:
        return None
    try:
        config = local_config()
        return answer(platform_session(config["port"], config["credentials"]), mode, selected, question)
    except (OSError, URLError, ValueError, KeyError, TypeError):
        return "Ahora no pude consultar la plataforma local de YakuToring. Revisa que esté iniciada y que la cuenta de consulta tenga acceso."


def scientific_answer(question):
    config = local_config()
    try:
        platform = platform_session(config["port"], config["credentials"])
        if not platform.csrf:
            platform.login()
        for attempt in range(2):
            try:
                result = platform.request("/api/research-agent/chat", {"question": question}, timeout=85)
                return result["answer"], result.get("trace", [])
            except HTTPError as exc:
                if exc.code != 401 or attempt:
                    raise
                platform.login()
    except (OSError, ValueError, KeyError, TypeError):
        return "No pude completar la consulta científica en la plataforma local.", []
