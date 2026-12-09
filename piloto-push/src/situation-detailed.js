import {isCantonalStation,fixStationName} from './station-names.js';
// Informe cantonal legible en la PWA, construido con fuentes verificadas disponibles.
// No transforma un pronóstico INAMHI en lluvia observada, ni un cierre programado en cierre vigente.
import {currentBulletin} from "./forecast-bulletins.js";
import {forecastText} from "./inamhi-forecast.js";
import {fieldReportText} from "./field-reports.js";
const LOCALE={timeZone:"America/Guayaquil",dateStyle:"medium",timeStyle:"short",hourCycle:"h23"};
const fmtDate=iso=>{
 const t=Date.parse(iso);
 return Number.isFinite(t)?new Intl.DateTimeFormat("es-EC",LOCALE).format(t)+" (Ecuador)":"fecha sin confirmar";
};
const fmt=(x,d=1)=>new Intl.NumberFormat("es-EC",{
 minimumFractionDigits:d,maximumFractionDigits:d
}).format(x);
const shorten=(s,n=2200)=>String(s||"").trim().slice(0,n);
const RAIN_IDS=["ambient-1","ambient-2","ambient-3","ambient-5","ambient-6"];
const RAIN_NAMES={"ambient-1":"Estación BCB-SD 1","ambient-2":"Estación BCB-SD 2",
 "ambient-3":"Estación BCB-SD 3","ambient-5":"Estación BCB-SD 5",
 "ambient-6":"Estación BCB-SD 6"};
const category=mm=>mm>=70?"extrema":mm>=42?"muy fuerte":mm>=20?"fuerte":
 mm>=11?"moderada":mm>0?"leve":"sin lluvia registrada";
const readAge=(stamp,now,max)=>{
 const time=Date.parse(stamp);
 return Number.isFinite(time) && now.getTime()-time>=-300000 &&
  now.getTime()-time<=max*60000;
};
const validNotice=(w,now)=>w&&typeof w.title==="string"&&typeof w.description==="string"&&
 typeof w.expiresAt==="string" && Date.parse(w.expiresAt)>now.getTime() &&
 Number.isFinite(Date.parse(w.startsAt));
export function buildDetailedSituation({warning=null,weather=null,complementaryWeather=null,sensors=null,
 roads=null,roadWarnings=null,fieldReports=[],official=null,instrumental=null,forecast=null,forecastBulletin=null,now=new Date()}={}){
 const active=validNotice(warning,now)?warning:null;
 const upcoming=active&&Date.parse(active.startsAt)>now.getTime();
 const currentWeather=weather&&Array.isArray(weather.stations)?weather:null;
 const entries=[];
 if(currentWeather && readAge(currentWeather.generatedAt,now,80)){
  for(const s of currentWeather.stations){
   if(!s||!RAIN_IDS.includes(s.id)||entries.some(x=>x.id===s.id)||
      typeof s.hourlyRainMm!=="number"||!Number.isFinite(s.hourlyRainMm)||
      s.hourlyRainMm<0 || s.hourlyRainMm>1000 ||
      !readAge(s.observedAt,now,30))continue;
   entries.push(s);
  }
 }
 const stations=entries.sort((a,b)=>RAIN_IDS.indexOf(a.id)-RAIN_IDS.indexOf(b.id));
 const maxRain=stations.filter(s=>s.hourlyRainMm>0)
  .sort((a,b)=>b.hourlyRainMm-a.hourlyRainMm)[0]||null;
 const rainLines=stations.map(s=>
  "• "+shorten(fixStationName(s.name||RAIN_NAMES[s.id]),90)+": "+fmt(s.hourlyRainMm)+
  " mm acumulados en la última hora ("+category(s.hourlyRainMm)+
  "). Lectura: "+fmtDate(s.observedAt)+".");
 // El segundo grupo es público y complementario; conservar su atribución.
 // Solamente se añaden lecturas vigentes, nunca valores de un corte antiguo.
 const complement=Array.isArray(complementaryWeather?.stations)?
  complementaryWeather.stations.filter(s=>
   s&&s.stale===false&&typeof s.hourlyRain==="number"&&Number.isFinite(s.hourlyRain)&&
   s.hourlyRain>=0&&s.hourlyRain<=1000&&readAge(s.observedAt,now,30)).slice(0,3):[];
 const complementLines=complement.map(s=>
  "• "+shorten(s.name,90)+(/\((cuenca alta|ref\. San Jacinto)/.test(s.name)?"":" (complementaria)")+": "+fmt(s.hourlyRain)+
  " mm acumulados en la última hora ("+category(s.hourlyRain)+
  "). Lectura: "+fmtDate(s.observedAt)+". Fuente: "+shorten(s.source,150)+".");
 const allHourly=[...stations.map(s=>({name:fixStationName(s.name||RAIN_NAMES[s.id]),value:s.hourlyRainMm})),
  // Máximo del cantón: excluir referencias externas (cuenca alta / San Jacinto).
  ...complement.filter(s=>isCantonalStation(s.id)).map(s=>({name:s.name,value:s.hourlyRain}))];
 const maxHourly=allHourly.filter(s=>s.value>0).sort((a,b)=>b.value-a.value)[0]||null;
 const satLines=[];
 for(const [id,name] of [["101","SAT 2"],["102","SAT 3"]]){
  const v=sensors?.sat?.[id];
  if(v&&typeof v.lastLevel==="number"&&Number.isFinite(v.lastLevel) &&
     v.lastLevel>=0&&v.lastLevel<=30 && readAge(v.lastObserved,now,20)){
   satLines.push("• Río Damas, "+name+": "+fmt(v.lastLevel,2)+" m (lectura: "+
     fmtDate(v.lastObserved)+"). "+
     "El nivel observado no confirma un desbordamiento.");
  }else satLines.push("• Río Damas, "+name+": lectura actual no verificada.");
 }
 const status=official?.checkedAt && readAge(official.checkedAt,now,90) ?
  "La vigilancia CAP INAMHI se consultó el "+fmtDate(official.checkedAt)+
  ". Esta fuente no necesariamente recoge advertencias difundidas solo en redes sociales o PDF.":
  "La última consulta CAP de INAMHI no se ha confirmado como reciente.";
 const warnings=active?
  active.title+"\n"+
  (upcoming?"Advertencia emitida; vigencia próxima. ":"")+(active.issuedAt?"Emisión: "+fmtDate(active.issuedAt)+". ":"")+"Vigencia: desde "+fmtDate(active.startsAt)+" hasta "+fmtDate(active.expiresAt)+
  ".\nÁrea: "+shorten(active.scope||"Santo Domingo de los Tsáchilas",180)+
  ".\nPronóstico publicado: "+shorten(active.description,1200)+
  "\nFuente: "+shorten(active.origin||"INAMHI",180)+
  ". Esta advertencia describe una amenaza prevista, no una emergencia ni lluvia medida.":
  "No hay una advertencia INAMHI vigente confirmada en las fuentes integradas en este corte. "+
  "Esto no garantiza ausencia de pronósticos oficiales: consulta el portal INAMHI y sus publicaciones.";
 const peak=active?.id==="inamhi-80-2026-10-15"?
  "Mayor intensidad prevista: tarde del 15–madrugada del 16 y tarde del 17–madrugada del 18 de octubre. No son mediciones actuales.":
  active?.id==="inamhi-79-2026-10-11"?
  "Para la advertencia N.º 79 se señalaron como periodos de mayor atención la tarde del domingo 11, "+
  "la madrugada del lunes 12 y el martes 13 de octubre. "+
  "La intensidad y afectación locales deben verificarse con observaciones actualizadas.":
  "Revisar el detalle temporal del aviso vigente en el enlace oficial; "+
  "los horarios de mayor intensidad no pueden inferirse a partir de lluvia pasada.";
 const bulletin=currentBulletin(forecastBulletin,now);
 const national=bulletin?"\n\nACTUALIZACIÓN DEL PRONÓSTICO NACIONAL · "+bulletin.summary+
  "\nPublicación: "+fmtDate(bulletin.publishedAt)+". Actualización de la fuente: "+fmtDate(bulletin.updatedAt)+
  ". Fuente: "+bulletin.source:"";
 const trends=forecastText(forecast,now)+national+"\n\n"+(active ?
  "TENDENCIA PREVISTA · "+shorten(active.description,900)+"\n"+
  peak+"\n"+
  "DIFERENCIA IMPORTANTE: este texto es pronóstico oficial; "+
  "los acumulados horarios de las estaciones son observaciones locales independientes.":
  "No hay tendencia futura oficialmente verificada mediante las fuentes integradas; "+
  "consultar pronósticos INAMHI. Los valores observados no son un pronóstico.");
 const riskContext=active ?
  "ATENCIÓN PREVENTIVA EN SANTO DOMINGO: priorizar reconocimiento territorial "+
  "de cauces, zonas bajas y taludes, especialmente en los sectores expuestos de Alluriquín, "+
  "Santa María del Toachi y Valle Hermoso. Se trata de prioridades preventivas locales, "+
  "no de impactos ya confirmados en esas parroquias.":
  "Sin pronóstico oficial vigente integrado para determinar zonas de atención por esta advertencia.";
 // Estaciones y SAT sin lectura válida, con la hora de su última lectura conocida.
 const SHORT={"ambient-1":"Ex Aeropuerto (RPAS)","ambient-2":"X-1 Santa Martha","ambient-3":"X-2 Abraham Calazacón",
  "ambient-5":"X-7 Santa María del Toachi","ambient-6":"X-6 Alluriquín",
  "public-garita5":"Portón del Consejo Provincial","public-santaclara4":"Plan Piloto","public-concordia":"Concordia"};
 const shortStamp=t=>{const v=Date.parse(t);if(!Number.isFinite(v))return null;
  const sameDay=new Date(v).toLocaleDateString("en-CA",{timeZone:"America/Guayaquil"})===now.toLocaleDateString("en-CA",{timeZone:"America/Guayaquil"});
  return new Intl.DateTimeFormat("es-EC",{timeZone:"America/Guayaquil",...(sameDay?{}:{day:"2-digit",month:"2-digit"}),hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(v));};
 const lastSeen=(list,id)=>{const r=(Array.isArray(list)?list:[]).find(x=>x?.id===id);return r?shortStamp(r.observedAt):null;};
 const missing=[
  ...RAIN_IDS.filter(id=>!stations.some(s=>s.id===id)).map(id=>({name:SHORT[id],last:lastSeen(currentWeather?.stations,id)})),
  ...["public-garita5","public-santaclara4","public-concordia"].filter(id=>!complement.some(s=>s.id===id))
    .map(id=>({name:SHORT[id],last:lastSeen(complementaryWeather?.stations,id)})),
  ...[["101","SAT 2 Río Damas"],["102","SAT 3 Río Damas"]].filter(([id])=>{const v=sensors?.sat?.[id];
    return !(v&&typeof v.lastLevel==="number"&&Number.isFinite(v.lastLevel)&&v.lastLevel>=0&&v.lastLevel<=30&&readAge(v.lastObserved,now,20));})
    .map(([id,name])=>({name,last:shortStamp(sensors?.sat?.[id]?.lastObserved)}))];
 const missingLine=missing.length?"SIN LECTURA VÁLIDA: "+missing.map(m=>m.name+(m.last?" (última lectura "+m.last+")":" (sin lectura reciente)")).join("; ")+".\n":"";
 const situacion="LECTURAS OBSERVADAS · "+(stations.length+complement.length)+
  "/8 estaciones vigiladas (BCB-SD: "+stations.length+"/5; complementarias: "+complement.length+"/3).\n"+missingLine+
  (rainLines.length?rainLines.join("\n"):"• Sin lecturas horarias recientes BCB-SD verificadas.")+
  "\n"+(complementLines.length?complementLines.join("\n"):"• Sin lecturas horarias recientes de las estaciones complementarias.")+
  "\n"+satLines.join("\n")+
  "\n"+(maxHourly?"Mayor acumulado de la última hora: "+fmt(maxHourly.value)+
    " mm, estación "+shorten(maxHourly.name,90)+". ":
    "No se puede concluir ausencia de lluvia en el cantón a partir de estas lecturas. ")+
  "Estas ocho estaciones no representan todo Santo Domingo.";
 // Noticias descubiertas automáticamente: solo las publicadas en las últimas 48 h.
 // Los documentos viales curados (p. ej. «hasta nuevo aviso») gestionan su propia vigencia.
 const recentNews=x=>{if(/documentado/i.test(String(x?.basis||"")))return true;
  const t=Date.parse(x?.publishedAt);return Number.isFinite(t)&&t<=now.getTime()+3600000&&now.getTime()-t<=48*3600000;};
 const roadsFresh=(Array.isArray(roadWarnings)?roadWarnings:
  roads&&readAge(roads.checkedAt,now,100)&&Array.isArray(roads.reports)
  ?roads.reports:[]).filter(recentNews).slice(0,8);
 const roadLines=roadsFresh.map(x=>"• "+shorten(x.title,150)+": "+
  shorten(x.description,540)+"\n  Ubicación: "+shorten(x.location,180)+
  ". Estado de verificación: "+shorten(x.status,220)+
  ". Fecha de la fuente: "+fmtDate(x.publishedAt)+
  ". Nivel de comprobación: "+shorten(x.basis||x.certainty,220)+
  ". "+shorten(x.certainty,250)+" Fuente: "+shorten(x.source,280)+".");
 const latestRoad=roads&&readAge(roads.checkedAt,now,100)?fmtDate(roads.checkedAt):null;
 const automaticNews=roadLines.length?
  "NOVEDADES VIALES DOCUMENTADAS · "+(latestRoad?
    "consulta automática más reciente: "+latestRoad:
    "fuentes publicadas previamente; comprobación del estado actual pendiente")+":\n"+
  roadLines.join("\n\n")+"\n"+
  "Un cierre programado no equivale a cierre activo. Las actualizaciones y habilitaciones "+
  "se atribuyen a su fuente y fecha; consultar condiciones posteriores con tránsito.\n"+
  "INCIDENTES TERRITORIALES: el sistema no cubre todos los reportes de campo; "+
  "no se confirma ni descarta la existencia de otras emergencias.":
  "No se encontraron reportes viales con respaldo documentado disponible para este periodo. "+
  "Una falla de consulta NO significa vía habilitada.\n"+
  "INCIDENTES TERRITORIALES: no se dispone de cobertura completa de campo.";
 const fieldText=fieldReportText(fieldReports);
 const novedades=(fieldText?"REPORTES DE CAMPO ·\n"+fieldText+"\n\n":"")+automaticNews;
 // Cuando la app dibuja las tarjetas con el detalle de cada novedad, el bloque
 // superior solo resume: así no se repite el mismo texto arriba y abajo.
 const novedadesResumen=roadLines.length?(fieldText?"REPORTES DE CAMPO ·\n"+fieldText+"\n\n":"")+
  "NOVEDADES VIALES DOCUMENTADAS · "+roadsFresh.length+" novedad"+(roadsFresh.length===1?"":"es")+
  (latestRoad?" · consulta automática más reciente: "+latestRoad:"")+
  ". El detalle, la fecha y la fuente de cada una se muestran a continuación.\n"+
  "Los reportes públicos fechados no certifican condiciones de tránsito posteriores a su publicación. "+
  "Un cierre programado no equivale a cierre activo; consultar condiciones actuales con tránsito.\n"+
  "INCIDENTES TERRITORIALES: el sistema no cubre todos los reportes de campo; "+
  "no se confirma ni descarta la existencia de otras emergencias.":null;
 const sngr="ESTADO DE ALERTAS SNGR: la consulta automática independiente del estado "+
  "nacional/provincial de alerta todavía no está integrada en este corte. "+
  "No se deben afirmar colores, resoluciones nuevas ni levantamientos sin contrastar "+
  "la autoridad y su vigencia. Portal para confirmar: "+
  "https://alertasecuador.gob.ec/el_nino/.\n"+
  "La advertencia meteorológica INAMHI es distinta de una declaratoria de alerta de la SNGR.";
 const fuentes=(fieldText?"Reportes de campo: información facilitada por el administrador, con fecha del evento y afectaciones en evaluación.\n":"")+"INAMHI: "+(active?(shorten(active.origin||"publicación oficial",160)+
  (upcoming?"; vigencia próxima desde "+fmtDate(active.startsAt)+" hasta ":"; aviso vigente hasta ")+fmtDate(active.expiresAt)+
  "; enlace "+shorten(active.url||"no disponible",250)):
  "sin advertencia vigente integrada")+".\n"+
  "Monitoreo CAP: "+status+"\n"+
  "Estaciones meteorológicas vigiladas: 8 (5 BCB-SD y 3 complementarias).\n"+
  "BCB-SD: "+stations.length+"/5 con lecturas recientes en https://monitor.cbsd.gob.ec/.\n"+
  "Complementarias: "+complement.length+"/3 con lecturas recientes, fuente Ambient Weather.\n"+
  "SAT 2/SAT 3: lecturas separadas del río Damas, con fecha y validación de vigencia.\n"+
  "Reportes viales: "+(roadsFresh.length?
    roadsFresh.length+" documento(s) y/o consulta(s) contextual(es) con fechas de fuente visibles":
    "sin reportes documentados vigentes")+
  ". ECU 911: no conectado a la aplicación.";
 const operativa=riskContext+"\nPREVENCIÓN Y COORDINACIÓN: mantener comunicación con responsables de gestión "+
  "de riesgos de las siete parroquias rurales y con los organismos competentes. "+
  "En Alluriquín y Valle Hermoso, observar cambios de los cauces con mediciones comparables; "+
  "prestar atención a laderas, quebradas y puntos bajos. Evitar ingresar a ríos, cruzar vías "+
  "anegadas o permanecer junto a taludes inestables; resguardarse durante tormentas eléctricas. "+
  "Reportar emergencias mediante ECU 911 y atender instrucciones institucionales. "+
  "Las recomendaciones no representan la confirmación de un incidente.";
 return {
  generatedAt:now.toISOString(),
  warningId:active?.id||null,
  status:active?(upcoming?"advertencia_emitida":"advertencia_vigente"):"sin_advertencia_confirmada",
  sensorCount:stations.length+complement.length,
  advertencia:shorten(warnings),situacion:shorten(situacion,3500),
  tendencia:shorten(trends),sngr,novedades:shorten(novedades,4500),
  novedadesResumen:novedadesResumen?shorten(novedadesResumen,2500):null,
  fuentes:shorten(fuentes),operativa:shorten(operativa)
 };
}


