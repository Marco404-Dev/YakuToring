# Dónde está YakuToring y cómo comprobar esta integración

## GitHub, web pública y ejecución local

- **Código y cambios para revisar:** [PR #7](https://github.com/Marco404-Dev/YakuToring/pull/7), rama `integracion/laboratorio-fisica-agente`, creado con LightningMat. GitHub almacena el código; abrir el repositorio no ejecuta la aplicación.
- **Web pública existente:** [YakuToring](https://yakutoring.vercel.app/). Su interfaz está alojada en Vercel y utiliza un backend en Render. Requiere una cuenta autorizada. La comprobación del 03/12/2026 devolvió HTTP 200 y la API respondió `status: ok`.
- **Funciones nuevas de este PR:** se prueban en la copia local o en un despliegue que use la rama. Mientras el PR siga sin fusionar, no se debe dar por hecho que la web pública muestra esos cambios.
- **Agente IA local:** Qwen/Ollama corre junto al backend del PC, no en GitHub ni en el ESP32. Un backend Render no accede automáticamente al Ollama de tu PC.

## En este PC ya preparado

En la carpeta `PI Mattew B`, haz doble clic en **ABRIR_YAKUTORING_LOCAL.cmd**. Es un acceso local preparado para este equipo, fuera del repositorio público. Inicia la aplicación en `http://127.0.0.1:3013`, en modo laboratorio, e intenta iniciar Ollama ya instalado. Reutiliza las dependencias existentes y un registro local de revisión; no descarga pesos ni envía mensajes.

Inicia sesión con las credenciales privadas guardadas en `repositorio/YakuToring/.local/credenciales.txt`. No las subas a GitHub. Si el inicio falla, la ventana muestra el error; el log está en `.local/presentacion-local.stderr.log`. El acceso necesita que estas carpetas y dependencias sigan presentes en este PC.

## Comprobar las tres funciones nuevas

1. Abre **Modelos predictivos → Oxígeno disuelto**. En **Laboratorio Hach · modelos reales v3**, introduce 23,69 °C, pH 5,2, conductividad anotada 1,887 mS/cm y presión 999 hPa. Selecciona procedencia archivo y v3 calibrado. El modelo final debe devolver aproximadamente **7,832 mg/L**. Es una prueba de ejecución con una entrada conocida; no es evaluación externa. Prueba la alternativa v3 y exporta el resultado.
2. Abre **Modelos predictivos → Análisis fisicoquímico**. Pulsa **Cargar ejemplo simulado 25 → 30 °C**. Con salinidad 35 g/kg y presión 1013,25 hPa, deben aparecer 6,772 y 6,237 mg/L, cambio -0,536 mg/L y -7,908 %. Exporta las condiciones. Son escenarios simulados, no lecturas del manglar.
3. Abre **Modelos predictivos → Agente local**. Comprueba que Qwen figure disponible. Pulsa **Comparar equilibrio** para completar el ejemplo y después **Consultar agente**. Revisa la respuesta y la traza de herramientas. Los otros botones preparan una estimación con los cuatro sensores o una consulta de evidencia. Sin dispositivo conectado debe indicar que no hay lecturas. Si aparece **Respuesta parcial**, revisa qué herramienta no se completó; los cálculos válidos ya obtenidos permanecen visibles.

## Instalación en otro equipo

Con Node.js y Python compatibles instalados, abre PowerShell dentro del repositorio y selecciona la rama del PR. Desde una copia nueva:

```powershell
git switch integracion/laboratorio-fisica-agente
npm ci
./scripts/setup-ml.ps1
# Solo si todavía no tienes .env:
Copy-Item .env.example .env
```

En `.env`, configura `YAKUTORING_MONITOR_ENVIRONMENT=laboratorio` para que las lecturas recibidas usen v3 calibrado. Mantén la unidad serial que realmente transmita tu Sender en `YAKUTORING_EC_INPUT_UNIT`; no conviertas otra vez las hojas desde TDS. Luego:

```powershell
npm run auth:setup
npm run build
./scripts/iniciar-agente-local.ps1 -Instalar
npm start
```

Abre `http://127.0.0.1:3001`. La opción `-Instalar` descarga Ollama/modelo solo cuando sea necesario y ocupa varios GB. En usos posteriores ejecuta `./scripts/iniciar-agente-local.ps1` sin esa opción. Consulta [agente local](AGENTE_LOCAL.md) y [modelo de laboratorio](../ml/LABORATORIO.md) para detalles. No sobrescribas un `.env` o credenciales existentes.

## Qué hacer después

Revisa el PR #7 y su solapamiento con el PR #3 anterior. Fusionarlo y comprobar el despliegue es una acción distinta de crear el PR. Para presentar, ensaya las tres pruebas anteriores, guarda sus exportaciones y acredita con tu montaje los enlaces físicos que realmente funcionan. La evaluación de precisión en manglar, bandas predictivas y clasificación de salud siguen como trabajo futuro; no requieren ejecutarse para cerrar esta integración de software.

El archivo `scripts/iniciar-yakutoring.cmd` que ya existe dentro del repositorio inicia el **agente serial Heltec hacia la web pública**. Su función es distinta del nuevo acceso local y del agente de IA; puede requerir COM y un token de estación ya configurado.
