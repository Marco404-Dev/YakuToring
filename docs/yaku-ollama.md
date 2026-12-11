# Conversación local con Ollama

Yaku reconoce voz con Faster Whisper en CPU y genera la respuesta en Ollama por la interfaz local `127.0.0.1:11434`. Piper convierte la respuesta a PCM para el ESP32. El micrófono permanece cerrado durante cada reproducción. El contexto de la conversación se guarda en RAM y se elimina al despedirse o al vencer la espera de seguimiento.

## Iniciar en Windows

Desde PowerShell, con el Monitor Serie cerrado:

```powershell
. .\.venv\Scripts\Activate.ps1
py python/yaku_listen.py --port COM8
```

Di **«Hola»** o **«Hola Yaku»**. Después de **«Sí, te escucho»** espera a que vuelva **Escuchando**. Pregunta «¿Qué es el oxígeno disuelto?» y, después de la respuesta, «¿Y cómo se mide?». Yaku debe conservar el tema en el segundo turno. Di «Gracias Yaku», «Hasta luego» o «Eso es todo» para cerrar la conversación. Si no hablas durante el plazo configurable, vuelve a **En reposo** y limpia el historial.

La frase completa y la pregunta también pueden pronunciarse juntas. Yaku conserva el resto del segmento, responde con la confirmación verbal y luego procesa la pregunta. La activación breve «Hola» se exige como saludo independiente para reducir disparos en una conversación de fondo. La activación sigue siendo provisional y depende de la transcripción de Whisper.

En los ensayos sintéticos se detectaron «¡Hola!» y «Hola Yaku». Un «Hola» breve y plano se transcribió mal. Si el saludo corto falla, usa «Hola Yaku» y espera la confirmación.

```powershell
py python/yaku_listen.py --port COM8 --llm-model qwen2.5:3b --history-turns 4 --wait-seconds 9 --keep-alive 10m
py python/yaku_listen.py --port COM8 --predefined
```

`--llm-model` también se puede configurar con `$env:YAKU_LLM_MODEL`. El modelo se mantiene cargado diez minutos tras el último uso por defecto. Si Ollama no responde, comprueba el servicio y los modelos con los comandos siguientes. El modo predefinido mantiene la activación, la confirmación y los turnos sin Ollama.

```powershell
$ollama = 'ollama.exe'
& $ollama list
# En otra terminal, solo si el servicio no está activo:
& $ollama serve
```

La terminal mide STT, tiempo hasta el primer token, respuesta completa, síntesis, transferencia y reproducción. Se usa streaming de texto en la API y se agrupa la voz en un solo clip de hasta diez segundos para evitar pausas entre transacciones del amplificador. Si la síntesis supera ese límite, el programa muestra el texto completo y anuncia qué versión abreviada leerá.

El contrato `EnvironmentalData` reserva consultas actuales, históricas y de alertas. Su tipo `Measurement` identifica origen de sensor, ML o equilibrio físico. Las futuras comparaciones, tendencias y recomendaciones podrán derivarse de esos registros con procedencia. El contrato aún no tiene una fuente conectada, y el modelo recibe esa restricción en el mensaje de sistema. [API de chat de Ollama](https://docs.ollama.com/api/chat)

## Comparación en esta laptop

Equipo comprobado: i7-13620H de 10 núcleos y 16 hilos, 15,7 GiB de RAM y RTX 4050 Laptop de 6141 MiB de VRAM. Ollama 0.40.21. Se usaron el mismo prompt, un contexto de 2048 tokens y tres preguntas en español sobre oxígeno disuelto. Cada modelo se descargó de memoria al terminar su comparación. Los seguimientos se midieron con el modelo cargado.

| Modelo | Primer turno, en frío | Seguimientos | VRAM informada |
|---|---:|---:|---:|
| Qwen 2.5 3B | 4,07 s | 0,30–0,31 s | 1,94 GiB |
| **Qwen 2.5 7B** | **7,94 s** | **1,19–1,30 s** | **3,94 GiB** |
| Qwen 2.5 14B | 20,55 s | 5,77–5,98 s | 3,84 GiB |
| Llama 3.2 3B | 6,60 s | 0,75–0,94 s | 2,16 GiB |
| Gemma 3 4B | 7,10 s | 0,55–0,60 s | 2,68 GiB |

Qwen 7B dio una definición clara, mantuvo el tema y usó mg/L al explicar la medición. Qwen 3B fue más rápido y menos preciso en la definición. Gemma 4B fue ágil en el seguimiento y habló de presión parcial sin explicar la conversión. Llama 3B introdujo una explicación de sensores poco fiable. Qwen 14B usó unos 8,93 GiB de memoria residente total y relegó parte del trabajo a CPU. Las cinco respuestas a la pregunta por un valor actual reconocieron que carecían de la medición. La muestra es pequeña y no establece la calidad general de un modelo.

Qwen 7B informó unos 4,68 GiB de memoria residente total, de los cuales 3,94 GiB estaban en GPU. El primer token caliente llegó en 0,13–0,18 s. Whisper usa CPU y el flujo detiene la captura antes de generar, para limitar la competencia por recursos. Un ensayo Piper produjo 7,38 s de audio en 0,22 s. Sus dos frases estuvieron listas por separado en 0,10 y 0,21 s. Se conservó un solo envío audible para evitar los cortes entre operaciones I2S. El ensayo de frases midió síntesis sin comparar acústicamente la reproducción progresiva.

```powershell
py python/benchmark_ollama.py --output ollama-benchmark.json
```
