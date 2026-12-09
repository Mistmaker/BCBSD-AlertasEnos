# Vigilancia BCB-SD

Se consulta cada hora (minuto 07 UTC, también minuto 07 en Ecuador). GitHub Actions puede retrasar las ejecuciones. Envía solamente novedades a la persona previamente configurada en `WHATSAPP_DESTINATARIO`; no envía a grupos.

## Observaciones

- Cinco estaciones activas: RPAS, Santa Martha, Abraham Calazacón, Santa María del Toachi y Alluriquín. Se excluye la estación móvil ambient-4 desactualizada.
- Intensidad publicada en la API institucional `hourlyRain`, en mm/h según la interfaz institucional. `dailyRain` es un acumulado separado y no dispara avisos de intensidad.
- Escala continua: débil 0–<10; moderada 10–<20; fuerte 20–<42; muy fuerte 42–<70; extrema ≥70 mm/h. Cero se registra como sin lluvia. Las notificaciones comienzan en fuerte, con reaviso por aumento de categoría y restablecimiento del ciclo cuando baja de fuerte.
- SAT 2 y SAT 3: ascenso entre lecturas nuevas y vigentes. El primer dato o una separación mayor a 90 minutos crea una referencia, sin afirmar ascenso. Lecturas de río mayores a 20 minutos y estaciones mayores a 30 minutos se rechazan.
- Aviso combinado cuando Alluriquín registra lluvia fuerte o superior y el Damas sube; las horas de ambas lecturas deben estar separadas como máximo 20 minutos.
- No se deduce desbordamiento por un ascenso y no se activan sirenas ni órdenes de evacuación.

## Avisos oficiales y territoriales

- INAMHI: feed CAP enlazado desde su web y boletín `advertencia.pdf`, con respaldo de la copia publicada en Alertas Ecuador. Se verifican vigencia, estado Actual, cancelaciones, actualizaciones y territorio. Una etiqueta territorial contradictoria con la geometría no se usa para trasladar severidad al cantón.
- SNGR: publicaciones oficiales recientes, reporte de cuerpos hídricos con fecha de corte y eventos de su servicio geográfico. Solo se notifican registros del cantón con fecha de actualización verificable y reciente. Una publicación oficial se presenta como publicación, sin afirmar que su contenido siga siendo la situación actual.
- Valle Hermoso: novedades explícitas de esa parroquia en SNGR. No se dispone de una estación de nivel del río Blanco validada; no se infiere una crecida allí a partir del Blanco en Quinindé o del Damas.
- ECU 911: excluido de las consultas y avisos por petición del usuario.
- Google, MSN y SMS: no están conectados a una API autorizada de las notificaciones del teléfono. Sus avisos no se dan por leídos. Los avisos oficiales de INAMHI/SNGR se consultan directamente.

## Continuidad y envío

El historial anterior del Damas se conserva y se migra; el historial integral, las claves de avisos aceptados y la cola pendiente se conservan en el artefacto `historial-damas`, incluso ante errores de fuente o de Meta. No se sobrescribe un historial corrupto. El sistema vuelve a intentar avisos pendientes mientras sigan vigentes, evitando repetir los aceptados. Un fallo de red ambiguo tras una aceptación por Meta puede producir un duplicado; no hay garantía transaccional entre Meta y GitHub.

La recepción de un identificador `wamid` confirma aceptación por Meta, no entrega al teléfono. Meta puede rechazar texto libre fuera de su ventana de atención; se necesitaría una plantilla aprobada para superar ese bloqueo. Las credenciales se leen de los tres secretos existentes y no se guardan en código ni en registros.

Las pruebas usan remitentes simulados y no envían WhatsApp. Las ejecuciones de código publicadas por `push` son de verificación sin envíos, excepto el commit autorizado de comprobación `[verificar-envio-real]`, que envía exclusivamente avisos reales y vigentes. La ejecución programada envía novedades reales.

Una fuente caída se registra como no disponible, no como “sin novedades”. El proceso devuelve error si alguna fuente no responde, preserva el historial y puede enviar novedades verificadas de las otras fuentes. Es necesario revisar esos fallos y mantener un respaldo operativo: esta programación no sustituye la vigilancia institucional.
