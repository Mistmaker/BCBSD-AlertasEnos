# Waze for Cities — integración opcional BCB-SD

**Estado inicial: sin envío de alertas Waze y sin cambios de interfaz.**

## Qué se añadió
- `src/waze-monitor.js`: consulta JSON, validación temporal y geográfica, incidentes, congestión e irregularidades.
- `GET /api/admin/waze/status`: diagnóstico de lectura (requiere encabezado privado `x-admin-token`).
- `POST /api/admin/check-waze`: comprobación puntual (requiere el mismo encabezado).
- Consulta cada dos minutos mediante tarea independiente, **solo** si existe `WAZE_FEED_URL`.
- Las notificaciones Waze quedan apagadas salvo activación expresa `WAZE_NOTIFY=true`.

El lector no modifica `public/index.html`, `public/app.js`, `sw.js`, `src/native-monitor.js`, `src/telegram-channel.js` ni reglas de lluvia y SAT.
Su consulta se ejecuta con `ctx.waitUntil` independiente; el fallo de Waze no bloquea el monitoreo original.

## Configuración — acción del titular de Cloudflare
En *Workers & Pages → vigilancia-santo-domingo-piloto → Settings → Variables and Secrets*:

1. Añadir `WAZE_FEED_URL` como **Secret**, con la URL completa JSON del Partner Hub. Nunca copiar al repositorio, capturas, logs ni chat.
2. Mantener `WAZE_NOTIFY=false`. La ausencia de esta variable también desactiva envíos.
3. Consultar el endpoint administrativo solo con el token de administración existente, sin publicarlo.
4. Corroborar los derechos de redistribución antes de habilitar avisos a la población o extraer el JSON en una API pública.

### Condiciones de emisión, si se autoriza más adelante
- Existen dos lecturas consecutivas del mismo incidente.
- El reporte se publicó **después** de habilitar el canal Waze; evita un envío masivo de registros anteriores.
- Se publicó hace menos de 15 minutos y presenta confiabilidad Waze de 7/10 o más.
- El nombre de localidad permite identificar Santo Domingo o parroquias objetivo.
- Solo posibles inundaciones, restricciones y accidentes mayores. Sin mensajes por baches, atascos normales o cierres antiguos.
- No se seleccionan rutas alternas concretas; sí recomendaciones generales.
- Cada reporte lleva la mención de Waze como fuente y la advertencia de no verificación institucional.
- Ante fallos de entrega, el aviso no se da por aceptado y puede reintentarse con el mismo identificador.

**Limitación**: el ámbito geográfico usa un recorte aproximado y comprobaciones conservadoras de localidades; no equivale a los límites oficiales del cantón. No utilizarlo para certificar jurisdicciones ni estado vial. La activación pública requiere comprobar permisos y sustituirlo por un polígono territorial oficial verificado.

## Verificación y reversión
```bash
cd piloto-push
npm ci
npm test
npx wrangler deploy --dry-run
```
Prueba sin notificaciones reales. Si Waze no responde, se marca como parcial y se conserva la última lectura con fecha de éxito.
Para desconectar Waze inmediatamente, eliminar el secreto `WAZE_FEED_URL` o dejar `WAZE_NOTIFY=false` para detener solamente los envíos.
Reversión de código: volver al commit anterior al merge del PR. Nunca restaurar KV ajeno ni borrar suscripciones.
