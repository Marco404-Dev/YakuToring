# Agente local propio

YakuToring incorpora un agente con herramientas mediante la API local de Ollama. El código del agente y sus herramientas son del proyecto; el modelo de lenguaje abierto se ejecuta localmente. No se entrenó un modelo de lenguaje desde cero, no se contrata una API y no hay cobro por consulta. Sí consume disco, memoria y electricidad del equipo.

## Selección investigada

Se propone `qwen3.5:4b` para el equipo revisado (aproximadamente 16 GB RAM, Ryzen 5 3600 y Radeon RX 6600 XT). La publicación oficial ofrece herramientas y licencia Apache 2.0. En el catálogo consultado el paquete 4B ocupa unos 4 GB y el 9B unos 7,6 GB; 4B deja más margen para Windows, backend y ML. Esto es una elección práctica, no evidencia de que sea el mejor modelo para todas las tareas ni una garantía de velocidad. La aceleración real debe comprobarse en el equipo. Las capacidades publicadas no sustituyen las pruebas de YakuToring.

Fuentes: [modelo oficial Qwen](https://huggingface.co/Qwen/Qwen3.5-4B), [paquete Ollama 4B](https://ollama.com/library/qwen3.5:4b), [9B](https://ollama.com/library/qwen3.5:9b), [herramientas](https://docs.ollama.com/capabilities/tool-calling), [Windows y AMD/Vulkan](https://docs.ollama.com/windows), [hardware](https://docs.ollama.com/gpu). Consulta realizada el 01/12/2026. Los tamaños y etiquetas pueden cambiar; `.local/modelo-agente-instalado.json` registra el digest instalado.

## Preparación en Windows

Desde la raíz del repositorio:

```powershell
# Primera vez: descarga el runtime oficial fijado y el modelo (varios GB).
./scripts/iniciar-agente-local.ps1 -Instalar
# Las siguientes veces, sin descargar:
./scripts/iniciar-agente-local.ps1
```

El script verifica el SHA256 oficial del runtime Ollama v0.40.19, lo instala dentro de `.local`, guarda allí los modelos y arranca el servicio en segundo plano, limitado a `127.0.0.1:11434`. No modifica PATH ni instala un servicio de Windows. Si ya existe Ollama en PATH lo reutiliza; si ya existe un servidor en ese puerto lo consulta sin cambiar su configuración. No instales una segunda instancia para reemplazarlo. Los pesos y binarios no se suben a Git.

En `.env`:

```dotenv
YAKUTORING_AI_URL=http://127.0.0.1:11434
YAKUTORING_AI_MODEL=qwen3.5:4b
```

Inicia el backend y la web según el README. Abre **Modelos predictivos → Agente local**. El estado indica si Ollama está accesible y el modelo instalado. Un modelo descargado aún puede fallar al cargar por memoria; se muestra el error, sin respuestas o cifras inventadas. Con poca memoria libre, cierra aplicaciones prescindibles antes de probar, sin detener procesos ajenos desde el agente.

El agente local corre junto al **backend**, no dentro del navegador ni en el ESP32. Un backend alojado en Render no accede automáticamente al Ollama de tu PC. Para esta modalidad inicia YakuToring en el PC; el equipo y Ollama deben permanecer encendidos. No se abre Ollama a Internet ni se configura un túnel automáticamente. La adquisición y la inferencia CatBoost siguen funcionando con Ollama apagado.

## Herramientas disponibles

| Herramienta | Resultado |
|---|---|
| `consultar_lecturas` | Hasta 100 lecturas disponibles del dispositivo, cuatro variables y OD estimado si existe; lista vacía si no hay registros |
| `consultar_evidencia` | Manifiesto, métricas de laboratorio, versiones, rangos y limitaciones |
| `calcular_equilibrio` | Benson–Krause con temperatura, presión y salinidad explícitas |
| `comparar_equilibrio` | Dos condiciones declaradas, cambio absoluto y relativo |
| `estimar_laboratorio` | Inferencia real del CBM v3 calibrado o v3, cuatro sensores y procedencia |

El modelo elige las herramientas, el servidor valida sus argumentos y ejecuta funciones con una lista cerrada. El bucle incorpora los resultados y devuelve una respuesta con traza visible. No es una FAQ ni un segundo modelo de OD. La traza permite comprobar los números; el texto generado puede equivocarse y no constituye diagnóstico ambiental.

Las respuestas cuantitativas se componen desde los resultados validados de las herramientas, no desde la aritmética escrita por el LLM. En la prueba real Qwen calculó bien dos equilibrios y redactó mal su cambio porcentual; por eso el servidor reutiliza la función física para componer la comparación. La IA selecciona herramientas y los comentarios generales siguen siendo generados, con sus límites. El campo `answerSource` distingue `tool_results` de `language_model`.

Las herramientas no aceptan comandos, SQL, archivos o URLs arbitrarios. No entrenan, modifican registros ni envían WhatsApp. El agente utiliza los permisos ya existentes de la aplicación, una consulta simultánea, un máximo de cuatro rondas y ocho llamadas, un tiempo total de espera limitado y contexto acotado. No se transmiten secretos de WhatsApp al modelo. Las preguntas no se guardan como historial de conversación; cada una es independiente.

## Consultas para la demostración

- «Compara 25 y 30 °C, salinidad 35 g/kg y presión 1013,25 hPa. Son escenarios simulados. Explica qué indica y qué no indica».
- «Estima OD en laboratorio con 23,69 °C, pH 5,2, conductividad anotada 1,887 mS/cm y presión 999 hPa. Procedencia: archivo. Usa v3 calibrado».
- «Consulta la evidencia: ¿por qué el calibrado tiene menor máximo y peor MAE que v3?».
- «¿Puedo usar un Hach medido horas después en laboratorio como OD del manglar original?».
- «Consulta las últimas diez lecturas». Sin dispositivo debe informar que no hay datos.

Una prueba con respuestas Ollama simuladas valida el protocolo y los límites, no la calidad del modelo de lenguaje. El informe de verificación distingue las pruebas técnicas, la ejecución real del modelo y la demostración física del montaje.

Para repetir la prueba real con Ollama ya preparado y el entorno Python instalado:

```powershell
node scripts/probar-agente-local.mjs
```

Ejecuta cinco consultas con datos declarados, sin dispositivo ni registros reales añadidos. Guarda la traza en `.local/agente-prueba-real.json`. No descarga modelos, entrena ML ni envía mensajes. La ejecución registrada el 03/12/2026 se conserva en `docs/evidencia_agente_local.json`.
