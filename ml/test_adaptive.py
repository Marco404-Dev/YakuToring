import os
from pathlib import Path
import sqlite3
import tempfile
import time
import unittest
from unittest.mock import patch
import zipfile

import pandas as pd

from adaptive import FEATURES, ROOT, Registry, import_zip, read_json, write_json
from adaptive_baseline import apalachicola
from adaptive_campaign import Campaigns
from comparison import Models
from environment_registry import REGISTRY
from train_adaptive import prepare_noaa


class AdaptiveTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name)
        self.db = sqlite3.connect(self.path / "test.sqlite")
        self.addCleanup(self.db.close)

    def test_original_prediction_matches_adapter(self):
        models = Models(enabled={"catboost"}, environment="manglar")
        baseline = apalachicola(models, "manglar", REGISTRY["environments"]["manglar"])
        registry = Registry(self.db, [], baseline)
        registry.settings("select", "apalachicola_bay@catboost-07")
        at = "2026-11-29T12:00:00Z"
        row = {"temperature": 25, "ph": 7.8, "conductivity": 28, "pressure": 1013, "at": at, "conductivityUnit": "mS/cm"}
        expected = models.predict(row)["models"]["catboost"]["value"]
        self.assertIsNotNone(expected)
        self.assertAlmostEqual(registry.predict([[25, 7.8, 28, 1013]], "specific_25c", timestamp=at)["predictionMgL"], expected)
        self.assertIsNone(registry.predict([[25, 7.8, 28, 1013]], "device_provisional")["predictionMgL"])

    def test_strict_zip_and_discovery(self):
        path = self.path / "demo.zip"
        destination = self.path / "models"
        registry = Registry(self.db, [destination])
        package = ROOT / "models/adaptive/laboratorio_upch@v1"
        with zipfile.ZipFile(path, "w") as archive:
            for item in package.iterdir():
                archive.write(item, item.name)
            archive.writestr("../unsafe.py", "never")
        with self.assertRaises(ValueError):
            import_zip(path, destination)
        with zipfile.ZipFile(path, "w") as archive:
            for item in package.iterdir():
                archive.write(item, item.name)
        key = import_zip(path, destination)
        registry.last_scan = 0
        result = registry.predict([[24, 7, 2, 999]], "device_provisional", advance=True)
        self.assertIsNone(result["recommended"])
        registry.settings("select", key)
        result = registry.predict([[24, 7, 2, 999]], "device_provisional")
        self.assertAlmostEqual(result["predictionMgL"], 8.092598471570232)
        self.assertIsNone(result["selected"]["localMae"])
        outside = registry.predict([[55, 12, 50, 1100]], "device_provisional")["selected"]
        self.assertTrue(outside["ood"])
        self.assertEqual([row["feature"] for row in outside["inputRanges"]], FEATURES)
        self.assertTrue(any(row["outside"] for row in outside["inputRanges"]))
        self.assertEqual(outside["inputRanges"][0]["value"], 55)
        for row in outside["inputRanges"]:
            self.assertEqual(row["outside"], row["value"] < row["minimum"] or row["value"] > row["maximum"])
        registry.settings("disable", key)
        self.assertIsNone(Registry(self.db, [destination]).describe()["manual"])

    def test_campaign_references_and_training_survive_restart(self):
        self.db.executescript("""
            CREATE TABLE collection_sessions (id INTEGER, name TEXT, ecosystem TEXT, target INTEGER);
            INSERT INTO collection_sessions VALUES (1, 'Prueba', 'laboratorio', 60);
            CREATE TABLE collection_samples (session_id INTEGER, number INTEGER, capture_id TEXT,
              at TEXT, temperature REAL, ph REAL, conductivity REAL, pressure REAL, ec_status TEXT);
        """)
        campaigns = Campaigns(self.db)
        self.addCleanup(campaigns.executor.shutdown)
        with self.assertRaises(ValueError):
            campaigns.job(1, start=True)
        for i in range(60):
            at = (pd.Timestamp("2025-01-01T00:00Z") + pd.Timedelta(days=i)).isoformat()
            self.db.execute("INSERT INTO collection_samples VALUES (1,?,?,?,?,?,?,?,?)",
                            (i + 1, str(i), at, 20 + i / 10, 7 + i / 100, 1 + i / 100, 999 + i / 10, "provisional"))
            campaigns.reference(1, csv_text=f"capture_id,od_mg_l,observed_at,group\n{i},{5+i/60},{at},day-{i}\n")
        with patch.dict(os.environ, {"YAKUTORING_MODEL_PATH": str(self.path / "models")}):
            self.assertEqual(campaigns.job(1, start=True)["job"]["status"], "running")
            campaigns.future.result(timeout=30)
            job = campaigns.job(1)["job"]
        self.assertEqual(job["status"], "complete")
        self.assertEqual(job["result"]["metrics"]["n"], 12)
        registry = Registry(self.db, [self.path / "models"])
        key = job["result"]["key"]
        package = self.path / "models" / key
        meta = read_json(package / "metadata.json")
        self.assertEqual(meta["status"], "experimental")
        self.assertLess(job["result"]["metrics"]["mae"], job["result"]["metrics"]["medianBaselineMae"])
        write_json(package / "metadata.json", {**meta, "status": "operational", "validation": "Prueba aislada de promoción"})
        registry.scan()
        selected = registry.predict([[20, 7, 1, 999], [23, 7.3, 1.3, 1002]], "device_provisional", advance=True)
        self.assertEqual(selected["recommended"], key)
        self.assertEqual(selected["window"], 2)
        self.assertEqual(selected["selected"]["key"], key)
        self.assertEqual(selected["automaticSelected"]["key"], key)
        restored = Campaigns(self.db)
        self.addCleanup(restored.executor.shutdown)
        self.assertEqual(restored.job(1)["job"]["status"], "complete")
        self.assertEqual(restored.records(1)[0]["source"], "csv_reference")

    def test_noaa_station_qc_duplicate_units_and_2026_authentication(self):
        water = {"StationCode": "WATER", "DateTimeStamp": "2025-01-01 01:00", "Temp": 24,
                 "pH": 7, "SpCond": 2000, "DO_mgl": 6, "Sal": 1, "Depth": .6,
                 "F_Temp": 0, "F_pH": 0, "F_SpCond": "0 (OK)", "F_DO_mgl": 0, "F_Record": 0}
        met = {"StationCode": "MET", "DateTimeStamp": water["DateTimeStamp"], "BP": 1002,
               "F_BP": 0, "F_Record": 0}
        frame = pd.DataFrame([water, water, met, {**water, "DateTimeStamp": "2026-01-01 01:00", "BP": 1004, "F_BP": 0}])
        clean = prepare_noaa(frame, "America/Puerto_Rico", "uS/cm", "WATER", "MET")
        self.assertEqual(clean[FEATURES].values.tolist(), [[24, 7, 2, 1002]])
        self.assertEqual(clean.Sal.tolist(), [1])


if __name__ == "__main__":
    unittest.main()
