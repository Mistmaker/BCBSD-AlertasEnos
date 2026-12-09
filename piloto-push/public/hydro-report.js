// Reporte hidrológico provincial (Hydroviewer INAMHI + FFGS + PERSIANN).
// Contrato compartido: Worker (cálculo y validación), Telegram y aplicación.
// Lenguaje ciudadano: el texto NO menciona códigos de tramo, períodos de retorno
// ni terminología de modelación.
export const BASE_URL='https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev';
export const HYDRO_REPORT_LEVELS=Object.freeze([
 {code:'normal',emoji:'⚪',name:'NORMAL',meaning:'No se esperan incrementos significativos del nivel de los ríos.'},
 {code:'vigilancia',emoji:'🟡',name:'VIGILANCIA',meaning:'Posibles incrementos graduales de caudal.'},
 {code:'atencion',emoji:'🟠',name:'ATENCIÓN',meaning:'Alta probabilidad de crecimiento del nivel de los ríos.'},
 {code:'alerta',emoji:'🔴',name:'ALERTA',meaning:'Probabilidad significativa de inundación o desbordamiento.'}
]);
export const TRENDS=Object.freeze({subiendo:'↗️ Subiendo',estable:'➡️ Estable',bajando:'↘️ Bajando'});
const TOACHI=[670105828,670106852,670109925,670108901];
// Tramos de referencia por sector (orden: el primero es el cauce principal del sector).
// Tramos de referencia por sector (el primero es el cauce principal). Se unen a los tramos
// del catálogo territorial por parroquia (cobertura ≥ 50 %, Catalogo_corregido.json).
// Ríos por sector: mapa IGM 1:300.000 de Santo Domingo de los Tsáchilas (rótulos verificados,
// 26/10/2026) y datos del administrador (26/10/2026: Julio Moreno, San Gabriel del Baba, Nueva Esperanza,
// Ciudad de Santo Domingo, Santa María del Toachi, El Esfuerzo, Puerto Limón, Valle Hermoso, Nuevo Israel, Puerto Nuevo y
// Mar de la Tranquilidad).
const S=(key,name,rivers,reaches,parish=[],extra={})=>({key,name,rivers,reaches:[...new Set([...reaches,...parish])],...extra});
export const HYDRO_SECTORS=Object.freeze([
 S('union-toachi','La Unión del Toachi',['Toachi','Pilatón'],[670108901,670106853]),
 S('alluriquin','Alluriquín',['Toachi','Damas','Pilatón'],[670108901,670064870,670109925],
  [670060769,670063848,670064864,670064868,670065888,670065889,670065892,670066912,670067936,670067937,670068960,670071011,670072033,
   670073058,670074082,670074087,670075106,670075111,670082277,670087398,670090469,670091492,670092516,670098661]),
 S('ciudad-santo-domingo','Ciudad de Santo Domingo',['Pupusá','Pove','Verde','Peripa','Code','Chiguilpe','Chila Grande','Chila Chico','Estero Penipe'],
  [670063844,670079205,670082272],[],{riverLabel:'Estero urbano de Santo Domingo'}),
 S('puerto-nuevo','Puerto Nuevo',['Mulaute','El Dorado','de las Damas'],[670068960,670073058,670074082,670060769,670064864,670065889]),
 S('mar-tranquilidad','Mar de la Tranquilidad',['Mulaute'],[670066912,670051552]),
 S('epmapa-lelia','Planta de Captación EPMAPA',['Lelia'],[670090469,670075111]),
 S('cooperativa-ecuador','Cooperativa Ecuador (vía Quito)',['Lelia','Damas','Toachi'],[670105828,670090469,670064870]),
 S('san-gabriel-baba','San Gabriel del Baba',['Baba','Magdalena'],[670071012,670069988,670040292]),
 S('julio-moreno','Julio Moreno Espinosa',['Baba','Malicia'],
  [670081253,670077158,670095589,670096613,670072040,670063846,670062822,670061798,670040295,670064872,670063848,670062825,670061801,670047466,670080229],[],{riverLabel:'Baba o Malicia'}),
 S('nueva-esperanza','Recinto Nueva Esperanza',['Baba','Otongo','Tazha','Aquepí'],[670088422,670072040,670077158]),
 S('santa-maria-toachi','Santa María del Toachi',['Toachi Grande','Baba','Bimbe','Damas'],
  [670076145,670109939,670090482,670078193,670077169,670064881,670058736,670030065,670077168,670087405],
  [670049517,670050541,670055664,670056688,670057712,670062830,670073071,670078190,670078192,670079214,670080238,670081263,670083313,670086381]),
 S('san-jacinto-bua','San Jacinto del Búa',['Búa','Chila','Ompi Grande','Soberano'],
  [670063840,670062816,670051550,670076127,670073055,670056669,670061787,670046426,670076124],[670056672,670066910,670073053]),
 S('puerto-limon','Puerto Limón',['Copal','Salgana','Peripa','Congoma','El Poste','Sandima'],[670085350,670086373,670083300,670080228],[670033127,670081252,670085349]),
 S('luz-america','Luz de América',['Salgana','Congoma','Ila'],[670064871,670062823],
  [670056683,670058728,670063847,670067947,670067948,670079211,670082282,670083303,670083308,670084327,670084332,670085353,670085356,670089446,670092522,670094573,670104809]),
 S('valle-hermoso','Valle Hermoso',['Toachi','Blanco','Cristal','Mulaute','Meme Chico','Las Juntas','Como Hacemos'],[670086365,670066908],
  [670051549,670062811,670066905,670071004,670079197,670085340,670085341,670087388]),
 S('el-esfuerzo','El Esfuerzo',['Baba','El Bolo','Ila'],[670066924],
  [670038252,670047466,670054632,670061801,670062825,670073066,670075114,670085351]),
 S('nuevo-israel','Nuevo Israel',['Pupusá','Cajones','Guichipe','Copal'],[670079204]),
 S('la-concordia','La Concordia',['Blanco','Mache','Como Hacemos'],[670066908,670061786,670056666,670097625,670084316,670057689],[670067929]),
 S('monterrey','Monterrey',['Búa','La Virgencita','Guabal'],[670073051,670057690,670074077,670077149,670084316]),
 S('la-villegas','La Villegas',['Mache','Ompi Grande'],[670075101,670061787,670076125]),
 S('plan-piloto','Plan Piloto',['Blanco','Mache','Como Hacemos'],[670023899,670076124])
]);
// Nombre de río por tramo cuando la identificación está verificada en el catálogo.
const RIVER_OF=new Map([
 ...TOACHI.map(id=>[id,'Toachi']),[670064870,'Damas'],[670066908,'Cristal'],[670075111,'Lelia'],[670090469,'Lelia'],
 [670071012,'Baba'],[670069988,'Baba'],[670040292,'Baba'],[670081253,'Baba'],[670064871,'Baba'],
 [670088422,'Baba'],[670072040,'Otongo'],[670077158,'Tazha']
]);
// Parroquias de cabecera de los ríos Toachi y Pilatón (aguas arriba de Alluriquín y Unión del Toachi).
export const UPSTREAM_PARISHES=Object.freeze(['Lloa','Manuel Cornejo Astorga (Tandapi)','Aloag','Las Pampas','Sigchos','Palo Quemado']);
const UPSTREAM_LABEL=new Map([['Manuel Cornejo Astorga (Tandapi)','Tandapi']]);
// Sin prioridad fija: los sectores se ordenan según el pronóstico del día.
//  1. nivel del reporte · 2. crecida repentina (FFGS)
//  3. pronóstico hidrometeorológico Hydroviewer: magnitud de la crecida prevista en 7 días,
//     tramos del sector con crecida, riesgo FFGS de crecida en 24 h y caudal en ascenso
//  4. inicio más próximo · 5. lluvia satelital 24 h y 72 h
const H=s=>s.hydro||{};
export function byForecast(a,b){
 return b.level-a.level||(b.flashFlood?1:0)-(a.flashFlood?1:0)||
  (H(b).peak??0)-(H(a).peak??0)||(H(b).exposed??0)-(H(a).exposed??0)||(H(b).ffr??-1)-(H(a).ffr??-1)||
  (b.trend==='subiendo'?1:0)-(a.trend==='subiendo'?1:0)||
  String(a.firstDay||'9999').localeCompare(String(b.firstDay||'9999'))||(b.rain24??-1)-(a.rain24??-1)||(b.rain72??-1)-(a.rain72??-1);
}
export const ALL_REACHES=Object.freeze([...new Set(HYDRO_SECTORS.flatMap(s=>s.reaches))]);
const MONTHS=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const WEEKDAYS=['dom','lun','mar','mié','jue','vie','sáb'];
export function addDays(iso,n){const d=new Date(iso+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
export function shortDate(iso){const d=new Date(iso+'T12:00:00Z');return WEEKDAYS[d.getUTCDay()]+' '+d.getUTCDate()+' '+MONTHS[d.getUTCMonth()];}
export function longDate(iso){const d=new Date(iso+'T12:00:00Z');return d.getUTCDate()+' '+MONTHS[d.getUTCMonth()]+' '+d.getUTCFullYear();}
export function ecuadorDay(now){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Guayaquil',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));}
export function ecuadorTime(now){return new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(now));}
const mm=v=>new Intl.NumberFormat('es-ES',{maximumFractionDigits:0}).format(v);
export function dayText(day,reportDate){
 const n=daysBetween(reportDate,day);
 return n===0?'hoy':n===1?'mañana':'el '+shortDate(day);
}
// Identificación ciudadana de un tramo desde el catálogo territorial de la aplicación.
export function placeFromRow(row){
 if(!row)return null;
 const name=String(row.name||''),parish=String(row.sector||'').split(/[,/]/)[0].trim();
 const river=name.match(/^R[ií]o\s+([^·]+?)\s*(?:·|$)/);
 const near=String(row.reference||'').split(',')[0].trim();
 const label=river?'Río '+river[1].trim():near?'Estero cerca de '+near:null;
 return label?{label:label.slice(0,70),parish:parish.slice(0,50)}:null;
}
const daysBetween=(a,b)=>Math.round((Date.parse(b+'T12:00:00Z')-Date.parse(a+'T12:00:00Z'))/86400000);

// Niveles diarios del tramo re-indexados para que el día 1 sea la fecha del reporte.
export function reachDays(levels,runDate,reportDate){
 const shift=daysBetween(runDate,reportDate);
 return Array.from({length:14},(_,i)=>Number(levels[i+shift])||0);
}
const maxIn=(days,a,b)=>Math.max(0,...days.slice(a-1,b));
const firstAtLeast=(days,level,limit=14)=>{const i=days.slice(0,limit).findIndex(v=>v>=level);return i<0?null:i+1;};
export function reachProbability(days){
 if(maxIn(days,1,3)>=5||maxIn(days,1,7)>=10)return 'Alta';
 if(maxIn(days,1,3)>=2||maxIn(days,4,7)>=5)return 'Moderada';
 if(maxIn(days,4,14)>=2)return 'Baja';
 return null;
}
export function floodLevel(days,{critical=false,meteo=false,heavyRain=false,saturated=false}={}){
 if(maxIn(days,1,2)>=10||maxIn(days,1,3)>=25)return 3;
 if(maxIn(days,1,3)>=5||maxIn(days,1,7)>=10||(maxIn(days,1,2)>=2&&(critical||meteo||heavyRain)))return 2;
 if(maxIn(days,1,7)>=2||maxIn(days,8,14)>=5||critical||(saturated&&heavyRain))return 1;
 return 0;
}
// Primer día en que aparece la intensidad que justifica el nivel asignado.
export function levelOnset(days,level){
 const th=[2,2,5,10][level]??2;
 return firstAtLeast(days,th,7)??firstAtLeast(days,2,7)??firstAtLeast(days,th)??firstAtLeast(days,2);
}
export function trendFromFlows(rows){
 // rows: [{time, mean}] del pronóstico medio (cada 3 h). Se compara el primer día con el máximo de los dos siguientes.
 const v=(rows||[]).map(r=>r.mean).filter(Number.isFinite);
 if(v.length<16)return null;
 const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
 const first=avg(v.slice(0,8)),next=Math.max(avg(v.slice(8,16)),v.length>=24?avg(v.slice(16,24)):0);
 if(!(first>0))return null;
 const ratio=next/first;
 return ratio>=1.15?'subiendo':ratio<=0.85?'bajando':'estable';
}
export function trendFromDays(days){
 const now=days[0],soon=maxIn(days,2,3);
 return soon>now?'subiendo':now>0&&soon<now?'bajando':'estable';
}
function riverName(name,capital=false){
 const n=String(name);
 if(/^estero/i.test(n))return (capital?n[0].toUpperCase():n[0].toLowerCase())+n.slice(1);
 return (capital?'Río ':'río ')+n;
}
function soilText(asm){
 if(!Number.isFinite(asm))return null;
 return asm>=0.8?'saturado':asm>=0.6?'muy húmedo':asm>=0.4?'húmedo':'con humedad normal';
}
function ffgsCritical(f){return ffgsLevel(f)>0;}
// FFGS (crecidas repentinas, próximas 24 h): riesgo ffr y relación lluvia prevista / lluvia crítica.
//  ALERTA   ffr ≥ 0,75  o  lluvia prevista ≥ 125 % de la crítica
//  ATENCIÓN ffr ≥ 0,50  o  lluvia prevista ≥ 100 % de la crítica
export function ffgsLevel(f){
 if(!f)return 0;
 const ratio=Number.isFinite(f.fmap)&&Number.isFinite(f.ffg)&&f.ffg>0?f.fmap/f.ffg:0,ffr=Number.isFinite(f.ffr)?f.ffr:0;
 return ffr>=0.75||ratio>=1.25?3:ffr>=0.5||ratio>=1?2:0;
}
function situation(level,river,day,cause,reportDate){
 const when=day?' desde '+dayText(day,reportDate):'',of=' del '+riverName(river);
 if(cause==='repentina')return level===3?'Riesgo alto de crecida repentina y desbordamiento'+of+' en las próximas 24 horas.':
  'Crecida repentina probable'+of+' en las próximas 24 horas.';
 if(level===3)return 'Posible desbordamiento'+of+when+'.';
 if(level===2)return cause==='lluvia'?'Lluvias intensas sobre suelo húmedo: crecida rápida probable'+of+'.':'Crecida probable'+of+when+'.';
 if(level===1)return cause==='lluvia'?'Suelos saturados y lluvias: posible aumento rápido del caudal.':'Posible aumento gradual del caudal'+of+when+'.';
 return 'Sin incrementos significativos previstos.';
}

/**
 * Construye el reporte con:
 *  flood   {runDate, reaches:{[comid]:[14 niveles]}}  (alertas por tramo Hydroviewer)
 *  meteo   [{warning,type,start,end}] vigentes
 *  ffgs    {run, sectors:{[key]:{asm,ffg,fmap,ffr}}}
 *  rain    {date, sectors:{[key]:{h24,h72}}}          (PERSIANN PDIR, mm)
 *  flows   {[comid]:[{time,mean}]}                    (pronóstico medio)
 */
// Estaciones INAMHI (visor oficial): lluvia acumulada de la última hora. Se muestran desde
// 0,1 mm; los avisos de lluvia solo se emiten por el sistema de estaciones al alcanzar el
// umbral programado (20 mm/h). Este reporte no crea avisos nuevos por estas lecturas.
export const INAMHI_VISIBLE_MM=0.1,INAMHI_ALERT_MM_H=20;
export function inamhiReadings(status,now){
 const t=typeof now==='number'?now:Date.parse(now);
 const queryAge=t-Date.parse(status?.checkedAt);
 if(!Array.isArray(status?.stations)||!(queryAge>=-5*60000&&queryAge<=12*60000))return null;
 const fresh=status.stations.filter(s=>{const age=t-Date.parse(s?.observedAt);
  return s?.status==='activo'&&s.stale===false&&Number.isFinite(age)&&age>=-5*60000&&age<=180*60000&&
   typeof s.hourlyRain==='number'&&Number.isFinite(s.hourlyRain)&&s.hourlyRain>=0&&s.hourlyRain<=1000;});
 return {total:status.stations.length,transmitting:fresh.length,
  readings:fresh.filter(s=>s.hourlyRain>=INAMHI_VISIBLE_MM).sort((a,b)=>b.hourlyRain-a.hourlyRain).map(s=>({
   name:String(s.name||s.code||'Estación').split(' · ')[0].slice(0,40),location:String(s.location||'').slice(0,60),
   mm:Math.round(s.hourlyRain*100)/100,observedAt:new Date(Date.parse(s.observedAt)).toISOString()}))};
}
export function buildHydroReport({now,flood,meteo=[],ffgs=null,rain=null,flows={},places={},previous=null,kind='diario',stations=null}){
 const reportDate=ecuadorDay(now);
 if(!flood?.runDate||!flood.reaches)throw Error('Sin alertas Hydroviewer');
 const lag=daysBetween(flood.runDate,reportDate);
 if(lag<0||lag>2)throw Error('Pronóstico Hydroviewer no vigente');
 const meteoActive=meteo.length>0;
 // Nombre propio del tramo: río verificado, río de la red GIS o «Estero cerca de …» del catálogo.
 const nameOf=id=>{
  const n=RIVER_OF.get(id);if(n)return n;
  const p=placeFromRow(places[id]);return p?p.label.replace(/^Río /,''):null;
 };
 const sectors=HYDRO_SECTORS.map(s=>{
  const present=s.reaches.filter(id=>Array.isArray(flood.reaches[id]));
  const f=ffgs?.sectors?.[s.key]||null,r=rain?.sectors?.[s.key]||null;
  const critical=ffgsCritical(f),heavy=Number.isFinite(r?.h24)&&r.h24>=50,saturated=Number.isFinite(f?.asm)&&f.asm>=0.8;
  let level=0,best=null,peak=0,exposed=0;
  for(const id of present){
   const days=reachDays(flood.reaches[id],flood.runDate,reportDate);
   const week=maxIn(days,1,7);peak=Math.max(peak,week);if(week>=2)exposed++;
   const l=floodLevel(days,{critical,meteo:meteoActive,heavyRain:heavy,saturated});
   const first=levelOnset(days,l);
   const score=[l,-(first??99),Math.max(...days)];
   if(!best||score[0]>best.score[0]||(score[0]===best.score[0]&&(score[1]>best.score[1]||(score[1]===best.score[1]&&score[2]>best.score[2]))))
    best={id,days,first,score};
   level=Math.max(level,l);
  }
  const flash=ffgsLevel(f);
  const sudden=flash>level;
  if(sudden)level=flash;
  const fromRain=!sudden&&level>0&&best&&best.score[2]<2;
  const main=best?.id??present[0]??s.reaches[0];
  const focus=best&&best.score[2]>=2?best.id:main;
  // Crecida repentina: la señal es de la cuenca del sector, se nombra su río principal.
  const river=sudden?(RIVER_OF.get(s.reaches[0])||s.rivers[0]):nameOf(focus)||(focus===s.reaches[0]?s.riverLabel||s.rivers[0]:'Estero del sector');
  const firstDay=best?.first?addDays(reportDate,best.first-1):null;
  const trend=trendFromFlows(flows[present[0]])||trendFromFlows(flows[main])||(best?trendFromDays(best.days):'estable');
  return {key:s.key,name:s.name,rivers:s.rivers,level,trend,river,
   firstDay:sudden?reportDate:best&&best.score[2]>=2?firstDay:null,coverage:present.length,expected:s.reaches.length,
   situation:sudden?situation(level,river,null,'repentina',reportDate):
    present.length?situation(level,river,best&&best.score[2]>=2?firstDay:null,fromRain?'lluvia':null,reportDate):'Sin datos del pronóstico oficial para este sector.',
   soil:soilText(f?.asm),flashFlood:critical,
   rain24:Number.isFinite(r?.h24)?Math.round(r.h24):null,rain72:Number.isFinite(r?.h72)?Math.round(r.h72):null,
   // Pronóstico hidrometeorológico Hydroviewer (uso interno para el orden; no se publica como cifra).
   hydro:{peak,exposed,ffr:Number.isFinite(f?.ffr)?Math.round(f.ffr*100)/100:null}};
 }).sort(byForecast);
 const rivers=[];
 for(const s of HYDRO_SECTORS)for(const id of s.reaches){
  const lv=flood.reaches[id];if(!Array.isArray(lv))continue;
  const days=reachDays(lv,flood.runDate,reportDate),p=reachProbability(days);if(!p)continue;
  const river=nameOf(id)||(id===s.reaches[0]?s.riverLabel||s.rivers[0]:null);
  if(!river)continue;
  const first=firstAtLeast(days,p==='Alta'?5:2)??firstAtLeast(days,2);
  const rank={Alta:3,Moderada:2,Baja:1};
  const same=rivers.find(x=>x.river===river&&x.day===first&&x.probability===p);
  if(same){if(!same.sectors.includes(s.name))same.sectors.push(s.name);continue;}
  const prev=rivers.find(x=>x.river===river&&x.sectors.includes(s.name));
  if(prev){if(rank[p]>rank[prev.probability]||(rank[p]===rank[prev.probability]&&first<prev.day))Object.assign(prev,{probability:p,day:first});continue;}
  rivers.push({river,sectors:[s.name],probability:p,day:first});
 }
 const assigned=new Set(ALL_REACHES),others=[],upstreamBy=new Map();
 for(const [key,lv] of Object.entries(flood.reaches)){
  const id=Number(key);if(assigned.has(id))continue;
  const place=placeFromRow(places[id]);
  if(!place)continue;
  const days=reachDays(lv,flood.runDate,reportDate);
  const province=flood.meta?.[id]?.province;
  // El nivel provincial solo considera tramos dentro de Santo Domingo de los Tsáchilas.
  if(province&&!/SANTO DOMINGO/i.test(province)){
   if(!UPSTREAM_PARISHES.includes(place.parish))continue;
   const l=floodLevel(days);if(l<2)continue;
   const first=levelOnset(days,l),g=upstreamBy.get(place.parish)||{parish:UPSTREAM_LABEL.get(place.parish)||place.parish,level:0,count:0,firstDay:null};
   g.count++;
   const day=first?addDays(reportDate,first-1):null;
   if(l>g.level||(l===g.level&&day&&(!g.firstDay||day<g.firstDay))){g.level=l;g.firstDay=day;}
   upstreamBy.set(place.parish,g);
   continue;
  }
  const l=floodLevel(days,{meteo:meteoActive});
  if(!l)continue;
  const first=levelOnset(days,l);
  others.push({label:place.label,parish:place.parish,level:l,firstDay:first?addDays(reportDate,first-1):null,
   probability:reachProbability(days)||'Baja',peak:Math.max(...days)});
 }
 others.sort((a,b)=>b.level-a.level||b.peak-a.peak||String(a.firstDay).localeCompare(String(b.firstDay)));
 for(const o of others.filter(o=>o.probability==='Alta'))rivers.push({river:o.label.replace(/^Río /,''),sectors:[o.parish],probability:o.probability,day:daysBetween(reportDate,o.firstDay)+1,other:true});
 for(const x of rivers)x.sector=x.sectors.join(', ').slice(0,80);
 const order={Alta:0,Moderada:1,Baja:2};
 rivers.sort((a,b)=>order[a.probability]-order[b.probability]||a.day-b.day);
 // Solo tramos que el Hydroviewer asigna a la provincia (la descarga cubre un recuadro con
 // tramos de provincias vecinas). Sin metadatos de provincia se usan todos los recibidos.
 const meta=flood.meta||{},tagged=Object.keys(flood.reaches).filter(id=>meta[id]?.province);
 const provincialIds=tagged.length?tagged.filter(id=>/SANTO DOMINGO/i.test(meta[id].province)):Object.keys(flood.reaches);
 const all=provincialIds.map(id=>reachDays(flood.reaches[id],flood.runDate,reportDate));
 const exposed=all.filter(d=>maxIn(d,1,7)>=2).length;
 const level=Math.max(...sectors.map(s=>s.level),...others.map(o=>o.level));
 const top=sectors.filter(s=>s.level===level&&level>0);
 const rainValues=sectors.filter(s=>s.rain24!==null);
 const wettest=rainValues.sort((a,b)=>b.rain24-a.rain24)[0]||null;
 const persistent=sectors.filter(s=>(s.rain24??0)>=20).length;
 const soils=sectors.map(s=>ffgs?.sectors?.[s.key]?.asm).filter(Number.isFinite);
 const report={version:1,kind,date:reportDate,time:ecuadorTime(now),checkedAt:new Date(now).toISOString(),
  runDate:flood.runDate,level,
  sectors,
  rivers:rivers.slice(0,10).map(({sectors,other,...x})=>x),
  others:others.slice(0,5).map(({peak,...o})=>o),
  upstream:[...upstreamBy.values()].sort((a,b)=>b.level-a.level||b.count-a.count).slice(0,4),
  province:{reaches:all.length,exposed,
   strongest:top.length?{sector:top[0].name,river:top[0].river,day:top[0].firstDay}:
    others[0]&&others[0].level===level&&level>0?{sector:others[0].parish,river:others[0].label.replace(/^Río /,'').replace(/^Estero/,'estero'),day:others[0].firstDay}:null,
   rainMax:wettest?{sector:wettest.name,h24:wettest.rain24,h72:wettest.rain72}:null,
   rainSectors:persistent,
   soil:soils.length?soilText(Math.max(...soils)):null,
   flashFloodSectors:sectors.filter(s=>s.flashFlood).map(s=>s.name)},
  meteo:meteo.slice(0,3).map(w=>({warning:String(w.warning),type:String(w.type||'Lluvias'),end:String(w.end)})),
  ...(stations?{stations}:{}),
  sources:{flood:true,ffgs:!!ffgs,rain:!!rain,flows:Object.keys(flows).length>0,stations:!!stations},
  changes:previous?changesSince(previous,sectors,meteo,others,[...upstreamBy.values()]):[]};
 return report;
}
export function changesSince(previous,sectors,meteo=[],others=[],upstream=[]){
 const out=[];const prev=new Map((previous.sectors||[]).map(s=>[s.key,s]));
 for(const s of sectors){
  const p=prev.get(s.key);if(!p)continue;
  const L=HYDRO_REPORT_LEVELS[s.level];
  if(s.level>p.level)out.push({type:p.level===0?'nuevo_sector':'sube_nivel',level:s.level,text:L.emoji+' '+s.name+': sube a '+L.name+'.'});
  else if(s.level>0&&s.firstDay&&p.firstDay&&s.firstDay<p.firstDay)out.push({type:'adelanto',text:'⏩ '+s.name+': la crecida se adelanta al '+shortDate(s.firstDay)+'.'});
  else if(s.level>0&&s.firstDay&&!p.firstDay)out.push({type:'nuevo_pronostico',text:'🆕 '+s.name+': nuevo pronóstico de crecida desde el '+shortDate(s.firstDay)+'.'});
  if(s.flashFlood&&!p.flashFlood)out.push({type:'ffgs',text:'⚡ '+s.name+': riesgo de crecida repentina en las próximas 24 horas.'});
  if((s.rain24??0)>=50&&(p.rain24??0)<50)out.push({type:'lluvia',text:'🌧️ '+s.name+': lluvia intensa acumulada de '+mm(s.rain24)+' mm en 24 horas.'});
 }
 const before=new Map((previous.others||[]).map(o=>[o.label,o]));
 for(const o of others.filter(o=>o.level>=2)){
  const p=before.get(o.label);
  if(!p||o.level>p.level)out.push({type:'nuevo_sector',text:HYDRO_REPORT_LEVELS[o.level].emoji+' '+o.label+' ('+o.parish+'): crecida probable'+(o.firstDay?' desde el '+shortDate(o.firstDay):'')+'.'});
 }
 const up=new Map((previous.upstream||[]).map(u=>[u.parish,u]));
 for(const u of upstream.filter(u=>u.level>=3)){
  const p=up.get(u.parish);
  if(!p||p.level<3)out.push({type:'cuenca_alta',text:'⛰️ Cuenca alta ('+u.parish+'): crecida fuerte prevista'+(u.firstDay?' desde el '+shortDate(u.firstDay):'')+'; puede llegar más agua al Toachi.'});
 }
 const known=new Set((previous.meteo||[]).map(w=>w.warning));
 for(const w of meteo)if(!known.has(String(w.warning)))out.push({type:'meteo',text:'🌦️ Nueva advertencia meteorológica INAMHI N.º '+w.warning+'.'});
 return out;
}
// Recomendaciones por nivel: ciudadanía y personal de emergencia (BCB-SD, COE, SNGR).
export const CITIZEN_ADVICE=Object.freeze([
 ['🎒 Mantenga lista su mochila de emergencia.',
  '🏠 Revise su plan familiar de emergencia: punto de encuentro y ruta segura.',
  '🏘️ Participe en el plan comunitario de emergencias de su barrio o recinto.'],
 ['🚫 Evite bañarse, pescar o cruzar ríos y esteros.',
  '🎒 Revise su mochila de emergencia: documentos, medicinas, agua, linterna, radio y cargador.',
  '🏠 Repase su plan familiar de emergencia: punto de encuentro, ruta segura y contactos.',
  '🏘️ Active el plan comunitario de emergencias y la cadena de aviso entre vecinos.',
  '👀 Observe el río solo desde lugares altos y seguros; avise a su líder comunitario si sube.'],
 ['🏃 Aléjese de las orillas y zonas bajas.',
  '🌉 No cruce puentes peatonales, vados ni pasos inundados.',
  '🎒 Tenga lista su mochila de emergencia y aplique su plan familiar y el plan comunitario de emergencias.',
  '📄 Asegure documentos, medicinas y alimentos; apoye a niños, adultos mayores y personas con discapacidad.',
  '🏘️ Coordine con su comité o líder comunitario.'],
 ['⛰️ Si vive cerca del río, salga ya hacia un lugar alto: no espere a que el agua llegue a su vivienda.',
  '🚨 Si las autoridades ordenan evacuar, hágalo de inmediato por la ruta indicada.',
  '🎒 Lleve su mochila de emergencia y siga su plan familiar y el plan comunitario de emergencias.',
  '🌉 No cruce puentes, vados ni pasos inundados; evite las vías junto a ríos y quebradas.',
  '🧓 Ayude a niños, adultos mayores y personas con discapacidad.',
  '🏘️ Siga las indicaciones de su comité barrial.']
]);
export const RESPONDER_ADVICE=Object.freeze([
 ['📋 Monitoreo de rutina: próximo reporte, estaciones y SAT.',
  '🛠️ Mantener operativos equipos de rescate acuático, bombas y generadores.'],
 ['👁️ Monitoreo reforzado de los sectores en vigilancia y de las estaciones SAT.',
  '📡 Confirmar comunicación con líderes comunitarios y GAD parroquiales.',
  '🛠️ Revisar equipos de rescate acuático, bombas, generadores y recursos de albergue.'],
 ['🚒 Alistamiento de unidades de rescate acuático en los sectores en ATENCIÓN.',
  '🔍 Recorridos de verificación en puentes, vados y riberas, desde lugares seguros.',
  '🏫 Preparar albergues temporales y revisar rutas de evacuación.',
  '📡 Enlace con el COE cantonal y los líderes comunitarios.',
  '📝 Reportar novedades de campo al centro de operaciones.'],
 ['🚨 Activar los protocolos de respuesta y convocar al COE cantonal.',
  '🚒 Despliegue preventivo de rescate acuático en los sectores en ALERTA.',
  '🏃 Apoyar la evacuación preventiva de riberas y zonas bajas; priorizar a grupos vulnerables.',
  '🚧 Coordinar con Policía y ANT el cierre de vías y pasos junto a ríos.',
  '🏫 Habilitar albergues temporales.']
]);
export const OFFICIAL_LINE='📻 Infórmese solo por canales oficiales (BCB-SD, SNGR, INAMHI) y no difunda rumores.';
export const ECU911_LINE='📞 En caso de emergencia llame al ECU-911 y siga las indicaciones de las autoridades.';
export const RESPONDER_LINE='📡 Enlace permanente con ECU-911 y SNGR; la seguridad del personal es lo primero.';
export function recommendations(level){return CITIZEN_ADVICE[level]||CITIZEN_ADVICE[0];}
export function responderAdvice(level){return RESPONDER_ADVICE[level]||RESPONDER_ADVICE[0];}
// Texto corto (≤ 350) para el campo «recomendación» del aviso en la aplicación.
export function shortRecommendation(level){
 const first=(CITIZEN_ADVICE[level]||CITIZEN_ADVICE[0])[0].replace(/^\S+\s/,'');
 return (first+' Infórmese solo por canales oficiales. Mantenga lista su mochila de emergencia y su plan familiar y comunitario de emergencias. Emergencias: ECU-911.').slice(0,350);
}
export function hydroReportTitle(r){
 const L=HYDRO_REPORT_LEVELS[r.level];
 return (r.kind==='extraordinario'?'🚨 ALERTA HIDROLÓGICA EXTRAORDINARIA':r.kind==='correccion'?'✅ CORRECCIÓN · REPORTE HIDROLÓGICO':'🌊 REPORTE HIDROLÓGICO DIARIO')+' · '+L.emoji+' '+L.name;
}
export function hydroReportSummary(r){
 const L=HYDRO_REPORT_LEVELS[r.level],p=r.province;
 const watched=r.sectors.filter(s=>s.level>0).length;
 if(!watched&&r.level)return L.emoji+' Nivel provincial '+L.name+'. '+(r.others[0]?r.others[0].label+' ('+r.others[0].parish+')':'Un afluente')+' con aumento de caudal previsto; sectores vigilados sin novedad.';
 if(!r.level)return L.emoji+' Nivel provincial '+L.name+'. '+L.meaning+' Ríos de la provincia sin crecidas previstas en los próximos 7 días.';
 return L.emoji+' Nivel provincial '+L.name+'. '+watched+' de '+r.sectors.length+' sectores bajo vigilancia'+
  (p.strongest?'; mayor riesgo en '+p.strongest.sector+' ('+riverName(p.strongest.river)+(p.strongest.day?', desde '+dayText(p.strongest.day,r.date):'')+')':'')+'.';
}
// Ajuste progresivo para que el mensaje completo quepa en Telegram (sin cortar secciones).
const FIT_STEPS=[{rivers:6,others:3,citizen:9,responders:9},{rivers:5,others:2,citizen:9,responders:9},
 {rivers:4,others:2,citizen:6,responders:5},{rivers:3,others:1,citizen:5,responders:4},{rivers:3,others:1,citizen:4,responders:3},{rivers:2,others:0,citizen:3,responders:2}];
export function hydroReportText(r,options={}){
 for(const limits of FIT_STEPS){
  const text=composeReport(r,options,limits);
  if(text.length<=3900)return text;
 }
 return fitTelegram(composeReport(r,options,FIT_STEPS.at(-1)).split('\n'));
}
function composeReport(r,{link=null}={},limits){
 const L=HYDRO_REPORT_LEVELS[r.level],p=r.province;
 const watched=r.sectors.filter(s=>s.level>0).sort(byForecast);
 const calm=r.sectors.filter(s=>s.level===0).map(s=>s.name);
 const lines=[
  r.kind==='extraordinario'?'🚨 <b>ALERTA HIDROLÓGICA EXTRAORDINARIA</b>':r.kind==='correccion'?'✅ <b>CORRECCIÓN · REPORTE HIDROLÓGICO</b>':'🌊 <b>REPORTE HIDROLÓGICO</b>',
  '<b>SANTO DOMINGO DE LOS TSÁCHILAS</b>',
  '📅 Fecha: '+longDate(r.date)+'   🕗 Hora: '+r.time,
  ''];
 if(r.correction){
  lines.push('⚠️ <b>'+r.correction+'</b>','');
 }
 if(r.kind==='extraordinario'&&r.changes.length){
  lines.push('⚠️ <b>CAMBIOS RESPECTO AL ÚLTIMO REPORTE</b>',...[...r.changes].sort((a,b)=>(b.level??0)-(a.level??0)).slice(0,6).map(c=>'• '+c.text),'');
 }
 lines.push('📊 <b>SITUACIÓN GENERAL</b>',
  L.emoji+' Nivel provincial: <b>'+L.name+'</b> — '+L.meaning,
  r.level?('Se prevé aumento del caudal en '+watched.length+' de '+r.sectors.length+' sectores vigilados'+
   (p.strongest?'. Mayor riesgo: <b>'+p.strongest.sector+'</b> ('+riverName(p.strongest.river)+(p.strongest.day?', desde '+dayText(p.strongest.day,r.date):'')+')':'')+'.')
   :'Los ríos de la provincia se mantienen sin crecidas previstas para los próximos 7 días.');
 if(p.rainMax)lines.push('🌧️ Lluvia estimada por satélite: hasta '+mm(p.rainMax.h24)+' mm en 24 h en '+p.rainMax.sector+''+
  (Number.isFinite(p.rainMax.h72)?' y '+mm(p.rainMax.h72)+' mm en 72 h':'')+
  (p.rainSectors>1?'; lluvias extendidas en '+p.rainSectors+' sectores':'')+'.');
 if(r.stations){
  const dec=v=>new Intl.NumberFormat('es-EC',{minimumFractionDigits:1,maximumFractionDigits:2}).format(v);
  const st=r.stations,list=st.readings.slice(0,5);
  if(list.length){
   lines.push('🌧️ Estaciones INAMHI (lluvia de la última hora): '+list.map(x=>x.name+(x.location?' ('+x.location+')':'')+' '+dec(x.mm)+' mm').join(' · ')+'.');
   const over=list.filter(x=>x.mm>=INAMHI_ALERT_MM_H);
   if(over.length)lines.push('⚠️ Sobre el umbral de aviso de lluvia ('+INAMHI_ALERT_MM_H+' mm/h): '+over.map(x=>x.name).join(', ')+'.');
  }else if(st.transmitting)lines.push('🌧️ Estaciones INAMHI: sin lluvia en la última hora ('+st.transmitting+' de '+st.total+' transmitiendo).');
 }
 if(p.soil)lines.push('🟤 Suelo: '+p.soil+' en la zona más húmeda.');
 if(p.flashFloodSectors.length)lines.push('⚡ Riesgo de crecida repentina (24 h): '+p.flashFloodSectors.join(', ')+'.');
 for(const w of r.meteo)lines.push('🌦️ Advertencia meteorológica INAMHI N.º '+w.warning+' vigente ('+w.type.toLowerCase()+').');
 lines.push('','📍 <b>SECTORES BAJO VIGILANCIA</b>');
 if(!watched.length)lines.push('⚪ Ningún sector presenta incrementos significativos.');
 for(const s of watched){
  const S=HYDRO_REPORT_LEVELS[s.level];
  // Con muchos sectores activos, una línea por sector para no exceder el límite de Telegram.
  if(watched.length>8){
   const what=s.flashFlood&&/repentina/.test(s.situation)?'crecida repentina del '+riverName(s.river)+' (24 h) ⚡':
    /Suelos saturados/.test(s.situation)?'suelo saturado y lluvias':riverName(s.river)+(s.firstDay?', desde '+dayText(s.firstDay,r.date):'');
   lines.push(S.emoji+' <b>'+s.name+'</b> — '+S.name+' · '+TRENDS[s.trend]+' · '+what);
  }
  else lines.push(S.emoji+' <b>'+s.name+'</b> ('+s.rivers.join(', ')+')',
   '   Nivel: '+S.name+' · Tendencia: '+TRENDS[s.trend],
   '   Situación: '+s.situation+(s.flashFlood?' ⚡ Riesgo de crecida repentina.':''));
 }
 if(calm.length)lines.push('⚪ Sin novedad: '+calm.join(', ')+'.');
 if(r.others.length&&limits.others>0){
  lines.push('','📌 <b>OTROS PUNTOS DE LA PROVINCIA</b>');
  for(const o of r.others.slice(0,limits.others))lines.push(HYDRO_REPORT_LEVELS[o.level].emoji+' '+o.label+' ('+o.parish+') — '+
   (o.level>=2?'crecida probable':'posible aumento de caudal')+(o.firstDay?' desde '+dayText(o.firstDay,r.date):'')+'.');
 }
 if(r.upstream?.length){
  lines.push('','⛰️ <b>CUENCAS ALTAS DEL TOACHI Y PILATÓN (fuera de la provincia)</b>');
  for(const u of r.upstream)lines.push(HYDRO_REPORT_LEVELS[u.level].emoji+' '+u.parish+': '+(u.level>=3?'crecida fuerte':'crecida')+' prevista en '+u.count+' estero'+(u.count>1?'s':'')+
   (u.firstDay?' desde '+dayText(u.firstDay,r.date):'')+'.');
  lines.push('Puede llegar más agua al Toachi y al Pilatón aguas abajo: vigilar Alluriquín y Unión del Toachi.');
 }
 lines.push('','🏞️ <b>RÍOS CON MAYOR PROBABILIDAD DE INCREMENTO DE CAUDAL</b>');
 if(!r.rivers.length)lines.push('• Ninguno en los próximos 14 días.');
 for(const x of r.rivers.slice(0,limits.rivers)){
  const icon={Alta:'🔺',Moderada:'🔸',Baja:'🔹'}[x.probability];
  lines.push(icon+' '+riverName(x.river,true)+' — '+x.sector+' — Probabilidad: <b>'+x.probability+'</b>'+(x.day?' (desde '+dayText(addDays(r.date,x.day-1),r.date)+')':''));
 }
 lines.push('','🧭 <b>RECOMENDACIONES PARA LA CIUDADANÍA</b>',...recommendations(r.level).slice(0,limits.citizen),OFFICIAL_LINE,ECU911_LINE,
  '','🚒 <b>PERSONAL DE EMERGENCIA (BCB-SD · COE · SNGR)</b>',...responderAdvice(r.level).slice(0,limits.responders),RESPONDER_LINE);
 const reasons=['Pronóstico oficial INAMHI: '+p.exposed+' de '+p.reaches+' tramos de río de la provincia con aumento de caudal en los próximos 7 días.'];
 if(p.rainMax)reasons.push('Lluvia acumulada reciente '+(p.rainMax.h24>=20?'alta':'moderada')+(p.rainSectors>1?' y extendida':'')+'.');
 if(p.soil)reasons.push('Suelo '+p.soil+(p.soil==='saturado'?': el agua escurre rápido hacia los ríos.':'.'));
 reasons.push(p.flashFloodSectors.length?'Hay riesgo de crecidas repentinas en '+p.flashFloodSectors.length+(p.flashFloodSectors.length===1?' sector.':' sectores.'):'Sin riesgo de crecidas repentinas señalado para las próximas 24 horas.');
 lines.push('','🔬 <b>JUSTIFICACIÓN HIDROLÓGICA</b>',...reasons.map(x=>'• '+x));
 lines.push('','📡 Fuente: INAMHI Hydroviewer (alertas por inundación, FFGS e hidroestimador satelital) · pronóstico del '+longDate(r.runDate)+'.',
  '⚠️ Es un pronóstico y puede cambiar.');
 if(link)lines.push('🔗 Detalle: '+link);
 // Telegram y la aplicación reciben texto plano (sin parse_mode): sin etiquetas.
 return lines.map(plainText).join('\n').trimEnd();
}
// Recorta por líneas completas para no cortar etiquetas HTML (límite Telegram 4096).
function fitTelegram(lines,limit=3900){
 let out='';
 for(const line of lines){if((out+line+'\n').length>limit){out+='…';break;}out+=line+'\n';}
 return out.trimEnd();
}
export function plainText(html){return String(html).replace(/<\/?b>/g,'');}

const LEVEL_SET=new Set([0,1,2,3]);
const iso=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d);
const str=(v,n)=>typeof v==='string'&&v.length>0&&v.length<=n;
export function validateHydroReport(r,observedAt){
 if(!r||r.version!==1||!['diario','extraordinario','correccion'].includes(r.kind)||!iso(r.date)||!iso(r.runDate)||
  !LEVEL_SET.has(r.level)||!/^\d{2}:\d{2}$/.test(r.time||'')||!Number.isFinite(Date.parse(r.checkedAt)))return null;
 const observed=Date.parse(observedAt);
 if(!Number.isFinite(observed)||Math.abs(observed-Date.parse(r.checkedAt))>3600000)return null;
 if(daysBetween(r.runDate,r.date)<0||daysBetween(r.runDate,r.date)>2)return null;
 if(!Array.isArray(r.sectors)||r.sectors.length!==HYDRO_SECTORS.length)return null;
 const keys=new Set(HYDRO_SECTORS.map(s=>s.key));
 if(new Set(r.sectors.map(s=>s?.key)).size!==keys.size)return null;
 for(const s of r.sectors){
  if(!s||!keys.has(s.key)||!LEVEL_SET.has(s.level)||!TRENDS[s.trend]||!str(s.situation,220)||!str(s.river,80)||
   (s.firstDay!==null&&!iso(s.firstDay)))return null;
 }
 if(r.level!==Math.max(...r.sectors.map(s=>s.level),...(r.others||[]).map(o=>o.level)))return null;
 if(!Array.isArray(r.rivers)||r.rivers.length>10||r.rivers.some(x=>!str(x.river,60)||!str(x.sector,80)||!['Alta','Moderada','Baja'].includes(x.probability)))return null;
 if(!Array.isArray(r.changes)||r.changes.length>20||r.changes.some(c=>!str(c.text,200)))return null;
 if(r.kind==='extraordinario'&&!r.changes.length)return null;
 if(r.kind==='correccion'&&!str(r.correction,240))return null;
 if(r.correction!==undefined&&!str(r.correction,240))return null;
 if(!r.province||!Number.isInteger(r.province.reaches)||!Number.isInteger(r.province.exposed))return null;
 if(!Array.isArray(r.others)||r.others.length>5||r.others.some(o=>!str(o.label,70)||!str(o.parish,50)||!LEVEL_SET.has(o.level)||o.level===0||(o.firstDay!==null&&!iso(o.firstDay))))return null;
 if(!Array.isArray(r.meteo)||r.meteo.length>3)return null;
 if(r.stations!==undefined){const st=r.stations;
  if(!st||!Number.isInteger(st.total)||!Number.isInteger(st.transmitting)||st.transmitting>st.total||!Array.isArray(st.readings)||st.readings.length>st.transmitting||
   st.readings.some(x=>!str(x.name,40)||typeof x.location!=='string'||x.location.length>60||!Number.isFinite(x.mm)||x.mm<INAMHI_VISIBLE_MM||x.mm>1000||!Number.isFinite(Date.parse(x.observedAt))))return null;}
 if(r.upstream!==undefined&&(!Array.isArray(r.upstream)||r.upstream.length>4||r.upstream.some(u=>!str(u.parish,50)||![2,3].includes(u.level)||!Number.isInteger(u.count)||(u.firstDay!==null&&!iso(u.firstDay)))))return null;
 if(hydroReportText(r).length>3950)return null;
 return r;
}
