"""Export plots from executed SWMP evaluations, without redistributing raw data."""
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from adaptive import TARGET

LABELS = ["Temperatura (°C)", "pH", "Conductividad específica (mS/cm)"]
SITES = ["Rookery Bay", "Jobos Bay"]
COLORS = ["#137d77", "#294b70"]


def save(fig, folder, name):
    for extension in ("png", "svg"):
        fig.savefig(folder / f"{name}.{extension}", dpi=175, bbox_inches="tight", facecolor="white")
    plt.close(fig)


def figures(results, cross, folder):
    values = list(results.values())
    with plt.rc_context({"font.family": "DejaVu Sans", "axes.spines.top": False, "axes.spines.right": False,
                         "axes.labelcolor": "#23384b", "text.color": "#23384b", "svg.fonttype": "none"}):
        fig, axes = plt.subplots(2, 3, figsize=(13, 7), layout="constrained")
        fig.suptitle("Evaluación cronológica del oxígeno disuelto", fontsize=18, fontweight="bold")
        for row, ((_, _, predictions, metrics), name, color) in enumerate(zip(values, SITES, COLORS)):
            ax, errors, importance = axes[row]
            observed = predictions[TARGET]
            ax.hexbin(observed, predictions.predicted, gridsize=35, bins="log", mincnt=1, cmap="GnBu")
            maximum = max(observed.max(), predictions.predicted.max())
            ax.plot([0, maximum], [0, maximum], color="#687581", linestyle="--", linewidth=1)
            ax.set(title=f"{name} · n={len(observed):,}", xlabel="OD observado (mg/L)", ylabel="OD estimado (mg/L)")
            errors.hist(predictions.residual, bins=60, color=color, density=True)
            errors.axvline(0, color="#687581", linestyle="--")
            errors.set(title="Distribución de residuos", xlabel="Estimado − observado (mg/L)", ylabel="Densidad")
            importance.barh(["Temperatura", "pH", "Conductividad"], list(metrics["importance"].values()), color=color)
            importance.set(title="Importancia CatBoost", xlabel="Importancia relativa")
        save(fig, folder, "evaluacion")

        fig, axes = plt.subplots(1, 4, figsize=(14, 3.6), layout="constrained")
        fig.suptitle("Condiciones ambientales del conjunto de prueba", fontsize=17, fontweight="bold")
        features = list(values[0][3]["importance"])
        for ax, field, label in zip(axes, [*features, TARGET], [*LABELS, "OD observado (mg/L)"]):
            arrays = [item[2][field] for item in values]
            bins = np.histogram_bin_edges(pd.concat(arrays), bins=36)
            for name, style, color, array in zip(SITES, ["-", "--"], COLORS, arrays):
                ax.hist(array, bins=bins, density=True, histtype="step", linewidth=1.7, color=color, linestyle=style, label=name)
            ax.set(xlabel=label, ylabel="Densidad")
        axes[0].legend(frameon=False)
        save(fig, folder, "distribuciones")

        fig, axes = plt.subplots(1, 2, figsize=(11, 4.1), layout="constrained")
        fig.suptitle("Error histórico de CatBoost en registros de prueba", fontsize=17, fontweight="bold")
        for i, ((_, _, _, metrics), name, color) in enumerate(zip(values, SITES, COLORS)):
            errors = metrics["by_oxygen"]
            labels = ["0–3", ">3–6", ">6"]
            bars = axes[0].bar(np.arange(3) + (i-.5)*.35, [errors.get(key, {}).get("mae", np.nan) for key in labels],
                               .35, label=name, color=color)
            axes[0].bar_label(bars, fmt="%.2f", fontsize=8)
        axes[0].set(xticks=range(3), xticklabels=labels, xlabel="OD observado (mg/L)", ylabel="MAE (mg/L)",
                    title="Rendimiento por intervalo")
        axes[0].legend(frameon=False)
        for i, ((_, _, _, metrics), name, color) in enumerate(zip(values, SITES, COLORS)):
            errors = [metrics["full_test"]["mae"], list(cross.values())[1-i]["mae"], metrics["full_test"]["medianBaselineMae"]]
            bars = axes[1].bar(np.arange(3)+(i-.5)*.35, errors, .35, color=color, label=f"Prueba {name}")
            axes[1].bar_label(bars, fmt="%.2f", fontsize=8)
        axes[1].set(xticks=range(3), xticklabels=["Mismo sitio", "Otro sitio", "Mediana local"], ylabel="MAE (mg/L)",
                    title="Comparación dentro y fuera de cada ecosistema")
        axes[1].legend(frameon=False)
        save(fig, folder, "comparacion")

        fig, ax = plt.subplots(figsize=(12, 4.3), layout="constrained")
        ax.set(xlim=(0, 12), ylim=(0, 4.8))
        ax.axis("off")
        ax.text(.35, 4.4, "YakuToring | De la medición LoRa a la estimación de OD", fontsize=19, weight="bold")
        for x, y, label in [
            (1.55, 3.15, "Sensores físicos\nTemperatura · pH · EC"),
            (4.5, 3.15, "Heltec + LoRa\nReceiver USB o agente HTTPS"),
            (7.45, 3.15, "Express\nNormalización de unidades"),
            (10.45, 3.15, "Python + CatBoost\nPerfil, selección y estimación"),
            (7.45, 1.15, "SQLite\nCapturas y OD de referencia"),
            (10.45, 1.15, "Panel YakuToring\nEstimación y advertencias"),
        ]:
            ax.text(x, y, label, ha="center", va="center", fontsize=10,
                    bbox={"boxstyle": "round,pad=.65", "fc": "#edf5f4", "ec": "#137d77"})
        for a, b in [((2.73, 3.15), (3.25, 3.15)), ((5.75, 3.15), (6.35, 3.15)),
                     ((8.53, 3.15), (9.2, 3.15)), ((10.45, 2.72), (10.45, 1.59)),
                     ((7.45, 2.72), (7.45, 1.59)), ((8.65, 1.45), (9.9, 2.68))]:
            ax.annotate("", xy=b, xytext=a, arrowprops={"arrowstyle": "->", "lw": 1.4, "color": "#294b70"})
        ax.text(.35, .2, "OD de referencia: sonda externa vinculada a la captura. OD virtual: estimación en mg/L.", fontsize=10)
        save(fig, folder, "arquitectura")
