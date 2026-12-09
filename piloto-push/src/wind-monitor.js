import {stationDisplayName} from "./station-names.js";
// Regla preventiva local. Los rangos orientan sobre la intensidad, no confirman
// daños ni clasifican ráfagas como viento medio Beaufort. API ya expresa km/h.
export const WIND_RULES=Object.freeze({thresholdKmh:50,comparison:'>=',basis:'windSpeed',version:'speed-ge50-v1',freshMinutes:30,rearmReadings:3});
export const WIND_BANDS=Object.freeze([
 {min:20,name:'Brisa suave',label:'20–28 km/h',level:'viento_aviso',color:'🟡',effect:'Pueden levantarse polvo y objetos ligeros.'},
 {min:29,name:'Brisa fresca',label:'29–38 km/h',level:'viento_aviso',color:'🟡',effect:'Pueden balancearse árboles pequeños y objetos sueltos.'},
 {min:39,name:'Brisa moderada',label:'39–49 km/h',level:'viento_precaucion',color:'🟠',effect:'Pueden moverse ramas grandes y dificultarse el uso de paraguas.'},
 {min:50,name:'Brisa fuerte',label:'50–61 km/h',level:'viento_precaucion',color:'🟠',effect:'Puede dificultarse caminar contra el viento.'},
 {min:62,name:'Viento fuerte',label:'62–74 km/h',level:'viento_peligro',color:'🔴',effect:'Existe riesgo de caída de ramas y objetos.'},
 {min:75,name:'Viento muy fuerte',label:'75–88 km/h',level:'viento_peligro',color:'🔴',effect:'Existe riesgo de daños en estructuras ligeras.'},
 {min:89,name:'Vendaval',label:'89–102 km/h',level:'viento_extremo',color:'🚨🔴',effect:'Existe riesgo importante de caída de árboles y daños estructurales.'},
 {min:103,name:'Viento de tormenta',label:'103–117 km/h',level:'viento_extremo',color:'🚨🔴',effect:'Existe riesgo de daños graves por viento.'},
 {min:118,name:'Vientos de huracán',label:'≥118 km/h',level:'viento_extremo',color:'🚨🔴',effect:'Velocidad de intensidad huracanada; no confirma la presencia de un huracán.'}
]);
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=400;
const number=n=>n==null?'no disponible':n.toFixed(1).replace('.',',')+' km/h';
export function windRank(n){if(!valid(n)||n<WIND_RULES.thresholdKmh)return 0;
 let rank=0;for(const b of WIND_BANDS){if(n<b.min)break;rank++;}return rank;}
export function parseWind(d,now){
 if(!d||!/^ambient-(?:1|2|3|5|6)$/.test(d.id)||d.stale!==false||typeof d.name!=='string'||!d.name.trim()||
  typeof d.observedAt!=='string'||!/(?:Z|[+-]\d{2}:\d{2})$/.test(d.observedAt))return null;
 const time=Date.parse(d.observedAt),age=now.getTime()-time;
 if(!Number.isFinite(time)||age< -5*60000||age>WIND_RULES.freshMinutes*60000)return null;
 const speed=valid(d.windSpeed)?d.windSpeed:null,gust=valid(d.windGust)?d.windGust:null;
 if(speed==null)return null;
 return {id:d.id,name:stationDisplayName(d.id,d.name),location:String(d.location||d.name).trim().slice(0,140),
  speed,gust,peak:speed,when:new Date(time)};
}
function windNotice(x,rank,r){
 const band=WIND_BANDS[rank-1];
 const when=new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(x.when);
 return {verified:true,category:'viento',level:band.level,importance:rank>=7?'critica':rank>=3?'alta':'informativa',
  eventKey:'viento-'+x.id+'-velocidad-v2-ciclo-'+r.cycle+'-categoria-'+rank,
  title:band.color+'🌬️ '+'AVISO DE VIENTO · '+band.name.toLocaleUpperCase('es')+' · '+x.name.slice(0,65),
  body:'Viento registrado: '+number(x.speed)+'. Ráfaga (informativa): '+number(x.gust)+'. Lectura '+when+
   ' (hora de Ecuador). Clasificación: '+band.name+' · '+band.label+'. '+band.effect+
   ' Efectos por verificar en campo.',
  location:x.location,source:x.id.startsWith('public-')?(x.source||'Estación pública complementaria'):'Cinco estaciones BCB-SD – https://monitor.cbsd.gob.ec/',observedAt:x.when.toISOString(),
  recommendation:rank>=7?'Busca refugio en una estructura segura, aléjate de árboles, postes, cables y cubiertas ligeras. Evita desplazamientos y coordina con ECU 911 ante una emergencia.':
   rank>=5?'Permanece en un lugar seguro; aléjate de árboles, postes, cables y estructuras ligeras. Verifica afectaciones en campo sin exponerte.':
   rank>=3?'Asegura objetos sueltos si es seguro; aléjate de árboles, postes y cubiertas ligeras. Evita actividades expuestas al viento.':
   'Asegura objetos sueltos, mantente atento a cambios y evita permanecer bajo ramas o elementos inestables.'};
}
export function nextWind(r,x){
 if(!valid(x.speed))return null;
 // Los rangos conservan sus índices: migrar el umbral sin repetir avisos
 // ya entregados por velocidad. Las ráfagas antiguas no aportan ese historial.
 if(![WIND_RULES.version,'speed-ge39-v1','speed-ge20-v1','speed-gt20-v1'].includes(r.basis)){r.active=false;r.notifiedRank=0;r.below=0;}
 r.basis=WIND_RULES.version;
 const stamp=x.when.toISOString(),previous=r.lastObserved;
 if(previous&&stamp<previous)return null;
 const newer=!previous||stamp>previous,gap=x.when.getTime()-Date.parse(previous);
 if(newer&&gap>WIND_RULES.freshMinutes*60000){r.active=false;r.notifiedRank=0;r.below=0;}
 r.lastObserved=stamp;
 const rank=windRank(x.speed);
 if(!rank){
  if(newer&&x.speed!=null){r.below=gap>10*60000?1:(r.below||0)+1;
   if(r.below>=WIND_RULES.rearmReadings){r.active=false;r.notifiedRank=0;}}
  return null;
 }
 r.below=0;
 if(!r.active){r.active=true;r.cycle=(r.cycle||0)+1;r.notifiedRank=0;}
 return rank>r.notifiedRank?{rank,record:r,alert:windNotice(x,rank,r)}:null;
}

