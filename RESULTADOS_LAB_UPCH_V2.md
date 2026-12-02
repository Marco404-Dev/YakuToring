# Laboratorio UPCH V2

La versión V2 es experimental y queda disponible en el registro local de YakuToring. V1 sigue seleccionable en su contrato de conductividad provisional. V2 usa el contrato de EC específica a 25 °C y se puede probar en **Modelos predictivos → Probar una lectura ingresada manualmente**. La selección automática exige una evaluación que esta versión todavía no tiene.

## Dataset y calibración

El respaldo intacto contiene las 100 filas anteriores. El archivo actualizado conserva 18 originales, 25 con entradas imputadas y 6 con OD imputado, añade cinco lecturas de una sesión y regenera los 51 sintéticos. La referencia de **8,12 mg/L** vive en una tabla separada con una fila por sesión. La auditoría encontró cero valores faltantes y duplicados exactos en el archivo histórico. El detector de rangos físicos no excluyó registros originales. Los cinco registros nuevos tienen un pH de 9,01–9,36 y presión de 997,70–997,83 hPa, fuera de los rangos del perfil V1 (pH 4,01–8,36 y presión de 998,60–999,50 hPa).

El perfil de V2 describe las cinco lecturas nuevas y no establece representatividad fuera de la sesión. Sus lecturas de EC se registraron como recibidas en mS/cm. El script registra la calibración reportada por el usuario, `K_EC=1413/199.82`, coeficiente 0,02 y referencia de 25 °C. No aplica conversiones ni compensaciones extra. La equivalencia de la EC histórica carece de evidencia, así que V2 conserva la columna en el esquema de cuatro entradas y **excluye EC del ajuste de árboles**. EC se utiliza en el perfil ambiental. Los 51 sintéticos son interpolaciones entre las cinco lecturas nuevas. Se exportan también por separado, carecen de OD asignado y quedan fuera del entrenamiento y la validación. El soporte de pH y presión en V2 sigue siendo limitado y puede reflejar diferencias entre sesiones.

## Entrenamiento y comparación

El modelo se ajustó con los 18 registros originales y una lectura real representativa de la sesión nueva. Se probaron pesos 1, 2 y 3 para esa única fila por sesión, en tres configuraciones CatBoost con semillas fijas. El candidato V2 usa peso 2, 80 árboles, profundidad 2, tasa 0,04 y regularización L2 de 8. Esta política se fijó antes de mirar los resultados. Los residuos del ajuste quedaron en la auditoría como diagnóstico. Sin grupos independientes identificables en el histórico y con una sola referencia nueva, MAE, RMSE y R² de validación quedan sin calcular.

`comparacion-sesion.csv` presenta predicciones de ambas versiones y diferencias absolutas frente a la única referencia. La comparación es retrospectiva sobre una sesión conocida por V2. Las diferencias se calculan contra la referencia compartida, sin atribuir una medición independiente de OD a cada fila. V1 se ejecutó como contraste numérico con EC bajo calibraciones de equivalencia no comprobada.

Para 22,06 °C, pH 8,90, EC 1,656 mS/cm y presión 997,91 hPa, V1 estimó 8,1370 mg/L y V2 ponderado 8,1428 mg/L. Sus diferencias absolutas frente a 8,12 mg/L fueron 0,0170 y 0,0228 mg/L. El candidato ponderado no redujo la diferencia en esta entrada. Los predictores de la entrada quedaron fuera del ajuste, y la referencia pertenece a la misma sesión utilizada para entrenar. El pH, la EC y la presión de esa entrada superan los límites del perfil reciente por abajo o por arriba. El selector conserva esa advertencia. La elección manual sigue disponible.

## Reproducción y siguientes campañas

```powershell
.venv-ml/Scripts/python.exe ml/lab_update.py "$env:USERPROFILE/Downloads/yakutoring_catboost_demo (1).zip" --input .local/lab-upch/entrada --output .local/lab-upch/resultado-repeticion --version v2-repeat --probe .local/lab-upch/entrada/entrada-solicitada.csv
.venv-ml/Scripts/python.exe ml/model_admin.py list
```

La entrada tiene un CSV de capturas y otro de referencias por sesión. Los resultados y respaldos quedan bajo `.local/lab-upch`, y el CBM queda bajo `.local/adaptive-models`. El registro descubre la versión junto a V1.

Para campañas de 100, 200, 400, 500 o más capturas, usa el flujo existente de **Adaptación a nuevos ecosistemas**. Identifica cada muestra o sesión, conserva la calibración por captura y registra OD medido con sonda. Con una cohorte homogénea de EC a 25 °C verificada y grupos suficientes, el entrenamiento puede usar las cuatro variables y reservar grupos posteriores para evaluar de forma independiente. El número de capturas repetidas de una misma muestra no equivale al número de referencias independientes.
