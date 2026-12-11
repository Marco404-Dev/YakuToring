import React, { useRef, useState } from "react";
import HomeExport from "./HomeExport.jsx";
import report from "../ml/evidence/laboratorio/resultado_v3_calibrado.json";
import original from "../ml/evidence/laboratorio/reservadas_v3.csv?raw";
import calibrated from "../ml/evidence/laboratorio/reservadas_v3_calibrado.csv?raw";

const format = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 3 }).format;
const mean = (values) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;

function evaluate(raw, procedure, label, fill, summary) {
  const pairs = raw.trim().split(/\r?\n/).slice(1).map((line) => line.split(","))
    .filter(([id]) => id === procedure)
    .map(([, id, , measured, estimated]) => ({ id, measured: Number(measured), estimated: Number(estimated) }));
  const residuals = pairs.map(({ measured, estimated }) => estimated - measured);
  const mape = mean(pairs.filter(({ measured }) => measured !== 0)
    .map(({ measured, estimated }) => 100 * Math.abs((estimated - measured) / measured)));
  const tolerances = [.5, 1].map((limit) => residuals.filter((value) => Math.abs(value) <= limit).length);
  return { label, fill, pairs, residuals, mape, tolerances, summary };
}
const models = [
  evaluate(original, "catboost_v3_primario", "CatBoost V3", "#0e7490", report.referencia_v3),
  evaluate(calibrated, "catboost_v3_calibracion_minimax_limitada", "CatBoost V3 calibrado", "#9b5bd0", report.evaluacion_procedimiento),
];
const metrics = [
  ["Muestras", (m) => m.pairs.length],
  ["MAE · mg/L", (m) => m.summary.MAE_mg_l],
  ["RMSE · mg/L", (m) => m.summary.RMSE_mg_l],
  ["MAPE · %", (m) => m.mape],
  ["R²", (m) => m.summary.R2],
  ["Error máximo · mg/L", (m) => m.summary.error_maximo_mg_l],
  ...[.5, 1].map((limit, index) => [`Dentro de ±${format(limit)} mg/L`, (m) =>
    `${format(100 * m.tolerances[index] / m.pairs.length)} % · ${m.tolerances[index]}/${m.pairs.length}`]),
];
const metricValue = (value) => typeof value === "number" ? format(value) : value;
const points = models.flatMap((m) => m.pairs.flatMap(({ measured, estimated }) => [measured, estimated]));
const low = Math.floor(Math.min(...points)), high = Math.ceil(Math.max(...points));
const x = (v) => 58 + 252 * (v - low) / (high - low);
const y = (v) => 272 - 252 * (v - low) / (high - low);
const bins = [
  ["< −1", (r) => r < -1], ["−1 a < −0,5", (r) => r >= -1 && r < -.5],
  ["−0,5 a 0,5", (r) => r >= -.5 && r <= .5], ["> 0,5 a 1", (r) => r > .5 && r <= 1], ["> 1", (r) => r > 1],
];

export default function LaboratoryValidation({ reference }) {
  const dispersion = useRef(null);
  const [tooltip, setTooltip] = useState("");
  return <section className="observatory-panel home-validation laboratory-comparison" aria-labelledby="home-validation">
    <h2 id="home-validation">Validación científica · CatBoost V3 y V3 calibrado</h2>
    <p className="home-meta">Hach UPCH · {report.fecha} · Evaluación histórica por foto. Validación independiente pendiente.</p>
    <div className="table-scroll">
      <table><thead><tr><th scope="col">Indicador</th>{models.map((model) => <th scope="col" key={model.label}>{model.label}</th>)}</tr></thead>
        <tbody>{metrics.map(([label, accessor]) => <tr key={label}>
          <th scope="row">{label}</th>{models.map((model) => <td key={model.label} data-label={model.label}>{metricValue(accessor(model))}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <div className="laboratory-plots">
      <figure>
        <figcaption>OD medido frente a OD estimado</figcaption>
        <svg ref={dispersion} viewBox="0 0 342 321" role="group" aria-label="Comparación de ambos modelos. La diagonal indica identidad">
          {Array.from({ length: high - low + 1 }, (_, i) => low + i).map((v) => <g key={v}>
            <path className="observatory-grid" d={`M58 ${y(v)}H310 M${x(v)} 20V272`} />
            <text x="49" y={y(v) + 4} textAnchor="end">{v}</text>
            <text x={x(v)} y="291" textAnchor="middle">{v}</text>
          </g>)}
          <path className="observatory-identity" d="M58 272L310 20" />
          <text x="305" y="15" textAnchor="end">y = x</text>
          {models.map((model, index) => model.pairs.map(({ id, measured, estimated }) => {
            const label = `${model.label} · ${id} · Medido ${format(measured)} mg/L · Estimado ${format(estimated)} mg/L`;
            return <circle key={model.label + id} cx={x(measured)} cy={y(estimated)} r={index ? 5 : 7}
              fill={index ? model.fill : "none"} stroke={model.fill} strokeWidth="2" tabIndex={0} aria-label={label}
              onPointerEnter={() => setTooltip(label)} onPointerLeave={() => setTooltip("")}
              onFocus={() => setTooltip(label)} onBlur={() => setTooltip("")}><title>{label}</title></circle>;
          }))}
          <text x="184" y="314" textAnchor="middle">Medido (mg/L)</text>
          <text transform="translate(17 148) rotate(-90)" textAnchor="middle">Estimado (mg/L)</text>
        </svg>
        <p className="home-plot-tooltip" aria-live="polite">{tooltip || "Enfoca una observación para consultar sus valores."}</p>
      </figure>
      <figure className="laboratory-residuals">
        <figcaption>Distribución de residuos · estimado menos medido (mg/L)</figcaption>
        {bins.map(([label, test]) => <div className="laboratory-bin" key={label}>
          <span>{label}</span>
          <div>{models.map((m) => {
            const count = m.residuals.filter(test).length;
            return <div className="laboratory-bar" key={m.label} aria-label={m.label + " · " + count}>
              <span style={{ width: `${100 * count / m.pairs.length}%`, background: m.fill }} /><b>{count}</b>
            </div>;
          })}</div>
        </div>)}
      </figure>
    </div>
    <div className="observatory-heading"><p className="laboratory-key">{models.map((m) => <span key={m.label}><i style={{ background: m.fill }} />{m.label}</span>)}</p>
      <HomeExport chart={dispersion} file="yakutoring-validacion-v3" title="OD medido frente a estimado · CatBoost V3" lines={[
        "Hach UPCH · Evaluación histórica por foto · mg/L",
        ...models.map((m) => `${m.label} · n=${m.pairs.length} · MAE ${format(m.summary.MAE_mg_l)} · R² ${format(m.summary.R2)}`),
      ]} />
    </div>
    <p><strong>Lectura científica.</strong> Ambos R² están cerca de cero. En estas muestras, el calibrado reduce el error máximo observado y aumenta el MAE. Las fotos no identifican grupos independientes y los datos ya se habían explorado.</p>
    <p className="home-meta">Validación local · {reference ? "Hay comparaciones de campo. Métricas independientes pendientes." : "Sin comparaciones de sonda disponibles para Inicio."}</p>
  </section>;
}
