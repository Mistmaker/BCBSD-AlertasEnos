// Reporte hidrológico provincial: recolección escalonada (para respetar el límite de
// subpeticiones por invocación del Worker) y publicación en aplicación + Telegram.
//  minuto 07 alertas por tramo + advertencias meteorológicas
//  minuto 09 FFGS (humedad del suelo, lluvia crítica, riesgo de crecida 24 h)
//  minuto 11 PERSIANN 24 h · minuto 13 PERSIANN 72 h · minuto 19 tendencia de caudal
//  minuto 21 (y 03) armado del reporte y decisión de publicación
// Diario: primera evaluación desde las 08:00 de Ecuador. Extraordinario: solo con cambios
// significativos respecto a lo último publicado.
import {fetchFloodWarnings,fetchMeteoWarnings,fetchFfgs,fetchPersiann,fetchFlows} from './hydroviewer-source.js';
import {HYDRO_SECTORS,buildHydroReport,inamhiReadings,hydroReportTitle,hydroReportSummary,shortRecommendation,ecuadorDay} from '../public/hydro-report.js';
import {HYDRO_PLACES,placeRow} from './hydro-places.js';
// Publicación en aplicación y Telegram reactivada por el administrador (26/10/2026 09:37):
// reporte diario 08:00–11:59 y alertas extraordinarias ante cambios significativos.
export const HYDRO_PUBLISH_ENABLED=true;
export const HYDRO_STAGES=Object.freeze({7:'flood',9:'ffgs',11:'rain24',13:'rain72',19:'flows',21:'report',33:'report',51:'report',3:'report'});
const TTL={expirationTtl:3*86400};
const HOUR=3600000;
const SIGNIFICANT=new Set(['sube_nivel','nuevo_sector','adelanto','nuevo_pronostico','ffgs','lluvia','meteo','cuenca_alta']);
const fresh=(item,maxHours,now)=>item&&Number.isFinite(Date.parse(item.checkedAt))&&now-Date.parse(item.checkedAt)<=maxHours*HOUR;
async function getJSON(env,key){try{return await env.ALERTS.get(key,'json');}catch{return null;}}
async function put(env,key,value){await env.ALERTS.put(key,JSON.stringify(value),TTL);}
export function sectorPoints(flood){
 const out={};
 for(const s of HYDRO_SECTORS){const id=s.reaches.find(i=>flood?.points?.[i]);if(id)out[s.key]=flood.points[id];}
 return out;
}
function ecuadorHour(now){return Number(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Guayaquil',hour:'2-digit',hourCycle:'h23'}).format(new Date(now)));}
export function hydroAlert(report){
 const kind=report.kind;
 const digest=kind!=='diario'?'-'+report.checkedAt.replace(/\D/g,'').slice(0,12):'';
 return {verified:true,category:'reporte_hidrologico',importance:report.level>=3?'critica':report.level>=2?'alta':'informativa',
  eventKey:'publica-hidro-'+kind+'-'+report.date+digest,title:hydroReportTitle(report),body:hydroReportSummary(report).slice(0,350),
  location:'Provincia de Santo Domingo de los Tsáchilas',
  source:'INAMHI Hydroviewer · alertas por inundación, FFGS y PERSIANN · pronóstico del '+report.runDate+' · https://inamhi.geoglows.org/apps/hydroviewer',
  observedAt:report.checkedAt,recommendation:shortRecommendation(report.level),hydroReport:report};
}
function publishedState(report){
 return {checkedAt:report.checkedAt,date:report.date,kind:report.kind,level:report.level,
  sectors:report.sectors.map(({key,level,firstDay,flashFlood,rain24})=>({key,level,firstDay,flashFlood,rain24})),
  others:report.others.map(({label,level,firstDay})=>({label,level,firstDay})),
  upstream:(report.upstream||[]).map(({parish,level,firstDay})=>({parish,level,firstDay})),meteo:report.meteo};
}
// Identificación ciudadana de los tramos: catálogo territorial fijo (sin procesos externos).
function places(){
 return Object.fromEntries(Object.keys(HYDRO_PLACES).map(id=>[id,placeRow(id)]));
}
export async function assembleReport(env,{now}){
 const [flood,meteo,ffgs,rain24,rain72,flows,previous,inamhi]=await Promise.all(
  ['hydro:flood','hydro:meteo','hydro:ffgs','hydro:rain24','hydro:rain72','hydro:flows','hydro:published','inamhi-rain:status'].map(k=>getJSON(env,k)));
 if(!fresh(flood,30,now))throw Error('Alertas Hydroviewer no vigentes');
 const rain={sectors:{}};
 for(const s of HYDRO_SECTORS){
  const h24=fresh(rain24,30,now)?rain24.values?.[s.key]:null,h72=fresh(rain72,30,now)?rain72.values?.[s.key]:null;
  if(Number.isFinite(h24)||Number.isFinite(h72))rain.sectors[s.key]={h24:Number.isFinite(h24)?h24:null,h72:Number.isFinite(h72)?h72:null};
 }
 return {inputs:{flood,
  meteo:fresh(meteo,8,now)?meteo.active:[],
  ffgs:fresh(ffgs,14,now)&&ffgs.data?ffgs.data:null,
  rain:Object.keys(rain.sectors).length?rain:null,
  flows:fresh(flows,30,now)&&flows.runDate===flood.runDate?flows.series:{},
  places:places(),stations:inamhiReadings(inamhi,now)},previous};
}
export async function runHydroReport(env,{now=Date.now(),read=fetch,publish,forcePublish=false,stage=HYDRO_STAGES[new Date(now).getUTCMinutes()]}={}){
 if(!stage)return {skipped:true};
 const checkedAt=new Date(now).toISOString();
 if(stage==='flood'){
  const flood=await fetchFloodWarnings({read,now});
  await put(env,'hydro:flood',flood);
  const active=await fetchMeteoWarnings({read,now}).catch(()=>null);
  if(active)await put(env,'hydro:meteo',{checkedAt,active});
  return {stage,runDate:flood.runDate,reaches:Object.keys(flood.reaches).length,provincial:flood.provincial,meteo:active?.length??null};
 }
 const flood=await getJSON(env,'hydro:flood');
 if(!fresh(flood,30,now))return {stage,skipped:true,reason:'sin_alertas_vigentes'};
 const points=sectorPoints(flood);
 if(stage==='ffgs'){
  const data=await fetchFfgs({read,now,points});
  if(data)await put(env,'hydro:ffgs',{checkedAt,data});
  return {stage,run:data?.run??null,sectors:data?Object.keys(data.sectors).length:0};
 }
 if(stage==='rain24'||stage==='rain72'){
  const hours=stage==='rain24'?24:72,data=await fetchPersiann({read,now,points,hours});
  if(data)await put(env,'hydro:'+stage,{checkedAt,date:data.date,values:data.values});
  return {stage,date:data?.date??null};
 }
 if(stage==='flows'){
  const series={};
  for(const s of HYDRO_SECTORS){
   const id=s.reaches.find(i=>flood.reaches[i]);if(!id||series[id])continue;
   series[id]=await fetchFlows({read,comid:id,date:flood.runDate}).catch(()=>[]);
  }
  await put(env,'hydro:flows',{checkedAt,runDate:flood.runDate,series});
  return {stage,series:Object.keys(series).length};
 }
 // stage === 'report'
 const {inputs,previous}=await assembleReport(env,{now});
 const today=ecuadorDay(now);
 const daily=await getJSON(env,'hydro:daily:'+today);
 const base=buildHydroReport({now,...inputs,previous,kind:'diario'});
 await put(env,'hydro:report',base);
 let kind=null,correction=null;
 const hour=ecuadorHour(now);
 // Corrección única: reporte publicado por la versión que contaba tramos de otras
 // provincias (sin campo upstream) y que sobrestimó el nivel provincial.
 const legacy=previous&&!Array.isArray(previous.upstream)&&previous.date===today;
 const legacyNote=legacy?'Reemplaza al reporte de las '+new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(previous.checkedAt))+
   ': incluyó esteros de Lloa (Pichincha), fuera de la provincia.':null;
 if(legacy&&previous.level>base.level){
  kind='correccion';
  correction='Reemplaza al reporte de las '+new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(previous.checkedAt))+
   ': incluyó esteros de Lloa (Pichincha), fuera de la provincia. El nivel provincial correcto es '+['NORMAL','VIGILANCIA','ATENCIÓN','ALERTA'][base.level]+'.';
 }
 // Diario: ventana de la mañana (08:00–11:59). Fuera de ella se espera al día siguiente.
 else if(!daily&&hour>=8&&hour<12)kind='diario';
 else if(daily&&previous){
  const significant=base.changes.filter(c=>SIGNIFICANT.has(c.type));
  // Una subida a ALERTA se publica de inmediato; los demás cambios, cada 2 h como mínimo.
  const spacing=significant.some(c=>c.level===3)||now-Date.parse(previous.checkedAt)>=2*HOUR;
  const urgent=base.level>=2||base.changes.some(c=>c.type==='ffgs'||c.type==='cuenca_alta');
  const daytime=ecuadorHour(now)>=6&&ecuadorHour(now)<21;
  if(significant.length&&spacing&&(urgent||daytime))kind='extraordinario';
 }
 if(!kind||!publish||!(HYDRO_PUBLISH_ENABLED||forcePublish))return {stage,level:base.level,published:false,pending:kind,changes:base.changes.length};
 const report=kind==='diario'?{...base,changes:previous&&previous.date!==today?base.changes:[]}:
  kind==='correccion'?{...base,kind,correction,changes:[]}:
  {...base,kind,changes:base.changes.filter(c=>SIGNIFICANT.has(c.type)),...(legacyNote?{correction:legacyNote}:{})};
 const result=await publish(hydroAlert(report));
 if(!result?.ok)throw Error('Publicación del reporte hidrológico rechazada');
 await put(env,'hydro:published',publishedState(report));
 if(kind==='diario')await env.ALERTS.put('hydro:daily:'+today,JSON.stringify({checkedAt,alertId:result.alertId||null}),{expirationTtl:3*86400});
 await put(env,'hydro:report',report);
 return {stage,kind,level:report.level,published:true,alertId:result.alertId||null};
}
