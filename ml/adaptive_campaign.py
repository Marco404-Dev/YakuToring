"""Attach measured OD to captured packets and train in a background thread."""
from concurrent.futures import ThreadPoolExecutor
import csv
from datetime import datetime, timezone
import io
import json
import math
import uuid

import pandas as pd

from adaptive import FEATURES, TARGET, storage
from train_adaptive import train


class Campaigns:
    def __init__(self, db, conductivity="device_provisional"):
        self.db = db
        self.conductivity = conductivity
        self.executor = ThreadPoolExecutor(max_workers=1)
        self.future = None
        self.job_id = None
        with db:
            db.execute("""CREATE TABLE IF NOT EXISTS campaign_reference (
                capture_id TEXT PRIMARY KEY, od REAL NOT NULL, observed_at TEXT NOT NULL,
                sample_group TEXT NOT NULL, source TEXT NOT NULL)""")
            db.execute("""CREATE TABLE IF NOT EXISTS adaptive_jobs (
                id TEXT PRIMARY KEY, session INTEGER NOT NULL, status TEXT NOT NULL, result TEXT)""")
            db.execute("UPDATE adaptive_jobs SET status='interrupted' WHERE status='running'")
            db.execute("""CREATE TABLE IF NOT EXISTS home_probe_comparisons (
                stream TEXT NOT NULL, reading INTEGER NOT NULL, model TEXT NOT NULL,
                payload TEXT NOT NULL, PRIMARY KEY(stream, reading, model))""")

    def home_reference(self, comparison, training):
        payload = json.dumps(comparison, allow_nan=False)
        values = (comparison["stream"], comparison["reading"]["id"], comparison["model"], payload)
        existing = self.db.execute(
            "SELECT payload FROM home_probe_comparisons WHERE stream=? AND reading=? AND model=?",
            values[:3]).fetchone()
        if existing and existing[0] != payload:
            raise ValueError("Ya existe una comparación distinta para esta lectura y modelo.")
        statement = "INSERT OR IGNORE INTO home_probe_comparisons VALUES (?,?,?,?)"
        if training:
            self.reference(training["session"], training["row"], comparison_write=(statement, values))
        else:
            with self.db:
                self.db.execute(statement, values)
        return {"saved": True, "training": bool(training), "differenceMgL": comparison["differenceMgL"]}

    def records(self, session):
        if not self.db.execute("SELECT 1 FROM collection_sessions WHERE id=?", (session,)).fetchone():
            raise ValueError("Campaña desconocida.")
        keys = ["capture_id", "at", *FEATURES, TARGET, "observed_at", "group", "source", "ec_status"]
        return [dict(zip(keys, row)) for row in self.db.execute("""
            SELECT s.capture_id,s.at,s.temperature,s.ph,s.conductivity,s.pressure,
                   r.od,r.observed_at,r.sample_group,r.source,s.ec_status
            FROM collection_samples s LEFT JOIN campaign_reference r USING(capture_id)
            WHERE s.session_id=? ORDER BY s.number
        """, (session,))]

    def reference(self, session, row=None, csv_text=None, comparison_write=None):
        keys = ["capture_id", TARGET, "observed_at", "group"]
        if csv_text is not None:
            reader = csv.DictReader(io.StringIO(csv_text.lstrip("\ufeff")), strict=True)
            if reader.fieldnames != keys:
                raise ValueError("Encabezado requerido: " + ",".join(keys))
            rows = list(reader)
        else:
            rows = [row]
        if not rows:
            raise ValueError("Agrega al menos una referencia.")
        captures = {record["capture_id"]: record["at"] for record in self.records(session)}
        values = []
        seen = set()
        for row in rows:
            if not isinstance(row, dict) or set(row) != set(keys):
                raise ValueError("Formato de referencia inválido.")
            capture, od, observed, group = (row[key] for key in keys)
            if not isinstance(capture, str) or capture not in captures or capture in seen:
                raise ValueError("Identificador de captura repetido o ajeno a la campaña.")
            seen.add(capture)
            if isinstance(od, bool) or od is None or not math.isfinite(float(od)) or not 0 <= float(od) <= 50:
                raise ValueError("OD medido inválido.")
            at = datetime.fromisoformat(observed)
            if at.utcoffset() is None or abs((at - datetime.fromisoformat(captures[capture])).total_seconds()) > 900:
                raise ValueError("Fecha de referencia con zona horaria y a menos de 15 minutos de la captura.")
            if not isinstance(group, str) or not group.strip() or len(group) > 120:
                raise ValueError("Identifica la muestra física o sesión independiente.")
            values.append((capture, float(od), at.astimezone(timezone.utc).isoformat(), group.strip().casefold(),
                           "csv_reference" if csv_text is not None else "manual_probe"))
        with self.db:
            if comparison_write:
                existing = self.db.execute(
                    "SELECT capture_id,od,observed_at,sample_group,source FROM campaign_reference WHERE capture_id=?",
                    (values[0][0],)).fetchone()
                if existing and existing != values[0]:
                    raise ValueError("Esta captura ya tiene otra referencia. Revísala en la campaña.")
                self.db.execute(*comparison_write)
            self.db.executemany("INSERT OR REPLACE INTO campaign_reference VALUES (?,?,?,?,?)", values)
        return {"saved": len(values)}

    def job(self, session, start=False, transfer=None):
        if self.future is not None and self.future.done():
            try:
                status, result = "complete", self.future.result()
            except Exception as error:
                status, result = "error", {"message": str(error)[:240]}
            with self.db:
                self.db.execute("UPDATE adaptive_jobs SET status=?,result=? WHERE id=?",
                                (status, json.dumps(result, allow_nan=False), self.job_id))
            self.future = self.job_id = None
        if start:
            if self.future is not None:
                raise ValueError("Ya hay un entrenamiento en curso.")
            rows = [row for row in self.records(session) if row[TARGET] is not None]
            name, ecosystem, target = self.db.execute(
                "SELECT name,ecosystem,target FROM collection_sessions WHERE id=?", (session,)).fetchone()
            if len(rows) < target or len({row["group"] for row in rows}) < 10:
                raise ValueError("Completa el objetivo con OD de referencia y al menos 10 grupos independientes.")
            ec_status = {row["ec_status"] for row in rows}
            if len(ec_status) != 1:
                raise ValueError("Las capturas mezclan protocolos de conductividad.")
            conductivity = "specific_25c" if ec_status == {"specific_25c"} else "device_provisional"
            if transfer and (conductivity != "specific_25c" or self.conductivity != "specific_25c"):
                raise ValueError("La adaptación NOAA requiere capturas con EC específica a 25 °C verificada.")
            self.job_id = uuid.uuid4().hex
            with self.db:
                self.db.execute("INSERT INTO adaptive_jobs VALUES (?,?,'running',NULL)", (self.job_id, session))
            self.future = self.executor.submit(
                train, pd.DataFrame(rows).assign(origin="measured"), storage(), model_id=f"campaign-{session}",
                version=self.job_id, name=name or f"Campaña {session}", environment=ecosystem or "personalizado",
                source=f"Campaña SQLite {session}", conductivity=conductivity, transfer=transfer)
        row = self.db.execute(
            "SELECT id,status,result FROM adaptive_jobs WHERE session=? ORDER BY rowid DESC LIMIT 1", (session,)).fetchone()
        return {"job": {"id": row[0], "status": row[1], "result": json.loads(row[2]) if row[2] else None}
                if row else None}
