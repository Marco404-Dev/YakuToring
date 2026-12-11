# Inicio del observatorio

La vista usa el sondeo existente de `/api/state` para lecturas y estado del Receiver. El servidor sirve el histórico autenticado desde `comparison_runs`, la misma tabla que alimenta la comparación experimental. El gráfico marca el uso de una selección regular cuando el intervalo supera 5000 registros y conserva sus extremos. La gráfica de OD histórico corresponde a CatBoost de la estación. El selector automático o manual de Inicio sigue determinando la estimación inmediata.

El OD de equilibrio usa Benson–Krause y la temperatura y presión de una misma captura. La salinidad se introduce explícitamente en g/kg. En la serie temporal esa entrada representa un escenario de salinidad constante. Para calcular equilibrio observado por captura, la adquisición tendría que incorporar salinidad con unidad, método y fecha. La vista conserva el registro de sonda de Inicio y muestra la última referencia disponible de ese registro o de las sesiones experimentales.

## LoRa

RSSI y SNR se muestran cuando el Receiver los entrega junto al paquete. El intervalo promedio usa las recepciones de la conexión actual. El porcentaje y los saltos se calculan entre la primera y la última secuencia creciente de un formato DATA o YK en esa conexión. Un salto es una pérdida inferida. Los reinicios, desorden o cambio de formato invalidan el cálculo para esa ventana. Para medir pérdidas de extremo a extremo harían falta un contador de transmisiones y un identificador de arranque que viajen con cada paquete, además de registrar RSSI, SNR y la fecha del Receiver junto a la secuencia. El registro de distancia es experimental y se guarda por navegador con el método ingresado.

## Evaluación

La gráfica histórica y los porcentajes usan `ml/evidence/laboratorio/reservadas_v3_calibrado.csv` y `resultado_v3_calibrado.json`. Los 18 pares del conjunto Hach UPCH de noviembre de 2026 corresponden a CatBoost v3 calibrado. El conjunto se exploró durante el desarrollo. Para resultados independientes del póster siguen pendientes muestras de campo con sonda, un protocolo predefinido y separación por muestra o campaña. El MAPE histórico usa referencias de OD distintas de cero.

## Segunda iteración

El servidor de la instalación habitual seguía sirviendo el nuevo frontend compilado con un backend iniciado antes de que existiera `/api/home/observations`. La ruta devolvía 404 con sesión válida. Inicio usa la ruta paginada `/api/experiments/runs` cuando detecta ese estado. Ambos caminos leen `comparison_runs`. El acceso directo al último intervalo con datos usa la fecha de la última observación válida de la variable. Los nuevos registros guardan además formato, secuencia, RSSI, SNR e identificador temporal de conexión en el resultado persistido. Las observaciones previas conservan sus campos originales.

Benson–Krause requiere salinidad explícita en g/kg para el escenario, además de temperatura del agua y presión atmosférica. PSS-78 exige conductividad in situ validada, temperatura in situ y presión de mar y devuelve salinidad práctica adimensional. La EC provisional de la estación y la presión atmosférica no justifican convertirla automáticamente en g/kg para estas aguas. [TEOS-10: salinidad práctica a partir de conductividad](https://teos-10.org/pubs/gsw/html/gsw_SP_from_C.html)

La sonda se vincula a una estimación y un identificador de paquete de la sesión. La hora observada se introduce en hora de Lima y debe quedar dentro de 15 minutos de la captura. Una pérdida de conexión permite registrar una comparación si sigue disponible un paquete de la sesión con estimación asociada. Para muestras archivadas, se mantiene Validación experimental. Las distancias experimentales se guardan por navegador junto con fecha, método, condiciones y, opcionalmente, la ventana de métricas visible con su fecha.

La dispersión del póster usa únicamente las 18 predicciones reservadas del procedimiento calibrado. Cada partición reservó una de tres fotos. Las fotos no identifican grupos verdaderamente independientes y el conjunto se exploró durante el desarrollo. Se verificó R² = 1 − suma de residuos al cuadrado / suma de desviaciones al cuadrado respecto a la media. Las predicciones abarcan aproximadamente 0,45 mg/L frente a 2,64 mg/L de las referencias. Esa compresión y el residual de la muestra baja ayudan a explicar R² ≈ 0,019. La calibración minimax se eligió para reducir el error máximo observado, con un aumento del MAE frente al v3 primario. [Evaluación y procedencia](ALCANCE_Y_SUSTENTO.md)

## Refinamiento de Análisis de OD y Telemetría LoRa · 10/12/2026

La navegación conserva cinco módulos. Modelos se presenta como Análisis de OD. Los hashes `#modelos`, `#oxigeno` y `#lora-rendimiento` siguen disponibles. El primero abre selección, catálogo y administración. El segundo abre las herramientas detalladas de análisis sin repetir ese catálogo. Red LoRa reúne diagrama y rendimiento en Telemetría, con Pruebas de alcance por separado.

### Trazabilidad del OD

El catálogo muestra el contrato de conductividad de cada modelo. La selección del navegador es exploratoria; los cambios del motor en el servidor requieren el rol de administrador. La recomendación ambiental y el modelo operativo se muestran por separado. Historial conserva el identificador del modelo, el entorno y, cuando el registro contiene esos campos, la unidad original de la EC y el estado de la estimación. La normalización a mS/cm por sí sola no confirma compensación a 25 °C. La comparación exploratoria que usa el contrato de EC específica se identifica como un supuesto. Benson–Krause conserva la salinidad explícita como escenario, con temperatura y presión de la captura.

Las predicciones reservadas se compararon por procedimiento en los dos CSV originales. Se contrastaron MAE, RMSE, R² y máximo con el JSON de evaluación. MAPE y tolerancias se calcularon sobre los pares reservados.

| Indicador | CatBoost V3 | V3 calibrado |
| --- | ---: | ---: |
| Muestras | 18 | 18 |
| MAE (mg/L) | 0,340 | 0,397 |
| RMSE (mg/L) | 0,554 | 0,560 |
| MAPE (%) | 4,634 | 5,262 |
| R² | 0,039 | 0,019 |
| Máximo absoluto (mg/L) | 1,710 | 1,581 |
| Dentro de ±0,5 mg/L | 14/18 | 12/18 |
| Dentro de ±1 mg/L | 16/18 | 17/18 |

Es una comparación histórica por foto. La dependencia entre muestras no está identificada. La calibración reduce el máximo observado y aumenta el MAE de este conjunto. Las métricas y la similitud ambiental se interpretan por separado.

### Migración y alcance LoRa

`server/radio-observations.js` crea tablas auxiliares con `CREATE TABLE IF NOT EXISTS`. Cada paquete futuro se archiva por ventana y orden de captura antes de la inferencia. Las estadísticas usan la ventana completa. Solo la gráfica subdivide series largas. El catálogo lista las 100 ventanas recientes; una ventana puede consultarse por identificador con todos sus paquetes para el cálculo. La recepción se estima entre secuencias observadas y las pérdidas son inferidas. Para registros antiguos que solo existen como comparaciones del motor se muestra el conteo archivado y se omiten recepción y pérdidas.

Las pruebas nuevas guardan fecha, método, condiciones y un resumen de la ventana seleccionada en SQLite. La importación manual desde el navegador conserva los datos locales, deduplica por fecha, distancia, método y condiciones, y marca la procedencia de métricas antiguas como importada. Las fechas o métricas ausentes permanecen vacías. El resumen asociado se fija al guardar la prueba.

**Activación.** La web en 3013 usa los recursos frontend nuevos con el backend anterior. Se mantuvo ese proceso para preservar su sesión de adquisición. La versión nueva se verificó en 3026 con una copia de la base y la entrada serial desactivada. Los registros que se creen en esa vista previa pertenecen a la copia. En la instalación habitual, las funciones SQLite nuevas se activan al iniciar el backend actualizado. La importación del navegador debe hacerse desde el origen donde se guardaron las pruebas anteriores.
