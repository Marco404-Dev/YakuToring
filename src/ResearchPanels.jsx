import React from "react";

export function ProjectEvidence() {
  return (
    <section className="panel workspace-section">
      <h2>Alcance y sustento de YakuToring</h2>
      <p>
        Desarrollar un prototipo de monitoreo multiparamétrico que estime OD
        mediante aprendizaje automático con información física y analice cómo
        las condiciones medidas modifican el oxígeno de equilibrio, para apoyar
        el estudio de la oxigenación en manglares, con evaluación experimental
        en laboratorio.
      </p>
      <p>
        El laboratorio permite comprobar la cadena de cálculo y estudiar el
        error frente a una referencia real. Las pruebas de software, el
        desempeño predictivo y el funcionamiento del montaje son evidencias
        diferentes.
      </p>
      <p>
        Para una futura evaluación en manglar, sensores y referencia deben
        representar la misma condición del agua. Una lectura Hach horas después
        en laboratorio no demuestra el OD original del sitio: el transporte
        puede alterarlo. Registrar lugar, hora, profundidad y marea aporta
        contexto, sin convertirlos en entradas del modelo ni inventar registros
        antiguos.
      </p>
      <p>
        El Hach existente podría servir en campo si su modelo, sonda, estado y
        procedimiento son aptos. No se exige comprar otro ni obtener nuevas
        mediciones para completar esta integración.
      </p>
      <p>
        La utilidad futura es estimar entre comprobaciones directas; ahorro,
        sustitución de sonda y generalización a otros manglares siguen sin
        demostrarse. Un rango de residuos o una clasificación de salud requiere
        evidencia adicional: no se deduce del equilibrio.
      </p>
      <p>
        <a href="https://pubs.usgs.gov/tm/09/a6.2/tm9a6.2.pdf">
          USGS: medición de OD en campo
        </a>{" "}
        ·{" "}
        <a href="https://doi.org/10.4319/lo.1984.29.3.0620">Benson y Krause</a>{" "}
        ·{" "}
        <a href="https://doi.org/10.1890/10-2369.1">
          Solubilidad, presión parcial y suministro a organismos
        </a>
      </p>
    </section>
  );
}
