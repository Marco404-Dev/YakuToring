# Arquitectura de información de YakuToring

Auditoría previa en Edge sobre la instalación autenticada. Se guardaron nueve capturas en `home-qa/v3-antes-*.png`. La sesión contenía 401 paquetes y el Receiver estaba desconectado.

| Sección | Solapamiento observado | Responsabilidad y componentes asignados |
| --- | --- | --- |
| Inicio | Reúne históricos, radio, modelos, validación, sonda, asistente y alertas | Estado general, resultados de OD, cuatro lecturas resumidas y accesos |
| Monitoreo | Repite tabla de recepción de Historial y gráficos de Inicio | Adquisición, sensores, series temporales y controles de campaña |
| Modelos | Catálogo en Modelos y motor en Inicio. Física, inferencia y evaluación repartidas | Escenario físico, inferencia y selección, comparación y validación con sonda |
| Red LoRa | Informe radio integrado en Inicio | Telemetría del enlace, ventanas de conexión, pruebas de distancia y SVG |
| Agente IA | Conversación y controles de música/salida | Conversación, voz y consulta científica |
| Yaku Studio | Preferencias, diagnóstico y herramientas del agente | Administración física, audio y pantalla. Conserva el servicio compartido de conversación |
| Adaptación ambiental | Perfiles y caracterización bajo Modelos, campañas bajo Adaptación | Dominio ambiental, ecosistemas, aplicabilidad y entrenamiento por campaña |
| Historial | Tabla de recepción duplicada en Monitoreo | Registros persistentes, sesiones, filtros, trazabilidad e importación/exportación |
| Alertas | Hallazgos detallados en Inicio | Eventos, revisión y umbrales ambientales |
| Configuración | Evaluación V12/V5 repetida en Validación | Preferencias y diagnóstico de servicios, dispositivo y parámetros técnicos |

Fuentes compartidas: sondeo autenticado de estado para sensores, sesiones y ML; archivo de comparaciones SQLite para observaciones persistentes; API del agente y flujo de Yaku Studio para conversación y estado físico. Los hashes existentes mantienen sus destinos funcionales.

## Resultado y trazabilidad

- Inicio conserva la portada y prioriza OD de equilibrio y estimado. La referencia de sonda ocupa una franja complementaria. Las cuatro variables comparten fecha si provienen de la misma captura. Se retiraron de Inicio los gráficos, los selectores, los formularios y los listados detallados.
- Monitoreo reúne disponibilidad, tendencias, detalle con mínimo, máximo y media, frecuencia observada, selección de variable y rango, y un resumen operativo de OD. Conserva el gráfico de adquisición con límites y zoom como vista avanzada. Las sesiones y exportaciones se consultan desde Historial.
- Modelos separa el escenario físico, el motor ML, la comparación y la validación. Conserva la selección de la vista y la administración del motor autorizada. La validación tiene las métricas originales, dispersión, distribución del error, SVG y registro de sonda. La configuración del lote V12/V5 se trasladó a Configuración.
- Red LoRa tiene navegación propia, telemetría, gráficos de RSSI y SNR, selección de ventanas archivadas y comparación de pruebas de distancia con sus condiciones. El seguimiento de secuencias conserva las advertencias metodológicas y la exportación SVG.
- El Studio integrado enlaza al Agente IA para la conversación. Las herramientas de salida, volumen y música se administran en Studio. Se conserva el cliente independiente y el historial compartido.
- Adaptación ambiental agrupa perfiles, caracterización, dominio de entrenamiento y campañas. Alertas reúne la revisión de eventos y los umbrales. Configuración reúne el diagnóstico, estado de servicios y calibración. La administración de cuentas sigue el mecanismo local existente.
- Historial consulta el archivo persistente con filtros de fecha y variable, búsqueda, paginación, comparación de mitades del periodo, detalle de registro, trazabilidad disponible y CSV de la selección. Los archivos de sesiones y las exportaciones anteriores siguen accesibles.

### Archivos

- `src/main.jsx`, `src/Workspace.jsx` y `src/HabitatHero.jsx`: navegación, composición y responsabilidad de cada vista.
- `src/HomeDashboard.jsx`, `src/HomeObservatory.jsx` y `src/home.css`: paneles reubicados, resumen de Inicio y layouts.
- `src/ObservationArchive.jsx` y `server/home-observations.js`: archivo de observaciones, referencias y trazabilidad.
- `src/AdaptivePanels.jsx` y `src/MLPanel.jsx`: catálogo compartido, resultados y calibración.
- `src/AgentPanel.jsx` y `assets/studio/studio.js` del proyecto Yaku: conversación y administración técnica.

### Verificación y límites

La versión reorganizada se verificó en Edge con datos reales del servicio local en 3013. Se comprobaron los enlaces, los estados activos, el cálculo físico con salinidad explícita, el salto al histórico en Monitoreo, el gráfico de Red LoRa, los 18 puntos y la distribución de error, el detalle y búsqueda de Historial, y el enlace de Studio a Agente IA. Las diez páginas principales se recorrieron a 390, 768, 1366 y 1920 px sin desbordamiento de página ni excepciones de JavaScript. Las capturas se hicieron a 1440 × 900, con Inicio adicional en modo claro.

Se verificó en una instalación aislada y reiniciada la recuperación de referencias registradas en Inicio y metadatos RSSI/SNR mediante el endpoint actualizado. El proceso habitual sigue usando su API anterior y el archivo funciona por compatibilidad. Los nuevos campos de referencias pasan a estar disponibles allí cuando se reinicie normalmente.

Los registros antiguos no contienen un identificador de estación genérico. El archivo identifica la instalación y su Receiver sin deducir estaciones adicionales. La selección de conexiones presenta las ventanas identificables entre las últimas observaciones recuperadas. Se preservaron los 401 paquetes de la sesión habitual. El Receiver estaba desconectado y Yaku Studio disponible. La reconexión física, Nextion y una conversación nueva por micrófono quedan pendientes. No se modificaron el firmware, los modelos entrenados, las mediciones ni los parámetros operativos.

### Capturas

| Página | Captura |
| --- | --- |
| Inicio | [Oscuro](../../../home-qa/v3-resumen.png) · [Claro](../../../home-qa/v3-inicio-claro.png) |
| Monitoreo | [Adquisición](../../../home-qa/v3-iot.png) · [Serie histórica real](../../../home-qa/v3-iot-historico.png) |
| Modelos | [Machine Learning](../../../home-qa/v3-modelos.png) · [Modelo físico](../../../home-qa/v3-fisica.png) · [Comparación](../../../home-qa/v3-comparacion.png) · [Validación](../../../home-qa/v3-validacion.png) |
| Red LoRa | [Enlace inalámbrico](../../../home-qa/v3-lora.png) |
| Agente IA | [Conversación](../../../home-qa/v3-agente.png) |
| Yaku Studio | [Administración técnica](../../../home-qa/v3-studio.png) |
| Adaptación ambiental | [Campaña](../../../home-qa/v3-entrenamiento.png) · [Perfiles](../../../home-qa/v3-clustering.png) · [Caracterización](../../../home-qa/v3-fisicoquimica.png) |
| Historial | [Archivo](../../../home-qa/v3-historial.png) |
| Alertas | [Eventos y umbrales](../../../home-qa/v3-anomalias.png) |
| Configuración | [Servicios](../../../home-qa/v3-configuracion.png) · [Dispositivos](../../../home-qa/v3-dispositivo.png) |

## Reagrupación en cinco módulos · 10/12/2026

Se revisaron las rutas y componentes de la iteración anterior, incluidos los controles del chat y Studio y la distribución del panel LoRa. Las cinco imágenes mencionadas no aparecieron entre los adjuntos accesibles. La composición siguió la dirección escrita y los recursos originales de la aplicación.

| Módulo | Vistas internas | Funciones trasladadas |
| --- | --- | --- |
| Inicio | Resumen | Estado, OD de equilibrio, estimado y medido, lecturas y accesos |
| Monitoreo | Tiempo real, Evolución temporal, Historial | Series de seguimiento, históricos, sesiones, datasets y exportaciones |
| Modelos | Modelo físico, Machine Learning, Adaptación ambiental, Validación científica | Comparación de modelos, perfiles, caracterización y campañas bajo sus vistas internas |
| Red LoRa | Estado de red, Rendimiento, Pruebas de alcance | Diagrama y estado, gráficas y métricas, registros experimentales |
| Agente Yaku | Conversación, Yaku Studio | Chat y administración física en vistas independientes |
| Barra superior | Campana, engranaje | Alertas y Configuración, con sus rutas secundarias |

Se quitaron las entradas principales duplicadas y el acceso repetido a Studio en el panel conversacional. Las rutas anteriores siguen abriendo sus vistas y activan el módulo correspondiente. Las pestañas desmontan el contenido detallado que queda fuera de la vista. Se conservaron los servicios y las fuentes de medición. Las pruebas de alcance continúan guardándose por navegador. Los colores de estado se aplican a condiciones verificadas y se conserva el rostro original.

Archivos: `src/Workspace.jsx` define agrupaciones y navegación; `src/main.jsx` conecta rutas, campana y engranaje; `src/HomeDashboard.jsx` separa tiempo real de evolución; `src/HomeObservatory.jsx` separa las tres vistas LoRa; `src/AgentPanel.jsx` ajusta el encabezado y elimina el acceso duplicado; `src/module-navigation.css` contiene la composición y paleta responsive.

**Capturas reales de escritorio, 1440 × 900**

| Página | Claro | Oscuro |
| --- | --- | --- |
| Inicio | [Claro](../../../home-qa/v4-resumen-claro.png) | [Oscuro](../../../home-qa/v4-resumen-oscuro.png) |
| Monitoreo | [Claro](../../../home-qa/v4-iot-claro.png) | [Oscuro](../../../home-qa/v4-iot-oscuro.png) |
| Modelos | [Claro](../../../home-qa/v4-modelos-claro.png) | [Oscuro](../../../home-qa/v4-modelos-oscuro.png) |
| Red LoRa | [Claro](../../../home-qa/v4-lora-claro.png) | [Oscuro](../../../home-qa/v4-lora-oscuro.png) |
| Agente Yaku | [Claro](../../../home-qa/v4-agente-claro.png) | [Oscuro](../../../home-qa/v4-agente-oscuro.png) |

También se capturaron el [Agente Yaku en móvil](../../../home-qa/v4-agente-movil.png) y el [rendimiento LoRa con datos históricos](../../../home-qa/v4-lora-rendimiento.png).

## Refinamiento V4

Se conserva la matriz de cinco módulos. Análisis de OD prioriza la diferencia entre modelo operativo, recomendación y escenario exploratorio. Telemetría concentra estado y rendimiento LoRa en una sola vista. Las referencias ambientales de Monitoreo quedan desplegables bajo la adquisición. La barra lateral de Yaku incluye OD estimado con fecha y procedencia, estados independientes y consultas sugeridas.

**Archivos principales.** `src/Workspace.jsx`, `src/main.jsx`, `src/HomeDashboard.jsx`, `src/HomeObservatory.jsx`, `src/AdaptivePanels.jsx`, `src/LaboratoryValidation.jsx`, `src/ObservationArchive.jsx`, `src/AgentPanel.jsx`, `src/observatory-refinement.css`, `server/home-observations.js`, `server/index.js`, `server/radio-observations.js` y `server/radio-observations.test.js`. La migración y la trazabilidad se documentan en [Inicio del observatorio](INICIO_OBSERVATORIO.md).

| Vista | Claro | Oscuro |
| --- | --- | --- |
| Inicio | [Claro](../../../home-qa/v5-resumen-claro.png) | [Oscuro](../../../home-qa/v5-resumen-oscuro.png) |
| Monitoreo | [Claro](../../../home-qa/v5-iot-claro.png) | [Oscuro](../../../home-qa/v5-iot-oscuro.png) |
| Análisis de OD | [Claro](../../../home-qa/v5-modelos-claro.png) | [Oscuro](../../../home-qa/v5-modelos-oscuro.png) |
| Validación científica | [Claro](../../../home-qa/v5-validacion-claro.png) | [Oscuro](../../../home-qa/v5-validacion-oscuro.png) |
| Telemetría LoRa | [Claro](../../../home-qa/v5-lora-claro.png) | [Oscuro](../../../home-qa/v5-lora-oscuro.png) |
| Pruebas de alcance | [Claro](../../../home-qa/v5-lora-alcance-claro.png) | [Oscuro](../../../home-qa/v5-lora-alcance-oscuro.png) |
| Agente Yaku | [Claro](../../../home-qa/v5-agente-claro.png) | [Oscuro](../../../home-qa/v5-agente-oscuro.png) |

[Agente Yaku en 390 px](../../../home-qa/v5-agente-movil.png)

## Rediseño de Monitoreo e Historial · 10/12/2026

- Tiempo real reúne cuatro selectores de sensores, navegación con flechas y teclado, una gráfica por variable y estadísticas de la ventana. Si la sesión carece de lecturas, identifica la serie como archivo. El intervalo medio se calcula solo en la sesión. El OD estimado conserva su fecha. Los voltajes quedaron en Configuración → Dispositivos.
- Evolución temporal comparte la gráfica. Incluye rangos, salto al último intervalo con datos, comparación descriptiva de las dos mitades del intervalo elegido, banda avanzada media ±2 desviaciones estándar, SVG y CSV de la serie mostrada.
- Registros tiene columnas configurables, selección por filas, búsqueda, filtros de fecha, orden, paginación de 10/25/50 y tabla desplazable. El detalle se abre en un diálogo. El CSV de selección, el CSV cargado y el CSV completo tienen acciones independientes. El endpoint autenticado de descarga completa recorre el archivo persistente sin el muestreo de pantalla.
- Sesiones muestra objetivo, recuentos, última adquisición, estado y tiempos. Los relojes se registran por transición de estado con una migración aditiva. Las sesiones anteriores sin marcas suficientes muestran duración activa desconocida. La demostración quedó en Herramientas avanzadas.
- Datasets reúne referencias NOAA, dos fuentes de laboratorio del repositorio, CSV importados y sesiones IoT con registros guardados. La importación previsualiza antes de guardar, señala líneas incompatibles, identifica encabezados con unidades reconocibles y conserva el original. El límite de 256 kB se aplica en el procesador CSV y el cuerpo JSON tiene su propio límite autenticado de 2 MB. La ruta anterior `#transferencias` abre la biblioteca.
- Archivos principales: `src/main.jsx`, `src/Workspace.jsx`, `src/HomeDashboard.jsx`, `src/HomeObservatory.jsx`, `src/ObservationArchive.jsx`, `src/CollectionPanel.jsx`, `src/Datasets.jsx`, `src/Guidance.jsx`, `src/monitoring.css`, `server/home-observations.js`, `server/collection.js`, `server/environment.js`, `server/index.js`, `ml/datasets.py` y `ml/worker.py`.

### Verificación

Compilación y 63 pruebas Node aprobadas. Edge verificó las cinco vistas a 1366 × 768 y 1920 × 1080 en los dos temas, y a 390 px de ancho. Se verificaron navegación, cambio de variable, gráfica histórica, diálogo individual, biblioteca, validación de CSV y exportación completa con datos de una copia de 3021 observaciones. La sesión sin Receiver se mostró como archivada. Una base de prueba separada verificó el estado sin datos, recepción simulada, sesión, pausa, reanudación, finalización, exportaciones y persistencia después de reiniciar. Un CSV de 900 filas y más de 12 kB se recuperó idéntico al original. Quedó pendiente la verificación de adquisición física.

La vista previa usa 3027 y una copia del histórico. Antes de usar las nuevas rutas de importación y exportación con la base habitual se debe iniciar el backend actualizado allí. No se mezcló la adquisición simulada con las capturas del histórico.

| Vista | 1920 claro | 1920 oscuro | 1366 claro | 1366 oscuro |
| --- | --- | --- | --- | --- |
| Tiempo real | [Claro](../../../home-qa/v6-iot-claro-1920.png) | [Oscuro](../../../home-qa/v6-iot-oscuro-1920.png) | [Claro](../../../home-qa/v6-iot-claro-1366.png) | [Oscuro](../../../home-qa/v6-iot-oscuro-1366.png) |
| Evolución temporal | [Claro](../../../home-qa/v6-evolucion-claro-1920.png) | [Oscuro](../../../home-qa/v6-evolucion-oscuro-1920.png) | [Claro](../../../home-qa/v6-evolucion-claro-1366.png) | [Oscuro](../../../home-qa/v6-evolucion-oscuro-1366.png) |
| Registros | [Claro](../../../home-qa/v6-historial-claro-1920.png) | [Oscuro](../../../home-qa/v6-historial-oscuro-1920.png) | [Claro](../../../home-qa/v6-historial-claro-1366.png) | [Oscuro](../../../home-qa/v6-historial-oscuro-1366.png) |
| Sesiones | [Claro](../../../home-qa/v6-sesiones-claro-1920.png) | [Oscuro](../../../home-qa/v6-sesiones-oscuro-1920.png) | [Claro](../../../home-qa/v6-sesiones-claro-1366.png) | [Oscuro](../../../home-qa/v6-sesiones-oscuro-1366.png) |
| Datasets | [Claro](../../../home-qa/v6-datasets-claro-1920.png) | [Oscuro](../../../home-qa/v6-datasets-oscuro-1920.png) | [Claro](../../../home-qa/v6-datasets-claro-1366.png) | [Oscuro](../../../home-qa/v6-datasets-oscuro-1366.png) |
