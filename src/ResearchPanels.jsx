import React, { useState } from "react";
import { compareEquilibrium } from "./research.js";

const fmt = (value) =>
  typeof value === "number" && Number.isFinite(value) ? value.toFixed(3) : "—";
function download(name, data) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function EquilibriumComparison() {
  const empty = {
    temperature: "",
    salinity: "",
    pressure: "",
    origin: "simulacion",
  };
  const [reference, setReference] = useState({ ...empty });
  const [current, setCurrent] = useState({ ...empty });
  const parse = (row) => ({
    ...row,
    ...Object.fromEntries(
      ["temperature", "salinity", "pressure"].map((key) => [
        key,
        row[key].trim() === "" ? null : Number(row[key]),
      ]),
    ),
  });
  const result = compareEquilibrium(parse(reference), parse(current));
  return (
    <section className="panel workspace-section">
      <h2>Comparar OD de equilibrio aproximado</h2>
      <p>
        Referencia física independiente de la predicción ML. Indica ambas
        condiciones y su procedencia; no representa cuánto oxígeno perdió
        realmente el agua.
      </p>
      <button
        onClick={() => {
          setReference({
            temperature: "25",
            salinity: "35",
            pressure: "1013.25",
            origin: "simulacion",
          });
          setCurrent({
            temperature: "30",
            salinity: "35",
            pressure: "1013.25",
            origin: "simulacion",
          });
        }}
      >
        Cargar ejemplo simulado 25 → 30 °C
      </button>
      {[
        [reference, setReference, "Condición de referencia"],
        [current, setCurrent, "Condición a comparar"],
      ].map(([row, set, title]) => (
        <fieldset key={title}>
          <legend>{title}</legend>
          <div className="field-grid">
            {Object.entries({
              temperature: "Temperatura del agua (°C)",
              salinity: "Salinidad (g/kg)",
              pressure: "Presión atmosférica (hPa)",
            }).map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  type="number"
                  step="any"
                  value={row[key]}
                  onChange={(e) => set({ ...row, [key]: e.target.value })}
                />
              </label>
            ))}
            <label>
              Procedencia
              <select
                value={row.origin}
                onChange={(e) => set({ ...row, origin: e.target.value })}
              >
                <option value="simulacion">Escenario simulado</option>
                <option value="medido">Condiciones medidas</option>
              </select>
            </label>
          </div>
        </fieldset>
      ))}
      {result ? (
        <>
          <div className="reading-results">
            <div>
              <small>Equilibrio de referencia</small>
              <strong>{fmt(result.referenceMgL)} mg/L</strong>
            </div>
            <div>
              <small>Equilibrio a comparar</small>
              <strong>{fmt(result.currentMgL)} mg/L</strong>
            </div>
            <div>
              <small>Cambio absoluto</small>
              <strong>{fmt(result.deltaMgL)} mg/L</strong>
            </div>
            <div>
              <small>Cambio relativo a la referencia</small>
              <strong>{fmt(result.deltaPercent)} %</strong>
            </div>
          </div>
          <p>
            {result.changed.length === 1 && result.changed[0] === "temperature"
              ? "Efecto de temperatura con salinidad y presión constantes."
              : "Efecto conjunto de las condiciones declaradas."}{" "}
            {result.deltaMgL < 0
              ? "Bajo equilibrio con el aire, estas condiciones corresponden a menos oxígeno por litro."
              : "El signo indica el cambio de solubilidad respecto a la referencia."}
          </p>
          <button
            onClick={() =>
              download("comparacion_equilibrio.json", {
                calculatedAt: new Date().toISOString(),
                method: "Benson–Krause",
                reference: parse(reference),
                current: parse(current),
                ...result,
                interpretation:
                  "Solubilidad de equilibrio; no OD real ni diagnóstico de salud.",
              })
            }
          >
            Exportar comparación y condiciones
          </button>
        </>
      ) : (
        <p>
          Completa las seis entradas: 0–40 °C, 0–40 g/kg y 507–1114 hPa. Usa 0
          g/kg solo para declarar un escenario de agua dulce. No se deduce
          salinidad del sensor de conductividad.
        </p>
      )}
      <p>
        El equilibrio no es un máximo absoluto ni el OD garantizado en la
        superficie. Puede existir sobresaturación. Calentamiento y respiración
        pueden limitar el hábitat si el suministro no cubre la demanda; la
        respuesta depende de especie y exposición. Este cálculo por sí solo no
        identifica consumo, hipoxia ni salud del manglar.
      </p>
      <p>
        <a href="https://www.usgs.gov/tools/dotables">USGS DOTABLES</a> ·{" "}
        <a href="https://doi.org/10.5194/bg-16-3959-2019">
          Hipoxia y hábitat de peces en manglares
        </a>
      </p>
    </section>
  );
}

export function LaboratoryPanel({ api, last }) {
  const [values, setValues] = useState({
    temperatura_c: "",
    ph: "",
    conductividad_ms_cm: "",
    presion_hpa: "",
  });
  const [mode, setMode] = useState("v3_calibrado");
  const [origin, setOrigin] = useState("manual");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const labels = {
    temperatura_c: "Temperatura del agua (°C)",
    ph: "pH",
    conductividad_ms_cm: "Conductividad anotada (mS/cm)",
    presion_hpa: "Presión atmosférica (hPa)",
  };
  const change = (setter, value) => {
    setter(value);
    setResult(null);
    setError("");
  };
  async function predict(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const rows = [
        Object.fromEntries(
          Object.entries(values).map(([key, value]) => [
            key,
            value.trim() === "" ? null : Number(value),
          ]),
        ),
      ];
      setResult(await api("laboratory/predict", { rows, mode, origin }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel workspace-section">
      <h2>Laboratorio Hach · modelos reales v3</h2>
      <p>
        Cuatro sensores → modelo → OD estimado en mg/L. El OD Hach se usa para
        evaluar el error, nunca como entrada. Sin hora ni código de mezcla.
      </p>
      <form onSubmit={predict}>
        <div className="field-grid">
          {Object.entries(labels).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                type="number"
                step="any"
                required
                value={values[key]}
                onChange={(e) =>
                  change(setValues, { ...values, [key]: e.target.value })
                }
              />
            </label>
          ))}
          <label>
            Modelo
            <select
              value={mode}
              onChange={(e) => change(setMode, e.target.value)}
            >
              <option value="v3_calibrado">
                v3 calibrado · menor máximo observado
              </option>
              <option value="v3">v3 · menor MAE observado</option>
            </select>
          </label>
          <label>
            Procedencia
            <select
              value={origin}
              onChange={(e) => change(setOrigin, e.target.value)}
            >
              <option value="manual">Datos ingresados manualmente</option>
              <option value="archivo">Transcripción de archivo</option>
              <option value="simulacion">Simulación</option>
              <option value="en_vivo">Lectura del dispositivo</option>
            </select>
          </label>
        </div>
        <button
          type="button"
          disabled={!last}
          onClick={() => {
            change(
              setValues,
              Object.fromEntries(
                Object.keys(labels).map((key, i) => [
                  key,
                  last[["temperature", "ph", "conductivity", "pressure"][i]] ==
                  null
                    ? ""
                    : String(
                        last[
                          ["temperature", "ph", "conductivity", "pressure"][i]
                        ],
                      ),
                ]),
              ),
            );
            setOrigin("en_vivo");
          }}
        >
          Copiar última lectura
        </button>{" "}
        <button disabled={busy}>
          {busy ? "Calculando…" : "Estimar OD de laboratorio"}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {result && (
        <div aria-live="polite">
          <h3>
            OD estimado por ML: {fmt(result.predictions[0].predictionMgL)} mg/L
          </h3>
          <p>
            {result.model} · {result.version} · {result.predictions[0].origin}.{" "}
            {result.predictions[0].status}.
          </p>
          <p>
            Equilibrio con proxy heredada:{" "}
            {fmt(result.predictions[0].equilibriumProxyMgL)} mg/L. Escenario de
            agua dulce: {fmt(result.predictions[0].freshwaterScenarioMgL)} mg/L.
          </p>
          <p>{result.physicalAssumptions}</p>
          <button onClick={() => download("od_laboratorio.json", result)}>
            Exportar entradas, modelo, procedencia y resultados
          </button>
        </div>
      )}
      <p>
        18 filas admitidas de 49; tres fotos, recipientes independientes
        desconocidos y datos explorados repetidamente. Referencia Hach de
        laboratorio: modelo exacto, calibración y simultaneidad sin documentar.
        La conductividad procede de TDS: utiliza el valor anotado sin
        convertirlo otra vez ni asumir compensación a 25 °C.
      </p>
      <table>
        <caption>
          Diagnóstico de desarrollo reservado por foto · mismas 18 etiquetas
        </caption>
        <thead>
          <tr>
            <th>Procedimiento</th>
            <th>MAE (mg/L)</th>
            <th>RMSE (mg/L)</th>
            <th>Máximo (mg/L)</th>
          </tr>
        </thead>
        <tbody>
          {[
            ["Física aproximada", 0.3943, 0.6151, 1.7009],
            ["CatBoost v3", 0.34, 0.5543, 1.71],
            ["v3 calibrado", 0.3975, 0.5602, 1.5806],
            ["RF anterior", 0.3508, 0.543, 1.6736],
          ].map((row) => (
            <tr key={row[0]}>
              {row.map((v, i) => (
                <td key={i}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        El calibrado reduce el máximo observado y aumenta el MAE respecto a v3.
        No garantiza ese error en lecturas futuras; R² ≈ 0,019. No es validación
        independiente ni de campo. La demostración UPCH V1 y Florida se
        conservan por separado.
      </p>
    </section>
  );
}

export function ProjectEvidence() {
  return (
    <section className="panel workspace-section">
      <h2>Alcance y sustento de YakuToring</h2>
      <p>
        Desarrollar un prototipo de monitoreo multiparamétrico que estime OD
        mediante aprendizaje automático con información física y analice cómo
        las condiciones medidas modifican el oxígeno de equilibrio, para apoyar
        el estudio de la oxigenación en manglares, con evaluación experimental
        en laboratorio.
      </p>
      <p>
        El laboratorio permite comprobar la cadena de cálculo y estudiar el
        error frente a una referencia real. Las pruebas de software, el
        desempeño predictivo y el funcionamiento del montaje son evidencias
        diferentes.
      </p>
      <p>
        Para una futura evaluación en manglar, sensores y referencia deben
        representar la misma condición del agua. Una lectura Hach horas después
        en laboratorio no demuestra el OD original del sitio: el transporte
        puede alterarlo. Registrar lugar, hora, profundidad y marea aporta
        contexto, sin convertirlos en entradas del modelo ni inventar registros
        antiguos.
      </p>
      <p>
        El Hach existente podría servir en campo si su modelo, sonda, estado y
        procedimiento son aptos. No se exige comprar otro ni obtener nuevas
        mediciones para completar esta integración.
      </p>
      <p>
        La utilidad futura es estimar entre comprobaciones directas; ahorro,
        sustitución de sonda y generalización a otros manglares siguen sin
        demostrarse. Un rango de residuos o una clasificación de salud requiere
        evidencia adicional: no se deduce del equilibrio.
      </p>
      <p>
        <a href="https://pubs.usgs.gov/tm/09/a6.2/tm9a6.2.pdf">
          USGS: medición de OD en campo
        </a>{" "}
        ·{" "}
        <a href="https://doi.org/10.4319/lo.1984.29.3.0620">Benson y Krause</a>{" "}
        ·{" "}
        <a href="https://doi.org/10.1890/10-2369.1">
          Solubilidad, presión parcial y suministro a organismos
        </a>
      </p>
    </section>
  );
}
