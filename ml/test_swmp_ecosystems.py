import csv
import io
from pathlib import Path
import sqlite3
import tempfile
import unittest
import zipfile

import pandas as pd
from catboost import CatBoostRegressor

from adaptive import Registry
from swmp_ecosystems import X, COLUMNS, clean_archive, split_periods
from train_adaptive import train


class SwmpTests(unittest.TestCase):
    def test_horizontal_csv_repairs_and_quality(self):
        output = io.StringIO()
        writer = csv.writer(output)
        station = "WATER"
        fields = ["DateTimeStamp", "WATER_Station_Code", "WATER_F_Record"]
        for field in [*COLUMNS, "Sal", "Depth"]:
            fields.extend([f"{station}_{field}", f"{station}_F_{field}"])
        writer.writerow(fields)
        valid = ["11/01/2026 0:00", station, "", 25, "<0>", 7, "<0>", 32, "<0> (CDA)", 5, "<0>", 20, "<0>", 1, "<0>"]
        writer.writerow([*valid, "", ""])
        writer.writerow(valid)
        rejected = valid.copy()
        rejected[0] = "11/01/2026 0:15"
        rejected[10] = "<-3>"
        writer.writerow(rejected)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "export.zip"
            with zipfile.ZipFile(path, "w") as archive:
                archive.writestr("123.csv", output.getvalue())
                archive.writestr("sampling_stations.csv", "Station Code,Station Name\nwater,Water\n")
            frame, audit = clean_archive(path, -5)
        self.assertEqual(frame[X].values.tolist(), [[25, 7, 32]])
        self.assertEqual(frame.iloc[0]["at"].isoformat(), "2026-11-01T05:00:00+00:00")
        self.assertEqual(audit["csv_repaired_extra_empty_fields"], 1)
        self.assertEqual(audit["stations"][station]["duplicates"], 1)
        self.assertEqual(audit["stations"][station]["parameter_qa"], 1)

    def test_preliminary_split_has_gaps(self):
        periods = pd.date_range("2026-11-01", periods=28 * 10, freq="144min")
        data = pd.DataFrame({"local": periods, "day": periods.normalize()})
        a, b, c = split_periods(data, True)
        self.assertGreaterEqual(b.day.min() - a.day.max(), pd.Timedelta(days=2))
        self.assertGreaterEqual(c.day.min() - b.day.max(), pd.Timedelta(days=2))

    def test_transfer_is_evaluated_with_three_inputs_without_pressure(self):
        dates = pd.date_range("2026-01-01", periods=30, tz="UTC")
        frame = pd.DataFrame({
            "temperatura_c": [20 + i / 10 for i in range(30)],
            "ph": [7 + i / 100 for i in range(30)],
            "conductividad_ms_cm": [30 + i / 10 for i in range(30)],
            "od_mg_l": [5+i/30 for i in range(30)], "origin": "measured",
            "group": [str(i) for i in range(30)], "at": dates,
        })
        source = CatBoostRegressor(iterations=10, depth=3, verbose=False, thread_count=2, allow_writing_files=False).fit(
            frame.iloc[:10][X], frame.iloc[:10].od_mg_l)
        with tempfile.TemporaryDirectory() as tmp, sqlite3.connect(":memory:") as db:
            result = train(frame, Path(tmp), model_id="test", version="v1", name="Test",
                           environment="Test", source="Fixture", conductivity="specific_25c",
                           transfer=("source@v1", source))
            comparison = result["metrics"]["transfer"]
            self.assertEqual({c["test"]["n"] for c in comparison["candidates"]}, {6})
            registry = Registry(db, [Path(tmp)])
            registry.settings("select", result["key"])
            predicted = registry.predict([[21, 7.1, 31, None]], "specific_25c")
            self.assertEqual(predicted["ranking"][0]["predictionMgL"], predicted["predictionMgL"])
            self.assertIsNotNone(predicted["predictionMgL"])
