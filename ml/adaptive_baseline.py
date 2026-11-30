"""Read-only adapter for the existing, checksum-verified Apalachicola model."""
import numpy as np

from adaptive import FEATURES
from environment_inference import reference


def apalachicola(models, environment, config):
    catboost = models.loaded.get("catboost")
    if catboost is None or not config.get("adaptiveBaseline"):
        return None
    report = reference(environment)
    center = np.asarray(report["projection"]["mean"])
    scale = np.asarray(report["projection"]["scale"])
    correlations = np.asarray(report["correlation"])
    bounds = np.asarray([report["ranges"][field] for field in report["features"]])
    # The historical reference has no full training vectors in this checkout.
    # Use a conservative radius derived from dimensionality, with hard bounds.
    profile = {"center": center, "scale": scale,
               "inverse": np.linalg.inv(.85 * correlations + .15 * np.eye(len(FEATURES))),
               "minimum": bounds[:, 0], "maximum": bounds[:, 1], "radius": 3.65}

    def predict(values, at):
        if at is None:
            return None
        row = dict(zip(("temperature", "ph", "conductivity", "pressure"), map(float, values)))
        return models.predict({**row, "at": at, "conductivityUnit": "mS/cm"})["models"]["catboost"]["value"]

    meta = {**config["adaptiveBaseline"], "conductivity": "specific_25c", "status": "experimental"}
    return f"{meta['id']}@{meta['version']}", (meta, predict, profile, {"independent": False}, np.empty((0, 5)), None)
