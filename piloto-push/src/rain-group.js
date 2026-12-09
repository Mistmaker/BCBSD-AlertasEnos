import {INAMHI_STATIONS,INAMHI_RAIN_RULES} from './inamhi-stations.js';
import {RAIN_NAMES} from '../public/rain-report.js';
export const RAIN_GROUP_RULES=Object.freeze({version:1,freshMinutes:30,confirmMinutes:10,rearmMinutes:45,remindersMinutes:[null,null,60,30,15,10],nativeGapMinutes:3,publicGapMinutes:7});
export const MIN_RAIN_NOTIFICATION_MM_H=20;
export const NATIVE_RAIN_IDS=['ambient-1','ambient-2','ambient-3','ambient-5','ambient-6'];
export const PUBLIC_RAIN_IDS=['public-garita5','public-santaclara4','public-concordia'];
export const INAMHI_RAIN_IDS=INAMHI_STATIONS.map(s=>s.id);
const ids=new Set([...NATIVE_RAIN_IDS,...PUBLIC_RAIN_IDS,...INAMHI_RAIN_IDS]);
export const rainFreshMinutes=id=>INAMHI_RAIN_IDS.includes(id)?INAMHI_RAIN_RULES.freshMinutes:RAIN_GROUP_RULES.freshMinutes;
export const rainStationKnown=id=>ids.has(id);
export const RAIN_STATION_COUNT=ids.size; // 8 estaciones existentes + 7 del visor INAMHI
const numeric=(n,max=1000)=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=max;
const iso=s=>typeof s==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(s)&&Number.isFinite(Date.parse(s));
export function groupedRainRank(n){return !numeric(n)?null:n===0?0:n<11?1:n<20?2:n<42?3:n<70?4:5;}
const ecDay=stamp=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Guayaquil',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(stamp));
export function rainObservation(raw,now=Date.now()){
 if(!raw||!ids.has(raw.id)||raw.stale!==false||!iso(raw.observedAt)||!iso(raw.checkedAt))return null;
 const observed=Date.parse(raw.observedAt),age=now-observed,queryAge=now-Date.parse(raw.checkedAt);
 if(age< -5*60000||age>rainFreshMinutes(raw.id)*60000||queryAge< -5*60000||queryAge>12*60000)return null;
 // Una tasa publicada, incluso cero, prevalece. La lluvia horaria sólo es una
 // media de 1 h; nunca sustituirla por el acumulado diario ni llamarla instantánea.
 const rate=numeric(raw.rainRate)?raw.rainRate:null;
 const intensity=rate??(numeric(raw.hourlyRain)?raw.hourlyRain:null);
 if(INAMHI_RAIN_IDS.includes(raw.id)&&(raw.measurement!=='hour_accumulation'||raw.periodMinutes!==60||raw.rainRate!==null))return null;
 if(intensity===null||typeof raw.name!=='string'||!raw.name.trim())return null;
 const tz=typeof raw.dailyRainTimezone==='string'?raw.dailyRainTimezone:null;
 let timezone=null;try{if(tz){new Intl.DateTimeFormat('en',{timeZone:tz});timezone=tz;}}catch{}
 return {id:raw.id,name:raw.name.trim().replace(/\bSanta\s+del\s+Toachi\b/gi,'Santa María del Toachi').slice(0,85),intensity,rank:groupedRainRank(intensity),
  intensityBasis:rate===null?'hour_mean':'rate',observedAt:new Date(observed).toISOString(),
  dailyRain:numeric(raw.dailyRain,5000)?raw.dailyRain:null,
  dailyObservedAt:iso(raw.dailyObservedAt)?raw.dailyObservedAt:null,
  dailyTimezone:timezone,dailyPeriod:timezone==='America/Guayaquil'&&ecDay(observed)===ecDay(now)?'ecuador_today':timezone?'source_day':'unverified',
  temperature:typeof raw.temperature==='number'&&Number.isFinite(raw.temperature)&&raw.temperature>=-60&&raw.temperature<=65?raw.temperature:null,
  windSpeed:typeof raw.windSpeed==='number'&&Number.isFinite(raw.windSpeed)&&raw.windSpeed>=0&&raw.windSpeed<=400?raw.windSpeed:null,
  source:typeof raw.source==='string'?raw.source.slice(0,250):'',gapMinutes:INAMHI_RAIN_IDS.includes(raw.id)?70:raw.id.startsWith('public-')?RAIN_GROUP_RULES.publicGapMinutes:RAIN_GROUP_RULES.nativeGapMinutes};
}
function episode(s){return {id:s.id+'-'+Date.parse(s.observedAt),startedAt:s.observedAt,hadReport:false,notifiedRank:0,interrupted:false};}
const reason=(s,kind,from,to)=>({id:s.id,kind,from,to,text:s.name+(kind==='entry'?' ingresó en '+RAIN_NAMES[to]:kind==='rise'?' aumentó de '+RAIN_NAMES[from]+' a '+RAIN_NAMES[to]:kind==='decrease'?' disminuyó de '+RAIN_NAMES[from]+' a '+RAIN_NAMES[to]:' · cese de lluvia confirmado durante 10 min')});
function reportStation(s,r,trigger,closed=false){return {id:s.id,name:s.name,rank:s.rank,intensity:s.intensity,intensityBasis:s.intensityBasis,
 dailyRain:s.dailyRain,dailyObservedAt:s.dailyObservedAt,dailyTimezone:s.dailyTimezone,dailyPeriod:s.dailyPeriod,observedAt:s.observedAt,
 temperature:s.temperature,windSpeed:s.windSpeed,
 startedAt:r.episode.startedAt,interrupted:r.episode.interrupted===true,pendingDecrease:!!r.downPending,trigger,closed,source:s.source};}
export function advanceRainGroup(previous,raw,now=Date.now()){
 const state=structuredClone(previous||{version:1,sequence:0,stations:{},nextReminderAt:null});
 // Retira estaciones que ya no se vigilan (p. ej. Mindo y Los Bancos).
 for(const id of Object.keys(state.stations||{}))if(!ids.has(id))delete state.stations[id];
 for(const id of ids)state.stations[id]||={};
 const current=new Map(),reasons=[],closed=new Map();
 for(const input of raw||[]){
  if(ids.has(input?.id)&&typeof input.name==='string')state.stations[input.id].name=input.name.trim().replace(/\bSanta\s+del\s+Toachi\b/gi,'Santa María del Toachi').slice(0,85);
  const s=rainObservation(input,now);if(!s)continue;
  if(!current.has(s.id)||Date.parse(current.get(s.id).observedAt)<Date.parse(s.observedAt))current.set(s.id,s);
 }
 for(const [id,r] of Object.entries(state.stations))if(!current.has(id)&&r.episode){
  r.episode.interrupted=true;r.interruptionAt??=new Date(now).toISOString();delete r.downPending;delete r.zeroPending;
 }
 for(const s of current.values()){
  const r=state.stations[s.id]||={};
  // Migración: los episodios alertados cuando bastaban 11 mm/h
  // no generan nuevos avisos por descensos por debajo de 20 mm/h.
  // Conservamos el inicio y las lecturas históricas.
  if(r.episode?.hadReport&&r.episode.notifiedRank<3){
   r.episode.hadReport=false;r.episode.notifiedRank=0;
   delete r.downPending;
  }
  const oldAt=Date.parse(r.last?.observedAt),stamp=Date.parse(s.observedAt),newer=!Number.isFinite(oldAt)||stamp>oldAt;
  if(Number.isFinite(oldAt)&&stamp<oldAt){
   if(r.episode)r.episode.interrupted=true;delete r.downPending;delete r.zeroPending;current.delete(s.id);continue;
  }
  r.currentAt=new Date(now).toISOString();
  if(!newer)continue;
  if(r.episode&&Number.isFinite(oldAt)&&stamp-oldAt>s.gapMinutes*60000){
   r.episode.interrupted=true;delete r.downPending;delete r.zeroPending;
  }
  r.last=s;
  // Por debajo de 20 mm/h no enviar descensos, ceses ni recordatorios.
  // Mantener la lectura y rearmar el aviso al producirse un nuevo cruce.
  // Histéresis: una lluvia que oscila alrededor de 20 mm/h no vuelve a avisarse
  // como «ingresó en Fuerte» en cada cruce. El aviso se rearma solo tras
  // 45 min seguidos por debajo de 20 mm/h (o al confirmarse el cese).
  if(r.episode){
   if(s.rank<3){
    delete r.downPending;r.belowSince??=s.observedAt;
    if(stamp-Date.parse(r.belowSince)>=RAIN_GROUP_RULES.rearmMinutes*60000){
     r.episode.hadReport=false;r.episode.notifiedRank=0;
    }
   }else delete r.belowSince;
  }
  if(s.intensity>0){
   if(!r.episode){r.episode=episode(s);delete r.belowSince;}delete r.zeroPending;
   if(s.rank>=3&&(!r.episode.hadReport||s.rank>r.episode.notifiedRank)){
    reasons.push(reason(s,r.episode.hadReport?'rise':'entry',r.episode.notifiedRank,s.rank));delete r.downPending;
   }else{
    // Descensos y variaciones en la misma categoría: solo lectura, sin aviso.
    // No actualizar notifiedRank al bajar: una recuperación al nivel ya avisado
    // no es un ascenso a un umbral superior y tampoco debe notificar.
    delete r.downPending;
   }
  }else if(r.episode){
   delete r.downPending;
   if(!r.zeroPending)r.zeroPending={since:s.observedAt,count:1};else r.zeroPending.count++;
   if(r.zeroPending.count>=2&&stamp-Date.parse(r.zeroPending.since)>=RAIN_GROUP_RULES.confirmMinutes*60000){
    // El cese se conserva en el historial, sin mensaje de lluvia inferior al umbral.
    r.lastEpisode={...r.episode,endedAt:s.observedAt};delete r.episode;delete r.zeroPending;
   }
  }
 }
 // Las lecturas vigentes se mantienen sin programar recordatorios.
 const active=[...current.values()].filter(s=>s.intensity>0&&state.stations[s.id]?.episode);
 const maxRank=Math.max(0,...active.map(s=>s.rank));
 state.nextReminderAt=null;
 // Solo cruces ascendentes de categoría; no recordatorios ni descensos.
 // El estado y las lecturas se actualizan aunque no haya un reporte público.
 if(!reasons.length)return {state,report:null};
 const triggerIds=new Set(reasons.map(r=>r.id));
 // Solo estaciones que alcanzan el nuevo umbral de aviso (20 mm/h, fuerte o superior).
 // Los descensos y ceses se conservan en el estado, nunca en el mensaje.
 // Las demás lecturas leves continúan en la vista meteorológica, sin aparecer
 // en el detalle de Alertas ni en los reportes agrupados de Telegram.
 const reportable=active.filter(s=>s.rank>=3);
 const stations=reportable.map(s=>reportStation(s,state.stations[s.id],triggerIds.has(s.id)))
  .sort((a,b)=>b.intensity-a.intensity||a.id.localeCompare(b.id));
 for(const s of active){const r=state.stations[s.id];
  if(s.rank>=3||r.episode.hadReport){r.episode.hadReport=true;
   // Mantener la categoría máxima notificada durante el episodio.
   r.episode.notifiedRank=Math.max(r.episode.notifiedRank,s.rank);
  }
 }
 state.sequence=(state.sequence||0)+1;
 state.nextReminderAt=null;
 state.lastReportAt=new Date(now).toISOString();
 const report={version:1,generatedAt:state.lastReportAt,sequence:state.sequence,maxRank,
  reasons,stations,
  nextReminderAt:state.nextReminderAt};
 return {state,report};
}
export function groupedRainAlert(report){
 const highest=Math.max(0,...report.stations.map(s=>s.rank));
 return {verified:true,category:'lluvia',importance:highest>=4?'critica':highest>=3?'alta':'informativa',
  level:['finalizado','leve','moderada','fuerte','muy_fuerte','extrema'][highest],
  eventKey:'lluvia-grupo-v1-'+report.sequence+'-'+Date.parse(report.generatedAt),
  title:'🌧️ REPORTE DE LLUVIAS – SANTO DOMINGO',
  body:(report.reasons.map(r=>r.text).join('; ')+'. '+report.stations.length+' estaciones en el reporte. Toca para leer intensidades y tiempos.').slice(0,350),
  location:'Estaciones BCB-SD y fuentes complementarias',source:'BCB-SD: https://monitor.cbsd.gob.ec/ · Ambient Weather: https://ambientweather.net/ · Visor INAMHI: https://inamhi.gob.ec/info/',
  observedAt:report.generatedAt,rainReport:report,
  recommendation:(highest>=5?
   'Lluvia extrema: aléjate de cauces, zonas bajas y laderas inestables. No cruces sectores inundados.':
   highest>=4?
   'Lluvia muy fuerte: evita riberas, zonas inundables y taludes. Reporta novedades verificadas sin exponerte.':
   'Lluvia fuerte: vigila cauces y drenajes; evita cruzar vías anegadas y zonas propensas a deslizamientos.')+
   ' Mantente informado por los canales oficiales del BCB-SD, INAMHI y la Secretaría Nacional de Gestión de Riesgos.'};
}

