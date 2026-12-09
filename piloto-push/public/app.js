const el = id => document.getElementById(id);
// Imagen original del comunicado cuya difusión aprobó el administrador.
// Asociada al aviso existente: no crea otra alerta ni modifica su vigencia.
function appendApprovedCommunication(container,item,detail=false){
  if(item?.id!=="7dcce18a-896e-4403-9a25-ac674585eb08")return;
  const figure=document.createElement("figure");
  if(detail)figure.id="approvedCommunicationImage";
  figure.style.cssText="margin:16px 0;width:100%;max-width:720px";
  const link=document.createElement("a");
  link.href="/comunicados/inamhi-el-nino-20261023.jpeg";
  link.target="_blank";link.rel="noopener noreferrer";
  link.setAttribute("aria-label","Ampliar comunicado original del 23 de octubre de 2026");
  const image=document.createElement("img");
  image.src=link.href;image.alt="Comunicado INAMHI y Gobierno del Ecuador sobre El Niño · 23 de octubre de 2026";
  image.loading="lazy";image.decoding="async";
  image.style.cssText="display:block;width:100%;height:auto;border-radius:12px;border:1px solid #d8cee7";
  link.append(image);
  const caption=document.createElement("figcaption");caption.className="small";
  caption.textContent="INAMHI · Gobierno del Ecuador · 23 oct 2026. Toca la imagen para ampliar el documento original.";
  figure.append(link,caption);container.append(figure);
}
let vapidKey = null;
let registration = null;
let recentAlerts = [];
let allRecentAlerts = []; // historial completo (7 días) para relacionar actualizaciones
let currentAlertId = null;
let currentWazeAlertPoint = null;
let wazeMapSelection = null;
let detailRequestVersion = 0;
const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent);
const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

function message(id, text) { el(id).textContent = text; }
function localDate(s) {
  if (!s || !Number.isFinite(Date.parse(s))) return "Fecha no disponible";
  return new Intl.DateTimeFormat("es-EC", {
    timeZone: "America/Guayaquil", dateStyle: "medium", timeStyle: "short", hourCycle: "h23"
  }).format(new Date(s)) + " (hora de Ecuador)";
}
function urlBase64ToArray(value) {
  const padded = (value + "=".repeat((4 - value.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}
// El plazo cubre tanto la conexión como la lectura JSON, sin reintentar POST.
async function apiFetch(path, options = {}) {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller && typeof setTimeout === "function"
    ? setTimeout(() => controller.abort(), 20000) : null;
  try {
    const response = await fetch(path, {...options, ...(controller ? {signal: controller.signal} : {})});
    let data;
    try { data = await response.json(); }
    catch (error) {
      if (controller?.signal.aborted) throw error;
      throw Error("El servidor devolvió una respuesta incompleta. Vuelve a intentarlo.");
    }
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw Error("Respuesta del servidor no válida.");
    return {ok: response.ok, status: response.status, json: async () => data};
  } catch (error) {
    if (controller?.signal.aborted)
      throw Error("La consulta tardó demasiado. Comprueba tu conexión y vuelve a intentarlo.");
    throw error;
  } finally { if (timer !== null) clearTimeout(timer); }
}
async function send(path, data, headers = {}) {
  const result = await apiFetch(path, {
    method: "POST",
    headers: {"content-type": "application/json", ...headers},
    body: JSON.stringify(data)
  });
  let parsed = {};
  try { parsed = await result.json(); } catch {}
  if (!result.ok) throw Error(parsed.error || "Error del servidor (" + result.status + ")");
  return parsed;
}
async function checkPhoneStatus() {
  const output=el("phoneStatus");
  if (!("Notification" in window) || !("serviceWorker" in navigator)) {
    output.textContent="Este navegador no admite Push. En iPhone abre la aplicación instalada desde la pantalla de inicio.";
    return;
  }
  if (isIos && !installed) {
    output.textContent="iPhone: para recibir alertas abre la aplicación desde el icono añadido a inicio, no desde Safari.";
    return;
  }
  if (Notification.permission!=="granted") {
    output.textContent="Notificaciones: permiso no concedido en este teléfono. Revísalo en Ajustes del iPhone.";
    return;
  }
  try {
    const registrationNow=registration || await navigator.serviceWorker.getRegistration?.("/");
    if(!registrationNow?.active){
      output.textContent="El registro de notificaciones aún se está preparando. Vuelve a comprobar el estado en unos segundos.";
      return;
    }
    const sub=await registrationNow.pushManager.getSubscription();
    if(!sub){
      output.textContent="⚠️ El teléfono no tiene una suscripción Push activa. Debe registrarse desde Activar notificaciones.";
      return;
    }
    const check=await send("/api/device/check",{subscription:sub.toJSON()});
    output.textContent=check.registered && check.enabled && check.pushServiceRejected
      ? "⚠️ El dispositivo conserva su registro, pero el servicio Push rechazó su última suscripción (HTTP "+
        (check.lastPushServiceStatus||"desconocido")+"). Solicita un nuevo código al administrador para renovarla."
      : check.enabled
      ? "✓ Este dispositivo tiene permiso y registro Push válido en el servidor. Comprueba también las notificaciones de Windows/Chrome o iOS y No molestar."
      : check.registered
        ? "⚠️ El registro existe, pero la invitación está desactivada. Consulta al administrador."
        : "⚠️ Existe una suscripción local, pero el servidor no la reconoce. Actívala con un código individual.";
  } catch(e){
    output.textContent="No se pudo comprobar el registro Push: "+e.message;
  }
}
// Diagnóstico LOCAL: comprueba si Windows, Chrome, Edge o iOS pueden mostrar
// notificaciones sin enviar Web Push y sin crear falsas alertas meteorológicas.
async function testLocalNotification(){
  const button=el("localNotificationTest");
  button.disabled=true;
  try{
    if(!("Notification" in window) || !("serviceWorker" in navigator))
      throw Error("Este navegador no admite notificaciones locales de la PWA.");
    let permission=Notification.permission;
    if(permission!=="granted")permission=await Notification.requestPermission();
    if(permission!=="granted")
      throw Error("Permiso rechazado. Habilita notificaciones para este sitio en el navegador y Windows.");
    const active=registration?.active ? registration :
      await navigator.serviceWorker.getRegistration?.("/");
    if(!active?.active || typeof active.showNotification!=="function")
      throw Error("El servicio de notificaciones no está activo. Recarga la aplicación.");
    await active.showNotification("🔔 PRUEBA LOCAL BCB-SD · NO ES EMERGENCIA",{
      body:"Prueba exclusiva de este dispositivo. No anuncia lluvia ni una emergencia.",
      icon:"/icon-192.png",tag:"bcbsd-prueba-local"
    });
    message("localNotificationStatus",
      "La solicitud local se aceptó. Comprueba si Windows o iOS la mostró y si sonó. "+
      "Si no apareció, revisa permisos del navegador, notificaciones del sistema y No molestar.");
  }catch(error){
    message("localNotificationStatus","No se pudo mostrar la prueba local: "+error.message);
  }finally{button.disabled=false;}
}

async function checkMonitorStatus(){
  const field=el("monitorStatus");
  field.dataset.state="checking";
  field.textContent="Consultando vigilancia automática…";
  try{
    const response=await apiFetch("/api/vigilancia/status",{cache:"no-store"});
    const d=await response.json();
    if(!response.ok || !d.ok)throw Error(d.error||"No disponible");
    if(!d.lastCheckedAt){
      el("tabHealth").dataset.health="warning";
      el("tabHealth").setAttribute("aria-label","Estado del sistema: sin ejecución confirmada");
      field.dataset.state="outdated";
      field.textContent="Sin ejecución autónoma confirmada. Cloudflare comprobará el estado al próximo horario programado.";
      message("healthExecution","Sin ejecución");
      message("healthSources","Sin verificación");
      message("healthDelivery","Sin información");
    } else {
      const complete = d.operational===true;
      const sensorsOK=d.sensorHealth===true ||
        (d.sensorHealth==null && d.sourcesVerified===true &&
         !(d.errors||[]).some(x=>!x.startsWith("Push ") && !x.startsWith("Error envío ")));
      el("tabHealth").dataset.health=complete?"ok":"warning";
      el("tabHealth").setAttribute("aria-label",complete
        ? "Estado del sistema: vigilancia verificada"
        : "Estado del sistema: requiere atención");
      field.dataset.state=d.stale?"outdated":complete?"recent":"warning";
      const heading=d.stale?"⚠️ VIGILANCIA DESACTUALIZADA":
        complete?"✅ VIGILANCIA VERIFICADA":
        sensorsOK?"⚠️ SENSORES VERIFICADOS · REVISAR ENTREGA PUSH":"⚠️ REVISIÓN INCOMPLETA";
      const dec=n=>Number(n).toFixed(1).replace(".",",");
      const ok=v=>v?"✅":"⚠️ sin validar";
      const rainState={alerta_candidata:"🔴 lluvia en evaluación para aviso",
        lluvia_bajo_umbral_notificacion:"🟢 bajo el umbral de aviso",
        sin_lluvia_instrumental:"⚪ sin lluvia registrada",
        episodio_ya_notificado:"🔔 episodio ya notificado"};
      const rows=[];
      const row=(icon,label,value,warn=false)=>rows.push({icon,label,value,warn});
      row("🕒","Última consulta",localDate(d.lastCheckedAt)+" · hace "+(d.minutesSinceCheck??"—")+" min",d.stale);
      row("📡","Estaciones",TOTAL_STATIONS+" vigiladas · 🚒 BCB-SD "+(d.stationsChecked??0)+"/5 · 📍 complementarias "+
        (d.complementaryStationsChecked??0)+"/3",(d.stationsChecked??0)<5||(d.complementaryStationsChecked??0)<3);
      row("🌊","Río Damas","SAT 2 "+ok(d.sat2Verified)+" · SAT 3 "+ok(d.sat3Verified),!d.sat2Verified||!d.sat3Verified);
      const allu=d.alluriquin;
      row("🌧️","X-6 Alluriquín",allu
        ?(typeof allu.hourlyRainMm==="number"?dec(allu.hourlyRainMm)+" mm en la última hora":"sin lectura válida")+
          (typeof allu.rainRateMmH==="number"&&allu.rainRateMmH>0?" · "+dec(allu.rainRateMmH)+" mm/h":"")+
          " · "+(rainState[allu.status]||allu.status||"sin clasificación")+
          (allu.observedAt?" · lectura "+localDate(allu.observedAt):"")
        :"sin diagnóstico del último corte",!allu);
      row("🔔","Último corte",(d.newCandidates??0)+" novedad"+((d.newCandidates??0)===1?"":"es")+" · "+
        (d.acceptedPush??0)+" notificaciones aceptadas"+
        ((d.failedPush??0)>0?" · "+d.failedPush+" rechazos":"")+
        ((d.unacceptedAlerts??0)>0?" · "+d.unacceptedAlerts+" alertas sin aceptación":""),
        (d.failedPush??0)>0||(d.unacceptedAlerts??0)>0);
      // Un minuto sin candidatos no borra el historial del fallo de ayer.
      const last=d.lastRainPush;
      const failedLast=d.lastFailedRainPush;
      if(last?.at && Number.isFinite(Date.parse(last.at)))
        row("📨","Último aviso de lluvia X-6",(last.acceptedByPushService>0
            ?last.acceptedByPushService+" teléfono(s) lo recibieron"
            :last.failed>0?last.failed+" intento(s) fallidos"
            :last.duplicate?"sin duplicar":"sin aceptación del proveedor")+" · "+localDate(last.at),
          !(last.acceptedByPushService>0)&&!last.duplicate);
      const unresolved=failedLast?.at && (!last?.at ||
        Date.parse(failedLast.at)>=Date.parse(last.at) ||
        !(last.acceptedByPushService>0));
      if(unresolved)row("⚠️","Fallo Push X-6","revisar el intento del "+localDate(failedLast.at)+" en los registros de Cloudflare",true);
      const unavailable=(d.availability?.sources||[]).filter(s=>s.state==="inactivo");
      if(unavailable.length)row("⚠️","Sin datos recientes",unavailable.map(s=>s.name).join("; ")+
        ". Aviso técnico; no confirma avería física.",true);
      if(d.errors?.length)row("🛠️","Detalle técnico",d.errors.join("; "),true);
      row("🏛️","Fuentes oficiales","INAMHI CAP: vigilancia automática independiente en Cloudflare cada 5 min, junto con los avisos de corto plazo y el boletín numerado publicado en Alertas Ecuador. SNGR: novedades territoriales y publicaciones revisadas cada 3 h en GitHub; estado de alertas (colores y declaratorias) no automatizado, consultar el portal oficial.");
      if(d.lastVerifiedAt)row("✅","Último corte completo",localDate(d.lastVerifiedAt));
      field.replaceChildren();
      const title=document.createElement("strong");
      title.className="health-heading";title.textContent=heading;
      const list=document.createElement("div");list.className="health-rows";
      for(const r of rows){
        const line=document.createElement("div");line.className="health-row"+(r.warn?" health-warn":"");
        const icon=document.createElement("span");icon.className="health-icon";icon.setAttribute("aria-hidden","true");icon.textContent=r.icon;
        const text=document.createElement("span");
        const label=document.createElement("b");label.textContent=r.label+": ";
        text.append(label,r.value);line.append(icon,text);list.append(line);
      }
      field.append(title,list);
      message("healthExecution",d.stale?"Atrasada":"Ejecutada");
      message("healthSources",TOTAL_STATIONS+" estaciones · BCB-SD "+(d.stationsChecked??0)+"/5 · complementarias "+(d.complementaryStationsChecked??0)+"/3 · SAT 2 "+(d.sat2Verified?"✓":"—")+" · SAT 3 "+(d.sat3Verified?"✓":"—"));
      message("healthDelivery",(d.acceptedPush??0)+" aceptadas en el último corte"+
        ((d.failedPush??0)>0?" · "+d.failedPush+" rechazos":"")+
        ((d.unacceptedAlerts??0)>0?" · "+d.unacceptedAlerts+" sin aceptación":"")+
        (last?.at?" · X-6 último: "+(last.acceptedByPushService||0)+" aceptadas":""));
    }
  } catch(e){
    el("tabHealth").dataset.health="error";
    el("tabHealth").setAttribute("aria-label","Estado del sistema: no se pudo consultar");
    field.dataset.state="error";
    field.textContent="No fue posible consultar el estado automático: "+e.message;
    message("healthExecution","No verificada");
    message("healthSources","No verificadas");
    message("healthDelivery","Sin información");
  }
}
async function checkOfficialStatus(){
  const bar=el("officialStatus"),target=el("officialStatusText");
  try{
    const response=await apiFetch("/api/official/status",{cache:"no-store"});
    const status=await response.json();
    if(!response.ok||!status.ok)throw Error("Estado oficial no disponible");
    if(!status.lastCheckedAt){
      bar.dataset.health="warning";
      target.textContent="La consulta oficial de Cloudflare aún no registra una ejecución.";
      return;
    }
    const age=status.ageMinutes??"—";
    const parts=[
      "Última consulta: "+localDate(status.lastCheckedAt)+" ("+age+" min)",
      "Canal: "+status.channel,
      "Documentos CAP: "+(status.documents??"—"),
      "Novedades detectadas: "+(status.candidates??"—")
    ];
    if(status.activeWarning?.title)parts.push((Date.parse(status.activeWarning.startsAt)>Date.now()?"Advertencia emitida, vigencia próxima: ":"Advertencia vigente: ")+status.activeWarning.title);
    if(status.errors?.length)parts.push("Problemas de consulta: "+status.errors.join("; "));
    parts.push("Una revisión sin novedades nuevas NO significa ausencia de advertencias vigentes. La fuente CAP no incluye necesariamente publicaciones exclusivas de redes sociales o PDF.");
    bar.dataset.health=status.stale||status.errors?.length?"warning":"ok";
    if(status.stale)parts.unshift("⚠️ Revisión oficial atrasada");
    target.textContent=parts.join(" · ");
  }catch{
    bar.dataset.health="warning";
    target.textContent="No se pudo comprobar la vigilancia oficial. Esto no significa que no existan advertencias.";
  }
}
async function checkAllStatus(){
  await Promise.allSettled([checkMonitorStatus(),checkPhoneStatus(),checkOfficialStatus()]);
}

async function setup() {
  void loadWeatherVisual();
  void loadRiverVisual();
  void loadPublicWeather();
  void loadInamhiRain();
  void checkMonitorStatus();
  void checkOfficialStatus();
  // Abrir alertas incluso si iOS no permite Push en el navegador.
  void loadRecentAlerts();
  const params = new URL(location.href).searchParams;
  const initialTab = ["cantonal","map","guide","health","settings"].includes(params.get("tab"))
    ? params.get("tab") : "alerts";
  if(initialTab==="map"){
    const lat=Number(params.get("lat")),lon=Number(params.get("lon"));
    if(params.has("lat")&&params.has("lon")&&validWazeMapPoint({lat,lon}))
      wazeMapSelection={lat,lon};
  }
  showTab(initialTab, false);
  if (initialTab === "cantonal") void loadCantonalReport();
  if (initialTab === "health") void checkAllStatus();
  const alertId = params.get("alert");
  if (alertId) await showDetail(alertId);
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    message("subscriptionStatus", isIos && !installed
      ? "Para recibir avisos, abre Vigilancia Santo Domingo desde su icono en la pantalla de inicio. Si ya registraste este iPhone, conserva ese registro."
      : "Este navegador no admite notificaciones Web Push.");
    el("activate").disabled = true;
    return;
  }
  if (!isIos || installed) el("installTip").hidden = true;
  try {
    const response = await apiFetch("/api/config", {cache: "no-store"});
    const config = await response.json();
    if (!response.ok) throw new Error(config.error || "Servicio sin configurar.");
    vapidKey = config.vapidPublicKey;
    registration = await navigator.serviceWorker.register("/sw.js", {scope:"/"});
    registration = await waitForPushService(registration);
    const existing = await registration.pushManager.getSubscription();
    if (existing) message("subscriptionStatus", "Existe una suscripción Push local. Comprobando si sigue registrada en el servidor…");
    el("unsubscribe").hidden = !existing;
    void checkPhoneStatus();
  } catch (error) {
    message("subscriptionStatus", "No se ha podido configurar: " + error.message);
  }
}

// Desplazar a la ficha seleccionada, NO al inicio del documento:
 // el panel de monitoreo se encuentra antes que la lista y la ficha.
function scrollToAlertDetail(id, version) {
  if (version !== detailRequestVersion || currentAlertId !== id ||
      el("detail").hidden || el("alertsPanel").hidden) return;
  el("detail").scrollIntoView({block: "start", behavior: "auto"});
}

function renderSelectedReport(report) {
  const container=el("selectedReportSections");
  container.replaceChildren();
  const sections=[
    ["advertencia","⚠️ Advertencia oficial vigente"],
    ["situacion","🌧️ Observaciones de estaciones y SAT"],
    ["tendencia","🌦️ Pronóstico y tendencia meteorológica"],
    ["sngr","🛡️ Información SNGR"],
    ["novedades","🚧 Novedades e incidentes"],
    ["fuentes","🔎 Fuentes"],
    ["operativa","📋 Recomendaciones operativas"]
  ];
  for(const [key,label] of sections){
    const section=document.createElement("section");
    section.className="enos-sec";section.dataset.section=key;
    const heading=document.createElement("h3"),text=document.createElement("p");
    heading.textContent=label;text.textContent=report[key]||"Sin información integrada en este corte.";
    section.append(heading,text);container.append(section);
  }
  // La pestaña Situación conserva la información completa, sin duplicarla aquí.
}

// Actualizaciones de un mismo evento: mismo tipo de aviso y mismo lugar,
// encadenadas con menos de 6 h entre una y otra (p. ej. SAT 2: ascenso leve →
// ascenso continuo → sin alerta). Se muestran en orden y se pueden abrir.
const EVENT_GAP_MS=6*3600000;
function eventFamily(a){
  // Un mismo sensor del río (nivel, sin datos, recuperación) es un solo evento.
  const sat=/SAT\s*([23])\b/.exec((a?.location||"")+" "+(a?.title||""));
  if(sat&&/^(?:ascenso_sat|monitoreo_)/.test(a?.category||""))return "sat"+sat[1];
  const cat=/^monitoreo_/.test(a?.category||"")?"monitoreo":a?.category||"";
  const place=String(a?.location||"").toLowerCase().replace(/[–·-]/g," ").replace(/\s+/g," ").trim();
  return cat+"|"+place;
}
function eventTimelineFor(id,list=allRecentAlerts){
  const target=list.find(a=>a.id===id);if(!target)return [];
  const family=eventFamily(target);
  const same=list.filter(a=>eventFamily(a)===family)
    .sort((a,b)=>Date.parse(a.publishedAt)-Date.parse(b.publishedAt));
  let chain=[],found=[];
  for(const a of same){
    if(chain.length&&Date.parse(a.publishedAt)-Date.parse(chain[chain.length-1].publishedAt)>EVENT_GAP_MS){
      if(chain.some(x=>x.id===id))found=chain;chain=[];
    }
    chain.push(a);
  }
  if(chain.some(x=>x.id===id))found=chain;
  return found.length>1?found:[];
}
async function renderEventTimeline(item,version){
  if(!allRecentAlerts.length)await loadRecentAlerts().catch(()=>{});
  if(version!==detailRequestVersion)return;
  const timeline=eventTimelineFor(item.id);
  document.getElementById("eventTimeline")?.remove?.();
  if(!timeline.length)return;
  const box=document.createElement("section");box.id="eventTimeline";box.className="event-timeline";
  const h=document.createElement("h3");h.textContent="🔗 Evolución de este evento · "+timeline.length+" avisos";
  const ol=document.createElement("ol");
  for(const a of timeline){
    const li=document.createElement("li");
    const when=document.createElement("small");when.textContent=localDate(a.publishedAt);
    if(a.id===item.id){li.className="current";const t=document.createElement("strong");t.textContent=a.title+" · aviso abierto";li.append(when,t);}
    else{const b=document.createElement("button");b.type="button";b.className="linklike";b.textContent=a.title;
      b.addEventListener("click",()=>openAlert(a.id));li.append(when,b);}
    ol.append(li);
  }
  box.append(h,ol);el("detail").append(box);
}
async function showDetail(id) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) return;
  // Al cambiar de alerta, mantener la lectura individual pero contraer el
  // panorama cantonal común, para no obligar a recorrer las 7 secciones.
  const requestVersion = ++detailRequestVersion;
  currentAlertId = id;
  updateRecentSelection();
  showTab("alerts", false);
  el("detail").hidden = false;
  document.getElementById("uvProtectionIllustration")?.remove?.();
  document.getElementById("rainWeatherSnapshot")?.remove?.();
  document.getElementById("forecastDailyDetail")?.remove?.();
  document.getElementById("approvedCommunicationImage")?.remove?.();
  document.getElementById("eventTimeline")?.remove?.();
  // La lectura debe abrirse directamente en el reporte. Esto también funciona
  // al tocar una notificación desde la pantalla bloqueada del iPhone.
  scrollToAlertDetail(id, requestVersion);
  // En WebKit, tras reabrir la PWA, la restauración de scroll puede ejecutarse
  // después del cambio de vista. Asegurar la posición en el siguiente cuadro.
  if (typeof window.requestAnimationFrame === "function")
    window.requestAnimationFrame(() => scrollToAlertDetail(id, requestVersion));
  // Restablecer el contenedor visible antes de cargar una alerta nueva.
  el("reportEnos").hidden = true;
  el("legacyAlert").hidden = false;
  el("alertRoadRow").hidden = true;
  el("alertImpactRow").hidden = true;
  el("alertProofRow").hidden = true;
  el("testBadge").hidden = true;
  el("alertSignal").hidden = true;
  el("wazeAlertMapAction").hidden=true;
  currentWazeAlertPoint=null;
  const previousDocLink=document.getElementById("prefecturaRoadDocumentLink");
  if(previousDocLink)previousDocLink.hidden=true;
  for(const field of ["alertBody","alertLocation","alertDate","alertSource","alertRecommendation",
    "alertRoadSection","alertImpact","alertProof"]) message(field, "");
  message("alertTitle", "Consultando detalle…");
  try {
    const res = await apiFetch("/api/alerts/" + encodeURIComponent(id), {cache:"no-store"});
    const json = fixNames(await res.json());
    if (requestVersion !== detailRequestVersion) return; // Evitar mostrar la alerta anterior si otra petición acabó después.
    if (!res.ok) throw Error(json.error || "No disponible");
    const item = json.alert;
    if (!item || item.id !== id) throw Error("El detalle no corresponde con la alerta seleccionada.");
    if(item.category==='reporte_hidrologico'&&item.hydroReport){
      const {hydroReportText}=await import('/hydro-report.js');
      if(requestVersion!==detailRequestVersion)return;
      item.body=hydroReportText(item.hydroReport);
      el('alertBody').style.whiteSpace='pre-line';
    }
    if(item.category==='pronostico_diario'&&item.dailyForecast){
      const {dailyForecastTemplate,dailyRainRecommendation}=await import('/daily-forecast-template.js');
      if(requestVersion!==detailRequestVersion)return;
      item.body=dailyForecastTemplate(item.dailyForecast);
      const additional=dailyRainRecommendation(item.dailyForecast);
      if(additional)item.recommendation=[item.recommendation,additional].filter(Boolean).join('\n\n');
      el('alertBody').style.whiteSpace='pre-line';
      el('alertRecommendation').style.whiteSpace='pre-line';
    }
    if(item.category==='lluvia'&&item.rainReport){
      const {rainReportText}=await import('/rain-report.js');
      if(requestVersion!==detailRequestVersion)return;
      item.body=rainReportText(item.rainReport);
      el('alertBody').style.whiteSpace='pre-line';
    }
    if(String(item.source||"").startsWith("Waze App")&&validWazeMapPoint(item.wazePoint)){
      currentWazeAlertPoint={lat:item.wazePoint.lat,lon:item.wazePoint.lon};
      el("wazeAlertMapAction").hidden=false;
    }
    appendApprovedCommunication(el("legacyAlert"),item,true);
    el("testBadge").hidden = !item.test;
    // INAMHI textual: no incrustar capturas del mapa ni depender de Github.
    // Conservar todo el mensaje y, si existe, el desglose estructurado de
    // cuatro franjas: son PREVISIONES, no mediciones ni alertas de inundación.
    if(item.category==="actualizacion_pronostico"){
      const f=item.dailyForecast;
      const card=document.createElement("section");
      card.id="forecastDailyDetail";
      card.style.cssText="margin:16px 0;border:1px solid #d8cee7;border-radius:14px;padding:12px;background:#fff";
      if(f&&Array.isArray(f.periods)&&f.periods.length===4){
        const heading=document.createElement("h3");
        heading.textContent="🌦️ Pronóstico INAMHI por franjas · "+f.date;
        card.append(heading);
        for(const period of f.periods){
          const line=document.createElement("p");
          line.style.margin="6px 0";
          line.textContent=String(period.name||"Período")+": "+String(period.condition||"Condición no disponible");
          card.append(line);
        }
      }else{
        const note=document.createElement("p");
        note.textContent="Consulta el mensaje textual y su fuente oficial. No se añaden condiciones meteorológicas no verificadas.";
        card.append(note);
      }
      const source=document.createElement("a");
      source.href="https://servicios.inamhi.gob.ec/pronostico/";
      source.target="_blank";source.rel="noopener noreferrer";
      source.textContent="Fuente oficial: INAMHI ↗";
      card.append(source);
      el("detail").append(card);
    }
    if(item.category==="lluvia"&&item.weatherSnapshot){
      const snapshot=item.weatherSnapshot;
      const card=document.createElement("section");card.id="rainWeatherSnapshot";
      card.style.margin="16px 0";card.style.padding="14px";card.style.border="1px solid #d8cee7";card.style.borderRadius="12px";
      const heading=document.createElement("h3");heading.textContent="Datos de la estación que originó el aviso";
      const time=document.createElement("p");time.className="small";time.textContent="Lectura: "+localDate(snapshot.observedAt);
      const lines=document.createElement("p");lines.style.whiteSpace="pre-line";
      const number=(v,d)=>typeof v==="number"&&Number.isFinite(v)?new Intl.NumberFormat("es-EC",{
        minimumFractionDigits:d,maximumFractionDigits:d}).format(v):null;
      lines.textContent=[
        ["Temperatura",snapshot.temperature,"°C",1],["Humedad",snapshot.humidity,"%",0],
        ["Lluvia hora",snapshot.hourlyRain,"mm/h",1],["Lluvia diaria",snapshot.dailyRain,"mm",1],
        ["Viento",snapshot.windSpeed,"km/h",1],["Ráfaga",snapshot.windGust,"km/h",1],["Presión",snapshot.pressure,"hPa",1]
      ].map(([label,value,unit,d])=>label+": "+(number(value,d)===null?"No disponible":number(value,d)+" "+unit)).join("\n");
      const note=document.createElement("p");note.className="small";
      note.textContent="Valores de la misma lectura de la estación. Lluvia hora expresa el promedio de la última hora; no es una tasa instantánea. Un campo ausente no se sustituye por cero.";
      card.append(heading,time,lines,note);el("detail").append(card);
    }
    if(["radiacion_uv","pronostico_uv"].includes(item.category)){
      const figure=document.createElement("figure");
      figure.id="uvProtectionIllustration";figure.style.margin="16px 0";
      const image=document.createElement("img");
      image.src="/uv-proteccion.png";image.alt="Guía ilustrada de protección frente a radiación UV";
      image.style.width="100%";image.style.maxWidth="542px";image.style.height="auto";
      const caption=document.createElement("figcaption");
      caption.className="small";caption.textContent="Guía de referencia facilitada por el administrador. Los rangos regionales y minutos de la imagen no representan una medición actual ni un tiempo seguro universal. El valor y la fecha de este aviso constan en su texto.";
      figure.append(image,caption);el("detail").append(figure);
    }
    const report = item.report && !item.test ? item.report : null;
    el("reportEnos").hidden = !report;
    el("legacyAlert").hidden = Boolean(report);
    if (report) {
      renderSelectedReport(report);
      const levelNames = {
        leve:"Lluvia leve · >0 y <11 mm", moderada:"Lluvia moderada · ≥11 y <20 mm",
        fuerte:"Lluvia fuerte · ≥20 y <42 mm", muy_fuerte:"Lluvia muy fuerte · ≥42 y <70 mm",
        extrema:"Lluvia extrema · ≥70 mm", alto:"Radiación UV alta",
        muy_alto:"Radiación UV muy alta", extremo:"Radiación UV extrema",
        viento_aviso:"🟡🌬️ Viento · Aviso preventivo",viento_precaucion:"🟠🌬️ Viento · Precaución",
        viento_peligro:"🔴🌬️ Viento · Atención alta",viento_extremo:"🚨🔴🌬️ Viento · Peligro elevado",
        rio_normal:"⚪🌊 SIN ALERTA · Nivel habitual",rio_aviso:"🟡🌊 ALERTA AMARILLA · Vigilancia del río",
        rio_advertencia:"🟠🌊 ALERTA NARANJA · Ascenso significativo",rio_roja:"🔴🌊 ALERTA ROJA · Alistamiento comunitario",
        rio_alerta:"🔴🚨🌊 CRECIENTE EXTREMA · Evacuación inminente",
        umbral_superado:"Nivel del río · umbral superado", nuevo:"Boletín oficial · nuevo",
        actualizado:"Boletín oficial · actualizado", prorrogado:"Boletín oficial · prorrogado",
        finalizado:"Boletín oficial · finalizado", incidente:"Incidente verificado"
      };
      const levelBadge = el("enosSelectedLevel");
      const label = item.dailyReport ? "Reporte meteorológico diario BCB-SD" : item.category === "reporte_hidrologico" ? "Reporte hidrológico · INAMHI Hydroviewer" : item.category === "actualizacion_pronostico" ? "Actualización de pronóstico" : item.category === "otro_incidente" ?
        (item.level === "actualizado" ? "Actualización de incidente" : "Reporte de novedad") : levelNames[item.level] ||
        (item.category === "alerta_oficial" ? "Advertencia oficial" :
         item.category === "ascenso_sat" ? "Vigilancia del río" :
         item.category === "lluvia" ? "Precipitación observada" : "Aviso verificado");
      levelBadge.hidden = false;
      levelBadge.dataset.level = item.level || "general";
      levelBadge.textContent = label;
      message("enosDate", "Fecha del reporte: " + localDate(report.generatedAt));
      message("enosSelectedTitle", item.title);
      message("enosSelectedBody", item.body);
      message("enosSelectedInfo", "Sector: " + (item.location || "No especificado") +
        " · Lectura: " + localDate(item.observedAt) +
        " · Fuente: " + (item.source || "No especificada"));
      // Cada aviso muestra también su recomendación (qué hacer).
      let advice=document.getElementById("enosSelectedAdvice");
      if(!advice){advice=document.createElement("p");advice.id="enosSelectedAdvice";advice.className="enos-advice";
        el("enosSelected").append(advice);}
      advice.textContent=item.recommendation?"✅ Recomendación: "+item.recommendation:"";
      advice.hidden=!item.recommendation;
      updateRecentSelection();
      void renderEventTimeline(item,requestVersion);
      // El panorama cantonal pertenece exclusivamente a su propia pestaña.
      return;
    }
    const levelNames = {
      leve:"Lluvia leve · Informativo",moderada:"Lluvia moderada · Informativo",
      fuerte:"Lluvia fuerte · Precaución",muy_fuerte:"Lluvia muy fuerte · Atención alta",
      inactivo:"Monitoreo · Sin datos recientes",recuperado:"Monitoreo · Datos recuperados",
      extrema:"Lluvia extrema · Prioritario",alto:"UV alto · Desde 7",
      muy_alto:"UV muy alto · Protección reforzada",extremo:"UV extremo · Evitar exposición",
      viento_aviso:"🟡🌬️ Viento · Aviso preventivo",viento_precaucion:"🟠🌬️ Viento · Precaución",
        viento_peligro:"🔴🌬️ Viento · Atención alta",viento_extremo:"🚨🔴🌬️ Viento · Peligro elevado",
        rio_normal:"⚪🌊 SIN ALERTA · Nivel habitual",rio_aviso:"🟡🌊 ALERTA AMARILLA · Vigilancia del río",
        rio_advertencia:"🟠🌊 ALERTA NARANJA · Ascenso significativo",rio_roja:"🔴🌊 ALERTA ROJA · Alistamiento comunitario",
        rio_alerta:"🔴🚨🌊 CRECIENTE EXTREMA · Evacuación inminente",
        umbral_superado:"SAT · Umbral de nivel alcanzado",
      nuevo:"Nuevo aviso oficial",actualizado:"Actualización oficial",
      prorrogado:"Vigencia prorrogada",finalizado:"Aviso finalizado",
      incidente:"Incidente verificado"
    };
    const level = item.test ? null : item.level;
    const signal = el("alertSignal");
    signal.hidden = !level;
    if (level) {
      signal.dataset.level = level;
      message("alertSignalName", item.category === "reporte_hidrologico" ? "Reporte hidrológico · INAMHI Hydroviewer" : item.category === "actualizacion_pronostico" ? "Actualización de pronóstico" : item.category === "otro_incidente" ?
        (level === "actualizado" ? "Actualización de incidente" : "Reporte de novedad") : levelNames[level] || "Novedad verificada");
      message("alertSignalNote", item.category === "alerta_oficial"
        ? "Comunicado de la entidad emisora; respeta su vigencia."
        : item.category === "monitoreo_inactivo" ? "Aviso técnico de falta de datos recientes en la fuente; no confirma una avería física ni una emergencia."
        : item.category === "monitoreo_recuperado" ? "La fuente volvió a entregar datos recientes, confirmados en dos comprobaciones."
        : item.category === "viento" ? "Aviso por velocidad del viento desde 39 km/h; nuevos avisos al ascender de categoría durante el episodio. Las ráfagas son informativas. No extrapolar a toda la parroquia. No confirma daños ni una declaratoria oficial de alerta."
        : item.category === "pronostico_uv" ? "Índice UV previsto por INAMHI para la fecha indicada; no es una medición actual. La hora corresponde a la consulta del pronóstico."
        : item.category === "reporte_hidrologico" ? "Pronóstico oficial INAMHI por sector (alertas por inundación, FFGS y lluvia satelital); no confirma inundación observada. No modifica la escala del SAT."
        : item.category === "actualizacion_pronostico" ? "Pronóstico atribuido a su fuente; no representa lluvia observada ni prorroga una advertencia."
        : item.category === "otro_incidente" ? "Reporte según la fuente y fecha indicadas; el estado actual puede requerir comprobación."
        : "Clasificación preventiva según la fuente indicada.");
    }
    message("alertTitle", item.title);
    if(["reporte_hidrologico","pronostico_diario"].includes(item.category))el("alertBody").style.whiteSpace="pre-line";
    message("alertBody", item.body);
    message("alertLocation", item.location);
    message("alertDate", localDate(item.observedAt));
    message("alertSource", item.source);
    if(["actualizacion_pronostico","pronostico_diario"].includes(item.category)){
      const link=document.createElement("a");
      link.href="https://servicios.inamhi.gob.ec/pronostico/";
      link.target="_blank";link.rel="noopener noreferrer";
      link.textContent="🌦️ Abrir lámina gráfica oficial INAMHI ↗";
      el("alertSource").replaceChildren(link);
    }
    message("alertRecommendation", item.recommendation);
    if(item.title.includes("ALÓAG–SANTO DOMINGO") &&
       (item.source==="GAD Provincial Santo Domingo de los Tsáchilas — comunicado gráfico facilitado a BCB-SD" ||
        item.source==="GAD Provincial Santo Domingo de los Tsáchilas — comunicado gráfico recibido por BCB-SD")){
      const reopened=item.title.includes("VÍA HABILITADA");
      let doc=document.getElementById("prefecturaRoadDocumentLink");
      if(!doc){
        doc=document.createElement("a");
        doc.id="prefecturaRoadDocumentLink";
        doc.target="_blank";doc.rel="noopener noreferrer";
        doc.style.display="inline-block";doc.style.margin="12px 0";
        el("legacyAlert").append(doc);
      }
      doc.href=reopened?
        "/comunicados/aloag-habilitada-20261013.html":
        "/comunicados/aloag-km91-20261013.html";
      doc.textContent=reopened?"✅ Leer aviso de habilitación de la Prefectura ↗":
        "📄 Leer comunicado de cierre anterior de la Prefectura ↗";
      doc.hidden=false;
    }
    if (item.roadSection) {
      el("alertRoadRow").hidden = false;
      message("alertRoadSection", item.roadSection);
    }
    if (item.impact) {
      el("alertImpactRow").hidden = false;
      const impactNames = {
        cierre_total: "Cierre total", cierre_parcial: "Cierre parcial",
        paso_controlado: "Paso controlado", interrupcion: "Interrupción",
        riesgo_estructural: "Riesgo estructural", otro_impacto: "Otra afectación"
      };
      message("alertImpact", (impactNames[item.impact] || item.impact) +
        (item.status === "restablecido" ? " · Restablecido" : " · Activo"));
    }
    if (item.verificationReference) {
      el("alertProofRow").hidden = false;
      message("alertProof", item.verificationReference);
    }
    void renderEventTimeline(item,requestVersion);
  } catch (error) {
    if (requestVersion !== detailRequestVersion) return;
    document.getElementById("uvProtectionIllustration")?.remove?.();
  document.getElementById("rainWeatherSnapshot")?.remove?.();
  document.getElementById("forecastDailyDetail")?.remove?.();
  document.getElementById("approvedCommunicationImage")?.remove?.();
    el("reportEnos").hidden = true;
    el("legacyAlert").hidden = false;
    message("alertTitle", "No se pudo abrir esta alerta");
    message("alertBody", "Aviso seleccionado: " + id + ". " + error.message +
      " Puedes volver a elegirlo en Últimas alertas recibidas.");
  }
}
function setReportExpanded() {
  // Situación es la única vista de información completa; siempre visible.
  el("enosSections").hidden=false;
}
function minimizeOrExpandReport(){
  // Compatibilidad con versiones anteriores de la PWA sin plegar la Situación.
  setReportExpanded();
}

// Solo Waze Live Map oficial. Coordenadas del evento publicadas por el monitor,
 // nunca posición inventada ni exposición del feed privado Waze for Cities.
const WAZE_HOME={lat:-0.253,lon:-79.175};
function validWazeMapPoint(p){
  return Boolean(p&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&
    p.lat>=-0.8&&p.lat<=0.3&&p.lon>=-79.8&&p.lon<=-78.8);
}
function renderWazeMap(){
  if(el("mapPanel").hidden)return;
  const point=validWazeMapPoint(wazeMapSelection)?wazeMapSelection:WAZE_HOME;
  const pinpoint=validWazeMapPoint(wazeMapSelection);
  const query=new URLSearchParams({lat:String(point.lat),lon:String(point.lon),
    zoom:pinpoint?"15":"12",...(pinpoint?{pin:"1"}:{})});
  const frameUrl="https://embed.waze.com/es/iframe?"+query.toString();
  const frame=el("wazeMapFrame");
  if(frame.dataset.currentUrl!==frameUrl){
    frame.dataset.currentUrl=frameUrl;
    frame.src=frameUrl; // Se carga únicamente al abrir Mapa, no en inicio.
  }
  el("wazeMapLocation").textContent=pinpoint?
    "📍 Punto del reporte Waze: "+point.lat.toFixed(5)+", "+point.lon.toFixed(5)+
    ". La marca señala el lugar reportado, no confirma que el incidente siga activo.":
    "Mapa oficial en vivo de Waze · Santo Domingo y alrededores.";
  el("wazeMapStatus").textContent="Si el mapa no aparece en tu dispositivo, pulsa «Abrir en Waze».";
  const deepLink=new URL("https://www.waze.com/ul");
  deepLink.searchParams.set("ll",point.lat+","+point.lon);
  deepLink.searchParams.set("z",pinpoint?"8":"10");
  deepLink.searchParams.set("utm_source","bcbsd");
  el("openWazeMap").href=deepLink.href;
  el("openWazeMap").textContent=pinpoint?
    "↗ Abrir este lugar en Waze":"↗ Abrir mapa completo en Waze";
}
function openReportedWazePlace(){
  if(!validWazeMapPoint(currentWazeAlertPoint))return;
  wazeMapSelection={...currentWazeAlertPoint};
  showTab("map");
}

function showTab(name, updateUrl = true) {
  const selected=["alerts","cantonal","map","guide","health","settings"].includes(name)?name:"alerts";
  const tabs=[
    {name:"alerts",tab:"tabAlerts",panel:"alertsPanel"},
    {name:"cantonal",tab:"tabCantonal",panel:"cantonalPanel"},
    {name:"map",tab:"tabMap",panel:"mapPanel"},
    {name:"guide",tab:"tabGuide",panel:"guidePanel"},
    {name:"health",tab:"tabHealth",panel:"healthPanel"},
    {name:"settings",tab:"tabSettings",panel:"settingsPanel"}
  ];
  for(const t of tabs) {
    const active=t.name===selected;
    el(t.panel).hidden=!active;
    el(t.tab).setAttribute("aria-selected",String(active));
    el(t.tab).setAttribute("tabindex",active?"0":"-1");
  }
  if(selected==="map")renderWazeMap();
  // Estadísticas secundarias: consultar al abrir Estados, nunca en el arranque.
  if(selected==="cantonal")void loadDashboardHistory().catch(()=>{});
  if(updateUrl){
    const url=new URL(location.href);
    url.searchParams.delete("tab");
    url.searchParams.delete("lat");
    url.searchParams.delete("lon");
    if(selected==="map"&&validWazeMapPoint(wazeMapSelection)){
      url.searchParams.set("lat",wazeMapSelection.lat.toFixed(6));
      url.searchParams.set("lon",wazeMapSelection.lon.toFixed(6));
    }
    if(selected==="alerts"){
      if(el("detail").hidden || !currentAlertId) url.searchParams.delete("alert");
      else url.searchParams.set("alert",currentAlertId);
    }else{
      url.searchParams.delete("alert");
      url.searchParams.set("tab",selected);
    }
    history.replaceState(null,"",url.pathname+url.search+url.hash);
    if(selected==="cantonal") void loadCantonalReport();
    if(selected==="health") void checkAllStatus();
    el(tabs.find(t=>t.name===selected).panel)
      .scrollIntoView({behavior:"smooth",block:"start"});
  }
}

// Iconografía del último corte de las estaciones BCB-SD.
 // No clasifica nubosidad, despeje, tormentas eléctricas o pronóstico: no
 // están acreditados por una lectura de lluvia horaria.
// Encabezado meteorológico del BCB-SD basado exclusivamente en cinco estaciones.
const WEATHER_STATIONS=["ambient-1","ambient-2","ambient-3","ambient-5","ambient-6"];
function rainClass(mm){
  return mm>=70?"extrema":mm>=42?"muy-fuerte":mm>=20?"fuerte":
    mm>=11?"moderada":mm>0?"leve":"none";
}
function hourInEcuador(iso){
  const date=new Date(iso);
  if(!Number.isFinite(date.getTime()))return null;
  const value=new Intl.DateTimeFormat("en-GB",{
    timeZone:"America/Guayaquil",hour:"2-digit",hourCycle:"h23"
  }).format(date);
  const hour=Number(value);
  return Number.isInteger(hour)?hour:null;
}
// Mostrar el lugar REAL comunicado por la estación, nunca inventar el sector.
// Nombre oficial completo en todo texto mostrado, incluso en avisos ya guardados.
const fixNamesText=s=>s.replace(/\bSanta\s+del\s+Toachi\b/gi,"Santa María del Toachi");
function fixNames(v){
  if(typeof v==="string")return fixNamesText(v);
  if(Array.isArray(v))return v.map(fixNames);
  if(v&&typeof v==="object"){const o={};for(const k of Object.keys(v))o[k]=fixNames(v[k]);return o;}
  return v;
}
function weatherStationPlace(station){
  // Corrige nombres incompletos de la fuente (p. ej. «Santa del Toachi»).
  const name=typeof station?.name==="string"?station.name.trim().replace(/\bSanta\s+del\s+Toachi\b/gi,"Santa María del Toachi")
    .replace(/^estaci[oó]n meteorol[oó]gica de monitoreo territorial\s*/i,"")
    .replace(/^estaci[oó]n meteorol[oó]gica(?: de)?\s*/i,"")
    :"";
  const location=typeof station?.location==="string"?station.location.trim():"";
  const generic=/^(?:santo domingo(?: de los ts[aá]chilas)?(?:,? ecuador)?|ecuador|estaci[oó]n\s*(?:meteo(?:rol[oó]gica)?)?)$/i;
  // Una estación llamada «Santa María del Toachi» se identifica aunque
  // su campo location diga solamente «Santo Domingo».
  const relevantLocation=location && !generic.test(location) &&
    !/^[-–—]+$/.test(location) && location.length<=100;
  const place=relevantLocation?location:
    name && !generic.test(name)?name:
    location || name || station.id;
  return place.length>100?place.slice(0,99)+"…":place;
}
const PUBLIC_HEADER_STATIONS=["public-garita5","public-santaclara4","public-concordia"];
// Total vigilado: 5 BCB-SD + 3 complementarias.
const TOTAL_STATIONS=5+3;
let headerNativeData=null,headerPublicData=null;
function combinedWeatherHeader(nativeData,publicData,now=Date.now()){
 const recent=(stamp,limit)=>{const age=now-Date.parse(stamp);return typeof stamp==="string"&&/(?:Z|[+-]\d{2}:\d{2})$/.test(stamp)&&Number.isFinite(age)&&age>=-5*60000&&age<=limit;};
 const stations=[];
 if(nativeData?.stale!==true&&recent(nativeData?.report?.generatedAt,12*60000))
  for(const s of nativeData.report.stations||[])
   if(WEATHER_STATIONS.includes(s?.id)&&recent(s.observedAt,30*60000))stations.push(s);
 if(publicData?.ok===true&&recent(publicData.checkedAt,12*60000))
  for(const s of publicData.stations||[])
   if(PUBLIC_HEADER_STATIONS.includes(s?.id)&&s.stale===false&&recent(s.observedAt,30*60000))
    stations.push({id:s.id,name:s.name,location:s.location,observedAt:s.observedAt,hourlyRainMm:s.hourlyRain,rainRateMmH:s.rainRate,dailyRainMm:s.dailyRain,dailyRainTimezone:s.dailyRainTimezone});
 return {ok:true,stale:false,ageMinutes:0,expectedStationCount:TOTAL_STATIONS,report:{generatedAt:new Date(now).toISOString(),stations}};
}
function renderDailyRainMetric(){
  const stations=combinedWeatherHeader(headerNativeData,headerPublicData).report.stations;
  const recognized=stations.filter(s=>WEATHER_STATIONS.includes(s.id)||PUBLIC_HEADER_STATIONS.includes(s.id));
  const bcb=recognized.filter(s=>WEATHER_STATIONS.includes(s.id)).length;
  const complementary=recognized.filter(s=>PUBLIC_HEADER_STATIONS.includes(s.id)).length;
  message("cantonalStationStatus",(bcb+complementary)+" / "+TOTAL_STATIONS);
  message("cantonalBcbStationCount","Estaciones BCB-SD validadas en el corte: "+bcb+"/5");
  message("cantonalComplementaryCount","Estaciones complementarias validadas en el corte: "+complementary+"/"+PUBLIC_HEADER_STATIONS.length);
  const daily=recognized.filter(s=>typeof s.dailyRainMm==="number"&&Number.isFinite(s.dailyRainMm)&&s.dailyRainMm>=0&&s.dailyRainMm<=5000)
    .sort((a,b)=>b.dailyRainMm-a.dailyRainMm);
  const highest=daily[0]||null;
  const fmt=n=>new Intl.NumberFormat("es-EC",{minimumFractionDigits:1,maximumFractionDigits:1}).format(n);
  message("cantonalMaxRain",highest?fmt(highest.dailyRainMm)+" mm":"—");
  message("cantonalRainKind",highest?"Estación: "+weatherStationPlace(highest)+" · "+(WEATHER_STATIONS.includes(highest.id)?"BCB-SD":"Complementaria"):"Sin acumulados diarios vigentes en las "+TOTAL_STATIONS+" estaciones");
  message("cantonalRainPeriod",highest?(highest.dailyRainTimezone==="America/Guayaquil"?
    "Acumulado del día en Ecuador · "+localDate(highest.observedAt):
    "Acumulado diario según la estación (verificar hora de reinicio) · "+localDate(highest.observedAt)):
    "No se sustituye el dato diario por lluvia de la última hora.");
  el("maxRainMetric").dataset.level=highest?"con-datos":"sin-lectura";
}
let headerInamhiRainData=null;
function updateCombinedWeatherHeader(){
  renderWeatherHeader(combinedWeatherHeader(headerNativeData,headerPublicData));
  renderDailyRainMetric();
}
function renderWeatherHeader(data){
  const expectedCount=data?.expectedStationCount===TOTAL_STATIONS?TOTAL_STATIONS:5;
  const allowedIds=expectedCount===TOTAL_STATIONS?[...WEATHER_STATIONS,...PUBLIC_HEADER_STATIONS]:WEATHER_STATIONS;
  const header=el("mainHeader");
  const report=data?.report;
  const valid=!!report && Array.isArray(report.stations);
  const age=Number(data?.ageMinutes);
  const old=valid && (data.stale===true||!Number.isFinite(age)||age>75);
  const ids=new Set();
  const readings=[];
  if(valid)for(const x of report.stations) {
    if(!x || !allowedIds.includes(x.id) || ids.has(x.id) ||
       typeof x.hourlyRainMm!=="number" ||
       !Number.isFinite(x.hourlyRainMm) || x.hourlyRainMm<0 ||
       x.hourlyRainMm>1000 ||
       typeof x.observedAt!=="string" ||
       !Number.isFinite(Date.parse(x.observedAt))) continue;
    ids.add(x.id);
    // rainRateMmH es opcional; validamos que no sea texto ni una medición imposible.
    if(x.rainRateMmH!=null &&
       (typeof x.rainRateMmH!=="number" || !Number.isFinite(x.rainRateMmH) ||
        x.rainRateMmH<0 || x.rainRateMmH>1000)) continue;
    readings.push(x);
  }
  if(expectedCount===TOTAL_STATIONS){
    const bcb=readings.filter(s=>WEATHER_STATIONS.includes(s.id)).length;
    const complementary=readings.filter(s=>PUBLIC_HEADER_STATIONS.includes(s.id)).length;
    // renderDailyRainMetric actualiza las dos etiquetas y su total.
  }
  const validTime=typeof report?.generatedAt==="string" &&
    Number.isFinite(Date.parse(report.generatedAt));
  const hour=hourInEcuador(validTime?report.generatedAt:new Date().toISOString());
  header.dataset.daypart=(hour!==null && (hour>=18||hour<6))?"night":"day";
  header.dataset.rainlevel="none";
  const number=new Intl.NumberFormat("es-EC",{maximumFractionDigits:1,
    minimumFractionDigits:1});
  const timestamp=validTime?new Intl.DateTimeFormat("es-EC",{
    timeZone:"America/Guayaquil",hour:"2-digit",minute:"2-digit",hourCycle:"h23"
  }).format(new Date(report.generatedAt)):"—";
  const count=readings.length;
  const signal=x=>Math.max(x.hourlyRainMm,x.rainRateMmH??0);
  const rainy=readings.filter(x=>signal(x)>0)
    .sort((a,b)=>signal(b)-signal(a));
  const max=rainy.length?signal(rainy[0]):0;
  const shortName=st=>{const parts=weatherStationPlace(st).split(" · ")
    .filter(t=>!/estaci[oó]n p[uú]blica complementaria|referencia regional/i.test(t));
    const useful=parts.filter(t=>!/-\s*BCBSD\s*$/i.test(t)||parts.length===1);
    return (useful[useful.length-1]||parts[0]||"").replace(/^estaci[oó]n\s+/i,"")
      .replace(/^X-\d+\s+/i,"").replace(/\s*-\s*BCBSD\s*$/i,"").trim();};
  // Estaciones fuera del cantón Santo Domingo: se identifican para no
  // confundirlas con lluvia dentro del cantón.
  const EXTERNAL={"public-concordia":"ref. San Jacinto del Búa"};
  const shortTag=st=>{const n=shortName(st);return n+(EXTERNAL[st?.id]&&!n.includes("("+EXTERNAL[st.id]+")")?" ("+EXTERNAL[st.id]+")":"");};
  let icon="☁️",label="Consultando estaciones",detail="Sin observación reciente confirmada";
  if(!valid || !count){
    header.dataset.weather="unknown";
    label="Sin lecturas meteorológicas recientes";
    detail="Sin datos actuales · no se infieren condiciones";
  }else if(old){
    header.dataset.weather="stale";
    icon="⏱️";
    label="Lecturas anteriores · "+count+"/"+expectedCount+" estaciones";
    detail="No describe las condiciones actuales";
  }else if(rainy.length){
    header.dataset.weather="rain";
    const rank=rainClass(max);
    header.dataset.rainlevel=rank;
    icon="🌧️";
    // Lectura en tiempo real: intensidad actual, cuántas estaciones registran
    // lluvia y el valor de cada una en la última hora (mayor a menor).
    const intensity={leve:"débil",moderada:"moderada",fuerte:"fuerte","muy-fuerte":"muy fuerte",extrema:"extrema"}[rank]||"registrada";
    label="Lluvia "+intensity+" ahora · "+rainy.length+(rainy.length===1?" estación":" estaciones");
    // Todas las estaciones con lluvia, con mm/h tras cada lectura individual.
    const shown=rainy.map(st=>shortTag(st)+"\u00a0"+number.format(st.hourlyRainMm)+"\u00a0mm/h");
    detail=shown.join(" · ")+
      (typeof rainy[0].rainRateMmH==="number"?" · tasa máx. "+number.format(rainy[0].rainRateMmH)+" mm/h":"");
    el("heroWeatherTime").title=detail;
  }else if(count===expectedCount){
    header.dataset.weather="dry";
    icon=header.dataset.daypart==="night"?"🌙":"🌤️";
    label="Sin lluvia registrada · "+count+"/"+expectedCount+" estaciones";
    detail="No confirma cielo despejado";
  }else{
    header.dataset.weather="unknown";
    icon="☁️";
    label="Sin lluvia en "+count+"/"+expectedCount+" estaciones consultadas";
    detail="Lecturas parciales · No representa todo el cantón";
  }
  const clock=iso=>new Intl.DateTimeFormat("es-EC",{
    timeZone:"America/Guayaquil",hour:"2-digit",minute:"2-digit",hourCycle:"h23"
  }).format(new Date(iso));
  // Fecha de la medición más reciente en formato Ecuador: «26 oct 2026».
  const measureDay=ms=>{const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Guayaquil",
    year:"numeric",month:"numeric",day:"numeric"}).formatToParts(new Date(ms)).map(x=>[x.type,x.value]));
    return Number(p.day)+" "+["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"][Number(p.month)-1]+" "+p.year;};
  const measured=readings.map(x=>Date.parse(x.observedAt)).sort((a,b)=>a-b);
  const first=measured[0],last=measured[measured.length-1];
  const measuredLabel=first===undefined?"sin mediciones vigentes":
    (first===last?"medición ":"mediciones ")+measureDay(last)+" · "+clock(last);
  const ageLabel=Number.isFinite(age) && validTime ?
    "consulta "+timestamp+" (hace "+Math.max(0,Math.floor(age))+" min)" :
    "hora de consulta no disponible";
  const sensorAge=Number.isFinite(age) && validTime && last!==undefined ?
    " · última medición hace "+Math.max(0,Math.floor(age+(Date.parse(report.generatedAt)-last)/60000))+" min" : "";
  message("heroWeatherFreshness",(!old&&first!==undefined?"En vivo · ":"")+measuredLabel+" · Ecuador"+(old?" · Desactualizado":""));
  el("heroWeatherFreshness").title=ageLabel+" · "+measuredLabel+sensorAge+" · hora Ecuador";
  const sky=updateSky(header,{rainy:header.dataset.weather==="rain",rainLevel:header.dataset.rainlevel});
  // Sin lluvia: icono y nota según el cielo MEDIDO (radiación solar), no supuesto.
  if(sky&&sky.measured&&(header.dataset.weather==="dry"||header.dataset.weather==="unknown")){
    icon={sol:"☀️",parcial:"🌤️",nublado:"☁️",despejando:"🌤️",alba:"🌤️",noche:"🌙"}[sky.state]||icon;
    const note={sol:"Sol radiante según radiación solar medida",parcial:"Sol entre nubes según radiación solar medida",
      nublado:"Cielo nublado según radiación solar medida",despejando:"Cielo despejándose tras la lluvia"}[sky.state];
    if(header.dataset.weather==="dry"&&note)detail=detail.replace("No confirma cielo despejado",note);
  }
  // Mostrar solo lluvia horaria INAMHI vigente desde 0,1 mm, sin generar avisos.
  const inamhi=typeof headerInamhiRainData==='undefined'?null:headerInamhiRainData;
  const queryAge=Date.now()-Date.parse(inamhi?.checkedAt);
  if(queryAge>=0&&queryAge<=12*60000&&Array.isArray(inamhi?.stations)){
    const found=inamhi.stations.filter(st=>inamhiRainReading(st,true).rain)
      .sort((a,b)=>b.hourlyRain-a.hourlyRain);
    if(found.length){
      const fmt=new Intl.NumberFormat("es-EC",{minimumFractionDigits:1,maximumFractionDigits:2});
      detail+=(detail?"\n":"")+"🌧️ INAMHI · "+found.map(st=>
        String(st.name||st.code||"Estación").split(" · ")[0]+" "+fmt.format(st.hourlyRain)+" mm (última hora)"
      ).join(" · ");
    }
  }
  message("heroWeatherIcon",icon);
  message("heroWeatherStatus",label);
  message("heroWeatherTime",detail);
  el("heroWeatherTime").title=detail;
}
// ── Cielo dinámico ────────────────────────────────────────────────────────
// El color del cielo sigue la altura real del Sol sobre Santo Domingo y la
// nubosidad MEDIDA (radiación solar de las estaciones públicas frente al
// máximo de cielo despejado para esa hora). El sol radiante solo aparece si la
// radiación medida lo respalda; sin datos se usa un cielo diurno neutro.
const SKY_LAT=-0.254,SKY_LON=-79.172;
function sunElevation(ms){
  const d=new Date(ms),start=Date.UTC(d.getUTCFullYear(),0,0),n=Math.floor((ms-start)/86400000);
  const rad=Math.PI/180,B=2*Math.PI*(n-81)/364;
  const eot=9.87*Math.sin(2*B)-7.53*Math.cos(B)-1.5*Math.sin(B);
  const decl=23.44*Math.sin(2*Math.PI*(284+n)/365)*rad;
  const solar=d.getUTCHours()+d.getUTCMinutes()/60+SKY_LON/15+eot/60;
  const H=(solar-12)*15*rad,lat=SKY_LAT*rad;
  return Math.asin(Math.sin(lat)*Math.sin(decl)+Math.cos(lat)*Math.cos(decl)*Math.cos(H))/rad;
}
function measuredClearness(ms,elev){
  const st=(headerPublicData?.stations||[]).filter(s=>s&&s.stale===false&&
    typeof s.solarRadiation==="number"&&Number.isFinite(s.solarRadiation)&&
    Math.abs(ms-Date.parse(s.observedAt))<=30*60000);
  if(!st.length||elev<4)return null;
  const values=st.map(s=>s.solarRadiation).sort((a,b)=>a-b),mid=values[Math.floor(values.length/2)];
  const clear=1050*Math.sin(elev*Math.PI/180);
  return Math.max(0,Math.min(1.2,mid/clear));
}
const SKY={
  night:["#2a1446","#40215f","#5e3c80"],
  dawn:["#4b2f72","#a35d8d","#f0a77e"],
  rain:["#2b254f","#454272","#666391"],
  overcast:["#3e4c6e","#5a6b91","#8394b6"],
  partly:["#2c5f9e","#4c86c4","#86b7e3"],
  sunny:["#1662c4","#2f86dc","#6cb8f2"]
};
const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const mixHex=(a,b,t)=>"#"+hex(a).map((v,i)=>Math.round(v+(hex(b)[i]-v)*t).toString(16).padStart(2,"0")).join("");
const mixSky=(a,b,t)=>a.map((c,i)=>mixHex(c,b[i],Math.max(0,Math.min(1,t))));
let lastRainSeenAt=0;
try{lastRainSeenAt=Number(localStorage.getItem("bcbsd-last-rain"))||0;}catch{}
function updateSky(header,{rainy=false,rainLevel="none"}={}){
  if(!header)return;
  const now=Date.now(),elev=sunElevation(now);
  if(rainy){lastRainSeenAt=now;try{localStorage.setItem("bcbsd-last-rain",String(now));}catch{}}
  // Luz del día: 0 de noche, sube entre -4° (alba) y 25° de elevación solar.
  const day=Math.max(0,Math.min(1,(elev+4)/29));
  const k=measuredClearness(now,elev);
  let mood=k===null?"overcast":k>=0.62?"sunny":k>=0.36?"partly":"overcast";
  let palette=SKY[mood];
  if(k===null&&day>0.6)palette=mixSky(SKY.overcast,SKY.partly,0.35);
  // Amanecer/atardecer: tonos cálidos cuando el sol está bajo (−4° a 10°).
  const low=elev>-4&&elev<10?1-Math.abs(elev-3)/7:0;
  palette=mixSky(palette,SKY.dawn,Math.max(0,low)*0.55);
  let sky=mixSky(SKY.night,palette,day);
  // Tras la lluvia el cielo se aclara progresivamente durante 40 minutos.
  const sinceRain=(now-lastRainSeenAt)/60000;
  const clearing=!rainy&&lastRainSeenAt&&sinceRain<40?1-sinceRain/40:0;
  if(clearing>0)sky=mixSky(sky,SKY.rain,clearing*0.85);
  let state=day<0.15?"noche":elev<10&&elev>-4?"alba":rainy?"lluvia":clearing>0.25?"despejando":mood==="sunny"?"sol":mood==="partly"?"parcial":"nublado";
  const css=header.style&&typeof header.style.setProperty==="function"?header.style:null;
  if(rainy){
    if(header.dataset)delete header.dataset.sky;
    if(css)for(const v of ["--sky-a","--sky-b","--sky-c","--sun-power"])css.removeProperty?.(v);
    return {state:"lluvia",measured:k!==null};
  }
  if(header.dataset)header.dataset.sky=state;
  if(css){css.setProperty("--sky-a",sky[0]);css.setProperty("--sky-b",sky[1]);css.setProperty("--sky-c",sky[2]);
    css.setProperty("--sun-power",String(k===null?0:Math.max(0,Math.min(1,(k-0.3)/0.6)).toFixed(2)));}
  return {state,measured:k!==null};
}
if(typeof globalThis.setInterval==="function")globalThis.setInterval(()=>{const h=el("mainHeader");if(h)updateSky(h,{rainy:h.dataset.weather==="rain"});},5*60000);
function renderPublicWeather(data){
  const root=document.getElementById("publicWeatherCards");if(!root)return;
  root.replaceChildren();
  const stations=Array.isArray(data?.stations)?data.stations:[];
  const checked=Date.parse(data?.checkedAt),queryFresh=Number.isFinite(checked)&&Date.now()-checked>=0&&Date.now()-checked<=12*60000;
  let active=0;
  const number=(v,unit,d=1)=>typeof v==="number"&&Number.isFinite(v)?new Intl.NumberFormat("es-EC",{maximumFractionDigits:d,minimumFractionDigits:d}).format(v)+" "+unit:"No disponible";
  for(const s of stations){
    const age=Date.now()-Date.parse(s.observedAt),fresh=queryFresh&&s.stale===false&&Number.isFinite(age)&&age>=-5*60000&&age<=30*60000;
    if(fresh)active++;
    const card=document.createElement("article");card.className="public-weather-card";card.dataset.stale=String(!fresh);
    const title=document.createElement("h4");title.textContent=s.name;
    const status=document.createElement("p");status.className="small";status.textContent=(fresh?"🟢 Lectura reciente":"⚫ Sin datos recientes")+" · "+s.location;
    const time=document.createElement("p");time.className="small";time.textContent="Última lectura: "+(s.observedAt?localDate(s.observedAt):"No disponible")+" · Ecuador";
    card.append(title,status,time);
    if(fresh){
      const values=document.createElement("p");values.textContent=[
        "🌡️ Temperatura: "+number(s.temperature,"°C"),"💧 Humedad: "+number(s.humidity,"%",0),
        "🌧️ Lluvia última hora: "+number(s.hourlyRain,"mm"),"Lluvia diaria: "+number(s.dailyRain,"mm"),
        "🌬️ Viento: "+number(s.windSpeed,"km/h"),"Ráfaga: "+number(s.windGust,"km/h"),
        "☀️ UV observado: "+number(s.uv,"",0),"Radiación solar: "+number(s.solarRadiation,"W/m²"),
        "Presión relativa: "+number(s.pressure,"hPa")].join("\n");card.append(values);
    }
    if(typeof s.source==="string"&&/^https:\/\/ambientweather\.net\/dashboard\/[a-f0-9]{32}\/tiles$/.test(s.source)){
      const link=document.createElement("a");link.href=s.source;link.target="_blank";link.rel="noopener noreferrer";link.className="touch-link";link.textContent="Ver estación pública ↗";card.append(link);
    }
    root.append(card);
  }
  message("publicWeatherCount",active+"/"+(stations.length||5)+" con lectura reciente");
  message("publicWeatherChecked",queryFresh?"Consulta: "+localDate(data.checkedAt)+" · Ecuador. Actualización cada cinco minutos.":"Consulta pendiente o desactualizada. Un dato ausente no equivale a cero ni a condiciones seguras.");
}
// INAMHI publica precipitación ACUMULADA en una hora (mm).
// El equivalente mm/h es el promedio horario, nunca una tasa instantánea.
const INAMHI_MIN_VISIBLE_RAIN_MM_H=0.1;
function inamhiRainReading(s,queryFresh,now=Date.now()){
 const age=now-Date.parse(s?.observedAt);
 const fresh=queryFresh&&s?.stale===false&&s.status==='activo'&&
  Number.isFinite(age)&&age>=-5*60000&&age<=180*60000&&
  typeof s.hourlyRain==='number'&&Number.isFinite(s.hourlyRain)&&s.hourlyRain>=0;
 const value=fresh?s.hourlyRain:null;
 return {fresh,rain:value!==null&&value>=INAMHI_MIN_VISIBLE_RAIN_MM_H,
  intensity:value,alertThreshold:value!==null&&value>=20};
}
async function loadInamhiRain(){
 const root=document.getElementById('inamhiRainCards'),preview=document.getElementById('inamhiRainPreview');
 if(!root)return;
 try{
  const response=await apiFetch('/api/inamhi-rain/status',{cache:'no-store'}),data=await response.json();
  if(!response.ok||!data.ok)throw Error('No disponible');
  root.replaceChildren();
  headerInamhiRainData=data;
  if(typeof updateCombinedWeatherHeader==='function')updateCombinedWeatherHeader();
  let transmitting=0,raining=0;
  const seen=[],queryAge=Date.now()-Date.parse(data.checkedAt),queryFresh=queryAge>=0&&queryAge<=12*60000;
  const number=n=>typeof n==='number'&&Number.isFinite(n)?new Intl.NumberFormat('es-EC',{minimumFractionDigits:1,maximumFractionDigits:2}).format(n):'No disponible';
  for(const s of data.stations||[]){
   const reading=inamhiRainReading(s,queryFresh);
   const {fresh,rain,alertThreshold}=reading;
   const name=String(s.name||s.code||'Estación').split(' · ')[0];
   if(fresh)transmitting++;
   if(rain)raining++;
   const hourly=fresh?number(s.hourlyRain)+' mm/h':null;
   seen.push(name+': '+(rain?hourly: fresh?'transmite, sin lluvia ≥ 0,1 mm/h':s.status==='consulta_fallida'?'consulta fallida':'sin lectura vigente'));
   const card=document.createElement('article');
   card.className='public-weather-card inamhi-station-card';
   card.dataset.stale=String(!fresh);
   card.dataset.transmitting=String(fresh);
   card.dataset.raining=String(rain);
   const title=document.createElement('h4');
   title.textContent=s.name+' · '+s.code+' · '+s.entity;
   if(typeof s.name==='string'&&s.name.includes(s.code))title.textContent=s.name;
   const status=document.createElement('p');status.className='inamhi-station-state';
   status.textContent=(fresh?'📡 Transmisión con lectura horaria vigente':({
    consulta_fallida:'🔴 No se pudo consultar la fuente',
    lectura_invalida:'⚠️ Lectura no válida',
    consulta_atrasada:'🕒 Consulta pendiente de actualizar',
    sin_consulta:'📡 Primera consulta pendiente',
    sin_datos_recientes:'🕒 Sin lectura reciente verificable'
   }[s.status]||'🕒 Sin lectura vigente verificable'))+' · '+s.location;
   const values=document.createElement('p');
   const readingText=fresh?(rain?
    '🌧️ Lluvia registrada: '+hourly+' (promedio de la última hora).':
    '☁️ Sin lluvia registrada ≥ 0,1 mm/h. Estación transmitiendo.') :
    '🌧️ Sin lectura de lluvia vigente; la ausencia de datos no equivale a 0 mm/h.';
   const advisory=fresh&&alertThreshold?'\n⚠️ Lluvia ≥ 20 mm/h: se evalúa el aviso por ascenso de categoría.':
    fresh&&rain?'\n✅ Lluvia visible, sin alerta por estar debajo de 20 mm/h.':'';
   values.textContent=readingText+advisory+
    '\n💧 Acumulado diario según la fuente: '+number(s.dailyRain)+(typeof s.dailyRain==='number'?' mm':'')+
    '\n📅 Registro diario de la fuente: '+(s.dailyObservedAt?s.dailyObservedAt.slice(0,10):'No disponible')+
    ' · período propio de la fuente, no necesariamente desde las 00:00 Ecuador';
   const time=document.createElement('p');time.className='small';
   time.textContent='🕒 Última lectura: '+(s.observedAt?localDate(s.observedAt):'No disponible')+' · Ecuador';
   const link=document.createElement('a');link.href='https://inamhi.gob.ec/info/';link.target='_blank';link.rel='noopener noreferrer';link.textContent='Consultar visor INAMHI ↗';
   const wrf=document.createElement('p');wrf.className='small';
   const w=s.wrf;wrf.textContent='🌦️ Pronóstico WRF: '+({pronostico_vencido:'la fuente publica un período vencido',metadatos_por_verificar:'metadatos pendientes de verificar',consulta_fallida:'no se pudo consultar',sin_pronostico:'sin pronóstico publicado',respuesta_no_corresponde:'respuesta no corresponde a esta estación',pronostico_invalido:'datos no válidos'}[w?.status]||'consulta pendiente')+(w?.sourceStart&&w?.sourceEnd?' · período de la fuente: '+w.sourceStart.slice(0,10)+' a '+w.sourceEnd.slice(0,10):'')+'. No es lluvia medida; no genera avisos con datos vencidos o sin validar.';
   card.append(title,status,values,time,wrf,link);root.append(card);
  }
  const count=(data.stations||[]).length;
  message('inamhiRainCount',transmitting+'/'+count+' transmiten · '+raining+' con lluvia ≥ 0,1 mm/h');
  if(preview)preview.textContent='📡 '+seen.join(' · ')+'. Lluvia de 0,1 a menos de 20 mm/h: visible sin avisos.';
  message('inamhiRainChecked','Consulta: '+(data.checkedAt?localDate(data.checkedAt):'Pendiente')+' · Ecuador. Promedio horario equivalente mm/h de acumulación en 60 minutos; no es intensidad instantánea. Las mediciones son independientes de BCB-SD y Ambient Weather.');
 }catch{
  headerInamhiRainData=null;
  if(typeof updateCombinedWeatherHeader==='function')updateCombinedWeatherHeader();
  root.replaceChildren();
  message('inamhiRainCount','consulta no disponible');
  if(preview)preview.textContent='📡 Sin lecturas verificadas actualmente; no equivale a ausencia de lluvia.';
  message('inamhiRainChecked','No se pudo actualizar. No interpretar la falta de datos como ausencia de lluvia.');
 }
}
async function loadPublicWeather(){
  try{const r=await apiFetch("/api/public-weather/status",{cache:"no-store"});const data=await r.json();if(!r.ok||!data.ok)throw Error("No disponible");headerPublicData=data;renderPublicWeather(data);updateCombinedWeatherHeader();}
  catch{headerPublicData=null;renderPublicWeather(null);updateCombinedWeatherHeader();}
}
async function loadWeatherVisual(){
  try{
    const res=await apiFetch("/api/weather-visual",{cache:"no-store"});
    const d=await res.json();
    if(!res.ok||!d.ok)throw Error(d.error||"Datos no disponibles");
    headerNativeData=d;updateCombinedWeatherHeader();
  }catch{
    headerNativeData=null;updateCombinedWeatherHeader();
  }
}

// Vista de sólo lectura: nunca genera notificaciones ni cambia umbrales.
let riverHeaderRequest=0;
function renderRiverHeader(data,now=Date.now()){
 const rules=data?.rules,thresholds=[rules?.noticeMeters,rules?.warningMeters,rules?.redMeters,rules?.alertMeters];
 const validRules=thresholds.every(n=>typeof n==='number'&&Number.isFinite(n)&&n>0)&&thresholds.every((n,i)=>i===0||thresholds[i-1]<n);
 const silence=typeof rules?.silenceMinutes==='number'&&rules.silenceMinutes>0?Math.min(rules.silenceMinutes,30):30;
 for(const [id,n] of [['sat-101',2],['sat-102',3]]){
  const node=el('heroSat'+n);if(!node)continue;
  const r=Array.isArray(data?.stations)?data.stations.find(s=>s?.id===id):null;
  const t=typeof r?.observedAt==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(r.observedAt)?Date.parse(r.observedAt):NaN;
  const age=now-t;
  const valid=data?.ok===true&&validRules&&r?.stale===false&&Number.isFinite(t)&&age>=-5*60000&&age<silence*60000&&
    typeof r.levelMeters==='number'&&Number.isFinite(r.levelMeters)&&r.levelMeters>=0&&r.levelMeters<=30;
  if(!valid){
   node.dataset.level='unknown';message('heroSat'+n+'Value',data?'Sin datos':'Sin consulta');
   message('heroSat'+n+'Time',Number.isFinite(t)?'Última '+new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t)):'—');
   node.title='SAT '+n+': lectura no disponible o no vigente. Ver situación cantonal.';node.setAttribute('aria-label',node.title);continue;
  }
  const rank=r.levelMeters>=thresholds[3]?4:r.levelMeters>=thresholds[2]?3:r.levelMeters>=thresholds[1]?2:r.levelMeters>=thresholds[0]?1:0;
  const label=['Nivel habitual','Alerta amarilla','Alerta naranja','Alerta roja · alistamiento comunitario','Creciente extrema · evacuación inminente'][rank];
  const value=new Intl.NumberFormat('es-EC',{minimumFractionDigits:2,maximumFractionDigits:2}).format(r.levelMeters)+' m';
  const when=new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t));
  node.dataset.level=['normal','aviso','advertencia','roja','alerta'][rank];message('heroSat'+n+'Value',value);message('heroSat'+n+'Time',when);
  node.title='Río Damas · SAT '+n+' · '+label+' · '+localDate(r.observedAt)+' · Nivel observado; verificar condiciones en campo.';
  node.setAttribute('aria-label',node.title+'. '+value+'. Abrir situación cantonal.');
 }
}
async function loadRiverVisual(){
 const version=++riverHeaderRequest;
 try{
  const res=await apiFetch('/api/river-visual',{cache:'no-store'}),data=await res.json();
  if(version!==riverHeaderRequest)return;if(!res.ok||!data.ok)throw Error('Sin lectura');renderRiverHeader(data);
 }catch{if(version===riverHeaderRequest)renderRiverHeader(null);}
}
function renderCantonalMetrics(info) {
  const situation = typeof info?.situacion === "string" ? info.situacion : "";
  const sources = typeof info?.fuentes === "string" ? info.fuentes : "";
  // Máximo diario basado en los acumulados instrumentales, no en valores horarios del informe.
  updateCombinedWeatherHeader();
  for(const [id,number] of [["cantonalSat2","2"],["cantonalSat3","3"]]) {
    const match = situation.match(new RegExp("SAT\\s*" + number + ":\\s*(\\d+(?:[.,]\\d+)?)\\s*m\\b","i"));
    message(id, match ? match[1].replace(".",",") + " m" : "Sin dato");
  }
}

function renderOfficialWarning(warning) {
  const banner=el("officialHighlight");
  const valid=warning && typeof warning.title==="string" &&
    typeof warning.description==="string" &&
    typeof warning.expiresAt==="string" &&
    Number.isFinite(Date.parse(warning.expiresAt)) &&
    Date.parse(warning.expiresAt)>Date.now();
  banner.hidden=!valid;
  // Evitar duplicado: con la advertencia destacada visible, se oculta la
  // sección "Advertencia oficial vigente" del informe (mismo contenido).
  const dup=document.querySelector?.('.enos-sec[data-section="advertencia"]');
  if(dup)dup.hidden=valid;
  if(!valid)return;
  // El ícono ⚠️ ya está a la izquierda: no repetirlo en el título.
  message("officialHighlightHeading",String(warning.title).replace(/^\s*(?:⚠️|⚠|🟠|🔴|🟡)\s*/u,""));
  // La vigencia ya figura bajo el título: no repetirla en la descripción.
  message("officialHighlightDescription",String(warning.description)
    .replace(/\s*Vigen(?:cia|te hasta):[^.]*?\(Ecuador\)\.?/gi,"").trim());
  const start=warning.startsAt && Number.isFinite(Date.parse(warning.startsAt))
    ?new Intl.DateTimeFormat("es-EC",{timeZone:"America/Guayaquil",
      dateStyle:"medium",timeStyle:"short",hourCycle:"h23"}).format(new Date(warning.startsAt)):"—";
  const expires=new Intl.DateTimeFormat("es-EC",{timeZone:"America/Guayaquil",
    dateStyle:"medium",timeStyle:"short",hourCycle:"h23"}).format(new Date(warning.expiresAt));
  message("officialHighlightPeriod",(Date.parse(warning.startsAt)>Date.now()?"Emitida · Vigencia próxima: desde ":"Vigencia: desde ")+start+" hasta "+expires+" (Ecuador)");
  const href=typeof warning.url==="string" && (
    /^https:\/\/x\.com\/inamhi_ec\/status\/\d+$/.test(warning.url)||
    /^https:\/\/vigilancia-santo-domingo-piloto\.rerikloco\.workers\.dev\/boletines\/inamhi-advertencia-\d+-\d{8}\.pdf$/.test(warning.url)||
    /^https:\/\/vigilancia-santo-domingo-piloto\.rerikloco\.workers\.dev\/boletines\/inamhi-aviso-corto-plazo-\d+-\d{8}\.pdf$/.test(warning.url)||
    warning.url==="https://www.inamhi.gob.ec/pronostico/nowcasting.pdf"||
    /^https:\/\/cap-sources\.s3\.amazonaws\.com\/ec-inamhi-es\/[\w./%~-]+$/.test(warning.url))
    ?warning.url:"https://servicios.inamhi.gob.ec/";
  el("officialHighlightSource").href=href;
}

function renderRoadWarnings(items,checkedAt){
  const area=el("roadWarnings");
  const valid=Array.isArray(items)?items.filter(r=>r&&
    typeof r.id==="string"&&typeof r.title==="string"&&
    typeof r.status==="string"&&typeof r.description==="string"&&
    typeof r.source==="string").slice(0,8):[];
  const safeSource=url=>{
    try{
      const parsed=new URL(url);
      return parsed.protocol==="https:"&&[
        "gptsachila.gob.ec","www.lahora.com.ec","lahora.com.ec","www.govserv.org",
        "eldiario.ec","www.eldiario.ec","www.teleamazonas.com","www.primicias.ec","news.google.com","www.facebook.com"
      ].includes(parsed.hostname)?parsed.href:null;
    }catch{return null;}
  };
  const nodes=[];
  for(const r of valid){
    const article=document.createElement("article");
    article.className="road-notice";
    article.dataset.kind=r.kind||"pendiente";
    if(["inundacion","deslizamiento","hundimiento","vendaval","deficit_hidrico"].includes(r.threatType)){
      article.dataset.threat=r.threatType;
      const threat=document.createElement("span");
      threat.className="road-threat-tag";
      threat.textContent=(r.threatLabel||r.threatType)+" · REPORTE DE FUENTE PÚBLICA";
      article.append(threat);
    }
    const title=document.createElement("strong");
    title.textContent=r.title;
    const status=document.createElement("p");
    status.className="road-status";
    status.textContent="Estado del reporte: "+r.status+".";
    const desc=document.createElement("p");
    desc.textContent=r.description;
    const proof=document.createElement("p");
    proof.className="road-proof";
    proof.textContent=r.certainty||"Verificar en la entidad competente antes de viajar.";
    // La advertencia genérica ya figura una vez en el resumen de Novedades.
    const genericProof=/^Reporte público fechado; no certifica condiciones de tránsito posteriores a su publicación\.?$/.test(proof.textContent);
    article.append(title,status,desc,...(genericProof?[]:[proof]));
    if(["/comunicados/aloag-km91-20261013.html",
        "/comunicados/aloag-habilitada-20261013.html"].includes(r.documentPath)){
      const receipt=document.createElement("p");
      receipt.className="road-proof";
      receipt.textContent="Comunicado gráfico facilitado al BCB-SD el 13 de octubre de 2026; la imagen original no indica hora de publicación.";
      const documentLink=document.createElement("a");
      documentLink.href=r.documentPath;
      documentLink.target="_blank";
      documentLink.rel="noopener noreferrer";
      documentLink.textContent=r.kind==="reapertura_reportada"?
        "✅ Leer comunicado de vía habilitada de la Prefectura ↗":
        "📄 Leer texto íntegro del comunicado oficial ↗";
      article.append(receipt,documentLink);
    }
    const href=safeSource(r.source);
    if(href){
      const a=document.createElement("a");
      a.href=href;
      a.target="_blank";
      a.rel="noopener noreferrer";
      a.className="touch-link";
      a.textContent="Consultar fuente del reporte ↗";
      article.append(a);
    }
    nodes.push(article);
  }
  area.replaceChildren(...nodes);
  area.hidden=nodes.length===0;
  return nodes.length;
}
function summarizeBCBSDObservations(content){
 const text=String(content||'').trim();
 if(!text||/^(información no verificada|sin datos)/i.test(text))return '📡 Sin lecturas verificadas en este corte. Consulte el detalle.';
 const count=text.match(/(\d{1,2})\s*\/\s*(?:8|10)\s*estaciones/i);
 const own=text.match(/BCB-SD\s*:\s*(\d)\s*\/\s*5/i);
 const other=text.match(/complementarias\s*:\s*(\d)\s*\/\s*(\d)/i);
 const rows=text.split(/\n\s*[•·-]\s*/).slice(1);
 let peak=null;
 for(const row of rows){
  const mm=row.match(/(\d+(?:[,.]\d+)?)\s*mm\s*acumulados\s*en\s*la\s*última\s*hora/i);
  if(!mm)continue;
  const value=Number(mm[1].replace(',','.'));
  if(!Number.isFinite(value))continue;
  const station=row.split(':')[0].replace(/\s+/g,' ').trim().slice(0,80);
  // Pico del cantón: no usar estaciones regionales ni de otro cantón.
  if(/\((cuenca alta|ref\. San Jacinto)/i.test(station))continue;
  if(!peak||value>peak.value)peak={value,station};
 }
 const lines=[];
 if(count)lines.push('📡 Lecturas válidas: '+count[1]+'/'+TOTAL_STATIONS+' estaciones.');
 else lines.push('📡 Observaciones meteorológicas del último corte.');
 if(own&&other)lines.push('🚒 BCB-SD: '+own[1]+'/5  ·  📍 Complementarias: '+other[1]+'/'+other[2]+'.');
 if(peak)lines.push('🌧️ Mayor lluvia horaria: '+peak.station+' · '+peak.value.toFixed(1).replace('.',',')+'\u00a0mm/h.');
 const missing=text.match(/SIN LECTURA VÁLIDA:\s*([^\n]+?)\.?\s*(?:\n|$)/i);
 if(missing)lines.push('⚠️ Sin lectura válida: '+missing[1].split(/;\s*/).join(' · ')+'.');
 else if(count&&Number(count[1])<TOTAL_STATIONS)lines.push('⚠️ Hay estaciones sin lectura válida en este corte.');
 return lines.join('\n');
}
let cantonalRequestVersion = 0;
async function loadCantonalReport(preserveView = false) {
  const requestVersion = ++cantonalRequestVersion;

  const status = el("cantonalStatus");
  status.dataset.stale = "false";
  status.textContent = "Consultando la situación cantonal y las advertencias vigentes…";
  try {
    const res=await apiFetch("/api/cantonal",{cache:"no-store"});
    const data=await res.json();
    if(requestVersion !== cantonalRequestVersion) return;
    if(!res.ok||!data.ok)throw Error(data.error||"No disponible");
    renderOfficialWarning(data.officialWarning);
    const roadCards=renderRoadWarnings(data.roadWarnings,data.roadCheckedAt);
    // El texto informativo de 550 caracteres es un extracto para otros canales;
    // Situación debe presentar el informe completo construido con fuentes reales.
    const rich=data.detailedReport && typeof data.detailedReport.advertencia==="string"
      ? data.detailedReport : null;
    const info=rich||data.report;
    const standalone=el("newsStandalone");
    standalone.hidden=Boolean(info);
    message("newsStandaloneText",typeof data.newsSummary==="string"
      ? data.newsSummary : "Sin novedades confirmadas en las fuentes integradas.");
    if(!info){
      status.dataset.stale="true";
      status.textContent=data.message||"Todavía no hay un informe disponible.";
      message("cantonalDate","");
      renderCantonalMetrics(null);
      el("enosSections").hidden=true;
  
      return;
    }
    // Los indicadores numéricos mantienen su fuente instrumental validada.
    // No interpretar párrafos del informe como si fueran mediciones.
    renderCantonalMetrics(data.report||null);
    const generated=rich?.generatedAt||info.generatedAt;
    message("cantonalDate","Informe preventivo actualizado: "+localDate(generated));
    if(!data.report){
      status.dataset.stale="true";
      status.textContent="INFORME PREVENTIVO DISPONIBLE · Sin corte instrumental actualizado. "+
        "Las advertencias oficiales y novedades verificadas pueden consultarse por separado.";
    }else if(data.stale){
      status.dataset.stale="true";
      status.textContent="DATOS INSTRUMENTALES ANTERIORES · Último corte hace "+
        data.ageMinutes+" minutos. La advertencia oficial tiene una vigencia independiente. "+
        "No considerar las lecturas antiguas como condiciones actuales.";
    }else{
      status.dataset.stale="false";
      status.textContent="INFORME AUTOMÁTICO ACTUALIZADO · Corte instrumental hace "+
        data.ageMinutes+" min; advertencias, vías y fuentes consultadas por separado. "+
        "Cada fuente conserva su fecha y su alcance.";
    }
    for(const [id,key] of [
      ["enosAdvertencia","advertencia"],["enosSituacion","situacion"],
      ["enosTendencia","tendencia"],["enosSngr","sngr"],
      ["enosNovedades","novedades"],["enosFuentes","fuentes"],
      ["enosOperativa","operativa"]
    ]){
      // Con tarjetas visibles, Novedades muestra solo el resumen: el detalle
      // de cada noticia ya aparece en su tarjeta y no debe repetirse arriba.
      const content=(key==="novedades"&&roadCards>0&&typeof info.novedadesResumen==="string"&&info.novedadesResumen)||
        info[key]||"Información no verificada en este corte.";
      // La tendencia se complementa con una imagen gráfica de fecha validada.
      // Respetar párrafos, lecturas y listas; nunca sustituir Novedades por
      // el extracto de la advertencia que corresponde a otra sección.
      message(id,content);
      if(key==="tendencia") message("inamhiWrfOfficialText",content);
      if(key==="situacion"){
        const summary=el("enosSituacionResumen");
        if(summary){
          summary.replaceChildren();
          for(const line of summarizeBCBSDObservations(content).split("\n")){
            const match=line.match(/^([^\s]+)\s+(.+)$/u);
            const row=document.createElement("div");row.className="obs-line"+(line.startsWith("⚠️")?" obs-warning":"");
            const symbol=document.createElement("span");symbol.className="obs-symbol";symbol.setAttribute("aria-hidden","true");
            const label=document.createElement("span");
            symbol.textContent=match?match[1]:"📡";
            label.textContent=match?match[2]:line;
            row.append(symbol,label);summary.append(row);
          }
        }
      }
    }
    setReportExpanded();
    // El pronóstico se mantiene en el texto de Situación. Sin imagen
    // remota, consulta repetida, dependencia GitHub ni sobrescritura de tendencia.
  }catch(error){
    if(requestVersion !== cantonalRequestVersion) return;
    renderOfficialWarning(null);
    renderRoadWarnings([],null);
    el("newsStandalone").hidden=true;
    status.dataset.stale="error";
    status.textContent="No se pudo consultar la situación cantonal: "+error.message;
    renderCantonalMetrics(null);
    el("enosSections").hidden=true;

  }
}

function hideDetail() {
  ++detailRequestVersion; // Impedir que una consulta pendiente vuelva a abrir la ficha.
  currentAlertId = null;
  el("detail").hidden = true;
  updateRecentSelection();
}

function closeAlertAndReturn() {
  hideDetail();
  const url = new URL(location.href);
  url.searchParams.delete("alert");
  history.replaceState(null, "", url.pathname + url.search + url.hash);
  el("recentAlerts").scrollIntoView({behavior: "smooth", block: "start"});
}

function updateRecentSelection() {
  const index = recentAlerts.findIndex(a => a.id === currentAlertId);
  el("enosPosition").textContent = index >= 0
    ? "Aviso " + (index + 1) + " de " + recentAlerts.length
    : "Alerta individual seleccionada";
  el("previousEnos").disabled = index <= 0;
  el("nextEnos").disabled = index < 0 || index >= recentAlerts.length - 1;
  for (const container of el("recentList").querySelectorAll(".recent-alert")) {
    const selected = container.dataset.alertId === currentAlertId;
    container.setAttribute("aria-current", selected ? "true" : "false");
    const button = container.querySelector("button");
    if (button) button.textContent = selected ? "Leyendo esta alerta" : "Leer alerta completa";
  }
}
function openAdjacentAlert(offset) {
  const index = recentAlerts.findIndex(a => a.id === currentAlertId);
  const target = recentAlerts[index + offset];
  if (index >= 0 && target) openAlert(target.id);
}
function openAlert(id) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) return;
  showTab("alerts", false);
  const target = "/?alert=" + encodeURIComponent(id);
  if (location.pathname + location.search !== target) history.pushState(null, "", target);
  void showDetail(id);
}

let recentRequestVersion = 0;
async function loadRecentAlerts() {
  const version = ++recentRequestVersion;
  message("recentStatus", "Actualizando alertas…");
  const list = el("recentList");
  try {
    // KV ordena por clave, no por fecha. Recorrer páginas antes de elegir los últimos avisos.
    const found = new Map(), cursors = new Set();
    let cursor = "", partial = false;
    for(let page=0;page<20;page++) {
      const res = await apiFetch("/api/alerts/recent"+(cursor?"?cursor="+encodeURIComponent(cursor):""), {cache:"no-store"});
      const json = fixNames(await res.json());
      if(version !== recentRequestVersion) return;
      if (!res.ok || !json.ok || !Array.isArray(json.alerts))
        throw Error(json.error || "No se pudo consultar el historial.");
      for(const item of json.alerts) if(item && /^[a-f0-9-]{36}$/i.test(item.id) && Number.isFinite(Date.parse(item.publishedAt)))
        found.set(item.id,item);
      partial = json.partial === true;
      cursor = json.nextCursor;
      if(!partial || !cursor || cursors.has(cursor)) break;
      cursors.add(cursor);
    }
    // Mostrar solo el aviso más reciente de cada título: los reportes de lluvia
    // cada 5–10 min o los «sin alerta» repetidos llenaban la lista con el mismo
    // aviso. Los anteriores siguen guardados y se indican con su cantidad.
    const ordered=[...found.values()].sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
    allRecentAlerts=ordered;
    const byTitle=new Map();
    for(const item of ordered){
      const key=String(item.title||"").trim().toLowerCase();
      const kept=byTitle.get(key);
      if(kept){kept.olderCount=(kept.olderCount||0)+1;(kept.older||=[]).push(item);}
      else byTitle.set(key,{...item});
    }
    recentAlerts = [...byTitle.values()].slice(0,15);
    list.replaceChildren();
    for (const item of recentAlerts) {
      if (!/^[a-f0-9-]{36}$/i.test(item.id)) continue;
      const container = document.createElement("div");
      container.className = "recent-alert";
      container.dataset.alertId = item.id;
      const heading = document.createElement("strong");
      heading.textContent = item.title;
      const info = document.createElement("p");
      info.className = "small";
      info.textContent = (item.location || "Santo Domingo") + " · " + localDate(item.publishedAt) +
        (item.olderCount ? " · " + item.olderCount + " aviso" + (item.olderCount===1?"":"s") +
          " anterior" + (item.olderCount===1?"":"es") + " con el mismo título" : "");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Leer alerta completa";
      button.addEventListener("click", () => openAlert(item.id));
      container.append(heading, info);
      appendApprovedCommunication(container,item);
      container.append(button);
      // Historial conservado: los avisos anteriores con el mismo título se pueden abrir.
      if(item.older?.length){
        const more=document.createElement("details");more.className="recent-older";
        const summary=document.createElement("summary");
        summary.textContent="Ver "+item.older.length+" aviso"+(item.older.length===1?"":"s")+" anterior"+(item.older.length===1?"":"es");
        const ol=document.createElement("ol");
        for(const old of item.older){
          const li=document.createElement("li");const b=document.createElement("button");
          b.type="button";b.className="linklike";b.textContent=localDate(old.publishedAt);
          b.addEventListener("click",()=>openAlert(old.id));li.append(b);ol.append(li);
        }
        more.append(summary,ol);container.append(more);
      }
      list.append(container);
    }
    updateRecentSelection();
    message("recentStatus", recentAlerts.length
      ? "Últimos " + recentAlerts.length + " avisos reales disponibles" +
        (partial ? " (consulta parcial; pueden faltar avisos)." : ".")
      : "Todavía no hay avisos reales guardados en el historial reciente.");
  } catch (error) {
    if(version !== recentRequestVersion) return;
    message("recentStatus", "No se pudo consultar el historial: " + error.message +
      ". Prueba otra vez con Actualizar lista de alertas.");
  }
}

navigator.serviceWorker?.addEventListener("message", event => {
  const data = event.data;
  if (data && data.type === "OPEN_ALERT" && typeof data.alertId === "string") {
    openAlert(data.alertId);
  }
});
window.addEventListener("popstate", () => {
  const params = new URL(location.href).searchParams;
  const view=params.get("tab");
  if (view === "cantonal") {
    showTab("cantonal",false);
    void loadCantonalReport();
  } else if(view === "map"){
    const lat=Number(params.get("lat")),lon=Number(params.get("lon"));
    wazeMapSelection=params.has("lat")&&params.has("lon")&&validWazeMapPoint({lat,lon})?{lat,lon}:null;
    showTab("map",false);
  } else if (view === "guide") {
    showTab("guide",false);
  } else if(view === "health") {
    showTab("health",false);
    void checkAllStatus();
  } else if(view === "settings") {
    showTab("settings",false);
  } else {
    showTab("alerts",false);
    const id = params.get("alert");
    if (id) void showDetail(id);
    else hideDetail();
  }
});
window.addEventListener("pageshow", event => {
  // Cuando iOS recupera la PWA suspendida, volver a mostrar el aviso de la URL.
  if (event.persisted) {
    const id = new URL(location.href).searchParams.get("alert");
    if (id) void showDetail(id);
    const view=new URL(location.href).searchParams.get("tab");
    if(view==="cantonal") void loadCantonalReport();
    if(view==="map")renderWazeMap();
    if(view==="health") void checkAllStatus();
    void loadWeatherVisual();
    void loadRecentAlerts();
  }
});

async function waitForPushService(candidate) {
  if (candidate?.active) return candidate;
  const ready = navigator.serviceWorker?.ready;
  if (!ready || typeof ready.then !== "function")
    throw Error("El servicio de notificaciones todavía no está listo. Recarga la aplicación y vuelve a activar.");
  let timer;
  try {
    const active = await Promise.race([ready, new Promise((_,reject) => {
      timer = setTimeout(() => reject(Error("El servicio de notificaciones tardó en instalarse. Recarga la aplicación y vuelve a activar.")),20000);
    })]);
    if (!active?.active || !active.pushManager)
      throw Error("El servicio de notificaciones todavía no está activo. Recarga la aplicación.");
    return active;
  } finally { if (timer !== undefined) clearTimeout(timer); }
}
async function activate() {
  const button = el("activate");
  const code = el("code").value.trim();
  if (!code) return message("subscriptionStatus", "Introduce el código de invitación.");
  if (isIos && !installed) return message("subscriptionStatus", "En iPhone debes abrir esta aplicación desde el icono añadido a la pantalla de inicio, no desde Safari.");
  if (!vapidKey || !registration) return message("subscriptionStatus", "Servicio todavía no configurado. Revisa el estado anterior.");
  button.disabled = true;
  try {
    // Solicitar permiso dentro del clic del usuario; en iPhone requiere gesto directo.
    const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permission !== "granted") throw Error("Permiso de notificaciones rechazado. Habilítalo en los ajustes del navegador o del teléfono.");
    registration = await waitForPushService(registration);
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToArray(vapidKey)
      });
    }
    await send("/api/subscribe", {code, subscription: subscription.toJSON()});
    message("subscriptionStatus", "✅ Teléfono registrado. Ahora se puede enviar la prueba con la pantalla bloqueada.");
    void checkPhoneStatus();
    el("unsubscribe").hidden = false;
  } catch (error) {
    message("subscriptionStatus", "No se activó: " + error.message);
  } finally { button.disabled = false; }
}
async function unsubscribe() {
  const code = el("code").value.trim();
  if (!code) return message("subscriptionStatus", "Introduce el código para desactivar.");
  try {
    const sub = await registration.pushManager.getSubscription();
    if (sub) {
      await send("/api/unsubscribe", {code, subscription: sub.toJSON()});
      await sub.unsubscribe();
    }
    el("unsubscribe").hidden = true;
    message("subscriptionStatus", "Notificaciones desactivadas en este teléfono.");
    void checkPhoneStatus();
  } catch (error) { message("subscriptionStatus", "No se pudo desactivar: " + error.message); }
}
async function testPush() {
  const button = el("testButton");
  const token = el("adminToken").value.trim();
  if (!token) return message("testStatus", "Introduce la clave de administrador.");
  button.disabled = true;
  try {
    const outcome = await send("/api/test", {}, {"x-admin-token": token});
    message("testStatus", "Prueba enviada al servicio Push. Aceptadas: " +
      outcome.delivery.acceptedByPushService + "/" + outcome.delivery.subscribed +
      ". Esto NO confirma todavía que aparezca en pantalla: compruébalo en el iPhone.");
  } catch (error) { message("testStatus", "No se envió: " + error.message); }
  finally { button.disabled = false; }
}




function setPublicationsExpanded(expanded) {
  el("publicationsPanel").hidden=!expanded;
  el("listPublications").setAttribute("aria-expanded",String(expanded));
  el("listPublications").textContent=expanded
    ?"Recoger publicaciones":"Ver publicaciones para administrar";
}
async function togglePublications() {
  const expanded=el("publicationsPanel").hidden;
  setPublicationsExpanded(expanded);
  if(expanded && !el("publicationsList").children.length)await loadAdminPublications();
}

async function loadAdminPublications(cursor="") {
  if(typeof cursor!=="string")cursor="";
  const list=el("publicationsList");
  const more=el("morePublications");
  more.hidden=true;
  if(!cursor)list.replaceChildren();
  try {
    const headers=adminKey();
    const res=await apiFetch("/api/admin/publications"+(cursor?"?cursor="+encodeURIComponent(cursor):""),{headers,cache:"no-store"});
    const data=await res.json();
    if(!res.ok || !data.ok || !Array.isArray(data.alerts))
      throw Error(data.error||"No se pudo consultar publicaciones.");
    for(const item of data.alerts) {
      const row=document.createElement("div");
      row.className="recent-alert";
      const heading=document.createElement("strong");
      heading.textContent=item.title;
      const status=document.createElement("p");
      status.className="small";
      let hidden=Boolean(item.hiddenFromHistoryAt);
      const action=document.createElement("button");
      action.type="button";
      action.className="secondary";
      const render=()=>{
        status.textContent=(hidden?"Retirada de la lista":"Visible en la lista")+" · "+
          (item.location||"Santo Domingo")+" · "+localDate(item.publishedAt);
        action.textContent=hidden?"Volver a mostrar":"Retirar de la lista";
        action.setAttribute("aria-label",action.textContent+": "+item.title);
      };
      render();
      action.addEventListener("click",async()=>{
        action.disabled=true;
        try {
          const result=await send("/api/admin/publications/visibility",
            {id:item.id,hidden:!hidden},adminKey());
          hidden=result.hidden;
          render();
          message("publicationsStatus",hidden
            ?"Publicación retirada de la lista. El monitoreo y los avisos futuros siguen activos."
            :"Publicación visible de nuevo. No se envió otra notificación.");
          await loadRecentAlerts();
        } catch(error) {
          message("publicationsStatus","No se cambió la publicación: "+error.message);
        } finally {action.disabled=false;}
      });
      row.append(heading,status,action);
      list.append(row);
    }
    more.dataset.cursor=data.nextCursor||"";
    more.hidden=!data.nextCursor;
    message("publicationsStatus",data.alerts.length
      ? data.alerts.length+" publicaciones en esta página"+(data.nextCursor?". Pulsa Cargar más para continuar.":".")
      : "No hay publicaciones recientes para administrar.");
  } catch(error) {
    message("publicationsStatus","No se pudo acceder: "+error.message);
  }
}

function adminKey() {
  const token = el("adminToken").value.trim();
  if (!token) throw Error("Introduce la clave de administrador.");
  return {"x-admin-token": token};
}
async function loadPeople() {
  const response = await apiFetch("/api/admin/people", {
    headers: adminKey(), cache: "no-store"
  });
  const payload = await response.json();
  if (!response.ok) throw Error(payload.error || "No se pudo consultar.");
  return payload;
}
function personRow(label,detail,data) {
  const line=document.createElement("div");
  line.className="person";
  const content=document.createElement("div");
  const name=document.createElement("strong");
  name.textContent=label;
  const extra=document.createElement("p");
  extra.className="small";
  extra.textContent=detail;
  content.append(name,extra);
  const button=document.createElement("button");
  button.textContent="Eliminar dispositivo antiguo";
  button.type="button";
  button.onclick=async()=>{
    if(!confirm("¿Eliminar definitivamente el dispositivo "+label+"?"))return;
    button.disabled=true;
    try{
      await send("/api/admin/remove",data,adminKey());
      await showPeople();
      message("peopleStatus","Se eliminó el dispositivo antiguo seleccionado.");
    }catch(error){
      message("peopleStatus","No se pudo eliminar: "+error.message);
      button.disabled=false;
    }
  };
  line.append(content,button);
  return line;
}
function accountRow(person){
  const disabled=Boolean(person.revokedAt);
  const line=document.createElement("div");
  line.className="person account-row";
  const info=document.createElement("div");
  const name=document.createElement("strong");
  name.textContent=person.name+(disabled?" · DESACTIVADO":"");
  const details=document.createElement("p");
  details.className="small";
  details.textContent=(disabled?"DESACTIVADO · ":"ACTIVO · ")+
    person.devices+" dispositivo(s) conservado(s) · "+
    (person.codeRetained?"Código original asociado":"Código original no encontrado")+
    (disabled?" · Pausado "+localDate(person.revokedAt):"");
  info.append(name,details);
  const controls=document.createElement("div");
  controls.className="account-controls";
  const toggle=document.createElement("button");
  toggle.type="button";
  toggle.className="secondary";
  toggle.textContent=disabled?"♻ Reactivar mismo usuario":"⏸ Pausar sin borrar";
  toggle.onclick=async()=>{
    if(!disabled && !confirm("¿Pausar temporalmente a "+person.name+
      "? El código original y su dispositivo se CONSERVAN; no recibirá alertas hasta reactivarlo."))return;
    if(disabled && !person.codeRetained){
      message("peopleStatus","No hay un código asociado a "+person.name+
        ". Sustituye el código dentro de la misma cuenta y después reactívalo.");
      return;
    }
    toggle.disabled=true;
    try{
      const result=await send(disabled?"/api/admin/reactivate":"/api/admin/suspend",
        {id:person.id},adminKey());
      await showPeople();
      message("peopleStatus",disabled
        ?"✅ "+person.name+" reactivado con su MISMO código. Dispositivos conservados: "+
          (result.devicesPreserved??0)+". Si tenía una eliminación antigua, debe volver a registrar el dispositivo con su código anterior."
        :"⏸ "+person.name+" pausado. Código intacto y "+
          (result.devicesPreserved??0)+" dispositivo(s) conservado(s).");
    }catch(error){
      message("peopleStatus","No se pudo cambiar el estado: "+error.message);
      toggle.disabled=false;
    }
  };
  const renew=document.createElement("button");
  renew.type="button";
  renew.className="secondary";
  renew.textContent="Cambiar código (si se perdió)";
  renew.onclick=async()=>{
    if(!confirm("¿Se perdió definitivamente el código de "+person.name+
      "? No es posible ver el original: esta acción lo INVALIDARÁ y entregará uno nuevo a la MISMA persona, sin crear un usuario adicional."))return;
    if(!confirm("Confirmar sustitución del código de "+person.name+
      ". El código anterior dejará de funcionar. ¿Continuar?"))return;
    renew.disabled=true;
    try{
      const result=await send("/api/admin/rotate-code",{id:person.id},adminKey());
      // No guardar el código plano en KV, logs ni almacenamiento del navegador.
      el("generatedCode").textContent=result.code;
      el("newCodeBox").hidden=false;
      message("createStatus","Nuevo código de "+person.name+
        " en la misma cuenta. Cópialo ahora y compártelo por un canal privado.");
      await showPeople();
      message("peopleStatus","Código sustituido para "+person.name+
        " SIN crear otra cuenta. Si estaba pausado, pulsa Reactivar.");
    }catch(error){
      message("peopleStatus","No se pudo sustituir el código: "+error.message);
      renew.disabled=false;
    }
  };
  const remove=document.createElement("button");
  remove.type="button";
  remove.className="delete-account";
  remove.textContent="🗑 Eliminar definitivamente";
  remove.onclick=async()=>{
    if(!confirm("¿ELIMINAR DEFINITIVAMENTE a "+person.name+
      "? Se borrarán su registro, su código original y TODOS sus dispositivos vinculados. No podrás reactivar esta cuenta después. Para una ausencia temporal, usa Pausar sin borrar."))return;
    const entered=prompt("Confirmación de identidad: escribe EXACTAMENTE el nombre de la cuenta que vas a eliminar:\n"+person.name);
    if(entered!==person.name){
      message("peopleStatus","Eliminación cancelada: el nombre escrito no coincide exactamente.");
      return;
    }
    if(!confirm("ÚLTIMA CONFIRMACIÓN: eliminar permanentemente a "+person.name+
      " y sus dispositivos. ¿Estás seguro?"))return;
    remove.disabled=true;
    try{
      const result=await send("/api/admin/delete-user",{
        id:person.id,confirmName:entered,confirm:"ELIMINAR DEFINITIVAMENTE"
      },adminKey());
      await showPeople();
      message("peopleStatus","🗑 Cuenta eliminada definitivamente. Dispositivos borrados: "+
        (result.removedDevices??0)+". El código antiguo ya no funciona.");
    }catch(error){
      message("peopleStatus","No se pudo eliminar: "+error.message);
      remove.disabled=false;
    }
  };
  controls.append(toggle,renew,remove);
  line.append(info,controls);
  return line;
}
async function showPeople(){
  try{
    const data=await loadPeople();
    const list=el("peopleList");
    list.replaceChildren();
    const active=data.people.filter(p=>!p.revokedAt);
    const revoked=data.people.filter(p=>!!p.revokedAt);
    message("peopleStatus",
      "Usuarios activos: "+active.length+" · pausados/desactivados: "+
      revoked.length+" · dispositivos registrados: "+data.deviceCount+
      "/"+data.maxDevices+". No se revelan códigos originales.");
    active.forEach(person=>list.append(accountRow(person)));
    data.legacy.forEach((device,i)=>{
      list.append(personRow("Dispositivo anterior "+(i+1),
        "Registrado con el código anterior",{deviceKey:device.key}));
    });
    if(revoked.length){
      const archive=document.createElement("details");
      const summary=document.createElement("summary");
      summary.textContent="Ver "+revoked.length+" usuarios desactivados (recuperables)";
      archive.append(summary);
      revoked.forEach(person=>archive.append(accountRow(person)));
      list.append(archive);
    }
  }catch(error){
    message("peopleStatus",error.message);
  }
}
async function generateCode() {
  const button = el("createCode");
  button.disabled = true;
  try {
    const name = el("personName").value.trim();
    if (!name) throw Error("Escribe el nombre del responsable.");
    const result = await send("/api/admin/create", {name}, adminKey());
    el("generatedCode").textContent = result.code;
    el("newCodeBox").hidden = false;
    el("personName").value = "";
    message("createStatus", "Código individual creado para " + result.person.name + ". Comparte únicamente con esa persona.");
    await showPeople();
  } catch (error) {
    message("createStatus", error.message);
  } finally {
    button.disabled = false;
  }
}
async function copyCode() {
  try {
    await navigator.clipboard.writeText(el("generatedCode").textContent);
    message("createStatus", "Código copiado. Envíalo de forma privada al responsable.");
  } catch {
    message("createStatus", "Mantén pulsado el código para copiarlo.");
  }
}

el("createCode").addEventListener("click", generateCode);
el("listPeople").addEventListener("click", showPeople);
el("copyCode").addEventListener("click", copyCode);

el("activate").addEventListener("click", activate);
el("unsubscribe").addEventListener("click", unsubscribe);
el("testButton").addEventListener("click", testPush);
el("listPublications").addEventListener("click",togglePublications);
el("closePublications").addEventListener("click",()=>{
  setPublicationsExpanded(false);
  el("listPublications").focus();
});
el("morePublications").addEventListener("click",()=>loadAdminPublications(el("morePublications").dataset.cursor));
el("adminToken").addEventListener("input",()=>{
  setPublicationsExpanded(false);
  el("publicationsList").replaceChildren();
  el("morePublications").hidden=true;
  message("publicationsStatus","Requiere la clave de administrador. Pulsa Ver publicaciones para administrar.");
});
el("refreshAlerts").addEventListener("click", loadRecentAlerts);
el("openGuide").addEventListener("click", () => showTab("guide"));
el("refreshMonitor").addEventListener("click", checkAllStatus);
el("localNotificationTest").addEventListener("click", testLocalNotification);
el("previousEnos").addEventListener("click", () => openAdjacentAlert(-1));
el("nextEnos").addEventListener("click", () => openAdjacentAlert(1));
el("enosToList").addEventListener("click", () => el("recentAlerts").scrollIntoView({behavior:"smooth",block:"start"}));

el("closeAlert").addEventListener("click", closeAlertAndReturn);
// Pestañas tipo interruptor: tocar abre su contenido; volver a tocar la
// pestaña abierta lo recoge. La navegación programada (avisos, SAT) no cambia.
const TAB_PANELS={alerts:"alertsPanel",cantonal:"cantonalPanel",map:"mapPanel",
  guide:"guidePanel",health:"healthPanel",settings:"settingsPanel"};
const TAB_BUTTONS={alerts:"tabAlerts",cantonal:"tabCantonal",map:"tabMap",
  guide:"tabGuide",health:"tabHealth",settings:"tabSettings"};
function toggleTab(name,open=()=>showTab(name)){
  const panel=el(TAB_PANELS[name]),tab=el(TAB_BUTTONS[name]);
  if(panel&&!panel.hidden&&tab?.getAttribute("aria-selected")==="true"){
    panel.hidden=true;
    tab.setAttribute("aria-selected","false");
    tab.setAttribute("aria-expanded","false");
    return;
  }
  open();
  for(const [key,id] of Object.entries(TAB_BUTTONS))el(id)?.setAttribute("aria-expanded",String(key===name));
}
el("tabAlerts").addEventListener("click", () => toggleTab("alerts"));
el("tabCantonal").addEventListener("click", () => toggleTab("cantonal"));
el("tabMap").addEventListener("click", () => toggleTab("map",()=>{
  wazeMapSelection=null;showTab("map");
}));
el("showWazeAlertOnMap").addEventListener("click",openReportedWazePlace);
el("tabGuide").addEventListener("click", () => toggleTab("guide"));
el("tabHealth").addEventListener("click", () => toggleTab("health"));
el("tabSettings").addEventListener("click", () => toggleTab("settings"));
el("refreshCantonal").addEventListener("click", loadCantonalReport);
for(const n of [2,3])el("heroSat"+n)?.addEventListener("click",()=>showTab("cantonal"));
const order=[["tabAlerts","alerts"],["tabCantonal","cantonal"],["tabMap","map"],["tabGuide","guide"],["tabHealth","health"],["tabSettings","settings"]];
for(let i=0;i<order.length;i++){
  const [id]=order[i];
  el(id).addEventListener("keydown",event=>{
    if(!["ArrowLeft","ArrowRight","Home","End"].includes(event.key))return;
    event.preventDefault();
    const nextIndex=event.key==="Home"?0:event.key==="End"?order.length-1:
      (i+(event.key==="ArrowRight"?1:-1)+order.length)%order.length;
    const [nextId,nextTab]=order[nextIndex];
    el(nextId).focus();
    showTab(nextTab);
  });
}
setup().catch(() => message("subscriptionStatus", "No se pudo completar la carga. Comprueba tu conexión y actualiza la página."));


// Estado del informe integrado de forma sutil en la advertencia destacada:
// "🔄 Informe actualizado 20:02 · lectura hace 2 min" + botón Actualizar.
// Si no hay advertencia o los datos no están al día, se muestran los
// elementos originales (recuadro de estado, fecha y botón).
function syncReportMeta(){
 const banner=el("officialHighlight"),meta=el("officialHighlightMeta"),status=el("cantonalStatus"),panel=el("cantonalPanel");
 if(!banner||!meta||!status||!panel)return;
 const time=(el("cantonalDate")?.textContent||"").match(/(\d{1,2}:\d{2})/)?.[1];
 const age=(status.textContent||"").match(/hace\s+(\d+)\s+min/)?.[1];
 const ok=!banner.hidden&&status.dataset.stale==="false"&&Boolean(time);
 if(meta.hidden!==!ok)meta.hidden=!ok;
 if(panel.classList.contains("meta-in-highlight")!==ok)panel.classList.toggle("meta-in-highlight",ok);
 const text="Actualizado "+time+(age?" · lectura hace "+age+" min":"");
 const t=el("officialHighlightMetaText");if(ok&&t&&t.textContent!==text)t.textContent=text;
}
el("officialHighlightRefresh")?.addEventListener("click",()=>{
 const b=el("officialHighlightRefresh");b?.classList.add("girando");
 el("refreshCantonal")?.click();setTimeout(()=>b?.classList.remove("girando"),1600);
});
if(typeof MutationObserver==="function"){
 const obs=new MutationObserver(()=>syncReportMeta());
 for(const id of ["cantonalStatus","cantonalDate"]){const n=el(id);if(n)obs.observe(n,{attributes:true,childList:true,characterData:true,subtree:true});}
 const hb=el("officialHighlight");if(hb)obs.observe(hb,{attributes:true,attributeFilter:["hidden"]});
}
// Estadísticas de solo lectura; no afectan al envío de avisos.
let dashMode='daily';
// Formato numérico de Ecuador (coma decimal), igual que el encabezado.
const dashNum=(n,d=1)=>new Intl.NumberFormat('es-EC',{minimumFractionDigits:d,maximumFractionDigits:d}).format(n);
// Estaciones fuera del cantón: se muestran como referencia, no en promedios.
const DASH_EXTERNAL={'public-concordia':'ref. San Jacinto del Búa'};
const dashTag=s=>DASH_EXTERNAL[s?.id]&&!String(s.name||'').includes('('+DASH_EXTERNAL[s.id]+')')?' ('+DASH_EXTERNAL[s.id]+')':'';
function dashSet(id,value){const n=el(id);if(n)n.textContent=value;}
function dashBars(target,items,valueOf,unit=' mm'){
 const node=el(target);if(!node)return;node.replaceChildren();
 if(!items.length){node.textContent='Sin lecturas válidas en el período';return;}
 const max=Math.max(1,...items.map(valueOf).filter(Number.isFinite));
 for(const x of items){const mm=valueOf(x),line=document.createElement('div');line.className='dash-barline';
 const name=document.createElement('span');name.textContent=dashShortName(x.name||x.id)+dashTag(x);
 const value=document.createElement('span');value.textContent=Number.isFinite(mm)?dashNum(mm)+unit:'Sin datos';
 const track=document.createElement('div');track.className='dash-track';const fill=document.createElement('i');
 fill.style.width=Number.isFinite(mm)?Math.min(100,100*mm/max)+'%':'0%';
 track.append(fill);line.append(name,value,track);node.append(line);}
}
function dashSvg(target,points,{values=false}={}){
 const node=el(target);if(!node)return;node.replaceChildren();
 const data=points.filter(p=>Number.isFinite(p.mm)&&p.mm>=0);
 if(!data.length){node.textContent='Sin registros disponibles';return;}
 const max=Math.max(1,...data.map(p=>p.mm)),width=dashWidth(node),height=160,step=width/data.length;
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 '+width+' 185');svg.setAttribute('role','img');svg.setAttribute('aria-label','Gráfico de precipitación en milímetros');
 for(let i=0;i<data.length;i++){const p=data[i],bar=document.createElementNS(ns,'rect');const h=(values?122:140)*p.mm/max;
 const bwh=Math.min(step*.68,26);bar.setAttribute('x',String(i*step+(step-bwh)/2));bar.setAttribute('y',String(150-h));bar.setAttribute('width',String(Math.max(1,bwh)));bar.setAttribute('height',String(h));bar.setAttribute('rx','3');bar.setAttribute('fill',i%2?'#8e75ef':'#48c8ec');
 const title=document.createElementNS(ns,'title');title.textContent=p.label+': '+dashNum(p.mm)+' mm';bar.append(title);svg.append(bar);
 // Valor encima de cada barra (acumulado diario y mensual).
 if(values){const v=document.createElementNS(ns,'text');v.setAttribute('x',String(i*step+step/2));v.setAttribute('y',String(Math.max(12,150-h-6)));v.setAttribute('text-anchor','middle');v.setAttribute('fill','#eef6ff');v.setAttribute('font-size','12');v.setAttribute('font-weight','700');v.textContent=p.mm.toFixed(1);svg.append(v);}
 if(data.length<=12||i%4===0){const label=document.createElementNS(ns,'text');label.setAttribute('x',String(i*step+step/2));label.setAttribute('y','172');label.setAttribute('text-anchor','middle');label.setAttribute('fill','#b7d0e9');label.setAttribute('font-size','11');label.textContent=p.label.slice(0,9);svg.append(label);}}
 node.append(svg);
}
// Acumulado diario (hoy): barras ordenadas con eje en mm, cuadrícula, valor
// encima de cada barra y nombre corto de la estación inclinado.
// Valor con unidad pequeña ("58.2" grande + "mm" menor): lectura limpia y uniforme.
function dashMm(id,mm){const n=el(id);if(!n)return;n.replaceChildren();
 if(!Number.isFinite(mm)){n.textContent='—';return;}
 const u=document.createElement('span');u.className='dash-unit';u.textContent='mm';n.append(dashNum(mm),u);}
function dashWidth(node){const w=Math.round(node?.clientWidth||0);return Math.min(900,Math.max(300,w||640));}
const DASH_DAILY_COLORS=['#a855f7','#818cf8','#67e8f9','#38bdf8','#6b9cff','#8b7cf6','#d77cf5','#9b6cf6','#7aa0ff','#5ee5f5'];
function dashShortName(name){
 let n=String(name||'');
 if(n.includes('·'))n=n.split('·').pop();
 return n.replace(/^\s*Estaci[oó]n\s+/i,'').replace(/^X-\d+\s+/i,'').replace(/\s*-\s*BCBSD\s*$/i,'').trim()||String(name||'');
}
function dashDailyBars(target,items){
 const node=el(target);if(!node)return;node.replaceChildren();
 const data=items.filter(p=>Number.isFinite(p.mm)&&p.mm>=0).sort((a,b)=>b.mm-a.mm);
 if(!data.length){node.textContent='Sin registros disponibles';return;}
 const ns='http://www.w3.org/2000/svg',W=dashWidth(node),H=W<480?320:300,x0=W<480?28:40,x1=W-4,yT=30,yB=H-(W<480?100:90);
 const top=Math.max(...data.map(p=>p.mm)),stepT=top<=20?5:top<=60?10:top<=150?25:50;
 const yMax=Math.max(stepT,Math.ceil(top/stepT)*stepT),Y=v=>yB-(yB-yT)*v/yMax;
 const mk=(tag,attrs,text)=>{const e=document.createElementNS(ns,tag);for(const[k,v]of Object.entries(attrs))e.setAttribute(k,String(v));if(text!=null)e.textContent=text;return e;};
 const svg=mk('svg',{viewBox:`0 0 ${W} ${H}`,role:'img','aria-label':'Acumulado diario de lluvia por estación en milímetros'});
 const defs=mk('defs',{});svg.append(defs);
 svg.append(mk('text',{x:6,y:yT-12,fill:'#b7c7dd','font-size':12},'mm'));
 for(let v=0;v<=yMax;v+=stepT){const y=Y(v);
  svg.append(mk('line',{x1:x0,x2:x1,y1:y,y2:y,stroke:'#ffffff',opacity:v?0.10:0.22,'stroke-dasharray':v?'3 4':'none'}));
  svg.append(mk('text',{x:x0-10,y:y+4,fill:'#b7c7dd','font-size':12,'text-anchor':'end'},String(v)));}
 const slot=(x1-x0)/data.length,bw=Math.min(54,slot*(W<480?0.62:0.7));
 data.forEach((p,i)=>{
  const color=DASH_DAILY_COLORS[i%DASH_DAILY_COLORS.length],gid='dashg'+i;
  const g=mk('linearGradient',{id:gid,x1:0,y1:0,x2:0,y2:1});
  g.append(mk('stop',{offset:'0%','stop-color':color,'stop-opacity':1}),mk('stop',{offset:'100%','stop-color':color,'stop-opacity':0.78}));defs.append(g);
  const cx=x0+slot*i+slot/2,y=Y(p.mm),h=Math.max(1.5,yB-y);
  const bar=mk('rect',{x:cx-bw/2,y:yB-h,width:bw,height:h,rx:6,fill:`url(#${gid})`});
  bar.append(mk('title',{},p.label+': '+dashNum(p.mm)+' mm'));svg.append(bar);
  svg.append(mk('text',{x:cx,y:yB-h-7,fill:'#ffffff','font-size':W<420?11:13,'font-weight':700,'text-anchor':'middle'},dashNum(p.mm,p.mm>=10&&slot<40?0:1)));
  svg.append(mk('text',{x:cx+4,y:yB+16,fill:'#e6f0fb','font-size':W<420?11:12,'text-anchor':'end',transform:`rotate(${W<480?-55:-40} ${cx+4} ${yB+16})`},dashShortName(p.label).slice(0,18)));
 });
 node.append(svg);
}
// Histórico de precipitación: 12 meses del año elegido (promedio cantonal),
// eje en mm con cuadrícula y barras de azul a cian, como el diseño aprobado.
const DASH_MONTHS=['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
function dashMix(a,b,t){const h=x=>[1,3,5].map(i=>parseInt(x.slice(i,i+2),16));const A=h(a),B=h(b);return '#'+A.map((v,i)=>Math.round(v+(B[i]-v)*t).toString(16).padStart(2,'0')).join('');}
function dashMonthlyBars(target,months){
 const node=el(target);if(!node)return;node.replaceChildren();
 const vals=months.map(m=>Number.isFinite(m.mm)?m.mm:null);
 if(!vals.some(v=>v!==null)){node.textContent='Sin registros para este año';return;}
 const ns='http://www.w3.org/2000/svg',W=dashWidth(node),H=W<480?230:250,x0=W<480?40:50,x1=W-8,yT=28,yB=H-42;
 const top=Math.max(...vals.filter(v=>v!==null)),stepT=top<=40?10:top<=200?50:top<=600?200:500;
 const yMax=Math.max(stepT,Math.ceil(top/stepT)*stepT),Y=v=>yB-(yB-yT)*v/yMax;
 const mk=(tag,attrs,text)=>{const e=document.createElementNS(ns,tag);for(const[k,v]of Object.entries(attrs))e.setAttribute(k,String(v));if(text!=null)e.textContent=text;return e;};
 const svg=mk('svg',{viewBox:`0 0 ${W} ${H}`,role:'img','aria-label':'Histórico mensual de precipitación en milímetros'});
 svg.append(mk('text',{x:6,y:yT-10,fill:'#b7c7dd','font-size':12},'mm'));
 const slot=(x1-x0)/12,bw=Math.min(40,slot*0.72);
 for(let i=0;i<=12;i++){const x=x0+slot*i;svg.append(mk('line',{x1:x,x2:x,y1:yT,y2:yB,stroke:'#ffffff',opacity:0.07}));}
 for(let v=0;v<=yMax;v+=stepT){const y=Y(v);
  svg.append(mk('line',{x1:x0,x2:x1,y1:y,y2:y,stroke:'#ffffff',opacity:v?0.10:0.22}));
  svg.append(mk('text',{x:x0-10,y:y+4,fill:'#b7c7dd','font-size':12,'text-anchor':'end'},String(v)));}
 months.forEach((m,i)=>{
  const cx=x0+slot*i+slot/2,v=vals[i];
  if(v!==null){const y=Y(v),h=Math.max(1.5,yB-y),color=i<5?dashMix('#2f6fe8','#3b82f6',i/4):dashMix('#4fb3f5','#6ee7f9',(i-5)/6);
   const bar=mk('rect',{x:cx-bw/2,y:yB-h,width:bw,height:h,rx:4,fill:color});
   bar.append(mk('title',{},DASH_MONTHS[i]+': '+dashNum(v)+' mm · promedio del cantón ('+m.stations+' estaciones)'));svg.append(bar);}
  svg.append(mk('text',{x:cx,y:yB+22,fill:'#e6f0fb','font-size':W<420?11:13,'text-anchor':'middle'},DASH_MONTHS[i]));
 });
 node.append(svg);
}
async function loadDashboardYear(){
 const sel=el('dashYear');
 try{
  const year=sel?.value||'';
  const r=await apiFetch('/api/dashboard/year'+(year?'?year='+encodeURIComponent(year):''));
  const d=r.ok?await r.json():null;if(!d||!Array.isArray(d.months))throw Error('sin datos');
  if(sel&&!sel.options.length){for(const y of d.years||[d.year]){const o=document.createElement('option');o.value=String(y);o.textContent=String(y);sel.append(o);}sel.value=String(d.year);}
  dashMonthlyBars('dashMonthlyChart',d.months);
 }catch{const n=el('dashMonthlyChart');if(n)n.textContent='Histórico no disponible temporalmente';}
}
async function loadDashboardHistory(){
 const status=el('dashStatus');if(!status)return;
 try{
  const days=Number(el('dashRange')?.value)||31;
  const response=await apiFetch('/api/dashboard/stats?days='+days);
  // apiFetch devuelve json() como función asíncrona: leer el cuerpo con await.
  const data=response.ok?await response.json():null;
  if(!data||data.ok===false)throw Error('estadísticas no disponibles');
  const setRecord=(valueId,infoId,record,detail)=>{
   dashMm(valueId,record&&Number.isFinite(record.mm)?record.mm:NaN);
   dashSet(infoId,record?detail(record):'Sin registros en el período');
  };
  const MES=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  const dshort=d=>{const [y,m,dd]=String(d||'').split('-');return dd&&m?Number(dd)+' '+MES[Number(m)-1]:d;};
  const mlong=m=>{const [y,mm]=String(m||'').split('-');return mm?MES[Number(mm)-1].replace(/^./,c=>c.toUpperCase())+' '+y:m;};
  setRecord('dashHour','dashHourInfo',data.hourRecord,r=>dshort(r.day)+' · '+r.hour+':00 · '+dashShortName(r.station));
  setRecord('dashDay','dashDayInfo',data.dayRecord,r=>dshort(r.day)+' · '+dashShortName(r.station));
  setRecord('dashMonth','dashMonthInfo',data.monthRecord,r=>mlong(r.month)+' · '+dashShortName(r.station));
  const stations=data.stations||[];
  // Promedio y máxima del CANTÓN: solo estaciones dentro de Santo Domingo.
  const todays=stations.filter(s=>s.cantonal!==false&&!DASH_EXTERNAL[s.id]&&s.latestDay===data.through&&Number.isFinite(s.latestDaily));
  const mean=todays.length?todays.reduce((a,s)=>a+s.latestDaily,0)/todays.length:null;
  dashMm('dashMean',mean!==null?mean:NaN);
  dashSet('dashMeanInfo',mean!==null?'Acumulado promedio':'Sin registros hoy');
  const trend=el('dashMeanTrend');
  if(trend){trend.replaceChildren();trend.className='dash-trend';
   if(mean!==null&&Number.isFinite(data.yesterdayMean)&&data.yesterdayMean>0){
    const pct=Math.round(100*(mean-data.yesterdayMean)/data.yesterdayMean),down=pct<0;
    trend.classList.add(down?'down':'up');trend.append((down?'↓ ':'↑ ')+(pct>0?'+':pct<0?'−':'')+Math.abs(pct)+'% ');
    const vs=document.createElement('span');vs.textContent='vs. ayer';trend.append(vs);}
  }
  const peak=todays.slice().sort((a,b)=>b.latestDaily-a.latestDaily)[0];
  dashMm('dashMaximum',peak?peak.latestDaily:NaN);
  dashSet('dashMaximumInfo',peak?'Est. '+dashShortName(peak.name):'Sin registros hoy');
  const ph=peak?.peakHour;
  dashSet('dashMaximumTime',ph?ph+':00 – '+String((Number(ph)+1)%24).padStart(2,'0')+':00':'');
  const sorted=stations.slice().sort((a,b)=>(b.latestDaily??-1)-(a.latestDaily??-1));
  const hourlyMode=dashMode==='hourly';
  const ranked=hourlyMode?stations.slice().sort((a,b)=>(b.latestHourly??-1)-(a.latestHourly??-1)):sorted;
  dashBars('dashStations',ranked,s=>hourlyMode?s.latestHourly:s.latestDaily,hourlyMode?' mm/h':' mm');
  void loadDashboardYear();
  // UV y río Damas desde las fuentes ya verificadas por el sistema (solo lectura).
  const read=path=>apiFetch(path).then(r=>r.ok?r.json():null).catch(()=>null);
  const [fc,rv]=await Promise.all([read('/api/forecast'),read('/api/river-visual')]);
  const f=fc?.forecast;
  const badge=el('dashUvBadge');
  if(f&&f.date===data.through&&Number.isFinite(f.uv)){
   const [lvl,cls]=f.uv>=11?['Extremo','b-extremo']:f.uv>=8?['Muy alto','b-muyalto']:f.uv>=6?['Alto','b-alto']:f.uv>=3?['Moderado','b-moderado']:['Bajo','b-bajo'];
   dashSet('dashUv',String(f.uv));
   if(badge){badge.textContent=lvl;badge.className='dash-badge '+cls;badge.hidden=false;}
   dashSet('dashUvInfo','Máximo del día');
   dashSet('dashUvDate','Pronóstico INAMHI');
  }else{dashSet('dashUv','—');if(badge)badge.hidden=true;dashSet('dashUvInfo','Pronóstico UV de hoy aún no publicado');dashSet('dashUvDate','');}
  const sat=id=>(rv?.stations||[]).find(x=>x.id===id&&x.stale===false&&Number.isFinite(x.levelMeters));
  const s3=sat('sat-102'),s2=sat('sat-101');
  const river=el('dashRiver');
  if(river){river.replaceChildren();
   const names=['Normal','Alerta amarilla','Alerta naranja','Alerta roja','🚨 Creciente extrema'];
   const list=[['SAT 3',s3],['SAT 2',s2]].filter(([,x])=>x);
   for(const [label,x] of list){
    const row=document.createElement('div');row.className='dash-river-row';
    const t=document.createElement('span'),lb=document.createElement('b');lb.textContent=label;t.append(lb,' '+dashNum(x.levelMeters,2)+' m');row.append(t);river.append(row);}
   const bands=list.map(([l,x])=>[l,x.band]).filter(([,b])=>Number.isInteger(b)&&b>=0&&b<=4);
   if(bands.length){const worst=Math.max(...bands.map(([,b])=>b));
    const b=document.createElement('span');b.className='dash-badge r'+worst+' dash-river-status';
    b.textContent=names[worst]+(worst>0&&bands.length>1?' · '+bands.filter(([,x])=>x===worst).map(([l])=>l).join(', '):'');
    const wrap=document.createElement('div');wrap.append(b);river.append(wrap);}
   if(!river.children.length)river.textContent='—';
  }
  dashSet('dashRiverInfo',(s3||s2)?'Lectura '+new Date((s3||s2).observedAt).toLocaleTimeString('es-EC',{timeZone:'America/Guayaquil',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'Sin lectura vigente de los SAT');
  const cant=stations.filter(s=>s.cantonal!==false&&!DASH_EXTERNAL[s.id]).length;
  status.textContent='Historial desde el 18 de octubre de 2026. Promedios y récords del cantón con '+cant+' estaciones de Santo Domingo; Concordia (referencia de San Jacinto del Búa) se muestra aparte. El día en curso no es un total definitivo.';
 }catch(error){status.textContent='Estadísticas no disponibles temporalmente. La vigilancia y las alertas continúan normalmente.';}
}
el('dashReload')?.addEventListener('click',loadDashboardHistory);
el('dashRange')?.addEventListener('change',loadDashboardHistory);
el('dashYear')?.addEventListener('change',loadDashboardYear);
if(typeof globalThis.addEventListener==='function'&&typeof globalThis.innerWidth==='number'){let lastW=globalThis.innerWidth,t=null;globalThis.addEventListener('resize',()=>{const w=globalThis.innerWidth;if(Math.abs(w-lastW)<60)return;lastW=w;clearTimeout(t);t=setTimeout(()=>{if(!el('dashboardHistory')?.closest('[hidden]'))void loadDashboardHistory();},400);});}
el('dashModeDaily')?.addEventListener('click',()=>{dashMode='daily';el('dashModeDaily').setAttribute('aria-pressed','true');el('dashModeHourly').setAttribute('aria-pressed','false');void loadDashboardHistory();});
el('dashModeHourly')?.addEventListener('click',()=>{dashMode='hourly';el('dashModeDaily').setAttribute('aria-pressed','false');el('dashModeHourly').setAttribute('aria-pressed','true');void loadDashboardHistory();});
// Refrescar el reporte visible sin exigir recargar la PWA ni emitir avisos.
let refreshInProgress = false;
async function refreshVisibleData() {
  if (document.visibilityState === "hidden" || refreshInProgress) return;
  refreshInProgress = true;
  try {
    await Promise.allSettled([
      checkMonitorStatus(), loadRecentAlerts(), loadWeatherVisual(), loadPublicWeather(), loadInamhiRain(), checkOfficialStatus(), loadRiverVisual(),
      ...(!el("cantonalPanel").hidden ? [loadCantonalReport(true)] : [])
    ]);
  } finally { refreshInProgress = false; }
}
window.setInterval?.(refreshVisibleData, 60000);
window.addEventListener("focus", refreshVisibleData);
document.addEventListener?.("visibilitychange", refreshVisibleData);










// Portales agrupados (INAMHI, SNGR): solo un grupo abierto; se cierran al tocar fuera.
(function setupPortalGroups(){
  const groups=[...document.querySelectorAll?.(".portal-group")||[]];
  for(const g of groups)g.addEventListener("toggle",()=>{
    if(g.open)for(const o of groups)if(o!==g)o.open=false;
  });
  document.addEventListener?.("click",event=>{
    for(const g of groups)if(g.open&&!g.contains(event.target))g.open=false;
  });
  document.addEventListener?.("keydown",event=>{
    if(event.key==="Escape")for(const g of groups)g.open=false;
  });
})();





