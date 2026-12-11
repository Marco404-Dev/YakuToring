"""The local platform connector keeps numeric answers grounded in API payloads."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

with patch.object(sys, "path", [str(Path(__file__).resolve().parents[1] / "python"), *sys.path]):
    import yaku_platform


class PlatformTest(unittest.TestCase):
    def state(self, **row):
        platform = Mock()
        platform.get.return_value = {
            "status": {"connected": True, "path": "COM16"},
            "readings": [{"at": datetime.now(timezone.utc).isoformat(), **row}],
        }
        return platform

    def test_direct_field_preserves_precision_and_filters(self):
        platform = self.state(pressure=996.41, ph=4.32)
        mode, fields = yaku_platform.topic("¿Cuál es la presión actual?")
        answer = yaku_platform.answer(platform, mode, fields, "")
        self.assertTrue(answer.startswith("presión atmosférica: 996,41 hPa."))
        self.assertNotIn("4,32", answer)

    def test_equilibrium_requires_explicit_salinity(self):
        platform = self.state(temperature=29, pressure=996, conductivity=2.2)
        reply = yaku_platform.answer(platform, "physical", [], "¿Cuál es el OD de equilibrio?")
        self.assertIn("Falta salinidad", reply)
        platform.request.assert_not_called()
        platform.request.return_value = {"equilibriumMgL": 7.25}
        reply = yaku_platform.answer(platform, "physical", [], "OD con salinidad de 1,2 g/kg")
        self.assertIn("7,25 mg/L", reply)
        platform.request.assert_called_once_with(
            "/api/integration/equilibrium", {"temperature": 29, "pressure": 996, "salinity": 1.2},
        )

    def test_history_uses_storage(self):
        platform = Mock()
        platform.get.return_value = "timestamp_utc,lote_id,pH\n2026-12-08T04:00:00Z,lote-a,6.35\n"
        mode, fields = yaku_platform.topic("historial del pH del 2026-12-07")
        reply = yaku_platform.answer(platform, mode, fields, "historial del pH del 2026-12-07")
        self.assertIn("pH: 6,35", reply)
        platform.get.assert_called_once_with("/api/ml/export.csv", raw=True)

    def test_general_explanations_remain_in_language_model(self):
        self.assertIsNone(yaku_platform.topic("¿Qué es el pH actual en un ecosistema?")[0])

    def test_buoy_distinguishes_stale_packet_and_recent_unreviewed_alerts(self):
        mode, selected = yaku_platform.topic("¿Cómo está la boya?")
        now = datetime.now(timezone.utc)
        sent = now - timedelta(seconds=70)
        platform = Mock()
        platform.get.side_effect = [
            {"status": {"connected": True}, "staleSeconds": 30,
             "readings": [{"at": sent.isoformat(), "ph": 4.25}]},
            {"events": [
                {"lastAt": int(now.timestamp() * 1000) - 1000, "reviewed": 0},
                {"lastAt": int(now.timestamp() * 1000) - 600_000, "reviewed": 0},
                {"lastAt": int(now.timestamp() * 1000) - 2000, "reviewed": 1},
            ]},
        ]
        reply = yaku_platform.answer(platform, mode, selected, "")
        self.assertIn("Sin datos recientes", reply)
        self.assertIn("últimos cinco minutos: 1", reply)
        self.assertIn("pH: 4,25", reply)

    def test_hour_comparison_counts_valid_samples_and_flags_missing_coverage(self):
        mode, selected = yaku_platform.topic("¿Cambió el pH en la última hora?")
        now = datetime.now(timezone.utc)
        platform = Mock()
        platform.get.return_value = {"readings": [
            {"at": (now - timedelta(minutes=61)).isoformat(), "ph": 8},
            {"at": (now - timedelta(minutes=3)).isoformat(), "ph": 4.1},
            {"at": (now - timedelta(minutes=2)).isoformat(), "ph": None},
            {"at": (now - timedelta(seconds=5)).isoformat(), "ph": 4.25},
        ]}
        reply = yaku_platform.answer(platform, mode, selected, "")
        self.assertIn("pH: de 4,10 a 4,25", reply)
        self.assertIn("2 lecturas válidas", reply)
        self.assertIn("tramos sin lecturas", reply)
