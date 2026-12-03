// Scalar port of the existing ml/vendor/YakuToring_v12_Experimental/src/fisica_benson.py.
// Explicit salinity in g/kg, temperature in °C, atmospheric pressure in hPa.
// Air-equilibrium solubility only; not actual OD. The EC proxy is optional and unverified locally.
export function equilibrium(t,s,p) {
  if (![t,s,p].every(Number.isFinite) || t<0 || t>40 || s<0 || s>40 || p<507 || p>1114) return null;
  const tk=t+273.15, pa=p/1013.25;
  const fresh=Math.exp(-139.34411+1.575701e5/tk-6.642308e7/tk**2+1.243800e10/tk**3-8.621949e11/tk**4);
  const salt=Math.exp(-s*(.017674-10.754/tk+2140.7/tk**2));
  const theta=.000975-1.426e-5*t+6.436e-8*t*t;
  const vap=Math.exp(11.8571-3840.70/tk-216961/tk**2);
  const fp=((pa-vap)*(1-theta*pa))/((1-vap)*(1-theta));
  return fresh*salt*fp;
}

export function salinityProxy(ec) {
  if (!Number.isFinite(ec) || ec<0 || ec>59.118) return null;
  const u=ec*1000, s=5.572e-4*u+2.02e-9*u**2;
  return s<=40 ? s : null;
}

export function compareEquilibrium(current,reference) {
  if (!Number.isFinite(current)||!Number.isFinite(reference)||reference<=0||current<0) return null;
  return {difference:current-reference,relative:100*(current-reference)/reference};
}
