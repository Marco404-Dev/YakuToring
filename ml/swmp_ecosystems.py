"""Audit CDMO horizontal exports and train three-input ecosystem models."""
import argparse
import csv
from datetime import datetime, timedelta, timezone
import io
from pathlib import Path
import re
import tempfile
import zipfile

from catboost import CatBoostRegressor
import numpy as np
import pandas as pd
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

from adaptive import FEATURES, TARGET, UNITS, SCHEMA, checksum, profile, publish, storage, write_json

X = FEATURES[:3]
COLUMNS = dict(zip(["Temp", "pH", "SpCond", "DO_mgl"], [*X, TARGET]))
BOUNDS = [(0, 45), (0, 14), (0, 100), (0, 50)]


def good_flag(values, blank=False):
    flags = values.fillna("").astype(str).str.strip()
    ok = flags.str.match(r"^(?:<0>|0)(?:\s|$)")
    return ok | flags.eq("") if blank else ok


def clean_archive(path, utc_offset):
    with zipfile.ZipFile(path) as archive:
        entries = [item for item in archive.infolist() if re.fullmatch(r"\d+\.csv", item.filename)]
        if len(entries) != 1 or entries[0].file_size > 500_000_000:
            raise ValueError("Se espera un CSV horizontal numerado de CDMO de hasta 500 MB.")
        repaired = rejected = 0
        with archive.open(entries[0]) as source:
            reader = csv.reader(io.TextIOWrapper(source, encoding="cp1252", newline=""), strict=True)
            header = next(row for row in reader if any(cell.strip() for cell in row))
            expected_width = len(header)
            while header and not header[-1].strip():
                header.pop()
            if len(set(header)) != len(header) or any(not field for field in header):
                raise ValueError("Encabezado ancho ambiguo.")
            buffer = io.StringIO()
            writer = csv.writer(buffer)
            writer.writerow(header)
            for row in reader:
                if not any(cell.strip() for cell in row):
                    continue
                extra = row[len(header):]
                if len(row) < len(header) or any(cell.strip() for cell in extra):
                    rejected += 1
                    continue
                if len(row) != expected_width:
                    repaired += 1
                writer.writerow(row[:len(header)])
            buffer.seek(0)
            wide = pd.read_csv(buffer, dtype=str)
        station_table = pd.read_csv(io.BytesIO(archive.read("sampling_stations.csv")), encoding="cp1252", dtype=str)
    if any(wide[col].notna().any() for col in wide if col.startswith("Unnamed:")):
        raise ValueError("Hay datos en una columna sin encabezado.")
    stamps = pd.to_datetime(wide["DateTimeStamp"].str.strip(), format="%m/%d/%Y %H:%M", errors="coerce")
    station_table.columns = station_table.columns.str.strip()
    station_table = station_table.set_index(station_table["Station Code"].str.strip().str.upper())
    audit = {"source": path.name, "sha256": checksum(path), "timestamp_rows": len(wide),
             "csv_repaired_extra_empty_fields": repaired, "csv_rejected_bad_width": rejected,
             "start_local": str(stamps.min()), "end_local": str(stamps.max()), "utc_offset_hours": utc_offset,
             "stations": {}, "meteorology": {}}
    results = []
    for name in sorted(col[:-5] for col in wide if col.endswith("_Temp") and not col.endswith("_F_Temp")):
        cols = {key: f"{name}_{key}" for key in COLUMNS}
        raw = wide[list(cols.values())].rename(columns={v: k for k, v in cols.items()})
        numeric = raw.apply(pd.to_numeric, errors="coerce")
        record = wide[f"{name}_F_Record"]
        flags = pd.DataFrame({field: wide[f"{name}_F_{field}"] for field in COLUMNS})
        expected_station = wide[f"{name}_Station_Code"].str.strip().str.upper().eq(name)
        failures = [
            ("no_observation", raw.isna().all(axis=1) & flags.isna().all(axis=1)),
            ("date_or_station", stamps.isna() | ~expected_station),
            ("record_qa", ~good_flag(record, blank=True)),
            ("missing_or_nonnumeric", numeric.isna().any(axis=1)),
            ("parameter_qa", ~flags.apply(good_flag).all(axis=1)),
            ("physical_range", ~pd.DataFrame({field: numeric[field].between(*limits)
                                             for field, limits in zip(COLUMNS, BOUNDS)}).all(axis=1)),
        ]
        remaining = pd.Series(True, index=wide.index)
        summary = {"name": str(station_table.loc[name, "Station Name"]).strip() if name in station_table.index else name}
        for reason, fail in failures:
            summary[reason] = int((remaining & fail).sum())
            remaining &= ~fail
        cleaned = numeric.loc[remaining].rename(columns=COLUMNS)
        cleaned["local"] = stamps.loc[remaining]
        cleaned["station"] = name
        cleaned = cleaned.drop_duplicates(subset=["local", *X, TARGET])
        summary["duplicates"] = int(remaining.sum()) - len(cleaned)
        conflicts = cleaned.duplicated("local", keep=False)
        summary["conflicting_timestamp"] = int(conflicts.sum())
        cleaned = cleaned.loc[~conflicts].copy()
        cleaned["at"] = cleaned["local"].dt.tz_localize(timezone(timedelta(hours=utc_offset))).dt.tz_convert("UTC")
        cleaned["day"] = cleaned["local"].dt.normalize()
        for field in ("Sal", "Depth"):
            values = pd.to_numeric(wide[f"{name}_{field}"], errors="coerce")
            cleaned[field] = values.where(good_flag(wide[f"{name}_F_{field}"])).reindex(cleaned.index)
        summary.update(valid=len(cleaned), first=str(cleaned.local.min()), last=str(cleaned.local.max()),
                       by_year={str(k): int(v) for k, v in cleaned.local.dt.year.value_counts().sort_index().items()})
        audit["stations"][name] = summary
        results.append(cleaned)
    for name in sorted(col[:-3] for col in wide if col.endswith("_BP") and not col.endswith("_F_BP")):
        pressure = pd.to_numeric(wide[f"{name}_BP"], errors="coerce")
        usable = pressure.between(800, 1100) & good_flag(wide[f"{name}_F_BP"]) & good_flag(wide[f"{name}_F_Record"], True)
        audit["meteorology"][name] = {"valid_candidates": int(usable.sum()), "unit": "mbar = hPa", "used": False}
    if not results:
        raise ValueError("El archivo carece de estaciones con variables de agua.")
    return pd.concat(results, ignore_index=True).sort_values("local"), audit


def split_periods(data, preliminary):
    if preliminary:
        days = np.sort(data.day.unique())
        if len(days) < 15:
            raise ValueError("Se requieren 15 días válidos para evaluar con dos ventanas de separación.")
        start_val, start_test = pd.Timestamp(days[int(len(days)*.6)]), pd.Timestamp(days[int(len(days)*.8)])
        gap = pd.Timedelta(days=1)
    else:
        start_val, start_test = pd.Timestamp("2024-01-01"), pd.Timestamp("2025-01-01")
        gap = pd.Timedelta(days=7)
    training = data[data.day < start_val-gap]
    validation = data[data.day.between(start_val, start_test-gap, inclusive="left")]
    test = data[data.day.ge(start_test) & (preliminary | data.local.dt.year.eq(2025))]
    if min(map(len, (training, validation, test))) < 20:
        raise ValueError("Cobertura insuficiente para entrenamiento, validación y prueba.")
    return training, validation, test


def score(data, predicted, median):
    y = data[TARGET].to_numpy()
    errors = predicted - y
    return {"n": len(y), "mae": float(mean_absolute_error(y, predicted)),
            "rmse": float(np.sqrt(mean_squared_error(y, predicted))),
            "r2": float(r2_score(y, predicted)) if len(y) >= 2 and np.ptp(y) > 0 else None,
            "medianAbsoluteError": float(np.median(np.abs(errors))),
            "medianBaselineMae": float(np.abs(y-median).mean()),
            "residualQuantiles": np.quantile(errors, [.05, .25, .5, .75, .95]).tolist()}


def evaluation(model, frame, baseline):
    out = frame.copy()
    out["predicted"] = model.predict(out[X], thread_count=4)
    out["residual"] = out.predicted - out[TARGET]
    out["absolute_error"] = out.residual.abs()
    return out, score(out, out.predicted, baseline)


def fit(training, validation):
    trials = []
    for depth in (4, 6):
        model = CatBoostRegressor(depth=depth, iterations=700, learning_rate=.06, random_seed=42,
                                  l2_leaf_reg=5, eval_metric="MAE", thread_count=4, verbose=False,
                                  allow_writing_files=False)
        model.fit(training[X], training[TARGET], eval_set=(validation[X], validation[TARGET]),
                  early_stopping_rounds=45, use_best_model=True)
        trials.append((model.get_best_score()["validation"]["MAE"], model))
    return min(trials, key=lambda item: item[0])[1], [
        {"depth": model.get_param("depth"), "trees": model.tree_count_, "validation_mae": error}
        for error, model in trials]


def train_ecosystem(data, audit, model_id, name, environment, preliminary, version, destination):
    training, validation, test = split_periods(data, preliminary)
    stations = training.station.value_counts()
    potential = [station for station in stations.index if (test.station == station).sum() >= 100
                 and (training.station != station).sum() >= len(training) // 2
                 and (validation.station != station).sum() >= len(validation) // 2]
    held = potential[-1] if len(stations) >= 3 and potential else None
    if held:
        training = training[training.station.ne(held)]
        validation = validation[validation.station.ne(held)]
    model, trials = fit(training, validation)
    baseline = float(training[TARGET].median())
    _, val = evaluation(model, validation, baseline)
    evaluated, full = evaluation(model, test, baseline)
    # One real test row per calendar day limits repeated observations in local MAE.
    daily = evaluated.sort_values("local").groupby("day", sort=True).nth(0)
    metrics = score(daily, daily.predicted, baseline)
    metrics.update(independent=True, trainCount=len(training), inputCount=len(data),
                   validation=val, full_test=full, station_holdout=held, tuning=trials,
                   by_station={station: score(rows, rows.predicted, baseline)
                               for station, rows in evaluated.groupby("station")},
                   by_oxygen={str(level): score(rows, rows.predicted, baseline)
                              for level, rows in evaluated.groupby(
                                  pd.cut(evaluated[TARGET], [-.01, 3, 6, np.inf],
                                         labels=["0–3", ">3–6", ">6"]), observed=True)},
                   importance=dict(zip(X, model.get_feature_importance().tolist())),
                   periods={key: {"n": len(frame), "start": str(frame.local.min()), "end": str(frame.local.max())}
                            for key, frame in (("train", training), ("validation", validation), ("test", test))})
    destination.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination) as tmp:
        package = Path(tmp) / "package"
        package.mkdir()
        binary = package / "model.cbm"
        model.save_model(str(binary))
        meta = {"format": 1, "id": model_id, "name": name, "environment": environment, "version": version,
                "trainedAt": datetime.now(timezone.utc).isoformat(), "sha256": checksum(binary),
                "source": f"NOAA NERRS SWMP · {audit['source']} · SHA-256 {audit['sha256']}", "features": X,
                "conductivity": "specific_25c",
                "status": "evaluated" if not preliminary and full["mae"] < full["medianBaselineMae"] else "experimental",
                "configuration": model.get_params(),
                "validation": ("Preliminar · noviembre de 2026 · datos provisionales" if preliminary else
                               "Evaluación histórica y de estación · validación de campo en Tumbes pendiente")}
        write_json(package / "metadata.json", meta)
        write_json(package / "metrics.json", metrics)
        write_json(package / "feature_schema.json", {**SCHEMA, "features": dict(zip(X, UNITS))})
        p = profile(training[X])
        for field in ("Sal", "Depth"):
            p[field] = {str(q): float(v) for q, v in training[field].quantile([0, .5, 1]).dropna().items()}
        write_json(package / "environment_profile.json", p)
        daily[[*X, TARGET, "at", "station", "predicted", "absolute_error"]].to_csv(
            package / "validation_predictions.csv", index=False)
        key = publish(package, destination)
    return key, model, evaluated, metrics


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rookery", required=True, type=Path)
    parser.add_argument("--jobos", required=True, type=Path)
    parser.add_argument("--version", default="swmp-v1")
    parser.add_argument("--output", type=Path, default=storage())
    parser.add_argument("--reports", type=Path, required=True)
    args = parser.parse_args()
    args.reports.mkdir(parents=True, exist_ok=True)
    results = {}
    for source, offset, key, name, habitat, preliminary in [
        (args.rookery, -5, "rookery_bay", "Rookery Bay", "Manglar subtropical", True),
        (args.jobos, -4, "jobos_bay", "Jobos Bay", "Manglar tropical", False),
    ]:
        data, audit = clean_archive(source, offset)
        write_json(args.reports / f"{key}-limpieza.json", audit)
        print(key, len(data), flush=True)
        results[key] = train_ecosystem(data, audit, key, name, habitat, preliminary, args.version, args.output)
        write_json(args.reports / f"{key}-metricas.json", results[key][3])
    cross = {}
    for a, b in (("rookery_bay", "jobos_bay"), ("jobos_bay", "rookery_bay")):
        _, cross[f"{a}_to_{b}"] = evaluation(results[a][1], results[b][2],
                                              results[a][2][TARGET].median())
        cross[f"{a}_to_{b}"].pop("medianBaselineMae")
    write_json(args.reports / "evaluacion-cruzada.json", cross)
    from swmp_figures import figures
    figures(results, cross, args.reports)


if __name__ == "__main__":
    main()
