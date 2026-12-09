import {forecastText,currentForecast} from "./inamhi-forecast.js";
import {riverRank} from "./river-notices.js";
const SAT_LABEL=["⚪ nivel habitual","🟡 alerta amarilla","🟠 alerta naranja","🔴 alerta roja, alistamiento comunitario","🔴🚨 creciente extrema, evacuación inminente"];
import {currentBulletin} from "./forecast-bulletins.js";
const DAY_MS=86400000;
export const ecuadorDay=now=>new Date(now.getTime()-5*3600000).toISOString().slice(0,10);
const short=(s,n=550)=>String(s||"").replace(/\s+/g," ").trim().slice(0,n);
const clock=stamp=>new Intl.DateTimeFormat("es-EC",{timeZone:"America/Guayaquil",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(stamp));
const fresh=(stamp,now,min)=>Number.isFinite(Date.parse(stamp)) &&
  now.getTime()-Date.parse(stamp)>=-300000 && now.getTime()-Date.parse(stamp)<=min*60000;
const IDS=["ambient-1","ambient-2","ambient-3","ambient-5","ambient-6"];
const FALLBACK=IDS.map(id=>"Estación BCB-SD "+id.split("-")[1]);
export function observationText(weather,sensors,now){
  const stations=weather && fresh(weather.generatedAt,now,30)?weather.stations||[]:[];
  const rain=IDS.map((id,i)=>{
    const s=stations.find(x=>x.id===id && fresh(x.observedAt,now,30) &&
      typeof x.hourlyRainMm==="number" && Number.isFinite(x.hourlyRainMm) && x.hourlyRainMm>=0);
    return short(s?.name||FALLBACK[i],28)+": "+(s?
      s.hourlyRainMm.toFixed(1).replace(".",",")+" mm ("+clock(s.observedAt)+")":"sin lectura vigente");
  });
  const sat=[["101","SAT 2"],["102","SAT 3"]].map(([id,name])=>{
    const r=sensors?.sat?.[id];
    return name+": "+(r && typeof r.lastLevel==="number" && Number.isFinite(r.lastLevel) &&
      r.lastLevel>=0 && r.lastLevel<=30 && fresh(r.lastObserved,now,20)?
      r.lastLevel.toFixed(2)+" m, "+SAT_LABEL[riverRank(r.lastLevel)]+" ("+clock(r.lastObserved)+")":"sin lectura vigente");
  });
  return short("OBSERVACIONES BCB-SD · Lluvia acumulada en la última hora: "+rain.join("; ")+
    ". Río Damas: "+sat.join("; ")+". Horas Ecuador; datos locales, no pronóstico.");
}
export async function buildDailyReport(env,now=new Date()){
  const [forecast,warning,weather,sensors,roads,bulletinRecord]=await Promise.all([
    env.ALERTS.get("forecast:latest","json"),env.ALERTS.get("official:latest","json"),
    env.ALERTS.get("native:weather-visual","json"),env.ALERTS.get("native:state","json"),
    env.ALERTS.get("road:latest","json"),env.ALERTS.get("forecast:bulletin-latest","json")
  ]);
  const active=warning && Date.parse(warning.startsAt)<=now.getTime() && Date.parse(warning.expiresAt)>now.getTime()?warning:null;
  const day=ecuadorDay(now),fc=currentForecast(forecast,now),bulletin=currentBulletin(bulletinRecord,now);
  const roadList=roads && fresh(roads.checkedAt,now,100)?roads.reports||[]:[];
  return {date:day,forecastAvailable:Boolean(fc),report:{
    generatedAt:now.toISOString(),
    advertencia:short(active?active.title+". "+active.description+" Vigente hasta "+active.expiresAt+
      ". Amenaza prevista, no una emergencia observada.":
      "Sin advertencia vigente confirmada en las fuentes integradas; consultar INAMHI. No equivale a ausencia de riesgo."),
    situacion:observationText(weather,sensors,now),
    tendencia:short((bulletin?bulletin.summary+" ":"")+forecastText(fc,now)),
    sngr:"La advertencia INAMHI es distinta del estado de alerta SNGR. Confirmar resoluciones vigentes en Alertas Ecuador: https://alertasecuador.gob.ec/el_nino/.",
    novedades:short(roadList.length?"Reportes documentados: "+roadList.map(x=>x.title+": "+x.status).join("; ")+
      ". Confirmar el estado actual antes de viajar.":"Sin reportes viales recientes integrados en este corte; no significa que las vías estén habilitadas."),
    fuentes:"Pronóstico: portal oficial INAMHI, https://servicios.inamhi.gob.ec/pronostico/. Observaciones: cinco estaciones BCB-SD y SAT 2/SAT 3, monitor.cbsd.gob.ec. Cada dato conserva su fecha de validez o medición.",
    operativa:active?"Revisar el aviso INAMHI y coordinar vigilancia de cauces, laderas y sectores expuestos. Evitar ríos y vías anegadas; confirmar rutas con las autoridades. Emergencias: ECU 911.":
      "Planificar actividades con el pronóstico del día y seguir las observaciones locales. Atender nuevas advertencias y confirmar rutas antes de viajar. Emergencias: ECU 911."
  }};
}
export async function checkDailyReport(env,{now=new Date(),publish}={}){
  const minute=now.getUTCHours()*60+now.getUTCMinutes();
  if(minute<13*60 || minute>=17*60)return {skipped:true,nextAt:nextDailyAt(now)};
  if(typeof publish!=="function")throw Error("Publicador diario no configurado");
  const day=ecuadorDay(now),key="daily:report:"+day;
  const snapshotKey="daily:snapshot:"+day;
  let state=await env.ALERTS.get(key,"json") || await env.ALERTS.get(snapshotKey,"json");
  const current=await buildDailyReport(env,now);
  if(!state?.report){
    state={...current,createdAt:now.toISOString()};
    // Corte inmutable antes de enviar: sobrevive a una interrupción sin escribir
    // dos veces la misma clave en el mismo segundo.
    await env.ALERTS.put(snapshotKey,JSON.stringify(state),{expirationTtl:3*86400});
  }
  else if(!state.forecastAvailable && current.forecastAvailable){
    // Actualizar el pronóstico pendiente conservando el corte observado matinal.
    state.report.tendencia=current.report.tendencia;state.forecastAvailable=true;
    state.forecastUpdatedAt=now.toISOString();
  }
  state.lastAttemptAt=now.toISOString();state.pending=true;
  let receipt;
  try { receipt=await publish({verified:true,category:"alerta_oficial",importance:"informativa",level:"nuevo",
    eventKey:"reporte-diario-"+day,title:"🌦️ REPORTE METEOROLÓGICO – SANTO DOMINGO · "+day,
    body:"Pronóstico INAMHI del día y observaciones BCB-SD, en apartados separados. "+
      (state.forecastAvailable?"Toca para leer el reporte.":"Pronóstico del día pendiente de actualización; toca para ver el corte observado."),
    location:"Cantón Santo Domingo, Ecuador",source:"INAMHI y estaciones/SAT BCB-SD",
    observedAt:now.toISOString(),recommendation:state.report.operativa,report:state.report});
  } catch(error) {
    state.pending=true;
    state.lastError="Publicación interrumpida; pendiente de reintento.";
    await env.ALERTS.put(key,JSON.stringify(state),{expirationTtl:3*86400});
    await env.ALERTS.put("daily:latest",JSON.stringify(state),{expirationTtl:3*86400});
    throw error;
  }
  delete state.lastError;
  state.lastAttemptAt=now.toISOString();state.alertId=receipt?.alertId||state.alertId||null;
  state.delivery=receipt?.delivery||null;state.duplicate=receipt?.duplicate===true;
  state.pending=Boolean(state.delivery?.failed>0 ||
    (!(state.delivery?.acceptedByPushService>0) && !state.duplicate));
  await env.ALERTS.put(key,JSON.stringify(state),{expirationTtl:3*86400});
  await env.ALERTS.put("daily:latest",JSON.stringify(state),{expirationTtl:3*86400});
  return {date:day,forecastAvailable:state.forecastAvailable,alertId:state.alertId,
    accepted:receipt?.delivery?.acceptedByPushService||0,failed:receipt?.delivery?.failed||0,
    duplicate:state.duplicate,skipped:false};
}
export function nextDailyAt(now=new Date()){
  const day=ecuadorDay(now),today=Date.parse(day+"T08:00:00-05:00");
  return new Date(today>now.getTime()?today:today+DAY_MS).toISOString();
}
