import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  ResearchAgent,
  makeAgentTools,
  verifiedReport,
} from "./research-agent.js";
import { compareEquilibrium } from "../src/research.js";

const condition = {
  temperature: 25,
  salinity: 35,
  pressure: 1013.25,
  origin: "simulacion",
};
test("a local model failure after calculation preserves verified results as partial", async () => {
  let round = 0;
  const agent = new ResearchAgent({
    execute: makeAgentTools({ ml: {}, readings: () => [] }),
    fetcher: async () => {
      if (++round > 1) throw new Error("connection lost");
      return {
        ok: true,
        json: async () => ({
          message: {
            content: "",
            tool_calls: [
              {
                function: {
                  name: "comparar_equilibrio",
                  arguments: {
                    reference: condition,
                    current: { ...condition, temperature: 30 },
                  },
                },
              },
            ],
          },
        }),
      };
    },
  });
  const result = await agent.chat("Compara dos escenarios simulados");
  assert.equal(result.complete, false);
  assert.equal(result.answerSource, "tool_results");
  assert.match(result.answer, /-7\.908 %/);
  assert.match(result.notice, /parcial/i);
  assert.equal(agent.busy, false);
});
test("an empty final draft preserves the calculation instead of failing", async () => {
  let round = 0;
  const agent = new ResearchAgent({
    execute: makeAgentTools({ ml: {}, readings: () => [] }),
    fetcher: async () => ({
      ok: true,
      json: async () => ({
        message:
          ++round === 1
            ? {
                content: "",
                tool_calls: [
                  {
                    function: {
                      name: "calcular_equilibrio",
                      arguments: condition,
                    },
                  },
                ],
              }
            : { content: "" },
      }),
    }),
  });
  const result = await agent.chat("Calcula este equilibrio");
  assert.match(result.answer, /6\.772 mg\/L/);
  assert.equal(result.complete, true);
});
test("the report includes real inputs, range warnings and the calibration tradeoff", () => {
  const meta = JSON.parse(
    fs.readFileSync(
      new URL("../ml/models/laboratorio/manifest.json", import.meta.url),
      "utf8",
    ),
  );
  const result = verifiedReport([
    {
      tool: "estimar_laboratorio",
      result: {
        model: "v3_calibrado",
        version: meta.version,
        evidence: meta.evidence,
        physicalAssumptions: "Proxy no verificada.",
        predictions: [
          {
            inputs: {
              temperatura_c: 25,
              ph: 7,
              conductividad_ms_cm: 1.4,
              presion_hpa: 1013.25,
            },
            predictionMgL: 7.8,
            origin: "simulacion",
            status: "Experimental; fuera del rango local",
            outsideLocalRanges: ["presion_hpa"],
          },
        ],
      },
    },
    { tool: "consultar_evidencia", result: meta },
    {
      tool: "calcular_equilibrio",
      result: { error: "Falta salinidad explícita." },
    },
  ]);
  assert.match(result.answer, /1013\.25 hPa/);
  assert.match(result.answer, /fuera del rango local: presión/i);
  assert.match(result.answer, /menor máximo observado.*mayor MAE/i);
  assert.match(result.answer, /Falta salinidad explícita/);
});
test("verified report computes the percentage after two equilibrium calls and replaces an unreliable numerical draft", async () => {
  const execute = makeAgentTools({ ml: {}, readings: () => [] });
  let round = 0;
  const agent = new ResearchAgent({
    execute,
    fetcher: async () => ({
      ok: true,
      json: async () => ({
        message:
          ++round === 1
            ? {
                content: "",
                tool_calls: [condition, { ...condition, temperature: 30 }].map(
                  (arguments_) => ({
                    function: {
                      name: "calcular_equilibrio",
                      arguments: arguments_,
                    },
                  }),
                ),
              }
            : { content: "El cambio es -0.011 %." },
      }),
    }),
  });
  const result = await agent.chat("Compara estos dos escenarios");
  assert.equal(result.answerSource, "tool_results");
  assert.match(result.answer, /-7\.908 %/);
  assert.match(result.answer, /-0\.536 mg\/L/);
  assert.doesNotMatch(result.answer, /0\.011/);
  assert.equal(verifiedReport([]), null);
});
test("equilibrium comparison reproduces the declared example and rejects missing conditions", () => {
  const result = compareEquilibrium(condition, {
    ...condition,
    temperature: 30,
  });
  assert.ok(Math.abs(result.referenceMgL - 6.772116014580277) < 1e-9);
  assert.ok(Math.abs(result.deltaPercent + 7.907686596081839) < 1e-8);
  assert.deepEqual(result.changed, ["temperature"]);
  for (const invalid of [
    null,
    { ...condition, salinity: null },
    { ...condition, pressure: 0 },
    { ...condition, origin: "asumido" },
  ])
    assert.equal(compareEquilibrium(invalid, condition), null);
});
test("tools reject unknown actions, missing inputs and extra OD labels", async () => {
  const execute = makeAgentTools({
    ml: { request: async () => ({}) },
    readings: () => [],
  });
  await assert.rejects(execute("enviar_whatsapp", {}));
  await assert.rejects(
    execute("calcular_equilibrio", { ...condition, salinity: null }),
  );
  await assert.rejects(execute("calcular_equilibrio", { ...condition, od: 8 }));
  assert.deepEqual(
    (await execute("consultar_lecturas", { limit: 10 })).rows,
    [],
  );
});
test("agent executes model-selected tools then returns trace with deterministic results", async () => {
  const bodies = [];
  const agent = new ResearchAgent({
    execute: makeAgentTools({ ml: {}, readings: () => [] }),
    fetcher: async (_, options) => {
      bodies.push(JSON.parse(options.body));
      return {
        ok: true,
        json: async () => ({
          message:
            bodies.length === 1
              ? {
                  content: "",
                  tool_calls: [
                    {
                      function: {
                        name: "comparar_equilibrio",
                        arguments: {
                          reference: condition,
                          current: { ...condition, temperature: 30 },
                        },
                      },
                    },
                  ],
                }
              : {
                  content:
                    "La solubilidad de equilibrio disminuye; es una simulación.",
                },
        }),
      };
    },
  });
  const result = await agent.chat("Compara los escenarios indicados.");
  assert.equal(result.trace.length, 1);
  assert.ok(result.trace[0].result.deltaMgL < 0);
  assert.equal(bodies[1].messages.at(-1).role, "tool");
  assert.equal(agent.busy, false);
});
test("local-only provider and bounded agent steps", async () => {
  for (const url of [
    "https://example.com",
    "http://127.0.0.1:11434/other",
    "http://localhost:11434/?key=x",
  ])
    assert.throws(() => new ResearchAgent({ url }));
  assert.throws(() => new ResearchAgent({ model: "qwen3.5:cloud" }));
  let calls = 0;
  const agent = new ResearchAgent({
    execute: async () => ({}),
    fetcher: async () => {
      calls++;
      return {
        ok: true,
        json: async () => ({
          message: {
            content: "",
            tool_calls: [
              { function: { name: "consultar_evidencia", arguments: {} } },
            ],
          },
        }),
      };
    },
  });
  await assert.rejects(agent.chat("Consulta evidencia"), /límite de pasos/);
  assert.equal(calls, 4);
  assert.equal(agent.busy, false);
  await assert.rejects(agent.chat(""));
});
test("failed Ollama status and requests are explicit, without invented predictions", async () => {
  const agent = new ResearchAgent({
    execute: async () => ({}),
    fetcher: async () => {
      throw new Error("offline");
    },
  });
  assert.equal((await agent.status()).ready, false);
  await assert.rejects(agent.chat("Dime OD"), /offline/);
  assert.equal(agent.busy, false);
});

test("malformed calls never reach execution and are shown explicitly", async () => {
  let round = 0;
  const agent = new ResearchAgent({
    execute: async () => {
      assert.fail("Una llamada inválida no debe ejecutarse");
    },
    fetcher: async () => ({
      ok: true,
      json: async () => ({
        message:
          ++round === 1
            ? {
                content: "",
                tool_calls: [
                  null,
                  { function: { name: "enviar_whatsapp", arguments: {} } },
                ],
              }
            : { content: "Todo está bien." },
      }),
    }),
  });
  const result = await agent.chat("Consulta herramientas");
  assert.equal(result.complete, false);
  assert.equal(result.trace.length, 2);
  assert.ok(result.trace.every((item) => item.result.error));
  assert.doesNotMatch(result.answer, /Todo está bien/);
});

test("a partial mixed response does not conceal a failed tool", async () => {
  let round = 0;
  const agent = new ResearchAgent({
    execute: makeAgentTools({ ml: {}, readings: () => [] }),
    fetcher: async () => ({
      ok: true,
      json: async () => ({
        message:
          ++round === 1
            ? {
                content: "",
                tool_calls: [
                  {
                    function: {
                      name: "calcular_equilibrio",
                      arguments: condition,
                    },
                  },
                  {
                    function: {
                      name: "calcular_equilibrio",
                      arguments: { ...condition, salinity: null },
                    },
                  },
                ],
              }
            : { content: "Los dos cálculos están completos." },
      }),
    }),
  });
  const result = await agent.chat("Calcula las condiciones indicadas");
  assert.equal(result.complete, false);
  assert.match(result.answer, /6\.772 mg\/L/);
  assert.match(result.answer, /No se completaron/);
  assert.doesNotMatch(result.answer, /Los dos cálculos están completos/);
});

test("step limits retain valid results and still enforce the maximum calls", async () => {
  let rounds = 0;
  const agent = new ResearchAgent({
    execute: makeAgentTools({ ml: {}, readings: () => [] }),
    fetcher: async () => {
      rounds++;
      return {
        ok: true,
        json: async () => ({
          message: {
            content: "",
            tool_calls: [
              {
                function: {
                  name: "consultar_lecturas",
                  arguments: { limit: 10 },
                },
              },
            ],
          },
        }),
      };
    },
  });
  const result = await agent.chat("Consulta las lecturas");
  assert.equal(rounds, 4);
  assert.equal(result.complete, false);
  assert.match(result.answer, /No hay lecturas/);
  assert.equal(agent.busy, false);
});

test("the latest reading preserves missing values and does not fabricate oxygen", () => {
  const report = verifiedReport([
    {
      tool: "consultar_lecturas",
      result: {
        rows: [
          {
            at: "2026-12-03T12:00:00Z",
            temperature: 25,
            ph: null,
            conductivity: 0,
            pressure: 999,
            od_estimado_mg_l: null,
          },
        ],
      },
    },
  ]);
  assert.match(report.answer, /pH: sin dato/);
  assert.match(report.answer, /Conductividad: 0 mS\/cm/);
  assert.match(report.answer, /OD estimado: sin dato/);
});

test("incomplete tool payloads never produce NaN or a fabricated estimate", () => {
  const report = verifiedReport([
    {
      tool: "consultar_evidencia",
      result: { models: { v3: null }, evidence: {} },
    },
    { tool: "estimar_laboratorio", result: { predictions: [{}] } },
  ]);
  assert.equal(report.hasResults, false);
  assert.doesNotMatch(report.answer, /NaN|undefined/);
  assert.match(report.answer, /no verificable/);
});

test("the total deadline also bounds a tool that does not resolve", async () => {
  const keepAlive = setTimeout(() => {}, 5000);
  const agent = new ResearchAgent({
    timeoutMs: 25,
    execute: () => new Promise(() => {}),
    fetcher: async () => ({
      ok: true,
      json: async () => ({
        message: {
          content: "",
          tool_calls: [
            { function: { name: "consultar_evidencia", arguments: {} } },
          ],
        },
      }),
    }),
  });
  try {
    await assert.rejects(
      agent.chat("Consulta la evidencia"),
      /agotó su tiempo/,
    );
    assert.equal(agent.busy, false);
  } finally {
    clearTimeout(keepAlive);
  }
});

test("concurrent queries are rejected without interrupting the active one", async () => {
  let release;
  const agent = new ResearchAgent({
    execute: async () => ({}),
    fetcher: () =>
      new Promise((resolve) => {
        release = () =>
          resolve({
            ok: true,
            json: async () => ({
              message: { content: "El equilibrio no mide OD real." },
            }),
          });
      }),
  });
  const first = agent.chat("Explica equilibrio");
  await assert.rejects(agent.chat("Otra consulta"), /otra consulta/);
  release();
  assert.equal((await first).complete, true);
  assert.equal(agent.busy, false);
});
