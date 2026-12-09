import {fixStationName} from './station-names.js';
// Historial estadístico independiente: no publica avisos ni altera umbrales.
// Fecha de inicio acordada: 18 de octubre de 2026, hora Ecuador.
export const START_DAY='2026-10-18';
// Estaciones dentro del cantón Santo Domingo. Concordia (La Concordia) es
// referencia externa: se muestran, pero NO entran en los
// promedios ni en los récords "del cantón".
export const CANTONAL_IDS=Object.freeze(['ambient-1','ambient-2','ambient-3','ambient-5','ambient-6','public-garita5','public-santaclara4']);
const inCanton=id=>CANTONAL_IDS.includes(id);
const ZONE='America/Guayaquil',TTL=730*86400;
const dayOf=d=>new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
const hourOf=d=>new Intl.DateTimeFormat('en-GB',{timeZone:ZONE,hour:'2-digit',hourCycle:'h23'}).format(d);
const valid=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=5000;
const num=v=>valid(v)?v:null;
const key=(day,id)=>'dashboard:rain:'+day+':'+id;
const monthKey=(month,id)=>'dashboard:month:'+month+':'+id;
const safeId=id=>/^[a-zA-Z0-9_-]{1,60}$/.test(id);
function normalize(id,name,source,observedAt,hourly,daily,now){
 if(!safeId(id)||!Number.isFinite(Date.parse(observedAt)))return null;
 const time=new Date(observedAt);
 if(time>now||now-time>40*60000||dayOf(time)<START_DAY)return null;
 if(!valid(hourly)&&!valid(daily))return null;
 return {id,name:fixStationName(String(name||id)).slice(0,100),source,observedAt:time.toISOString(),
  hour:hourOf(time),day:dayOf(time),hourly:num(hourly),daily:num(daily)};
}
export async function captureDashboard(env,{now=new Date()}={}){
 if(dayOf(now)<START_DAY)return {stored:0,reason:'antes_del_inicio'};
 const [native,publicData]=await Promise.all([
  env.ALERTS.get('native:weather-visual','json'),
  env.ALERTS.get('public-weather:status','json')
 ]);
 const samples=[];
 for(const x of native?.stations||[]){
  const s=normalize(x.id,x.name,'BCB-SD',x.observedAt,x.hourlyRainMm,x.dailyRainMm,now);
  if(s)samples.push(s);
 }
 for(const x of publicData?.stations||[]){
  if(x.stale||x.status!=='activo')continue;
  const s=normalize(x.id,x.name,'Complementaria',x.observedAt,x.hourlyRain,x.dailyRain,now);
  if(s)samples.push(s);
 }
 let stored=0;
 for(const s of samples){
  const k=key(s.day,s.id),prior=await env.ALERTS.get(k,'json')||{id:s.id,name:s.name,source:s.source,day:s.day,hours:{},dailyMax:null,samples:0};
  // Una misma observación no se contabiliza dos veces.
  if(prior.lastObservedAt===s.observedAt)continue;
  if(prior.lastObservedAt&&Date.parse(prior.lastObservedAt)>Date.parse(s.observedAt))continue;
  prior.lastObservedAt=s.observedAt;
  prior.samples++;
  if(valid(s.daily))prior.dailyMax=Math.max(prior.dailyMax??0,s.daily);
  if(valid(s.hourly)){
   const h=prior.hours[s.hour];
   // hourlyRain es una ventana móvil; se guarda el máximo observado por hora,
   // NO se suman lecturas repetidas de la misma hora.
   prior.hours[s.hour]=Math.max(h??0,s.hourly);
   prior.lastHourly=s.hourly;
  }
  await env.ALERTS.put(k,JSON.stringify(prior),{expirationTtl:TTL});
  // Total mensual por estación: máximo diario de cada día (sin duplicar).
  if(valid(prior.dailyMax)){
   const mk=monthKey(s.day.slice(0,7),s.id),m=await env.ALERTS.get(mk,'json')||{id:s.id,name:s.name,days:{}};
   if(m.days[s.day]!==prior.dailyMax){m.days[s.day]=prior.dailyMax;m.name=s.name;
    await env.ALERTS.put(mk,JSON.stringify(m),{expirationTtl:TTL});}
  }
  stored++;
 }
 await env.ALERTS.put('dashboard:last-capture',JSON.stringify({checkedAt:now.toISOString(),stored}),{expirationTtl:TTL});
 return {stored};
}
export async function dashboardStats(env,{now=new Date(),days=31}={}){
 const end=dayOf(now),span=Math.min(Math.max(Number(days)||31,1),366);
 const ids=['ambient-1','ambient-2','ambient-3','ambient-5','ambient-6'];
 const publicData=await env.ALERTS.get('public-weather:status','json');
 for(const s of publicData?.stations||[])if(safeId(s.id)&&!ids.includes(s.id))ids.push(s.id);
 const dates=[];
 for(let i=span-1;i>=0;i--){const d=new Date(now.getTime()-i*86400000),day=dayOf(d);if(day>=START_DAY)dates.push(day);}
 const records=(await Promise.all(dates.flatMap(day=>ids.map(id=>env.ALERTS.get(key(day,id),'json'))))).filter(Boolean);
 const byStation={};let hourRecord=null,dayRecord=null;const months={},last24={},yest=[];
 const yesterday=dayOf(new Date(now.getTime()-86400000));
 for(const r of records){
  const station=byStation[r.id]||{id:r.id,name:fixStationName(r.name),source:r.source,latestDay:null,latestDaily:null,days:0};
  if(valid(r.dailyMax)){
   station.days++;
   if(!station.latestDay||r.day>=station.latestDay){station.latestDay=r.day;station.latestDaily=r.dailyMax;
    station.latestHourly=r.day===end&&valid(r.lastHourly)?r.lastHourly:null;
    // Hora de mayor lluvia de hoy en la estación (para "07:00 – 08:00").
    const peak=Object.entries(r.hours||{}).filter(([,v])=>valid(v)).sort((a,b)=>b[1]-a[1])[0];
    station.peakHour=r.day===end&&peak&&peak[1]>0?peak[0]:null;}
   if(r.day===yesterday&&inCanton(r.id)){yest.push(r.dailyMax);}
   if(inCanton(r.id)&&(!dayRecord||r.dailyMax>dayRecord.mm))dayRecord={mm:r.dailyMax,day:r.day,station:fixStationName(r.name)};
   const month=r.day.slice(0,7),mk=month+':'+r.id;
   if(inCanton(r.id))months[mk]=(months[mk]||0)+r.dailyMax;
  }
  byStation[r.id]=station;
  for(const [hour,mm] of Object.entries(r.hours||{})){
   if(inCanton(r.id)&&valid(mm)&&(!hourRecord||mm>hourRecord.mm))hourRecord={mm,day:r.day,hour,station:fixStationName(r.name)};
   // Serie de las últimas 24 h: máximo observado entre estaciones en cada hora.
   const at=Date.parse(r.day+'T'+hour+':00:00-05:00');
   if(valid(mm)&&at<=now.getTime()&&now.getTime()-at<24*3600000){
    const k=r.day+' '+hour,prev=last24[k];
    if(!prev||mm>prev.mm)last24[k]={day:r.day,hour,mm,station:fixStationName(r.name)};
   }
  }
 }
 let monthRecord=null;
 for(const [k,mm] of Object.entries(months))if(!monthRecord||mm>monthRecord.mm){
  const [month,id]=k.split(':');monthRecord={mm,month,station:byStation[id]?.name||id};
 }
 return {startDay:START_DAY,through:end,periodDays:span,stations:Object.values(byStation).map(x=>({...x,cantonal:inCanton(x.id)})),
  hourRecord,dayRecord,monthRecord,monthly:Object.entries(months).map(([k,mm])=>({month:k.slice(0,7),id:k.slice(8),mm})),
  yesterdayMean:yest.length?yest.reduce((a,b)=>a+b,0)/yest.length:null,yesterdayStations:yest.length,
  hourly24:Object.values(last24).sort((a,b)=>(a.day+a.hour).localeCompare(b.day+b.hour)),
  records:records.length,coverageNote:'Registros disponibles desde la activación; días incompletos no representan totales definitivos.'};
}

// Histórico anual: promedio cantonal por mes = promedio, entre estaciones con
// datos, del total mensual de cada estación (suma de sus máximos diarios).
export async function dashboardYear(env,{year,now=new Date()}={}){
 const current=Number(dayOf(now).slice(0,4)),first=Number(START_DAY.slice(0,4));
 const y=Math.min(current,Math.max(first,Number(year)||current));
 const ids=['ambient-1','ambient-2','ambient-3','ambient-5','ambient-6'];
 const publicData=await env.ALERTS.get('public-weather:status','json');
 for(const st of publicData?.stations||[])if(safeId(st.id)&&!ids.includes(st.id))ids.push(st.id);
 const months=[];
 for(let m=1;m<=12;m++){
  const month=y+'-'+String(m).padStart(2,'0');
  if(month<START_DAY.slice(0,7)||month>dayOf(now).slice(0,7)){months.push({month,mm:null,stations:0});continue;}
  const recs=(await Promise.all(ids.filter(inCanton).map(id=>env.ALERTS.get(monthKey(month,id),'json')))).filter(Boolean);
  const totals=recs.map(r=>Object.values(r.days||{}).filter(valid).reduce((a,b)=>a+b,0)).filter(v=>valid(v));
  months.push({month,mm:totals.length?totals.reduce((a,b)=>a+b,0)/totals.length:null,stations:totals.length});
 }
 const years=[];for(let i=first;i<=current;i++)years.push(i);
 return {year:y,years,months,method:'Promedio cantonal: promedio, entre las estaciones del cantón Santo Domingo, del total mensual de cada una.'};
}
