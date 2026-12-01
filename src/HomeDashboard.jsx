import React, { useEffect, useId, useState } from "react";
import { display, finite, sensors } from "./sensors.js";
import "./home.css";

const validation = {
  experimental: "Experimental",
  evaluated: "Evaluado históricamente",
  operational: "Operativo",
};
const preferenceKey = "yakutoring-home-model";
const decimal = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 1 });
const time = new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", timeStyle: "medium" });
const modelName = "Apalachicola Bay · CatBoost 07";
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

function Recommended({ recommendation, models, adaptive, catalog }) {
  const detailId = useId();
  const percent = recommendation?.compatibility;
  const current = models.find((item) => item.key === recommendation?.key);
  const matchLevel = finite(percent) && percent >= 100 * Math.exp(-.25) ? "Alta" : "Moderada";
  return <section className="home-recommended" aria-labelledby="home-recommendation">
    <h2 id="home-recommendation">Modelo recomendado</h2>
    <strong>{recommendation?.name || "Sin recomendación"}</strong>
    <div className="home-score">
      <span>Similitud ambiental</span>
      <b>{finite(percent) ? `${decimal.format(percent)} %` : "—"}</b>
    </div>
    {finite(percent) && <div className="home-meter" role="meter" aria-label="Similitud ambiental"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><span style={{ width: `${percent}%` }} /></div>}
    <p>{recommendation
      ? recommendation.status === "evaluated" ? "Compatibilidad histórica · recomendación exploratoria."
        : "Dentro del perfil ambiental del modelo."
      : adaptive ? "El motor no encontró un modelo suficientemente respaldado para esta lectura."
        : catalog?.error ? "Catálogo no disponible." : "La similitud se calcula al recibir entradas compatibles."}</p>
    <details className="home-explanation">
      <summary aria-controls={detailId}>¿Por qué este modelo?</summary>
      <div id={detailId}>
        {recommendation ? <>
          <p>{recommendation.name} quedó dentro de su perfil. El motor prioriza el estado de validación, el error local disponible y la similitud.</p>
          <p>Variables comparadas: temperatura, pH, conductividad{current?.features?.length === 3 ? "" : " y presión cuando el modelo la requiere"}.</p>
          <p>Compatibilidad {matchLevel.toLowerCase()}. Se considera alta cuando la distancia mediana es de hasta la mitad del radio del perfil.</p>
        </> : <p>Para recomendar un modelo se necesita una lectura compatible con las variables, el tipo de conductividad y el perfil de entrenamiento.</p>}
        {!!adaptive?.ranking?.length && <ul>{adaptive.ranking.map((model) => <li key={model.key}>
          {model.name} · {decimal.format(model.compatibility)} % · {model.ood ? "fuera del perfil" : "dentro del perfil"}
        </li>)}</ul>}
        <p>La similitud describe el entorno. El error histórico se informa por separado en <a href="#modelos">Modelos predictivos</a>.</p>
      </div>
    </details>
  </section>;
}

export default function HomeDashboard({ api, adaptive, live, last, online, receiving, attention = [] }) {
  const [catalog, setCatalog] = useState(null);
  const [retry, setRetry] = useState(0);
  const [selection, setSelection] = useState(() => {
    try { return localStorage.getItem(preferenceKey) || "auto"; } catch { return "auto"; }
  });
  const [series, setSeries] = useState([]);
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
  const legacy = receiving && live?.at === last?.at && finite(live?.models?.catboost?.value) ? {
    key: "apalachicola_bay@catboost-07", name: modelName, status: "experimental",
    predictionMgL: live.models.catboost.value, ood: /fuera de distribución|limitada/i.test(live.status || ""),
  } : null;
  const automatic = selection === "auto";
  const automaticModel = adaptive?.automaticSelected;
  const selected = automatic
    ? (finite(automaticModel?.predictionMgL) ? automaticModel : legacy)
    : (candidates.get(selection) || (legacy?.key === selection ? legacy : null));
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
  const manualKey = automatic ? (adaptive?.selected?.key || recommendation?.key || models[0]?.key) : selection;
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
          <p>{finite(value) ? selected.name : "Sin estimación disponible"}</p>
          <div className="home-update">
            {receiving && <span className="home-pulse" aria-hidden="true" />}
            {updatedAt ? <time dateTime={updatedAt}>Actualizado a las {time.format(new Date(updatedAt))}</time>
              : receiving ? "Sensores en tiempo real" : "En espera de lecturas"}
          </div>
          {finite(value) && <span className="home-model-status">{validation[selected.status]} · {automatic ? "Automático" : "Manual"}</span>}
        </div>
        <Trend readings={finite(value) && series.at(-1)?.key === activeKey ? series.map((item) => item.value) : []} />
      </section>
      <Recommended recommendation={recommendation} models={models} adaptive={adaptive} catalog={catalog} />
    </div>
    <section className="home-engine" aria-labelledby="home-engine">
      <div className="home-engine-heading">
        <h2 id="home-engine">Motor predictivo</h2>
        <div className="home-mode" role="group" aria-label="Modo de selección">
          <button type="button" aria-pressed={automatic} onClick={() => choose("auto")}>Automático</button>
          <button type="button" aria-pressed={!automatic} disabled={!manualKey || !models.length} onClick={() => choose(manualKey)}>Manual</button>
        </div>
      </div>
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
              return <li key={model.key}>
                <div>
                  <strong>{model.name}</strong>
                  <small>{model.environment} · {model.source?.split("SHA-256")[0].trim()}</small>
                </div>
                <div>
                  <span>{recommendation?.key === model.key ? "Recomendado · " : ""}
                    {model.key === "apalachicola_bay@catboost-07" ? "Respaldo · " : ""}
                    {validation[model.status]}</span>
                  <small>{candidate?.ood ? "Fuera del perfil · " : ""}
                    {finite(candidate?.compatibility) ? `${decimal.format(candidate.compatibility)} % de similitud` : "Similitud sin calcular"}</small>
                </div>
                <strong>{finite(candidate?.predictionMgL) ? `${candidate.predictionMgL.toFixed(2)} mg/L` : "Sin estimación"}</strong>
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
    <div className="home-banner" role="status">
      <span>{warning}</span>
      {attention.length > 0 && <a href="#anomalias">Revisar alertas</a>}
      {selected?.ood && <a href="#sesiones">Recolectar mediciones</a>}
    </div>
  </div>;
}
