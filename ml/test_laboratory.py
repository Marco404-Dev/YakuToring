import copy
import json
import sqlite3
import unittest
from pathlib import Path

import numpy as np
import pandas as pd
from laboratory import Laboratory, FEATURES, transform
from comparison import Comparison, Models

ROOT = Path(__file__).resolve().parent


class LaboratoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = Laboratory()
        cls.golden = pd.read_csv(ROOT/'evidence/laboratorio/equivalencia_exportacion.csv')

    def test_export_matches_original_joblib_chain_for_all_18_rows_and_both_modes(self):
        rows = self.golden[FEATURES].to_dict('records')
        for mode in ('v3', 'v3_calibrado'):
            out = self.model.predict(rows, mode, 'archivo')
            np.testing.assert_allclose([p['predictionMgL'] for p in out['predictions']], self.golden[f'export_{mode}_mg_l'], atol=1e-10, rtol=0)

    def test_hach_mix_code_and_time_cannot_change_predictions(self):
        row = self.golden.iloc[0][FEATURES].to_dict()
        a = self.model.predict([row], origin='manual')
        b = self.model.predict([{**row, 'od_mg_l': 99, 'codigo_literal': 'C', 'hora': 'inventada'}], origin='manual')
        self.assertEqual(a, b)

    def test_invalid_and_missing_values_never_imputed(self):
        row = self.golden.iloc[0][FEATURES].to_dict()
        for key in FEATURES:
            for value in (None, '', True, float('nan'), float('inf'), -1):
                with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                    self.model.predict([{**row, key: value}], origin='manual')

    def test_default_calibrated_and_origin_required(self):
        row = self.golden.iloc[0][FEATURES].to_dict()
        self.assertEqual(self.model.predict([row], origin='manual')['model'], 'v3_calibrado')
        with self.assertRaises(ValueError): self.model.predict([row])
        with self.assertRaises(ValueError): self.model.predict([row], 'desconocido', 'manual')

    def test_archived_reserved_metrics_recompute_and_worst_case_is_retained(self):
        for mode in ('v3', 'v3_calibrado'):
            reserved = pd.read_csv(ROOT/f'evidence/laboratorio/reservadas_{mode}.csv')
            procedure = 'catboost_v3_primario' if mode == 'v3' else 'catboost_v3_calibracion_minimax_limitada'
            reserved = reserved.loc[reserved.procedimiento.eq(procedure)]
            self.assertEqual(len(reserved), 18)
            errors = np.abs(reserved.pred.to_numpy() - reserved.real.to_numpy())
            expected = self.model.meta['models'][mode]['metrics']
            self.assertAlmostEqual(float(errors.mean()), expected['MAE_mg_l'], places=12)
            self.assertAlmostEqual(float(np.sqrt(np.mean(errors**2))), expected['RMSE_mg_l'], places=12)
            self.assertAlmostEqual(float(errors.max()), expected['error_maximo_mg_l'], places=12)
        worst = reserved.iloc[int(np.argmax(errors))]
        self.assertEqual(worst.id, 'F2-03')
        self.assertEqual(worst.real, 6.16)

    def test_local_range_warning_and_calibration_difference(self):
        row = dict(temperatura_c=30., ph=7., conductividad_ms_cm=5., presion_hpa=1013.25)
        a = self.model.predict([row], 'v3', 'simulacion')['predictions'][0]
        b = self.model.predict([row], 'v3_calibrado', 'simulacion')['predictions'][0]
        self.assertTrue(a['outsideLocalRanges'])
        self.assertAlmostEqual(a['predictionMgL']-.25, b['predictionMgL'], places=10)

    def test_live_persistence_and_export_keep_actual_version_and_hash(self):
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        comparison = Comparison(db, Models(enabled=set()))
        row = dict(at='2026-12-01T15:00:00Z', temperature=23.69, ph=5.2, conductivity=1.887, pressure=999.,
                   conductivityUnit='mS/cm', conductivityOriginal=1.887, conductivityUsCm=1887.)
        run = comparison.ingest(row, self.model.live(row))
        comparison.create('Prueba técnica simulada')
        sid = comparison.snapshot()['sessions'][0]['id']
        comparison.sample(sid, run['id'], dict(sampleCode='SIMULADO', samplingPoint='prueba', depthM=None,
                                              collectedAt=row['at'], phase='laboratory', observations='Datos sintéticos de prueba'))
        sample = comparison.samples(sid)[0]
        comparison.reference(sample['id'], 8., row['at'])
        exported = comparison.export(sid)
        self.assertIn(self.model.meta['models']['v3_calibrado']['sha256'], exported)
        self.assertIn('v3-20261201', exported)
        self.assertIsNone(self.model.live({**row, 'ph': None})['models']['catboost']['value'])


if __name__ == '__main__': unittest.main()
