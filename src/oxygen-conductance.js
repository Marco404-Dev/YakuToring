// USGS Office of Water Quality Technical Memorandum 2011.03, equation 4.
export function dotablesSalinity(ecMsCm, kind, marineComposition) {
  if (kind !== "specific_25c" || marineComposition !== true ||
      !Number.isFinite(ecMsCm) || ecMsCm < 0 || ecMsCm > 59.118) return null;
  const salinity = salinityFromSpecificConductance(ecMsCm);
  // The two published domain endpoints differ slightly after rounding.
  return salinity <= 40 ? salinity : null;
}

export function salinityFromSpecificConductance(ecMsCm) {
  const specific = ecMsCm * 1000;
  return 5.572e-4 * specific + 2.02e-9 * specific ** 2;
}
