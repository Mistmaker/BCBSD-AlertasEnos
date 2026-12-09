# Orden aprobada: comunicados preventivos a la comunidad por lluvia

Registro: 16 de octubre de 2026, 08:05, America/Guayaquil (UTC−5).
Proyecto: vigilancia-santo-domingo-piloto. Canales: aplicación y Telegram.

## Estado y alcance

El usuario aprobó y pidió guardar esta orden para su implementación.
Este documento registra el requisito; NO activa por sí mismo un envío ni un
nuevo proceso automático. Los reportes agrupados de lluvia existentes siguen
con sus reglas actuales hasta implementar, probar y desplegar esta extensión.
No reenviar automáticamente el episodio de la noche anterior sin registros
instrumentales suficientes para reconstruirlo.

No modificar SAT 2, SAT 3 ni ningún componente del río Damas: umbrales,
ascensos, frecuencias, mensajes, sonidos y notificaciones. Tampoco cambiar
INAMHI, vías, Waze, interfaz, permisos ni los mecanismos de envío existentes.

## Dos motivos del comunicado

1. DESPUÉS DEL EPISODIO: emitir un comunicado de información y concienciación
   después de lluvias fuertes y persistentes, una vez confirmado su cese con
   nuevas lecturas válidas. Usar la confirmación existente de 10 minutos;
   ausencia de datos o repeticiones no confirman el fin. Si siguen lloviendo
   otras estaciones, precisar los sectores donde terminó y aquellos donde
   continúa. Nunca anunciar el fin general de la lluvia a partir de una sola
   estación. Un solo comunicado posterior por episodio, agrupando los cierres
   que coincidan. El fin de la lluvia NO significa el fin del riesgo.
2. DURANTE LLUVIA EXTREMA: emitir un comunicado preventivo al detectarse una
   intensidad válida de 70 mm/h o más en cualquier estación, sin esperar su
   finalización. Identificar la estación y el período de medición. No volver a
   emitirlo en cada consulta; coordinarlo con los avisos agrupados existentes
   para evitar notificaciones equivalentes duplicadas.

La clasificación individual sigue siendo: 0 sin lluvia, >0–<11 leve,
11–<20 moderada, 20–<42 fuerte, 42–<70 muy fuerte y >=70 extrema.
Para el primer motivo, el mínimo de persistencia que define un episodio
«fuerte y constante» aún no está cuantificado por el usuario. Debe quedar
expreso y parametrizable al implementar; NO afirmar que existe un umbral de
duración ya aprobado. No cambiar las frecuencias de los reportes actuales.

## Encabezado y bloque instrumental aprobados

🌧️ BCB-SD | INFORMACIÓN Y PRECAUCIONES POR LLUVIAS
📅 [Fecha] · [Hora de Ecuador, formato 24 horas]

Después del episodio:
Las estaciones monitoreadas registraron lluvias durante el episodio reciente
en [sectores].

Durante el episodio:
Las estaciones monitoreadas registran lluvias en [sectores].

🌧️ Promedio de lluvia horaria: [X] mm/h entre [N] estaciones con datos vigentes,
correspondiente a [fecha y hora del corte].
💧 Acumulado promedio de hoy: [X] mm, desde las 00:00.
📍 Mayor intensidad registrada durante el episodio: [Estación], con [X] mm/h,
a las [fecha y hora].
📍 Mayor acumulado de hoy: [Estación], con [X] mm.

## Interpretación y calidad de las cifras

- El promedio es descriptivo de estaciones, no una precipitación territorial
  uniforme ni un promedio ponderado por superficie. Incluir ceros válidos y
  declarar el número de estaciones; excluir ausentes y desactualizadas.
- Cada estación mantiene su intensidad y clasificación independientes. NUNCA
  usar ese promedio para activar, suprimir ni reducir alertas individuales.
- No mezclar una tasa instantánea con una media de la última hora sin aclarar
  la base y asegurar ventanas compatibles. Si la fuente solo entrega lluvia
  horaria acumulada, identificarla como media de una hora.
- En un mensaje posterior no presentar el promedio actual (que puede ser cero)
  como la intensidad del episodio. Indicar el corte y período al que pertenece.
- El máximo del episodio necesita historial persistente observado: no se puede
  reconstruir con la última lectura ni confundir con el máximo entre estaciones
  en un solo corte. Si falta historial, declarar la limitación o ajustar la
  etiqueta al período efectivamente observado; no inventar valores.
- «Acumulado de hoy» solo si se verificó el período desde las 00:00 Ecuador.
  Promediar únicamente estaciones con ese período comparable e indicar N si
  difiere del número usado para lluvia horaria. Para períodos desconocidos,
  identificar el acumulado de la fuente y su limitación; no denominarlo de hoy.
- No atribuir inundaciones, desbordamientos, daños o afectaciones a las cifras
  de lluvia sin evidencia adicional. Separar pronóstico de observación.

## Recomendaciones aprobadas: técnicas, cercanas y emotivas

Aunque deje de llover, pueden persistir acumulaciones de agua, crecidas de ríos
e inestabilidad en los terrenos.

🏠 Revisa tu vivienda: observa filtraciones, grietas nuevas o movimientos del
terreno. Limpia canaletas y desagües únicamente cuando sea seguro; evita subir
a techos durante la lluvia.

🌊 Aléjate de zonas peligrosas: no cruces calles inundadas, ríos ni quebradas
crecidas. Evita permanecer junto a riberas, taludes y sectores con antecedentes
de deslizamientos.

🎒 Prepara tu mochila de emergencia: incluye agua, alimentos no perecibles,
linterna, radio, botiquín, medicamentos y copias protegidas de documentos.
Considera las necesidades de niñas, niños, personas mayores y personas con
discapacidad.

🗺️ Revisa tu plan familiar y el plan comunitario de emergencia: reconoce rutas
de evacuación, puntos de encuentro y contactos de apoyo. Comprueba que las
rutas estén transitables y coordina con tus vecinos la asistencia a quienes
necesiten ayuda.

🚗 Planifica tus desplazamientos: verifica restricciones y rutas alternativas.
No ingreses a tramos cubiertos por agua ni retires señalización de seguridad.

📢 Mantente informado: sigue las indicaciones oficiales y comparte información
verificada. Ante una emergencia, llama al ECU 911.

💜 Prepararnos también es una forma de cuidar a quienes amamos. Una familia
organizada y una comunidad unida pueden actuar a tiempo.

Durante lluvia extrema, adaptar la frase inicial al evento en curso y priorizar
protección inmediata; no indicar que la lluvia terminó.

## Entrega y verificación necesarias antes de activar

Persistir el episodio, máximos y comunicados emitidos; conservarlos al reiniciar.
Reutilizar los recibos y reintentos independientes por canal sin duplicar la
entrega ya aceptada. Mostrar el comunicado íntegro en el detalle de la app y
Telegram. Una aceptación del proveedor no acredita recepción física.

Probar: extremos y decimales, lluvia localizada, cese escalonado, datos ausentes
y repetidos, pausas, medianoche, períodos diarios incompatibles, historial
incompleto, reinicios, concurrencia y fallos independientes de aplicación y
Telegram. Verificar expresamente que el SAT conserva su funcionamiento exacto.

No declarar esta función activa hasta completar implementación, pruebas y
comprobación del despliegue.
