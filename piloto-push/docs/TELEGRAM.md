# Telegram como canal adicional de Vigilancia Santo Domingo
WhatsApp queda desactivado en los monitores Python. Las notificaciones Web Push de la aplicación siguen independientes.

## Activación
En Cloudflare, abrir el Worker vigilancia-santo-domingo-piloto → Settings → Variables and Secrets.
Guardar como secretos:
- TELEGRAM_BOT_TOKEN: token del bot propio creado en https://t.me/BotFather.
- TELEGRAM_CHAT_IDS: dos identificadores numéricos separados por coma: chat personal y grupo, confirmados por el administrador. Ejemplo ficticio: 123456789,-100987654321. La configuración antigua TELEGRAM_CHAT_ID sigue admitida si no existe TELEGRAM_CHAT_IDS.
- TELEGRAM_ENABLED: true.
No pegar tokens en código, capturas o chats.

Para destino personal: abrir el bot y pulsar Iniciar (/start). Para grupo: añadir el bot y permitirle enviar mensajes; para canal, darle permiso de publicación. Confirmar destino antes de activar.

## Operación
Cloudflare encola las nuevas alertas publicadas y revisa pendientes cada minuto.
Telegram no condiciona la aceptación Web Push ni sus reglas de sensores.
El mensaje incluye título, observación, sector, hora Ecuador, fuente, recomendación y botón al detalle.
Avisos UV incluyen la ilustración /uv-proteccion.png; si Telegram rechaza la foto, se intenta texto.
No se envían alertas de prueba ni lecturas instrumentales vencidas. No se reenvía historial anterior al configurar.
Registro de entrega independiente por destino (un fallo en grupo no repite el mensaje personal), intentos limitados y espera progresiva (incluido 429).
Un timeout de red puede producir un duplicado si Telegram aceptó el mensaje pero se perdió la respuesta; no se garantiza entrega exactamente una vez.
Datos de cola privados en KV; /api/telegram/status expone solo configuración y contadores, nunca token ni chat.
Si Telegram devuelve 401 o 403, el intento se descarta y el diagnóstico exige corregir token/permisos antes de futuras alertas.
Si no hay token/chat/habilitación, la aplicación funciona sin Telegram y no realiza llamadas externas.
## Verificación
Consultar /api/telegram/status. configured=true no demuestra recepción física.
La primera prueba real se hará únicamente tras configurar y confirmar chat de destino, identificada como prueba.
