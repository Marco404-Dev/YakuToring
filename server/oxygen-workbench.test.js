import assert from "node:assert/strict";
import test from "node:test";
import { oxygenSaturation } from "../src/environment.js";
import { dotablesSalinity } from "../src/oxygen-conductance.js";

test("Benson–Krause agrees with USGS table 6.2-2 for fresh water at 760 mmHg", () => {
  assert.equal(oxygenSaturation(20, 1013.25, 0).toFixed(2), "9.09");
  assert.equal(oxygenSaturation(25, 1013.25, 0).toFixed(2), "8.26");
  assert.equal(oxygenSaturation(25, 1013.25, null), null);
});

test("DOTABLES uses specific conductance in µS/cm with compatible composition", () => {
  assert.equal(dotablesSalinity(0, "specific_25c", true), 0);
  assert.ok(Math.abs(dotablesSalinity(10, "specific_25c", true) - 5.774) < 1e-12);
  assert.ok(Math.abs(dotablesSalinity(50, "specific_25c", true) - 32.91) < 1e-12);
  assert.ok(oxygenSaturation(25, 1013.25, dotablesSalinity(10, "specific_25c", true)) < 8.26);
  for (const [ec, kind, compatible] of [
    [10, "in_situ", true], [10, "device_provisional", true], [10, "specific_25c", false],
    [null, "specific_25c", true], [-1, "specific_25c", true], [60, "specific_25c", true],
    [59.118, "specific_25c", true],
  ]) assert.equal(dotablesSalinity(ec, kind, compatible), null);
});
