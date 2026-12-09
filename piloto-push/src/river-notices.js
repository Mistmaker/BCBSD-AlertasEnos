// Parámetros provisionales solicitados; requieren confirmación operativa.
// Avisos únicamente desde warningMeters (2,49 m) y nuevos ascensos de 10 cm.
import RIVER_CONFIG from "./sat-damas-reglas.json" with {type:"json"};
export const RIVER_RULES=Object.freeze(RIVER_CONFIG);
// Escala aprobada por el administrador (21/10/2026):
// ⚪ hasta 1,99 m · 🟡 2,00–2,48 · 🟠 2,49–2,99 · 🔴 3,00–3,99 · 🔴🚨 ≥4,00 m.
const levels=[
 {level:'rio_normal',color:'⚪',name:'SIN ALERTA',description:'Nivel habitual',recommendation:'Nivel dentro de lo habitual; continuar el monitoreo.'},
 {level:'rio_aviso',color:'🟡',name:'ALERTA AMARILLA',description:'Vigilancia del río',recommendation:'Vigilar la evolución del río Damas y evitar las riberas.'},
 {level:'rio_advertencia',color:'🟠',name:'ALERTA NARANJA',description:'Ascenso significativo',recommendation:'Alejarse de las riberas; alertar a sectores bajos de Alluriquín; verificar en campo.'},
 {level:'rio_roja',color:'🔴',name:'ALERTA ROJA',description:'Alistamiento comunitario',recommendation:'Alistamiento comunitario: preparar la evacuación de zonas ribereñas y bajas, verificar en campo y coordinar con ECU 911.'},
 {level:'rio_alerta',color:'🔴🚨',name:'CRECIENTE EXTREMA',description:'Evacuación inminente',recommendation:'Evacuación inminente: abandonar zonas ribereñas y bajas, seguir las instrucciones de los organismos de respuesta y llamar al ECU 911.'}
];
export function riverRank(m){return m>=RIVER_RULES.alertMeters?4:m>=RIVER_RULES.redMeters?3:m>=RIVER_RULES.warningMeters?2:m>=RIVER_RULES.noticeMeters?1:0;}
const number=(n,d=2)=>n.toFixed(d).replace('.',',');
const clock=t=>new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t));
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=30;
function notice(id,p){
 const item=levels[p.band],name=id==='101'?'SAT 2':'SAT 3';
 const arrow=p.kind==='down'?'⬇️':p.kind==='rise10'?'⬆️':'';
 const change=p.kind==='rise10'?'Ascenso continuo (+'+number(p.sinceNotice*100,0)+' cm)':item.description;
 const delta=p.previousLevel==null?'Primera lectura de referencia; sin variación comparable.':
  '('+(p.delta>=0?'+':'−')+number(Math.abs(p.delta)*100,0)+' cm respecto a '+p.reference+').';
 return {verified:true,category:'ascenso_sat',level:item.level,
  importance:p.band>=3?'critica':p.band>=1?'alta':'informativa',
  // Mantener la identidad reconocida por el publicador existente y Telegram.
  eventKey:'sat-'+id+'-ascenso-'+Date.parse(p.observedAt),
  title:item.color+'🌊'+arrow+' RÍO DAMAS · '+name+' · '+item.name+' – '+change,
  body:'Nivel del agua: '+number(p.level)+' m '+delta+' Lectura '+clock(p.observedAt)+' (hora de Ecuador). '+
   (p.band>=3?'El sensor mide el nivel; el desbordamiento debe constatarse en campo.':'No implica desbordamiento confirmado.'),
  location:'Río Damas – sector de '+name,source:'SAT BCB-SD, locid='+id+' – monitor.cbsd.gob.ec',
  observedAt:p.observedAt,satCrossing:p.crossing,recommendation:item.recommendation};
}
export function validSatCrossing(c,observedAt){
 if(!c||c.version!==3||!['101','102'].includes(c.sensor)||!valid(c.fromLevel)||!valid(c.toLevel)||
  c.toLevel<=c.fromLevel||c.toLevel<RIVER_RULES.warningMeters||
  c.fromBand!==riverRank(c.fromLevel)||c.toBand!==riverRank(c.toLevel)||
  !/(?:Z|[+-]\d{2}:\d{2})$/.test(c.fromObservedAt||'')||!/(?:Z|[+-]\d{2}:\d{2})$/.test(observedAt||''))return false;
 const gap=Date.parse(observedAt)-Date.parse(c.fromObservedAt);
 if(!Number.isFinite(gap)||gap<=0||gap>20*60000)return false;
 return c.kind==='threshold'?c.fromLevel<RIVER_RULES.warningMeters:
  c.kind==='rise10'&&valid(c.referenceLevel)&&c.referenceLevel>=RIVER_RULES.warningMeters&&
  c.toLevel-c.referenceLevel+1e-9>=RIVER_RULES.repeatRiseMeters;
}
export function queuedSatStillCurrent(alert,record,now){
 const c=alert?.satCrossing;
 if(!validSatCrossing(c,alert?.observedAt)||!record)return false;
 const age=now-Date.parse(record.lastObserved),eventAge=now-Date.parse(alert.observedAt);
 return Number.isFinite(age)&&age>=-5*60000&&age<=20*60000&&eventAge>=-5*60000&&eventAge<=20*60000&&
  Date.parse(record.lastObserved)>=Date.parse(alert.observedAt)&&valid(record.lastLevel)&&
  record.lastDirection===1&&record.lastLevel>=c.toLevel;
}
export function nextRiverNotice(r,id,x,now){
 if(r.mode!=='damas-249-rise10-v3'){
  r.mode='damas-249-rise10-v3';r.sequence=r.sequence||0;
  r.lastNotifiedLevel??=null;
  r.riseReference=valid(r.lastLevel)&&r.lastLevel>=RIVER_RULES.warningMeters?
   (valid(r.lastNotifiedLevel)&&r.lastNotifiedLevel>=RIVER_RULES.warningMeters?r.lastNotifiedLevel:r.lastLevel):null;
  delete r.pendingRise;delete r.pendingRiver;
 }
 const stamp=x.when.toISOString(),time=x.when.getTime();
 const candidate=()=>{
  const p=r.pendingRiver;
  if(p&&(!validSatCrossing(p.crossing,p.observedAt)||now.getTime()-Date.parse(p.observedAt)>20*60000))delete r.pendingRiver;
  return r.pendingRiver?{rank:r.pendingRiver.sequence,alert:notice(id,r.pendingRiver),record:r}:null;
 };
 const oldTime=Date.parse(r.lastObserved);
 if(Number.isFinite(oldTime)&&time<=oldTime){
  if(time===oldTime&&x.level===r.lastLevel)return candidate();
  if(time===oldTime)delete r.pendingRiver;
  return null;
 }
 const previousAt=r.lastObserved,previousLevel=r.lastLevel;
 r.lastObserved=stamp;r.lastLevel=x.level;r.lastDirection=valid(previousLevel)?Math.sign(x.level-previousLevel):null;
 const band=riverRank(x.level),gap=time-Date.parse(previousAt);
 const comparable=valid(previousLevel)&&gap>0&&gap<=20*60000&&now.getTime()-Date.parse(previousAt)<=20*60000;
 if(x.level<RIVER_RULES.warningMeters){r.riseReference=null;delete r.pendingRiver;return null;}
 // Primer dato o vacío de datos: referencia silenciosa, sin inventar ascenso.
 if(!comparable){r.riseReference=x.level;delete r.pendingRiver;return null;}
 if(r.pendingRiver){
  if(x.level<=previousLevel){delete r.pendingRiver;return null;}
  if(x.level>=r.pendingRiver.level)return candidate();
  delete r.pendingRiver;
 }
 if(x.level<=previousLevel)return null;
 const entry=previousLevel<RIVER_RULES.warningMeters;
 const reference=valid(r.riseReference)?r.riseReference:previousLevel;
 const sinceNotice=x.level-reference;
 if(!entry&&sinceNotice+1e-9<RIVER_RULES.repeatRiseMeters)return null;
 const kind=entry?'threshold':'rise10';
 const crossing={version:3,kind,sensor:id,fromLevel:previousLevel,toLevel:x.level,
  fromBand:riverRank(previousLevel),toBand:band,fromObservedAt:previousAt,referenceLevel:entry?null:reference};
 r.pendingRiver={sequence:++r.sequence,kind,band,level:x.level,observedAt:stamp,
  previousLevel,delta:x.level-previousLevel,reference:'la lectura anterior',sinceNotice,crossing};
 return candidate();
}
export function confirmRiverNotice(r,sequence){
 const p=r.pendingRiver;if(!p||p.sequence!==sequence)return;
 r.announcedBand=p.band;r.lastNotifiedLevel=p.level;r.riseReference=p.level;r.lastNotifiedAt=p.observedAt;
 r.notifiedRank=sequence;delete r.pendingRiver;
}

