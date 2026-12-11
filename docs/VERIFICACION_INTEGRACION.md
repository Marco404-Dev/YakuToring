# Verificación de integración

Trabajo en la rama `integracion/laboratorio-fisica-agente` de `Marco404-Dev/YakuToring`. La preparación inicial partió de `13927045a4ddeaeee7386bf8d0190c2b18c69d3c` y se integró después sobre main `99e5ec23973daab8e2853af3d4801d6c203ea334`, conservando sus cambios recientes. Una rama y su PR no equivalen a un despliegue de los enlaces públicos.

## Comprobaciones técnicas

- Las exportaciones nativas CBM de v3 y v3 calibrado conservan sus hashes originales y 2020 árboles. Se comprobó equivalencia frente a las funciones originales joblib para las 18 filas y ambos modos, tolerancia absoluta 1e-10.
- El backend recibe cuatro sensores, rechaza faltantes e inválidos y no utiliza OD Hach, códigos o tiempos para inferencia local. v3 calibrado queda seleccionado en laboratorio, v3 como alternativa. Los artefactos Florida y demo no se sustituyen.
- Las métricas de los procedimientos reservados se recalculan por separado sobre las mismas 18 etiquetas. El archivo de equivalencia del modelo final no se usa para afirmar precisión.
- El puente real Node→Python comprobó tanto la versión histórica V5/V12 como el modo laboratorio y su selección calibrada. La regresión existente se ejecuta con scikit-learn 1.7.2, versión exigida por el repositorio; no se desactivan sus controles para cargar el candidato histórico con otra versión.
- El agente cuenta con pruebas de protocolo mediante respuestas Ollama simuladas: herramientas autorizadas, argumentos, límites de pasos, traza, fallo explícito y servidor restringido a loopback. Estas pruebas no evalúan la calidad del modelo de lenguaje.
- La comparación física reproduce 25→30 °C, 35 g/kg y 1013,25 hPa: 6,772116→6,236598 mg/L y −7,907687 %. Se rechazan condiciones incompletas o fuera del dominio.

La revisión inicial aprobó 49 pruebas Node y 37 Python. Tras integrar main y corregir el reporte numérico: **50 pruebas Node, sin omisiones; 39 pruebas Python; compilación Vite aprobada**. Incluyen los dos modos del puente real Node→Python y compatibilidad con el UPCH V3 reciente, distinto del modelo de las 18 hojas. Los logs de trabajo permanecen en `.local`, excluidos de Git.

## Prueba real del agente · 03/12/2026

Qwen3.5 4B se ejecutó localmente con digest `d8b0f5e9760cd1682034f292d7ef72ec46f432149be0df7574bf2d6e92e38c04`. Cinco consultas completaron la integración:

- Comparación física: 6,772→6,237 mg/L, Δ −0,536 mg/L y −7,908 %, con condiciones y simulación explícitas.
- CatBoost v3 calibrado real: 7,832164 mg/L para la entrada declarada de archivo; reporte visible a tres decimales.
- Registro vacío: informa que no hay lecturas, sin inventarlas.
- Evidencia: consulta MAE, RMSE y máximo de los dos modelos y conserva los límites de las 18 filas.
- Interpretación general: no equipara equilibrio con salud o consumo real de oxígeno.

La primera prueba encontró una redacción numérica incorrecta del LLM pese a obtener equilibrios correctos. Se corrigió componiendo el reporte cuantitativo a partir de herramientas deterministas; una prueba de regresión comprueba que un borrador de −0,011 % se sustituye por el cambio calculado −7,908 %. Las respuestas generales siguen siendo generadas y pueden equivocarse. La traza final está en [evidencia del agente](evidencia_agente_local.json); el comando reproducible es `node scripts/probar-agente-local.mjs`. Esto comprueba funcionamiento de integración, no precisión de OD ni fiabilidad universal del LLM.

## Revisión de interfaz

Se inició una instancia de revisión aislada en `127.0.0.1:3013`, con base SQLite y usuario temporal propios, sin conectar hardware ni enviar mensajes. Se comprobó en el navegador:

- Inicio de sesión protegido.
- Panel de laboratorio con v3 calibrado seleccionado y advertencias de evidencia visibles.
- Inferencia real de ejemplo: 23,69 °C, pH 5,2, EC anotada 1,887 mS/cm y 999 hPa → 7,832164 mg/L en el modelo final calibrado. Es demostración de ejecución, no predicción reservada nueva.
- Escenario físico simulado con las cuatro tarjetas (referencia, condición, Δ mg/L y Δ %) e interpretación condicional visible.

El formulario y el flujo Hach existentes se conservan sin cambios, conforme a la aclaración posterior del usuario. El sustento de laboratorio queda documentado sin exigir una nueva medición o un procedimiento nuevo con el instrumento.

## Preparación del agente y límites pendientes

Se preparó Qwen3.5 4B con Ollama local; el manifiesto instalado ocupa 3.324.173.934 bytes. El runtime se obtuvo del ZIP oficial v0.40.19 mediante rangos HTTPS para extraer únicamente CPU/Vulkan, sin las librerías CUDA que este equipo no utiliza. Se verificó el CRC de las entradas extraídas y se registraron hashes locales por componente; **no se afirma haber verificado el SHA256 del ZIP completo en esta preparación parcial**. El instalador reproducible del repositorio sí comprueba el ZIP completo si necesita instalar el runtime desde cero.

Ollama detectó Radeon RX 6600 XT con 8 GiB de VRAM por Vulkan. En la ejecución final las consultas tardaron aproximadamente entre 2 y 16 segundos en este equipo; no es una garantía de latencia. No se han actualizado controladores del usuario.

La cadena física de sensores/ESP32/LoRa, el costo, la autonomía, la precisión de campo y las clasificaciones de salud no se validan con estas pruebas de software. La evidencia predictiva sigue siendo exploratoria de laboratorio.

## Publicación

El usuario pidió usar LightningMat y entregar una rama con pull request, conservando ambas conexiones. El 03/12/2026 se verificó explícitamente `LightningMat` con el selector de cuenta del conector, con permiso de escritura en este repositorio. Se publicó el [PR #7](https://github.com/Marco404-Dev/YakuToring/pull/7) con esa cuenta y se verificó su autoría. Continúa abierto, sin fusionar ni modificar main. Se debe revisar el solapamiento con el PR #3 anterior antes de fusionar ambos.

## Acceso local · 03/12/2026

El acceso específico de este PC, `ABRIR_YAKUTORING_LOCAL.cmd`, permanece fuera del repositorio y abre la instancia local preparada en `127.0.0.1:3013`; no es el agente serial Heltec existente. Se comprobó inicio autenticado, `healthz: ok`, disponibilidad de Qwen y una inferencia real de v3 calibrado de 7,832164104507101 mg/L. Las credenciales y los registros privados permanecen en `.local`, fuera de Git.

La web pública Vercel devolvió HTTP 200 y Render respondió `status: ok`. Esto verifica disponibilidad del despliegue existente; las nuevas funciones del PR no se dan por desplegadas. [Instrucciones de uso](COMO_ABRIR_Y_COMPROBAR.md).

## Revisión del agente y compatibilidad · 03/12/2026

Esta ronda conserva los artefactos y los flujos anteriores. Los cambios de ejecución se concentran en `server/research-agent.js`, su panel y un ajuste de tres líneas en `HomeDashboard.jsx`, necesario para respetar la selección confirmada de laboratorio. No cambia el entrenamiento, las métricas, el flujo Hach, autenticación, serial/LoRa, colección, ni el enrutamiento previo del backend.

Se reprodujeron tres fallos antes de corregirlos: pérdida de un cálculo válido ante una interrupción posterior de Ollama; rechazo de un borrador final vacío pese a tener resultados; y reporte sin entradas, avisos específicos de rango o errores parciales. Ahora se conservan resultados verificados, se muestra una consulta incompleta de forma explícita y el plazo total cubre también las herramientas. Las llamadas inválidas se rechazan antes de ejecutar funciones.

También se reprodujo que Inicio podía mostrar una sugerencia UPCH de 6,30 mg/L sobre la salida de laboratorio de 7,83 mg/L en un fixture simulado. El ajuste prioriza el resultado del monitor Hach cuando ese entorno está configurado, conserva la selección manual y el orden previo en manglar, y reconoce el aviso «fuera del rango local». La prueba renderiza el componente real y comprueba los tres comportamientos.

Comprobaciones finales:

- **61 pruebas Node aprobadas, sin omisiones**, incluidas 16 del agente y el caso de prioridad de Inicio; **39 Python aprobadas**. Compilación Vite correcta.
- **Ocho consultas reales Qwen/CatBoost** completadas: comparación física, estimación, registro vacío, evidencia, alcance ecológico, salinidad faltante, sensores faltantes y extrapolación simulada. Traza en [evidencia ampliada](evidencia_agente_revision_20261203.json).
- **Prueba HTTP existente aprobada:** acceso, sesión, CSRF, archivos privados, polling y validaciones. Sin abrir COM, registrar muestras ni enviar mensajes.
- **Interfaz en instancia aislada:** acceso con fixture de prueba; botones del agente, consulta real y traza; laboratorio 7,832 mg/L y comparación -0,536 mg/L / -7,908 %. Se amplió solo el área de consulta del agente tras detectar que quedaba estrecha. Sin errores de consola observados. La instancia aislada se detuvo al terminar.
- La instancia de uso local `127.0.0.1:3013` se dejó con la compilación y el agente actualizados. Los archivos personales de exposición permanecen fuera del repositorio.

Las pruebas de fallos y selección usan respuestas controladas o fixtures simulados; las ocho consultas adicionales usan Ollama real. Ninguna de estas comprobaciones es una validación independiente de precisión ni acredita sensores, alcance LoRa o despliegue en campo. No se fusiona main ni se despliega producción en esta ronda.

## Diseño del agente con robot · 03/12/2026

El rediseño se limita a `src/AgentPanel.jsx`, un componente SVG `AgentRobot.jsx` y estilos propios `agent.css`. Incluye robot animado según estado real, cuatro accesos de consulta, área de escritura, respuesta con énfasis de texto sin HTML arbitrario, copia al portapapeles y trazas desplegables. No se modificaron backend, modelos, autenticación ni las pantallas anteriores.

Se aprobó la compilación Vite y se repitieron las **61 pruebas Node sin omisiones**. Se revisaron 1280 px de escritorio, 390 px de móvil y el ancho habitual del panel, sin desbordamiento horizontal del documento. Se comprobó el tema oscuro y se restauró el tema original; las animaciones tienen una alternativa CSS de movimiento reducido. Una consulta real desde la interfaz reprodujo -0,536 mg/L y -7,908 %, con estado de consulta, resultado y traza visibles. La copia de respuesta se verificó contra el texto calculado. No se observaron errores en la consola del navegador. La sesión local existente se conserva y no fue necesario reiniciar el backend.

## Navegación simplificada · 03/12/2026

El agente pasa al menú principal como **Agente IA**, con acceso directo desde cualquier módulo. La sección **Modelos** conserva cinco rutas con nombres breves: Catálogo, Oxígeno, Perfiles, Física del agua y Validación. Las pestañas pueden distribuirse en varias filas y ya no usan desplazamiento horizontal. Los títulos completos de cada pantalla y sus funciones se conservan; la página del agente no repite la barra de modelos.

Compilación Vite aprobada. En el ancho habitual del panel se comprobaron las cinco pestañas y el acceso al agente. A 390 px, el agente quedó visible en el menú principal (entre x=210 y x=274); las cinco pestañas ocuparon un contenedor de 347 px, sin desbordamiento horizontal. Se comprobó el enlace del menú hasta el robot en estado listo y se restauró el tamaño original del navegador. No hay cambios en backend, modelos ni métricas.

## Identidad de observatorio · 03/12/2026

Se añade `src/observatorio.css` y se sustituye el signo genérico de la marca por un SVG de cauces y raíces. Títulos editoriales, cifras instrumentales, superficies sobrias y sensores agrupados conservan la paleta verde. Ver [criterios y comprobaciones](IDENTIDAD_VISUAL.md). Compilación, navegación, menú compacto, formularios, ejemplo físico, modo oscuro y tamaños de 1280/390/320 px revisados. No se añaden dependencias ni servicios externos; backend y modelos no se modifican.

## Profundidad visual con referencias · 03/12/2026

La revisión 2 sustituye el tratamiento editorial plano por un marco oscuro con área de trabajo elevada, tres niveles de superficie, sombras suaves y fotografía contextual en Inicio/Modelos. Referencias visuales de Linear y ThingsBoard, enlaces, crédito de la imagen local y comprobaciones en [IDENTIDAD_VISUAL.md](IDENTIDAD_VISUAL.md). Compilación aprobada; 1280/390/320 px, tema oscuro y ejemplo físico revisados. Backend, modelos y datos sin cambios.

## Referencia Chloris elegida por el usuario · 03/12/2026

Se incorpora `HabitatHero.jsx`, una ilustración propia de manglar optimizada en WebP con transparencia y una navegación superior. La portada usa titulares serif, retícula fina y anotaciones conceptuales; las herramientas conservan sus funciones. Ver [identidad y comprobaciones](IDENTIDAD_VISUAL.md). Compilación Vite aprobada (59 módulos), revisión 1280/390/320 px, menú, agente, modo oscuro y ejemplo físico comprobados. Sin cambios en backend, modelos o datos.
