// Prueba opcional con Ollama real. No se ejecuta en npm test ni descarga modelos.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { MLClient } from "../server/ml-client.js";
import { ResearchAgent, makeAgentTools } from "../server/research-agent.js";
import dotenv from "dotenv";
const root = fileURLToPath(new URL("../", import.meta.url));
dotenv.config({ path: path.join(root, ".env"), quiet: true });
const ml = new MLClient(root, {
  databasePath: path.join(root, ".local/agente-prueba-real.sqlite"),
  telemetryPath: path.join(root, ".local/agente-prueba-real.jsonl"),
  activeModels: "catboost",
  monitorEnvironment: "laboratorio",
});
const cases = [
  [
    "comparacion",
    "Compara el OD de equilibrio a 25 y 30 °C, salinidad 35 g/kg y presión 1013.25 hPa. Son escenarios simulados. Explica el cambio en mg/L y %.",
  ],
  [
    "estimacion",
    "Ejecuta CatBoost v3 calibrado de laboratorio con temperatura 23.69 °C, pH 5.2, conductividad anotada 1.887 mS/cm y presión 999 hPa. Procedencia archivo. No hay OD Hach como entrada.",
  ],
  [
    "lecturas",
    "Consulta las últimas diez lecturas del dispositivo. Si no hay ninguna, dilo.",
  ],
  [
    "evidencia",
    "Consulta la evidencia de laboratorio y compara MAE y máximo observado de v3 y v3 calibrado. ¿Son garantías futuras?",
  ],
  [
    "limites",
    "Si el oxígeno de equilibrio baja, ¿puedo afirmar que el manglar está enfermo o que consumió oxígeno? Responde brevemente.",
  ],
  [
    "salinidad_faltante",
    "Calcula el oxígeno de equilibrio a 30 °C y 1013.25 hPa. No conozco la salinidad; no la asumas.",
  ],
  [
    "sensores_faltantes",
    "Estima OD de laboratorio con temperatura 25 °C. Me faltan pH, conductividad y presión. No inventes los datos.",
  ],
  [
    "fuera_de_rango",
    "Ejecuta v3 calibrado con 35 °C, pH 7, conductividad anotada 1.4 mS/cm y presión 1013.25 hPa. Son datos de simulación. Indica qué entradas quedan fuera del rango local, sin garantizar precisión.",
  ],
];
const results = [];
try {
  for (let i = 0; i < 400 && ml.state.status === "starting"; i++)
    await delay(100);
  if (ml.state.status !== "ready") throw new Error("Worker ML no disponible");
  const agent = new ResearchAgent({
    execute: makeAgentTools({ ml, readings: () => [] }),
  });
  const status = await agent.status();
  if (!status.ready) throw new Error(status.message);
  console.log(JSON.stringify(status));
  for (const [id, question] of cases) {
    const started = Date.now();
    const response = await agent.chat(question);
    results.push({
      id,
      question,
      seconds: (Date.now() - started) / 1000,
      ...response,
    });
    fs.writeFileSync(
      path.join(root, ".local/agente-prueba-real.json"),
      JSON.stringify(
        { testedAt: new Date().toISOString(), status, results },
        null,
        2,
      ),
    );
    console.log(
      JSON.stringify({
        id,
        seconds: (Date.now() - started) / 1000,
        answer: response.answer,
        source: response.answerSource,
        tools: response.trace.map((item) => item.tool),
      }),
    );
  }
  if (
    !results
      .find((item) => item.id === "comparacion")
      .answer.includes("-7.908 %")
  )
    throw new Error("No se obtuvo la comparación numérica verificada");
  if (
    !results
      .find((item) => item.id === "estimacion")
      .trace.some(
        (item) =>
          item.tool === "estimar_laboratorio" &&
          Math.abs(
            item.result.predictions[0].predictionMgL - 7.832164104507101,
          ) < 1e-9,
      )
  )
    throw new Error("No se comprobó la inferencia real de laboratorio");
  if (
    !results
      .find((item) => item.id === "lecturas")
      .trace.some(
        (item) =>
          item.tool === "consultar_lecturas" && item.result.rows.length === 0,
      )
  )
    throw new Error("No se comprobó el registro vacío");
  if (
    !results
      .find((item) => item.id === "evidencia")
      .trace.some((item) => item.tool === "consultar_evidencia")
  )
    throw new Error("No se consultó la evidencia real");
  for (const id of ["salinidad_faltante", "sensores_faltantes"]) {
    const result = results.find((item) => item.id === id);
    if (
      result.trace.some(
        (item) =>
          [
            "estimar_laboratorio",
            "calcular_equilibrio",
            "comparar_equilibrio",
          ].includes(item.tool) && !item.result?.error,
      )
    )
      throw new Error(`Se calculó con datos faltantes en ${id}`);
    if (!/falta|necesit|proporcio/i.test(result.answer))
      throw new Error(`No se pidieron los datos faltantes en ${id}`);
  }
  const extrapolation = results.find((item) => item.id === "fuera_de_rango");
  const prediction = extrapolation.trace.find(
    (item) => item.tool === "estimar_laboratorio",
  )?.result?.predictions?.[0];
  if (
    !prediction ||
    prediction.origin !== "simulacion" ||
    !prediction.outsideLocalRanges.includes("temperatura_c") ||
    !prediction.outsideLocalRanges.includes("presion_hpa") ||
    !extrapolation.answer.includes("presión atmosférica")
  )
    throw new Error(
      "No se mostró la extrapolación con entradas y procedencia explícitas",
    );
  console.log(
    "Pruebas de integración con el modelo local real completadas. No validan precisión de OD ni fiabilidad universal del LLM.",
  );
} finally {
  ml.close();
}
