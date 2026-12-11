import React from "react";

const ns = "http://www.w3.org/2000/svg";

function make(name, attributes, content) {
  const node = document.createElementNS(ns, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (content !== undefined) node.textContent = content;
  return node;
}

export function exportOxygenJson(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function HomeExport({ file, title, lines = [], chart }) {
  function download() {
    const source = chart?.current;
    const panel = source?.viewBox.baseVal;
    const width = 860, plotWidth = 650;
    const plotHeight = panel?.width ? plotWidth * panel.height / panel.width : 0;
    const height = 100 + lines.length * 27 + (plotHeight ? plotHeight + 26 : 0);
    const svg = make("svg", { xmlns: ns, width, height, viewBox: `0 0 ${width} ${height}`,
      role: "img", "aria-label": title, "font-family": "Arial, sans-serif", fill: "#20303b" });
    svg.append(make("rect", { width, height, fill: "#fff" }));
    svg.append(make("text", { x: 34, y: 41, "font-size": 25, "font-weight": 700 }, title));
    lines.forEach((line, index) => svg.append(make("text", { x: 34, y: 78 + 27 * index, "font-size": 15 }, line)));
    if (source && plotHeight) {
      const plot = source.cloneNode(true);
      Object.entries({ x: (width - plotWidth) / 2, y: 86 + lines.length * 27,
        width: plotWidth, height: plotHeight }).forEach(([key, value]) => plot.setAttribute(key, value));
      const rules = make("style", {}, `
        text { fill:#263847; font:13px Arial,sans-serif; }
        .observatory-grid { fill:none; stroke:#a3b0b9; }
        .observatory-identity { fill:none; stroke:#586878; stroke-dasharray:5 4; }
        .observatory-point { fill:#12657a; stroke:white; stroke-width:1; }
        .observatory-line { fill:none; stroke:#12657a; stroke-width:1.4; }
      `);
      plot.prepend(rules);
      svg.append(plot);
    }
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = file + ".svg";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  return <button className="home-export" type="button" onClick={download} aria-label={`Exportar ${title} en SVG`}>SVG ↓</button>;
}
