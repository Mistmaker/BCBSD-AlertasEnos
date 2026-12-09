// Reportes de campo facilitados por el administrador, separados de sensores y pronósticos.
// Se muestran en Situación › Novedades e incidentes y caducan a las 72 h del evento.
// Solo presentación: un reporte de campo NO genera Push ni Telegram por sí mismo.
// Reporte del incendio de la Cooperativa 9 de Diciembre (13/10/2026) retirado el 19/10/2026.
export const FIELD_REPORTS=[
 {id:'luz-de-america-vendaval-20261021',
  title:'🌬️🏠 REPORTE INICIAL DE VENDAVAL · LUZ DE AMÉRICA',
  eventAt:'2026-10-21T12:10:00-05:00',receivedAt:'2026-10-21T12:25:00-05:00',
  location:'Frente a la escuela 13 de Abril, parroquia Luz de América, cantón Santo Domingo, provincia Santo Domingo de los Tsáchilas – Zona 4',
  background:'Producto de fuertes vientos, se produjo el desprendimiento del techo de una vivienda de dos pisos del sector.',
  situation:'La familia permanece en la vivienda (corte de monitoreo: 21/10/2026 – 12:25).',
  impacts:'1 familia afectada — EN ATENCIÓN. 1 vivienda afectada — EN ATENCIÓN.',
  response:'El Cuerpo de Bomberos acudió al sitio, confirmó el evento y brindó recomendaciones. La SNGR coordinó con la UGR del GAD Santo Domingo la inspección del lugar y la evaluación de daños y necesidades.',
  recommendation:'Ante vientos fuertes, asegura techos y objetos sueltos, aléjate de árboles, postes y cubiertas inestables, y reporta emergencias al ECU 911.',
  source:'ECU 911 / Cuerpo de Bomberos / UMEVA. Reporte elaborado por: Juan Carlos Alulima – Operador SNGR CZ4.',
  note:'Información preliminar sujeta a actualización.'},
 {id:'alluriquin-deslizamiento-20261019',
  title:'⚠️ INFORMACIÓN PREVENTIVA · DESLIZAMIENTO EN ALLURIQUÍN',
  // La fuente indica «madrugada del 19/10/2026», sin hora exacta.
  eventAt:'2026-10-19T00:00:00-05:00',eventLabel:'madrugada del 19 oct 2026 (hora exacta no informada)',
  receivedAt:'2026-10-19T00:00:00-05:00',receivedLabel:'19 oct 2026',
  location:'Unión del Toachi, parroquia Alluriquín, cantón Santo Domingo',
  background:'Las precipitaciones registradas durante la madrugada habrían provocado un deslizamiento de tierra que afectó una vivienda, ocasionando el colapso de una de sus paredes.',
  situation:'La familia permanece en la vivienda afectada y no se reportan precipitaciones en el sector.',
  impacts:'1 familia afectada y 1 vivienda afectada, ambas pendientes de evaluación.',
  response:'La SNGR coordinó con la Unidad de Gestión de Riesgos del GAD Municipal la evaluación de daños y necesidades. El GAD Parroquial de Alluriquín confirmó el evento.',
  recommendation:'Evitar permanecer cerca de paredes afectadas y taludes inestables. Se recomienda la evaluación técnica de la seguridad de la vivienda y la coordinación de medidas de protección para sus ocupantes.',
  source:'UMEVA / GAD Parroquial de Alluriquín – SNGR CZ4.',
  note:'Información preliminar sujeta a actualización.'}
];
const fmt=stamp=>new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',dateStyle:'short',timeStyle:'short',hour12:false}).format(new Date(stamp));
export function fieldReportsForSituation(now=new Date(),reports=FIELD_REPORTS){
 return reports.filter(r=>Number.isFinite(Date.parse(r.eventAt))&&
   Date.parse(r.receivedAt)<=now.getTime()&&Date.parse(r.eventAt)<=now.getTime()&&
   now.getTime()-Date.parse(r.eventAt)<=72*3600000); // vigencia: 72 h
}
export function fieldReportText(reports=[]){
 return reports.map(r=>r.title+'\nFecha del evento: '+(r.eventLabel||fmt(r.eventAt)+' (Ecuador)')+'.\n'+
  'Ubicación: '+r.location+'.\nAntecedentes: '+r.background+'\nSituación reportada: '+r.situation+
  '\nAfectaciones: '+r.impacts+'\nAcciones de respuesta: '+r.response+
  (r.recommendation?'\nRecomendación preventiva: '+r.recommendation:'')+
  '\nFuente: '+r.source+
  '\nIncorporado: '+(r.receivedLabel||fmt(r.receivedAt)+' (Ecuador)')+'.'+
  (r.note?' '+r.note:'')).join('\n\n');
}
