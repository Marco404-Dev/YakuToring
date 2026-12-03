import { oxygenSaturation } from "./environment.js";

export function compareEquilibrium(reference, current) {
  if (
    ![reference, current].every(
      (row) => row && ["medido", "simulacion"].includes(row.origin),
    )
  )
    return null;
  const value = (row) =>
    oxygenSaturation(row.temperature, row.pressure, row.salinity);
  const a = value(reference),
    b = value(current);
  if (!(a > 0) || b === null) return null;
  return {
    referenceMgL: a,
    currentMgL: b,
    deltaMgL: b - a,
    deltaPercent: (100 * (b - a)) / a,
    changed: ["temperature", "salinity", "pressure"].filter(
      (key) => reference[key] !== current[key],
    ),
  };
}
