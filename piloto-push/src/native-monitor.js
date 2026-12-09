import {stationDisplayName} from "./station-names.js";
import {RAIN_UPDATE_RULES,rainNoticeSnapshot,confirmRainNotice,nextRainUpdate} from "./rain-updates.js";
import {WIND_RULES,parseWind,nextWind,windRank} from "./wind-monitor.js";
import {RIVER_RULES,nextRiverNotice,confirmRiverNotice} from "./river-notices.js";
import {weatherSnapshot} from "./weather-snapshot.js";
import {checkMonitorAvailability} from "./monitor-availability.js";
// Vigilancia nativa de sensores BCB-SD en Cloudflare Workers Cron Triggers.
// No depende de que GitHub Actions ejecute puntualmente sus horarios.
// En ausencia de datos verificados NO genera emergencias ni avisa que está todo bien.
const WEATHER = "https://monitor.cbsd.gob.ec/api/weather.php";
const SAT = "https://monitor.cbsd.gob.ec/api/proxi_monitor_rio_damas.php?locid=";
const STATIONS = new Set(["ambient-1", "ambient-2", "ambient-3", "ambient-5", "ambient-6"]);
const SAT_IDS = ["101","102"];
const FRESH_RAIN = 30 * 60000, FRESH_SAT = 20 * 60000;
// Evitar consultas duplicadas dentro del mismo minuto; no retrasar novedades 45 minutos.
const MIN_CYCLE_GAP = 60000;
const LAST = "native:last-monitor", STATE = "native:state";
const LEVELS = [null,"leve","moderada","fuerte","muy_fuerte","extrema"];
// Etiquetas únicamente visuales de lluvia; los rangos y LEVELS internos no cambian.
const LABELS = [null,"DÉBIL (BAJA)","MODERADA (MEDIA)","FUERTE (ALTA)","MUY FUERTE (MUY ALTA)","EXTREMA (CRÍTICA)"];
const RAIN_STATION_LABELS=Object.freeze({"ambient-1":"RPAS · Ex Aeropuerto","ambient-2":"Santa Martha · X-1","ambient-3":"Abraham Calazacón · X-2","ambient-5":"Santa María del Toachi · X-7","ambient-6":"Alluriquín · X-6"});
const RAIN_COLORS = [null,"🟢","🟡","🟠","🔴","🚨🟣"];
const UV_LEVELS = {3:"alto",4:"muy_alto",5:"extremo"};
const UV_LABELS = {3:"ALTO",4:"MUY ALTO",5:"EXTREMO"};
const EC_MONTH = Object.freeze({Jan:1,Feb:2,Mar:3,Apr:4,May:5,Jun:6,Jul:7,Aug:8,Sep:9,Oct:10,Nov:11,Dec:12,Ene:1,Abr:4,Ago:8,Dic:12});

export function rainRank(mm) {
  if (mm <= 0) return 0;
  return mm >= 70 ? 5 : mm >= 42 ? 4 : mm >= 20 ? 3 : mm >= 11 ? 2 : 1;
}
// Regla solicitada: avisar desde 7 inclusive, sin redondear la medición.
function uvRank(n){return n >= 11 ? 5 : n >= 8 ? 4 : n >= 7 ? 3 : 0;}
const numeric=(v,max)=>typeof v==="number" && Number.isFinite(v)&&v>=0&&v<=max;
const safe=(x,max=160)=>String(x||"").trim().slice(0,max);
// Coma decimal de Ecuador en textos visibles (app, Telegram, informe).
const fmt=(n,d=1)=>n.toFixed(d).replace(".",",");
const nowEC=(stamp)=>new Date(stamp).toLocaleString("es-EC",{
  timeZone:"America/Guayaquil",day:"2-digit",month:"2-digit",year:"numeric",
  hour:"2-digit",minute:"2-digit",hour12:false
});
function satTime(text) {
  if(typeof text!=="string")return null;
  const m=text.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2}):(\d{2})$/);
  if(!m || !EC_MONTH[m[2]])return null;
  const iso=m[3]+"-"+String(EC_MONTH[m[2]]).padStart(2,"0")+"-"+
    m[1].padStart(2,"0")+"T"+m[4]+":"+m[5]+":"+m[6]+"-05:00";
  const ts=Date.parse(iso);
  if(!Number.isFinite(ts))return null;
  const local=new Date(ts-5*3600000);
  if(local.getUTCFullYear()!==Number(m[3]) || local.getUTCMonth()+1!==EC_MONTH[m[2]] ||
     local.getUTCDate()!==Number(m[1]) || local.getUTCHours()!==Number(m[4]) ||
     local.getUTCMinutes()!==Number(m[5]) || local.getUTCSeconds()!==Number(m[6]))return null;
  return new Date(ts);
}
function fresh(d, now, tolerance) {
  return d instanceof Date && Number.isFinite(d.getTime()) &&
    now.getTime()-d.getTime()>=-5*60000 && now.getTime()-d.getTime()<=tolerance;
}
function weatherTime(stamp) {
  if(typeof stamp!=="string" || !/(?:Z|[+-]\d{2}:\d{2})$/.test(stamp))return null;
  const t=Date.parse(stamp);
  return Number.isFinite(t)?new Date(t):null;
}
export function parseSat(payload,locid,now) {
  if(!payload || payload.status!=="success" || String(payload.locid)!==locid)return null;
  const level=payload.variables?.["NIVEL DE AGUA"]?.value;
  const when=satTime(payload.timestamp);
  return numeric(level,30)&&fresh(when,now,FRESH_SAT)?{level,when}:null;
}
export function parseWeather(device,now) {
  if(!device || !STATIONS.has(device.id) || device.stale!==false ||
     typeof device.name!=="string" || !device.name.trim())return null;
  const when=weatherTime(device.observedAt), mm=device.hourlyRain;
  // rainRate es una tasa instantánea opcional (mm/h); hourlyRain es el
  // acumulado de la última hora (mm). Nunca reemplazar uno por el otro.
  const rainRate=numeric(device.rainRate,1000)?device.rainRate:null;
  return numeric(mm,1000)&&fresh(when,now,FRESH_RAIN)
    ?{id:device.id,when,mm,rainRate,dailyRainTimezone:typeof (device.dailyRainTimezone||device.timezone)==='string'?(device.dailyRainTimezone||device.timezone):null,...(weatherSnapshot(device,when.toISOString())?{weatherSnapshot:weatherSnapshot(device,when.toISOString())}:{}),name:stationDisplayName(device.id,device.name),
      location:safe(device.location || device.name,140),uv:
      ["uv","uvIndex","uvi","UV"].map(k=>device[k]).find(v=>v!=null)}
    :null;
}
function recordFor(data,key) {
  if(!data[key])data[key]={cycle:0,active:false,notifiedRank:0,below:0};
  return data[key];
}
function alertCore(data){
  return {...data, verified:true, source:data.source||"Monitor meteorológico BCB-SD",
    eventKey:data.eventKey, observedAt:data.observedAt};
}
// Redondeo solo visual a una cifra decimal; las mediciones y umbrales conservan precisión.
const RAIN_NUMBER = new Intl.NumberFormat("es-EC",{minimumFractionDigits:1,maximumFractionDigits:1});
// Preservar la precisión al mostrar lluvias en el umbral de 20 mm/h.
const rainAmount = n => {
  const short=RAIN_NUMBER.format(n);
  if(n>RAIN_NOTIFICATION_RULES.threshold&&Number(n.toFixed(1))<=RAIN_NOTIFICATION_RULES.threshold){
    // Un decimal, truncado: 20,04 → «más de 20,0».
    const precise=new Intl.NumberFormat("es-EC",{minimumFractionDigits:1,maximumFractionDigits:1}).format(Math.floor(n*10)/10);
    return precise===short?"más de "+short:precise;
  }
  return short;
};
const rainClock = iso => new Intl.DateTimeFormat("es-EC",{
  timeZone:"America/Guayaquil",hour:"2-digit",minute:"2-digit",hourCycle:"h23"
}).format(new Date(iso));
function rainAlert(x,rank,record) {
  const label=LABELS[rank];
  const stationLabel=x.stationLabel||RAIN_STATION_LABELS[x.id];
  // Solo el nombre corto de X-6 es una identificación institucional verificada.
  const location=x.id==="ambient-6"?"Alluriquín":x.location;
  const detected=record.rainStartedAt||x.when.toISOString();
  const startClock=rainClock(detected);
  const elapsed=Math.max(0,Math.floor((x.when.getTime()-Date.parse(detected))/60000));
  const bound=record.rainStartBoundFrom;
  const firstWindow=elapsed===0 && bound
    ? "Comenzó a llover entre las "+rainClock(bound)+" y las "+startClock+" (hora de Ecuador). "
    : elapsed===0
      ? "Lluvia detectada a las "+startClock+" (hora de Ecuador; inicio exacto no determinado). "
      : "Lluvia detectada desde las "+startClock+" (hace "+elapsed+" min, hora de Ecuador). ";
  const amount="Intensidad: "+rainAmount(x.mm)+" mm en la última hora."+
    (x.rainRate!==null?" Tasa instantánea: "+rainAmount(x.rainRate)+" mm/h.":"");
  return alertCore({
    category:"lluvia",level:LEVELS[rank],
    importance:rank>=5?"critica":rank>=3?"alta":"informativa",
    eventKey:"lluvia-"+x.id+"-ciclo-"+record.cycle+"-categoria-"+rank,
    title:RAIN_COLORS[rank]+" LLUVIA "+label+" · "+stationLabel+" · desde "+startClock,
    body:"Estación "+stationLabel+". "+amount+" "+firstWindow,
    ...(x.weatherSnapshot?{weatherSnapshot:x.weatherSnapshot}:{}),
    location, source:x.source||("Estación "+stationLabel+" – monitor.cbsd.gob.ec"),
    observedAt:x.when.toISOString(),
    recommendation:rank>=4?"Mantén vigilancia en ríos, esteros, laderas y sectores expuestos; evita cruzar zonas anegadas y comunica novedades por canales oficiales."
     :rank===3?"Precaución en sectores bajos y vías expuestas; evita cauces crecidos y mantente atento a los avisos oficiales."
     :"Mantente informado por fuentes oficiales y observa cambios en las lluvias; evita áreas de riesgo conocidas."
  });
}
function uvAlert(x,uv,rank,record){
  const label=UV_LABELS[rank];
  return alertCore({
    category:"radiacion_uv",level:UV_LEVELS[rank],
    importance:rank===5?"critica":rank===4?"alta":"informativa",
    eventKey:"uv-"+x.id+"-ciclo-"+record.cycle+"-categoria-"+rank,
    title:"☀️ RADIACIÓN UV "+label+" – "+x.name.slice(0,40),
    body:"Estación "+x.name+": índice UV "+uv+" ("+label.toLowerCase()+"). Lectura: "+
      nowEC(x.when)+" (Ecuador). Medición local, no pronóstico.",
    location:x.location,source:"Estaciones BCB-SD – monitor.cbsd.gob.ec",
    observedAt:x.when.toISOString(),
    recommendation:"Limita exposición solar, busca sombra y usa protección solar, sombrero y ropa adecuada."
  });
}
export const RAIN_NOTIFICATION_RULES=Object.freeze({threshold:20,comparison:'>=',fields:['hourlyRain','rainRate']});
export function rainNoticeEligible(x){return Math.max(x.mm??0,x.rainRate??0)>=RAIN_NOTIFICATION_RULES.threshold;}
export function nextRain(r,x) {
  const stamp=x.when.toISOString();
  if(r.lastObserved && stamp<r.lastObserved)return null;
  const previousObserved=r.lastObserved;
  const previousPositive=(r.lastMm>0)||(r.lastRainRate>0);
  const newer=!r.lastObserved || stamp>r.lastObserved;
  r.lastObserved=stamp;r.lastMm=x.mm;r.lastRainRate=x.rainRate;r.stationName=x.name;
  // Una tasa instrumental positiva también puede identificar lluvia antes
  // de que el acumulado horario muestre una cantidad apreciable.
  const rank=Math.max(rainRank(x.mm),rainRank(x.rainRate??0));
  // Una lectura aislada de cero o un descenso bajo 20 mm/h NO reinicia
  // inmediatamente el episodio: eso provocaba un aviso repetido de "Fuerte"
  // al recuperarse la lluvia sin superar el máximo previamente notificado.
  // Rearmar únicamente tras 45 min comprobados bajo el umbral, sin lagunas
  // de observación superiores a 10 min (misma histéresis del flujo agrupado).
  if(rank<3&&r.notifiedRank>=3&&newer){
    const gap=previousObserved?Date.parse(stamp)-Date.parse(previousObserved):Infinity;
    if(!r.belowSince||gap>10*60000)r.belowSince=stamp;
    if(Date.parse(stamp)-Date.parse(r.belowSince)>=45*60000){
      r.active=false;r.notifiedRank=0;
      delete r.rainStartedAt;delete r.rainStartBoundFrom;
      delete r.pendingRainUpdate;delete r.belowSince;
    }
  }else if(rank>=3)delete r.belowSince;
  if(rank===0){
    if(newer){
      r.lastZeroObserved=stamp;
      if(r.notifiedRank===0){
        r.active=false;
        delete r.rainStartedAt;delete r.rainStartBoundFrom;
        delete r.pendingRainUpdate;
      }
    }
    return null;
  }
  if(!r.active){
    r.active=true;r.cycle=(r.cycle||0)+1;r.notifiedRank=0;
    // Hora de la primera lectura POSITIVA, no hora meteorológica inferida.
    r.rainStartedAt=stamp;
    const delta=Date.parse(stamp)-Date.parse(r.lastZeroObserved);
    r.rainStartBoundFrom=Number.isFinite(delta)&&delta>0&&delta<=10*60000
      ?r.lastZeroObserved:null;
  }else if(!r.rainStartedAt){
    // Migración de ciclos iniciados por una versión anterior, sin reiniciar
    // antirrepetición ni niveles. No atribuir un inicio previo no observado.
    r.rainStartedAt=previousPositive&&previousObserved&&
      Date.parse(previousObserved)<=Date.parse(stamp)?previousObserved:stamp;
    r.rainStartBoundFrom=null;
  }
  // Conservar lecturas e inicio del episodio, sin avisar por lluvia inferior a 20 mm/h.
  if(!rainNoticeEligible(x)){delete r.pendingRainUpdate;return null;}
  return rank>r.notifiedRank?{rank,alert:rainAlert(x,rank,r),record:r,rainNotice:rainNoticeSnapshot(x,r)}:
    nextRainUpdate(r,x,rank,()=>rainAlert(x,rank,r));
}
export function nextUV(r,x) {
  if(!numeric(x.uv,25))return null;
  const stamp=x.when.toISOString();
  if(r.lastObserved && stamp<r.lastObserved)return null;
  const newer=!r.lastObserved || stamp>r.lastObserved;
  r.lastObserved=stamp;r.lastIndex=x.uv;
  const rank=uvRank(x.uv);
  if(rank===0){if(newer){r.active=false;r.notifiedRank=0;r.lastZeroObserved=stamp;}return null;}
  if(!r.active){r.active=true;r.cycle=(r.cycle||0)+1;r.notifiedRank=0;}
  return rank>r.notifiedRank?{rank,alert:uvAlert(x,x.uv,rank,r),record:r}:null;
}
async function fetchJson(url){
  const response=await fetch(url,{headers:{Accept:"application/json","User-Agent":"BCBSD-Monitor-Cloudflare/1.0"},
    signal:AbortSignal.timeout(15000),cache:"no-store"});
  if(!response.ok)throw Error("HTTP "+response.status);
  const body=await response.text();
  if(body.length>2000000)throw Error("Respuesta demasiado extensa");
  return JSON.parse(body);
}
// Lectura ligera para la cabecera: consulta estaciones cada 5 minutos.
 // NO modifica estado de alerta, antirrepetición, informe ni envía Push.
export async function refreshWeatherVisual(env,{now=new Date(),fetchJson:read=fetchJson}={}){
  const weather=[],errors=[];
  try{
    const body=await read(WEATHER);
    if(!Array.isArray(body?.devices)) throw Error("API sin lista de estaciones");
    const seen=new Set();
    for(const device of body.devices){
      if(!device || !STATIONS.has(device.id) || seen.has(device.id)) continue;
      seen.add(device.id);
      const x=parseWeather(device,now);
      if(x)weather.push(x);
      else errors.push("Lectura ausente o antigua: "+device.id);
    }
    for(const id of STATIONS)if(!seen.has(id))errors.push("Estación ausente: "+id);
  }catch(e){
    errors.push("Consulta meteorológica fallida: "+String(e).slice(0,105));
  }
  const visual={
    generatedAt:now.toISOString(),
    stations:weather.map(x=>({
      id:x.id,name:x.name,location:x.location,
      observedAt:x.when.toISOString(),hourlyRainMm:x.mm,
      rainRateMmH:x.rainRate,
      dailyRainMm:x.weatherSnapshot?.dailyRain??null,
      dailyRainTimezone:x.dailyRainTimezone,
      rainLevel:x.mm>0||x.rainRate>0
        ?LEVELS[Math.max(rainRank(x.mm),rainRank(x.rainRate??0))]:null
    })).sort((a,b)=>a.id.localeCompare(b.id)),
    missingStations:[...STATIONS].filter(id=>!weather.some(x=>x.id===id)),
    errors
  };
  const existing=await env.ALERTS.get("native:weather-visual","json");
  if(!existing?.generatedAt || Date.parse(existing.generatedAt)<=now.getTime())
    await env.ALERTS.put("native:weather-visual",JSON.stringify(visual),{expirationTtl:24*3600});
  return {checkedAt:now.toISOString(),verifiedStations:weather.length,errors};
}

function short(x,max=550) {
  const value=String(x||"").replace(/\s+/g," ").trim();
  return value.length>max?value.slice(0,max-1).replace(/[,;.\s]+$/,"")+"…":value;
}
function nativeReport(now,weather,sat,errors,prior,alert) {
  // Resumir nombres extensos para conservar las cinco estaciones Y los SAT
  // dentro del límite de 550 caracteres de los reportes oficiales del Worker.
  const obs=weather.map(x=>{
    const stripped=x.name.replace(/^Estación meteorológica de monitoreo territorial\s*/i,"");
    const name=stripped.length<=48?stripped:safe(stripped,34)+"… ["+x.id+"]";
    const rank=Math.max(rainRank(x.mm),rainRank(x.rainRate??0));
    return name+": "+fmt(x.mm)+" mm/última hora"+
      (x.rainRate!==null?"; tasa "+fmt(x.rainRate)+" mm/h":"")+" ("+
      (rank>0?LEVELS[rank].replace("_"," "):"sin precipitación instrumental")+")";
  });
  const levels=SAT_IDS.map(id=>{
    const x=sat[id];return x?(id==="101"?"SAT 2: ":"SAT 3: ")+fmt(x.level,2)+" m":null;
  }).filter(Boolean);
  const situation=(levels.length?"Río Damas: "+levels.join("; ")+". ":"")+
    (obs.length?"Lluvia horaria medida: "+obs.join("; ")+". ":
      "No hay estaciones con lecturas vigentes. ")+
    "Datos locales, no extrapolables a todo el cantón.";
  const changes=weather.map(x=>{
    const prev=prior?.rain?.[x.id];
    if(!prev || typeof prev.lastMm!=="number" || !prev.lastObserved ||
       x.when.getTime()<=Date.parse(prev.lastObserved) ||
       x.when.getTime()-Date.parse(prev.lastObserved)>120*60000)return null;
    const trend=x.mm>prev.lastMm?"aumentó":x.mm<prev.lastMm?"disminuyó":"se mantuvo";
    return x.name+": "+trend+" de "+fmt(prev.lastMm)+" a "+fmt(x.mm)+" mm";
  }).filter(Boolean);
  return {
    generatedAt:now.toISOString(),
    advertencia:"Advertencias INAMHI/SNGR no consultadas en este corte automático de sensores. Consultar canales oficiales para vigencias.",
    situacion:short(situation),
    tendencia:short(changes.length?"Variación de acumulados horarios observados: "+changes.join("; ")+". No constituye pronóstico.":
      "Sin datos comparables recientes suficientes para establecer variaciones; consultar pronóstico oficial INAMHI."),
    sngr:"Boletines y reportes SNGR no verificados en esta consulta de sensores. Consultar la SNGR directamente.",
    novedades:"Incidentes territoriales no consultados en este corte de sensores. No se puede concluir ausencia de emergencias.",
    fuentes:short("Estaciones BCB-SD "+weather.length+"/5; SAT 2 "+
      (sat["101"]?"verificado":"no verificado")+"; SAT 3 "+(sat["102"]?"verificado":"no verificado")+
      "; INAMHI y novedades territoriales: consulta independiente cada 5 min (ver Situación); SNGR: novedades y publicaciones revisadas cada 3 h; ECU 911: no conectado."+
      (errors.length?" Fuentes no disponibles: "+errors.join(", ")+".":"")),
    operativa:short((alert?.recommendation || "Mantener vigilancia territorial y comunicar novedades verificables.")+
      " Verificar boletines oficiales, coordinar con responsables territoriales y ECU 911.")
  };
}
export async function runNativeMonitor(env,options={}) {
  const now=options.now||new Date();
  const read=options.fetchJson||fetchJson;
  const emit=options.publish;
  const reportOnly=options.reportOnly===true;
  if(!reportOnly && typeof emit!=="function")throw Error("Falta función de envío de avisos");
  const prevSummary=await env.ALERTS.get(LAST,"json");
  if(!reportOnly && prevSummary?.consultedAt && prevSummary?.sources?.weather === 5 &&
     prevSummary?.sources?.sat2 && prevSummary?.sources?.sat3 &&
     !prevSummary?.errors?.length &&
     now.getTime()-Date.parse(prevSummary.consultedAt)<MIN_CYCLE_GAP &&
     now.getTime()-Date.parse(prevSummary.consultedAt)>=0)
    return {...prevSummary,skipped:true,reason:"Revisión reciente, sin duplicar el mismo minuto"};

  const stored=await env.ALERTS.get(STATE,"json");
  const state=stored && stored.version===1?stored:{version:1,rain:{},uv:{},sat:{}};
  const before=structuredClone(state);
  const results=await Promise.allSettled([read(WEATHER),read(SAT+"101"),read(SAT+"102")]);
  const errors=[], weather=[], winds=[], sat={}, candidates=[], windCandidates=[], stationChecks=[];
  const payload=results[0].status==="fulfilled"?results[0].value:null;
  if(payload?.devices && Array.isArray(payload.devices)){
    const seen=new Set();
    for(const dev of payload.devices){
      if(!dev || !STATIONS.has(dev.id) || seen.has(dev.id))continue;
      seen.add(dev.id);
      const w=parseWind(dev,now);
      if(w){
        state.wind ||= {};
        const wind=nextWind(recordFor(state.wind,w.id),w);
        winds.push({...w,eventKey:wind?.alert.eventKey||null});
        if(wind)windCandidates.push(wind);
      }
      const x=parseWeather(dev,now);
      if(!x){
        errors.push("estación "+safe(dev.id,35)+" sin lectura válida");
        stationChecks.push({id:dev.id,status:"lectura_no_vigente",observedAt:
          typeof dev.observedAt==="string"?safe(dev.observedAt,45):null});
        continue;
      }
      weather.push(x);
      const rainRec=recordFor(state.rain,x.id);
      const rain=nextRain(rainRec,x);
      if(rain&&(!env.RAIN_COORDINATOR||env.RAIN_GROUP_ENABLED==='false'))candidates.push(rain);
      stationChecks.push({id:x.id,name:x.name,observedAt:x.when.toISOString(),
        hourlyRainMm:x.mm,rainRateMmH:x.rainRate,
        status:rain?"alerta_candidata":!rainNoticeEligible(x)&&((x.mm>0)||(x.rainRate>0))?"lluvia_bajo_umbral_notificacion":
          x.mm===0&&!(x.rainRate>0)?"sin_lluvia_instrumental":"episodio_ya_notificado",
        alertEventKey:rain?.alert.eventKey||null});
      if(numeric(x.uv,25)){
        const uv=nextUV(recordFor(state.uv,x.id),x);
        // UV continúa visible y registrado, pero no genera avisos individuales.
        // El índice UV ya se comunica en el pronóstico oficial INAMHI.
        // No agregar uv a candidates.
      }
    }
    for(const id of STATIONS)if(!seen.has(id)){
      errors.push("estación "+id+" ausente");
      stationChecks.push({id,status:"estacion_ausente"});
    }
  }else errors.push("fuente meteorológica no disponible");
  for(let i=0;i<2;i++){
    const id=SAT_IDS[i],res=results[i+1];
    const x=res.status==="fulfilled"?parseSat(res.value,id,now):null;
    if(!x){errors.push("SAT "+(i+2)+" sin lectura válida");continue;}
    sat[id]=x;
    const cand=nextRiverNotice(recordFor(state.sat,id),id,x,now);
    if(cand)candidates.push(cand);
  }
  candidates.push(...windCandidates);
  // No validar ni afirmar ausencia de eventos de fuentes que NO están integradas aquí.
  const publishing=[];
  for(const c of candidates){
    if(reportOnly)continue;
    const alert={...c.alert,report:nativeReport(now,weather,sat,errors,before,c.alert)};
    try{
      const response=await emit(alert);
      const accepted=response?.delivery?.acceptedByPushService||0;
      if((accepted>0 || response?.duplicate) && !(response?.delivery?.failed>0)){
        if(alert.category==="ascenso_sat") confirmRiverNotice(c.record,c.rank);
        else if(alert.category==="lluvia")confirmRainNotice(c.record,c.rainNotice,c.rank);
        else c.record.notifiedRank=c.rank;
      }
      const failed=response?.delivery?.failed||0;
      const duplicate=Boolean(response?.duplicate);
      if(!duplicate && accepted===0)
        errors.push("Push no aceptado para "+alert.category+" ("+alert.location+")");
      if(failed>0)
        errors.push("Push rechazado por "+failed+" destinatario(s) para "+alert.category);
      publishing.push({key:alert.eventKey,accepted,duplicate,failed,
        providerFailures:response?.delivery?.failureCodes||{}});
    }catch(e){
      errors.push("Error envío "+alert.category+": "+String(e).slice(0,110));
      publishing.push({key:alert.eventKey,error:String(e).slice(0,110)});
    }
  }
  // Datos para el coordinador de lluvia únicamente. El procesamiento SAT y
  // sus candidatos anteriores no se modifica ni depende de esta publicación.
  const rainObservations={checkedAt:now.toISOString(),stations:
      (Array.isArray(payload?.devices)?payload.devices:[]).filter(d=>STATIONS.has(d?.id)).map(d=>({
        id:d.id,name:stationDisplayName(d.id,d.name),location:d.location,observedAt:d.observedAt,stale:d.stale,
        hourlyRain:d.hourlyRain,rainRate:d.rainRate??null,dailyRain:d.dailyRain??null,
        dailyRainTimezone:d.dailyRainTimezone||d.timezone||null,source:WEATHER
      }))};
  if(env.RAIN_COORDINATOR)try{
    await env.ALERTS.put('native:rain-observations',JSON.stringify(rainObservations),{expirationTtl:86400});
  }catch{console.error('BCBSD_RAIN_OBSERVATIONS_ERROR');}
  // Los avisos meteorológicos se entregan antes de los avisos técnicos de disponibilidad.
  let availability=null;
  if(!reportOnly){
    const weatherAvailable=Array.isArray(payload?.devices)&&payload.devices.some(d=>STATIONS.has(d?.id));
    const snapshots=[{id:"weather-api",kind:"source",name:"Fuente de las cinco estaciones BCB-SD",
      ok:weatherAvailable,reason:"consulta_fallida",lastObservedAt:weatherAvailable?now.toISOString():null,source:WEATHER}];
    if(weatherAvailable)for(const id of STATIONS){
      const dev=payload.devices.find(d=>d?.id===id),valid=weather.find(d=>d.id===id);
      const when=dev&&weatherTime(dev.observedAt);
      snapshots.push({id,kind:"station",name:stationDisplayName(id,dev?.name||before.rain?.[id]?.stationName||("Estación BCB-SD "+id.split("-")[1])),
        ok:!!valid,lastObservedAt:when?.toISOString()||null,source:WEATHER,
        reason:!dev?"estacion_ausente":when&&now.getTime()-when.getTime()>FRESH_RAIN?"lectura_antigua":"lectura_invalida"});
    }
    for(let i=0;i<2;i++){
      const id=SAT_IDS[i],res=results[i+1],when=res.status==="fulfilled"&&res.value?.status==="success"&&String(res.value?.locid)===id&&numeric(res.value?.variables?.["NIVEL DE AGUA"]?.value,30)?satTime(res.value?.timestamp):null;
      snapshots.push({id:"sat-"+id,kind:"sat",name:"Río Damas · SAT "+(i+2),silenceMinutes:RIVER_RULES.silenceMinutes,ok:!!sat[id],level:sat[id]?.level??null,
        lastObservedAt:when?.toISOString()||null,source:SAT+id,
        reason:res.status!=="fulfilled"?"consulta_fallida":when&&now.getTime()-when.getTime()>FRESH_SAT?"lectura_antigua":"lectura_invalida"});
    }
    try{availability=await checkMonitorAvailability(env,{snapshots,now,publish:emit});}
    catch{errors.push("No se pudo comprobar disponibilidad del monitoreo");}
  }
  // Resumen estructurado exclusivamente con lecturas recientes de las cinco estaciones.
  // No es un pronóstico; 0 mm NO demuestra sol ni ausencia de lluvia en otros lugares.
  const visual={
    generatedAt:now.toISOString(),
    stations:weather.map(x=>({
      id:x.id,name:x.name,location:x.location,
      observedAt:x.when.toISOString(),hourlyRainMm:x.mm,
      rainRateMmH:x.rainRate,
      dailyRainMm:x.weatherSnapshot?.dailyRain??null,
      dailyRainTimezone:x.dailyRainTimezone,
      rainLevel:x.mm>0||x.rainRate>0
        ?LEVELS[Math.max(rainRank(x.mm),rainRank(x.rainRate??0))]:null
    })).sort((a,b)=>a.id.localeCompare(b.id)),
    missingStations:[...STATIONS].filter(id=>!weather.some(x=>x.id===id))
  };
  const latestVisual=await env.ALERTS.get("native:weather-visual","json");
  if(!latestVisual?.generatedAt || Date.parse(latestVisual.generatedAt)<=now.getTime())
    await env.ALERTS.put("native:weather-visual",JSON.stringify(visual),{expirationTtl:24*3600});

  // Auditoría consultable: muestra por estación POR QUÉ no hubo aviso.
  // Una lectura cero describe únicamente el pluviómetro local.
  if(!reportOnly){
    const deliveryByEvent=new Map(publishing.map(p=>[p.key,p]));
    await env.ALERTS.put("native:wind-diagnostics",JSON.stringify({checkedAt:now.toISOString(),rules:WIND_RULES,
      source:"Cinco estaciones BCB-SD – https://monitor.cbsd.gob.ec/",
      stations:winds.map(w=>({id:w.id,name:w.name,location:w.location,windSpeedKmh:w.speed,windGustKmh:w.gust,
        observedAt:w.when.toISOString(),rank:windRank(w.speed),eventKey:w.eventKey,
        delivery:w.eventKey?deliveryByEvent.get(w.eventKey)||null:null})),
      missingStations:[...STATIONS].filter(id=>!winds.some(w=>w.id===id))}),{expirationTtl:2*86400});
    const diagnosis={checkedAt:now.toISOString(),source:"API de estaciones BCB-SD",
      stations:stationChecks.map(s=>{
        const delivery=s.alertEventKey?deliveryByEvent.get(s.alertEventKey):null;
        return {...s,...(delivery?{delivery:{
          acceptedByPushService:delivery.accepted||0,failed:delivery.failed||0,
          duplicate:delivery.duplicate||false,error:delivery.error||null,
          providerFailures:delivery.providerFailures||{}}}:{})};
      }).sort((a,b)=>a.id.localeCompare(b.id))};
    await env.ALERTS.put("native:rain-diagnostics",JSON.stringify(diagnosis),
      {expirationTtl:2*86400});
    // El diagnóstico del último minuto no debe borrar la evidencia de una
    // entrega fallida cuando la lluvia acaba. Retener sólo el último intento
    // por estación, sin endpoints, tokens ni identidad de destinatarios.
    for(const station of diagnosis.stations){
      if(!station.alertEventKey || !station.delivery)continue;
      const attempt={
        stationId:station.id,stationName:station.name,
        at:now.toISOString(),observedAt:station.observedAt,
        hourlyRainMm:station.hourlyRainMm,
        acceptedByPushService:station.delivery.acceptedByPushService||0,
        failed:station.delivery.failed||0,
        duplicate:station.delivery.duplicate===true,
        providerFailures:station.delivery.providerFailures||{},
        hasError:Boolean(station.delivery.error),
        eventKey:station.alertEventKey
      };
      await env.ALERTS.put("native:rain-last-push:"+station.id,JSON.stringify(attempt),
        {expirationTtl:7*86400});
      if(attempt.failed>0 || attempt.hasError ||
         (!attempt.duplicate && attempt.acceptedByPushService===0))
        await env.ALERTS.put("native:rain-last-failed-push:"+station.id,
          JSON.stringify(attempt),{expirationTtl:7*86400});
    }
  }
  // Estado de lectura independiente de GitHub: los fallos parciales no paralizan
  // la actualización horaria ni generan conclusiones sobre sitios no consultados.
  // Una recuperación silenciosa no consume alertas ni altera la antirrepetición.
  if(!reportOnly)await env.ALERTS.put(STATE,JSON.stringify(state));
  // Una ejecución del cron y la entrega Push son estados independientes:
  // si Push falla, las lecturas de sensores pueden seguir verificadas.
  // Una estación individual sin lectura (mantenimiento, energía, conexión) se
  // informa en errors, pero no invalida la vigilancia mientras SAT 2, SAT 3 y
  // al menos una estación BCB-SD tengan lectura válida.
  const dataErrors=errors.filter(x=>!x.startsWith("Push ") && !x.startsWith("Error envío ") &&
    !(weather.length>0 && isStationMaintenanceError(x)));
  const sourcesVerified=weather.length>0 && Boolean(sat["101"]) &&
    Boolean(sat["102"]) && dataErrors.length===0;
  const summary={
    consultedAt:now.toISOString(),
    lastVerifiedAt:sourcesVerified?now.toISOString():prevSummary?.lastVerifiedAt||null,
    sourceHealth:sourcesVerified?(weather.length===5?"completa":"operativa_estacion_sin_lectura"):
      weather.length||Object.keys(sat).length?"parcial":"sin_datos",
    sources:{weather:weather.length,sat2:Boolean(sat["101"]),sat3:Boolean(sat["102"])},
    uv:{threshold:7,comparison:">=",verifiedStations:weather.filter(x=>numeric(x.uv,25)).length,
      missingStations:[...STATIONS].filter(id=>!weather.some(x=>x.id===id&&numeric(x.uv,25)))},
    availability,riverRules:RIVER_RULES,rainUpdateRules:RAIN_UPDATE_RULES,rainNotificationRules:RAIN_NOTIFICATION_RULES,
    candidates:candidates.length,delivery:publishing,
    errors,reportOnly,official:"No consultado en esta tarea autónoma"
  };
  await env.ALERTS.put(reportOnly?"native:last-report-refresh":LAST,JSON.stringify(summary));
  if(weather.length || Object.keys(sat).length){
    // El reporte solo sustituye el anterior si corresponde a un corte más reciente.
    const previous=await env.ALERTS.get("cantonal:latest","json");
    if(!previous || Date.parse(previous.generatedAt)<now.getTime()){
      await env.ALERTS.put("cantonal:latest",JSON.stringify(nativeReport(now,weather,sat,errors,before,null)),
        {expirationTtl:7*86400});
    }
  }
  return env.RAIN_COORDINATOR?{...summary,rainObservations}:summary;
}

// "estación ambient-3 sin lectura válida": aviso de estación individual.
export function isStationMaintenanceError(text){
  return /^estación \S+ sin lectura válida$/.test(String(text||""));
}
