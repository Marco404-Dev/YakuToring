import unittest

import pandas as pd

from adaptive import FEATURES, TARGET
from lab_update import representatives, scenarios


class LabUpdateTests(unittest.TestCase):
    def test_one_target_per_session_and_no_synthetic_labels(self):
        readings = pd.DataFrame([
            ["a", "a1", 21, 7, 1, 998],
            ["a", "a2", 22, 7, 1, 998],
            ["a", "a3", 23, 7, 1, 998],
            ["b", "b1", 25, 8, 2, 999],
        ], columns=["session_id", "capture_id", *FEATURES])
        references = pd.DataFrame([["a", 8.12], ["b", 6.2]], columns=["session_id", TARGET])
        result = representatives(readings, references)
        self.assertEqual(result.capture_id.tolist(), ["a2", "b1"])
        self.assertEqual(result[TARGET].tolist(), [8.12, 6.2])
        simulated = scenarios(readings, 51)
        self.assertEqual(len(simulated), 51)
        self.assertTrue(simulated[TARGET].isna().all())
