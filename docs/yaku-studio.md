# Yaku Studio

Abre **Abrir Yaku Studio** en el icono de la bandeja o visita http://127.0.0.1:8765/. El acceso directo de escritorio existente de Yaku inicia la bandeja. La opción **Iniciar con Windows** se encuentra en Configuración. La aplicación sirve el panel exclusivamente en 127.0.0.1.

## Uso

- **Inicio y dispositivo** muestran el puerto, el agente, el firmware, el heartbeat habilitado y el último identificador visual confirmado. El rostro recorre localmente los fotogramas de ese identificador a partir del catálogo existente. Los cambios de fotograma se estiman a partir del temporizador del HMI.
- **Conversación** comparte el contexto del agente entre voz y texto. La página conserva sus mensajes en memoria de la pestaña. Las órdenes y respuestas de IPC tienen una ventana temporal y las respuestas se borran al leerlas. Puedes cancelar una generación de Ollama antes de que se envíe el audio. La cancelación no detiene una respuesta PCM ya almacenada en el ESP32.
- **Voz y audio** controla sensibilidad, frases compatibles, motores de voz, volúmenes y salida Windows. El modo dual reutiliza el mismo PCM. La compensación manual se aplica a la voz. El desfase acústico entre parlantes requiere medir ambos con un micrófono externo. El modo solo laptop usa la expresión de habla del panel. La abertura de boca depende del audio físico y no replica la amplitud de la laptop.
- **Animaciones** utiliza el manifiesto de los 71 identificadores y los PNG existentes. Puedes probarlos en el navegador, enviarlos por tiempo limitado o mantener un estado manual durante el reposo hasta elegir Automático. Las operaciones activas de conversación o música tienen prioridad sobre caras manuales. El rostro del panel web indica cuándo está en previsualización.
- **Música** reproduce WAV o MP3, permite importar archivos de hasta 32 MB, editar listas, avanzar, pausar, continuar, repetir y detener. Durante un villancico físico se consulta el identificador de Nextion periódicamente. La animación navideña usa la secuencia ya instalada de 20, 10, 10 y 5 segundos. Los tiempos y el orden del ciclo se conservan en el controlador actual.
- **Personalidad, Automatización e IA** comparten preferencias con la bandeja. Se pueden guardar perfiles, filtrar actividades, cambiar su frecuencia y configurar el intervalo de reposo. Cambiar el modelo o los parámetros de generación requiere reiniciar el agente. El servidor muestra los modelos locales detectados y los tiempos informados por el agente.
- **Diagnóstico** muestra eventos con búsqueda, exportación y pruebas de micrófono, pantalla y comunicación. Se mide el RMS de los bloques reales del INMP441. Los errores del dispositivo de audio se informan en la telemetría.

Para instalar las dependencias en PowerShell, desde el proyecto:

```powershell
. .\.venv\Scripts\Activate.ps1
py -m pip install -r python/requirements-voice.txt
py python/yaku_desktop.py
```

## Integración

El servidor HTTP y la bandeja se ejecutan juntos. El navegador consulta el estado local cada 800 ms y las respuestas se asocian a un identificador de solicitud. Los comandos pasan por una bandeja de entrada limitada y solo los consume el agente. Las órdenes musicales usan el mecanismo existente para poder interrumpir el flujo de PCM sin competir por COM. Los cambios confirmados se publican con el PID del agente. La preferencia de reconexión usa la identidad USB persistente del CH343.

Las solicitudes comprueban Host y Origin, y los cambios exigen una cabecera específica. La publicación web admite archivos estáticos enumerados, los cuadros numerados del catálogo y rutas de API conocidas. La importación se valida con el decodificador local antes de renombrar el archivo. El servidor no habilita CORS.

## Alcance pendiente

La autonomía admite un intervalo horario diario y una probabilidad global. Quedan pendientes las reglas por calendario o por actividad, los cambios programados de perfil, el micrófono de laptop, los ajustes adicionales de Whisper, la edición de la secuencia navideña en ejecución y la medición del desfase acústico. La sincronización web reproduce el estado confirmado y estima los fotogramas intermedios. La orden de cancelar detiene una generación de texto en curso, mientras que el audio de voz ya enviado al búfer del ESP32 termina normalmente.

Las pruebas físicas de escucha simultánea, pausa por toque, «Hola Yaku» y desconexión con la pestaña abierta requieren observación directa. Los registros de API y serie prueban los envíos, las confirmaciones y la recuperación del agente, y se mantienen separados de esas observaciones.

### Historial unificado

Conversación combina los turnos del INMP441, el chat web, la activación táctil y los mensajes de Yaku. El agente publica un identificador y una hora por entrada. En las respuestas habladas, se muestra la versión enviada a reproducción, incluida cualquier abreviación necesaria para el límite del ESP32. **Escuchar** usa la salida configurada y no añade otra entrada.

El historial local muestra hasta 100 eventos de los últimos 30 minutos del mismo proceso. Cerrar la pestaña conserva la vista recuperable. **Nueva conversación** limpia el historial y la memoria. El diagnóstico de descartes durante el reposo se puede activar por separado. La onda muestra 32 picos derivados del último bloque real del INMP441 y se oculta al quedar sin muestras recientes. El historial no guarda PCM ni grabaciones.
