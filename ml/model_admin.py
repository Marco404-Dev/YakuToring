"""Import, export and inspect native model packages."""
import argparse
from datetime import datetime, timezone
import hashlib
import io
import json
from pathlib import Path
import sqlite3
import tempfile
import zipfile

import numpy as np
import pandas as pd
from catboost import CatBoostRegressor

from adaptive import FEATURES, SCHEMA, Registry, checksum, import_zip, profile, publish, storage, write_json


def import_upch(source, destination):
    folder = "yakutoring_catboost_demo/"
    names = {"entrenar.py", "metricas.json", "laboratorio_100_completo.csv",
             "catboost_laboratorio_demo.cbm", "predicciones_demo.csv"}
    destination.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(source) as archive, tempfile.TemporaryDirectory(dir=destination) as temporary:
        entries = [item for item in archive.infolist() if not item.is_dir()]
        if (len(entries) != len(names) or {item.filename for item in entries} != {folder + name for name in names}
                or sum(item.file_size for item in entries) > 5_000_000):
            raise ValueError("El ZIP UPCH no coincide con el formato de demostración.")
        blobs = {name: archive.read(folder + name) for name in names}
        data = pd.read_csv(io.BytesIO(blobs["laboratorio_100_completo.csv"]))
        historical = json.loads(blobs["metricas.json"])
        if len(data) != 100 or data.origen.value_counts().to_dict() != historical["origen"]:
            raise ValueError("La composición del dataset diverge del manifiesto UPCH.")
        directory = Path(temporary) / "package"
        directory.mkdir()
        binary = directory / "model.cbm"
        binary.write_bytes(blobs["catboost_laboratorio_demo.cbm"])
        model = CatBoostRegressor().load_model(str(binary))
        example = float(model.predict([24, 7, 2, 999], thread_count=1))
        if not np.isclose(example, historical["ejemplo_prediccion"], rtol=1e-8):
            raise ValueError("La predicción de referencia UPCH no es reproducible.")
        write_json(directory / "metadata.json", {
            "format": 1, "id": "laboratorio_upch", "version": "v1", "name": "Laboratorio UPCH V1",
            "environment": "laboratorio", "conductivity": "device_provisional", "status": "experimental",
            "source": f"{source.name} SHA-256 {checksum(source)}", "sha256": checksum(binary),
            "trainedAt": model.get_metadata().get("train_finish_time") or "Fecha de entrenamiento no declarada",
            "validation": "Demostración. Validación científica pendiente. Equivalencia de EC sin comprobar.",
            "originCounts": historical["origen"], "configuration": model.get_params(),
        })
        write_json(directory / "feature_schema.json", SCHEMA)
        write_json(directory / "metrics.json", {"independent": False, "examplePredictionMgL": example})
        write_json(directory / "environment_profile.json", profile(data.loc[data.origen.eq("ORIGINAL"), FEATURES]))
        return publish(directory, destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["import", "upch", "export", "list"])
    parser.add_argument("identifier", nargs="?")
    parser.add_argument("zip", nargs="?", type=Path)
    parser.add_argument("--storage", type=Path, default=storage())
    args = parser.parse_args()
    if args.action in {"import", "upch"}:
        if not args.identifier:
            parser.error("Indica la ruta del ZIP.")
        operation = import_zip if args.action == "import" else import_upch
        print(operation(Path(args.identifier), args.storage))
        return
    registry = Registry(sqlite3.connect(":memory:"), None if args.storage == storage() else [args.storage])
    if args.action == "list":
        print(json.dumps(registry.describe(), ensure_ascii=False, indent=2))
        return
    if args.identifier not in registry.packages or args.zip is None:
        parser.error("Indica la clave id@versión y el ZIP de destino.")
    path = registry.packages[args.identifier][-1]
    from adaptive import REQUIRED, OPTIONAL
    with zipfile.ZipFile(args.zip, "x", compression=zipfile.ZIP_DEFLATED) as archive:
        for name in sorted(REQUIRED | OPTIONAL):
            if (path / name).is_file():
                archive.write(path / name, name)


if __name__ == "__main__":
    main()
