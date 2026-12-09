import {PUBLIC_WEATHER_STATIONS,PUBLIC_WEATHER_RULES,normalizePublicStation,publicStationSource,publicStationEndpoint} from './public-weather-stations.js';
import {nextRain,nextUV} from './native-monitor.js';
import {scopedStationName} from './station-names.js';
import {nextWind} from './wind-monitor.js';
import {confirmRainNotice} from './rain-updates.js';
import {weatherSnapshot} from './weather-snapshot.js';
import {checkMonitorAvailability} from './monitor-availability.js';
const STATE='public-weather:state',STATUS='public-weather:status';
const numeric=v=>typeof v==='number'&&Number.isFinite(v);
const record=(group,id)=>group[id]||(group[id]={cycle:0,active:false,notifiedRank:0,below:0});
async function readPublic(url){
 const response=await fetch(url,{headers:{Accept:'application/json','User-Agent':'BCBSD-PublicWeather/1.0'},signal:AbortSignal.timeout(12000),redirect:'manual',cache:'no-store'});
 if(!response.ok)throw Error('fuente_no_disponible');
 const body=await response.text();if(body.length>2000000)throw Error('respuesta_excesiva');return JSON.parse(body);
}
function availabilityEnv(env){return {...env,ALERTS:{
 get:(key,options)=>env.ALERTS.get('public-weather:'+key,options),
 put:(key,value,options)=>env.ALERTS.put('public-weather:'+key,value,options)
}};}
export async function runPublicWeatherMonitor(env,{now=new Date(),read=readPublic,publish}={}){
 if(typeof publish!=='function')throw Error('Falta función de publicación');
 const prior=await env.ALERTS.get(STATUS,'json');
 const elapsed=now.getTime()-Date.parse(prior?.checkedAt);
 if(elapsed>=0&&elapsed<PUBLIC_WEATHER_RULES.intervalMinutes*60000)return {...prior,skipped:true};
 const state=await env.ALERTS.get(STATE,'json')||{rain:{},uv:{},wind:{},latest:{}};
 const results=await Promise.allSettled(PUBLIC_WEATHER_STATIONS.map(s=>read(publicStationEndpoint(s))));
 const summary={checkedAt:now.toISOString(),source:'Ambient Weather · estaciones públicas complementarias',rules:PUBLIC_WEATHER_RULES,stations:[],delivery:[],errors:[]};
 const snapshots=[];
 for(let i=0;i<PUBLIC_WEATHER_STATIONS.length;i++){
  const s=PUBLIC_WEATHER_STATIONS[i],result=results[i];let d=result.status==='fulfilled'?normalizePublicStation(result.value,s,now):null;
  const usable=d&&[d.temperature,d.humidity,d.hourlyRain,d.windSpeed,d.windGust,d.uv].some(numeric);
  const ordered=!d||!state.latest[s.id]||Date.parse(d.observedAt)>=Date.parse(state.latest[s.id].observedAt);
  const ok=!!usable&&!d.stale&&ordered;
  const reason=result.status==='rejected'?'consulta_fallida':d?.stale?'lectura_antigua':'lectura_invalida';
  if(d&&ordered&&usable)state.latest[s.id]=d;
  const last=d&&ordered?d:state.latest[s.id]||null;
  summary.stations.push({...s,source:publicStationSource(s),...(last||{}),name:scopedStationName(s.id,s.name),stale:!ok,status:ok?'activo':'sin_datos_recientes',checkedAt:now.toISOString()});
  snapshots.push({id:s.id,kind:'station',name:scopedStationName(s.id,s.name),ok,reason,source:publicStationSource(s),lastObservedAt:last?.observedAt||null});
  if(!ok){summary.errors.push({id:s.id,reason});continue;}
  const x={id:s.id,name:scopedStationName(s.id,s.name),stationLabel:scopedStationName(s.id,s.name),location:s.location,source:publicStationSource(s),when:new Date(d.observedAt),mm:d.hourlyRain,rainRate:d.rainRate,uv:d.uv,weatherSnapshot:weatherSnapshot(d,d.observedAt)};
  const candidates=[];
  // Tras una interrupción no mantener suprimido un episodio con el mismo nivel.
  for(const group of [state.rain,state.uv]){
   const r=group[s.id];
   if(r?.lastObserved&&+x.when-Date.parse(r.lastObserved)>PUBLIC_WEATHER_RULES.freshMinutes*60000){
    r.active=false;r.notifiedRank=0;delete r.pendingRainUpdate;
   }
  }
  if(numeric(d.hourlyRain)){
   const rain=nextRain(record(state.rain,s.id),x);if(rain&&(!env.RAIN_COORDINATOR||env.RAIN_GROUP_ENABLED==='false'))candidates.push(rain);
  }
  if(numeric(d.uv)){const uv=nextUV(record(state.uv,s.id),x);if(uv)candidates.push(uv);}
  if(numeric(d.windSpeed)){
   const wind=nextWind(record(state.wind,s.id),{...x,speed:d.windSpeed,gust:d.windGust,peak:d.windSpeed});if(wind)candidates.push(wind);
  }
  for(const c of candidates){
   const alert={...c.alert,eventKey:'publica-'+c.alert.eventKey,source:publicStationSource(s)};
   // Fuente y sector explícitos; nunca atribuir estas mediciones al BCB-SD ni a todo el cantón.
   if(alert.category==='radiacion_uv')alert.body=alert.body+' Fuente pública complementaria.';
   try{
    const result=await publish(alert),accepted=result.delivery?.acceptedByPushService||0,failed=result.delivery?.failed||0;
    summary.delivery.push({id:s.id,category:alert.category,eventKey:alert.eventKey,alertId:result.alertId||null,accepted,failed,duplicate:result.duplicate===true});
    if(result.ok===true&&!failed&&(accepted>0||result.duplicate===true)){
     if(alert.category==='lluvia')confirmRainNotice(c.record,c.rainNotice,c.rank);else c.record.notifiedRank=c.rank;
    }
   }catch{summary.errors.push({id:s.id,reason:'publicacion_pendiente'});}
  }
 }
 try{await checkMonitorAvailability(availabilityEnv(env),{snapshots,now,publish});}
 catch{summary.errors.push({reason:'disponibilidad_pendiente'});}
 await env.ALERTS.put(STATE,JSON.stringify(state),{expirationTtl:14*86400});
 await env.ALERTS.put(STATUS,JSON.stringify(summary),{expirationTtl:2*86400});return summary;
}
export async function publicWeatherStatus(env,now=new Date()){
 const cached=await env.ALERTS.get(STATUS,'json');
 const age=now.getTime()-Date.parse(cached?.checkedAt);
 const current=Number.isFinite(age)&&age>=0&&age<=12*60000;
 const stations=PUBLIC_WEATHER_STATIONS.map(s=>{
  const d=cached?.stations?.find(d=>d.id===s.id),age=now.getTime()-Date.parse(d?.observedAt);
  const stale=!current||d?.stale!==false||!Number.isFinite(age)||age< -PUBLIC_WEATHER_RULES.futureToleranceMinutes*60000||age>PUBLIC_WEATHER_RULES.freshMinutes*60000;
  return {...s,source:publicStationSource(s),...(d||{}),name:scopedStationName(s.id,s.name),location:s.location,stale,status:stale?'sin_datos_recientes':'activo'};
 });
 return {ok:true,enabled:true,checkedAt:cached?.checkedAt||null,rules:PUBLIC_WEATHER_RULES,stations,
  availability:await env.ALERTS.get('public-weather:availability:status','json'),errors:cached?.errors||[]};
}

