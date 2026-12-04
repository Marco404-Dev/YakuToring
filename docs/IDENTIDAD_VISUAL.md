# Identidad visual de YakuToring · revisión 2

La revisión responde a la petición de dar mayor profundidad a la interfaz y guiarse por referencias de internet. Conserva el verde, la marca vectorial y los accesos principales. La propuesta editorial anterior se conserva en el historial de Git.

## Referencias consultadas

- [Linear: How we redesigned the Linear UI](https://linear.app/now/how-we-redesigned-the-linear-ui): separación entre el marco de navegación, los paneles y el contenido; jerarquía y alineación. Se inspeccionó la imagen oficial de la interfaz.
- [ThingsBoard: Smart farming](https://thingsboard.io/use-cases/smart-farming/): composición modular de un panel de monitoreo, con una región visual dominante y módulos de apoyo. Se inspeccionó la captura oficial del dashboard claro.

Son referencias de composición; sus capturas, mapas, datos y código no se incorporan a YakuToring.

## Aplicación al proyecto

- **Marco profundo:** navegación verde oscura y área de trabajo elevada, con bordes y sombra exterior.
- **Tres superficies:** lienzo, paneles elevados y controles interiores. Las sombras, los radios y el contraste distinguen sus funciones.
- **Contexto territorial:** fotografía de manglar en la cabecera de Inicio y Modelos. Las herramientas de cálculo conservan una cabecera compacta. Se reutiliza `public/manglar/tumbes-1.webp`, ya presente en la pantalla de acceso, con crédito visible a Javier Távara, CC BY 2.0 y enlace al [original en Commons](https://commons.wikimedia.org/wiki/File:Manglares_de_Tumbes.jpg). La imagen es contextual; no representa una medición ni una ubicación de sensores.
- **Tipografía:** Segoe UI para títulos y controles; Georgia conserva el nombre de la marca; Consolas facilita leer campos numéricos. Son fuentes del sistema con alternativas locales.
- **Datos y acciones:** OD conserva el mayor peso en Inicio, cada sensor tiene su superficie, las pestañas muestran la selección como un control interior y el robot conserva su escena y estados.

Las reglas están centralizadas en `src/observatorio.css`. `src/main.jsx` añade solo la variante visual de cabecera, el contexto geográfico y el crédito de la foto. Se conservan los cálculos, rutas, datos, backend y modelos. No se añaden bibliotecas, servicios ni fuentes remotas; la pantalla de acceso permanece intacta.

## Comprobación del 03/12/2026

Compilación Vite aprobada, con 58 módulos. Se revisaron Inicio en 1280 px, Modelos en el ancho habitual del panel y en 390 px, Agente IA en escritorio y modo oscuro, y Física del agua en 320 px. Las vistas comprobadas no desbordaron horizontalmente; las pestañas saltan de fila y el agente sigue entre los accesos visibles en móvil. Se restauraron el modo claro y el tamaño original.

El ejemplo físico simulado conservó 6,772 y 6,237 mg/L, cambio de −0,536 mg/L y −7,908 %. La cabecera de paisaje no aparece en la herramienta de cálculo. No se observaron errores de consola durante la revisión. Son comprobaciones de presentación y uso de la interfaz.
