import {normalizeInamhiWrf,WRF_REFRESH_MINUTES} from './inamhi-wrf.js';
// Identificadores automáticos comprobados en el catálogo público del visor.
// Referencias territoriales del usuario; no equivalen a cuencas validadas.
export const INAMHI_SOURCE='https://inamhi.gob.ec/info/';
export const INAMHI_API='https://inamhi.gob.ec/api_visor';
// Vigencia 180 min: el visor publica la hora acumulada con 2–3 h de retraso (comprobado 27/10/2026).
export const INAMHI_RAIN_RULES=Object.freeze({intervalMinutes:5,freshMinutes:180,futureToleranceMinutes:5});
export const INAMHI_STATIONS=Object.freeze([
 {code:'M1262',stationId:65597,name:'La Palma',entity:'INAMHI',lat:-0.314170,lon:-78.933610,altitudeReported:902,location:'Parte alta de Alluriquín'},
 {code:'M5291',stationId:66907,name:'San Miguel',entity:'CELEC-EP',lat:-0.321723,lon:-79.236199,altitudeReported:0,location:'Referencia Puerto Limón'},
 {code:'M5283',stationId:66893,name:'MET Toachi',entity:'CELEC-EP',lat:-0.609214,lon:-79.198957,altitudeReported:0,location:'Santa María del Toachi'},
 {code:'M5282',stationId:66892,name:'MET Baba',entity:'CELEC-EP',lat:-0.449027,lon:-79.187954,altitudeReported:0,location:'Los Cristales, al este de Julio Moreno'},
 {code:'M1190',stationId:63986,name:'San Bernabé',entity:'PROYECTO ADAPTACLIMA',lat:-0.014531,lon:-79.089583,altitudeReported:604,location:'Parte alta de Valle Hermoso'},
 {code:'M5286',stationId:66899,name:'Puerto Limón',entity:'CELEC-EP',lat:-0.390667,lon:-79.372314,altitudeReported:0,location:'Puerto Limón'},
 {code:'M0160',stationId:64181,name:'El Carmen',entity:'INAMHI',lat:-0.259722,lon:-79.426944,altitudeReported:260,location:'El Carmen (Manabí), al oeste de Puerto Limón'}
].map(s=>Object.freeze({...s,id:'inamhi-'+s.code,source:INAMHI_SOURCE})));
const date=s=>typeof s==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(s)&&Number.isFinite(Date.parse(s));
const mm=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1000;
export function normalizeInamhiRain(payload,station,now=new Date()){
 // Código, SUM, unidades y descripción deben coincidir: nunca usar DIARIA o WRF.
 const series=Array.isArray(payload?.series)?payload.series.filter(s=>s?.code==='017140801h'&&s.name==='PRECIPITACION'&&s.units==='mm'&&s.measure_type==='SUM'&&s.description==='PRECIPITACION ACUMULADA HORARIA - SUM'):null;
 if(!Array.isArray(series)||series.length!==1||!Array.isArray(series[0].data))return null;
 const rows=series[0].data;if(rows.some(r=>!date(r?.date)))return null;
 // No buscar hacia atrás una lluvia válida si la lectura más reciente es inválida.
 const dated=rows.filter(r=>date(r?.date)).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
 const latest=dated[0];if(!latest)return null;
 const duplicates=dated.filter(r=>Date.parse(r.date)===Date.parse(latest.date));
 const hour=Date.parse(latest.date),age=now.getTime()-hour;
 const valid=mm(latest.value)&&new Date(hour).getUTCMinutes()===0&&new Date(hour).getUTCSeconds()===0&&
  duplicates.every(r=>r.value===latest.value)&&age>=-INAMHI_RAIN_RULES.futureToleranceMinutes*60000;
 const daily=latestSourceDaily(payload);
 return {...station,name:station.name+' · '+station.code+' · '+station.entity,
  coordinates:{lat:station.lat,lon:station.lon},observedAt:new Date(hour).toISOString(),
  hourlyRain:valid?latest.value:null,rainRate:null,dailyRain:daily?.mm??null,dailyObservedAt:daily?.date??null,dailyRainTimezone:null,
  // El visor publica el diario con un período distinto del día civil de Ecuador.
  // Se conserva aparte y no se llama "acumulado de hoy" ni se suma una serie incompleta.
  sourceDaily:daily,
  measurement:'hour_accumulation',periodMinutes:60,
  stale:!valid||age>INAMHI_RAIN_RULES.freshMinutes*60000,
  status:!valid?'lectura_invalida':age>INAMHI_RAIN_RULES.freshMinutes*60000?'sin_datos_recientes':'activo'};
}
function latestSourceDaily(payload){
 const s=payload.series.find(s=>s&&s.code!=='017140801h'&&s.units==='mm'&&s.measure_type==='SUM'&&s.description==='PRECIPITACION ACUMULADA DIARIA - SUM');
 const r=Array.isArray(s?.data)?s.data.filter(r=>date(r?.date)).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date))[0]:null;
 return r&&mm(r.value)?{mm:r.value,date:r.date,period:'diario_fuente_no_equiparable_al_dia_civil'}:null;
}
async function readJson(url,options={}){
 const response=await fetch(url,{...options,headers:{'Accept':'application/json','Content-Type':'application/json','User-Agent':'BCBSD-INAMHI-Rain/1.0'},signal:AbortSignal.timeout(12000),redirect:'manual'});
 if(!response.ok)throw Error('fuente_no_disponible_http_'+response.status);
 const text=await response.text();if(text.length>2000000)throw Error('respuesta_excesiva');return JSON.parse(text);
}
export async function runInamhiStations(env,{now=new Date(),read=readJson}={}){
 const prior=await env.ALERTS.get('inamhi-rain:status','json');
 const age=now.getTime()-Date.parse(prior?.checkedAt);
 if(age>=0&&age<INAMHI_RAIN_RULES.intervalMinutes*60000)return {...prior,skipped:true};
 // Sin rango: la consulta pública devuelve las últimas 240 observaciones horarias.
 // El filtro de fechas de esta fuente respondió HTTP 500 durante la comprobación.
 const results=await Promise.allSettled(INAMHI_STATIONS.map(s=>read(INAMHI_API+'/station_data_automaticas/get_precipitation/',{method:'POST',body:JSON.stringify({id_estacion:s.stationId})})));
 const stations=INAMHI_STATIONS.map((s,i)=>{
  const r=results[i];const d=r.status==='fulfilled'?normalizeInamhiRain(r.value,s,now):null;
  if(d)return {...d,checkedAt:now.toISOString(),lastSuccessfulQueryAt:now.toISOString(),queryStatus:'correcta'};
  const old=prior?.stations?.find(x=>x.id===s.id);
  // Motivo técnico de la falla (sin datos sensibles) para diagnóstico desde /api/inamhi-rain/status.
  const queryError=r.status==='rejected'?String(r.reason?.message||r.reason||'error').replace(/https?:\/\/\S+/g,'').slice(0,90):null;
  return {...s,...(old||{}),stale:true,status:r.status==='rejected'?'consulta_fallida':'lectura_invalida',checkedAt:now.toISOString(),queryStatus:r.status==='rejected'?'consulta_fallida':'lectura_invalida',queryError};
 });
 const wrfAge=now.getTime()-Date.parse(prior?.wrfCheckedAt);
 const wrfDue=!Number.isFinite(wrfAge)||wrfAge<0||wrfAge>=WRF_REFRESH_MINUTES*60000;
 const wrfResults=wrfDue?await Promise.allSettled(INAMHI_STATIONS.map(s=>read(INAMHI_API+'/forecast/wrf/estacion/?id_estacion='+s.stationId+'&codigos_wrf=017',{method:'GET'}))):null;
 for(let i=0;i<stations.length;i++){
  const previous=prior?.stations?.find(s=>s.id===stations[i].id)?.wrf;
  stations[i].wrf=wrfResults?(wrfResults[i].status==='fulfilled'?{...normalizeInamhiWrf(wrfResults[i].value,INAMHI_STATIONS[i],now),checkedAt:now.toISOString()}:{...previous,status:'consulta_fallida',usable:false,notificationEligible:false,checkedAt:now.toISOString()}):previous??{status:'sin_consulta',usable:false};
 }
 const summary={ok:true,enabled:true,independentReadings:true,wrfCheckedAt:wrfDue?now.toISOString():prior?.wrfCheckedAt??null,checkedAt:now.toISOString(),rules:INAMHI_RAIN_RULES,stations,errors:stations.filter(s=>s.stale).map(s=>({id:s.id,reason:s.status}))};
 await env.ALERTS.put('inamhi-rain:status',JSON.stringify(summary),{expirationTtl:14*86400});return summary;
}
export async function inamhiRainStatus(env,now=new Date()){
 const cached=await env.ALERTS.get('inamhi-rain:status','json');
 const age=now.getTime()-Date.parse(cached?.checkedAt),queryFresh=age>=0&&age<=12*60000;
 return {ok:true,enabled:true,independentReadings:true,wrfRefreshMinutes:WRF_REFRESH_MINUTES,checkedAt:cached?.checkedAt||null,rules:INAMHI_RAIN_RULES,stations:INAMHI_STATIONS.map(s=>{
  const d=cached?.stations?.find(x=>x.id===s.id),age=now.getTime()-Date.parse(d?.observedAt);
  let status='activo';
  if(!d)status='sin_consulta';
  else if(!queryFresh)status='consulta_atrasada';
  else if(['consulta_fallida','lectura_invalida'].includes(d.status))status=d.status;
  else if(!Number.isFinite(age)||age< -5*60000||d.hourlyRain===null)status='lectura_invalida';
  else if(age>INAMHI_RAIN_RULES.freshMinutes*60000||d.stale!==false)status='sin_datos_recientes';
  const wrf=d?.wrf||{status:'sin_consulta',usable:false};
  return {...s,...(d||{}),stale:status!=='activo',status,
   queryFresh,readingAgeMinutes:Number.isFinite(age)?Math.round(age/60000):null,
   altitudeVerified:s.altitudeReported>0?null:false,
   wrf:{...wrf,usable:false,notificationEligible:false}};
 })};
}

