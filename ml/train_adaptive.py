"""Train and publish four-sensor CatBoost models from measured references."""
import argparse
from datetime import datetime, timezone
import io
from pathlib import Path
import tempfile
import zipfile

import numpy as np
import pandas as pd
from catboost import CatBoostRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

from adaptive import FEATURES, SCHEMA, TARGET, UNITS, checksum, identifier, profile, publish, storage, write_json

BOUNDS = [(-55, 125), (0, 14), (0, 1000), (.01, 2000), (0, 50)]
NOAA = dict(zip(["Temp", "pH", "SpCond", "BP", "DO_mgl"], [*FEATURES, TARGET]))


def read_noaa(path):
    if path.suffix.lower() == ".csv":
        return pd.read_csv(path, encoding="utf-8-sig")
    with zipfile.ZipFile(path) as archive:
        files = [entry for entry in archive.infolist() if entry.filename.lower().endswith(".csv")]
        if not files or sum(entry.file_size for entry in files) > 1_000_000_000:
            raise ValueError("ZIP sin CSV o con más de 1 GB de CSV descomprimidos.")
        return pd.concat([pd.read_csv(io.BytesIO(archive.read(entry)), encoding="utf-8-sig")
                          for entry in files], ignore_index=True)


def prepare_noaa(frame, timezone_name, ec_unit, water_station=None, met_station=None):
    if ec_unit not in ("mS/cm", "uS/cm"):
        raise ValueError("Indica las unidades documentadas de SpCond.")
    if "StationCode" not in frame or "DateTimeStamp" not in frame:
        raise ValueError("NOAA requiere StationCode y DateTimeStamp.")
    if frame["StationCode"].isna().any() or frame["StationCode"].astype(str).str.strip().eq("").any():
        raise ValueError("Hay filas sin código de estación.")
    stamps = pd.to_datetime(frame["DateTimeStamp"], format="mixed", errors="raise")
    if stamps.dt.tz is None:
        stamps = stamps.dt.tz_localize(timezone_name, ambiguous="NaT", nonexistent="NaT")
    frame = frame.assign(at=stamps.dt.tz_convert("UTC")).dropna(subset=["at"])
    def passed(series):
        return series.astype("string").str.extract(r"^\s*([+-]?\d+)(?=\D|$)")[0].eq("0").fillna(False)

    if "F_Record" not in frame:
        raise ValueError("Falta el indicador QA/QC F_Record.")
    frame = frame.loc[passed(frame["F_Record"])].copy()
    fields = list(NOAA)
    for field in fields:
        flag = f"F_{field}"
        if field not in frame or flag not in frame:
            raise ValueError(f"Falta {field} o su indicador QA/QC {flag}.")
        frame.loc[~passed(frame[flag]), field] = np.nan
    water = frame.dropna(subset=fields[:3] + [fields[-1]])
    if water_station:
        water = water[water.StationCode.eq(water_station)]
    elif water.StationCode.nunique() > 1:
        raise ValueError("Selecciona la estación de agua para validar su asociación meteorológica.")
    duplicates = water[["StationCode", "at", *fields]].drop_duplicates()
    if duplicates.duplicated(["StationCode", "at"]).any():
        raise ValueError("Conflicto entre lecturas de la misma estación y hora.")
    water = water.loc[duplicates.index].sort_values("at")
    if water["BP"].isna().any():
        met = frame.dropna(subset=["BP"])
        if not met_station:
            raise ValueError("Indica la estación meteorológica para asociar BP.")
        met = met.loc[met.StationCode.eq(met_station), ["at", "BP"]].drop_duplicates()
        if met.duplicated("at").any():
            raise ValueError("Presión meteorológica contradictoria para la misma hora.")
        met = met.rename(columns={"BP": "met_pressure"})
        water = pd.merge_asof(water, met.sort_values("at"), on="at", tolerance=pd.Timedelta("15min"))
        water["BP"] = water["BP"].fillna(water["met_pressure"])
    result = water.rename(columns=NOAA).copy()
    if ec_unit == "uS/cm":
        result[FEATURES[2]] = pd.to_numeric(result[FEATURES[2]], errors="coerce") / 1000
    result["group"] = result["at"].dt.tz_convert(timezone_name).dt.strftime("%Y-%m-%d")
    result["year"] = result["group"].str[:4].astype(int)
    authenticated = pd.to_numeric(result.get("Historical", pd.Series(0, index=result.index)), errors="coerce").eq(1)
    result = result.loc[result.year.ne(2026) | authenticated].copy()
    result["origin"] = "measured"
    return result


def train(frame, destination, *, model_id, version, name, environment, source, conductivity,
          noaa=False, transfer=None):
    identifier(model_id)
    identifier(version)
    frame = frame.copy()
    features = FEATURES[:3] if transfer else FEATURES
    required = [*features, TARGET, "origin", "group", "at"] + (["year"] if noaa else [])
    if not set(required) <= set(frame.columns):
        raise ValueError("Faltan columnas del esquema de entrenamiento.")
    frame["at"] = pd.to_datetime(frame["at"], utc=True, errors="coerce", format="mixed")
    approved = frame["origin"].eq("measured") & frame["at"].notna()
    approved &= frame["group"].notna() & frame["group"].astype(str).str.strip().ne("")
    bounds = dict(zip([*FEATURES, TARGET], BOUNDS))
    for field in [*features, TARGET]:
        lower, upper = bounds[field]
        frame[field] = pd.to_numeric(frame[field], errors="coerce")
        approved &= frame[field].between(lower, upper)
    clean = frame.loc[approved].drop_duplicates(subset=["group", "at", *features, TARGET])
    fields = [*features, TARGET]
    if noaa:
        # Keep multiple conditions within a day for training. Evaluation reports
        # one representative vector per day so dense sampling does not inflate n.
        training = clean.loc[clean.year.between(2016, 2023), fields]
        validation = clean.loc[clean.year.eq(2024)].groupby("group")[fields].median()
        evaluation = clean.loc[clean.year.eq(2025)].groupby("group")[fields].median()
        additional = clean.loc[clean.year.eq(2026)].groupby("group")[fields].median()
    else:
        # One independent unit per physical group. A group with repeated reads
        # contributes its median and stays entirely on one side of the split.
        groups = clean.groupby("group").agg({**dict.fromkeys(fields, "median"), "at": "min"}).sort_values("at")
        if len(groups) < 10:
            raise ValueError("Se requieren al menos 10 grupos independientes con OD medido.")
        split = len(groups) - max(3, len(groups) // 5)
        evaluation = groups.iloc[split:]
        validation_count = max(3, len(groups) // 5) if transfer else 0
        training, validation = groups.iloc[:split-validation_count], groups.iloc[split-validation_count:split]
        additional = groups.iloc[:0]
        if transfer and len(groups) < 15:
            raise ValueError("La comparación por adaptación requiere al menos 15 grupos independientes.")
    if len(training) < 7 or len(evaluation) < 3 or (noaa and len(validation) < 3):
        raise ValueError("Cobertura insuficiente en entrenamiento, validación o evaluación independiente.")
    if training[TARGET].nunique() < 2 or not any(training[field].nunique() > 1 for field in features):
        raise ValueError("Variabilidad insuficiente en OD o en los predictores.")
    candidates = [(3, 200), (5, 350)] if noaa else [(3, 150)]
    baseline = float(training[TARGET].median())
    models = []
    strategies = [(f"local_depth_{depth}", depth, iterations, None) for depth, iterations in candidates]
    if transfer:
        strategies.append(("noaa_adaptation", 3, 80, transfer[1]))
    for strategy, depth, iterations, initial in strategies:
        model = CatBoostRegressor(depth=depth, iterations=iterations, learning_rate=.05, l2_leaf_reg=5,
                                  random_seed=42, verbose=False, allow_writing_files=False, thread_count=2)
        options = {"init_model": initial}
        if len(validation):
            options.update(eval_set=(validation[features], validation[TARGET]), early_stopping_rounds=25)
        model.fit(training[features], training[TARGET], **options)
        score = mean_absolute_error(validation[TARGET], model.predict(validation[features])) if len(validation) else 0
        models.append((score, model, strategy))
    _, model, strategy = min(models, key=lambda pair: pair[0])

    def evaluate(data, estimator=model):
        observed = data[TARGET]
        predicted = estimator.predict(data[features], thread_count=2)
        return predicted, {"n": len(data), "mae": mean_absolute_error(observed, predicted),
                           "rmse": float(np.sqrt(mean_squared_error(observed, predicted))),
                           "r2": r2_score(observed, predicted) if observed.nunique() > 1 else None,
                           "medianBaselineMae": mean_absolute_error(observed, np.full(len(data), baseline))}

    predictions, metrics = evaluate(evaluation)
    metrics.update(independent=True, trainCount=len(training), inputCount=len(frame), acceptedCount=len(clean))
    metrics["missing"] = {field: int(frame[field].isna().sum()) for field in fields}
    metrics["duplicates"] = int(approved.sum()) - len(clean)
    if len(validation):
        metrics["validation"] = evaluate(validation)[1]
    if len(additional):
        metrics["evaluation2026"] = evaluate(additional)[1]
    if transfer:
        metrics["transfer"] = {"base": transfer[0], "selectedByValidation": strategy, "candidates": [
            {"strategy": kind, "validationMae": loss, "test": evaluate(evaluation, candidate)[1]}
            for loss, candidate, kind in models]}
    # Scientific/operational promotion requires independent review.
    destination.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination) as temporary:
        directory = Path(temporary) / "package"
        directory.mkdir()
        model.save_model(str(directory / "model.cbm"))
        write_json(directory / "metadata.json", {
            "format": 1, "id": model_id, "version": version, "name": name, "environment": environment,
            "source": source, "conductivity": conductivity, "status": "experimental",
            "features": features,
            "trainedAt": datetime.now(timezone.utc).isoformat(), "sha256": checksum(directory / "model.cbm"),
            "configuration": model.get_params(), "validation": "Revisión científica pendiente",
        })
        write_json(directory / "feature_schema.json", {**SCHEMA, "features": dict(zip(features, UNITS))})
        write_json(directory / "metrics.json", metrics)
        environment_profile = profile(training[features])
        if noaa:
            for field, label in (("Sal", "salinity_psu"), ("Depth", "depth_m")):
                if field in clean:
                    values = pd.to_numeric(clean.loc[clean.year.between(2016, 2023), field], errors="coerce").dropna()
                    values = values[np.isfinite(values)]
                    if len(values):
                        environment_profile[label] = dict(zip(("min", "median", "max"), map(float, values.quantile([0, .5, 1]))))
        write_json(directory / "environment_profile.json", environment_profile)
        evaluation[fields].assign(predicted=predictions, absolute_error=abs(predictions - evaluation[TARGET])
                                  ).to_csv(directory / "validation_predictions.csv", index=False)
        return {"key": publish(directory, destination), "metrics": metrics}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--output", type=Path, default=storage())
    parser.add_argument("--id", required=True)
    parser.add_argument("--version", required=True)
    parser.add_argument("--name", required=True)
    parser.add_argument("--environment", required=True)
    parser.add_argument("--noaa", action="store_true")
    parser.add_argument("--timezone")
    parser.add_argument("--ec-unit", choices=["uS/cm", "mS/cm"])
    parser.add_argument("--water-station")
    parser.add_argument("--met-station")
    args = parser.parse_args()
    if args.noaa and not args.timezone:
        parser.error("NOAA requiere --timezone con la zona documentada de los archivos.")
    if not args.noaa and args.ec_unit != "mS/cm":
        parser.error("El CSV personalizado debe declarar --ec-unit mS/cm.")
    frame = (prepare_noaa(read_noaa(args.source), args.timezone, args.ec_unit, args.water_station, args.met_station)
             if args.noaa else pd.read_csv(args.source))
    print(train(frame, args.output, model_id=args.id, version=args.version, name=args.name,
                environment=args.environment, source=f"{args.source.name} SHA-256 {checksum(args.source)}",
                conductivity="specific_25c" if args.noaa else "device_provisional", noaa=args.noaa))


if __name__ == "__main__":
    main()
