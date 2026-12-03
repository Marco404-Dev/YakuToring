"""Inferencia nativa de las exportaciones locales. Nunca entrena ni pide OD/hora."""
import hashlib
import json
import math
from pathlib import Path

import numpy as np
import pandas as pd
from catboost import CatBoostRegressor

BASE = Path(__file__).resolve().parent / 'models/laboratorio'
FEATURES = ['temperatura_c', 'ph', 'conductividad_ms_cm', 'presion_hpa']
WIRE = ['temperature', 'ph', 'conductivity', 'pressure']
DOMAIN = [(0, 40), (0, 14), (0, 59.118), (507, 1114)]


def transform(rows):
    if not isinstance(rows, list) or not 1 <= len(rows) <= 500:
        raise ValueError('Envía entre 1 y 500 filas con cuatro sensores.')
    values = []
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError('Cada lectura debe identificar los cuatro sensores.')
        current = [row.get(key) for key in FEATURES]
        for key, value, (lo, hi) in zip(FEATURES, current, DOMAIN):
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not lo <= value <= hi:
                raise ValueError(f'{key}: número requerido en [{lo}, {hi}]. No se imputan faltantes.')
        values.append(current)
    frame = pd.DataFrame(values, columns=FEATURES, dtype=float)
    t = frame.temperatura_c.to_numpy()
    tk = t + 273.15
    ec = frame.conductividad_ms_cm.to_numpy() * 1000
    sal = 5.572e-4 * ec + 2.02e-9 * ec**2
    if (sal > 40).any():
        raise ValueError('Salinidad proxy fuera del dominio heredado.')
    baseline = np.exp(-139.34411 + 1.575701e5/tk - 6.642308e7/tk**2 + 1.243800e10/tk**3 - 8.621949e11/tk**4)
    p = frame.presion_hpa.to_numpy() / 1013.25
    theta = .000975 - 1.426e-5*t + 6.436e-8*t*t
    vapor = np.exp(11.8571 - 3840.70/tk - 216961/tk**2)
    fresh = baseline * ((p-vapor)*(1-theta*p))/((1-vapor)*(1-theta))
    frame['sat_dulce_BK_mg_l'] = fresh
    frame['sat_salobre_BK_mg_l'] = fresh * np.exp(-sal*(.017674-10.754/tk+2140.7/tk**2))
    frame['salinidad_proxy_ppt'] = sal
    return frame


class Laboratory:
    def __init__(self, base=BASE):
        self.meta = json.loads((base/'manifest.json').read_text(encoding='utf-8'))
        self.models = {}
        for name, metadata in self.meta['models'].items():
            path = base/metadata['file']
            if hashlib.sha256(path.read_bytes()).hexdigest() != metadata['sha256']:
                raise ValueError(f'Integridad del modelo {name} incorrecta.')
            model = CatBoostRegressor()
            model.load_model(str(path))
            if model.feature_names_ != self.meta['derivedFeatures'] or model.tree_count_ != metadata['trees']:
                raise ValueError('Contrato del modelo de laboratorio incompatible.')
            self.models[name] = model

    def describe(self):
        return self.meta

    def predict(self, rows, mode=None, origin=None):
        mode = mode or self.meta['default']
        if mode not in self.models:
            raise ValueError('Modo de laboratorio desconocido.')
        if origin not in ('manual', 'archivo', 'en_vivo', 'simulacion'):
            raise ValueError('Identifica la procedencia: manual, archivo, en_vivo o simulacion.')
        frame = transform(rows)
        predictions = np.maximum(0, self.models[mode].predict(frame, thread_count=1))
        result = []
        for (_, row), value in zip(frame.iterrows(), predictions):
            outside = [key for key, (lo, hi) in self.meta['localRanges'].items() if not lo <= row[key] <= hi]
            result.append({'inputs': {key: float(row[key]) for key in FEATURES},
                           'predictionMgL': float(value), 'origin': origin,
                           'equilibriumProxyMgL': float(row.sat_salobre_BK_mg_l),
                           'freshwaterScenarioMgL': float(row.sat_dulce_BK_mg_l),
                           'outsideLocalRanges': outside,
                           'status': 'Experimental; fuera del rango local' if outside else 'Experimental; dentro del rango local no garantiza precisión'})
        return {'model': mode, 'version': self.meta['version'],
                'sha256': self.meta['models'][mode]['sha256'], 'predictions': result,
                'physicalAssumptions': 'Proxy EC→salinidad heredada del entrenamiento, sin equivalencia iónica ni compensación a 25 °C verificadas. No es salinidad medida.',
                'evidence': self.meta['evidence']}

    def live(self, row):
        # El timestamp es metadato de captura, nunca predictor de esta versión.
        base = {'at': row['at'], 'inputs': {key: row.get(key) for key in WIRE + ['conductivityOriginal', 'conductivityUnit', 'conductivityUsCm']},
                'environment': 'laboratorio', 'models': {key: {'value': None, 'status': 'disabled'} for key in ('catboost', 'mlp', 'weighted', 'stacking')},
                'model': self.meta['default'], 'modelVersion': self.meta['version'], 'version': self.meta['version'],
                'features': {}, 'hashes': {'catboost': self.meta['models'][self.meta['default']]['sha256']}}
        try:
            result = self.predict([dict(zip(FEATURES, (row.get(k) for k in WIRE)))], origin='en_vivo')
            item = result['predictions'][0]
            base.update(status=item['status'], laboratory=result)
            base['models']['catboost'].update(value=item['predictionMgL'], status='experimental',
                                               name='CatBoost v3 calibrado · laboratorio', sha256=result['sha256'])
        except ValueError as error:
            base['status'] = str(error)
            base['models']['catboost']['status'] = 'invalid_inputs'
        return base


class LaboratoryMonitor:
    """Contrato mínimo de Comparison para el monitoreo de laboratorio."""
    def __init__(self, laboratory):
        self.laboratory = laboratory
        self.loaded = {'catboost': laboratory.models[laboratory.meta['default']]}
        self.errors = {}

    def predict(self, row, blocked=None):
        return self.laboratory.live(row)
