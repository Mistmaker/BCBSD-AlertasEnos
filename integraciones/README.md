# Puente de análisis BCB-SD — ChatGPT y Claude

## Objetivo
Permitir consultas de solo lectura al Worker de vigilancia, manteniendo al Worker como única autoridad operativa. GitHub Actions mantiene su respaldo independiente y la aplicación PWA sigue sin depender de modelos de IA.

## Seguridad
Las rutas GET `/api/integrations/chatgpt/summary` y `/api/integrations/claude/summary` permanecen desactivadas hasta configurar respectivamente `CHATGPT_BRIDGE_TOKEN` y `CLAUDE_BRIDGE_TOKEN` en Cloudflare Secrets. Los tokens son diferentes y no se comparten. No reutilizar `ADMIN_TOKEN`, las claves VAPID o las claves de las estaciones. El resumen no incluye suscripciones, IP, credenciales, registros personales ni endpoints Push. Activar únicamente tras pruebas y revisión.

## Claude
Se prepara una ruta exclusiva de lectura para Claude con una clave distinta. Para conexión real en la interfaz Claude será necesario crear un cliente compatible o un conector remoto/MCP con autorización y controles apropiados. Este código no conecta automáticamente tu cuenta Claude. **No entregar el secreto del puente de ChatGPT a Claude**. Crear una credencial y una integración independientes.

La suscripción de Claude no constituye acceso automatizado a la API de Anthropic. El uso de la API puede requerir pago independiente. Es posible utilizar un conector remoto de Claude para consultar datos, sujeto a los permisos y a la configuración del usuario.

## Reglas operativas
- Cloudflare valida, identifica cambios y envía las notificaciones sin esperar respuesta de los modelos.
- GitHub ejecuta el respaldo de vigilancia y pruebas; no usa el token de IA.
- ChatGPT y Claude solo analizan información de lectura, con marca temporal, origen y estado de vigencia.
- Nunca enviar avisos automáticos de apertura o cierre vial solo por el texto generado por un modelo. Exigir evidencias oficiales fechadas.
- Priorizar el dato observado de estaciones y SAT; no confundir pronóstico con mediciones.
- Ante caídas de cualquier proveedor de IA, no interrumpir el monitoreo ni su envío Push.

## Activación
No habilitar esta integración automáticamente con el despliegue. Registrar el secreto exclusivo y configurar el cliente autorizado en un cambio aparte con pruebas y aprobación del administrador.

## Estado actual y límites
- Los endpoints son **opcionales y están cerrados por defecto** (404 sin secreto): no se ha vinculado ninguna cuenta ChatGPT ni Claude.
- El conjunto expuesto se limita a resumen meteorológico, estado de vigilancia y vías; no devuelve registros personales, contraseñas, credenciales de sensores ni suscripciones.
- Para uso desde un asistente se necesita instalar/configurar explícitamente un conector autorizado. No compartir tokens en el chat ni ponerlos en archivos del repositorio.
- No utilizar suscripciones ChatGPT/Claude como sustituto de créditos API; las API son independientes.
- Los feeds públicos que bloqueen el acceso automático deben reflejarse como fuentes no disponibles, no inventarse una actualización.
