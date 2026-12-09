# Encabezado con ciudad y SAT — propuesta interna

Preparado sobre main 55646c06b9f53d69ed4eeb80cd5aac13afbb7ae6. No publicado en Cloudflare y sin cambios en main.

- Conserva el resumen dinámico de lluvia, logos, títulos, nube y navegación.
- Ciudad sutil mediante SVG; sin nuevos archivos gráficos ni referencias externas.
- En PC: resumen meteorológico y dos SAT alineados con igual altura.
- En celular: dos tarjetas SAT compactas, sin fondo blanco, encima de los logos.
- Datos SAT obtenidos por GET /api/river-visual, sólo desde el estado ya persistido. No consulta sensores, no escribe KV ni genera mensajes.
- Muestra la hora de cada sensor en Ecuador, toma los umbrales de la configuración existente y oculta el valor al cumplir 30 minutos sin lectura vigente.
- Cada tarjeta abre Situación. Sin cambios en reglas, programación, Telegram, Push o usuarios.

Validación: 376 pruebas. Revisión visual en navegador y publicación en producción pendientes de la revisión de esta versión interna.
