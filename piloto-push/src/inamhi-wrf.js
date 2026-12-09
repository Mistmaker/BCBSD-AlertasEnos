// WRF del visor: pronóstico de un punto de malla virtual, no lluvia medida.
export const WRF_REFRESH_MINUTES=60;
const validMm=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=5000;
export function normalizeInamhiWrf(payload,station,now=new Date()){
 if(payload?.id_estacion_origen!==station.stationId)return {status:'respuesta_no_corresponde',usable:false};
 const series=Array.isArray(payload?.resultados)?payload.resultados.filter(s=>s?.name==='PRECIPITACION'&&s.description==='PRECIPITACION - WRF'&&s.units==='mm'&&s.measure_type==='WRF'):null;
 if(!Array.isArray(series)||series.length!==1||!Array.isArray(series[0].data)||!series[0].data.length)return {status:'sin_pronostico',usable:false};
 const data=series[0].data;
 const valid=data.every(r=>typeof r?.date==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})?$/.test(r.date)&&Number.isFinite(Date.parse(r.date))&&validMm(r.value));
 if(!valid||new Set(data.map(r=>r.date)).size!==data.length)return {status:'pronostico_invalido',usable:false};
 const sorted=[...data].sort((a,b)=>a.date.localeCompare(b.date));
 // Sin zona declarada sólo se determina caducidad si todo el período terminó
 // hace más de 24 h: margen mayor que cualquier desfase de zona terrestre.
 const last=sorted.at(-1).date,lastMs=Date.parse(last.endsWith('Z')||/[+-]\d{2}:\d{2}$/.test(last)?last:last+'Z');
 const expired=lastMs<now.getTime()-86400000;
 return {status:expired?'pronostico_vencido':'metadatos_por_verificar',usable:false,
  source:'https://inamhi.gob.ec/info/',model:'WRF',originStationId:station.stationId,virtualStationId:payload.id_estacion_virtual??null,
  sourceStart:sorted[0].date,sourceEnd:last,sourcePoints:sorted.length,
  issuedAt:null,timezone:null,accumulationPeriodMinutes:null,
  reason:expired?'El período publicado por la fuente ya terminó.':'La fuente no declara emisión, zona horaria y período de acumulación verificables.',
  // No dividir mm entre tres ni sumar: el intervalo entre filas no demuestra
  // el período físico del acumulado. Nunca aplicar el umbral observado de 20 mm/h.
  notificationEligible:false};
}
