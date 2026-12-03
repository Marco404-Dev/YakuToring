import React, { useCallback, useEffect, useState } from "react";
const examples = [
  [
    "Comparar equilibrio",
    "Compara 25 y 30 °C, con salinidad 35 g/kg y presión 1013,25 hPa. Son escenarios simulados. Explica el cambio en mg/L y %.",
  ],
  [
    "Ejemplo de laboratorio",
    "Estima OD con v3 calibrado: temperatura 23,69 °C, pH 5,2, conductividad anotada 1,887 mS/cm y presión 999 hPa. Procedencia: archivo.",
  ],
  [
    "Consultar evidencia",
    "Consulta la evidencia y compara MAE y máximo observado de v3 y v3 calibrado. ¿Por qué se seleccionó el calibrado y qué límites tiene?",
  ],
];
export default function AgentPanel({ api }) {
  const [status, setStatus] = useState(null),
    [question, setQuestion] = useState(""),
    [result, setResult] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [checking, setChecking] = useState(true);
  const checkConnection = useCallback(async () => {
    setChecking(true);
    setError("");
    try {
      setStatus(await api("research-agent/status"));
    } catch (e) {
      setStatus(null);
      setError(e.message);
    } finally {
      setChecking(false);
    }
  }, [api]);
  useEffect(() => {
    checkConnection();
  }, [checkConnection]);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const submitted = question.trim();
      setResult({
        ...(await api("research-agent/chat", { question: submitted })),
        question: submitted,
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel workspace-section">
      <h2>Agente local de YakuToring</h2>
      <p role="status">
        {checking
          ? "Comprobando Ollama local…"
          : status
            ? `${status.model} · ${status.message}`
            : "No se pudo comprobar la conexión. Intenta comprobarla de nuevo."}
      </p>
      <p>
        Consulta lecturas, calcula equilibrio, compara escenarios y ejecuta
        CatBoost de laboratorio. Cada pregunta se procesa de forma
        independiente. Los datos se envían al modelo local del backend.
      </p>
      <fieldset disabled={busy}>
        <legend>Ejemplos para completar la consulta</legend>
        {examples.map(([label, text]) => (
          <button
            type="button"
            key={label}
            onClick={() => {
              setQuestion(text);
              setResult(null);
              setError("");
            }}
          >
            {label}
          </button>
        ))}
      </fieldset>
      <form onSubmit={submit} aria-busy={busy}>
        <label>
          Consulta
          <textarea
            style={{
              display: "block",
              width: "100%",
              boxSizing: "border-box",
              minHeight: 120,
              font: "inherit",
              lineHeight: 1.5,
              padding: 12,
              margin: "8px 0 12px",
            }}
            required
            maxLength={3000}
            rows={4}
            disabled={busy}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Compara 25 y 30 °C con salinidad 35 g/kg y presión 1013,25 hPa; son escenarios simulados."
          />
        </label>
        <button
          disabled={busy || checking || !status?.ready || !question.trim()}
        >
          {busy ? "Consultando el modelo local…" : "Consultar agente"}
        </button>
        <button
          type="button"
          disabled={busy || checking}
          onClick={checkConnection}
        >
          Comprobar conexión
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {result && (
        <div aria-live="polite">
          <p>
            <strong>Consulta respondida:</strong> {result.question}
          </p>
          {result.complete === false && (
            <p role="status">
              Respuesta parcial: revisa los avisos y las herramientas de esta
              consulta.
            </p>
          )}
          <p style={{ whiteSpace: "pre-wrap" }}>{result.answer}</p>
          <small>{result.notice}</small>
          <details>
            <summary>
              Herramientas y resultados verificables ({result.trace.length})
            </summary>
            <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {JSON.stringify(result.trace, null, 2)}
            </pre>
          </details>
        </div>
      )}
      <p>
        Las respuestas no diagnostican la salud del manglar. El agente no
        entrena, modifica datos ni envía WhatsApp. La adquisición, los modelos y
        el cálculo físico funcionan aunque Ollama esté apagado.
      </p>
    </section>
  );
}
