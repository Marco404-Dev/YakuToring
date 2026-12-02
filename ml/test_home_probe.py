import sqlite3
import unittest

from adaptive_campaign import Campaigns


class HomeProbeTests(unittest.TestCase):
    def test_reference_is_opt_in_and_comparison_retries_are_idempotent(self):
        with sqlite3.connect(":memory:") as db:
            self.addCleanup(db.close)
            db.executescript("""
                CREATE TABLE collection_sessions(id INTEGER PRIMARY KEY);
                INSERT INTO collection_sessions VALUES(7);
                CREATE TABLE collection_samples(session_id, number, capture_id, at,
                  temperature, ph, conductivity, pressure, ec_status);
                INSERT INTO collection_samples VALUES
                  (7, 1, 'abc', '2026-12-02T20:00:00Z', 23, 8, 1.6, 997, 'specific_25c');
            """)
            campaigns = Campaigns(db)
            comparison = {"stream": "s", "reading": {"id": 1}, "model": "UPCH", "differenceMgL": .02}
            self.assertFalse(campaigns.home_reference(comparison, None)["training"])
            self.assertIsNone(campaigns.records(7)[0]["od_mg_l"])
            training = {"session": 7, "row": {"capture_id": "abc", "od_mg_l": 8.12,
                        "observed_at": "2026-12-02T20:00:00Z", "group": " Muestra A "}}
            self.assertTrue(campaigns.home_reference(comparison, training)["training"])
            self.assertTrue(campaigns.home_reference(comparison, training)["training"])
            self.assertEqual(campaigns.records(7)[0]["od_mg_l"], 8.12)
            self.assertEqual(campaigns.records(7)[0]["group"], "muestra a")
            self.assertEqual(db.execute("SELECT count(*) FROM home_probe_comparisons").fetchone()[0], 1)
            with self.assertRaises(ValueError):
                campaigns.home_reference({**comparison, "differenceMgL": .8}, None)
