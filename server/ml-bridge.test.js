import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { MLClient } from "./ml-client.js";
import { PacketParser } from "./parser.js";
import { execFileSync } from "node:child_process";
const root = fileURLToPath(new URL("../", import.meta.url));
const python =
  process.env.YAKUTORING_PYTHON ||
  path.join(
    root,
    ".venv-ml",
    process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
  );

test(
  "Node → Python: laboratorio real sin hora predictora, calibrado y exportación",
  { skip: !fs.existsSync(python), timeout: 60000 },
  async () => {
    const local = path.join(root, ".local");
    fs.mkdirSync(local, { recursive: true });
    const temp = fs.mkdtempSync(path.join(local, "LAB-TEST-SIMULADO-"));
    const ml = new MLClient(root, {
      databasePath: path.join(temp, "simulado.sqlite"),
      telemetryPath: path.join(temp, "simulado.jsonl"),
      activeModels: "catboost",
      monitorEnvironment: "laboratorio",
    });
    try {
      for (let i = 0; i < 400 && ml.state.status === "starting"; i++)
        await delay(100);
      assert.equal(ml.state.status, "ready");
      const row = {
        temperatura_c: 23.69,
        ph: 5.2,
        conductividad_ms_cm: 1.887,
        presion_hpa: 999,
      };
      const calibrated = await ml.request("laboratory_predict", {
        rows: [row],
        origin: "simulacion",
      });
      const alternative = await ml.request("laboratory_predict", {
        rows: [row],
        origin: "simulacion",
        mode: "v3",
      });
      assert.equal(calibrated.model, "v3_calibrado");
      assert.ok(
        Math.abs(
          alternative.predictions[0].predictionMgL -
            calibrated.predictions[0].predictionMgL -
            0.25,
        ) < 1e-10,
      );
      const state = await ml.ingest({
        at: "2026-12-01T15:00:00Z",
        temperature: 23.69,
        ph: 5.2,
        conductivity: 1.887,
        pressure: 999,
      });
      assert.equal(state.monitorEnvironment, "laboratorio");
      assert.equal(
        state.liveOD.models.catboost.value,
        calibrated.predictions[0].predictionMgL,
      );
      assert.equal(state.liveOD.model, "v3_calibrado");
      assert.equal(state.comparison.availability.catboost.loaded, true);
      assert.equal(state.adaptiveOD, null);
      await assert.rejects(
        ml.request("laboratory_predict", {
          rows: [{ ...row, ph: null }],
          origin: "simulacion",
        }),
      );
    } finally {
      const exited = new Promise((resolve) => ml.child.once("exit", resolve));
      ml.close();
      await exited;
      try {
        fs.rmSync(temp, { recursive: true, force: true });
      } catch (error) {
        if (error.code !== "EPERM") throw error;
      }
    }
  },
);
test(
  "Node → Python persistente: V5/V12, sin VOD como entrada, configuración y CSV",
  { skip: !fs.existsSync(python), timeout: 60000 },
  async () => {
    const local = path.join(root, ".local");
    fs.mkdirSync(local, { recursive: true });
    const temp = fs.mkdtempSync(path.join(local, "ML-TEST-SIMULADO-"));
    const ml = new MLClient(root, {
      databasePath: path.join(temp, "simulado.sqlite"),
      telemetryPath: path.join(temp, "simulado.jsonl"),
      activeModels: "catboost,legacy,noaa",
    });
    try {
      for (let i = 0; i < 400 && ml.state.status === "starting"; i++)
        await delay(100);
      assert.equal(ml.state.status, "ready");
      const pid = ml.child.pid;
      await ml.request("configure", {
        settings: {
          lotId: "SIMULADO-INTEGRACION",
          validationEnabled: false,
          calibration: null,
        },
      });
      for (let h = 0; h <= 6; h++)
        await ml.ingest({
          at: `2020-01-01T${String(h).padStart(2, "0")}:00:00.000Z`,
          packet: h,
          temperature: 27.5,
          ph: 7.07,
          conductivity: 1.363,
          pressure: 1012.8,
          odVoltageV: null,
        });
      assert.equal(ml.state.history[0].model, "V5");
      assert.equal(ml.state.latest.model, "V12");
      assert.equal(ml.child.pid, pid);
      assert.equal(ml.state.latest.referenceMgL, null);
      const before = ml.state.latest.predictionMgL;
      const again = await ml.request("ingest", {
        row: {
          at: "2020-01-01T06:00:00.000Z",
          temperature: 27.5,
          ph: 7.07,
          conductivity: 1.363,
          pressure: 1012.8,
          odVoltageV: 1.6,
        },
      });
      assert.equal(again.latest.predictionMgL, before);
      assert.equal(again.latest.odVoltageMv, 1600);
      const csv = await ml.request("export");
      assert.match(csv.csv, /SIMULADO-INTEGRACION/);
      assert.match(csv.csv, /vod_V/);

      const operations = [];
      const parser = new PacketParser((row) =>
        operations.push(ml.ingest({ ...row, captureId: "captura-de-prueba" })),
      );
      parser.feed("DATA:17,27.50,7.07,1.363,1012.80");
      parser.flush();
      const state = await operations[0];
      const sample = state.experimentalOd.latest;
      assert.equal(sample.id, "captura-de-prueba");
      assert.equal(sample.sequence, 17);
      assert.equal(sample.sensors.conductivity.unit, "mS/cm");
      assert.equal(sample.od_referencia_mg_l, null);
      const demo = (await ml.request("od_demo")).demo;
      assert(Number.isFinite(demo.od_estimado_mg_l));
      assert.equal(demo.source, "demo");
      assert.equal(ml.state.experimentalOd.latest.id, sample.id);
      const paired = await ml.request("od_reference", {
        measurementId: sample.id,
        value: 7.2,
      });
      assert.equal(paired.experimentalOd.latest.od_referencia_mg_l, 7.2);
      const catalog = await ml.request("adaptive_models");
      const upch = catalog.models.find(
        (model) => model.id === "laboratorio_upch",
      );
      assert.equal(upch.status, "experimental");
      const reading = {
        rows: [[24, 7, 2, 999]],
        conductivity: "device_provisional",
      };
      const automatic = await ml.request("adaptive_predict", reading);
      assert.notEqual(automatic.recommended, upch.key);
      await ml.request("adaptive_settings", {
        action: "select",
        key: upch.key,
      });
      const manual = await ml.request("adaptive_predict", reading);
      assert.equal(manual.selected.key, upch.key);
      assert.equal(
        manual.ranking.find((row) => row.key === upch.key).predictionMgL,
        manual.predictionMgL,
      );
      assert.equal(upch.version, "v3");
      assert.equal(
        catalog.models.some((model) => model.key === "laboratorio_upch@v1"),
        false,
      );
      const direct = Number(
        execFileSync(
          python,
          [
            "-c",
            "import sys;from catboost import CatBoostRegressor;m=CatBoostRegressor();m.load_model(sys.argv[1]);print(float(m.predict([[24,7,2,999]])[0]))",
            path.join(root, "ml/models/adaptive/laboratorio_upch@v3/model.cbm"),
          ],
          { encoding: "utf8", windowsHide: true },
        ),
      );
      assert.ok(Math.abs(manual.predictionMgL - direct) < 1e-10);
    } finally {
      const exited = new Promise((resolve) => ml.child.once("exit", resolve));
      ml.close();
      await exited;
      // Directorio creado y verificado dentro de .local para esta prueba.
      assert(temp.startsWith(local + path.sep));
      try {
        fs.rmSync(temp, {
          recursive: true,
          force: true,
          maxRetries: 10,
          retryDelay: 100,
        });
      } catch (error) {
        if (error.code !== "EPERM") throw error;
        console.log(
          "Windows conservó la carpeta temporal SIMULADO de la prueba; está excluida de Git y del dashboard.",
        );
      }
    }
  },
);
