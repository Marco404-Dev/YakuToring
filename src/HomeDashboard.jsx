import React, { useEffect, useRef, useState } from "react";
import { display, finite, sensors } from "./sensors.js";
import Validation from "./LaboratoryValidation.jsx";
import PhysicalOxygen from "./PhysicalOxygen.jsx";
import { EstimateOxygen, ModelComparison } from "./OxygenML.jsx";
import modelRanges from "../config/home-model-ranges.json";
import {
  Equilibrium, History, LiveMonitor, LoRa, SensorStrip, Station,
  mergeObservations, stamp, useAssistant, useHomeHistory,
} from "./HomeObservatory.jsx";

const validation = {
  experimental: "Experimental",
  evaluated: "Evaluado históricamente",
  operational: "Operativo",
};
const preferenceKey = "yakutoring-home-model";
const decimal = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 1 });
const similarity = (value) => value < .1 ? "<0,1 %" : `${decimal.format(value)} %`;
const time = new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", timeStyle: "medium" });
const modelName = "Apalachicola Bay · CatBoost 07";
const ecosystemModels = [
  ["apalachicola_bay", modelName],
  ["jobos_bay", "Jobos Bay"],
  ["rookery_bay", "Rookery Bay"],
  ["laboratorio_upch", "Laboratorio UPCH V3"],
];
function SimilarityExplanation({ model, score, last, reason, preview }) {
  const bounds = modelRanges[model.key];
  const variables = sensors.filter(({ key }) => bounds?.[key] && finite(last?.[key]));
  const outside = variables.filter(({ key }) => last[key] < bounds[key][0] || last[key] > bounds[key][1]);
  return <details className="home-comparison-reason">
    <summary>Explicar similitud de {model.name}</summary>
    {!score && <p>{reason}.</p>}
    {score?.compatibility < .1 && <p>La similitud calculada es menor de 0,1 %. Antes se veía como 0 % al redondearse.</p>}
    {score && variables.length > 0 && <ul>
      {variables.map(({ key, name, unit }) => {
        const [min, max] = bounds[key];
        return <li key={key}>
          <strong>{name}</strong> · Lectura {display(last[key], key)}{unit && ` ${unit}`} ·
          {" "}Rango {display(min, key)} a {display(max, key)}{unit && ` ${unit}`}
          {(last[key] < min || last[key] > max) && <b> · Fuera del rango</b>}
        </li>;
      })}
    </ul>}
    {score?.ood && <p>{outside.length
      ? "Hay mediciones fuera del rango. El porcentaje toma en cuenta el conjunto de variables."
      : "La combinación de variables o la ventana reciente quedó fuera del perfil multivariado."}</p>}
    {score && !score.ood && <p>El motor encontró la lectura dentro del perfil ambiental de este modelo.</p>}
    {preview && <p>Comparación exploratoria con conductividad compensada a 25 °C asumida.</p>}
    {score && <p>La similitud compara la lectura con el entorno de entrenamiento. El estado de validación y el error del modelo se evalúan por separado.</p>}
  </details>;
}

function ModelSimilarityComparison({ models, ranking, exploratory = [], last }) {
  const scores = new Map(ranking.map((item) => [item.key, item]));
  const previews = new Map(exploratory.map((item) => [item.key, item]));
  const comparedType = models.find((model) => scores.has(model.key))?.conductivity;
  const entries = [
    ...models,
    ...ecosystemModels.filter(([id]) => !models.some((model) => model.id === id || model.key?.startsWith(`${id}@`)))
      .map(([id, name]) => ({ key: id, name, unavailable: true })),
  ].sort((a, b) => (scores.get(b.key)?.compatibility ?? previews.get(b.key)?.compatibility ?? -1)
    - (scores.get(a.key)?.compatibility ?? previews.get(a.key)?.compatibility ?? -1));
  return <ul className="home-comparison" aria-label="Similitud ambiental por modelo">
    {entries.map((model) => {
      const preview = !scores.has(model.key) && previews.has(model.key);
      const score = scores.get(model.key) || previews.get(model.key);
      const available = finite(score?.compatibility);
      const reason = available
        ? score.ood ? "Fuera del perfil de entrenamiento" : `Dentro del perfil · ${validation[score.status]}`
        : model.unavailable ? "Disponible para comparar cuando esté cargado y habilitado"
          : comparedType && model.conductivity && model.conductivity !== comparedType
            ? "Requiere un tipo de conductividad distinto al de esta lectura"
            : "Sin similitud calculada para esta lectura";
      return <li key={model.key} className={score?.ood ? "home-comparison-outside" : undefined}>
        <div className="home-comparison-title">
          <strong>{model.name}</strong>
          <b>{available ? similarity(score.compatibility) : "—"}</b>
        </div>
        {available && <div className="home-comparison-track" aria-hidden="true">
          <span style={{ width: `${score.compatibility}%` }} />
        </div>}
        <small>{reason}</small>
        {preview && <small className="home-preview-label">Exploratorio · EC a 25 °C asumida
          {finite(score.predictionMgL) && ` · OD ${score.predictionMgL.toFixed(2)} mg/L`}
        </small>}
        <SimilarityExplanation model={model} score={score} last={last} reason={reason} preview={preview} />
      </li>;
    })}
  </ul>;
}

function ProbeReference({ api, current, stream, onSaved }) {
  const [frozen, setFrozen] = useState(null);
  const [od, setOD] = useState("");
  const [sample, setSample] = useState("");
  const [previous, setPrevious] = useState(null);
  const [saved, setSaved] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const difference = od.trim() && finite(Number(od)) && frozen
    ? Math.abs(frozen.predictionMgL - Number(od)) : null;

  async function save(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const observedAt = new Date(String(fields.get("observed")) + "-05:00");
    if (!finite(+observedAt) || Math.abs(+observedAt - Date.parse(frozen.reading.at)) > 900000) {
      setError("La medición de la sonda debe corresponder a la muestra y estar a menos de 15 minutos de la captura.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      setSaved(await api("adaptive/home-reference", {
        stream: frozen.stream, readingId: frozen.reading.id, model: frozen.model,
        predictionMgL: frozen.predictionMgL, assumed: frozen.assumed,
        odMgL: Number(od), group: sample, observedAt: observedAt.toISOString(),
        addToTraining: fields.has("train"),
      }));
      onSaved({ odMgL: Number(od), observedAt: observedAt.toISOString(), model: frozen.model,
        predictionMgL: frozen.predictionMgL, assumed: frozen.assumed, record: sample });
      setPrevious({ stream: frozen.stream, code: sample });
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return <section className="home-probe" aria-label="OD de referencia">
    {!frozen ? <button type="button" disabled={!current || !stream} onClick={() => {
      const now = new Date();
      const date = now.toLocaleDateString("sv-SE", { timeZone: "America/Lima" });
      const code = `M-${date}-${crypto.randomUUID().slice(0, 8)}`;
      setFrozen({ ...current, stream, code });
      setSample(code);
      setOD("");
      setSaved(null);
      setError("");
    }}>Registrar OD de la sonda</button> : <>
      <p><strong>{frozen.name}</strong> · Estimado {frozen.predictionMgL.toFixed(2)} mg/L · {time.format(new Date(frozen.reading.at))}</p>
      <p>{sensors.map(({ key, name, unit }) =>
        `${name} ${display(frozen.reading[key], key)}${unit ? ` ${unit}` : ""}`).join(" · ")}</p>
      {frozen.assumed && <p>Predicción exploratoria con EC a 25 °C asumida.</p>}
      {saved ? <p role="status">Diferencia guardada: {saved.differenceMgL.toFixed(2)} mg/L.
        {saved.training && " Referencia añadida a la campaña."}</p> :
        <form onSubmit={save}>
          <label>Fecha y hora de la sonda (Lima)
            <input name="observed" type="datetime-local" step="1" required />
          </label>
          <label>OD medido en esa misma muestra (mg/L)
            <input value={od} onChange={(event) => setOD(event.target.value)} type="number" min="0" max="50" step="any" required />
          </label>
          {difference !== null && <p role="status">Diferencia frente a la sonda: <strong>{difference.toFixed(2)} mg/L</strong></p>}
          <p>Código de muestra: <strong>{sample}</strong></p>
          {previous?.stream === frozen.stream && <button type="button" disabled={busy}
            onClick={() => setSample(sample === previous.code ? frozen.code : previous.code)}>
            {sample === previous.code ? "Asignar código nuevo" : "Usar el código de la muestra anterior"}
          </button>}
          {frozen.reading.captureId
            ? <label className="checkbox-row"><input type="checkbox" name="train" /> Agregar la referencia a datos de entrenamiento de la campaña</label>
            : <p>Para agregar datos de entrenamiento, <a href="#sesiones">inicia una campaña</a> y registra una de sus lecturas.</p>}
          {error && <p role="alert">{error}</p>}
          <button type="submit" disabled={busy}>Guardar comparación</button>
        </form>}
      <button type="button" disabled={busy} onClick={() => setFrozen(null)}>{saved ? "Registrar otra muestra" : "Cancelar"}</button>
    </>}
    {!current && !frozen && <small>Se necesita un paquete de la sesión con una estimación vinculada. Para muestras archivadas, usa <a href="#validacion">Validación experimental</a>.</small>}
  </section>;
}

export default function HomeDashboard({ api, adaptive, live, last, online, receiving, attention = [],
  stream, rows = [], now = Date.now(), receiver, connectedAt, connecting, mlStatus, experiments = [],
  page = "resumen", canManage = false }) {
  const [variable, setVariable] = useState("temperature");
  const [period, setPeriod] = useState("1h");
  const [range, setRange] = useState(null);
  const [salinity, setSalinity] = useState(() => {
    try {
      const value = JSON.parse(localStorage.getItem("yakutoring-salinity-scenario"));
      return finite(value) && value >= 0 && value <= 40 ? value : null;
    } catch { return null; }
  });
  function updateSalinity(value) {
    setSalinity(value);
    try { localStorage.setItem("yakutoring-salinity-scenario", JSON.stringify(value)); } catch {}
  }
  const [savedReference, setSavedReference] = useState(null);
  const chartRef = useRef(null);
  const assistant = useAssistant(api, online && page === "resumen");
  const readArchive = ["resumen", "iot", "evolucion", "fisica", "validacion", "modelos", "comparacion", "oxigeno"].includes(page);
  const recent = useHomeHistory(api, online && readArchive, "1h");
  const archive = useHomeHistory(api, online && page === "evolucion" && period !== "1h", period, period === "custom" ? range : null);
  const history = period === "1h" ? recent : archive;
  const sessionRows = rows.length ? rows : last ? [last] : [];
  const sensorRows = mergeObservations(recent.latest || [], sessionRows);
  const plotRows = mergeObservations(history.rows || [], sessionRows.map((row) => ({
    ...row, ...(row.od_model ? { model: row.od_model, modelName: row.od_model_name } : {}),
  })));
  const experimentReference = experiments.flatMap(({ samples }) => samples || [])
    .filter(({ reference, referenceAt }) => finite(reference) && finite(Date.parse(referenceAt)))
    .reduce((latest, item) => !latest || Date.parse(item.referenceAt) > Date.parse(latest.referenceAt) ? item : latest, null);
  const measured = experimentReference && {
    odMgL: experimentReference.reference,
    record: experimentReference.metadata?.code || experimentReference.id,
    observedAt: experimentReference.referenceAt,
    predictionMgL: experimentReference.prediction?.models?.catboost?.value,
    model: experimentReference.prediction?.models?.catboost?.name || "CatBoost",
  };
  const reference = [savedReference, recent.reference, measured].filter(Boolean)
    .sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt))[0];
  const [catalog, setCatalog] = useState(null);
  const [retry, setRetry] = useState(0);
  const [selection, setSelection] = useState(() => {
    try {
      const saved = localStorage.getItem(preferenceKey);
      return saved === "laboratorio_upch@v1" ? "auto" : saved || "auto";
    } catch { return "auto"; }
  });
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!online || mlStatus === "starting" || !["modelos", "comparacion", "oxigeno", "clustering"].includes(page)) return;
    let active = true;
    async function refresh() {
      try {
        const result = await api("adaptive/models");
        if (active) setCatalog(result);
      } catch {
        if (active) setCatalog({ error: true });
      }
    }
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => { active = false; clearInterval(timer); };
  }, [api, online, retry, mlStatus, page]);
  const models = catalog?.models?.filter((model) => model.enabled) || [];
  const ranking = adaptive?.ranking || [];
  const candidates = new Map(ranking.map((model) => [model.key, model]));
  const recommendation = candidates.get(adaptive?.recommended);
  const { at, temperature, ph, conductivity, pressure } = last || {};
  const previewReady = ["resumen", "clustering", "validacion"].includes(page) && receiving && Boolean(at) && [temperature, ph, conductivity].every(finite);
  const previewResult = previewReady && preview?.at === at ? preview : null;
  const exploratory = new Map((previewResult?.ranking || []).map((item) => [item.key, item]));
  const upchKey = candidates.has("laboratorio_upch@v3") ? "laboratorio_upch@v3" : "laboratorio_upch@v2";
  const labCandidate = candidates.get(upchKey) || exploratory.get(upchKey);
  const labSuggestion = labCandidate && !labCandidate.ood && finite(labCandidate.compatibility)
    && finite(labCandidate.predictionMgL)
    && [...new Map([...exploratory, ...candidates]).values()].every((model) =>
      !finite(model.compatibility) || model.compatibility <= labCandidate.compatibility)
    ? labCandidate : null;
  useEffect(() => {
    if (!previewReady) return;
    let active = true;
    api("adaptive/predict", {
      rows: [[temperature, ph, conductivity, finite(pressure) ? pressure : null]],
      conductivity: "specific_25c",
      at,
    }).then((result) => {
      if (active) setPreview({ at, ranking: result.ranking });
    }).catch(() => {
      if (active) setPreview({ at, error: true });
    });
    return () => { active = false; };
  }, [api, previewReady, at, temperature, ph, conductivity, pressure]);
  const legacy = receiving && live?.at === last?.at && finite(live?.models?.catboost?.value) ? {
    key: live.environment === 'laboratorio' ? 'laboratorio_hach@v3_calibrado' : "apalachicola_bay@catboost-07", name: live.models.catboost.name || modelName, status: "experimental",
    predictionMgL: live.models.catboost.value, ood: /fuera de distribución|fuera del rango local|limitada/i.test(live.status || ""),
  } : null;
  const automatic = selection === "auto";
  const automaticModel = adaptive?.automaticSelected;
  const operational = legacy?.key === "laboratorio_hach@v3_calibrado" ? legacy : adaptive?.selected || legacy;
  const closest = [...new Map([...exploratory, ...candidates]).values()]
    .filter((model) => finite(model.compatibility))
    .reduce((best, model) => !best || model.compatibility > best.compatibility ? model : best, null);
  const displayed = legacy?.key === "laboratorio_hach@v3_calibrado" ? legacy
    : recommendation || labSuggestion || closest || legacy;
  const selected = automatic
    ? displayed
    : (candidates.get(selection) || (legacy?.key === selection ? legacy : null)
      || exploratory.get(selection));
  const assumedSelection = selected && selected === exploratory.get(selected.key);
  const value = selected?.predictionMgL;
  const updatedAt = finite(value) ? last?.at : null;
  function choose(key) {
    setSelection(key);
    try { localStorage.setItem(preferenceKey, key); } catch {}
  }
  const historicalEstimate = sensorRows.findLast((row) => finite(row.od_estimado_mg_l));
  const missingPredictionInputs = [
    [temperature, "temperatura"], [ph, "pH"], [conductivity, "conductividad"],
  ].filter(([input]) => !finite(input)).map(([, label]) => label);
  const referenceRow = sessionRows.findLast((row) => finite(row.od_estimado_mg_l) && Number.isSafeInteger(row.id));
  const eligibleReference = updatedAt && receiving ? {
    reading: last, name: selected.name, model: selected.key, predictionMgL: value, assumed: assumedSelection,
  } : referenceRow ? {
    reading: referenceRow, name: referenceRow.od_model_name || "CatBoost de la estación",
    model: referenceRow.od_model || (live?.environment === "laboratorio" ? "laboratorio_hach@v3_calibrado" : "apalachicola_bay@catboost-07"),
    predictionMgL: referenceRow.od_estimado_mg_l,
  } : null;
  const latestPhysical = sensorRows.findLast((row) => finite(row.temperature) && finite(row.pressure));
  if (page === "fisica") return <div className="home-dashboard">
    <PhysicalOxygen last={last} latest={latestPhysical} receiving={receiving} onSaveSalinity={updateSalinity} />
  </div>;
  if (page === "validacion") return <div className="home-dashboard">
    <Validation reference={reference} />
    <section className="observatory-panel" aria-labelledby="modelo-sonda">
      <h2 id="modelo-sonda">Registrar OD de referencia</h2>
      <ProbeReference api={api} stream={stream} onSaved={setSavedReference} current={online ? eligibleReference : null} />
    </section>
  </div>;
  if (page.startsWith("lora")) return <div className="home-dashboard home-radio-page">
    <LoRa api={api} view={page} rows={sessionRows} receiving={receiving} receiver={receiver} connectedAt={connectedAt} online={online} />
  </div>;
  if (page === "iot") return <div className="home-dashboard">
    <LiveMonitor rows={sessionRows} available={sensorRows} receiving={receiving} now={now}
      estimate={historicalEstimate} variable={variable} setVariable={setVariable} />
  </div>;
  if (page === "evolucion") return <div className="home-dashboard">
    <History chartRef={chartRef} rows={plotRows} recentRows={sensorRows} variable={variable} setVariable={setVariable} period={period}
      setPeriod={setPeriod} range={range} setRange={setRange} history={history} salinity={salinity} now={now} />
  </div>;
  if (page === "clustering") return <div className="home-dashboard">
    <section className="observatory-panel" aria-labelledby="ecosystems-heading">
      <h2 id="ecosystems-heading">Aplicabilidad por ecosistema</h2>
      <p>La similitud indica cercanía ambiental al dominio de entrenamiento. Revisa los rangos de cada perfil para interpretar la extrapolación.</p>
      <ModelSimilarityComparison models={models} ranking={ranking} exploratory={previewResult?.ranking} last={last} />
    </section>
  </div>;
  if (page === "modelos" || page === "comparacion") return <ModelComparison api={api} catalog={catalog}
    onCatalog={setCatalog} retry={() => setRetry((old) => old + 1)} canManage={canManage} rows={sensorRows}
    operational={receiving ? operational : null} selection={selection} choose={choose} />;
  if (page === "oxigeno") return <EstimateOxygen api={api} catalog={catalog} last={last} latest={sensorRows.findLast((row) => [row.temperature, row.ph, row.conductivity].every(finite)) || sensorRows.at(-1)} receiving={receiving} />;

  return <div className="home-dashboard home-executive">
    <Station online={online} receiver={receiver} receiving={receiving} connecting={connecting}
      mlStatus={mlStatus} assistant={assistant} loaded={Boolean(stream)} />
    <section aria-labelledby="home-od">
      <div className="observatory-heading"><h2 id="home-od">Oxígeno disuelto</h2></div>
      <div className="observatory-oxygen">
        <Equilibrium last={latestPhysical} salinity={salinity} setSalinity={updateSalinity} summary
          receiving={receiving && new Date(latestPhysical?.at).getTime() === Date.parse(last?.at)} />
        <article className="observatory-od">
          <h3>Oxígeno disuelto estimado</h3>
          {finite(value) ? <div className="home-value"><strong>{value.toFixed(2)}</strong> <span>mg/L</span></div>
                        : historicalEstimate ? <>
              <p className="observatory-measure"><strong>{historicalEstimate.od_estimado_mg_l.toFixed(2)}</strong> mg/L</p>
              <p>Última estimación registrada · {historicalEstimate.modelName || "CatBoost de la estación"}</p>
              <time dateTime={historicalEstimate.at}>{stamp(historicalEstimate.at)}</time>
            </> : <p className="observatory-measure">Sin estimación disponible</p>}
          {finite(value) ? <p>{selected.name}</p> : <p role="status">{receiving
            ? missingPredictionInputs.length
              ? `Sin estimación en vivo. Campos ausentes en el último paquete: ${missingPredictionInputs.join(", ")}.`
              : "En espera de una estimación del motor para el último paquete."
            : "En espera de una lectura reciente del Receiver."}</p>}
          {updatedAt && <time dateTime={updatedAt}>{stamp(updatedAt)}</time>}
          {finite(value) && <p>{validation[selected.status]} · {automatic
            ? selected === legacy ? "Respaldo automático" : selected.key === automaticModel?.key && !selected.ood
              ? "Automático" : "Vista exploratoria"
            : selected.key === operational?.key && !assumedSelection ? "Coincide con el operativo" : "Exploración manual"}
            {selected.ood ? " · Fuera del perfil (extrapolación)" : finite(selected.compatibility) ? " · Dentro del perfil" : " · Extrapolación sin determinar"}
            {assumedSelection && " · EC a 25 °C asumida"}
          </p>}
          <a href="#modelos">Abrir análisis predictivo</a>
        </article>
        <article className="observatory-od">
          <h3>OD medido · Sonda de referencia</h3>
          {reference ? <>
            <p className="observatory-measure"><strong>{reference.odMgL.toFixed(2)}</strong> mg/L</p>
            <time dateTime={reference.observedAt}>{stamp(reference.observedAt)}</time>
            {reference.record && <p>Registro · {reference.record}</p>}
            {finite(reference.predictionMgL) && <p>En esa muestra · {reference.predictionMgL.toFixed(2)} mg/L estimados · {reference.model}
              {reference.assumed && " · EC a 25 °C asumida"}</p>}
          </> : <p className="observatory-measure">Sin medición registrada</p>}
          <a href="#validacion">Registros y mediciones de referencia</a>
        </article>
      </div>
    </section>
    <SensorStrip rows={sensorRows} receiving={receiving} last={last} now={now} summary />
    <nav className="home-shortcuts" aria-label="Explorar el observatorio">
      <a href="#lora">Telemetría LoRa</a><a href="#historial">Historial de mediciones</a>
      {attention.length > 0 && <a href="#anomalias">{attention.length} hallazgos recientes</a>}
    </nav>
  </div>;
}
