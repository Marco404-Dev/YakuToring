"""Native CatBoost packages and environmental matching in canonical units."""
import base64
import csv
import io
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import tempfile
import time
import zipfile

from catboost import CatBoostRegressor
import numpy as np

FEATURES = ["temperatura_c", "ph", "conductividad_ms_cm", "presion_hpa"]
UNITS = ["°C", "pH", "mS/cm", "hPa"]
TARGET = "od_mg_l"
SCHEMA = {"features": dict(zip(FEATURES, UNITS)), "target": {TARGET: "mg/L"}}
REQUIRED = {"metadata.json", "metrics.json", "feature_schema.json", "environment_profile.json", "model.cbm"}
OPTIONAL = {"validation_predictions.csv", "error_profile.json"}
WARNING = ("Las condiciones ambientales registradas se encuentran fuera de los rangos representados "
           "por los modelos disponibles. La predicción podría presentar una incertidumbre elevada")
ROOT = Path(__file__).resolve().parent


def storage():
    return Path(os.getenv("YAKUTORING_MODEL_PATH", ROOT.parent / ".local/adaptive-models"))


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, allow_nan=False, indent=2), encoding="utf-8")


def checksum(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def identifier(value):
    if not isinstance(value, str) or not re.fullmatch(r"[a-z0-9][a-z0-9_.-]{0,63}", value):
        raise ValueError("Identificador o versión inválidos.")
    return value


def profile(x):
    x = np.asarray(x, dtype=float)
    size = x.shape[1]
    center = x.mean(axis=0)
    scale = np.maximum(x.std(axis=0), [0.1, 0.05, 0.01, 0.5][:size])
    z = (x - center) / scale
    inverse = np.linalg.inv(.85 * np.cov(z, rowvar=False) + .15 * np.eye(size))
    return {"center": center.tolist(), "scale": scale.tolist(), "inverse": inverse.tolist(),
            "minimum": x.min(axis=0).tolist(), "maximum": x.max(axis=0).tolist(),
            "radius": max(1., float(np.quantile(distance(z, inverse), .99)))}


def distance(z, inverse):
    return np.sqrt(np.maximum(0, np.einsum("...i,ij,...j->...", z, inverse, z)))


def load(directory):
    meta = read_json(directory / "metadata.json")
    features = meta.get("features", FEATURES)
    if features not in (FEATURES[:3], FEATURES):
        raise ValueError("Predictores incompatibles.")
    size = len(features)
    key = f"{identifier(meta['id'])}@{identifier(meta['version'])}"
    if (type(meta.get("format")) is not int or meta["format"] != 1
            or meta["status"] not in {"experimental", "evaluated", "operational"}
            or meta["conductivity"] not in {"specific_25c", "device_provisional"}
            or any(not isinstance(meta.get(field), str) or not meta[field].strip()
                   for field in ("name", "environment", "source", "trainedAt"))
            or read_json(directory / "feature_schema.json") != {**SCHEMA, "features": dict(zip(features, UNITS))}
            or checksum(directory / "model.cbm") != meta["sha256"]):
        raise ValueError("Metadatos, esquema o integridad del modelo inválidos.")
    if datetime.fromisoformat(meta["trainedAt"]).utcoffset() is None:
        raise ValueError("La fecha de entrenamiento requiere zona horaria.")
    model = CatBoostRegressor().load_model(str(directory / "model.cbm"))
    if model.feature_names_ != features:
        raise ValueError("El archivo CatBoost tiene entradas incompatibles.")
    p = read_json(directory / "environment_profile.json")
    for field in ("center", "scale", "minimum", "maximum", "inverse", "radius"):
        data = np.asarray(p[field], dtype=float)
        expected = (size, size) if field == "inverse" else () if field == "radius" else (size,)
        if data.shape != expected or not np.isfinite(data).all():
            raise ValueError("Perfil ambiental inválido.")
        p[field] = data
    if (np.any(p["scale"] <= 0) or p["radius"] <= 0 or np.any(p["minimum"] > p["maximum"])
            or not np.allclose(p["inverse"], p["inverse"].T)
            or min(np.linalg.eigvalsh(p["inverse"])) <= 0):
        raise ValueError("Escalas o covarianza ambiental inválidas.")
    metrics = read_json(directory / "metrics.json")
    json.dumps(metrics, allow_nan=False)
    if not isinstance(metrics, dict):
        raise ValueError("Métricas inválidas.")
    evaluation = []
    if metrics.get("independent") is True and (directory / "validation_predictions.csv").is_file():
        with (directory / "validation_predictions.csv").open(encoding="utf-8", newline="") as handle:
            for row in csv.DictReader(handle):
                evaluation.append([float(row[k]) for k in [*features, "absolute_error"]])
    evaluation = np.asarray(evaluation, dtype=float).reshape((-1, size + 1))
    if not np.isfinite(evaluation).all() or np.any(evaluation[:, -1] < 0):
        raise ValueError("Registros de evaluación inválidos.")
    if metrics.get("independent") is True:
        if (type(metrics.get("n")) is not int or metrics["n"] != len(evaluation) or len(evaluation) < 3
                or not all(type(metrics.get(field)) in (int, float) and metrics[field] >= 0 for field in ("mae", "rmse"))):
            raise ValueError("La evaluación independiente no coincide con sus métricas.")
        error = evaluation[:, -1]
        if not np.allclose([metrics["mae"], metrics["rmse"]], [error.mean(), np.sqrt(np.mean(error ** 2))]):
            raise ValueError("MAE o RMSE no coincide con los errores individuales.")
    if meta["status"] in {"evaluated", "operational"} and not len(evaluation):
        raise ValueError("El estado de evaluación requiere registros de prueba.")
    if meta["status"] == "operational" and (
            len(evaluation) < 10 or not isinstance(meta.get("validation"), str)
            or len(meta["validation"].strip()) < 10
            or type(metrics.get("medianBaselineMae")) not in (int, float)
            or metrics["mae"] >= metrics["medianBaselineMae"]):
        raise ValueError("La promoción operativa requiere evaluación suficiente y superar la mediana.")
    return key, (meta, model, p, metrics, evaluation, directory)


def publish(directory, destination):
    key, _ = load(directory)
    target = destination / key
    if target.exists():
        raise ValueError("La versión ya existe. Importa una nueva versión.")
    directory.rename(target)
    return key


def import_zip(filename, destination):
    destination.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(filename) as archive, tempfile.TemporaryDirectory(dir=destination) as temporary:
        directory = Path(temporary) / "package"
        directory.mkdir()
        entries = archive.infolist()
        names = {entry.filename for entry in entries}
        if (len(names) != len(entries) or not REQUIRED <= names <= REQUIRED | OPTIONAL
                or sum(entry.file_size for entry in entries) > 32_000_000
                or any(stat.S_IFMT(entry.external_attr >> 16) not in (0, stat.S_IFREG)
                       for entry in entries)):
            raise ValueError("ZIP inválido. Usa archivos permitidos en la raíz y un máximo de 32 MB.")
        for entry in entries:
            (directory / entry.filename).write_bytes(archive.read(entry))
        return publish(directory, destination)


def import_configured_models(destination, environment=None):
    """Install native packages supplied with the deployment, without bundling datasets."""
    environment = os.environ if environment is None else environment
    chunks = {}
    for key, value in environment.items():
        match = re.fullmatch(r"YAKUTORING_MODEL_BUNDLE_([A-Z0-9_]+)_(\d{3})", key)
        if match:
            name, position = match.groups()
            chunks.setdefault(name, {})[int(position)] = value
    for name, parts in chunks.items():
        order = sorted(parts)
        if order != list(range(len(order))) or sum(len(parts[i]) for i in order) > 2_000_000:
            raise ValueError(f"Paquete de despliegue incompleto o demasiado grande: {name}.")
        payload = base64.b64decode("".join(parts[i] for i in order), validate=True)
        destination.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=destination) as temporary:
            staged = Path(temporary) / "registry"
            key = import_zip(io.BytesIO(payload), staged)
            target = destination / key
            if target.exists():
                if any(not (target / entry.name).is_file() or checksum(target / entry.name) != checksum(entry)
                       for entry in (staged / key).iterdir()):
                    raise ValueError(f"La versión configurada {key} difiere del paquete instalado.")
            else:
                (staged / key).rename(target)


class Registry:
    def __init__(self, db, directories=None, baseline=None):
        self.db = db
        self.directories = directories if directories is not None else [ROOT / "models/adaptive", storage()]
        self.packages = {}
        self.cache = {}
        self.errors = []
        self.active = None
        self.challenger = None
        self.streak = 0
        self.baseline = baseline
        self.last_scan = 0
        db.execute("CREATE TABLE IF NOT EXISTS adaptive_disabled (key TEXT PRIMARY KEY)")
        db.execute("CREATE TABLE IF NOT EXISTS adaptive_selection (id INTEGER PRIMARY KEY, key TEXT)")
        self.scan()

    def scan(self):
        packages, cache, errors = {}, {}, []
        if self.baseline:
            key, package = self.baseline
            packages[key] = package
        for root in self.directories:
            for directory in sorted(root.glob("*/")):
                manifest = directory / "metadata.json"
                if not manifest.is_file():
                    continue
                try:
                    revision = tuple((entry.name, entry.stat().st_mtime_ns, entry.stat().st_size)
                                     for entry in sorted(directory.iterdir()) if entry.is_file())
                    saved = self.cache.get(directory)
                    result = saved[1] if saved and saved[0] == revision else load(directory)
                    key, package = result
                    if key in packages:
                        raise ValueError("Versión duplicada")
                    packages[key] = package
                    cache[directory] = (revision, result)
                except Exception as error:
                    errors.append(f"{directory.name}: {error}"[:240])
        self.packages, self.cache, self.errors = packages, cache, errors
        self.last_scan = time.monotonic()

    def disabled(self):
        return {row[0] for row in self.db.execute("SELECT key FROM adaptive_disabled")}

    def settings(self, action, key=None):
        self.scan()
        if key is not None and key not in self.packages:
            raise ValueError("Modelo desconocido.")
        with self.db:
            if action == "select":
                if key in self.disabled():
                    raise ValueError("Activa el modelo antes de seleccionarlo.")
                self.db.execute("INSERT OR REPLACE INTO adaptive_selection VALUES (1,?)", (key,))
            elif action == "disable" and key:
                self.db.execute("INSERT OR IGNORE INTO adaptive_disabled VALUES (?)", (key,))
                self.db.execute("DELETE FROM adaptive_selection WHERE key=?", (key,))
            elif action == "enable" and key:
                self.db.execute("DELETE FROM adaptive_disabled WHERE key=?", (key,))
            else:
                raise ValueError("Acción inválida.")

    def describe(self):
        disabled = self.disabled()
        selection = self.db.execute("SELECT key FROM adaptive_selection WHERE id=1").fetchone()
        return {"models": [{"key": key, **meta, "metrics": metrics, "enabled": key not in disabled}
                           for key, (meta, _, _, metrics, _, _) in self.packages.items()],
                "manual": selection[0] if selection else None, "errors": self.errors}

    def predict(self, rows, conductivity, advance=False, timestamp=None):
        if time.monotonic() - self.last_scan >= 5:
            self.scan()
        state = self.describe()
        matrix = np.asarray(rows, dtype=float)
        if (matrix.ndim != 2 or matrix.shape[1] not in (3, 4) or len(matrix) > 60
                or not np.isfinite(matrix[:, :3]).all()
                or np.any(matrix < [-55, 0, 0, .01][:matrix.shape[1]])
                or np.any(matrix > [125, 14, np.inf, 2000][:matrix.shape[1]])
                or np.isinf(matrix).any()):
            raise ValueError("Se requieren hasta 60 lecturas completas y válidas.")
        ranking = []
        for item in state["models"]:
            key = item["key"]
            meta, model, p, metrics, evaluation, _ = self.packages[key]
            if not item["enabled"] or meta["conductivity"] != conductivity:
                continue
            size = len(p["center"])
            if matrix.shape[1] < size or not np.isfinite(matrix[-1, :size]).all():
                continue
            usable = matrix[np.isfinite(matrix[:, :size]).all(axis=1), :size]
            current = usable[-1]
            z = (usable - p["center"]) / p["scale"]
            ratios = distance(z, p["inverse"]) / p["radius"]
            ood = bool(ratios[-1] > 1 or np.median(ratios) > 1
                       or np.any(current < p["minimum"]) or np.any(current > p["maximum"]))
            nearby = distance((evaluation[:, :size] - current) / p["scale"], p["inverse"]) <= p["radius"] / 2
            count = int(nearby.sum())
            prediction = (model(current, timestamp) if callable(model)
                          else float(model.predict(current, thread_count=1)))
            input_ranges = [{"feature": feature, "value": float(value), "minimum": float(lo),
                             "maximum": float(hi), "outside": bool(value < lo or value > hi)}
                            for feature, value, lo, hi in zip(FEATURES[:size], current, p["minimum"], p["maximum"])]
            ranking.append({"key": key, "name": meta["name"], "status": meta["status"], "ood": ood,
                            "inputRanges": input_ranges,
                            "compatibility": float(100 * np.exp(-np.median(ratios) ** 2)),
                            "predictionMgL": prediction if prediction is not None and np.isfinite(prediction) else None,
                            "globalMae": metrics.get("mae") if metrics.get("independent") else None,
                            "localCount": count, "localMae": float(evaluation[nearby, -1].mean()) if count >= 10 and not ood else None})
        status_rank = {"operational": 0, "evaluated": 1, "experimental": 2}
        ranking.sort(key=lambda row: (row["ood"], status_rank[row["status"]],
                                      row["localMae"] is None, row["localMae"] or 0, -row["compatibility"]))
        eligible = [row["key"] for row in ranking if not row["ood"] and row["status"] == "operational"]
        recommended = eligible[0] if eligible else next(
            (row["key"] for row in ranking if not row["ood"] and row["status"] == "evaluated"), None)
        operational = eligible[0] if eligible else None
        if advance:
            if self.active not in eligible:
                self.active, self.challenger, self.streak = operational, None, 0
            elif operational != self.active:
                self.streak = self.streak + 1 if recommended == self.challenger else 1
                self.challenger = recommended
                if self.streak >= 3:
                    self.active, self.challenger, self.streak = recommended, None, 0
            else:
                self.challenger, self.streak = None, 0
        selected = state["manual"] or (self.active if advance else operational)
        match = next((row for row in ranking if row["key"] == selected), None)
        automatic_key = self.active if advance else operational
        automatic_match = next((row for row in ranking if row["key"] == automatic_key), None)
        prediction = match["predictionMgL"] if match else None
        return {"ranking": ranking, "recommended": recommended, "selected": match, "automaticSelected": automatic_match,
                "predictionMgL": prediction, "warning": WARNING if not recommended or (match and match["ood"]) else None,
                "window": len(matrix)}
