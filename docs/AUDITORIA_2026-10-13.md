# BCB-SD · Auditoría y correcciones de confiabilidad

Fecha: 13 de octubre de 2026. Zona de presentación: America/Guayaquil.
Versión: `0.2.0-audit-20261013`.

## Respaldo y alcance

Repositorio: `rerikloco/Alertas-Meteorol-gicas-BCB-SD.`.
Base revisada: `43dff7e3959dbe021ea99cda63fe9afe195afdd7`.
Respaldo anterior a la publicación: `respaldo/auditoria-2026-10-13-43dff7e`.
Los 92 archivos del ZIP original coinciden por SHA de objeto Git con la base remota revisada.
La ejecución previa `38402645801` figura completada correctamente; eso prueba su despliegue, no la ausencia de defectos lógicos.

Se conserva la aplicación existente: HTML/CSS/JavaScript, PWA, Worker Cloudflare, dos espacios KV y procesos Python/GitHub Actions de apoyo. No hay aplicación nativa Android/iOS, SDK Firebase ni servidor PHP dentro de este repositorio. Las rutas PHP del monitor son servicios externos: se verificó su respuesta, pero su implementación no está incluida en el ZIP.

Se mantienen nombres de módulos, identidad visual, logotipos, cinco estaciones admitidas, SAT 101/102, URL de producción, cron, almacenamiento y claves VAPID existentes. No se han enviado alertas simuladas a usuarios reales. Los ensayos de interfaz usan exclusivamente un servidor local y datos etiquetados como prueba.

## Hallazgos corregidos

| Gravedad | Archivo y ubicación | Causa e impacto | Corrección | Evidencia |
|---|---|---|---|---|
| Alta | `piloto-push/src/worker.js`, `publishDocument` | Se escribían el recibo y, en informes diarios, el detalle dos veces dentro de un ciclo. KV limita las escrituras por clave a una por segundo: podía fallar el flujo aunque el proveedor hubiera aceptado el Push. | Una escritura del detalle cuando nace/cambia y estado de entrega en clave separada. | Prueba con KV que rechaza escrituras repetidas; reintento parcial existente. |
| Alta | `src/daily-report.js`, `checkDailyReport` | Escritura de corte y resultado sobre las mismas claves inmediatamente. | Corte inicial en clave inmutable y un resultado por clave/ejecución; un fallo conserva el corte inicial para reintento. | Simulación de fallo inicial y recuperación a los cinco minutos. |
| Alta | `src/official-monitor.js`, `checkOfficialWarnings` | CAP y recuperación del aviso 79 podían escribir el mismo marcador dos veces. | Evitar segunda escritura si ambas identidades ya convergen. | Caso CAP + recuperación con KV estricto. |
| Alta | `src/road-monitor.js`, `checkRoadReports` | Doble escritura del estado vial antes/después del envío. | Una persistencia del resultado tras procesar los intentos. | Fuentes caídas y Push fallido; diagnóstico conservado. |
| Alta | `src/worker.js`, `publishDocument` | Se reutilizaba una publicación anterior por título y fuente, aunque fuese otro evento. | Deduplicación por identidad del evento; un título parecido no sustituye el contenido nuevo. | Dos boletines con igual título/fuente y contenido/identidad diferentes. |
| Alta | `src/worker.js` y `public/app.js`, historial | KV ordena claves alfabéticamente; solo se consultaban las primeras 100. Podían faltar los avisos más recientes. | Cursor público; interfaz recorre hasta 20 páginas, deduplica y ordena globalmente. Si no termina, informa consulta parcial. | Aviso 101, orden entre páginas y cursor repetido. |
| Media | `src/worker.js`, `jsonBody` | JSON null/array/primitivo provocaba errores de acceso; límite medido tras cargar el cuerpo. | Exigir objeto y limitar a 12.000 bytes durante lectura por flujo, incluso sin Content-Length. | Pruebas de null, array, primitivos y UTF-8 multibyte. |
| Media | `src/worker.js`, entrada HTTP | Fallos de almacenamiento escapaban como errores sin respuesta de API estable. | HTTP 503 JSON genérico y registro de ruta sin incluir secretos. | Excepción KV y ausencia de binding; no se filtra el mensaje interno. |
| Media | `src/worker.js`, diagnóstico | Fecha corrupta o muy futura podía evitar la clasificación de vigilancia atrasada. | Validar fecha antes de calcular antigüedad. | Fecha inválida y año 2099 no marcan estado operativo. |
| Media | `src/native-monitor.js`, `satTime` | JavaScript normaliza ciertas fechas imposibles en otro día. | Validación de todos los componentes del calendario. | 31 de febrero rechazado. |
| Media | `src/worker.js`, `sendToDevices` | Petición al proveedor Push sin tiempo máximo. | Plazo de 10 segundos y rechazo de redirecciones. Sigue existiendo reintento por dispositivo. | Suite de entrega parcial, eliminación 404/410 y deduplicación; plazo visible en código. |
| Media | `public/app.js`, `apiFetch` | Consultas podían quedar pendientes indefinidamente, incluido el cuerpo JSON. | Plazo de 20 segundos, cancelación y mensaje comprensible; no se reintentan automáticamente POST. | Conexión bloqueada, cuerpo bloqueado y JSON inválido. |
| Media | `public/app.js`, `showDetail` | Un error al abrir otro aviso dejaba datos del anterior en pantalla. | Limpiar fuente, fecha, recomendación, badges y campos antes de cargar. | Cambio de aviso seguido de fallo. |
| Media | `public/app.js`, carga/actualización | Carga del historial retrasaba la apertura del informe; eventos de visibilidad y temporizadores duplicaban consultas. | Historial independiente de apertura; un ciclo central de actualización; respuestas antiguas de historial/Situación no sobrescriben solicitudes nuevas. | Suite de navegación, selección y respuesta fuera de orden; revisión de los manejadores. |
| Media | `public/sw.js`, evento Push | JSON válido con valor null rompía el manejador. | Normalizar payload no objeto a aviso genérico. | Ensayo del service worker con null. |
| Media | `public/_headers` | Sin políticas explícitas de encuadre, contenido y revalidación de archivos clave. | CSP del mismo origen, nosniff, DENY, política de referente y no-cache para HTML/JS/SW/manifiesto. | Navegador sin infracciones CSP; comprobación GET posterior al despliegue. |
| Baja | `public/app.js`, identificación y leyendas | Informe diario podía etiquetarse como advertencia oficial; rangos enteros eran ambiguos ante decimales. | Etiqueta de reporte diario BCB-SD y límites decimales coherentes con la lógica existente. No cambian umbrales. | Navegación del informe y suite de categorías. |
| Baja | `public/manifest.webmanifest`, HTML e iconos | Solo había icono SVG. | PNG 192/512 y apple-touch-icon 180 derivados del icono existente. | Validación de activos, manifiesto y compilación. |
| Media | `package-lock.json`, flujo de despliegue | Dependencias sin archivo de bloqueo reproducible. | Archivo lock y `npm ci`; comandos de prueba y sintaxis. | Instalación, 218 pruebas JS y compilación Wrangler. |

Las rutas abreviadas `src/` y `public/` se refieren a `piloto-push/`.

## Pruebas ejecutadas

| Verificación | Resultado observado | Alcance |
|---|---|---|
| Pruebas base JS | 200/200 antes de cambios | Dependencias instaladas; no llamadas Push reales. |
| Pruebas JS después de cambios | 218/218 | Incluye 18 regresiones nuevas y suites existentes de lluvia, UV, SAT, cron, informes, fuentes, publicaciones, permisos y Push. |
| Python unittest | 84/84 | Procesamiento y flujos auxiliares existentes. |
| Sintaxis JavaScript | Aprobada | Archivos `.js`/`.mjs` en src, public, scripts y test. |
| Wrangler deploy --dry-run | Aprobado | Worker y activos compilados; no publica. |
| Navegador Chromium real | Aprobado, 390 / 768 / 1366 px | Cinco pestañas, siete apartados, informe diario, fallo de detalle, sin desbordamiento horizontal ni errores JavaScript/CSP. No equivale a Safari/iOS físico. |
| Dependencias de producción `npm audit --omit=dev` | 0 vulnerabilidades reportadas | Resultado del registro al ejecutar; no certificación integral de seguridad. |
| API de estaciones | HTTP 200 | Cinco IDs operativos con observaciones recientes; ambient-4 está marcado antiguo y queda excluido por la lista vigente. |
| SAT 101 y 102 | HTTP 200, status success | Fecha recibida 13-Oct-2026 12:29:00; cada sensor conserva identidad. |
| Acceso directo a Worker desde entorno de revisión | HTTP 403 | Restricción de acceso desde este entorno; verificación en GitHub Actions después del despliegue. |
| Recepción física Push, sonido y vibración | Pendiente | Requiere iPhone/Android/PC del destinatario. Aceptación del proveedor no equivale a recepción visible. |
| Carga distribuida y fallos de infraestructura real | Pendiente | Se ensayaron errores, paginación y tiempos máximos localmente; no se sometió producción a carga artificial. |

Las observaciones de fuentes corresponden al corte realizado aproximadamente a las 12:33 de Ecuador; no son un reporte meteorológico continuo. El estado del nuevo despliegue debe verificarse en su ejecución de Actions y con `verify-release.mjs`.

## Arquitectura y límites que requieren trabajo adicional

1. **Concurrencia distribuida:** KV ofrece consistencia eventual, no transacciones. Se corrigieron escrituras repetidas dentro de un mismo flujo, pero ejecuciones simultáneas desde diferentes ubicaciones pueden competir. Para garantía global más fuerte de unicidad/cupos, debe diseñarse migración a Durable Objects o almacenamiento transaccional; no se sustituyó el almacén operativo durante esta reparación.
2. **Umbrales institucionales:** el código original avisa ascenso comparable con nivel mínimo 1,50 m. No existe aquí una regla sonora adicional a 2,30 m. Umbrales por sensor configurables y validados, clasificación de ascenso rápido y alerta combinada lluvia-río quedan pendientes; no se presume una relación de cuenca entre todas las estaciones y el río Damas.
3. **Cobertura de fuentes oficiales:** INAMHI CAP y los lectores de pronóstico pueden no contener publicaciones exclusivas de redes/PDF. Hay recuperaciones documentales fechadas en el código. SNGR y novedades dependen también de lectores Python/GitHub. No hay acceso general automático a SMS ni acceso nativo de ChatGPT desde esta aplicación. No se garantiza igualdad de detección entre ambos sistemas.
4. **Informe de 24 horas:** la PWA muestra el corte observado y el pronóstico. No debe presentarse como un histórico integral de 24 horas sin persistir/consultar ese histórico; esa ampliación no se ha implementado.
5. **Variables adicionales:** lluvia horaria y UV participan en la vigilancia; otras variables del API meteorológico no están todas representadas en esta PWA. La existencia de campos en la fuente no prueba su uso en alertas.
6. **PWA frente a nativa:** este proyecto utiliza Web Push/VAPID; no integra una capa nativa ni Firebase Admin/APNs. El sonido depende del dispositivo y sus permisos. No se prometen vibración/sonidos personalizados o alertas críticas en iOS.
7. **Protección contra abuso:** límites de cuerpo, orígenes y permisos administrativos mejorados. Rate limiting distribuido, cuotas transaccionales e inventario de auditoría de toda mutación deben configurarse/diseñarse por separado. Las claves administrativas no se almacenan en el JavaScript público.
8. **Procesos auxiliares:** `reporte_meteorologico.py` conserva una función antigua de mensaje de prueba WhatsApp. No se ejecutó su rama de envío ni se dispararon workflows de pruebas. Sus credenciales y destinatarios permanecen en secretos; no debe habilitarse para ensayos hacia usuarios reales.

## Registro de cambios

- `piloto-push/src/worker.js`: publicación, identidad de eventos, tiempo máximo Push, entrada JSON, error controlado, estado de salud, cursor e identificador de versión.
- `piloto-push/src/daily-report.js`: corte matinal y recuperación sin doble escritura.
- `piloto-push/src/official-monitor.js`: marcador CAP/recuperación único por ciclo.
- `piloto-push/src/road-monitor.js`: persistencia vial una sola vez por ciclo.
- `piloto-push/src/native-monitor.js`: fechas SAT estrictas.
- `piloto-push/public/app.js`: peticiones acotadas, historial completo por páginas, limpieza del detalle, etiqueta del informe, fechas seguras, menos consultas duplicadas.
- `piloto-push/public/sw.js`: icono PNG y payload Push defensivo.
- `piloto-push/public/index.html`, manifiesto e iconos PNG: idioma es-EC y compatibilidad de iconos; sin cambio de logotipos institucionales.
- `piloto-push/public/_headers`: seguridad y revalidación.
- `piloto-push/package.json`, `package-lock.json`: comandos y dependencia reproducible.
- `piloto-push/scripts/check-syntax.mjs`, `browser-smoke.mjs`, `verify-release.mjs`: verificaciones reproducibles, ensayo aislado y control GET de la publicación.
- `piloto-push/test/reliability.test.mjs`, `frontend-reliability.test.mjs`, `notification-open.test.mjs`: regresiones de fallos detectados.
- Tres pruebas de contrato existentes ajustadas al nombre del helper HTTP y a la extracción del manejador programado; no se redujeron sus expectativas funcionales.
- `.github/workflows/desplegar-cloudflare.yml`: `npm ci` y comprobación de la versión publicada.

## Actualización y recuperación

1. Conservar la rama de respaldo indicada y no borrar los espacios KV ni cambiar el par VAPID.
2. Desde `piloto-push`, ejecutar `npm ci`, `npm run check` y `npm test`. Desde la raíz, `python -m unittest discover`.
3. Para el ensayo visual opcional, instalar Playwright en el entorno de QA y ejecutar `node scripts/browser-smoke.mjs`; el servidor de esa prueba no permite POST y usa datos ficticios.
4. Publicar la corrección probada en `main`: el workflow existente despliega automáticamente. El flujo reutiliza los espacios KV por nombre y conserva las claves ya configuradas. No se necesita abrir Logs para activar la vigilancia.
5. Revisar el job completo, especialmente la publicación, recuperación de fuentes y `Verificar versión corregida y recursos públicos sin enviar Push`. Un paso posterior fallido no significa que la versión anterior siga activa: la publicación puede haber terminado antes.
6. `node scripts/verify-release.mjs` comprueba versión, configuración, app.js, CSP, iconos, estado e historial con GET. No dispara notificaciones.
7. Los comprobadores oficiales/viales existentes pueden publicar novedades **reales** no entregadas; la actualización no ejecuta `/api/test` ni manda simulaciones.
8. Para revertir, aplicar un commit de reversión de esta corrección en `main` y dejar que el mismo workflow publique. No eliminar KV ni regenerar VAPID. La rama de respaldo identifica exactamente el código previo.

## Configuración administrativa y validación pendiente

Se reutilizan `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `ADMIN_TOKEN`, `ENROLL_CODE`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `SUBSCRIPTIONS` y `ALERTS`. Las IDs de KV que aparecen como marcadores en `wrangler.jsonc` son resueltas por el flujo de GitHub antes de publicar, no deben reemplazarse por espacios nuevos en producción. Nunca copiar secretos a archivos públicos.

No se requiere compartir un enlace de inicio de sesión de Cloudflare: GitHub Actions utiliza los secretos que ya están configurados. Los enlaces de autenticación no deben archivarse en el repositorio ni en informes.

Validación humana restante: recepción con pantalla bloqueada, permisos del sistema, abrir informe desde el aviso en iPhone/Android/PC, comprobar sonido según plataforma y aprobar operativamente los umbrales futuros. El alcance demostrado no permite afirmar que la aplicación sea infalible.

## Referencias técnicas

- https://developers.cloudflare.com/kv/api/write-key-value-pairs/
- https://developers.cloudflare.com/kv/api/list-keys/
- https://developers.cloudflare.com/kv/concepts/how-kv-works/
- https://developers.cloudflare.com/kv/platform/limits/
