import React, { useEffect, useState } from "react";
export default function AgentPanel({ api }) {
  const [status, setStatus] = useState(null),
    [question, setQuestion] = useState(""),
    [result, setResult] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api("research-agent/status")
      .then(setStatus)
      .catch((e) => setError(e.message));
  }, [api]);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setResult(null);
    try {
      setResult(await api("research-agent/chat", { question }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel workspace-section">
      <h2>Agente local de YakuToring</h2>
      <p>
        {status
          ? `${status.model} · ${status.message}`
          : "Comprobando Ollama local…"}
      </p>
      <p>
        Consulta lecturas, calcula equilibrio, compara escenarios y ejecuta
        CatBoost de laboratorio. Cada pregunta se procesa de forma
        independiente. Los datos se envían al modelo local del backend.
      </p>
      <form onSubmit={submit}>
        <label>
          Consulta
          <textarea
            required
            maxLength={3000}
            rows={4}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Compara 25 y 30 °C con salinidad 35 g/kg y presión 1013,25 hPa; son escenarios simulados."
          />
        </label>
        <button disabled={busy || !status?.ready}>
          {busy ? "Consultando el modelo local…" : "Consultar agente"}
        </button>
        <button
          type="button"
          onClick={() =>
            api("research-agent/status")
              .then(setStatus)
              .catch((e) => setError(e.message))
          }
        >
          Comprobar conexión
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {result && (
        <div aria-live="polite">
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
