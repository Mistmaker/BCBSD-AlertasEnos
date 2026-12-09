# Reportes agrupados de lluvia de las ocho estaciones (5 BCB-SD + 3 complementarias)

Alcance: solamente avisos de lluvia de estaciones. El transporte Web Push,
permisos, sonidos y vibración se reutiliza. No se modificaron los módulos,
reglas, mensajes ni frecuencias de SAT 2/SAT 3, vías, Waze o INAMHI.

## Reglas

Se clasifica el valor sin redondear: 0 sin lluvia, >0 y <11 leve,
11–<20 moderada, 20–<42 fuerte, 42–<70 muy fuerte, >=70 extrema.
La lluvia leve se incluye como contexto de un reporte motivado por otras
estaciones, pero no activa un aviso por sí sola.

El primer ingreso en moderada o superior y cada ascenso de categoría provocan
un reporte inmediato. Los recordatorios son de 60, 30, 15 y 10 minutos,
respectivamente. Se elige el intervalo según la mayor categoría vigente y se
recalcula después de cada reporte. Los valores de cada estación se conservan;
no se promedian estaciones. Las variaciones internas no notifican.

Los descensos y ceses necesitan diez minutos de nuevas lecturas comparables.
Las observaciones repetidas, ausentes o vencidas no confirman persistencia.
El rebote cancela la disminución pendiente. El cierre sólo se comunica para
episodios previamente avisados y no significa que termine el riesgo hidrológico.

El inicio es la primera lectura positiva vista por este coordinador, sin
retrotraerlo a una hora supuesta. Las pausas menores de diez minutos y la
medianoche no reinician el episodio. Una pérdida de seguimiento conserva la
detección, pero marca la continuidad como no comprobada. Se admiten huecos
máximos entre observaciones de 3 minutos en BCB-SD y 7 minutos en las fuentes
complementarias de actualización cada 5 minutos; se pueden ajustar en
`src/rain-group.js` junto con las frecuencias y confirmaciones.

## Significado de las mediciones

Si la fuente entrega `rainRate` numérico, ésa es la intensidad utilizada,
incluido cero; no se toma el máximo con otra ventana de lluvia.
Si sólo entrega el acumulado de la última hora, su valor por una hora es una
intensidad media horaria y se identifica como «media de 1 h», nunca como tasa
instantánea. El acumulado diario no activa categorías, recordatorios ni ascensos.

`dailyrainin` se identifica como «de hoy desde 00:00 Ecuador» únicamente cuando
`lastData.tz` certifica `America/Guayaquil` y la observación corresponde al día
local actual. Para otra zona se identifica el día de la fuente con su zona.
El API nativo actualmente no informa el horario de su acumulado diario: se
presenta como acumulado diario de la fuente, con horario no verificado. No se
reconstruye un total de hoy sin una serie suficiente ni se llama «últimas 24 h».

## Persistencia y entrega

Un único Durable Object SQLite (`RAIN_COORDINATOR`) serializa los cortes de
lluvia. Guarda los episodios, disminuciones, secuencia y próximo recordatorio,
junto con el índice del outbox antes de enviar. Cada reporte tiene clave propia
y los cambios del índice/estado se escriben mediante una transacción.

Se reutilizan `publishDocument`/`sendToDevices` y `queueTelegram`/`drainTelegram`.
Sólo para lluvia agrupada, sus recibos y colas se almacenan consistentemente en
el coordinador. El documento público permanece en KV, en el mismo historial y
detalle de la aplicación. Cada dispositivo y destinatario Telegram tiene su
recibo. Un fallo de un canal no vuelve a enviar al canal ya confirmado. Los
reintentos sobreviven a reinicios y caducan a los 30 minutos; no se fabrican datos.
Una respuesta de proveedor perdida después de aceptar el mensaje sigue siendo
un resultado incierto: ningún transporte utilizado ofrece una transacción
atómica con nuestro almacén. No se promete entrega física exactamente una vez.

Las colas antiguas de avisos individuales se omiten sólo cuando corresponden a
los títulos de lluvia de estaciones sustituidos; el resto del tráfico no cambia.
El respaldo GitHub tampoco puede reintroducir esos avisos individuales a través
de `/api/publish`. Los avisos combinados conservan su camino anterior.

`/api/rain/status` es de sólo lectura: ofrece el último corte, detecciones,
recordatorio siguiente y cantidades pendientes. No dispara notificaciones.

## Reversión

`RAIN_GROUP_ENABLED=false` devuelve el camino anterior de lluvia de estaciones
sin tocar SAT ni retirar el namespace. Las alarmas de reintento agrupadas se
detienen con ese indicador. Mantener el binding/migración evita eliminar datos
persistentes. Volver a `true` reactiva la agrupación; los reportes vencidos no
se entregan. `keep_vars=true` conserva las variables existentes del Worker.

## Comprobaciones

`node --test test/rain-group.test.mjs test/rain-coordinator.test.mjs` cubre
límites decimales, agrupación, escaladas, recordatorios, descensos y cierres,
datos repetidos/ausentes, medianoche, persistencia, simultaneidad y entrega
independiente. También compara exactamente mensajes y estado SAT con el
coordinador activado/desactivado. Ejecutar además toda la suite existente.
