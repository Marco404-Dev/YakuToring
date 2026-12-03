import React, { useEffect, useId, useState } from "react";
import { display, finite, sensors } from "./sensors.js";
import modelRanges from "../config/home-model-ranges.json";
import "./home.css";
import PhysicalODPanel from "./PhysicalODPanel.jsx";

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
const paths = {
  temperature: "M10 13V5a2 2 0 0 1 4 0v8a4 4 0 1 1-4 0zm2 1v3",
  ph: "M9 3h6m-5 0v7l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M8 15h8",
  conductivity: "m13 2-8 12h6l-1 8 9-12h-6z",
  pressure: "M4 18a9 9 0 1 1 16 0H4zm8-3 4-5",
};

function Trend({ readings }) {
  if (readings.length < 2) return <p className="home-trend-empty">En espera de dos estimaciones recientes del mismo modelo.</p>;
  const low = Math.min(...readings);
  const high = Math.max(...readings);
  const range = Math.max(high - low, .05);
  const line = readings.map((value, index) =>
    `${10 + index * 280 / (readings.length - 1)},${65 - 50 * (value - low) / range}`).join(" ");
  return <figure className="home-trend">
    <figcaption>Tendencia reciente · mg/L</figcaption>
    <svg viewBox="0 0 300 75" role="img" aria-label={`Tendencia de OD entre ${low.toFixed(2)} y ${high.toFixed(2)} mg/L`}>
      <path d="M10 15H290 M10 40H290 M10 65H290" className="home-gridline" />
      <polyline points={line} vectorEffect="non-scaling-stroke" />
    </svg>
    <div><span>{low.toFixed(2)} mín.</span><span>{high.toFixed(2)} máx.</span></div>
  </figure>;
}

function SimilarityRing({ percent }) {
  const available = finite(percent);
  return <div className="home-similarity-ring"
    role={available ? "meter" : undefined}
    aria-label="Similitud ambiental"
    aria-valuemin={available ? 0 : undefined}
    aria-valuemax={available ? 100 : undefined}
    aria-valuenow={available ? percent : undefined}>
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <circle className="home-ring-track" cx="50" cy="50" r="44" />
      {available && <circle className="home-ring-fill" cx="50" cy="50" r="44" pathLength="100"
        style={{ "--ring-offset": 100 - percent }} />}
    </svg>
    <div className="home-ring-caption"><b>{available ? similarity(percent) : "—"}</b><small>Similitud</small></div>
  </div>;
}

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

function Recommended({ recommendation, models, adaptive, catalog, legacy, exploratory, last, labSuggestion, onChoose, displayed }) {
  const detailId = useId();
  const ranking = adaptive?.ranking || [];
  const displayedPreview = exploratory?.some((model) => model === displayed);
  const current = models.find((item) => item.key === displayed?.key);
  const outside = ranking.filter((model) => model.ood).length;
  const matchLevel = recommendation?.compatibility >= 100 * Math.exp(-.25) ? "alta" : "moderada";
  const unavailable = catalog?.models ? Math.max(0, models.length - ranking.length) : null;
  return <section className="home-recommended" aria-labelledby="home-recommendation">
    <h2 id="home-recommendation">Modelo recomendado</h2>
    <strong>{recommendation?.name || (labSuggestion ? "Sugerencia exploratoria" : "Ningún modelo recomendado")}</strong>
    <div className={`home-match${displayed?.ood ? " home-match-outside" : ""}`}>
      <SimilarityRing percent={displayed?.compatibility} />
      <div>
        {displayed && <>
          {!recommendation && <small>{displayed === legacy ? "Modelo de respaldo" : "Mayor similitud calculada"}</small>}
          {!recommendation && <b>{displayed.name}</b>}
          <span className="home-match-status">{displayed === legacy ? "Similitud sin calcular" : displayed.ood ? "Fuera del perfil"
            : recommendation ? `Compatibilidad ${matchLevel}` : "Dentro del perfil"}</span>
        </>}
        <p>{recommendation
          ? recommendation.status === "evaluated" ? "Recomendación exploratoria. Validación local pendiente." : "La lectura encaja en el perfil del modelo."
          : labSuggestion ? `${labSuggestion.name} encaja en el perfil de esta prueba de laboratorio. Su validación independiente sigue pendiente.`
          : displayed && displayed !== legacy && displayed.ood ? "El modelo más parecido quedó fuera de su perfil. Su estimación es una extrapolación."
          : outside && outside === ranking.length ? (outside === 1 ? "El único modelo con similitud calculada quedó fuera de su perfil." : "Todos los modelos comparados quedaron fuera de sus perfiles.")
            : ranking.length ? "Los modelos dentro del perfil aún carecen del respaldo requerido para una recomendación automática."
              : catalog?.error ? "Catálogo no disponible." : "En espera de lecturas comparables."}</p>
        {displayedPreview && <small className="home-preview-label">Comparación exploratoria · EC a 25 °C asumida</small>}
      </div>
    </div>
    {!recommendation && labSuggestion && <button className="home-lab-choice" type="button" onClick={() => onChoose(labSuggestion.key)}>
      Usar {labSuggestion.name} en modo manual
    </button>}
    {adaptive && unavailable !== null && <p className="home-match-count">
      {ranking.length} de {models.length} comparados en vivo{unavailable > 0 && ` · ${unavailable} sin comparar en vivo`}
    </p>}
    {displayed === legacy && legacy && <p>Se muestra el respaldo porque aún no hay una comparación de similitud.</p>}
    <details className="home-explanation">
      <summary aria-controls={detailId}>{recommendation ? "¿Por qué este modelo?" : "¿Por qué no hay recomendación?"}</summary>
      <div id={detailId}>
        {recommendation ? <>
          <p>{recommendation.name} quedó dentro de su perfil. El motor prioriza el estado de validación, el error local disponible y la similitud.</p>
          <p>Variables comparadas: temperatura, pH, conductividad{current?.features?.length === 3 ? "" : " y presión cuando el modelo la requiere"}.</p>
          <p>La compatibilidad se considera alta cuando la distancia mediana es de hasta la mitad del radio del perfil.</p>
        </> : <p>Para recomendar un modelo, el motor verifica el rango de entrenamiento, el tipo de conductividad y la validación. Puede haber similitud y aun así quedar fuera del rango de alguna variable.</p>}
        {catalog?.models && <ModelSimilarityComparison models={models} ranking={ranking} exploratory={exploratory} last={last} />}
        <p>El porcentaje indica cuánto se parece el entorno a los datos de entrenamiento. Consulta el error histórico en <a href="#modelos">Modelos predictivos</a>.</p>
      </div>
    </details>
  </section>;
}

function ProbeReference({ api, current, stream }) {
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
    setBusy(true);
    setError("");
    try {
      setSaved(await api("adaptive/home-reference", {
        stream: frozen.stream, readingId: frozen.reading.id, model: frozen.model,
        predictionMgL: frozen.predictionMgL, assumed: frozen.assumed,
        odMgL: Number(od), group: sample, observedAt: frozen.observedAt,
        addToTraining: fields.has("train"),
      }));
      setPrevious({ stream: frozen.stream, code: sample });
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return <section className="home-probe" aria-label="OD de referencia">
    {!frozen ? <button type="button" disabled={!current || !stream} onClick={() => {
      const now = new Date();
      const date = now.toLocaleDateString("sv-SE", { timeZone: "America/Lima" });
      const code = `M-${date}-${crypto.randomUUID().slice(0, 8)}`;
      setFrozen({ ...current, stream, observedAt: now.toISOString(), code });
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
  </section>;
}

export default function HomeDashboard({ api, adaptive, live, last, online, receiving, attention = [], stream }) {
  const [catalog, setCatalog] = useState(null);
  const [retry, setRetry] = useState(0);
  const [selection, setSelection] = useState(() => {
    try {
      const saved = localStorage.getItem(preferenceKey);
      return saved === "laboratorio_upch@v1" ? "auto" : saved || "auto";
    } catch { return "auto"; }
  });
  const [series, setSeries] = useState([]);
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!online) return;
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
  }, [api, online, retry]);
  const models = catalog?.models?.filter((model) => model.enabled) || [];
  const ranking = adaptive?.ranking || [];
  const candidates = new Map(ranking.map((model) => [model.key, model]));
  const recommendation = candidates.get(adaptive?.recommended);
  const { at, temperature, ph, conductivity, pressure } = last || {};
  const previewReady = receiving && Boolean(at) && [temperature, ph, conductivity].every(finite);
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
    key: "apalachicola_bay@catboost-07", name: modelName, status: "experimental",
    predictionMgL: live.models.catboost.value, ood: /fuera de distribución|limitada/i.test(live.status || ""),
  } : null;
  const automatic = selection === "auto";
  const automaticModel = adaptive?.automaticSelected;
  const closest = [...new Map([...exploratory, ...candidates]).values()]
    .filter((model) => finite(model.compatibility))
    .reduce((best, model) => !best || model.compatibility > best.compatibility ? model : best, null);
  const displayed = recommendation || labSuggestion || closest || legacy;
  const selected = automatic
    ? displayed
    : (candidates.get(selection) || (legacy?.key === selection ? legacy : null)
      || exploratory.get(selection));
  const assumedSelection = selected && selected === exploratory.get(selected.key);
  const value = selected?.predictionMgL;
  const activeKey = selected?.key || selection;
  const updatedAt = finite(value) ? last?.at : null;
  useEffect(() => {
    if (!updatedAt || !finite(value)) {
      setSeries((old) => old.length ? [] : old);
      return;
    }
    setSeries((old) => {
      const latest = old.at(-1);
      if (latest?.at === updatedAt && latest.key === activeKey) return old;
      const series = latest?.key === activeKey && updatedAt > latest.at ? old : [];
      return [...series.slice(-29), { at: updatedAt, key: activeKey, value }];
    });
  }, [activeKey, updatedAt, value]);
  function choose(key) {
    setSelection(key);
    try { localStorage.setItem(preferenceKey, key); } catch {}
  }
  const manualKey = automatic ? (displayed?.key || models[0]?.key) : selection;
  const warning = !online ? "Servidor sin conexión. Las lecturas visibles corresponden a la última recepción."
    : !receiving ? "En espera de datos del Receiver. Revisa la conexión para actualizar la estimación."
    : selected?.ood ? "Las condiciones actuales están fuera del perfil del modelo. Conviene recolectar mediciones locales."
    : selected?.status === "experimental" && finite(value) ? "Estimación experimental pendiente de validación local."
    : !finite(value) && !finite(last?.conductivity) ? "Falta la lectura de conductividad para estimar el oxígeno disuelto."
    : !finite(value) && adaptive?.warning ? "No hay una recomendación automática suficientemente respaldada. Puedes recolectar mediciones locales."
    : !finite(value) ? "Sin estimación disponible para la última lectura. Revisa las entradas y el estado de calibración."
    : attention.length ? `${attention.length} hallazgos en las lecturas recientes.`
    : selected?.status === "evaluated" ? "Estimación basada en evaluación histórica. Validación local pendiente."
    : "Sin alertas recientes.";
  return <div className="home-dashboard">
    <div className="home-overview">
      <section className="home-hero" aria-labelledby="home-od">
        <div className="home-od">
          <h2 id="home-od">Oxígeno disuelto estimado</h2>
          <div className="home-value">
            <strong key={finite(value) ? value.toFixed(2) : "empty"}>{finite(value) ? value.toFixed(2) : "—"}</strong>
            <span>mg/L</span>
          </div>
          <p>{selected?.name || "Sin estimación disponible"}</p>
          {selected && !finite(value) && <p>Sin estimación para esta lectura.</p>}
          <div className="home-update">
            {receiving && <span className="home-pulse" aria-hidden="true" />}
            {updatedAt ? <time dateTime={updatedAt}>Actualizado a las {time.format(new Date(updatedAt))}</time>
              : receiving ? "Sensores en tiempo real" : "En espera de lecturas"}
          </div>
          {finite(value) && <span className="home-model-status">{validation[selected.status]} · {automatic
            ? selected === legacy ? "Respaldo automático" : selected.key === automaticModel?.key && !selected.ood
              ? "Automático" : "Vista exploratoria"
            : assumedSelection ? "Manual exploratorio" : "Manual"}
            {selected.ood && " · Fuera del perfil"}{assumedSelection && " · EC a 25 °C asumida"}</span>}
        </div>
        <Trend readings={finite(value) && series.at(-1)?.key === activeKey ? series.map((item) => item.value) : []} />
      </section>
      <ProbeReference api={api} stream={stream} current={updatedAt && receiving ? {
        reading: last, name: selected.name, model: selected.key, predictionMgL: value, assumed: assumedSelection,
      } : null} />
      <Recommended recommendation={recommendation} models={models} adaptive={adaptive} catalog={catalog} legacy={legacy}
        exploratory={previewResult?.ranking} last={last} labSuggestion={labSuggestion} onChoose={choose} displayed={displayed} />
    </div>
    <section className="home-engine" aria-labelledby="home-engine">
      <div className="home-engine-heading">
        <h2 id="home-engine">Motor predictivo</h2>
        <div className="home-mode" role="group" aria-label="Modo de selección">
          <button type="button" aria-pressed={automatic} onClick={() => choose("auto")}>Automático</button>
          <button type="button" aria-pressed={!automatic} disabled={!manualKey || !models.length} onClick={() => choose(manualKey)}>Manual</button>
        </div>
      </div>
      {previewResult?.error && <p role="status">No se pudo actualizar la comparación exploratoria. Se reintentará con la siguiente lectura.</p>}
      {!automatic && <label className="home-select">Modelo para esta vista
        <select value={selection} onChange={(event) => choose(event.target.value)}>
          {!models.some((model) => model.key === selection) && <option value={selection}>Modelo no disponible</option>}
          {models.map((model) => <option key={model.key} value={model.key}>{model.name} · {model.version}</option>)}
        </select>
      </label>}
      {catalog?.error ? <p>No se pudo cargar el catálogo. <button onClick={() => setRetry((old) => old + 1)}>Reintentar</button></p>
        : !catalog ? <p role="status">{online ? "Cargando modelos…" : "Catálogo en espera de conexión."}</p>
        : !models.length ? <p>No hay modelos habilitados.</p>
        : <details className="home-models" open>
          <summary>Comparar modelos disponibles · {models.length}</summary>
          <ul className="home-model-list">
            {models.map((model) => {
              const candidate = candidates.get(model.key) || (legacy?.key === model.key ? legacy : null);
              const example = exploratory.get(model.key);
              const shown = candidate && finite(candidate.compatibility) ? candidate : example || candidate;
              const isPreview = shown && shown === example;
              return <li key={model.key}>
                <div>
                  <strong>{model.name}</strong>
                  <small>{model.environment} · {model.source?.split("SHA-256")[0].trim()}</small>
                </div>
                <div>
                  <span>{recommendation?.key === model.key ? "Recomendado · " : ""}
                    {model.key === "apalachicola_bay@catboost-07" ? "Respaldo · " : ""}
                    {validation[model.status]}</span>
                  <small>{shown?.ood ? "Fuera del perfil · " : ""}
                    {finite(shown?.compatibility) ? `${similarity(shown.compatibility)} de similitud` : "Similitud sin calcular"}</small>
                  {isPreview && <small className="home-preview-label">Exploratorio · EC a 25 °C asumida</small>}
                </div>
                <strong>{finite(shown?.predictionMgL) ? `${shown.predictionMgL.toFixed(2)} mg/L` : "Sin estimación"}</strong>
              </li>;
            })}
          </ul>
        </details>}
    </section>
    <section aria-label="Sensores principales" className="home-sensors">
      {sensors.map((sensor) => <div className="home-sensor" key={sensor.key}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[sensor.key]} /></svg>
        <div><h2>{sensor.name}</h2>
          <strong>{display(last?.[sensor.key], sensor.key)}</strong> <span>{finite(last?.[sensor.key]) && sensor.unit}</span>
        </div>
      </div>)}
    </section>
    <PhysicalODPanel last={last} receiving={receiving} online={online} selected={selected ? {...selected, selectionMode: automatic ? "automatico" : "manual"} : null} />
    <div className="home-banner" role="status">
      <span>{warning}</span>
      {attention.length > 0 && <a href="#anomalias">Revisar alertas</a>}
      {selected?.ood && <a href="#sesiones">Recolectar mediciones</a>}
    </div>
  </div>;
}
