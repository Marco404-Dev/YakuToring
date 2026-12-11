# Resultados del póster YakuToring

## Base y control del alcance

Se utilizó `Póster YaKuToring.pdf`, el original disponible de 800 × 1200 mm. La copia cuyo nombre termina en «(1)» y la referencia gráfica adicional no estaban en los adjuntos ni en las ubicaciones consultadas. El PDF original se abrió en lectura y se conservó. El archivo final mantiene los encabezados y marcos de «5. Resultados» y «6. Conclusiones». Los contenidos antiguos de la sección 4, incluida la representación anterior del agente, conservan exactamente su aspecto por el alcance solicitado. El bloque F muestra únicamente los dos ojos de la versión actual.

Se renderizaron el original y el final con Poppler a 90 ppp. La diferencia de píxeles quedó dentro de los recuadros de Resultados y Conclusiones. La página conserva su tamaño físico y el PNG íntegro tiene una resolución de 150 ppp. El PNG de Resultados incluye el título y marco originales; el SVG editable contiene los nuevos bloques A–F.

## Fuentes de los bloques

- **A · adquisición.** `YakuToring_Mediciones_2026-11-17_Sesion001__10.38.csv` en Descargas. La copia exacta está en `assets/sesion001.csv`. Se eligió la sesión 001, la primera exportación completa de 100 registros identificada, y se verificaron los ordinales 1–100, las cuatro columnas de sensores y la ausencia de OD de referencia. También existen sesiones 002 y 005 con 100 filas cada una. Las series muestran el orden de captura y preservan los valores originales. La exportación está separada de `laboratorio_100_demo.csv` y del conjunto UPCH V1. El CSV no documenta el lugar físico, las condiciones de la muestra ni referencias instrumentales.
- **B · referencia Hach y modelos.** `ml/evidence/laboratorio/reservadas_v3.csv`, `reservadas_v3_calibrado.csv`, `resultado_v3.json` y `resultado_v3_calibrado.json` de la versión local de YakuToring. La comparación filtra `catboost_v3_primario` y `catboost_v3_calibracion_minimax_limitada` y empareja sus 18 ID. MAE 0,33998 y 0,39746 mg/L; RMSE 0,55431 y 0,56015 mg/L; máximos 1,71000 y 1,58063 mg/L; R² 0,03939 y 0,01902; tolerancia de ±1 mg/L, 16/18 y 17/18. Los 18 pares proceden de tres fotografías utilizadas durante el desarrollo. Se revisaron Random Forest como comparador histórico y el ranking V12 con 2370 observaciones evaluadas en los folds históricos de NOAA. Las métricas históricas y los perfiles ambientales se reservaron para la documentación, ya que tienen otro entorno y protocolo.
- **C · evidencia fotográfica.** Fotografías adjuntas del equipo, recibidas el 10 de diciembre de 2026. Ilustran preparación y materiales de laboratorio, toma de muestras de agua y manejo de muestras en campo. La fecha del archivo no se usa como fecha de toma. Las fotografías no se vinculan a los 100 registros de la sesión 001 ni a los 18 pares Hach sin documentación adicional.
- **D · LoRa.** Captura real local `.yaku/integration-20261209/home-qa/v5-lora-claro.png` y registro de verificación en `docs/ARQUITECTURA_NAVEGACION.md` de la plataforma. Ventana histórica del 9 de diciembre de 2026. 401 recepciones, RSSI medio −45,36 dBm (rango −68 a −39), SNR final 5 dB e intervalo medio 8,238 s. Cero saltos inferidos de secuencia en esa ventana, con pérdida de extremo a extremo por establecer. El firmware Sender/RX identifica las dos placas Heltec V4. El equipo confirmó en este chat que el enlace funcionó a 2 km. Las métricas de la ventana histórica se presentan por separado; no se dispone de un registro de RSSI, SNR o pérdidas asociado al ensayo de 2 km.
- **E · plataforma.** Recortes de Edge sobre la instancia local. Inicio corresponde a `v7-poster-inicio.png`; la serie de Monitoreo corresponde a `v6-iot-claro-1366.png`. Ambas capturas muestran observaciones archivadas.
- **F · Yaku.** Recorte de `v5-agente-claro.png` con los dos ojos implementados, etiquetado como recurso de interfaz. Se incorporó la fotografía adjunta del montaje físico de Nextion, girada en la composición para mostrar los ojos en su orientación horizontal. Hardware y ruta de voz documentados en `README.md`, `docs/yaku-autonomia.md`, `docs/yaku-listen.md` y `docs/yaku-ollama.md`. Los registros indican Faster Whisper Small, Ollama con Qwen y Piper como respaldo documentado. La captura real de la consulta web está en `assets/consulta-yaku-real.png`. Con el Receiver desconectado, el agente respondió que no tenía una lectura disponible para la pregunta; la captura comprueba el flujo de texto sin atribuirle una medición.

## Recursos faltantes

- Registro instrumental y ubicación de TX y RX para el ensayo LoRa confirmado a 2 km.
- Confirmación de si el archivo con sufijo «(1)» difiere del original disponible.

La distancia reportada es editable en el SVG. Las fotografías adjuntas están en `assets/`.

## Regeneración

Con Python, Matplotlib, NumPy, Pillow, lxml, Playwright, pypdf, Poppler, Edge y Node.js, ejecuta en orden `scripts/graficas.py`, `scripts/campana.py`, `scripts/resultados.py` y `scripts/exportar.py`. El último acepta la ruta del PDF original como argumento. Los SVG de Resultados y Conclusiones se pueden modificar directamente con Inkscape o Illustrator.
