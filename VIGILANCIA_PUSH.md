# Vigilancia Push operativa: SAT 2, SAT 3 y cinco estaciones

Implementación inicial del 11 de octubre de 2026.

## Aplicación de destino
https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev

El destino usa el Worker Push ya instalado en el iPhone. La vigilancia consulta las fuentes desde GitHub Actions, no desde la aplicación móvil.

## Automatización
- Archivo: `.github/workflows/vigilancia-push.yml`.
- Horario: cada hora al minuto 12 UTC / Ecuador; GitHub Actions puede retrasar o no ejecutar una corrida. No sustituye vigilancia operativa institucional continua.
- La ejecución por push ejecuta pruebas y consulta fuentes en vista previa, sin emitir alertas. Su historial se guarda separado del operativo.
- El cron genera alertas únicamente con datos reales verificados y `ADMIN_TOKEN` presente como secreto de GitHub.
- Una ejecución manual sin marcar `enviar_alertas` es de vista previa; si se marca, envía solamente alertas reales verificadas.
- Las mediciones se aceptan solamente si provienen de JSON con identificador y fecha válida. La falta de datos se informa como fallo, jamás como ausencia de riesgo.

## SAT Río Damas
- SAT 2 (locid 101) y SAT 3 (locid 102): **ascenso confirmado entre dos lecturas nuevas y vigentes del mismo sensor**, sin umbral fijo de nivel ni incremento mínimo.
- Lecturas con antigüedad superior a 20 minutos se rechazan.
- La primera lectura establece una referencia; no genera por sí sola un aviso de ascenso. Se conservan los niveles medidos, las horas y la fuente en el mensaje.
- Cada ascenso nuevo puede generar un aviso. Las lecturas iguales, los descensos, las marcas repetidas y las interrupciones sin referencia reciente no generan avisos nuevos. El mismo ascenso se deduplica; un envío rechazado se reintenta mientras la evolución continúe siendo compatible.
- No se configura una segunda cota crítica del SAT: está pendiente de validación operativa.

## Lluvia BCB-SD
Se consultan las estaciones `ambient-1, ambient-2, ambient-3, ambient-5, ambient-6`, usando **hourlyRain** (mm/h), no `dailyRain`. Se rechazan lecturas anteriores a 30 minutos y estaciones marcadas como `stale`.

- **0 mm en la última hora:** sin lluvia detectada; no se envía aviso.
- **Leve: >0–10 mm** en números enteros (matemáticamente `0 < mm < 11`): aviso informativo.
- **Moderada: 11–19 mm** (`11 <= mm < 20`): aviso informativo.
- **Fuerte: 20–41 mm** (`20 <= mm < 42`): aviso preventivo.
- **Muy fuerte: 42–69 mm** (`42 <= mm < 70`): aviso de atención alta.
- **Extrema: ≥70 mm** (`mm >= 70`): aviso crítico.

Los umbrales se presentan al usuario en rangos enteros; las lecturas con decimales inferiores al umbral siguiente pertenecen al intervalo anterior. Por ejemplo, 10,9 mm se clasifica como leve y 11,0 mm como moderada.

Estas bandas constituyen una **clasificación operativa configurable**, no los umbrales meteorológicos oficiales ni una declaratoria institucional de emergencia. El dato `hourlyRain` es la **precipitación acumulada durante la última hora**, por tanto debe expresarse como «mm en la última hora», sin afirmar que mide intensidad instantánea ni que acaba de comenzar a llover. El sistema revisa las lecturas al ejecutarse la tarea programada, no de manera continua. La alerta inicial se emite desde la primera medición positiva y después solo cuando escala a una categoría superior. Una lectura válida de 0 mm rearma el episodio. Las repeticiones de una misma observación no lo rearman.

### Radiación UV
- **UV menor que 7**: registro sin Push.
- **UV 7 y menor que 8**: alto; comunicación informativa con prevención.
- **UV desde 8 hasta menos de 11**: muy alto; aviso preventivo.
- **UV 11 o superior**: extremo; aviso prioritario.

El índice UV debe llegar directamente en el JSON de la estación como campo `uv`, `uvIndex`, `uvi` o `UV`; si la API no lo suministra, el monitor **no inventa un dato UV** ni emite la alerta. La disponibilidad real del dato queda registrada en `uvSources` en el reporte de ejecución. Las bandas de colores son orientativas y **las advertencias de INAMHI/SNGR tienen su propia autoridad y vigencia**.

### Diseño de comunicación
El detalle de cada aviso muestra nivel, color, fuente, lugar, fecha/hora en Ecuador y recomendación. La escala de lluvia y la UV son separadas. Las alertas de prueba siguen indicando claramente que no son emergencias reales.



## Historial y fiabilidad
- Se guarda `historial_push.json` y `verificacion_push.json` como artifact `historial-vigilancia-push` del workflow.
- Se recupera la versión más reciente y se evita un nuevo aviso de un evento ya aceptado; se permite reintentar avisos no aceptados.
- El servidor Push tiene además su propia deduplicación de 6 horas.
- Si el sensor no responde o su lectura queda obsoleta, no se envía un mensaje inventado.
- Una aceptación por Web Push **no prueba** que el iPhone haya recibido la notificación. Comprobarla físicamente en pruebas.
- El sonido de sirena distinto por categoría **todavía no funciona** con la web app de iOS cuando la pantalla está bloqueada. Requeriría integración nativa apropiada.

## Alcance de esta primera conexión Push
Conectados al monitor Push: SAT 2, SAT 3, cinco estaciones, CAP INAMHI, boletín PDF INAMHI/SNGR y registro de incidentes SNGR. Se verifica cobertura territorial y vigencia. CAP permite altas, actualizaciones, prórrogas con referencia al aviso anterior, cancelaciones y fin de vigencia de avisos previamente notificados. Un fallo se registra como fuente no disponible. Los incidentes SNGR no cubren necesariamente todos los accidentes o cierres en los accesos; no se consulta ECU 911. Los boletines PDF se notifican por contenido vigente; su ciclo completo de cancelaciones no está disponible como dato estructurado.

Verificación del 11/10: el JSON meteorológico consultado no expone UV en las cinco estaciones. El umbral está implementado, pero la radiación UV no puede alertar hasta disponer del índice en la fuente. El sonido personalizado en iPhone continúa pendiente.

## Verificar la primera ejecución real
1. Ir a **Actions > Vigilancia Push SAT y estaciones**.
2. Abrir una corrida con evento `schedule`.
3. Comprobar paso `Consultar SAT 2, SAT 3 y cinco estaciones` y artefacto `historial-vigilancia-push`.
4. Leer `verificacion_push.json` (sin claves) para diferenciar `lectura verificada`, `fuente no disponible`, `acceptedByPushService` y `deliveryErrors`.
5. Si se quiere una corrida inmediata, pulsar **Run workflow** y seleccionar `enviar_alertas=true`; solo se notificarán novedades verificadas, incluidos ascensos SAT y escalamiento de lluvia/UV.

Nunca escribir `ADMIN_TOKEN`, `ENROLL_CODE` ni claves VAPID en archivos del repositorio.

