# Respaldo horario para vigilancia BCB-SD

## Motivo
El 11 de octubre de 2026 la vigilancia automática se ejecutó a las 18:38 (Ecuador), después de la hora prevista. En la comprobación de las 19:58 no se había iniciado la revisión siguiente. Una ejecución de `push` no equivale a vigilancia con envío real: sus reportes se generan con `sentEnabled=false`.

## Operación
- Monitor principal: `.github/workflows/vigilancia-push.yml`, cron `12 * * * *` UTC. La hora de inicio puede demorarse o perderse por disponibilidad de GitHub Actions.
- Respaldo: `.github/workflows/respaldo-vigilancia.yml`, cron `47 * * * *` UTC. Comprueba el historial **real de ejecuciones schedule** del workflow principal.
- Si hubo una revisión schedule exitosa o en proceso durante los últimos 50 minutos, el respaldo no hace nada.
- Si no la hubo o todas las recientes fallaron, solicita una ejecución `workflow_dispatch` del monitor principal con `enviar_alertas=true`.
- Se conserva el mecanismo existente de antirrepetición del monitor y Worker; el respaldo no altera los umbrales ni las fuentes.
- El respaldo también se comprueba cuando el código del propio respaldo se publica a `main`, de modo que una instalación nueva puede recuperar una vigilancia omitida sin esperar otro ciclo.
- Desde la aplicación la situación cantonal se marca como desactualizada al superar 75 minutos. El botón **Actualizar información** vuelve a leer lo publicado, pero no obliga a las estaciones a emitir lecturas nuevas.

## Limitaciones y seguridad
El respaldo utiliza la misma infraestructura GitHub Actions: **mejora la continuidad pero no garantiza ejecución puntual**. No sustituye la vigilancia directa del SAT ni la coordinación con ECU 911 y las entidades competentes. Las notificaciones siguen enviándose **solo por eventos nuevos o escalamiento verificables**; una ejecución normal sin novedades no produce una notificación de rutina.

Para forzar una vigilancia real inmediata desde GitHub, abrir **Vigilancia Push SAT y estaciones → Run workflow**, seleccionar `enviar_alertas=true` y confirmar. No usar el botón de prueba con alertas ficticias.

Comprobar el registro de la ejecución: `sentEnabled: true`, `accepted`, `deliveryErrors`, `cantonalStatus`. La aceptación por Apple/Google no prueba recepción en la pantalla del dispositivo. El estado del informe cantonal no sustituye la evaluación de amenazas del territorio.
