import { test } from "node:test";
import assert from "node:assert/strict";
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
