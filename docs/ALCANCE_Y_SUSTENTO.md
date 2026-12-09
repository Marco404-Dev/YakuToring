# Alcance, funciones y sustento de YakuToring

YakuToring integra adquisición de cuatro variables, análisis físico del equilibrio con el aire y estimación experimental de oxígeno disuelto (OD) en mg/L. El manglar motiva la aplicación; la evidencia predictiva local corresponde al laboratorio.

## Objetivo general

Desarrollar un prototipo de monitoreo multiparamétrico que estime oxígeno disuelto mediante aprendizaje automático con información física y analice cómo las condiciones medidas modifican el oxígeno de equilibrio, para apoyar el estudio de la oxigenación en manglares, con evaluación experimental en laboratorio.

Objetivos específicos:

1. Adquirir y registrar temperatura del agua, pH, conductividad y presión atmosférica con los componentes efectivamente integrados.
2. Calcular OD de equilibrio como referencia física aproximada, mostrando sus supuestos.
3. Comparar el equilibrio entre condiciones o escenarios declarados, en mg/L y porcentaje.
4. Estimar OD con los modelos locales y cuantificar su error frente a referencias Hach de laboratorio.
5. Visualizar y exportar entradas, resultados, procedencia, unidades y versión del modelo.
6. Consultar e interpretar esos resultados con un agente local que utilice herramientas verificables.

## Laboratorio y referencia Hach

Las etiquetas son mediciones reales de OD identificadas por el usuario como Hach, no salidas generadas por ML. Se admitieron 18 de 49 filas manuscritas y se excluyeron 31 dudosas o incompletas. No se imputaron cifras ni horarios. Las cuatro entradas públicas son temperatura (°C), pH, conductividad anotada (mS/cm) y presión atmosférica (hPa). El Hach se utiliza para evaluar el error; no entra en inferencia.

La conductividad procede de una conversión desde TDS: se conserva el valor anotado. No se repite esa conversión ni se supone compensación a 25 °C. Los códigos de mezclas no se usan como predictores ni como prueba de grupos independientes. No se registraron tiempos. Los CSV históricos de 98 lecturas con cuatro referencias repetidas y 108 lecturas de campo sin OD permanecen separados; no aportan nuevas etiquetas a esta integración.

El laboratorio permite estudiar la cadena de cálculo, comparar alternativas con una referencia medida e identificar fallos dentro de las observaciones disponibles. No implica que todas las variables se hayan controlado. Se desconoce el modelo exacto del Hach, su calibración, incertidumbre y la simultaneidad de todas las mediciones; no se inventan certificados ni especificaciones. Referencia medida no significa instrumento sin error.

Se reservó cada una de tres fotos para evaluar predicciones ajustadas con las otras. Las fotos no identifican recipientes independientes y los datos se exploraron repetidamente. Es diagnóstico de desarrollo, no prueba externa nueva. Las pruebas técnicas comprueban integridad y funcionamiento, no validan precisión futura.

## Modelo con información física y ajuste local

CatBoost v3 combina 50 % del CatBoost local de 220 árboles y 12,5 % de cada uno de cuatro reajustes de hojas sobre estructuras Florida de 450 árboles. La exportación fusionada tiene 2020 árboles. Recibe internamente siete características: los cuatro sensores y tres derivadas (equilibrio de agua dulce, equilibrio con salinidad proxy y salinidad proxy). La API pública solo recibe los cuatro sensores.

Es un enfoque híbrido de física y datos porque la rama transferida utiliza información física. No es la v12 temporal adaptada, ni una suma literal obligatoria de ecuación más residuo. La física no impone por sí sola límites a toda salida del modelo. La calibración estadística de salida tampoco es calibración del Hach o de los sensores.

| Procedimiento, mismas 18 etiquetas | MAE mg/L | RMSE mg/L | Máximo observado mg/L |
|---|---:|---:|---:|
| Referencia física aproximada | 0,3943 | 0,6151 | 1,7009 |
| CatBoost v3 | 0,3400 | 0,5543 | 1,7100 |
| v3 calibrado | 0,3975 | 0,5602 | 1,5806 |
| RF anterior | 0,3508 | 0,5430 | 1,6736 |

**Decisión confirmada para esta aplicación:** v3 calibrado seleccionado en laboratorio para priorizar el menor máximo observado; v3 como alternativa por menor MAE. Esta decisión de integración no modifica el selector histórico de los cuadernos de investigación, que conserva v3 por MAE. Florida y la demo UPCH V1 permanecen separados.

La identificación de estos modelos es `laboratorio_hach` / `v3-20261201`. El modelo `laboratorio_upch@v3` de main es otra rama con referencias por sesión y un preprocesamiento diferente. Se conserva su incorporación reciente sin sustituirla ni atribuirle las métricas de las 18 hojas. UPCH V1 está archivada y no se reactiva en el catálogo.

El calibrado reduce el máximo observado frente a v3, pero aumenta el MAE; R² ≈ 0,019, evidencia explicativa limitada. El MAE no es un límite de error por lectura ni porcentaje de exactitud. El máximo calibrado se concentra en F2-03: Hach 6,16 mg/L y predicción reservada 7,7406 mg/L. Esa fila se conserva. No se asegura superioridad estadística, generalización ni una garantía de error máximo.

Los modelos finales están reajustados con las 18 filas. Las salidas del archivo de equivalencia de exportación son comprobaciones técnicas sobre esos modelos finales, **no** las predicciones reservadas utilizadas para calcular la tabla. Ambas se conservan por separado en [evidencia de laboratorio](../ml/evidence/laboratorio/).

## Qué indica el equilibrio por sí solo

Benson–Krause calcula la concentración correspondiente al equilibrio con el aire para temperatura, salinidad y presión atmosférica declaradas. Permite cuantificar cambios de solubilidad entre condiciones, sin medir OD. No entrega el OD actual de superficie o profundidad ni un máximo absoluto: puede haber sobresaturación. pH no entra directamente en esta ecuación. [Benson y Krause (1984)](https://doi.org/10.4319/lo.1984.29.3.0620), [USGS DOTABLES](https://water.usgs.gov/water-resources/software/DOTABLES/).

La comparación calcula `Δ = C_eq_actual − C_eq_referencia` y `100 × Δ / C_eq_referencia`, con referencia positiva. Exige procedencia e identifica qué condiciones cambian. Para aislar temperatura mantiene salinidad y presión constantes. La calculadora admite 0–40 °C, 0–40 g/kg y 507–1114 hPa. Sin salinidad válida no se presupone agua dulce para el manglar; 0 g/kg es un escenario explícito. La proxy EC→salinidad heredada del modelo conserva supuestos de composición no verificados y no acredita salinidad medida.

**Ejemplo simulado:** con salinidad 35 g/kg y presión 1013,25 hPa, pasar de 25 a 30 °C cambia el equilibrio de 6,7721 a 6,2366 mg/L: −0,5355 mg/L, aproximadamente −7,91 %. Bajo equilibrio con el aire, las nuevas condiciones corresponden a menos oxígeno por litro. Esto no demuestra que una muestra real haya perdido esa cantidad.

Si se dispone de OD, `déficit = C_eq − OD` es complementario: observado frente a Hach, estimado frente a ML, conservando su error. No es demanda bioquímica de oxígeno ni prueba de una causa específica. El porcentaje de saturación tampoco es confianza del modelo. Ni el déficit ni una banda de variación menor que el equilibrio son límites universales garantizados.

## Significado ecológico en manglares

El calentamiento reduce la concentración de equilibrio y puede aumentar respiración. Si el suministro no cubre la demanda, pueden aparecer condiciones que limiten el hábitat de algunas especies. Es un mecanismo condicional respaldado por literatura, no un efecto observado por este proyecto. [Reithmaier y colaboradores (2026)](https://doi.org/10.1029/2025GL119355).

En manglares, algunas especies evitan zonas de poco oxígeno y pueden perder acceso a alimento o refugio; la respuesta depende de especie, intensidad y exposición. La hipoxia también puede ocurrir naturalmente. [Dubuc y colaboradores (2019)](https://doi.org/10.5194/bg-16-3959-2019).

Solubilidad, difusión, presión parcial y demanda intervienen en el suministro al organismo. Menor solubilidad no equivale automáticamente a asfixia ni clasifica la salud del manglar completo. El equilibrio por sí solo no identifica consumo de oxígeno, hipoxia o mortalidad. [Verberk y colaboradores (2011)](https://doi.org/10.1890/10-2369.1).

## Aplicación futura en manglar y papel del Hach

Una visita que comprueba lecturas y transmisión evalúa funcionamiento del montaje. Comparar estimaciones con una referencia coincidente evalúa precisión. Son evidencias distintas.

Sensores y Hach en laboratorio estudian la condición del agua allí. Sensores y referencia coincidentes en el sitio permiten investigar desempeño de campo. Sensores en campo y Hach horas después en laboratorio no son automáticamente una pareja válida para el OD original: transporte, intercambio gaseoso y actividad biológica pueden alterarlo. Frío o recipiente cerrado no prueban conservación. [USGS: análisis de campo](https://water.usgs.gov/nawqa/pnsp/pubs/ofr94-455/sw-t.html).

El Hach existente podría utilizarse si modelo, sonda, estado y procedimiento son aptos; la marca no basta y no se exige comprar otro. Una futura evaluación fijaría antes modelo y preprocesamiento, comprobaría instrumentos según fabricante, esperaría estabilización y emparejaría sensores y referencia en la misma condición del agua. Se registrarían lugar, hora real, profundidad, marea y unidad real de muestreo, sin convertirlos en nuevos predictores ni inventar registros antiguos. Los datos se mantendrían fuera del ajuste para evaluación independiente. [EPA: medición de OD](https://www.epa.gov/quality/field-measurement-dissolved-oxygen), [USGS: manual de OD](https://pubs.usgs.gov/tm/09/a6.2/tm9a6.2.pdf).

La referencia permite aprender y comprobar cuánto se equivoca el modelo. La utilidad futura es estimar entre comprobaciones aprovechando otros sensores. La frecuencia necesaria de comprobación, el ahorro económico y la sustitución de una sonda en campo no se han demostrado. Esta etapa futura no es requisito para completar la integración actual con datos disponibles.

## Arquitectura y requisitos verificables

```mermaid
flowchart LR
  A[Sensores y firmware ESP32] --> B[LoRa y Receiver USB]
  B --> C[Express y registro SQLite]
  C --> D[Worker Python: inferencia]
  E[Cuadernos de entrenamiento local] --> F[Exportaciones CBM verificadas]
  F --> D
  C --> G[Interfaz React y exportación]
  D --> G
  H[Calculadora física] --> G
  I[Agente local con Ollama] --> H
  I --> D
  I --> C
```

| Requisito | Función o evidencia | Estado de esta integración |
|---|---|---|
| Recibir cuatro variables con unidades | Parser, normalización de EC, registro existente | Código conservado; montaje no comprobado en esta ronda |
| Inferencia sin OD Hach ni horarios | `ml/laboratory.py`, dos CBM con hashes | Integrado; verificar con pruebas técnicas |
| Diferenciar medido, calculado y estimado | Panel laboratorio, físico y procedencia | Integrado |
| Comparar dos equilibrios | `src/research.js` y panel fisicoquímico | Integrado; ejemplo simulado explícito |
| Exportar contexto y versión | JSON de cálculo/inferencia; CSV de registro | Integrado |
| Documentar condición de referencia | Sustento y límites explicados en esta guía | Documentado; flujo Hach existente conservado a petición del usuario |
| Agente propio | Herramientas locales, modelo abierto | Integrado en código; estado real en informe de verificación |
| Entrenamiento reproducible | Cuadernos locales anteriores, artefactos y métricas preservados | Antecedente; no se reentrena en esta integración |
| Funcionamiento físico de todos los enlaces | Fotos, registros o demostración del montaje | Evidencia pendiente; no se inventa |
| Costos y autonomía | Presupuesto y pruebas de alimentación | Sin presupuesto o mediciones verificados; no publicar ahorro ni autonomía |
| Precisión en manglar, bandas, salud y alertas | Comparación futura independiente y criterios específicos | Futuro; no se declara realizado |

## Preguntas de alcance

- **¿Sirve la ecuación sin medir OD?** Sí, para comparar solubilidad de equilibrio entre condiciones declaradas; no diagnostica consumo o salud.
- **¿Es universal?** Tiene fundamento físico y dominio declarado. La proxy de salinidad y la generalización del modelo tienen supuestos y límites.
- **¿Sigue siendo híbrido?** Sí, física como características en una rama y ajuste local con datos. No presentarlo como ecuación más residuo ni v12 temporal adaptada.
- **¿Para qué Hach si hay modelo?** Para comprobar el error. El predictor ya entrenado no recibe Hach para ejecutar una estimación.
- **¿Cumple MAE ≤ 0,5 mg/L?** Los diagnósticos locales están por debajo, pero no garantizan ese desempeño futuro ni cada lectura. También se muestran RMSE y máximo.
- **¿Puedo asignar salud por un rango ± alrededor del equilibrio?** Es una hipótesis futura; el tamaño o signo del residuo no es un límite universal ni una clasificación ecológica validada.
- **¿Qué mostrar en la demo?** Una comparación física simulada, una inferencia de cuatro entradas, exportación y traza del agente; distinguirlo de la prueba física del montaje. Mostrar también F2-03, no solo ejemplos favorables.

Consulta también [el agente local](AGENTE_LOCAL.md) y [cómo abrir y comprobar](COMO_ABRIR_Y_COMPROBAR.md). El código de esta integración está en el PR #7, pendiente de revisión y fusión.
