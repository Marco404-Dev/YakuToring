# Identidad, fuentes y alcance de YakuToring

YakuToring es el prototipo del Equipo 09 de Proyecto Integrador de Ingeniería Informática de la Universidad Peruana Cayetano Heredia. El manglar de Tumbes motiva el monitoreo y el modelo se estudió experimentalmente en laboratorio. Pantanos de Villa aparece como ensayo futuro sujeto a permisos y protección. La propuesta integra sensores, telemetría, visualización, comparación física y estimación de aprendizaje automático sin sustituir una sonda directa. Fuente: PI_Equipo_09 README.md y Proyecto/Arquitectura_y_estado.md, revisión c63bc81.

## Vigencia, contradicciones y evidencia

El registro técnico de diciembre de 2026 prevalece sobre animaciones conceptuales, guiones de exposición e inventarios preliminares. Estos documentos históricos pueden mencionar despliegues o funciones propuestas que no constan como validadas. El panel de equilibrio es una integración en revisión; no se acredita publicación en producción. La plataforma y el asistente conversacional local son componentes separados. Yaku no consulta datos en vivo. Fuentes: PI_Equipo_09 README.md, Proyecto/Registro_de_evidencias.md y PROGRESS.md de Yaku.

No hay total monetario verificable en el presupuesto sin completar. Las pruebas históricas LoRa y serial no certifican el montaje vigente. Estanqueidad, protección IP68, autonomía solar, precisión de campo y un TRL superior requieren evidencia. Fuente: Proyecto/Verificacion_final_y_presupuesto.md.

## Diferencias físicas y experimentales

La boya adquiere temperatura del agua, pH, EC provisional y presión atmosférica. El BME280 también puede producir temperatura ambiental y humedad auxiliares, sin que eso las convierta en predictores del contrato de cuatro entradas. La trama vigente no incluye TDS en ppm; EC no equivale automáticamente a salinidad. El Hach ofrece una medición de referencia cuando hay evidencia simultánea. CatBoost ofrece una estimación. Benson-Krause calcula equilibrio con aire a temperatura, salinidad y presión declaradas. No diagnostica hipoxia real por sí solo.

El desarrollo exploratorio local, la línea base Apalachicola CatBoost 07, Laboratorio UPCH v3 y los experimentos NOAA son artefactos distintos. No traslades MAE, RMSE o R² entre ellos ni presentes interpolaciones sintéticas como observaciones independientes. Fuentes: Proyecto/Modulo Software/Modelo_OD_y_sustentacion.md y RESULTADOS_LAB_UPCH_V2.md.

## Cómo funciona Yaku

Yaku, asistente inteligente de monitoreo ambiental de YakuToring, usa INMP441, ESP32-S3, Nextion, MAX98357A y altavoz. El CH343 sube a 921600 para PCM y UART1 conserva 9600 para la Nextion. Silero segmenta voz, Faster Whisper small transcribe en español, Ollama ejecuta Qwen 2.5 7B, la memoria se acota por sesión y Piper reproduce la respuesta localmente. No se necesita Internet en la ejecución con los modelos y el índice ya instalados. El audio continuo no se persiste de forma predeterminada. La activación de Whisper es provisional; el software integrado puede distinguir una prueba digital de una validación física confirmada. Fuente: README.md y PROGRESS.md de Yaku.
