// Waze for Cities BCB-SD: módulo optativo. No modifica sensores, SAT, INAMHI ni interfaz.
// El JSON del socio es privado. Reportes de Waze NO son constataciones oficiales.
export const WAZE_RULES=Object.freeze({
  intervalMinutes:2,staleMinutes:10,recentAlertMinutes:24,notifyMinutes:15,
  notifyMinReliability:7,minJamLevel:3,maxAlerts:150,maxJams:80,maxIrregularities:30,
  removalConfirmations:3,removalMinMinutes:4,maxRemovalNoticesPerRun:2,removalTrackDays:7,
  // Tránsito inusual (irregularidades Waze), equivalente al correo «Heavy traffic».
  heavyMinDelayMinutes:20,heavyMinLengthM:800,heavyStreetCooldownMinutes:90,maxHeavyNoticesPerRun:2
});
export const WAZE_CATEGORIES=Object.freeze({
  inundacion:"Agua en calzada",clima:"Peligro meteorológico",
  cierre:"Posible restricción vial",accidente:"Accidente reportado",
  peligro:"Peligro en la vía",otro:"Otro reporte"
});
const KEY="waze:latest",TRACKED_KEY="waze:tracked-notified";
const finite=(v,min,max)=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max?v:null;
const num=(v,min,max)=>finite(typeof v==="string"&&/^\d+(\.\d+)?$/.test(v)?Number(v):v,min,max);
const clean=(v,max=100)=>typeof v==="string"?v.replace(/[\u0000-\u001f<>]/g," ").trim().slice(0,max):"";
const iso=ms=>{const v=num(ms,1,8640000000000000);return v===null?null:new Date(v).toISOString();};
const ageMin=(then,now)=>then?Math.max(0,(now.getTime()-Date.parse(then))/60000):Infinity;
const inArea=(lat,lon)=>lat!==null&&lon!==null&&lat>=-0.8&&lat<=0.3&&lon>=-79.8&&lon<=-78.8;
function geography(city){
  const normalized=clean(city,100).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  if(/el carmen|la concordia|los bancos|quininde|pedro vicente/.test(normalized))return "fuera";
  if(/santo domingo|alluriquin|valle hermoso|puerto limon|san jacinto|santa maria del toachi|luz de america|el esfuerzo/.test(normalized))return "prioritario";
  return "por_verificar";
}
export function wazeCategory(type,subtype){
  const t=clean(type).toUpperCase(),s=clean(subtype).toUpperCase();
  if(s.includes("FLOOD"))return "inundacion";
  if(s.startsWith("HAZARD_WEATHER"))return "clima";
  if(t==="ROAD_CLOSED")return "cierre";
  if(t==="ACCIDENT")return "accidente";
  if(t==="JAM")return null;
  if(t==="HAZARD")return "peligro";
  return "otro";
}
function position(a){
  const lat=finite(a?.y,-90,90),lon=finite(a?.x,-180,180);
  return inArea(lat,lon)?[lat,lon]:null;
}
function lineFrom(value){
  return (Array.isArray(value)?value:[]).slice(0,250).map(position).filter(Boolean);
}
export function normalizeWaze(payload,now=new Date()){
  if(!payload||typeof payload!=="object"||Array.isArray(payload)||
    !Array.isArray(payload.alerts)||!Array.isArray(payload.jams))throw Error("estructura_invalida");
  const at=iso(payload.updateTime??payload.endTimeMillis);
  if(!at||Date.parse(at)-now.getTime()>10*60000||ageMin(at,now)>WAZE_RULES.staleMinutes)
    throw Error("feed_desactualizado");
  const alerts=[],jams=[],irregularities=[];
  const totals={receivedAlerts:payload.alerts.length,receivedJams:payload.jams.length,
    receivedIrregularities:Array.isArray(payload.irregularities)?payload.irregularities.length:0,
    historicalAlerts:0,oldJams:0,byCategory:{}};
  for(const row of payload.alerts.slice(0,3000)){
    const pos=position(row?.location),reportedAt=iso(row?.pubMillis),category=wazeCategory(row?.type,row?.subtype);
    if(!pos||!reportedAt||!category||Date.parse(reportedAt)>now.getTime()+5*60000)continue;
    const age=ageMin(reportedAt,now);
    if(age>24*60){totals.historicalAlerts++;continue;}
    const subtype=clean(row.subtype,70),street=clean(row.street,110),city=clean(row.city,100);
    const entry={id:clean(row.uuid,100),category,detail:subtype||clean(row.type,60),
      lat:pos[0],lon:pos[1],street,city,scope:geography(city),
      reportedAt,reliability:finite(row.reliability,0,10),
      confidence:finite(row.confidence,-1,5),description:clean(row.reportDescription,180),
      ageMinutes:Math.round(age)};
    alerts.push(entry);
    totals.byCategory[category]=(totals.byCategory[category]||0)+1;
  }
  for(const row of payload.jams.slice(0,2000)){
    const level=finite(row?.level,0,5),line=lineFrom(row?.line),reportedAt=iso(row?.pubMillis);
    if(level===null||level<WAZE_RULES.minJamLevel||line.length<2||!reportedAt||Date.parse(reportedAt)>now.getTime()+5*60000)continue;
    if(ageMin(reportedAt,now)>WAZE_RULES.staleMinutes){totals.oldJams++;continue;}
    jams.push({id:String(row.uuid??row.id??"").slice(0,70),level,reportedAt,
      street:clean(row.street,110),city:clean(row.city,100),scope:geography(row.city),
      speedKmh:finite(row.speedKMH,0,300),lengthM:finite(row.length,0,1000000),
      blocked:row.delay===-1,delayMinutes:row.delay===-1?null:
        finite(row.delay,0,86400)===null?null:Math.round(row.delay/60*10)/10,
      line});
  }
  for(const row of (Array.isArray(payload.irregularities)?payload.irregularities:[]).slice(0,300)){
    const line=lineFrom(row?.line),reportedAt=iso(row?.updateDateMillis??row?.detectionDateMillis);
    if(line.length<2||!reportedAt||ageMin(reportedAt,now)>WAZE_RULES.staleMinutes||
      Date.parse(reportedAt)>now.getTime()+5*60000)continue;
    irregularities.push({id:String(row.id??"").slice(0,70),reportedAt,street:clean(row.street,110),
      city:clean(row.city,100),scope:geography(row.city),lat:line[0][0],lon:line[0][1],
      speedKmh:finite(row.speed,0,300),usualSpeedKmh:finite(row.regularSpeed,0,300),
      delayMinutes:finite(row.delaySeconds,0,86400)===null?null:Math.round(row.delaySeconds/6)/10,
      lengthM:finite(row.length,0,1000000),trend:finite(row.trend,-10,10),line});
  }
  alerts.sort((a,b)=>Date.parse(b.reportedAt)-Date.parse(a.reportedAt));
  jams.sort((a,b)=>b.level-a.level);
  const metrics={
    lengths:(Array.isArray(payload.lengthOfJams)?payload.lengthOfJams:[]).slice(0,7)
      .filter(x=>finite(x?.jamLevel,0,5)!==null&&finite(x?.jamLength,0,100000000)!==null)
      .map(x=>({level:x.jamLevel,lengthM:x.jamLength})),
    routesCount:Array.isArray(payload.routes)?payload.routes.length:0,
    usersOnJams:(Array.isArray(payload.usersOnJams)?payload.usersOnJams:[]).slice(0,7)
      .filter(x=>finite(x?.jamLevel,0,5)!==null&&finite(x?.wazersCount,0,1000000)!==null)
      .map(x=>({level:x.jamLevel,weightedCount:x.wazersCount}))
  };
  return {feedUpdatedAt:at,totals,alerts:alerts.slice(0,WAZE_RULES.maxAlerts),
    jams:jams.slice(0,WAZE_RULES.maxJams),irregularities:irregularities.slice(0,WAZE_RULES.maxIrregularities),metrics};
}
const HAZARD_TEXT={
  HAZARD_ON_ROAD_OBJECT:"Objeto u obstáculo en la vía",HAZARD_ON_ROAD_POT_HOLE:"Bache o hundimiento en la vía",
  HAZARD_ON_ROAD_ROAD_KILL:"Animal muerto en la vía",HAZARD_ON_ROAD_CAR_STOPPED:"Vehículo detenido en la vía",
  HAZARD_ON_SHOULDER_CAR_STOPPED:"Vehículo detenido en el espaldón",HAZARD_ON_ROAD_CONSTRUCTION:"Trabajos en la vía",
  HAZARD_ON_ROAD_LANE_CLOSED:"Carril cerrado",HAZARD_ON_ROAD_TRAFFIC_LIGHT_FAULT:"Semáforo dañado",
  HAZARD_ON_ROAD_ICE:"Calzada resbaladiza",HAZARD_ON_ROAD_OIL:"Aceite o calzada resbaladiza",
  HAZARD_ON_ROAD_EMERGENCY_VEHICLE:"Vehículo de emergencia en la vía",HAZARD_ON_SHOULDER_ANIMALS:"Animales en la vía",
  HAZARD_ON_SHOULDER_MISSING_SIGN:"Señalización faltante",HAZARD_WEATHER_FOG:"Neblina densa",
  HAZARD_WEATHER_HEAVY_RAIN:"Lluvia intensa sobre la vía",HAZARD_WEATHER_HAIL:"Granizo",
  HAZARD_WEATHER_HEAT_WAVE:"Calor extremo",HAZARD_WEATHER_MONSOON:"Lluvia intensa sobre la vía"
};
const LANDSLIDE=/derrumbe|desliz|deslave|lodo|tierra en la v|caida de tierra|caída de tierra|arbol caido|árbol caído|arbol caído|árbol caido|piedras?/i;
// Clasifica el reporte: título, descripción e importancia (alta = afecta circulación o vidas).
export function wazeIncidentKind(a){
  const d=String(a?.detail||""),txt=String(a?.description||"");
  if(a.category==="inundacion")return {icon:"🌊",title:"POSIBLE ANEGAMIENTO VIAL",text:"Agua sobre la calzada",high:true,advice:"no cruzar tramos anegados."};
  if(a.category==="cierre")return {icon:"🚧",title:"POSIBLE RESTRICCIÓN VIAL",text:"Restricción de circulación",high:true,advice:"confirmar el estado de la vía con tránsito."};
  if(a.category==="accidente")return d==="ACCIDENT_MAJOR"?
    {icon:"🚨",title:"ACCIDENTE GRAVE REPORTADO",text:"Accidente de tránsito grave",high:true,advice:"circular con precaución y facilitar el paso a emergencias."}:
    {icon:"🚗",title:"ACCIDENTE DE TRÁNSITO",text:"Accidente de tránsito",high:false,advice:"circular con precaución y facilitar el paso a emergencias."};
  if(LANDSLIDE.test(txt))return {icon:"⛰️",title:"POSIBLE DESLIZAMIENTO O DERRUMBE",text:"Posible deslizamiento, derrumbe u obstáculo natural",high:true,advice:"no transitar bajo taludes inestables y buscar ruta alterna."};
  if(a.category==="clima")return {icon:d==="HAZARD_WEATHER_FOG"?"🌫️":"🌧️",title:"PELIGRO METEOROLÓGICO EN LA VÍA",text:HAZARD_TEXT[d]||"Condición meteorológica peligrosa",
    high:["HAZARD_WEATHER_HEAVY_RAIN","HAZARD_WEATHER_MONSOON","HAZARD_WEATHER_HAIL"].includes(d),advice:"reducir la velocidad y encender luces."};
  return {icon:"⚠️",title:"PELIGRO EN LA VÍA",text:HAZARD_TEXT[d]||"Peligro reportado en la vía",
    high:["HAZARD_ON_ROAD_OBJECT","HAZARD_ON_ROAD_LANE_CLOSED","HAZARD_ON_ROAD_TRAFFIC_LIGHT_FAULT"].includes(d),
    advice:"reducir la velocidad y circular con precaución."};
}
export function wazeNotice(a){
  const where=[a.street,a.city].filter(Boolean).join(", ")||"Sector no identificado";
  const k=wazeIncidentKind(a);
  const note=a.description?" Comentario del conductor: «"+a.description.slice(0,90)+"».":"";
  return {verified:true,category:"otro_incidente",importance:k.high?"alta":"informativa",level:"incidente",
    eventKey:"vial-waze-"+a.id,title:k.icon+" BCB-SD | "+k.title,
    body:(k.text+" reportado por conductores en "+where+"."+note+" Información Waze; no confirmada por BCB-SD.").slice(0,350),
    location:where.slice(0,150),source:"Waze App · Waze for Cities",observedAt:a.reportedAt,
    wazePoint:{lat:a.lat,lon:a.lon},
    recommendation:("🚒 Primera respuesta: prever demoras, planificar rutas alternas y verificar transitabilidad. "+
      "🚗 Ciudadanía: "+k.advice).slice(0,350)};
}
// Cantón Santo Domingo (aprox.): para irregularidades sin ciudad en el feed.
const inCanton=(lat,lon)=>lat!==null&&lon!==null&&lat>=-0.62&&lat<=0.12&&lon>=-79.56&&lon<=-78.84;
export function eligibleHeavyTraffic(r){
  return Boolean(r?.id&&(r.scope==="prioritario"||(r.scope==="por_verificar"&&inCanton(r.lat,r.lon)))&&
    (r.delayMinutes??0)>=WAZE_RULES.heavyMinDelayMinutes&&(r.lengthM??0)>=WAZE_RULES.heavyMinLengthM);
}
const dec=(n,d=1)=>new Intl.NumberFormat("es-EC",{maximumFractionDigits:d,minimumFractionDigits:0}).format(n);
export function heavyTrafficNotice(r){
  const where=[r.street,r.city].filter(Boolean).join(", ")||"vía sin nombre en Waze";
  const slower=r.speedKmh!==null&&r.usualSpeedKmh?Math.round((1-r.speedKmh/r.usualSpeedKmh)*100):null;
  const parts=[slower!==null&&slower>0?"tránsito "+slower+" % más lento de lo habitual":"tránsito inusualmente lento",
    "demora adicional de "+dec(r.delayMinutes,0)+" min","cola de "+dec(r.lengthM/1000)+" km",
    r.speedKmh!==null?"velocidad "+dec(r.speedKmh)+" km/h":null].filter(Boolean);
  return {verified:true,category:"otro_incidente",importance:"informativa",level:"incidente",
    eventKey:"vial-waze-trafico-"+r.id,title:"🚦 BCB-SD | TRÁNSITO INUSUAL EN "+(r.street||"VÍA").toUpperCase().slice(0,40),
    body:("Waze detecta en "+where+": "+parts.join(", ")+". Puede deberse a un accidente, cierre o daño en la vía; no confirmado por BCB-SD.").slice(0,350),
    location:where.slice(0,150),source:"Waze App · Waze for Cities",observedAt:r.reportedAt,
    wazePoint:{lat:r.lat,lon:r.lon},
    recommendation:("🚒 Primera respuesta: prever demoras y rutas alternas para despachos; verificar la causa. "+
      "🚗 Ciudadanía: evitar el tramo si es posible y seguir indicaciones de tránsito.").slice(0,350)};
}
// La ausencia en el feed de Waze NO equivale a una reapertura ni a un peligro resuelto.
export function wazeRemovalNotice(a,now=new Date()){
  const where=[a.street,a.city].filter(Boolean).join(", ")||"sector sin referencia";
  const type={inundacion:"posible anegamiento vial",
    cierre:"posible restricción vial",accidente:"accidente reportado"}[a.category]||"incidente vial";
  return {verified:true,category:"otro_incidente",importance:"informativa",level:"actualizado",
    eventKey:"vial-waze-retirado-"+a.id,
    title:"🔄 BCB-SD | WAZE RETIRÓ UN REPORTE VIAL",
    body:("Waze App ya no muestra el reporte de "+type+" en "+where+
      ", tras tres lecturas consecutivas. Su retiro NO confirma que la vía esté habilitada "+
      "ni que el peligro haya desaparecido.").slice(0,350),
    location:where.slice(0,150),source:"Waze App · seguimiento de un reporte previo",
    observedAt:now.toISOString(),
    ...(Number.isFinite(a.lat)&&Number.isFinite(a.lon)?{wazePoint:{lat:a.lat,lon:a.lon}}:{}),
    recommendation:"Primera respuesta y ciudadanía: verificar la transitabilidad con las autoridades competentes antes de movilizarse o circular."};
}
function trackedItem(a,now){
  return {id:a.id,category:a.category,street:a.street,city:a.city,
    lat:a.lat,lon:a.lon,reportedAt:a.reportedAt,firstNotifiedAt:now.toISOString(),lastSeenAt:now.toISOString(),
    missingCount:0,missingSince:null,lastMissingFeedAt:null,state:"visible"};
}
function usableTrack(a,now){
  return a&&typeof a.id==="string"&&/^[a-f0-9-]{16,100}$/i.test(a.id)&&
    ["cierre","accidente","inundacion"].includes(a.category)&&
    typeof a.reportedAt==="string"&&ageMin(a.reportedAt,now)<=WAZE_RULES.removalTrackDays*1440;
}
export function eligibleWazeNotice(a,now=new Date(),enabledSince=null){
  return Boolean(a?.id&&/^[a-f0-9-]{16,100}$/i.test(a.id)&&
    // Todo peligro o suceso en la vía (no policía ni reportes genéricos «otro»).
    ["inundacion","cierre","accidente","peligro","clima"].includes(a.category)&&
    // Accidentes: solo los graves (los leves no se avisan, para no saturar).
    (a.category!=="accidente"||a.detail==="ACCIDENT_MAJOR")&&
    // Semáforos dañados son frecuentes en Santo Domingo: no se avisan.
    a.detail!=="HAZARD_ON_ROAD_TRAFFIC_LIGHT_FAULT"&&
    a.scope==="prioritario"&&(a.reliability??0)>=WAZE_RULES.notifyMinReliability&&
    ageMin(a.reportedAt,now)<=WAZE_RULES.notifyMinutes&&
    Date.parse(a.reportedAt)>Date.parse(enabledSince||"9999-01-01"));
}
export async function readWaze(url,fetcher=fetch){
  if(typeof url!=="string"||!/^https:\/\//i.test(url))throw Error("configuracion_insegura");
  const r=await fetcher(url,{headers:{Accept:"application/json"},
    signal:AbortSignal.timeout(15000),redirect:"manual",cache:"no-store"});
  if(!r.ok)throw Error("waze_http_"+r.status);
  if(Number(r.headers.get("content-length"))>8000000)throw Error("respuesta_excesiva");
  const raw=await r.text();
  if(raw.length>8000000)throw Error("respuesta_excesiva");
  try{return JSON.parse(raw);}catch{throw Error("json_invalido");}
}
export async function runWazeMonitor(env,{now=new Date(),read=readWaze,publish,force=false}={}){
  if(!env.WAZE_FEED_URL)return {state:"sin_configurar",errors:[]};
  const prior=await env.ALERTS.get(KEY,"json");
  const passed=now.getTime()-Date.parse(prior?.checkedAt);
  if(!force&&passed>=0&&passed<(WAZE_RULES.intervalMinutes*60000-5000))
    return {state:"omitido_por_intervalo",skipped:true,errors:[]};
  const enabled=env.WAZE_NOTIFY==="true";
  const enabledSince=enabled?(prior?.notificationsEnabled===true&&prior.enabledSince?
    prior.enabledSince:now.toISOString()):null;
  const state={checkedAt:now.toISOString(),notificationsEnabled:enabled,enabledSince,
    lastSuccessAt:prior?.lastSuccessAt||null,feedUpdatedAt:prior?.feedUpdatedAt||null,
    totals:prior?.totals||{},errors:[],delivery:[],
    alerts:prior?.alerts||[],jams:prior?.jams||[],irregularities:prior?.irregularities||[],metrics:prior?.metrics||{}};
  let fresh=null,payload=null;
  try{
    payload=await read(env.WAZE_FEED_URL);
    fresh=normalizeWaze(payload,now);
    Object.assign(state,fresh,{lastSuccessAt:now.toISOString()});
  }catch(e){
    const reason=String(e?.message||"");
    state.errors.push({reason:/^(feed_desactualizado|estructura_invalida|json_invalido|respuesta_excesiva|configuracion_insegura|waze_http_\d{3})$/.test(reason)?
      reason:"consulta_fallida"});
  }
  if(fresh&&payload){
    // El control se aplica únicamente a incidentes que el sistema ya notificó.
    // Comparar IDs del feed ORIGINAL evita falsos retiros por filtros de 24 h,
    // límite visual de 150 registros, cambios de categoría o de confiabilidad.
    const activeIds=new Set(payload.alerts.map(x=>clean(x?.uuid,100)).filter(Boolean));
    const lastTracked=await env.ALERTS.get(TRACKED_KEY,"json");
    const tracked=new Map((Array.isArray(lastTracked)?lastTracked:[])
      .filter(x=>usableTrack(x,now)&&x.state!=="retirado").map(x=>[x.id,x]));
    if(lastTracked===null){
      // Recuperar los incidentes avisados antes de desplegar esta funcionalidad,
      // siempre que consten en el último corte con su recibo Push guardado.
      for(const a of prior?.alerts||[]){
        if(usableTrack(a,now)&&!tracked.has(a.id)&&
          await env.ALERTS.get("waze:notified:"+a.id))
          tracked.set(a.id,trackedItem(a,now));
      }
    }
    if(enabled&&typeof publish==="function"){
      const priorIds=new Set((prior?.alerts||[]).map(x=>x.id));
      const candidates=fresh.alerts.filter(a=>priorIds.has(a.id)&&eligibleWazeNotice(a,now,enabledSince)).slice(0,4);
      for(const a of candidates){
        const key="waze:notified:"+a.id;
        // Un mismo peligro menor reportado varias veces en la misma vía: avisar una vez por hora.
        const minor=wazeNotice(a).importance==="informativa";
        const streetKey="waze:minor-street:"+(a.detail||a.category)+":"+(a.street||a.id).toLowerCase().slice(0,80);
        if(minor&&!(await env.ALERTS.get(key))&&await env.ALERTS.get(streetKey))continue;
        if(minor)await env.ALERTS.put(streetKey,"1",{expirationTtl:3600});
        if(await env.ALERTS.get(key)){
          if(!tracked.has(a.id))tracked.set(a.id,trackedItem(a,now));
          continue;
        }
        try{
          const result=await publish(wazeNotice(a));
          const accepted=(result?.delivery?.acceptedByPushService||0)+(result?.delivery?.alreadyAccepted||0);
          state.delivery.push({id:a.id,pushAccepted:accepted>0,duplicate:result?.duplicate===true});
          if(accepted>0||result?.duplicate===true){
            await env.ALERTS.put(key,"1",{expirationTtl:3*86400});
            tracked.set(a.id,trackedItem(a,now));
          }
        }catch{state.errors.push({reason:"notificacion_fallida"});}
      }
    }
    // Tránsito inusual: irregularidad presente en dos cortes seguidos, una vez por
    // irregularidad y como máximo una por vía cada 90 min (evita repetir el mismo atasco).
    if(enabled&&typeof publish==="function"){
      const priorIrr=new Set((prior?.irregularities||[]).map(x=>x.id));
      let heavySent=0;
      for(const r of fresh.irregularities.filter(r=>priorIrr.has(r.id)&&eligibleHeavyTraffic(r))
        .sort((a,b)=>(b.delayMinutes||0)-(a.delayMinutes||0))){
        if(heavySent>=WAZE_RULES.maxHeavyNoticesPerRun)break;
        const idKey="waze:heavy:"+r.id,streetKey="waze:heavy-street:"+(r.street||r.id).toLowerCase().slice(0,80);
        if(await env.ALERTS.get(idKey)||await env.ALERTS.get(streetKey))continue;
        try{
          const result=await publish(heavyTrafficNotice(r));heavySent++;
          const accepted=(result?.delivery?.acceptedByPushService||0)+(result?.delivery?.alreadyAccepted||0);
          state.delivery.push({id:r.id,kind:"transito_inusual",pushAccepted:accepted>0,duplicate:result?.duplicate===true});
          if(accepted>0||result?.duplicate===true||result?.ok===true){
            await env.ALERTS.put(idKey,"1",{expirationTtl:86400});
            await env.ALERTS.put(streetKey,"1",{expirationTtl:WAZE_RULES.heavyStreetCooldownMinutes*60});
          }
        }catch{state.errors.push({reason:"notificacion_transito_fallida"});}
      }
    }
    // Cortes mal formados, transitorios o sensiblemente incompletos no prueban
    // que Waze haya retirado los avisos. NO generar avisos por caída del feed.
    const previousTotal=prior?.totals?.receivedAlerts??0;
    const reliableCoverage=previousTotal<=20||
      payload.alerts.length>=Math.floor(previousTotal*0.5);
    let removalAttempts=0;
    for(const t of tracked.values()){
      if(activeIds.has(t.id)){
        t.lastSeenAt=now.toISOString();
        t.missingCount=0;t.missingSince=null;t.lastMissingFeedAt=null;t.state="visible";
        continue;
      }
      if(!reliableCoverage||!enabled)continue;
      // Tres versiones distintas, ambas comparables y separadas por 4+ min.
      if(t.lastMissingFeedAt&&Date.parse(fresh.feedUpdatedAt)<=Date.parse(t.lastMissingFeedAt))
        continue;
      t.missingCount=(t.missingCount||0)+1;
      t.missingSince=t.missingSince||now.toISOString();
      t.lastMissingFeedAt=fresh.feedUpdatedAt;
      if(t.missingCount<WAZE_RULES.removalConfirmations||
        now.getTime()-Date.parse(t.missingSince)<WAZE_RULES.removalMinMinutes*60000||
        typeof publish!=="function"||
        removalAttempts>=WAZE_RULES.maxRemovalNoticesPerRun)continue;
      removalAttempts++;
      try{
        const result=await publish(wazeRemovalNotice(t,now));
        const accepted=(result?.delivery?.acceptedByPushService||0)+(result?.delivery?.alreadyAccepted||0);
        state.delivery.push({id:t.id,kind:"retirado_de_waze",
          pushAccepted:accepted>0,duplicate:result?.duplicate===true});
        if(accepted>0||result?.duplicate===true){
          t.state="retirado";
        }
      }catch{state.errors.push({reason:"retiro_waze_pendiente"});}
    }
    const remaining=[...tracked.values()].filter(x=>x.state!=="retirado").slice(-200);
    await env.ALERTS.put(TRACKED_KEY,JSON.stringify(remaining),{expirationTtl:WAZE_RULES.removalTrackDays*86400});
    state.trackedNotified=remaining.length;
    state.pendingRemovals=remaining.filter(t=>t.missingCount>0).length;
  }
  await env.ALERTS.put(KEY,JSON.stringify(state),{expirationTtl:86400});
  return {state:fresh?"revisado":"parcial",checkedAt:state.checkedAt,lastSuccessAt:state.lastSuccessAt,
    feedUpdatedAt:state.feedUpdatedAt,totals:state.totals,alerts:state.alerts.length,
    jams:state.jams.length,irregularities:state.irregularities.length,
    errors:state.errors,delivery:state.delivery};
}
export async function wazeStatus(env,{now=new Date()}={}){
  const s=await env.ALERTS.get(KEY,"json");
  const age=ageMin(s?.lastSuccessAt,now);
  return {ok:true,configured:Boolean(env.WAZE_FEED_URL),
    notificationsEnabled:env.WAZE_NOTIFY==="true",checkedAt:s?.checkedAt||null,
    feedUpdatedAt:s?.feedUpdatedAt||null,lastSuccessAt:s?.lastSuccessAt||null,
    stale:age>WAZE_RULES.staleMinutes,ageMinutes:Number.isFinite(age)?Math.floor(age):null,
    totals:s?.totals||{},metrics:s?.metrics||{},alerts:s?.alerts||[],
    jams:s?.jams||[],irregularities:s?.irregularities||[],
    errors:s?.errors||[],notice:"Reportes de Waze App, no confirmaciones oficiales. Uso administrativo únicamente."};
}
