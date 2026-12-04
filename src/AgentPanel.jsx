import React, { useCallback, useEffect, useState } from "react";
import AgentRobot from "./AgentRobot.jsx";
import "./agent.css";

const examples = [
  {
    icon: "waves",
    title: "Comparar equilibrio",
    hint: "¿Qué cambia al calentarse el agua?",
    tag: "Escenario simulado",
    question:
      "Compara 25 y 30 °C, con salinidad 35 g/kg y presión 1013,25 hPa. Son escenarios simulados. Explica el cambio en mg/L y %.",
  },
  {
    icon: "drop",
    title: "Estimar oxígeno",
    hint: "Prueba el modelo con cuatro sensores",
    tag: "Ejemplo de archivo",
    question:
      "Estima OD con v3 calibrado: temperatura 23,69 °C, pH 5,2, conductividad anotada 1,887 mS/cm y presión 999 hPa. Procedencia: archivo.",
  },
  {
    icon: "evidence",
    title: "Entender el modelo",
    hint: "Explora sus resultados y sus límites",
    tag: "Evidencia de laboratorio",
    question:
      "Consulta la evidencia y compara MAE y máximo observado de v3 y v3 calibrado. ¿Por qué se seleccionó el calibrado y qué límites tiene?",
  },
  {
    icon: "readings",
    title: "Consultar lecturas",
    hint: "Revisa el registro del dispositivo",
    tag: "Datos disponibles",
    question:
      "Consulta las últimas diez lecturas del dispositivo. Si no hay ninguna, dilo y no inventes datos.",
  },
];
const toolNames = {
  consultar_lecturas: "Lecturas del dispositivo",
  consultar_evidencia: "Evidencia de laboratorio",
  calcular_equilibrio: "Cálculo de equilibrio",
  comparar_equilibrio: "Comparación de escenarios",
  estimar_laboratorio: "Estimación con CatBoost",
};

function Icon({ name, ...props }) {
  const paths = {
    waves: (
      <path d="M3 7c3-4 5 4 9 0s6 4 9 0M3 12c3-4 5 4 9 0s6 4 9 0M3 17c3-4 5 4 9 0s6 4 9 0" />
    ),
    drop: (
      <path d="M12 3c-3 4-7 7-7 12a7 7 0 0 0 14 0c0-5-4-8-7-12Zm-3 12a3 3 0 0 0 3 3" />
    ),
    evidence: <path d="M6 4h12v17H6zM9 4V2h6v2M9 9h6M9 13h3M9 17h6" />,
    readings: <path d="M3 12h4l3-8 4 16 3-8h4M4 3h16M4 21h16" />,
    arrow: <path d="M5 12h14m-6-6 6 6-6 6" />,
    refresh: <path d="M20 7V3l-3 3a8 8 0 1 0 3 9M20 7h-5" />,
    check: <path d="m5 12 4 4L19 6" />,
    copy: (
      <>
        <rect x="8" y="8" width="12" height="13" rx="2" />
        <path d="M16 8V3H3v13h5" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {paths[name] || paths.evidence}
    </svg>
  );
}
function AnswerText({ text }) {
  return text
    .split(/\n\n+/)
    .map((paragraph, index) => (
      <p key={index}>
        {paragraph
          .split(/(\*\*[^*]+\*\*)/g)
          .map((part, i) =>
            part.startsWith("**") && part.endsWith("**") ? (
              <strong key={i}>{part.slice(2, -2)}</strong>
            ) : (
              part
            ),
          )}
      </p>
    ));
}

export default function AgentPanel({ api }) {
  const [status, setStatus] = useState(null),
    [question, setQuestion] = useState(""),
    [result, setResult] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [checking, setChecking] = useState(true),
    [copied, setCopied] = useState(false);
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
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2200);
    return () => clearTimeout(timer);
  }, [copied]);
  const state = busy
    ? "thinking"
    : checking
      ? "connecting"
      : status?.ready
        ? "ready"
        : "offline";
  const stateLabel = {
    ready: "Listo para explorar",
    thinking: "Revisando tu consulta",
    connecting: "Comprobando conexión",
    offline: "Modelo sin conexión",
  }[state];
  function chooseExample(text) {
    setQuestion(text);
    setResult(null);
    setError("");
    setCopied(false);
  }
  async function submit(e) {
    e.preventDefault();
    if (busy || checking || !status?.ready || !question.trim()) return;
    const submitted = question.trim();
    setBusy(true);
    setError("");
    setResult(null);
    setCopied(false);
    try {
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
  async function copyAnswer() {
    try {
      await navigator.clipboard.writeText(result.answer);
      setCopied(true);
    } catch {
      setError(
        "No se pudo copiar. Puedes seleccionar el texto de la respuesta.",
      );
    }
  }
  const trace = Array.isArray(result?.trace) ? result.trace : [];
  return (
    <section
      className={`yaku-agent yaku-agent--${state}`}
      aria-label="Agente local de YakuToring"
    >
      <header className="yaku-agent__hero">
        <div className="yaku-agent__welcome">
          <span className="yaku-agent__eyebrow">
            <span /> TU ASISTENTE DE INVESTIGACIÓN
          </span>
          <h2>
            Conversemos
            <br />
            sobre el agua<span>.</span>
          </h2>
          <p>
            Explora tus lecturas, entiende el oxígeno y conecta los datos con la
            física.
          </p>
          <div className="yaku-agent__presence" role="status">
            <i />
            <span>{stateLabel}</span>
            <span>·</span>
            <span>IA local</span>
          </div>
        </div>
        <div className="yaku-agent__scene">
          <div className="yaku-agent__halo" />
          <span className="yaku-agent__orbit-label">DATOS + FÍSICA</span>
          <AgentRobot state={state} />
          <span className="yaku-agent__scene-note">
            Un aliado para tu investigación
          </span>
        </div>
      </header>
      <div className="yaku-agent__layout">
        <div className="yaku-agent__main">
          <section
            className="yaku-agent__starters"
            aria-labelledby="agent-start-title"
          >
            <div className="yaku-agent__section-title">
              <h3 id="agent-start-title">Una idea para empezar</h3>
              <span>Elige, revisa y pregunta</span>
            </div>
            <div className="yaku-agent__example-grid">
              {examples.map((example) => (
                <button
                  className="yaku-agent__example"
                  type="button"
                  key={example.title}
                  disabled={busy}
                  onClick={() => chooseExample(example.question)}
                >
                  <span
                    className={`yaku-agent__example-icon yaku-agent__example-icon--${example.icon}`}
                  >
                    <Icon name={example.icon} />
                  </span>
                  <span className="yaku-agent__example-copy">
                    <strong>{example.title}</strong>
                    <small>{example.hint}</small>
                    <em>{example.tag}</em>
                  </span>
                  <Icon name="arrow" className="yaku-agent__example-arrow" />
                </button>
              ))}
            </div>
          </section>
          <form
            className="yaku-agent__composer"
            onSubmit={submit}
            aria-busy={busy}
          >
            <label htmlFor="agent-question">
              <Icon name="waves" /> ¿Qué quieres explorar?
            </label>
            <textarea
              id="agent-question"
              required
              maxLength={3000}
              rows={4}
              disabled={busy}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Por ejemplo: ¿qué cambia en el equilibrio del oxígeno si aumenta la temperatura?"
              aria-describedby="agent-question-help"
            />
            <div className="yaku-agent__composer-bottom">
              <small id="agent-question-help">
                Cada consulta comienza de nuevo.
                <span>{question.length} / 3000</span>
              </small>
              <button
                className="yaku-agent__send"
                disabled={
                  busy || checking || !status?.ready || !question.trim()
                }
              >
                {busy ? (
                  <>
                    <span className="yaku-agent__spinner" /> Consultando…
                  </>
                ) : (
                  <>
                    Consultar agente <Icon name="arrow" />
                  </>
                )}
              </button>
            </div>
          </form>
          {error && (
            <div className="yaku-agent__error" role="alert">
              <strong>No se pudo completar la acción.</strong>
              <p>{error}</p>
            </div>
          )}
          {busy && (
            <div className="yaku-agent__thinking" role="status">
              <AgentRobot state="thinking" compact />
              <div>
                <strong>Estoy revisando tu pregunta</strong>
                <p>El modelo local puede tardar unos segundos.</p>
              </div>
              <span className="yaku-agent__dots">
                <i />
                <i />
                <i />
              </span>
            </div>
          )}
          {result && (
            <section
              className="yaku-agent__answer"
              aria-live="polite"
              aria-labelledby="agent-answer-title"
            >
              <div className="yaku-agent__answer-heading">
                <span className="yaku-agent__avatar">
                  <AgentRobot compact state="ready" />
                </span>
                <div>
                  <h3 id="agent-answer-title">Respuesta del agente</h3>
                  <span>
                    {result.answerSource === "tool_results"
                      ? "Resultados calculados con herramientas"
                      : "Explicación generada por IA"}
                  </span>
                </div>
                <button
                  type="button"
                  className="yaku-agent__copy"
                  onClick={copyAnswer}
                  aria-label={copied ? "Respuesta copiada" : "Copiar respuesta"}
                >
                  <Icon name={copied ? "check" : "copy"} />
                  <span>{copied ? "Copiado" : "Copiar"}</span>
                </button>
              </div>
              <details className="yaku-agent__question">
                <summary>Tu pregunta</summary>
                <p>{result.question}</p>
              </details>
              {result.complete === false && (
                <p className="yaku-agent__partial" role="status">
                  Respuesta parcial. Revisa los avisos y las herramientas que no
                  se completaron.
                </p>
              )}
              <div className="yaku-agent__answer-text">
                <AnswerText text={result.answer} />
              </div>
              <p className="yaku-agent__notice">{result.notice}</p>
              <details className="yaku-agent__trace">
                <summary>
                  <Icon name="evidence" /> Herramientas y resultados
                  verificables <span>{trace.length}</span>
                </summary>
                <div className="yaku-agent__tool-list">
                  {trace.map((item, index) => (
                    <div key={index}>
                      <span className={item.result?.error ? "is-error" : ""} />
                      <strong>
                        {toolNames[item.tool] || "Solicitud de herramienta"}
                      </strong>
                      <small>
                        {item.result?.error
                          ? "Revisar"
                          : "Resultado disponible"}
                      </small>
                    </div>
                  ))}
                </div>
                <pre>{JSON.stringify(trace, null, 2)}</pre>
              </details>
            </section>
          )}
        </div>
        <aside
          className="yaku-agent__aside"
          aria-label="Conexión y orientación del agente"
        >
          <section className="yaku-agent__connection">
            <div className="yaku-agent__section-title">
              <h3>En tu equipo</h3>
              <span className={`yaku-agent__connection-dot is-${state}`} />
            </div>
            <strong>
              Tu curiosidad. <br />
              Tus herramientas.
            </strong>
            <p>
              El agente consulta el registro y utiliza los cálculos del proyecto
              para ayudarte a investigar.
            </p>
            <div className="yaku-agent__model">
              <span>MODELO LOCAL</span>
              <b>{status?.model || "Comprobando modelo…"}</b>
              <small>
                {checking
                  ? "Comprobando disponibilidad…"
                  : status?.message || "Comprueba la conexión con Ollama."}
              </small>
            </div>
            <button
              type="button"
              className="yaku-agent__reconnect"
              disabled={busy || checking}
              onClick={checkConnection}
            >
              <Icon name="refresh" /> Comprobar conexión
            </button>
          </section>
          <section className="yaku-agent__guide">
            <span className="yaku-agent__guide-icon">
              <Icon name="drop" />
            </span>
            <h3>Una pregunta, con contexto</h3>
            <p>
              Para estimar OD, indica temperatura, pH, conductividad y presión.
            </p>
            <p>
              Para equilibrio, añade salinidad explícita y aclara si es una
              simulación.
            </p>
            <div>
              <Icon name="check" />
              <span>Si falta un dato, el agente te lo pedirá.</span>
            </div>
          </section>
        </aside>
      </div>
      <footer className="yaku-agent__footer">
        <Icon name="evidence" />
        <p>
          Apoyo experimental para investigar. Las respuestas no diagnostican la
          salud del manglar. El agente no entrena, modifica registros ni envía
          WhatsApp.
        </p>
      </footer>
    </section>
  );
}
