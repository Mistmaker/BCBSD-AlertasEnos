# Vigilancia Santo Domingo — iPhone y Android

**Estado de operación (octubre de 2026):** Vigilancia autónoma de **cinco estaciones BCB-SD** y **SAT 2/SAT 3** mediante Cloudflare Cron Triggers (consulta instrumental cada minuto; advertencias INAMHI CAP y novedades viales cada cinco minutos). Se consideran lecturas vigentes y umbrales configurados; no genera avisos ficticios. La entrega Web Push a teléfonos depende de Apple/Google y de los permisos de cada iPhone. **INAMHI CAP se consulta automáticamente desde Cloudflare**, en una tarea independiente de las estaciones meteorológicas. Las fuentes CAP no incluyen necesariamente avisos publicados exclusivamente en redes sociales o PDF. **GitHub complementa INAMHI/SNGR**, con horarios menos fiables; no se debe afirmar cobertura completa de todas las publicaciones oficiales. **ECU 911 no está conectado como fuente directa.** El sistema es un piloto de apoyo y no sustituye un SAT operativo especializado.

**Verificación:** `GET /api/vigilancia/status` publica el último corte, cantidad de estaciones verificadas, SAT y errores, sin exponer claves de los usuarios. `POST /api/device/check` permite validar la suscripción Push del propio navegador, sin consultar otras identidades. Una ejecución reciente no cuenta como sana si falla una estación o un SAT. La aplicación consulta automáticamente estos estados al reabrirse.

## Despliegue y ejecuciones: son procesos independientes

- **Despliegue automático del código:** `.github/workflows/desplegar-cloudflare.yml` se activa con cada cambio relevante enviado a la rama `main` y ejecuta `npx wrangler deploy`. Cloudflare puede etiquetarlo como **«Implementado manualmente · Wrangler · Token de API»**, porque identifica el método de publicación; **no significa que el administrador tenga que activar la vigilancia**.
- **Ejecución autónoma:** el Worker utiliza el Cron Trigger `* * * * *`, sin necesidad de abrir GitHub, ChatGPT ni Cloudflare. El seguimiento oficial INAMHI CAP corre en paralelo, aunque los sensores fallen, no detecten lluvia o se omita un corte duplicado.
- **Visualización:** `GET /api/official/status` permite comprobar última consulta, antigüedad, errores y advertencia vigente; `GET /api/cantonal` ofrece la situación ENOS. Si hubo una advertencia antes, **cero candidatos nuevos no equivale a cero avisos vigentes**.
- **Notificación:** un Push aceptado por Apple/Google es un intento confirmado por el proveedor, no prueba de presentación en la pantalla. Las advertencias no se repiten idénticas cada hora.
- **Entregas parciales:** los eventos instrumentales también conservan recibos por destinatario. Si un teléfono rechaza un aviso, se conserva el evento pendiente y se reintenta mientras sus lecturas sigan vigentes; los teléfonos que ya fueron aceptados no reciben el mismo aviso otra vez. La aceptación parcial no cierra el evento en el monitor nativo ni en el respaldo Python.
- **Diagnóstico de demoras:** el estado marca retraso instrumental después de tres minutos sin corte, oficial después de quince minutos y vial después de veinte. La antigüedad de cada noticia se conserva independientemente de la hora de consulta. Los antecedentes documentales legados tienen fecha de caducidad, y un titular de varias vías no transfiere una habilitación entre ellas.

## Compromiso operativo de horario y novedades

- **Vigilancia programada 24 horas, 7 días por semana:** el Cron de Cloudflare consulta las cinco estaciones y SAT 2/SAT 3 cada minuto, todos los días, sin excluir fines de semana ni feriados. Las advertencias INAMHI CAP y novedades viales se consultan cada cinco minutos de forma independiente. La cabecera se actualiza con el corte instrumental, sin una consulta meteorológica adicional. El tiempo programado evita omitir minutos por variaciones de latencia; el control de duplicados sigue evitando repetir avisos idénticos. Cloudflare puede experimentar retrasos; los horarios programados no constituyen garantía de disponibilidad ininterrumpida.
- **Cuantas novedades verificables existan:** en cada consulta, cinco estaciones, SAT 2, SAT 3 y UV cuando exista lectura real se evalúan de forma independiente. Si existen ocho eventos independientes en el mismo corte se generan ocho avisos, sujetos a las reglas de antirrepetición y a que haya suscripciones Push aceptadas.
- **Avisos SAT 2 y SAT 3 desde 1,50 metros:** cada sensor requiere ascenso confirmado entre dos lecturas recientes y distintas y nivel actual mayor o igual a 1,50 m. Bajo ese límite sigue monitoreando y mostrando mediciones, pero no avisa ascensos ni reintenta avisos pendientes de la configuración anterior. Una primera lectura, un nivel estable o un descenso no generan aviso de ascenso. Los nuevos incrementos por encima del límite siguen notificándose; 1,50 m es el filtro solicitado, no una confirmación de desbordamiento.
- **Cobertura oficial:** INAMHI CAP se revisa desde el Cron nativo de Cloudflare, **independientemente de la lluvia y SAT**; GitHub mantiene fuentes complementarias INAMHI/SNGR que pueden retrasarse. El aviso N.º 79 se recuperó documentalmente para el 11–14 de octubre; esto no equivale a haber detectado automáticamente su publicación en X. Las fuentes que no publican CAP ni RSS verificable necesitan un conector adicional. No confundir pronósticos oficiales con lluvia/crecidas observadas.
- **Novedades e incidentes:** cada cinco minutos el monitor descubre enlaces nuevos en los índices públicos locales de Diario Centro/El Diario, La Hora y Prefectura. Lee el encabezado público y la fecha original del artículo, filtra afectaciones locales y conserva el estado más reciente por incidente. Una actualización vial o habilitación recibe una identidad de revisión propia y puede notificar a los teléfonos; el mismo reporte se deduplica por destinatario. Las fallas de acceso no restauran un cierre anterior sobre una habilitación documentada. Sólo se integra lo recuperado de fuentes públicas; no se copian informes de ChatGPT ni se evade contenido reservado. Este seguimiento focalizado no asegura cobertura de todas las emergencias ni sustituye información de tránsito en tiempo real.
- **Alternativa ante bloqueos:** el RSS público de Google Noticias descubre titulares de medios permitidos, con fuente y fecha. Un titular se comunica como reporte de prensa, sin inferir reapertura ni contenido reservado. GitHub realiza una lectura de respaldo cada quince minutos con el mismo parser y autenticación administrativa; sus horarios pueden retrasarse. Esto es distinto de la API meteorológica de Google, que no está integrada. La palabra «habilitadas» en rutas o calles alternas nunca habilita la vía afectada. Los avisos incorrectos de habilitación de prensa se retiran con auditoría, detalle rectificado y aviso de corrección deduplicado por destinatario.
- **Recepción móvil:** las aceptaciones del servicio Push no equivalen a confirmación de que el aviso se mostró en el iPhone. La aplicación diferencia hora de consulta, integridad de sensores, aceptación o rechazo y registro del teléfono.

## Registros individuales y eliminación
- El administrador escribe el **nombre**, pulsa **Generar código individual** y lo copia para la persona.
- El código se muestra **una sola vez** y permite inscribir un dispositivo.
- **Ver registrados** muestra nombres y cantidad de dispositivos; **Eliminar** revoca el código y borra las suscripciones de esa persona.
- Los dispositivos que ya estaban inscritos con el código compartido anterior **siguen recibiendo alertas**; se muestran como `Dispositivo anterior N`, cada uno con botón **Eliminar**.
- El código compartido anterior **ya no permite inscribir equipos nuevos**. La clave de administrador es distinta y no debe compartirse.
- El total permitido es de 20 dispositivos. El registro no exige el número de teléfono, porque Web Push envía mensajes a suscripciones, no a números.
- Los códigos se guardan como hash irreversible en Cloudflare KV y nunca se vuelven a mostrar en el listado.
- Al eliminar, los equipos ya asociados dejan de recibir futuros Push del Worker. La consistencia de KV puede tardar brevemente entre regiones.
- El administrador controla estos cambios desde la misma aplicación en el iPhone o PC, con su clave administrativa.
- La clave de administrador nunca se almacena permanentemente en el navegador.
- Esta versión de códigos individuales necesita un nuevo despliegue del workflow **Publicar Vigilancia SD en Cloudflare**. Los registros antiguos no se borran durante ese despliegue.

Este proyecto prueba Web Push en iOS. Las notificaciones de prueba están etiquetadas como simulación y NO representan emergencias reales.

## Qué hace una vez desplegado

- Registra hasta 20 dispositivos con códigos individuales creados por el administrador.
- Envía notificaciones Web Push desde un servidor externo a Bomberos.
- Permite a un administrador emitir una prueba desde el propio iPhone.
- Abre los detalles con ubicación, fecha, hora Ecuador, fuente y recomendación.
- Contiene un API seguro de ingreso de incidentes VERIFICADOS para futuras integraciones, con niveles alta/crítica y deduplicación durante seis horas.

La consulta principal de sensores se ejecuta en el propio Worker de Cloudflare; GitHub sigue como complemento y para algunas fuentes oficiales. Los avisos de incidentes viales o estructurales **no tienen un flujo territorial autónomo completo garantizado**. El Worker no puede sustituir personal de emergencia ni certificar zonas seguras.

## Plataforma

Cloudflare Workers + Workers KV + Web Push VAPID. No requiere WhatsApp, Google Maps ni Apple App Store. El iPhone requiere añadir la web HTTPS a la pantalla de inicio, abrirla desde su icono y permitir notificaciones.


## Despliegue recomendado: desde GitHub, sin instalar programas en el teléfono

El sistema incluye la acción de GitHub **Publicar Vigilancia SD en Cloudflare**. Prepara los dos almacenes KV, publica la aplicación HTTPS, crea las claves Web Push y almacena los secretos directamente en Cloudflare. No hay que copiar claves VAPID ni IDs KV manualmente.

**El propietario de la cuenta debe autorizar una sola vez el acceso de GitHub a Cloudflare; ChatGPT no tiene acceso a dicha cuenta ni puede hacer esta autorización por él.**

1. Crear/iniciar sesión en https://dash.cloudflare.com/
2. En Cloudflare, copiar **Account ID** de la cuenta elegida.
3. En Cloudflare > API Tokens, crear un token nuevo de acceso limitado SOLO a esa cuenta, con permiso **Account / Workers Scripts / Edit** y **Account / Workers KV Storage / Edit** (los nombres pueden variar según el panel). No usar la Global API Key.
4. En el repositorio GitHub, abrir **Settings > Secrets and variables > Actions > New repository secret**.
5. Crear los CUATRO secretos (el ID de cuenta Cloudflare ya quedó configurado en el workflow):
   - CLOUDFLARE_API_TOKEN: token restringido creado en Cloudflare.
   - ENROLL_CODE: código privado para inscribir teléfonos, de 12 caracteres o más.
   - ADMIN_TOKEN: clave distinta y segura de administrador, de 20 caracteres o más.
   - VAPID_SUBJECT: correo de contacto real con formato mailto:correo@dominio.ec.
6. En GitHub, abrir **Actions > Publicar Vigilancia SD en Cloudflare > Run workflow** y seleccionar **main**.
7. En la ejecución, el paso **Publicar aplicación HTTPS en Cloudflare** debe mostrar la URL verdadera terminada en workers.dev. Nunca adivinarla.
8. Abrir ese enlace en Safari del iPhone, añadir la web a pantalla de inicio, permitir notificaciones y enviar la prueba desde la app.

El despliegue también se activa al integrar cambios relevantes en la rama principal. Las pruebas de código y un despliegue exitoso no confirman, por sí mismos, que haya corrido el siguiente horario real ni que el Push haya aparecido en pantalla. Comprobar el último corte en la aplicación.

**Seguridad:** nunca pegar estos cinco valores ni claves privadas en el chat, ni escribirlos dentro de archivos visibles del repositorio; guardarlos como secretos de GitHub. GitHub enmascara los secretos en los registros. Tras la configuración, las claves push se generan solo una vez y se conservan entre despliegues para no inutilizar las suscripciones.


## Publicación manual alternativa (solo si deseas usar un PC)

1. Desde un PC con Node.js, descarga o clona el repositorio y abre la carpeta piloto-push.
2. Ejecuta: npm install
3. Inicia sesión en Cloudflare con: npx wrangler login
4. Crea namespaces con: npx wrangler kv namespace create SUBSCRIPTIONS
5. Y: npx wrangler kv namespace create ALERTS
6. Sustituye los dos valores REEMPLAZAR_ID_* en wrangler.jsonc por los IDs devueltos.
7. Genera un par de claves VAPID nuevas: npx web-push generate-vapid-keys --json
8. Crea el Worker primero con: npm run deploy
9. Agrega los cinco secretos por separado:
   - npx wrangler secret put VAPID_PUBLIC_KEY
   - npx wrangler secret put VAPID_PRIVATE_KEY
   - npx wrangler secret put VAPID_SUBJECT
   - npx wrangler secret put ENROLL_CODE
   - npx wrangler secret put ADMIN_TOKEN
10. Para VAPID_SUBJECT proporciona un correo real en formato mailto:usuario@dominio.ec (no localhost). Para ENROLL_CODE y ADMIN_TOKEN usa dos códigos aleatorios fuertes y diferentes, no los publiques ni los agregues al repositorio.
11. Ejecuta: npm run deploy

La terminal entrega una dirección HTTPS terminada en workers.dev.

## Primera prueba en iPhone

1. Abre esa dirección HTTPS en Safari.
2. Pulsa Compartir → Añadir a pantalla de inicio. Habilita Abrir como app cuando corresponda.
3. Abre el icono Vigilancia Santo Domingo.
4. Introduce el **código individual SD-…** asignado por el administrador y pulsa Activar notificaciones. Pulsa Permitir.
5. **Solo el administrador**, desde el panel desplegable, puede ingresar ADMIN_TOKEN y pulsar Enviar notificación de prueba.
6. Bloquea el iPhone y observa si llega. Al tocarla debe mostrar PRUEBA TÉCNICA, ubicación, hora, fuente y recomendación.

El contador acceptedByPushService confirma únicamente recepción por el servidor Push; **no demuestra llegada a la pantalla**. Comprueba el iPhone físicamente. El sonido y las alertas con pantalla bloqueada dependen de los ajustes de Notificaciones, Concentración y conexión.

## API

GET /api/health: informa si está configurado.
GET /api/config: expone únicamente la clave VAPID pública.
POST /api/subscribe: registra dispositivo tras comprobar el código.
POST /api/unsubscribe: elimina el dispositivo.
POST /api/test: genera una prueba fija, requiere cabecera x-admin-token.
GET /api/alerts/ID: devuelve el detalle correspondiente.
POST /api/publish: requiere administrador; solo para futuras integraciones verificadas. Recibe los campos verified=true, importance=alta|critica, eventKey, title, body, location, source, observedAt (fecha ISO 8601) y recommendation.

La validación del campo verified NO sustituye un proceso de verificación independiente: cuando se construya el monitor, este deberá comprobar que cada dato viene realmente de su fuente original. No es correcto anunciar como reales alertas provenientes de valores simulados o sin mediciones confirmadas.

## Vigilancia y continuidad

- Cron autónomo Cloudflare: mediciones locales de lluvia (cinco estaciones), nivel del río Damas SAT 2/3 y UV **solo si está medido**. Activaciones por escalamiento verificado, no por mera consulta de cada minuto.
- Consulta oficial INAMHI/SNGR: GitHub Actions independiente; sus horarios pueden retrasarse. No confundir “fuente consultada” con “advertencia oficial vigente”.
- Diagnóstico de estado: `/api/vigilancia/status` distingue datos desactualizados, fuentes faltantes y fallos de aceptación Push. `/api/cantonal` ofrece informe con hora y antigüedad.
- Las notificaciones aceptadas por el servicio Push **no acreditan llegada al iPhone**; comprobar físicamente permiso, modos de concentración, conexión, batería y recepción.
- Los informes jamás deben extrapolar cinco estaciones a todo el cantón, ni confundir nivel técnico SAT con desbordamiento confirmado.

## Seguridad y costos

El Worker y Workers KV pueden comenzar con el nivel gratuito de Cloudflare sujeto a límites. El costo real depende del uso, del número de fuentes y de la carga de trabajo; al ampliar a 20 dispositivos puede requerirse un plan pago. No alojar en servidores del BCBSD.

El máximo de 20 altas se controla por KV, que tiene consistencia eventual; múltiples altas exactamente simultáneas podrían exceder ese límite. Antes de operar a escala, usar alta transaccional/invitaciones individuales, auditoría y revocación. Sistema complementario: no reemplaza ECU 911 ni el SAT oficial.


## Categorías nuevas: cierres viales, colapsos y accidentes graves

Estas categorías se integran al MISMO sistema de notificaciones (hasta 20 celulares), sin WhatsApp ni mapas.

- **🚧 Cierre vial**: cierre total, parcial o paso controlado por causa confirmada. Informar vía, sector/km, condición y recomendación.
- **🪨 Colapso vial**: caída de puente, socavamiento de calzada, hundimiento o deslizamiento que interrumpa el tránsito.
- **🏚️ Colapso estructural**: fallo de edificación o infraestructura importante, con afectación verificada.
- **🚑 Accidente grave**: siniestro de tránsito con bloqueo significativo, riesgo para personas o afectación importante; NO informar accidentes menores sin relevancia operativa.
- **✅ Restablecimiento**: avisar reapertura o cambio importante del estado solamente cuando haya confirmación de fuente confiable.

Fuentes candidatas: reportes verificados de organismos competentes, Policía, MTOP, GAD, Prefectura y entidades de tránsito. ECU 911 no es una fuente directa conectada. **No hay una conexión activa a estas fuentes en este piloto**. Una mención comunitaria sin corroboración es preliminar y no activa automáticamente una alerta.

Cada aviso debe incluir ubicación/sector, hora local Ecuador, entidad que confirma, referencia verificable y recomendación. La API exige los campos category, roadSection, impact, status y verificationReference para estas categorías.

Categorías de API: cierre_vial, colapso_vial, colapso_estructural, accidente_grave.

Impactos admitidos: cierre_total, cierre_parcial, paso_controlado, interrupcion, riesgo_estructural, otro_impacto.
Estado del evento: activo o restablecido.

La API diferencia eventKey + categoría + estado + impacto para evitar avisos duplicados durante seis horas, permitiendo comunicar un restablecimiento de una vía previamente cerrada.

### Ejemplo ilustrativo: NO EXISTE NINGÚN CIERRE CONFIRMADO

> 🚧 PRUEBA TÉCNICA — Cierre de vía, sector Alluriquín.
>
> Se detectó un cierre importante **ficticio** para comprobar el formato. La alerta real debe indicar tramo, fecha/hora, fuente oficial, evidencia y acción preventiva.

La vigilancia automática de novedades viales solo existirá cuando una tarea ejecutada en la nube consulte efectivamente fuentes verificables y procese los eventos. La inmediatez depende de la frecuencia de consulta o de que el proveedor emita eventos automáticos.

