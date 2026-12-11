import React from "react";

/** Ilustración editorial. No representa sensores, coordenadas ni datos medidos. */
export default function HabitatHero({ page, online }) {
  const models = page === "modelos";
  return (
    <section className={models ? "habitat-hero" : "habitat-hero habitat-hero--home"} aria-labelledby="habitat-title">
      <div className="habitat-heading">
        <p className="habitat-eyebrow">
          <span aria-hidden="true">⊕</span> YakuToring · Observatorio acuático
        </p>
        <h1 id="habitat-title">
          {models ? "Cuatro sensores." : "Observar el agua."}
          <br />
          {models ? "Una estimación de OD." : "Comprender el oxígeno."}
        </h1>
        <p className="habitat-description">
          {models
            ? "Estima oxígeno disuelto con temperatura, pH, conductividad y presión. Revisa el modelo y la evidencia de laboratorio."
            : "Monitoreo de la boya, enlace LoRa y estimación experimental de oxígeno disuelto."}
        </p>

        <div className="habitat-actions">
          <a href={models ? "#oxigeno" : "#iot"} className="habitat-primary">
            {models ? "Estimar oxígeno" : "Abrir monitoreo"}
            <span aria-hidden="true">↗</span>
          </a>
          <a href="#agente">
            Consultar al agente <span aria-hidden="true">↗</span>
          </a>
        </div>
      </div>
      <figure className="habitat-stage">
        <img
          src="/illustrations/manglar-editorial-v1.webp"
          width="1536"
          height="1024"
          alt="Ilustración conceptual de un manglar con raíces aéreas y canales de agua; no es un mapa de mediciones."
          decoding="async"
          fetchPriority="high"
        />
        <div
          className="habitat-annotation habitat-annotation--sensors"
          aria-hidden="true"
        >
          <span>Entradas del modelo</span>
          <strong>Temperatura · pH</strong>
          <strong>Conductividad · presión</strong>
        </div>
        {models && <div
          className="habitat-annotation habitat-annotation--server"
          role="status"
        >
          <span
            className={online ? "habitat-signal is-online" : "habitat-signal"}
            aria-hidden="true"
          />
          {online ? "Servidor en línea" : "Servidor sin conexión"}
        </div>}
        <figcaption>Ilustración conceptual · Tumbes, Perú</figcaption>
      </figure>
    </section>
  );
}
