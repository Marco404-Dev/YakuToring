import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { test } from "node:test";
import { installRadioObservations } from "./radio-observations.js";

test("uses all captured packets for metrics and migrates local trials idempotently", () => {
  const db = new DatabaseSync(":memory:");
  const routes = new Map();
  const app = { get: (path, fn) => routes.set("GET " + path, fn), post: (path, fn) => routes.set("POST " + path, fn) };
  function invoke(route, { query = {}, body } = {}) {
    let status = 200;
    const res = { status: (value) => { status = value; return res; }, json: (data) => ({ status, data }) };
    return routes.get(route)({ query, body }, res);
  }
  const persist = installRadioObservations(app, db);
  installRadioObservations(app, db);
  const id = "2026-12-10T01:00:00.000Z";
  for (let index = 0; index < 1500; index++) persist({
    id: index + 1, at: new Date(Date.parse(id) + index * 3000).toISOString(),
    packet: index + (index > 749 ? 2 : 1), format: "YK", rssi: -45, snr: 6,
  }, id);
  const result = invoke("GET /api/lora/window", { query: { id } }).data;
  assert.equal(result.stats.received, 1500);
  assert.equal(result.stats.lost, 1);
  assert.equal(result.stats.mean, 3);
  assert(result.sampled && result.points.length <= 1200);
  assert.equal(result.points.at(-1).at, result.stats.at);

  const body = { at: id, meters: 120, method: "Medición en campo", conditions: "Prueba", windowId: id };
  assert.equal(invoke("POST /api/lora/trials", { body }).data.inserted, 1);
  const weather = { meters: 80, method: "Coordenadas conocidas", metrics: { at: id, rssi: -55 } };
  assert.deepEqual(invoke("POST /api/lora/trials/import", { body: { trials: [weather] } }).data, { inserted: 1, duplicates: 0 });
  assert.deepEqual(invoke("POST /api/lora/trials/import", { body: { trials: [weather] } }).data, { inserted: 0, duplicates: 1 });
  const { trials } = invoke("GET /api/lora/trials").data;
  assert.equal(trials.find((row) => row.source === "field").metrics.received, 1500);
  assert.equal(trials.find((row) => row.source === "browser").metrics.source, "browser");
  db.close();
});

test("older comparison records do not imply complete capture or a reception rate", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE comparison_runs (at TEXT, result TEXT)");
  const id = "2026-09-01T10:00:00.000Z";
  for (const packet of [1, 3]) db.prepare("INSERT INTO comparison_runs VALUES (?,?)")
    .run(id, JSON.stringify({ radio: { radioConnection: id, packet, format: "YK", rssi: -60 } }));
  const routes = new Map();
  installRadioObservations({ get: (path, fn) => routes.set(path, fn), post: () => {} }, db);
  const data = routes.get("/api/lora/window")({ query: { id } }, { json: (value) => value });
  assert.equal(data.stats.source, "comparisons");
  assert.equal(data.stats.received, 2);
  assert.equal(data.stats.rate, null);
  assert.equal(data.stats.lost, null);
  db.close();
});
