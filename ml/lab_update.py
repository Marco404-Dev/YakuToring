"""Build a versioned experimental UPCH package and a reproducible session audit."""
import argparse
from datetime import datetime, timezone
from pathlib import Path
import shutil
import tempfile
import zipfile

from catboost import CatBoostRegressor
import numpy as np
import pandas as pd

from adaptive import FEATURES, ROOT, SCHEMA, TARGET, checksum, load, profile, publish, storage, write_json

LEGACY = ROOT / "models/adaptive/laboratorio_upch@v1"
SESSION = "upch-2026-12-02"
CALIBRATION = "tds-1413-199.82-alpha02-ec25"
CONFIGS = [
    dict(iterations=80, depth=2, learning_rate=.04, l2_leaf_reg=8, random_seed=42),
    dict(iterations=120, depth=2, learning_rate=.03, l2_leaf_reg=12, random_seed=73),
    dict(iterations=160, depth=3, learning_rate=.035, l2_leaf_reg=10, random_seed=19),
]


def read_inputs(archive, input_folder):
    with zipfile.ZipFile(archive) as source:
        with source.open("yakutoring_catboost_demo/laboratorio_100_completo.csv") as stream:
            historical = pd.read_csv(stream)
    if list(historical) != [*FEATURES, TARGET, "origen"] or len(historical) != 100:
        raise ValueError("Esquema inesperado en el histórico UPCH.")
    expected_origins = {"ORIGINAL", "IMPUTADO_ENTRADAS", "IMPUTADO_OD", "SINTETICO"}
    if set(historical.origen) != expected_origins:
        raise ValueError("Procedencias históricas inesperadas.")
    new = pd.read_csv(input_folder / "lecturas.csv")
    references = pd.read_csv(input_folder / "referencias.csv")
    if (list(new) != ["session_id", "capture_id", *FEATURES]
            or list(references) != ["session_id", TARGET]
            or new.capture_id.duplicated().any() or new.capture_id.isna().any()
            or references.session_id.duplicated().any() or references.session_id.isna().any()
            or set(new.session_id) != set(references.session_id)):
        raise ValueError("Las capturas requieren identificadores únicos y una referencia por sesión.")
    if SESSION not in set(references.session_id):
        raise ValueError(f"Falta la sesión {SESSION} para la comparación solicitada.")
    return historical, new, references


def valid_readings(data, fields):
    limits = dict(zip([*FEATURES, TARGET], [(-2, 55), (0, 14), (0, 100), (300, 1100), (0, 30)]))
    return data[fields].notna().all(axis=1) & pd.DataFrame({
        field: data[field].between(*limits[field]) for field in fields
    }).all(axis=1)


def representatives(new, references):
    """Select one observed medoid per session. The OD label appears once."""
    chosen = []
    for _, rows in new.groupby("session_id", sort=False):
        features = rows[FEATURES]
        scale = features.max() - features.min()
        scale = scale.mask(scale.eq(0), 1)
        index = ((features - features.median()) / scale).pow(2).sum(axis=1).idxmin()
        chosen.append(index)
    return new.loc[chosen].merge(references, on="session_id", validate="one_to_one")


def scenarios(new, count):
    rng = np.random.default_rng(42)
    batches = []
    groups = list(new.groupby("session_id"))
    per_session, remainder = divmod(count, len(groups))
    for index, (session, rows) in enumerate(groups):
        weights = rng.dirichlet(np.ones(len(rows)), size=per_session + (index < remainder))
        samples = pd.DataFrame(weights @ rows[FEATURES].to_numpy(), columns=FEATURES)
        batches.append(samples.assign(session_id=session, origen="SINTETICO_EXPLORATORIO", od_mg_l=np.nan))
    return pd.concat(batches, ignore_index=True)


def run(archive, input_folder, output, registry, version="v2", probe=None,
        conductivity="specific_25c"):
    historical, new, references = read_inputs(archive, input_folder)
    if not valid_readings(new, FEATURES).all() or not valid_readings(references, [TARGET]).all():
        raise ValueError("Lecturas de entrada o referencias faltantes o fuera de límites físicos.")
    duplicate_fields = ["session_id", *FEATURES]
    clean_new = new.drop_duplicates(duplicate_fields)
    if len(clean_new) < 2:
        raise ValueError("El perfil ambiental requiere al menos dos lecturas distintas.")
    session_rows = representatives(clean_new, references)
    if probe is not None:
        if list(probe) != [*FEATURES, "od_referencia_sesion_mg_l"] or len(probe) != 1:
            raise ValueError("La lectura solicitada requiere una fila y OD de referencia de sesión.")
        if not valid_readings(probe.rename(columns={"od_referencia_sesion_mg_l": TARGET}), [*FEATURES, TARGET]).all():
            raise ValueError("Lectura de comprobación inválida.")
    original = historical.loc[historical.origen.eq("ORIGINAL")].copy()
    plausible = original.loc[valid_readings(original, [*FEATURES, TARGET])]
    historical_fit = plausible.drop_duplicates([*FEATURES, TARGET])
    fit = pd.concat([historical_fit[[*FEATURES, TARGET]], session_rows[[*FEATURES, TARGET]]], ignore_index=True)
    if len(historical_fit) < 5 or fit[TARGET].nunique() < 2:
        raise ValueError("No hay suficiente variación de OD para entrenar.")
    output.mkdir(parents=True, exist_ok=False)
    previous = output / "v1-respaldo"
    shutil.copytree(LEGACY, previous)
    historical.to_csv(output / "historico-100.csv", index=False)
    shutil.copy2(archive, output / "v1-demostracion-original.zip")
    old_source = historical.loc[historical.origen.ne("SINTETICO")].assign(
        session_id="", capture_id="", ec_calibration="historica_sin_equivalencia")
    current = new.assign(od_mg_l=np.nan, origen="EXPERIMENTAL_SESION", ec_calibration=CALIBRATION)
    rebuilt = scenarios(clean_new, int(historical.origen.eq("SINTETICO").sum())).assign(
        ec_calibration=CALIBRATION, capture_id="")
    updated = pd.concat([old_source, current, rebuilt], ignore_index=True)
    updated.to_csv(output / "laboratorio-actualizado.csv", index=False)
    references.to_csv(output / "referencias-por-sesion.csv", index=False)
    rebuilt.to_csv(output / "escenarios-sinteticos-sin-od.csv", index=False)
    session_rows.to_csv(output / "representantes-supervisados.csv", index=False)
    previous_model = load(LEGACY)[1][1]
    results = []
    for config in CONFIGS:
        for session_weight in (1., 2., 3.):
            weights = np.ones(len(fit))
            weights[len(historical_fit):] = session_weight
            candidate = CatBoostRegressor(**config, ignored_features=[FEATURES[2]],
                                          verbose=False, thread_count=2, allow_writing_files=False)
            candidate.fit(fit[FEATURES], fit[TARGET], sample_weight=weights)
            error = candidate.predict(fit[FEATURES], thread_count=2) - fit[TARGET].to_numpy()
            diagnostic = {"configuration": config, "weight_per_recent_session": session_weight,
                          "training_mae_only": float(np.abs(error).mean()),
                          "training_rmse_only": float(np.sqrt(np.mean(error ** 2)))}
            if probe is not None:
                diagnostic["probe_prediction_known_session"] = float(candidate.predict(probe[FEATURES])[0])
            results.append((candidate, diagnostic))
    # Use a predefined shallow model and a modest 2:1 relative weight.
    # The requested probe and training residuals are descriptive only.
    model, chosen = results[1]
    comparison = new.loc[new.session_id.eq(SESSION)].merge(references, on="session_id", validate="many_to_one")
    comparison = comparison.rename(columns={TARGET: "od_referencia_sesion_mg_l"})
    for label, estimator in (("v1", previous_model), ("v2", model)):
        comparison[f"prediccion_{label}_mg_l"] = estimator.predict(comparison[FEATURES], thread_count=2)
        comparison[f"diferencia_absoluta_{label}_mg_l"] = (
            comparison[f"prediccion_{label}_mg_l"] - comparison.od_referencia_sesion_mg_l).abs()
    comparison["uso_en_ajuste_v2"] = comparison.capture_id.isin(session_rows.capture_id)
    comparison["interpretacion"] = "sesion_conocida; referencia_compartida"
    comparison.to_csv(output / "comparacion-sesion.csv", index=False)
    if probe is not None:
        for label, estimator in (("v1", previous_model), ("v2", model)):
            values = estimator.predict(probe[FEATURES], thread_count=2)
            probe[f"prediccion_{label}_mg_l"] = values
            probe[f"diferencia_absoluta_{label}_mg_l"] = (values - probe.od_referencia_sesion_mg_l).abs()
        probe = probe.assign(interpretacion="entrada_no_entrenada; referencia_de_sesion_compartida")
        probe.to_csv(output / "comparacion-entrada-solicitada.csv", index=False)
    metadata = {
        "format": 1, "id": "laboratorio_upch", "version": version,
        "name": f"Laboratorio UPCH {version.upper()}", "environment": "laboratorio",
        "conductivity": conductivity, "status": "experimental", "features": FEATURES,
        "source": "UPCH histórico original y referencias por sesión · ajuste exploratorio",
        "validation": "Sin evaluación independiente. La EC del dispositivo define el perfil y queda excluida del ajuste.",
        "trainedAt": datetime.now(timezone.utc).isoformat(),
        "configuration": {**chosen["configuration"], "ignored_features": [FEATURES[2]],
                          "weight_per_recent_session": chosen["weight_per_recent_session"]},
        "calibration": {"id": CALIBRATION, "K_EC": 1413/199.82, "alpha": .02, "reference_c": 25},
    }
    metrics = {
        "independent": False, "mae": None, "rmse": None, "r2": None,
        "reason": "Proveniencia histórica por muestra sin identificar; sesión nueva incluida en el ajuste.",
        "trainingRows": len(fit), "newReferenceSessions": len(references),
        "trialDiagnostics": [diagnostic for _, diagnostic in results],
    }
    registry.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=registry) as temporary:
        package = Path(temporary) / "package"
        package.mkdir()
        binary = package / "model.cbm"
        model.save_model(str(binary))
        write_json(package / "metadata.json", {**metadata, "sha256": checksum(binary)})
        write_json(package / "metrics.json", metrics)
        write_json(package / "feature_schema.json", SCHEMA)
        write_json(package / "environment_profile.json", profile(clean_new[FEATURES]))
        key = publish(package, registry)
    write_json(output / "auditoria.json", {
        "archiveSha256": checksum(archive), "legacyModelSha256": checksum(LEGACY / "model.cbm"),
        "historicalRows": len(historical), "historicalOrigins": historical.origen.value_counts().to_dict(),
        "historicalNulls": historical[[*FEATURES, TARGET]].isna().sum().to_dict(),
        "historicalExactDuplicates": int(historical.duplicated().sum()),
        "historicalOriginalImplausible": len(original) - len(plausible),
        "historicalOriginalDuplicates": len(plausible) - len(historical_fit),
        "newRows": len(new), "newDuplicates": len(new) - len(clean_new), "totalRows": len(updated),
        "newReferenceSessions": len(references), "syntheticScenarios": len(rebuilt),
        "key": key, "metrics": metrics,
    })
    print(comparison.round(3).to_string(index=False))
    if probe is not None:
        print(probe.round(4).to_string(index=False))
    print(f"Registrado {key}. Informe: {output / 'auditoria.json'}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--registry", type=Path, default=storage())
    parser.add_argument("--version", default="v2")
    parser.add_argument("--probe", type=Path)
    parser.add_argument("--conductivity", choices=("specific_25c", "device_provisional"),
                        default="specific_25c")
    args = parser.parse_args()
    run(args.archive, args.input, args.output, args.registry, args.version,
        pd.read_csv(args.probe) if args.probe else None, args.conductivity)
