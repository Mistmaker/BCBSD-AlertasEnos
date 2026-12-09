# Auditoría correctiva — lluvia en Alluriquín (13/10/2026)

## Alcance y límites
Código revisado en repositorio privado BCB-SD: PWA, Worker Cloudflare, monitor autónomo, receptor Web Push, pruebas Node y Python, GitHub Actions y documentación de despliegue. La implementación interna del servidor PHP que entrega `/api/weather.php`, los equipos físicos SAT/estaciones y los dispositivos iOS/Android **no forman parte del repositorio** y no se han certificado.

Las consultas de QA usan GET exclusivamente y las pruebas de notificación usan mocks; **no se enviaron alertas artificiales a suscriptores**.

## Evidencia instrumental y cronología
- 14:13:59 Ecuador: GitHub Actions, ejecución `38453182776`. Artefacto `historial-vigilancia-push` documenta para `ambient-6`, «Estación X-6 Alluriquín - BCBSD», `hourlyRain=0.0` a las 14:13. No hubo candidatos, envíos ni fallos de entrega en ese proceso horario.
- 15:02 Ecuador: una fuente meteorológica complementaria muestra «Lluvias» para la localidad. Es un producto meteorológico de cobertura distinta; **no equivale a una medición directa del pluviómetro** ni determina comienzo exacto de precipitación en X-6.
- 15:14:50 Ecuador: consulta independiente de QA al API BCB-SD con observación 15:13:00; `hourlyRain=1.778` mm, `stale=false`. El API publica `dailyRain` y `hourlyRain`, pero en la consulta **no publica `rainRate`**. No puede reconstruirse el minuto exacto del inicio con esas dos observaciones.
- La lectura positiva requiere verificar si el cron de Cloudflare publicó aviso y si Apple/Google aceptaron ese envío; la respuesta de GitHub a las 14:13 no responde por ese cron ni por el iPhone.

## Hallazgos y acciones
| Prioridad | Hallazgo | Acción y límite |
|---|---|---|
| Alta | `hourlyRain=0` impide notificar si llueve en otro punto de Alluriquín | Se conserva la honestidad instrumental. No generar falso positivo; integrar en futuro lluvia local/radar adicional con identidad de fuente |
| Alta | API no expone una tasa de lluvia instantánea | El monitor admite **opcionalmente** `rainRate` medido, con unidad explícita en mm/h. No se activa si el API no publica ese campo |
| Alta | Ausencia de explicación por estación del aviso descartado | Nuevo diagnóstico `/api/diagnostico-lluvia`, y resumen X-6 en `/api/vigilancia/status` y pestaña del sistema |
| Media | Falta vínculo visible entre evento candidato y recepción push | Diagnóstico registra candidaturas, recibo de proveedor, fallos y duplicados, sin información de dispositivos |
| Media | La interfaz priorizaba únicamente acumulado horario | Cabecera meteorológica también muestra tasa positiva real cuando la API la proporcione |
| Media | Test anterior falló al no existir estado anterior | Corregido: se toleran almacenamientos vacíos sin devolver HTTP 503 |
| Arquitectura | KV eventual y cron no garantizan entrega exactamente una vez | Pendiente Durable Objects/transacciones, retentativa robusta y pruebas con terminales reales |
| Arquitectura | No existe cliente Android/iOS nativo, ni Firebase FCM Admin / APNs nativo en este repo | Pendiente capa móvil si se requieren vibraciones/sirenas personalizadas en segundo plano |
| Seguridad | Diagnóstico público puede revelar estados de sensores | Limitado a lecturas operativas, sin secretos, tokens, suscripciones ni identidades de dispositivos |
| Mantenimiento | Dependencia de GitHub Actions y fuentes documentales para vigilancia secundaria | Mantener monitoreo autónomo de Cloudflare y estados de salud independientes; auditar fuentes faltantes |

## Garantías meteorológicas y operativas
`hourlyRain`: mm acumulados en los últimos 60 minutos. `rainRate`: tasa de lluvia mm/h (cuando exista como observación medida). Una lluvia detectada en radar o por reportes de terceros no demuestra precipitación exacta en el pluviómetro. Los colores/umbrales de la app son categorías internas, no alertas oficiales INAMHI/SNGR. El estado positivo de un servicio push confirma recepción del proveedor, **no** una notificación visible o audible en iOS. La PWA es herramienta de apoyo, no sustituto de un SAT redundante oficialmente validado.

## Verificación de software
La rama `fix/auditoria-lluvia-alluriquin-20261013` tiene un workflow QA aislado (no publica), con `npm ci`, `npm run check`, `npm test`, `npx wrangler deploy --dry-run` y `python -m unittest discover`. El primer lote de 220 pruebas detectó un fallo en el endpoint sin estado previo; se corrigió. Las ejecuciones posteriores validaron 220/220 pruebas JavaScript y 84/84 Python, más compilación sin publicar. Una vez fusionada la rama, verificar el despliegue real, el endpoint de diagnóstico y una prueba física por dispositivo.

## Cambios que NO se realizaron
No se sustituyeron IDs de KV, claves VAPID, administradores ni suscripciones; no se modificaron umbrales SAT 2/SAT 3 ni se fingieron lecturas ausentes; no se incorporó Firebase o APNs sin configuración de aplicaciones nativas; no se enviaron avisos simulados a usuarios reales. 

## Causa raíz definitivamente reproducida — fallo Web Push

A las 15:16 hora de Ecuador, el Worker de producción confirmó alerta de X-6 creada a las 14:40, con 0 aceptaciones y 8 fallos Push. El diagnóstico seguro siguiente clasificó 5 fallos de Apple Web Push y 3 de Firebase Cloud Messaging como `TypeError` anteriores a la respuesta HTTP.

La prueba protegida de `/api/admin/diagnose-push`, sin hacer ningún envío a los proveedores, validó el cifrado VAPID de ambos y aisló la causa exacta: la opción `redirect: "error"` provoca `TypeError` al construir solicitudes `Request` en el runtime de Cloudflare Workers. La misma construcción con `redirect: "manual"` se completa correctamente con ambos proveedores. Se cambió por `manual`, que evita el seguimiento automático de redirecciones y permite registrar códigos HTTP 3xx como fallos. Se añadieron pruebas de regresión para no reintroducir este parámetro.

**Verificación de publicación:** GitHub Actions [38463360948](https://github.com/rerikloco/Alertas-Meteorol-gicas-BCB-SD./actions/runs/38463360948) finalizó `success`, incluyendo pruebas, preparación conservadora de KV, publicación en Cloudflare, conservación de credenciales VAPID existentes, comprobación de la API y la interfaz. El autodiagnóstico sin transmisión [38463458510](https://github.com/rerikloco/Alertas-Meteorol-gicas-BCB-SD./actions/runs/38463458510) confirmó `seguro_manual: ok=true` para Apple y FCM; `redirect:error` falló exactamente como antes. La batería de pruebas de software no sustituye una prueba física de recepción en iPhone y PC; no se enviaron alertas ficticias a los ocho destinatarios. Una lectura posterior de la estación volvió a 0 mm y no justificó nueva alerta de precipitación.

**Estado residual:** corrección desplegada y causa de excepción mitigada con prueba de construcción; entrega HTTP real y presentación/vibración/sonido en dispositivos siguen pendientes de prueba controlada. No se cambiaron claves VAPID, IDs de KV ni suscripciones existentes; nunca registrar en público los endpoints o claves de suscripciones.

## Restablecimiento validado frente a versión anterior al mediodía — 15:52 Ecuador

Comparación directa con `43dff7e` (08:08 Ecuador): el cambio posterior `857b34f` (13:31 Ecuador) sustituyó `fetch(subscription.endpoint,payload)` por `fetch(subscription.endpoint,{...payload, signal:AbortSignal.timeout(10000), redirect:"error"})`. Cloudflare Workers emite `TypeError` con esta última configuración al construir Request. Se conserva el tiempo máximo de conexión, se usa ahora `redirect:"manual"` sin seguir redirecciones externas y se añadieron pruebas de regresión. La actualización visible de la PWA **ya** se ejecuta cada 60 segundos cuando está en primer plano; no hizo falta revertirla.

La corrección adicional de la PR [#45](https://github.com/rerikloco/Alertas-Meteorol-gicas-BCB-SD./pull/45), integrada en main, conserva el último intento y fallo Push por estación aunque el siguiente minuto informe 0 mm. QA exitosa: [38464774993](https://github.com/rerikloco/Alertas-Meteorol-gicas-BCB-SD./actions/runs/38464774993) (225 pruebas JS, 84 Python), [38464774933](https://github.com/rerikloco/Alertas-Meteorol-gicas-BCB-SD./actions/runs/38464774933) (validación Web Push). Despliegue a Cloudflare: [38465041276](https://github.com/rerikloco/Alertas-Meteorol-gicas-BCB-SD./actions/runs/38465041276), success, versión Worker 0c7c6530-e6a0-4a48-a323-48f5412f8116, cron por minuto, cinco estaciones y ambos SAT verificados, ocho dispositivos conservados, claves VAPID intactas.

**Prueba de extremo a servicio Push (una sola ejecución real):** 15:51:56 Ecuador; workflow [38466175394](https://github.com/rerikloco/Alertas-Meteorol-gicas-BCB-SD./actions/runs/38466175394) llamó una vez al endpoint administrativo `/api/test` con el mensaje expresamente etiquetado «PRUEBA · Vigilancia Santo Domingo; No existe una emergencia asociada». Resultado `subscribed=8`, `acceptedByPushService=8`, `failed=0`, `expiredRemoved=0`, `failureCodes={}`. La verificación previa confirmó fuentes operativas y cron reciente. **No es prueba de visualización física o vibración en un iPhone**; sí confirma aceptación del servicio push para las ocho suscripciones registradas, donde antes hubo ocho excepciones. La primera prueba automatizada abortó antes de enviar por un error HTTP de identificación del cliente; luego se corrigió y el segundo intento fue el único que realizó el envío real.
