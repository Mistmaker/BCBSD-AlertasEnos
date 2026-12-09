# Arquitectura operativa — INAMHI solo mensaje, Cloudflare primero

**Estado:** cambios propuestos, NO desplegados. PR #84. 24/10/2026.

## Decisión autorizada

- **Eliminar la captura de la tarjeta gráfica del INAMHI** como requisito operativo.
- La aplicación presenta **mensajes textuales** verificados y el detalle de las cuatro franjas meteorológicas cuando la fuente oficial INAMHI las proporciona.
- La vigilancia de **advertencias meteorológicas oficiales** continúa separada del **pronóstico diario informativo**.
- Se conserva el informe textual del pronóstico a partir de **08h00, Ecuador**, sujeto a la actualización real de la fuente. Si todavía no hay datos válidos, queda pendiente: no se inventa ni se reutiliza un pronóstico anterior.
- **Sin cambios** a umbrales ni canales de SAT Damas, lluvia, viento, vías, Push, Telegram, advertencias INAMHI CAP y boletines.
- **No crear alertas extraordinarias solo porque se pronostiquen lluvias:** únicamente advertencias oficiales verificadas o superaciones instrumentales aplican las reglas del canal correspondiente.

## Reparto de responsabilidades

| Componente | Plataforma | Condición |
|---|---|---|
| SAT Damas 2/3, estaciones, lluvia | Cloudflare Worker Scheduler | Se mantienen los cron por minuto y reglas vigentes |
| Advertencias oficiales INAMHI CAP, avisos de corto plazo y boletines | Cloudflare Worker | Consulta cada ~5 min, antirrepetición por documento/evento |
| Pronóstico diario INAMHI con 4 franjas, temperaturas y UV | Cloudflare Worker | Mensaje de texto desde 08h00, fecha/hora oficiales actuales |
| Imagen gráfica oficial INAMHI (Playwright/Chromium) | **Deshabilitada** | Se elimina el workflow de captura, su disparador en Cloudflare, sus tests obsoletos y la imagen incrustada en la interfaz |
| PDF de respaldo del pronóstico diario | GitHub, **solo manual** | El Worker conserva su respaldo propio al faltar datos estructurados; sin cron adicional GitHub |
| Pruebas, despliegues y mantenimiento | GitHub Actions | Se ejecutan al cambiar código o a solicitud, sin espera continua |

## Cambios de ahorro y fiabilidad

La cuota mensual de GitHub Free registró **2.000 de 2.000 minutos consumidos** en octubre.

Antes, la captura gráfica automática podía mantener un runner durante varias horas, ejecutar Chromium repetidamente y pedir nuevos trabajos desde Cloudflare cada 30 minutos.

En este cambio:
1. Se retira `.github/workflows/publicar-franja-inamhi.yml` por completo. **0 capturas gráficas automáticas**.
2. El Worker deja de llamar `requestGraphicCapture` y se elimina el módulo obsoleto `graphic-dispatch.js`.
3. El pronóstico de `forecast-daily.js` ya no se bloquea por `pendiente_imagen`: prepara un mensaje válido, lo entrega una vez por fecha y reintenta solo entregas parciales conservando la identidad del evento.
4. En la web, la sección y el detalle de INAMHI son solo texto; no se consulta ni se carga la imagen. Permanecen enlaces directos a la fuente oficial.
5. Se retira el cron del respaldo PDF de GitHub, quedando solo para contingencia manual.

## Seguridad informativa

- **Pronóstico ≠ observación:** las cuatro franjas son previstas, no mediciones actuales.
- **Pronóstico diario ≠ alerta extraordinaria:** comunicar la clasificación exacta y no atribuir automáticamente inundaciones.
- El CAP oficial y los boletines numerados se publican por el flujo de avisos existentes; respetan vigencia, zona, fuente y antirrepetición.
- Sin datos nuevos oficiales de hoy: mostrar estado pendiente, sin inventar condiciones.
- El almacenamiento legado de fotografías puede conservarse para compatibilidad histórica; su lectura no se usa en la interfaz ni el envío de avisos.

## Pruebas y puesta en producción

- Se verificaron **14 aserciones aisladas con datos simulados** para fecha, horario, publicación textual, 4 franjas, una publicación diaria, reintento parcial y ausencia de solicitudes gráficas.
- El uso aislado no sustituye pruebas Node del repositorio, verificación en Cloudflare y recepción real en Telegram/PUSH.
- **GitHub Actions continúa bloqueado por cuota mensual agotada**: PR #84 se mantiene en borrador; no fusionar/desplegar hasta realizar QA, validar los mensajes en ambas plataformas y confirmar no duplicación.
- Esta corrección no devuelve los minutos ya gastados.
