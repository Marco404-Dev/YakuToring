# Yaku especializado

## Abrir en Windows

Usa el acceso directo **Yaku** en el escritorio. Abre la aplicación de bandeja con el intérprete `pythonw.exe` de `.venv`. Detecta el CH343, comprueba Ollama, prepara Qwen, Whisper, Silero, Piper y el índice local, y anuncia «Sistema listo. Soy Yaku y estoy aquí para ayudarte». La bandeja permite detener, reiniciar, silenciar el micrófono, ajustar el volumen, consultar el estado, actualizar la base, abrir registros y salir. El mutex evita instancias duplicadas de la bandeja. Los registros operativos excluyen el audio y las transcripciones.

El botón táctil y el inicio manual mediante botón se cancelaron por indicación del usuario. La activación sigue siendo por voz, y el acceso directo abre el proceso. El HMI y el TFT originales permanecen intactos. No se habilitó el inicio automático con Windows.

## Alternativa desde PowerShell

```powershell
. .\.venv\Scripts\Activate.ps1
py python/yaku_listen.py --port COM8 --demo --announce
py python/yaku_listen.py --port COM8 --predefined
```

Para una exposición, `--demo` pide al modelo que explique el método y el alcance de la evidencia. Yaku inicia en SLEEP con detección por voz y táctil activas. Recuerda la conversación reciente mientras espera otra pregunta en IDLE y vuelve a SLEEP al despedirse o tras `--sleep-seconds` (12 segundos de forma predeterminada). Cierra la captura al hablar. Si responde con un error, revisa primero COM8 y Ollama. La bandeja vuelve a intentar el proceso después de un fallo, hasta cuatro intentos. Una desconexión durante la sesión rápida puede requerir reiniciar solo el ESP32 para recuperar 115200.

## Volumen

El volumen inicial es 100 % con ganancia 1.0 y se conserva entre sesiones cuando se ajusta mediante voz o bandeja. Yaku normaliza la amplitud activa, comprime la dinámica y limita los picos al 70 % de escala digital antes de la atenuación del ESP32. Usa `--volume 0.7` para probar el 70 % y `--gain 0.75` si necesitas menos nivel. La ganancia aceptada es de 0.5 a 2. El máximo de la interfaz respeta el límite del firmware. Los clips fijos se cachean en memoria sin ganancia aplicada y se ajustan al volumen vigente antes de reproducirlos.

Prueba «establece el volumen al setenta por ciento», «sube el volumen», «baja el volumen», «volumen máximo» y «¿cuál es tu volumen actual?». Las pruebas digitales no determinan el nivel acústico, la impedancia ni la potencia admisible del altavoz.

## Base documental

- El índice combina SQLite FTS5 por palabras con similitud de embeddings multilingües. Se eligió búsqueda exacta con NumPy para el tamaño de este corpus, sin añadir un servicio vectorial. FAISS y ChromaDB serían opciones si el índice aumenta.
- Solo se leen rutas permitidas de los dos repositorios, copias seleccionadas de la carpeta local Manglar y una nota de alcance de Yaku. La versión de Git y la fecha de cambio acompañan los fragmentos. Un CSV se representa por columnas y número de filas y no se trata como fuente en vivo.
- Los parsers admiten PDF, DOCX, PPTX, Markdown, TXT, CSV y código seleccionado. No hay OCR para páginas escaneadas. Se omiten archivos ocultos y se filtran líneas con indicios de credenciales y datos de contacto. Este filtrado complementa la lista explícita de rutas. En el modelo, los extractos están delimitados como evidencia, no instrucciones.
- Las discrepancias conocidas quedan en `knowledge/sustentacion.md`. El índice aplica precedencia documental en el prompt. No se realizó una auditoría automática exhaustiva de contradicciones. Para saber qué se recuperó en una pregunta, mira las fuentes impresas en la terminal.

```powershell
py python/yaku_knowledge.py sync --refresh
py python/yaku_knowledge.py search 'Benson-Krause y oxígeno de equilibrio'
py python/evaluate_yaku_knowledge.py
```

La actualización solo avanza las copias locales de Git y reconstruye el índice sin entrenar Qwen. Los originales quedan de solo lectura. Para recuperar el firmware anterior, abre `backups/pre-specialization/GotaController/GotaController.ino` junto con su `Audio.h` desde Arduino IDE, con la configuración ESP32-S3 N16R8 documentada. No hace falta recargar el TFT para revertir volumen o funciones de laptop.

## Evidencia y resultados de esta entrega

Se indexaron **43 documentos y 327 fragmentos** de YakuToring (`99e5ec2`), PI_Equipo_09 (`c63bc81`), los manuales y la memoria seleccionados en Manglar y las notas de alcance locales. Los 46 casos con referencia están en `knowledge/evaluacion.tsv`. En el conjunto de 38 consultas documentales, la fuente esperada apareció entre los primeros cuatro resultados en **28 con BGE-M3 híbrido**, **22 con EmbeddingGemma híbrido** y **23 con búsqueda léxica**. El registro del equipo atendió sus 8 casos. Estas cifras miden recuperación de referencias, no exactitud de 46 respuestas generadas.

BGE-M3 se usa en CPU. El lote de 38 embeddings tomó 2,89 s, frente a 1,98 s con EmbeddingGemma. En dos consultas de muestra, la recuperación tomó 2,13 s con arranque del modelo y 0,08 s con el modelo disponible; Qwen tardó 2,87 y 2,42 s en responder. Ollama informó para Qwen 4,68 GiB residentes, 3,94 GiB en VRAM. NVIDIA informó 4135 MiB de VRAM usada en total en ese momento. No se midió un pico de RAM total del proceso de voz y bandeja.

El [README de PI_Equipo_09](https://github.com/Marco404-Dev/PI_Equipo_09/blob/c63bc8198784c6b0cabc67ec6c15811cac04446a/README.md#equipo) atribuye liderazgo a Ruth, investigación a Sheila, integración a Benedict, programación y modelado a Marco e investigación a Ivana. También describe un equipo multidisciplinario. Las contribuciones mecánicas atribuibles están registradas en `knowledge/equipo.json`. Las carreras individuales y la autoría individual del asistente no se deducen de los commits.

## Pruebas que requieren observación

Abre Yaku desde el acceso directo y escucha el anuncio. Prueba la misma frase al 70 % y al 100 %, desde donde estará el público. Confirma comodidad, inteligibilidad y ausencia de distorsión. Comprueba el cierre de audio al silenciar, la reactivación por voz desde SLEEP y la recuperación tras cerrar y volver a abrir el puerto. No se midió el volumen en dB SPL.
