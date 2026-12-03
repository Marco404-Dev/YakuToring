# Estado de los acuerdos de integración

Este documento describe las funciones integradas y la evidencia disponible. La aplicación selecciona v3 calibrado en laboratorio y conserva v3 como alternativa. El agente propio utiliza Ollama local. La documentación técnica se mantiene en el repositorio; los materiales personales de preparación y exposición se conservan fuera de él.

| Bloque | Integración concreta | Estado |
|---|---|---|
| 1. Aporte y objetivos | README y `ALCANCE_Y_SUSTENTO.md`: tres aportes, objetivo general, específicos y requisitos | Documentado |
| 2. Laboratorio y Hach | Panel de laboratorio y de evidencia; 18 filas admitidas, 31 excluidas, etiqueta Hach, cuatro entradas, desconocidos del instrumento y límites por foto | Integrado y documentado |
| 3. Manglar y Hach en el sitio | Comparación laboratorio/campo/transporte y esquema futuro explicados; sin cambios al flujo o formularios Hach, según aclaración posterior | Solo documentación; no se pide ejecutarlo ahora |
| 4. Referencia física | Calculadora existente conservada; comparación explícita de dos condiciones, dominio, referencia positiva, Δ mg/L y %, procedencia y exportación | Implementado; ejemplo simulado comprobable |
| 5. Fundamento ecológico | Mecanismo condicional, hábitat de peces, hipoxia natural, presión parcial/difusión/demanda, déficit y saturación diferenciados de confianza | Integrado en paneles y documentación con fuentes |
| 6. Modelo híbrido y resultados | CBM v3 y calibrado, preprocesamiento fiel, 2020 árboles, cuatro entradas públicas/siete internas, métricas equivalentes, R² y peor caso F2-03 | Integrado; modelos originales conservados |
| 7. Funciones | Origen en vivo/manual/archivo/simulación; entradas validadas sin imputar; tarjetas y exportaciones físicas y ML con versión/hash y supuestos | Implementado; sin semáforo ecológico nuevo |
| 8. Documentación técnica | README, arquitectura, alcance, uso de modelos, agente y verificación | Publicado para revisión en el PR #7 con LightningMat |
| 9. Demostración e ingeniería | Inferencia real en software, escenario físico y traza del agente; tabla requisito/evidencia/estado; peor error conservado | Software verificable; fotos, cadena física, costo y autonomía no acreditados por esta ronda |
| 10. Investigación futura | Residuo/ratio y bandas ±, límites de variación, transferencia a campo, criterios de salud y alertas | Explicado como hipótesis futura; no se presenta como resultado |
| 11. Alcance científico | Fundamento físico, laboratorio, Hach, transporte, utilidad y límites de precisión | Documentado |
| 12. Orden y fuentes | Referencia física y ecología, integración sin reentrenar, fuentes científicas y estado verificable | Documentado; ejecución y pendientes en verificación |
| Pedido adicional: agente | Ollama local, modelo abierto Qwen, herramientas de registros/física/CatBoost/evidencia, límites y traza | Código implementado; ejecución real se informa por separado |

No se marcan como realizadas pruebas físicas, presupuestos, mediciones nuevas, adaptación de campo ni validación independiente. Las mediciones originales y los modelos de investigación anteriores permanecen conservados; esta rama incorpora exportaciones ya entrenadas, sin seleccionar un modelo mediante resultados nuevos.

El [PR #7](https://github.com/Marco404-Dev/YakuToring/pull/7) está abierto; no equivale a un despliegue en la web pública. Consulta [cómo abrir y comprobar](COMO_ABRIR_Y_COMPROBAR.md).
