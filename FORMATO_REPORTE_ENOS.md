# Reporte ENOS de Vigilancia Santo Domingo BCB-SD

El aviso en la pantalla bloqueada del iPhone/Android es breve. Al tocarlo, la aplicación abre un reporte institucional elaborado **para la consulta que originó el aviso**. Los siete apartados se construyen con mediciones y eventos del mismo ciclo; **no representan una evaluación integral del COE**.

## Formato de lectura
**🚨 ALERTA ENOS – SANTO DOMINGO**

**Fecha:** hora de generación en Ecuador, distinta de la hora de cada medición.

**⚠️ ADVERTENCIA OFICIAL VIGENTE:** alertas INAMHI/CAP o boletines verificados del ciclo. Si no hay boletín nuevo confirmado se indica expresamente, sin afirmar que no existan otros avisos vigentes.

**🌧️ SITUACIÓN CANTONAL:** mediciones de lluvia horaria por estación y niveles de SAT 2 y SAT 3 cuando las fuentes sean válidas. Es un muestreo local, no una extrapolación al cantón.

**🌦️ TENDENCIA METEOROLÓGICA:** únicamente cambios de los valores horarios observados entre dos mediciones verificadas y cercanas. **No predice** lluvia posterior; para pronósticos se remite al INAMHI.

**🟠 ALERTAS SNGR:** publicaciones oficiales nuevas confirmadas durante esa ejecución. Sin nuevo evento validado no significa que no haya peligros.

**🚨 NOVEDADES E INCIDENTES:** incluye inundaciones, deslizamientos, aluviones, movimientos en masa, colapsos estructurales y viales, accidentes de tránsito, socavones, socavamientos, hundimientos y cierres o restricciones, si una fuente los documenta. El sistema **no inventa** gravedad, cierres ni cifras de afectación. La integración directa de ECU 911 no está activa: los accidentes y cierres solo podrán aparecer si constan en los registros oficiales ya consultados.

**📡 FUENTES COMPLEMENTARIAS:** indica cuáles fuentes se consultaron, cuáles no pudieron validarse y que ECU 911 todavía no está conectado.

**🚒 RECOMENDACIÓN OPERATIVA:** pautas preventivas por tipo de aviso; confirmar novedades territoriales con ECU 911, responsables locales, administraciones viales y mando operativo.

## Seguridad y límites
- No se envía una nueva notificación por cada repetición de una misma lectura o evento; se respetan los mecanismos existentes de antirrepetición.
- Las informativas (por ejemplo lluvia leve o UV 7) llegan como **AVISO ENOS** en pantalla bloqueada, las prioritarias como **ALERTA ENOS**.
- El encabezado del reporte al abrir conserva el formato solicitado, e incluye aviso de que es información preventiva automática, no declaratoria oficial.
- Los datos del reporte se validan y se almacenan junto con la notificación durante 14 días. La interfaz los imprime como texto y no como HTML ejecutable.
- Si una fuente no se recibe, queda indicada como no verificada; nunca se transforma automáticamente en «sin emergencias».
- La vigilancia horaria de GitHub puede retrasarse y no sustituye el SAT, protocolos de verificación en campo ni comunicación operativa 24/7.
