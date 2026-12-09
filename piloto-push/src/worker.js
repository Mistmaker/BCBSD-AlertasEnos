import {REACH_IDS,placeRow} from './hydro-places.js';
import {captureDashboard,dashboardStats,dashboardYear} from "./dashboard-history.js";
import {riverVisual} from './river-visual.js';
import {RainCoordinatorBase,runGroupedRain} from './rain-coordinator.js';
import {rainMessageAboveThreshold} from './rain-pending-guard.js';
import {runPublicWeatherMonitor,publicWeatherStatus} from "./public-weather-monitor.js";
import {checkDailyForecast} from "./forecast-daily.js";
import {saveForecastGraphic,forecastGraphicState,forecastGraphicKey,MAX_FORECAST_GRAPHIC_BYTES} from './forecast-graphic.js';
import {weatherSnapshotText} from "./weather-snapshot.js";
import {testTelegramConnection} from "./telegram-test.js";
import {queueTelegram,drainTelegram,telegramConfigured,telegramConfiguration,diagnoseTelegramGroups} from "./telegram-channel.js";
import { buildPushPayload } from "@block65/webcrypto-web-push";
import { validateIncident, dedupeIdentity, validateReport } from "./validate-incident.js";
import { runNativeMonitor,refreshWeatherVisual,isStationMaintenanceError } from "./native-monitor.js";
import { checkOfficialWarnings } from "./official-monitor.js";
import { composeSituationNews } from "./situation-news.js";
import { buildDetailedSituation } from "./situation-detailed.js";
import {fieldReportsForSituation} from "./field-reports.js";
import { checkRoadReports, roadSituation, acceptDiscoveredRoadReports } from "./road-monitor.js";
import { isPressReport } from "./road-discovery.js";
import { roadReportsForSituation } from "./road-evidence.js";
import {checkForecastBulletins,currentBulletin} from "./forecast-bulletins.js";
import {refreshForecast,currentForecast,forecastText} from "./inamhi-forecast.js";
import {checkUVForecast} from "./uv-forecast.js";
import {buildDailyReport} from "./daily-report.js";
import {runWazeMonitor,wazeStatus} from "./waze-monitor.js";

import {runInamhiStations,inamhiRainStatus} from './inamhi-stations.js';
import {runHydroReport} from './hydro-report-task.js';
import {fetchFloodWarnings} from './hydroviewer-source.js';
import {placeFromRow} from '../public/hydro-report.js';
const MAX_DEVICES = 20;
// Coordinador aislado: sólo episodios y recibos de lluvia de estaciones.
export class RainCoordinator extends RainCoordinatorBase{
  constructor(ctx,env){super(ctx,env,publishGroupedRain);}
}
export async function publishGroupedRain(env,raw){
  if(!rainMessageAboveThreshold(raw))throw Error('Lluvia agrupada inferior a 20 mm/h');
  const alert=validateIncident(raw);
  if(!alert?.rainReport||!/^lluvia-grupo-v1-/.test(raw.eventKey))throw Error('Reporte agrupado inválido');
  const hash=await sha256(dedupeIdentity(raw));
  alert.id=[hash.slice(0,8),hash.slice(8,12),hash.slice(12,16),hash.slice(16,20),hash.slice(20,32)].join('-');
  return {...await publishDocument(env,raw,alert),alert};
}
const MAX_INVITES = 50;
const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff"
};
const reply = (data, status = 200) => new Response(JSON.stringify(data), {status, headers: JSON_HEADERS});
const invalid = (message, status = 400) => reply({ok: false, error: message}, status);

function configured(env) {
  return Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY &&
    env.VAPID_SUBJECT && env.ENROLL_CODE && env.ADMIN_TOKEN &&
    env.SUBSCRIPTIONS && env.ALERTS);
}
function adminAuthorized(request, env) {
  return Boolean(env.ADMIN_TOKEN && request.headers.get("x-admin-token") === env.ADMIN_TOKEN);
}
async function jsonBodyLimited(request,maxBytes=750000){
  const announced=Number(request.headers.get("content-length")||0);
  if(announced>maxBytes)throw Error("Cuerpo demasiado grande");
  const reader=request.body?.getReader();
  if(!reader)throw Error("Cuerpo vacío");
  const decoder=new TextDecoder();let raw="";let bytes=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>maxBytes){await reader.cancel();throw Error("Cuerpo demasiado grande");}
      raw+=decoder.decode(value,{stream:true});
    }
    raw+=decoder.decode();
  }finally{reader.releaseLock();}
  const result=JSON.parse(raw);
  if(!result||typeof result!=="object"||Array.isArray(result))throw Error("JSON inválido");
  return result;
}
async function jsonBody(request) {
  const size = Number(request.headers.get("content-length") || 0);
  if (size > 12000) throw new Error("Solicitud demasiado grande.");
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Solicitud JSON vacía.");
  const decoder = new TextDecoder();
  let raw = "", bytes = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 12000) {
        await reader.cancel();
        throw new Error("Solicitud demasiado grande.");
      }
      raw += decoder.decode(value, {stream: true});
    }
    raw += decoder.decode();
  } finally { reader.releaseLock(); }
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error("Se requiere un objeto JSON.");
  return parsed;
}
async function sha256(value) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return "SD-" + Array.from(bytes, x => x.toString(16).padStart(2, "0")).join("").toUpperCase();
}
async function devices(env) {
  const list = await env.SUBSCRIPTIONS.list({prefix: "device:", limit: 100});
  return Promise.all(list.keys.map(async ({name}) => ({
    key: name, value: await env.SUBSCRIPTIONS.get(name, "json")
  })));
}
async function getInvite(env, code) {
  if (typeof code !== "string" || !/^SD-[0-9A-F]{36}$/i.test(code.trim())) return null;
  const digest=await sha256(code.trim().toUpperCase());
  const id = await env.SUBSCRIPTIONS.get("code:" + digest);
  if (!id) return null;
  const invite = await env.SUBSCRIPTIONS.get("invite:" + id, "json");
  // Una rotación invalida el código antiguo incluso si KV conserva su índice
  // durante unos segundos por consistencia eventual.
  return invite && !invite.revokedAt && (!invite.codeHash || invite.codeHash===digest)
    ?invite:null;
}
async function codeIndexes(env){
  const listing=await env.SUBSCRIPTIONS.list({prefix:"code:",limit:100});
  const entries=await Promise.all(listing.keys.map(async x=>({
    key:x.name,id:await env.SUBSCRIPTIONS.get(x.name)
  })));
  return entries;
}
async function adminList(env) {
  const [keys,records,indexes]=await Promise.all([
    env.SUBSCRIPTIONS.list({prefix: "invite:", limit: 100}),
    devices(env),codeIndexes(env)]);
  const people=await Promise.all(keys.keys.map(async x=>
    env.SUBSCRIPTIONS.get(x.name, "json")));
  const validCodeIds=new Set(indexes.filter(x=>x.id).map(x=>x.id));
  return {
    people: people.filter(Boolean).map(i => ({
      id: i.id, name: i.name, createdAt: i.createdAt,
      revokedAt: i.revokedAt||null, reactivatedAt:i.reactivatedAt||null,
      codeRetained:validCodeIds.has(i.id),
      devices: records.filter(d=>d.value?.inviteId===i.id).length
    })).sort((a,b) => b.createdAt.localeCompare(a.createdAt)),
    legacy: records.filter(d => d.value && !d.value.inviteId).map(d => ({key: d.key})),
    deviceCount: records.filter(d => d.value).length, maxDevices: MAX_DEVICES
  };
}
function validatedSubscription(value) {
  if (!value || typeof value.endpoint !== "string" || !value.keys ||
      typeof value.keys.auth !== "string" || typeof value.keys.p256dh !== "string") return null;
  let url;
  try { url = new URL(value.endpoint); } catch { return null; }
  const host = url.hostname;
  const allowed = ["web.push.apple.com", "fcm.googleapis.com",
    "updates.push.services.mozilla.com", "wns2.notify.windows.com"];
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash || !allowed.includes(host) ||
      value.endpoint.length > 2000 || value.keys.auth.length > 200 ||
      value.keys.p256dh.length > 300) return null;
  return {
    endpoint: value.endpoint,
    expirationTime: null,
    keys: {auth: value.keys.auth, p256dh: value.keys.p256dh}
  };
}
function publicAlert(alert) {
  return {
    id: alert.id, title: alert.title, body: alert.body, location: alert.location,
    source: alert.source, observedAt: alert.observedAt,
    recommendation: alert.recommendation, category: alert.category ?? null,
    importance: alert.importance ?? null, level: alert.level ?? null,
    report: alert.report ?? null,
    ...(alert.category==='reporte_hidrologico'&&alert.hydroReport?{hydroReport:alert.hydroReport}:{}),
    ...(alert.category==="pronostico_diario"&&alert.dailyForecast?{dailyForecast:alert.dailyForecast}:{}),
    ...(alert.category==="lluvia"&&alert.weatherSnapshot?{weatherSnapshot:alert.weatherSnapshot}:{}),
    ...(alert.category==='lluvia'&&alert.rainReport?{rainReport:alert.rainReport}:{}),
    roadSection: alert.roadSection ?? null,
    impact: alert.impact ?? null, status: alert.status ?? null,
    verificationReference: alert.verificationReference ?? null,
    ...(alert.wazePoint&&String(alert.source||"").startsWith("Waze App")?{
      wazePoint:alert.wazePoint}:{}),
    test: alert.test === true,
    ...(alert.dailyReport?{dailyReport:true}:{})
  };
}
// Solo presentación en el dispositivo. No altera Web Push, VAPID, TTL,
// destinatarios, permisos, umbrales ni el texto de otros tipos de alertas.
export function pushNotificationText(alert) {
  // Los avisos SAT muestran su categoría, flecha y centímetros; transporte intacto.
  if(alert.category==="ascenso_sat"||alert.category==="viento")return {title:alert.title,body:alert.body};
  if(alert.category==="lluvia")
    return {title:alert.title,body:alert.body+(alert.weatherSnapshot?"\n\n"+weatherSnapshotText(alert.weatherSnapshot):"")};
  return {
    title:alert.dailyReport ? alert.title : alert.report
      ? (alert.importance === "informativa" ? "🌦️ AVISO ENOS – SANTO DOMINGO"
         : "🚨 ALERTA ENOS – SANTO DOMINGO")
      : alert.title,
    body:alert.report
      ? (alert.title+" · "+alert.location+" · Toca para ver el reporte.").slice(0,210)
      : alert.body
  };
}
// Comunicados temporales aprobados por el administrador: entrega única por
// Push y Telegram el día indicado (hora de Ecuador). El detalle permanece en
// Situación › Novedades e incidentes como reporte de campo (72 h).
// Las marcas técnicas de entrega caducan; NO se escribe alert: ni historial de incidentes.
const TEMPORARY_BULLETINS=[
 {day:"2026-10-19",id:"alluriquin-deslizamiento-comunicado-20261019",keyPrefix:"temporary:alluriquin",
  title:"🟠 INFORMACIÓN PREVENTIVA | DESLIZAMIENTO EN ALLURIQUÍN",
  body:[
   "📍 Sector: Unión del Toachi, parroquia Alluriquín, cantón Santo Domingo.",
   "🌧️ Situación reportada: Las precipitaciones registradas durante la madrugada del 19/10/2026 habrían provocado un deslizamiento de tierra que afectó una vivienda, ocasionando el colapso de una de sus paredes.",
   "🏠 Afectaciones preliminares: 1 familia afectada y 1 vivienda afectada, ambas pendientes de evaluación.",
   "🚒 Acciones de respuesta: SNGR coordinó con la Unidad de Gestión de Riesgos del GAD Municipal la evaluación de daños y necesidades. El GAD Parroquial de Alluriquín confirmó el evento.",
   "📋 Situación al momento del reporte: La familia permanece en la vivienda afectada y no se reportan precipitaciones en el sector.",
   "⚠️ Recomendación preventiva: Evitar permanecer cerca de paredes afectadas y taludes inestables. Se recomienda la evaluación técnica de la seguridad de la vivienda y la coordinación de medidas de protección para sus ocupantes.",
   "Fuente: UMEVA / GAD Parroquial de Alluriquín – SNGR CZ4.",
   "Información preliminar sujeta a actualización."],
  location:"Unión del Toachi, Alluriquín, Santo Domingo",source:"UMEVA / GAD Parroquial Alluriquín – SNGR CZ4",
  recommendation:"Evitar permanecer cerca de paredes afectadas y taludes inestables."},
 {day:"2026-10-21",id:"luz-de-america-vendaval-20261021",keyPrefix:"temporary:luz-america-vendaval",
  title:"🌬️🏠 REPORTE INICIAL DE VENDAVAL · LUZ DE AMÉRICA",
  body:[
   "📍 Localización: Frente a la escuela 13 de Abril, parroquia Luz de América, cantón Santo Domingo, provincia Santo Domingo de los Tsáchilas – Zona 4.",
   "📅 Fecha y hora del evento: 21/10/2026 – 12:10.",
   "🌬️ Descripción: Producto de fuertes vientos, se produjo el desprendimiento del techo de una vivienda de dos pisos del sector.",
   "📡 Situación al corte: La familia permanece en la vivienda.",
   "🏠 Afectaciones reportadas: 1 familia afectada y 1 vivienda afectada — EN ATENCIÓN.",
   "🚒 Acciones de respuesta: El Cuerpo de Bomberos acudió al sitio, confirmó el evento y brindó recomendaciones. La SNGR coordinó con la UGR del GAD Santo Domingo la inspección del lugar y la evaluación de daños y necesidades.",
   "🕐 Corte de monitoreo: 21/10/2026 – 12:25.",
   "📋 Fuente: ECU 911 / Cuerpo de Bomberos / UMEVA. Reporte elaborado por: Juan Carlos Alulima – Operador SNGR CZ4.",
   "Información preliminar sujeta a actualización."],
  location:"Frente a la escuela 13 de Abril, Luz de América, Santo Domingo",
  source:"ECU 911 / Cuerpo de Bomberos / UMEVA – SNGR CZ4",
  recommendation:"Ante vientos fuertes, asegura techos y objetos sueltos, aléjate de árboles, postes y cubiertas inestables, y reporta emergencias al ECU 911."}
];
async function sendTemporaryAlluriquinBulletin(env,{now=new Date()}={}){
  const day=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Guayaquil",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
  const due=TEMPORARY_BULLETINS.filter(b=>b.day===day);
  if(!due.length)return {skipped:true};
  for(const b of due){
    const notice={id:b.id,category:"informacion_temporal",importance:"informativa",title:b.title,
      body:b.body.join("\n\n"),location:b.location,source:b.source,observedAt:now.toISOString(),
      recommendation:b.recommendation};
    // Envío Telegram mediante cola transitoria existente, con reintentos y deduplicación.
    const tgKey=b.keyPrefix+":telegram:queued";
    if(!await env.ALERTS.get(tgKey)){
      if(telegramConfigured(env)){
        await queueTelegram(env,notice,now.getTime());
        await env.ALERTS.put(tgKey,"1",{expirationTtl:3*86400});
        try{await drainTelegram(env,{now:now.getTime()});}catch{console.error("BCBSD_TEMPORARY_TELEGRAM_DRAIN_ERROR");}
      }
    }
    // Push informativo abre directamente Situación; sin URL de incidente histórico.
    const pushKey=b.keyPrefix+":push:attempted";
    if(!await env.ALERTS.get(pushKey)){
      await env.ALERTS.put(pushKey,"1",{expirationTtl:3*86400});
      try{
        const delivery=await sendToDevices(env,notice,b.id);
        console.info("BCBSD_TEMPORARY_PUSH",JSON.stringify({id:b.id,accepted:delivery.acceptedByPushService,failed:delivery.failed}));
      }catch{console.error("BCBSD_TEMPORARY_PUSH_ERROR");}
    }
  }
  return {ok:true};
}
async function sendToDevices(env, alert, receiptScope=null) {
  const list = await env.SUBSCRIPTIONS.list({prefix: "device:", limit: 100});
  const vapid = {
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
    subject: env.VAPID_SUBJECT
  };
  let sent = 0, failed = 0, alreadyAccepted = 0, skippedDisabled = 0;
  // Solo códigos agregados por proveedor. Nunca almacenar endpoints,
  // autenticadores, claves, identidad del teléfono ni cuerpos de respuesta.
  const failureCodes={};
  const countFailure=(hostname,kind)=>{
    const provider=["web.push.apple.com","fcm.googleapis.com",
      "updates.push.services.mozilla.com","wns2.notify.windows.com"]
      .includes(hostname)?hostname:"desconocido";
    const key=provider+":"+kind;
    failureCodes[key]=(failureCodes[key]||0)+1;
  };
  const keys = list.keys;
  for (let i = 0; i < keys.length; i += 4) {
    await Promise.all(keys.slice(i, i + 4).map(async item => {
      let provider="desconocido", stage="registro";
      try {
        const record = await env.SUBSCRIPTIONS.get(item.name, "json");
        if (!record) return;
        if (record.inviteId) {
          const owner = await env.SUBSCRIPTIONS.get("invite:" + record.inviteId, "json");
          if (!owner || owner.revokedAt) {
            // KV es eventualmente consistente: una lectura vacía de invitación
            // NO justifica eliminar la suscripción. Solo un acto explícito del
            // administrador o del usuario puede borrar un dispositivo.
            skippedDisabled++;
            return;
          }
        }
        const subscription = record.subscription || record;
        provider=new URL(subscription.endpoint).hostname;
        const receiptKey=receiptScope ? "delivery:device:"+receiptScope+":"+
          await sha256(item.name+"|"+subscription.keys.auth+"|"+subscription.keys.p256dh) : null;
        if(receiptKey && await env.ALERTS.get(receiptKey)){
          alreadyAccepted++;return;
        }
        stage="preparacion";
        const message = {
          data: JSON.stringify({
            // Mostrar directamente título/color/cuerpo de lluvia. El resto
            // conserva exactamente los textos que ya funcionaban.
            ...pushNotificationText(alert),
            url: alert.category==="informacion_temporal" ? "/?tab=cantonal" : "/?alert=" + encodeURIComponent(alert.id),
            tag: alert.id,
            ...(["radiacion_uv","pronostico_uv"].includes(alert.category)?{image:"/uv-proteccion.png"}:{})
          }),
          options: {ttl: 3600}
        };
        stage="cifrado_vapid";
        const payload = await buildPushPayload(message, subscription, vapid);
        stage="transporte_http";
        // Cloudflare Workers lanza TypeError al construir Request con
        // redirect:"error". "manual" no sigue redirecciones ni filtra VAPID
        // a otros orígenes; los 3xx se registran como fallo HTTP.
        const response = await fetch(subscription.endpoint, {...payload,
          signal: AbortSignal.timeout(10000), redirect: "manual"});
        if (response.ok) {
          sent++;
          // Una aceptación posterior recupera automáticamente el estado
          // lógico sin modificar la suscripción ni sus claves.
          await env.ALERTS.delete("push:rejected-device:"+await sha256(item.name));
          if(receiptKey)await env.ALERTS.put(receiptKey,new Date().toISOString(),{expirationTtl:14*86400});
        }
        else {
          failed++;
          countFailure(provider,"HTTP_"+response.status);
          // 404/410 indican una suscripción caducada, pero nunca borrarla
          // automáticamente: mantener registro para reparación y auditoría.
          if(response.status===404 || response.status===410){
            const deviceHash=await sha256(item.name);
            await env.ALERTS.put("push:rejected-device:"+deviceHash,
              JSON.stringify({httpStatus:response.status,checkedAt:new Date().toISOString()}),
              {expirationTtl:7*86400});
          }
        }
      } catch (error) {
        // Clasificación controlada, sin mostrar excepciones con datos sensibles.
        const kind=error?.name==="TimeoutError"||error?.name==="AbortError"?
          "timeout":/vapid/i.test(String(error?.message||""))?"vapid":
          /crypto|jwk|key|encrypt/i.test(String(error?.message||""))?"crypto":
          /fetch|network|connect/i.test(String(error?.message||""))?"red":
          "excepcion_"+String(error?.name||"desconocida").slice(0,30);
        const safeCode=stage+":"+kind;
        countFailure(provider,safeCode);
        console.error("Fallo entrega Web Push",provider,safeCode);
        failed++;
      }
    }));
  }
  return {subscribed: keys.length, acceptedByPushService: sent, failed,
    expiredRemoved: 0,skippedDisabled,failureCodes,
    ...(receiptScope?{alreadyAccepted}: {})};
}

// Los avisos documentales vigentes se comprueban por destinatario. Una entrega
// aceptada a otro teléfono no bloquea dispositivos nuevos o envíos rechazados.
async function publishDocument(env,raw,validated){
  const scope=await sha256(dedupeIdentity(raw));
  const key="delivery:document:"+scope;
  const daily=/^reporte-diario-\d{4}-\d{2}-\d{2}$/.test(raw.eventKey);
  if(daily)validated.dailyReport=true;
  let saved=await env.ALERTS.get(key,"json");
  const isNew = !saved?.alert;
  if(isNew){
    // La identidad del evento ya está en scope. Un título repetido no demuestra
    // que una advertencia nueva sea el mismo evento meteorológico.
    const alert={...validated,publishedAt:new Date().toISOString()};
    saved={alert};
  }
  const changed = daily && (JSON.stringify(saved.alert.report)!==JSON.stringify(validated.report) ||
    saved.alert.body!==validated.body || !saved.alert.dailyReport);
  const changedRain=raw.category==='lluvia'&&raw.rainReport&&
    JSON.stringify(saved.alert.rainReport)!==JSON.stringify(validated.rainReport);
  if(daily){
    saved.alert.report=validated.report;saved.alert.body=validated.body;saved.alert.dailyReport=true;
  }
  if(changedRain){
    saved.alert.rainReport=validated.rainReport;saved.alert.body=validated.body;
    saved.alert.title=validated.title;saved.alert.level=validated.level;
    saved.alert.importance=validated.importance;saved.alert.recommendation=validated.recommendation;
  }
  if(isNew || changed || changedRain){
    // Publicar el detalle antes del Push, escribiendo cada clave una sola vez.
    await env.ALERTS.put("alert:"+saved.alert.id,JSON.stringify(saved.alert),{expirationTtl:14*86400});
    await env.ALERTS.put(key,JSON.stringify(saved),{expirationTtl:14*86400});
  }
  await queueTelegram(env,saved.alert);
  const delivery=await sendToDevices(env,saved.alert,scope);
  saved.lastAttemptAt=new Date().toISOString();saved.delivery=delivery;
  await env.ALERTS.put(key+":status",JSON.stringify({lastAttemptAt:saved.lastAttemptAt,delivery}),{expirationTtl:14*86400});
  return {ok:true,duplicate:delivery.acceptedByPushService===0 && delivery.failed===0 &&
    delivery.alreadyAccepted>0,alertId:saved.alert.id,delivery};
}

function monitoredSource(eventKey) {
  if (typeof eventKey !== "string") return null;
  const rainUpdate=eventKey.match(/^lluvia-(ambient-(?:1|2|3|5|6))-ciclo-\d+-categoria-(\d)-actualizacion-\d+$/);
  if(rainUpdate)return {kind:"lluvia",id:rainUpdate[1],rank:Number(rainUpdate[2]),rise:true};
  const rain = eventKey.match(/^lluvia-(ambient-(?:1|2|3|5|6))-ciclo-\d+-categoria-(\d)$/);
  if (rain) return {kind:"lluvia",id:rain[1],rank:Number(rain[2])};
  const uv = eventKey.match(/^uv-(ambient-(?:1|2|3|5|6))-ciclo-\d+-categoria-(\d)$/);
  if (uv) return {kind:"uv",id:uv[1],rank:Number(uv[2])};
  const rise = eventKey.match(/^sat-(101|102)-ascenso-\d+$/);
  if (rise) return {kind:"sat",id:rise[1],rank:1,rise:true};
  const sat = eventKey.match(/^sat-(101|102)-ciclo-\d+$/);
  if (sat) return {kind:"sat",id:sat[1],rank:1};
  return null;
}
// Avisos externos que Cloudflare emite por su cuenta. Devuelve el motivo
// (texto) si debe descartarse, o null si el respaldo debe publicarlo.
export function backupCoveredKind(raw){
  const key=String(raw?.eventKey||"");
  if(raw?.category==="ascenso_sat"||/^sat-(?:101|102)-/.test(key))return "sat";
  if(raw?.category==="lluvia"&&/^lluvia-ambient-/.test(key))return "lluvia";
  if(raw?.category==="radiacion_uv"||/^uv-ambient-/.test(key))return "uv";
  if(raw?.category==="alerta_oficial"&&/^(?:cap|fin|pdf)-/.test(key))return "inamhi";
  return null;
}
async function coveredByCloudflare(env,raw,now=Date.now()){
  const kind=backupCoveredKind(raw);
  if(!kind)return null;
  const fresh=(stamp,max)=>{const t=Date.parse(stamp);return Number.isFinite(t)&&t<=now+300000&&now-t<=max*60000;};
  if(kind==="inamhi"){
    const official=await env.ALERTS.get("official:cap-last","json");
    return fresh(official?.checkedAt,15)?kind:null;
  }
  const native=await env.ALERTS.get("native:last-monitor","json");
  if(!fresh(native?.consultedAt,15))return null;
  // Un SAT sin lectura en Cloudflare deja pasar el aviso del respaldo.
  if(kind==="sat"){
    const id=/^sat-(101|102)-/.exec(String(raw.eventKey||""))?.[1]||(/SAT 3/.test(raw.title||"")?"102":"101");
    if(native?.sources?.[id==="101"?"sat2":"sat3"]!==true)return null;
  }
  return kind;
}
async function publishMonitored(env, raw) {
  // Orden del administrador (21/10/2026): solo comunicados oficiales. Ninguna
  // vía (vial, pronóstico vía prensa, respaldo GitHub) publica noticias de diarios.
  // Las correcciones de publicaciones anteriores sí deben llegar.
  if(isPressReport(raw)&&!/^vial-correccion-/.test(raw.eventKey||""))return {ok:true,duplicate:true,filteredPress:true,delivery:{acceptedByPushService:0,failed:0}};
   // Nunca reenviar avisos UV individuales heredados desde GitHub u otras fuentes.
   if(raw.category==='radiacion_uv'||raw.category==='pronostico_uv')return {ok:true,duplicate:true,filteredUV:true,delivery:{acceptedByPushService:0,failed:0}};
  // El respaldo de GitHub aún puede remitir avisos individuales antiguos.
  // Sólo esos eventos de lluvia de estaciones pasan al coordinador; SAT,
  // combinaciones y las demás categorías no atraviesan este filtro.
  if(env.RAIN_COORDINATOR&&env.RAIN_GROUP_ENABLED!=='false'&&raw.category==='lluvia'&&
    /^(?:publica-)?lluvia-(?:ambient-(?:1|2|3|5|6)|public-(?:garita5|santaclara4|concordia))-ciclo-/.test(raw.eventKey||''))
    return {ok:true,duplicate:true,groupedRain:true,delivery:{acceptedByPushService:0,failed:0}};
  if(!rainMessageAboveThreshold(raw))return {ok:true,duplicate:true,filteredByThreshold:true,delivery:{acceptedByPushService:0,failed:0}};
  const alert = validateIncident(raw);
  if (!alert) throw Error("La lectura no pasó la validación de incidentes");
  // Unicamente Waze: conservar punto certificado por el lector del feed,
  // sin modificar el esquema, umbrales o contenido de los otros monitores.
  const point=raw.wazePoint;
  if(/^vial-waze-/.test(raw.eventKey)&&String(raw.source||"").startsWith("Waze App")&&
    Number.isFinite(point?.lat)&&Number.isFinite(point?.lon)&&
    point.lat>=-0.8&&point.lat<=0.3&&point.lon>=-79.8&&point.lon<=-78.8){
    alert.wazePoint={lat:point.lat,lon:point.lon};
  }
  if(raw.category==="viento"||["monitoreo_inactivo","monitoreo_recuperado"].includes(raw.category) || raw.category==="alerta_oficial" || raw.category==="actualizacion_pronostico" || raw.category==="pronostico_uv" || raw.category==="pronostico_diario" || raw.eventKey.startsWith("publica-") || raw.eventKey.startsWith("vial-") || raw.eventKey.startsWith("territorial-"))
    return publishDocument(env,raw,alert);
  const scope = monitoredSource(raw.eventKey);
  const guardKey = scope ? "canonical:"+scope.kind+":"+scope.id : null;
  const previous = guardKey ? await env.ALERTS.get(guardKey,"json") : null;
  if (scope && !scope.rise && previous && previous.eventKey!==raw.eventKey && Date.now()-Date.parse(previous.sentAt)<3*3600*1000 &&
      Date.now()-Date.parse(previous.sentAt)>=0 && previous.rank>=scope.rank) {
    // Evitar el bloqueo de una lluvia nueva dentro de 3 horas cuando ya
    // existió una lectura de cero, o tras una recuperación confirmada del SAT.
    const native=await env.ALERTS.get("native:state","json");
    const stateGroup=scope.kind==="lluvia"?"rain":scope.kind;
    const record=native?.[stateGroup]?.[scope.id];
    const resetAt=scope.kind==="sat"?record?.lastBelowObserved:record?.lastZeroObserved;
    const freshEpisode=resetAt && Number.isFinite(Date.parse(resetAt)) &&
      Date.parse(resetAt)>Date.parse(previous.observedAt) &&
      Date.parse(raw.observedAt)>Date.parse(resetAt);
    if(!freshEpisode)
      return {ok:true,duplicate:true,delivery:{acceptedByPushService:0}};
  }
  const dedupe="dedupe:"+await sha256(dedupeIdentity(raw));
  if (await env.ALERTS.get(dedupe))
    return {ok:true,duplicate:true,delivery:{acceptedByPushService:0}};
  const receipt=scope?await publishDocument(env,raw,alert):null;
  const delivery=receipt?.delivery||await publish(env,alert);
  if (delivery.acceptedByPushService>0 && !delivery.failed) {
    await env.ALERTS.put(dedupe,"1",{expirationTtl:6*3600});
    if (guardKey) await env.ALERTS.put(guardKey,JSON.stringify({
      sentAt:new Date().toISOString(),rank:scope.rank,observedAt:alert.observedAt,eventKey:raw.eventKey
    }),{expirationTtl:3*3600});
  }
  return receipt||{ok:true,duplicate:false,alertId:alert.id,delivery};
}

async function publish(env, alert) {
  // Guardar el aviso ANTES de enviarlo: el teléfono puede abrirlo inmediatamente.
  await env.ALERTS.put("alert:" + alert.id, JSON.stringify({
    ...alert, publishedAt: new Date().toISOString()
  }), {expirationTtl: 14 * 86400});
  await queueTelegram(env,alert);
  return sendToDevices(env, alert);
}

const application = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);

    if (request.method === "POST") {
      const origin = request.headers.get("origin");
      if (origin && origin !== url.origin) return invalid("Origen no permitido.", 403);
      if (path!=="/api/admin/forecast-graphic" && !(request.headers.get("content-type") || "").includes("application/json")) {
        return invalid("Se requiere JSON.", 415);
      }
    }
    if(path==="/api/inamhi/hydroviewer-alerts" && request.method==="GET"){
      // Alertas oficiales por tramo (Martin mvt_hydroviewer_warnings_points). La ruta
      // anterior del servicio INAMHI no existía (HTTP 404 → 503 en la aplicación).
      const now=Date.now();
      let flood=await env.ALERTS?.get('hydro:flood','json').catch(()=>null);
      let stale=false;
      if(!flood||now-Date.parse(flood.checkedAt)>3*3600000){
        try{flood=await fetchFloodWarnings({now});await env.ALERTS?.put('hydro:flood',JSON.stringify(flood),{expirationTtl:3*86400});}
        catch{stale=!!flood;}
      }
      if(!flood)return reply({ok:false,source:'INAMHI Hydroviewer',alerts:[],error:'Servicio oficial temporalmente no disponible'},503);
      const alerts=Object.entries(flood.reaches).map(([id,levels])=>[Number(id),levels]).filter(([id])=>REACH_IDS.has(id)).map(([id,levels])=>{
        const row=placeRow(id),place=placeFromRow(row),pt=flood.points?.[id]||[];
        return {comid:id,river:place?.label||'Río sin nombre oficial',sector:place?.parish||String(row?.sector||''),
          lon:pt[0]??null,lat:pt[1]??null,days:levels.map((level,i)=>({day:i+1,level})),level:Math.max(...levels)};
      }).filter(x=>x.level>=2).sort((a,b)=>b.level-a.level||a.days.findIndex(d=>d.level>=2)-b.days.findIndex(d=>d.level>=2)).slice(0,120);
      return reply({ok:true,source:'INAMHI Hydroviewer · alertas puntuales',date:flood.runDate,checkedAt:flood.checkedAt,
        alerts,scope:'Tramos territoriales del catálogo BCB-SD',...(stale?{stale:true}:{})});
    }
    if(path==="/api/inamhi/hydro-report" && request.method==="GET"){
      const [report,status]=await Promise.all(['hydro:report','hydro:status'].map(k=>env.ALERTS?.get(k,'json').catch(()=>null)));
      if(!report)return reply({ok:false,available:false,error:'Reporte hidrológico aún no generado',status},503);
      return reply({ok:true,available:true,stale:Date.now()-Date.parse(report.checkedAt)>3*3600000,report,status});
    }
    if (path === "/api/health" && request.method === "GET")
      return reply({ok: true, configured: configured(env), maxDevices: MAX_DEVICES, version: "0.2.0-audit-20261013"});

    if (!env.ALERTS) return invalid("Almacén de alertas sin configurar.", 503);

    // Puente opcional de SOLO LECTURA: un secreto independiente del admin.
    // No concede permisos para publicar, modificar suscripciones ni administrar SAT.
    // Sin CHATGPT_BRIDGE_TOKEN la ruta permanece cerrada (404).
    if((path==="/api/integrations/chatgpt/summary" ||
        path==="/api/integrations/claude/summary") && request.method==="GET"){
      const bridgeSecret=path.includes("/claude/")?env.CLAUDE_BRIDGE_TOKEN:env.CHATGPT_BRIDGE_TOKEN;
      if(!bridgeSecret)return invalid("Integración no configurada.",404);
      const auth=request.headers.get("authorization")||"";
      if(auth!=="Bearer "+bridgeSecret)
        return invalid("Autorización de integración requerida.",401);
      const now=Date.now();
      const [instrumental,monitor,roads,official,forecast]=await Promise.all([
        env.ALERTS.get("native:weather-visual","json"),
        env.ALERTS.get("native:last-monitor","json"),
        env.ALERTS.get("road:latest","json"),
        env.ALERTS.get("official:latest","json"),
        env.ALERTS.get("forecast:latest","json")
      ]);
      const stationData=Array.isArray(instrumental?.stations)
        ?instrumental.stations.map(x=>({
          id:x.id,name:x.name,observedAt:x.observedAt,
          hourlyRainMm:x.hourlyRainMm,rainRateMmH:x.rainRateMmH??null,
          category:x.rainLevel??null
        })).filter(x=>typeof x.id==="string").slice(0,5):[];
      const roadData=roadReportsForSituation(roads,new Date(now))
        .map(r=>({id:r.id,title:r.title,status:r.status,location:r.location,
          source:r.source,publishedAt:r.publishedAt||null,
          evidenceReceivedAt:r.evidenceReceivedAt||null,
          basis:r.basis,revision:r.revision||null}))
        .slice(0,10);
      return new Response(JSON.stringify({
        ok:true,readOnly:true,generatedAt:new Date(now).toISOString(),
        weather:{checkedAt:instrumental?.generatedAt||null,stations:stationData,
          stale:!Number.isFinite(Date.parse(instrumental?.generatedAt))||
            now-Date.parse(instrumental.generatedAt)>5*60000},
        monitoring:{lastCheckedAt:monitor?.consultedAt||null,
          sources:monitor?.sources||null},
        roads:{checkedAt:roads?.checkedAt||null,
          stale:!Number.isFinite(Date.parse(roads?.checkedAt))||
            now-Date.parse(roads.checkedAt)>30*60000,
          reports:roadData},
        official:{lastCheckedAt:official?.checkedAt||null},
        forecast:{checkedAt:forecast?.checkedAt||null}
      }),{status:200,headers:{"content-type":"application/json; charset=utf-8",
        "cache-control":"no-store","x-content-type-options":"nosniff"}});
    }

    // Franja gráfica INAMHI. El PNG es cargado exclusivamente por una tarea
    // autorizada que verifica fecha y procedencia; consultar jamás genera Push.
    // Compatibilidad del endpoint histórico: ya NO existe captura programada.
    // GH_DISPATCH_TOKEN puede seguir guardado como secreto, sin activarla.
    if(path==='/api/forecast-graphic/status'&&request.method==='GET')
      return reply({...await forecastGraphicState(env),captureTrigger:{configured:false,
        mode:'desactivado_inamhi_solo_texto',
        last:await env.ALERTS.get('forecast:graphic-dispatch:last','json')}});
    if(path==='/api/forecast-graphic'&&request.method==='GET'){
      const date=url.searchParams.get('date');
      const state=await forecastGraphicState(env,{date});
      if(!state.available)return invalid('Pronóstico gráfico oficial no disponible para esa fecha.',404);
      const img=await env.ALERTS.get(forecastGraphicKey(date),'arrayBuffer');
      if(!img)return invalid('Imagen del pronóstico no disponible.',404);
      return new Response(img,{status:200,headers:{
        'content-type':'image/png','cache-control':'public, max-age=120',
        'x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; sandbox"
      }});
    }
    if(path==='/api/admin/forecast-graphic'&&request.method==='POST'){
      if(!adminAuthorized(request,env))return invalid('Acceso de administrador requerido.',401);
      if(!String(request.headers.get('content-type')||'').startsWith('image/png'))
        return invalid('Imagen PNG requerida.',415);
      const declared=Number(request.headers.get('content-length')||0);
      if(declared>MAX_FORECAST_GRAPHIC_BYTES)return invalid('Imagen PNG demasiado grande.',413);
      const parts=[],reader=request.body?.getReader();if(!reader)return invalid('Imagen vacía.');
      let total=0;
      try{
        for(;;){
          const {done,value}=await reader.read();
          if(done)break;
          total+=value.byteLength;
          if(total>MAX_FORECAST_GRAPHIC_BYTES){await reader.cancel();return invalid('Imagen demasiado grande.',413);}
          parts.push(value);
        }
      }catch{return invalid('Transferencia de imagen fallida.',400)}
      finally{reader.releaseLock()}
      const bytes=new Uint8Array(total);let offset=0;
      for(const p of parts){bytes.set(p,offset);offset+=p.byteLength;}
      const result=await saveForecastGraphic(env,{
        date:request.headers.get('x-forecast-date'),
        source:request.headers.get('x-forecast-source'),bytes
      });
      return reply(result,result.ok?200:422);
    }
    if(path==="/api/forecast" && request.method==="GET"){
      const [record,check]=await Promise.all([env.ALERTS.get("forecast:latest","json"),
        env.ALERTS.get("forecast:last-check","json")]);
      const forecast=currentForecast(record,new Date());
      return reply({ok:true,forecast,pending:!forecast,lastCheckedAt:check?.checkedAt||null,
        description:forecastText(forecast,new Date()),errors:check?.errors||[]});
    }
    if(path==="/api/uv-forecast/status" && request.method==="GET"){
      const status=await env.ALERTS.get("forecast:uv-status","json");
      return reply({ok:true,threshold:7,comparison:">=",type:"pronostico",status,
        schedule:"Índice UV integrado en el pronóstico diario INAMHI; sin notificaciones UV independientes",notificationsEnabled:false});
    }
    if(path==="/api/forecast-updates/status" && request.method==="GET"){
      const [record,status]=await Promise.all([env.ALERTS.get("forecast:bulletin-latest","json"),env.ALERTS.get("forecast:bulletin-status","json")]);
      return reply({ok:true,bulletin:currentBulletin(record),status,schedule:"Cada 5 minutos; independiente de los informes de Situación"});
    }
    if(path==="/api/admin/check-forecast-bulletins" && request.method==="POST"){
      if(!adminAuthorized(request,env))return invalid("Acceso de administrador requerido.",401);
      return reply({ok:true,status:await checkForecastBulletins(env,{publish:alert=>publishMonitored(env,alert)})});
    }
    if(path==="/api/forecast-daily/status" && request.method==="GET")
      return reply({ok:true,enabled:true,schedule:"08:00 America/Guayaquil",status:await env.ALERTS.get("forecast:daily-status","json")});
    if(path==="/api/daily/status" && request.method==="GET"){
      return reply({ok:true,enabled:true,schedule:"08:00 America/Guayaquil",
        type:"pronostico_diario_inamhi",status:await env.ALERTS.get("forecast:daily-status","json"),
        message:"Pronóstico diario oficial INAMHI activo; entrega automática con identificador único por fecha y reintentos."});
    }
    if(path==="/api/daily/preview" && request.method==="GET")
      return reply({ok:true,...await buildDailyReport(env),notificationSent:false});
    if(path==="/api/admin/check-forecast" && request.method==="POST"){
      if(!adminAuthorized(request,env))return invalid("Acceso de administrador requerido.",401);
      return reply({ok:true,status:await refreshForecast(env),notificationSent:false});
    }

    // Diagnóstico público exclusivamente instrumental; sin claves, suscripciones
    // ni datos personales. El reporte identifica por qué no nació un aviso.
    if(path==="/api/admin/test-telegram" && request.method==="POST"){
      if(!adminAuthorized(request,env))return invalid("Administrador requerido.",401);
      let body;try{body=await jsonBody(request);}catch{return invalid("Solicitud JSON incorrecta.");}
      const result=await testTelegramConnection(env,{runId:body.runId,expectedChats:body.expectedChats});
      return reply(result,result.ok?200:400);
    }
    if(path==="/api/admin/telegram-group-diagnostics" && request.method==="POST"){
      if(!adminAuthorized(request,env))return invalid("Administrador requerido.",401);
      return reply({ok:true,diagnostic:await diagnoseTelegramGroups(env)});
    }
    if(path==="/api/telegram/status" && request.method==="GET"){
      return reply({ok:true,configured:telegramConfigured(env),configuration:telegramConfiguration(env),
        status:await env.ALERTS.get("telegram:status","json"),
        lastTest:await env.ALERTS.get("telegram:last-test","json")});
    }
    if (path === "/api/diagnostico-lluvia" && request.method === "GET") {
      const check=await env.ALERTS.get("native:rain-diagnostics","json");
      if(!check?.checkedAt || !Array.isArray(check.stations))
        return reply({ok:true,diagnostic:null,
          message:"Todavía no existe diagnóstico de precipitaciones."});
      const at=Date.parse(check.checkedAt);
      const age=Number.isFinite(at)?Math.max(0,Math.floor((Date.now()-at)/60000)):null;
      const [lastAttempt,lastFailed]=await Promise.all([
        env.ALERTS.get("native:rain-last-push:ambient-6","json"),
        env.ALERTS.get("native:rain-last-failed-push:ambient-6","json")]);
      return reply({ok:true,diagnostic:check,ageMinutes:age,
        lastAlluriquinPush:lastAttempt||null,lastAlluriquinFailedPush:lastFailed||null,
        stale:age===null||age>3,
        advisory:"0 mm significa cero lluvia medida en la estación; no garantiza ausencia en toda la parroquia. Una aceptación Push no confirma recepción física."});
    }

    if(path==="/api/river-visual" && request.method==="GET")
      return reply(await riverVisual(env));
    if(path==="/api/monitor-availability/status" && request.method==="GET"){
      return reply({ok:true,status:await env.ALERTS.get("availability:status","json")});
    }
    if (path === "/api/vigilancia/status" && request.method === "GET") {
      const status = await env.ALERTS.get("native:last-monitor","json");
      const checked = Date.parse(status?.consultedAt);
      const age = Number.isFinite(checked) && checked <= Date.now()+300000 ?
        Math.max(0,Math.floor((Date.now()-checked)/60000)) : null;
      const publicStationState=await publicWeatherStatus(env,new Date());
      const complementaryStationsChecked=(publicStationState.stations||[]).filter(s=>
        s.stale===false&&typeof s.observedAt==="string"&&
        Number.isFinite(Date.parse(s.observedAt))&&
        Number.isFinite(s.hourlyRain)).length;
      const errors=status?.errors?.slice(0,10)||[];
      const stations=status?.sources?.weather??0;
      const sat2=status?.sources?.sat2===true;
      const sat3=status?.sources?.sat3===true;
      const stale=age===null||age>3;
      // Estación individual sin lectura (p. ej. en mantenimiento): se informa en
      // stationsWithoutReading, pero no invalida la vigilancia si SAT 2, SAT 3 y
      // al menos una estación BCB-SD tienen lectura válida.
      const stationsWithoutReading=stations>0?errors.filter(isStationMaintenanceError)
        .map(e=>e.replace(/^estación /,"").replace(/ sin lectura válida$/,"")):[];
      const blockingErrors=errors.filter(e=>!(stations>0&&isStationMaintenanceError(e)));
      const sourcesVerified=stations>0&&sat2&&sat3;
      const dataErrors=blockingErrors.filter(e=>!e.startsWith("Push ") && !e.startsWith("Error envío "));
      const sensorHealth=sourcesVerified&&dataErrors.length===0;
      const operational=!stale&&sensorHealth&&blockingErrors.length===0;
      const delivery=status?.delivery||[];
      const rainCheck=await env.ALERTS.get("native:rain-diagnostics","json");
      const alluriquin=rainCheck?.checkedAt && status?.consultedAt &&
        rainCheck.checkedAt===status.consultedAt && Array.isArray(rainCheck.stations)
        ?rainCheck.stations.find(x=>x.id==="ambient-6")||null:null;
      const [lastRainPush,lastFailedRainPush]=await Promise.all([
        env.ALERTS.get("native:rain-last-push:ambient-6","json"),
        env.ALERTS.get("native:rain-last-failed-push:ambient-6","json")]);
      return reply({ok:true,monitor:"Cloudflare cron autónomo",
        alluriquin,lastRainPush:lastRainPush||null,lastFailedRainPush:lastFailedRainPush||null,
        lastCheckedAt:status?.consultedAt||null,minutesSinceCheck:age,
        stale,operational,sourcesVerified,sensorHealth,
        lastVerifiedAt:status?.lastVerifiedAt || (sensorHealth?status?.consultedAt:null),
        stationsMonitored:8,stationsBcbTotal:5,stationsComplementaryTotal:3,
        complementaryStationsChecked,
        stationsChecked:status?.sources?.weather??null,stationsWithoutReading,
        sat2Verified:sat2,sat3Verified:sat3,
        uv:status?.uv||null,availability:status?.availability||null,
        newCandidates:status?.candidates??null,
        acceptedPush:status?.consultedAt?delivery.reduce((sum,item)=>sum+(item.accepted||0),0):null,
        failedPush:delivery.reduce((sum,item)=>sum+(item.failed||0),0),
        providerFailures:delivery.reduce((all,item)=>{
          for(const [code,count] of Object.entries(item.providerFailures||{}))
            all[code]=(all[code]||0)+count;
          return all;
        },{}),
        duplicateAlerts:delivery.filter(item=>item.duplicate).length,
        unacceptedAlerts:delivery.filter(item=>!item.duplicate && !(item.accepted>0)).length,
        errors,officialSources:"INAMHI (CAP, avisos de corto plazo y boletín numerado publicado en Alertas Ecuador) se consulta cada 5 min en Cloudflare. Las novedades territoriales y publicaciones de la SNGR se revisan cada 3 h en GitHub; el estado de alertas SNGR (colores y declaratorias) no está automatizado. GitHub además respalda SAT y estaciones solo cuando Cloudflare no responde."});
    }

    // Autodiagnóstico del cifrado, SIN enviar nada a Apple/FCM ni publicar
    // alertas. Se limita a un dispositivo por proveedor y exige ADMIN_TOKEN.
    if(path==="/api/admin/diagnose-push" && request.method==="POST"){
      if(!adminAuthorized(request,env))return invalid("Administrador requerido.",401);
      const keys=await env.SUBSCRIPTIONS.list({prefix:"device:",limit:100});
      const providers=new Set(),result=[];
      for(const item of keys.keys){
        if(result.length>=4)break;
        const row=await env.SUBSCRIPTIONS.get(item.name,"json");
        const subscription=row?.subscription||row;
        if(!subscription)continue;
        const checked=validatedSubscription(subscription);
        if(!checked){result.push({provider:"desconocido",phase:"suscripcion",ok:false});
          continue;}
        const hostname=new URL(checked.endpoint).hostname;
        if(providers.has(hostname))continue;
        providers.add(hostname);
        try{
          const encrypted=await buildPushPayload({
            data:"BCBSD diagnostico local sin envio, no es una alerta",
            options:{ttl:60}
          },checked,{
            publicKey:env.VAPID_PUBLIC_KEY,
            privateKey:env.VAPID_PRIVATE_KEY,
            subject:env.VAPID_SUBJECT
          });
          // Construir Request es una prueba local: NO hace ninguna petición.
          // Ayuda a separar encabezados/cuerpo inválidos de problemas de red.
          const candidates=[
            ["metodo_y_cuerpo",{method:encrypted.method,body:encrypted.body}],
            ["con_encabezados",{...encrypted}],
            ["con_timeout",{...encrypted,signal:AbortSignal.timeout(10000)}],
            ["con_redireccion_no_soportada",{...encrypted,redirect:"error"}],
            ["seguro_manual",{...encrypted,signal:AbortSignal.timeout(10000),redirect:"manual"}]
          ];
          const checks=[];
          for(const [variant,options] of candidates){
            try{
              new Request(checked.endpoint,options);
              checks.push({variant,ok:true});
            }catch(requestError){
              checks.push({variant,ok:false,errorType:
                String(requestError?.name||"Error").slice(0,35)});
            }
          }
          result.push({provider:hostname,phase:"cifrado_vapid",
            ok:!!encrypted?.body&&!!encrypted?.headers,requestVariants:checks});
        }catch(error){
          const message=String(error?.message||"");
          result.push({provider:hostname,phase:"cifrado_vapid",ok:false,
            errorType:String(error?.name||"Error").slice(0,35),
            errorClass:/vapid/i.test(message)?"vapid":
              /crypto|jwk|key|encrypt/i.test(message)?"clave_o_cripto":
              /base64|decode|atob/i.test(message)?"codificacion":
              /import|export/i.test(message)?"importacion":"no_clasificado"});
        }
      }
      return reply({ok:true,sent:false,notificationSent:false,examined:result.length,
        details:result,explanation:"Prueba exclusivamente criptográfica; no hace POST a proveedores Push."});
    }

    // Acceso privado usado por el despliegue para actualizar avisos oficiales
    // inmediatamente, sin esperar a la siguiente ejecución del cron.
    // Antirrepetición persistida: no vuelve a avisar por el mismo evento.
    if (path === "/api/admin/check-official" && request.method === "POST") {
      if (!adminAuthorized(request,env))return invalid("Acceso de administrador requerido.",401);
      const status=await checkOfficialWarnings(env,{
        now:new Date(),publish:alert=>publishMonitored(env,alert)
      });
      return reply({ok:true,status});
    }

    if(path==="/api/wind/status" && request.method==="GET"){
      const status=await env.ALERTS.get("native:wind-diagnostics","json");
      const age=status?.checkedAt?Math.max(0,Math.floor((Date.now()-Date.parse(status.checkedAt))/60000)):null;
      return reply({ok:true,status,ageMinutes:age,stale:age===null||age>20});
    }
    if (path === "/api/road/status" && request.method === "GET") {
      const state=await env.ALERTS.get("road:latest","json");
      const age=state?.checkedAt?Math.max(0,Math.floor((Date.now()-Date.parse(state.checkedAt))/60000)):null;
      const reports=roadReportsForSituation(state,new Date());
      return reply({ok:true,lastCheckedAt:state?.checkedAt||null,ageMinutes:age,
        stale:age===null||age>20,
        reports,documentedFallback:reports.some(r=>r.basis==="documentado; no revalidado en vivo"),
        errors:state?.errors||[],sourceChecks:state?.sourceChecks||[],discovery:state?.discovery||null,delivery:state?.delivery||[],
        coverage:"Reportes documentados con fechas y fuente. No confirman cierre o reapertura en tiempo real."});
    }
    // Waze: consulta solo para administración; no altera la interfaz ni expone el feed privado.
    if(path==="/api/admin/waze/status" && request.method==="GET"){
      if(!adminAuthorized(request,env))return invalid("Acceso de administrador requerido.",401);
      return reply(await wazeStatus(env));
    }
    if(path==="/api/admin/check-waze" && request.method==="POST"){
      if(!adminAuthorized(request,env))return invalid("Acceso de administrador requerido.",401);
      return reply({ok:true,status:await runWazeMonitor(env,{force:true,
        publish:alert=>publishMonitored(env,alert)})});
    }
    if(path==="/api/admin/check-roads" && request.method==="POST"){
      if(!adminAuthorized(request,env))return invalid("Acceso de administrador requerido.",401);
      return reply({ok:true,status:await checkRoadReports(env,{publish:alert=>publishMonitored(env,alert)})});
    }
    if(path==="/api/admin/road-reports" && request.method==="POST"){
      if(!adminAuthorized(request,env))return invalid("Acceso de administrador requerido.",401);
      try{return reply({ok:true,status:await acceptDiscoveredRoadReports(env,await jsonBody(request),{
        publish:alert=>publishMonitored(env,alert)})});}catch(e){return invalid(String(e.message),400);}
    }
    if(path==="/api/admin/retract-road-errors"&&request.method==="POST"){
      if(!adminAuthorized(request,env))return invalid("Acceso de administrador requerido.",401);
      let options;
      try{options=await jsonBody(request);}catch{return invalid("Solicitud JSON incorrecta.",400);}
      // Limitar cada corte a 25 claves: escanear todo el historial dentro del
      // mismo request agotaba el tiempo o las subconsultas de Cloudflare.
      const cursor=options.cursor;
      if(cursor!=null&&(typeof cursor!=="string"||cursor.length>2048||
          !/^[a-zA-Z0-9_+\/=:-]+$/.test(cursor)))return invalid("Cursor inválido.",400);
      const page=await env.ALERTS.list({prefix:"alert:",limit:25,...(cursor?{cursor}:{})});
      const corrected=[],errors=[];let skippedAlreadyCorrected=0;
      for(const item of page.keys){
        try{
          const alert=await env.ALERTS.get(item.name,"json");
          if(!alert||!/^✅ (?:AVENIDA ESMERALDAS|LAS MERCEDES–LOS BANCOS) · HABILITACIÓN REPORTADA$/.test(alert.retractedOriginal?.title||alert.title)||
            !/^https:\/\/(?:www\.)?eldiario\.ec\//.test(alert.source))continue;
          if(typeof alert.id!=="string"||!/^[a-f0-9-]{36}$/i.test(alert.id)){
            errors.push({key:item.name,reason:"identidad_invalida"});continue;
          }
          const completionKey="road:retraction:complete:"+alert.id;
          if(await env.ALERTS.get(completionKey)){
            skippedAlreadyCorrected++;continue;
          }
          const name=(alert.retractedOriginal?.title||alert.title).includes("ESMERALDAS")?"AVENIDA ESMERALDAS":"LAS MERCEDES–LOS BANCOS";
          const body="CORRECCIÓN: el aviso anterior de habilitación no tenía respaldo suficiente y queda retirado. Una referencia a calles o rutas alternas no confirma la reapertura de la vía afectada. No utilices ese aviso para decidir tu ruta; verifica el estado con tránsito.";
          if(!alert.retractedOriginal)alert.retractedOriginal={title:alert.title,body:alert.body};
          if(!alert.retractedAt)alert.retractedAt=new Date().toISOString();
          alert.hiddenFromHistoryAt=alert.retractedAt;
          alert.title="⚠️ AVISO RETIRADO · "+name;alert.body=body;
          alert.recommendation="El aviso de habilitación era incorrecto. Confirma el estado con la autoridad competente.";
          await env.ALERTS.put(item.name,JSON.stringify(alert),{expirationTtl:14*86400});
          // El registro puede haberse retirado hace más de 24 horas.
          // La corrección se verifica ahora y conserva la identidad anterior
          // para evitar duplicar avisos a Push y Telegram.
          const now=new Date().toISOString();
          const result=await publishMonitored(env,{verified:true,category:"otro_incidente",importance:"alta",level:"actualizado",
            eventKey:"vial-correccion-"+alert.id,title:"⚠️ CORRECCIÓN VIAL · "+name,body,
            location:alert.location,source:alert.source,observedAt:now,recommendation:alert.recommendation});
          corrected.push({id:alert.id,delivery:result.delivery});
          if(result.ok===true&&!result.delivery?.failed)
            await env.ALERTS.put(completionKey,now,{expirationTtl:14*86400});
          else errors.push({key:item.name,reason:"entrega_pendiente"});
        }catch(error){
          console.error("BCBSD_ROAD_RETRACTION_ERROR",String(error?.name||"Error").slice(0,45));
          errors.push({key:item.name,reason:"rectificacion_pendiente"});
        }
      }
      const nextCursor=page.list_complete===false?page.cursor:null;
      return reply({ok:true,corrected,scanned:page.keys.length,skippedAlreadyCorrected,
        nextCursor:nextCursor||null,complete:!nextCursor,errors,
        pending:errors.length>0});
    }

    if (path === "/api/official/status" && request.method === "GET") {
      const [state,record]=await Promise.all([
        env.ALERTS.get("official:cap-last","json"),
        env.ALERTS.get("official:latest","json")
      ]);
      const age=state?.checkedAt?
        Math.max(0,Math.floor((Date.now()-Date.parse(state.checkedAt))/60000)):null;
      const active=record && Date.parse(record.expiresAt)>Date.now()?record:null;
      return reply({ok:true,lastCheckedAt:state?.checkedAt||null,ageMinutes:age,
        stale:age===null||age>15,channel:state?.channel||"INAMHI CAP",
        documents:state?.sources??null,candidates:state?.candidates??null,
        acceptedPush:state?.accepted??null,duplicates:state?.duplicates??null,
        errors:state?.errors?.slice(0,8)||[],activeWarning:active,
        bulletin:state?.bulletin??null,nowcasting:state?.nowcasting??null,
        coverage:"El canal CAP puede omitir publicaciones exclusivas de X o PDFs. Consultar INAMHI oficial."});
    }

    if (!configured(env)) return invalid("Falta configurar el servicio de notificaciones.", 503);

    if (path === "/api/config" && request.method === "GET")
      return reply({ok: true, vapidPublicKey: env.VAPID_PUBLIC_KEY, maxDevices: MAX_DEVICES});

    // Recuperación reversible: solo lecturas reales y reporte, nunca notificaciones.
    if (path === "/api/admin/refresh-report" && request.method === "POST") {
      if (!adminAuthorized(request, env)) return invalid("Clave de administrador requerida.", 401);
      const summary = await runNativeMonitor(env, {reportOnly:true});
      const complete = summary.sources.weather===5 && summary.sources.sat2 && summary.sources.sat3;
      // HTTP 200 significa que el diagnóstico se ejecutó, no que todos los
      // sensores estén vigentes. Reservar 503 para un fallo REAL del servicio.
      // Exponer la degradación sin inventar lecturas ni marcarla operativa.
      return reply({ok:true,complete,degraded:!complete,notificationSent:false,
        missingSources:{weatherExpected:5,weatherVerified:summary.sources.weather,
          sat2Verified:Boolean(summary.sources.sat2),sat3Verified:Boolean(summary.sources.sat3)},
        errors:summary.errors||[],summary});
    }

    // Datos estructurados del último corte para visualización con iconos.
    // Solo lluvia horaria OBSERVADA, nunca condiciones de sol o nubosidad inferidas.
    if(path==="/api/dashboard/year" && request.method==="GET")
      return reply(await dashboardYear(env,{year:url.searchParams.get("year")}));
    if(path==="/api/dashboard/stats" && request.method==="GET")
      return reply(await dashboardStats(env,{days:Math.min(366,Math.max(1,Number(url.searchParams.get("days"))||31))}));
    if(path==="/api/inamhi-rain/status" && request.method==="GET")return reply(await inamhiRainStatus(env));
    if(path==="/api/public-weather/status" && request.method==="GET")
      return reply(await publicWeatherStatus(env));
    if(path==='/api/rain/status'&&request.method==='GET'){
      let coordinator=null;
      if(env.RAIN_COORDINATOR)try{
        const object=env.RAIN_COORDINATOR.get(env.RAIN_COORDINATOR.idFromName('lluvia-diez-estaciones-v1'));
        const result=await object.fetch('https://rain.internal/status');
        coordinator=result.ok?await result.json():{ok:false,status:result.status,reason:(await result.text()).slice(0,220)};
      }catch(error){coordinator={ok:false,type:error?.name,reason:String(error?.message||'Error de lectura').replace(/https?:\/\/\S+/g,'[servicio]').slice(0,220)};}
      return reply({ok:true,enabled:!!env.RAIN_COORDINATOR&&env.RAIN_GROUP_ENABLED!=='false',coordinator,
        status:await env.ALERTS.get('rain-group:status','json')});
    }
    if (path === "/api/weather-visual" && request.method === "GET") {
      const visual=await env.ALERTS.get("native:weather-visual","json");
      if(!visual?.generatedAt || !Array.isArray(visual.stations))
        return reply({ok:true,report:null,message:"Aún no hay lecturas meteorológicas estructuradas."});
      const time=Date.parse(visual.generatedAt);
      if(!Number.isFinite(time))return invalid("Lecturas meteorológicas no disponibles.",503);
      const ageMinutes=Math.max(0,Math.floor((Date.now()-time)/60000));
      const latestAt=visual.stations.map(s=>Date.parse(s.observedAt))
        .filter(Number.isFinite).sort((a,b)=>b-a)[0];
      return reply({ok:true,report:visual,ageMinutes,stale:ageMinutes>12,
        latestObservedAt:latestAt?new Date(latestAt).toISOString():null,
        source:"estaciones BCB-SD",observedOnly:true});
    }

    // Informe cantonal independiente de los avisos Push. Se actualiza con
    // cada monitoreo horario habilitado, aunque no haya eventos nuevos.
    if (path === "/api/cantonal" && request.method === "GET") {
      let current = await env.ALERTS.get("cantonal:latest", "json");
      let origin = "monitoreo";
      if (!current) {
        // Historial disponible antes del primer monitoreo con esta versión.
        const list = await env.ALERTS.list({prefix: "alert:", limit: 100});
        const found = await Promise.all(list.keys.map(k => env.ALERTS.get(k.name, "json")));
        const matching = found.filter(x => !x?.test && x?.report?.generatedAt)
          .sort((a,b) => Date.parse(b.report.generatedAt) - Date.parse(a.report.generatedAt));
        current = matching[0]?.report || null;
        origin = "última alerta publicada";
      }
      // La advertencia oficial debe poder verse incluso cuando falten TODOS
      // los datos instrumentales y aún no exista un informe meteorológico.
      // No condicionar información preventiva a la disponibilidad de sensores.
      const [record,roads,weather,sensors,officialStatus,forecastRecord,bulletinRecord]=await Promise.all([
        env.ALERTS.get("official:latest","json"),
        env.ALERTS.get("road:latest","json"),
        env.ALERTS.get("native:weather-visual","json"),
        env.ALERTS.get("native:state","json"),
        env.ALERTS.get("official:cap-last","json"),
        env.ALERTS.get("forecast:latest","json"),env.ALERTS.get("forecast:bulletin-latest","json")
      ]);
      const complementaryWeather=await publicWeatherStatus(env,new Date());
      const active=record && Date.parse(record.expiresAt)>Date.now()?record:null;
      // Una caída temporal de una web NO debe borrar reportes documentados
      // de la situación cantonal. El contexto de respaldo está fechado, nunca
      // equivale a confirmar un cierre activo o una reapertura.
      const roadWarnings=roadReportsForSituation(roads,new Date());
      // Mantener el texto original cuando no hay novedades oficiales ni
      // viales recientes; reemplazarlo solo si existe algo que comunicar.
      const fieldReports=fieldReportsForSituation(new Date());
      const newsSummary=(active||roadWarnings.length)?
        composeSituationNews({warning:active,roads:roadWarnings}):
        current?.novedades || composeSituationNews({warning:null,roads:[]});
      // El informe completo se compone a partir de la fuente oficial vigente,
      // las lecturas recientes (5 BCB-SD, 3 complementarias, SAT), datos viales y cobertura.
      // No depende de un párrafo resumido a 550 caracteres.
      const detailedReport=buildDetailedSituation({
        warning:active,weather,complementaryWeather,sensors,roads,roadWarnings,fieldReports,official:officialStatus,
        instrumental:current,forecast:currentForecast(forecastRecord,new Date()),forecastBulletin:currentBulletin(bulletinRecord),now:new Date()
      });
      if (!current) return reply({ok:true,report:null,detailedReport,
        officialWarning:active,roadWarnings,newsSummary,
        message:"Sin último corte instrumental validado. Se mantiene el informe preventivo de fuentes confirmadas."});
      const timestamp = Date.parse(current.generatedAt);
      if (!Number.isFinite(timestamp)) return invalid("Informe no disponible temporalmente.", 503);
      const ageMinutes = Math.max(0, Math.floor((Date.now()-timestamp)/60000));
      const advertencia=active?
        (active.title+". "+active.description+" Vigencia: "+
          active.startsAt+" hasta "+active.expiresAt+
          ". Origen: "+active.origin+". Fuente: "+active.url).slice(0,550):null;
      // Avisos oficiales y novedades viales prevalecen sobre el mensaje
      // genérico del corte instrumental ("incidentes no consultados").
      const combined={...current,...(active?{advertencia}:{}),
        novedades:newsSummary};
      return reply({ok:true,report:combined,detailedReport,
        officialWarning:active,newsSummary,roadWarnings,
        roadCheckedAt:roads?.checkedAt||null,
        source:origin,ageMinutes,stale:ageMinutes>75});
    }
    if (path === "/api/cantonal" && request.method === "POST") {
      if (!adminAuthorized(request, env)) return invalid("Clave de administrador requerida.", 401);
      let data;
      try { data = await jsonBody(request); } catch { return invalid("Informe JSON incorrecto."); }
      const valid = validateReport(data.report, Date.now());
      if (!valid) return invalid("Informe incompleto o fuera de vigencia.", 422);
      const previous = await env.ALERTS.get("cantonal:latest", "json");
      if (previous && Date.parse(previous.generatedAt) >= Date.parse(valid.generatedAt))
        return reply({ok:true, updated:false, generatedAt:previous.generatedAt});
      await env.ALERTS.put("cantonal:latest", JSON.stringify(valid), {expirationTtl: 7 * 86400});
      return reply({ok:true, updated:true, generatedAt:valid.generatedAt});
    }


    // Solo el administrador puede crear y eliminar invitaciones.
    if (path === "/api/admin/people" && request.method === "GET") {
      if (!adminAuthorized(request, env)) return invalid("Clave de administrador requerida.", 401);
      return reply({ok: true, ...await adminList(env)});
    }
    if (path === "/api/admin/create" && request.method === "POST") {
      if (!adminAuthorized(request, env)) return invalid("Clave de administrador requerida.", 401);
      let body;
      try { body = await jsonBody(request); } catch { return invalid("Solicitud JSON incorrecta."); }
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (name.length < 3 || name.length > 80) return invalid("Introduce un nombre de 3 a 80 caracteres.");
      const existing = await env.SUBSCRIPTIONS.list({prefix: "invite:", limit: MAX_INVITES + 1});
      if (existing.keys.length >= MAX_INVITES) return invalid("Se alcanzó el límite de invitaciones.", 409);
      const id = crypto.randomUUID();
      const code = newCode();
      const codeHash=await sha256(code);
      const person = {id,name,createdAt:new Date().toISOString(),
        revokedAt:null,codeHash};
      await env.SUBSCRIPTIONS.put("code:"+codeHash,id);
      await env.SUBSCRIPTIONS.put("invite:"+id,JSON.stringify(person));
      return reply({ok:true,code,person:{id,name,createdAt:person.createdAt,revokedAt:null},
        message:"Copia el código ahora; no se volverá a mostrar."},201);
    }
    // Pausar no revoca el código ni borra el dispositivo. Los Push quedan
    // bloqueados hasta que el administrador reactive a la MISMA persona.
    if (path === "/api/admin/suspend" && request.method === "POST") {
      if (!adminAuthorized(request,env))return invalid("Clave de administrador requerida.",401);
      let body;
      try{body=await jsonBody(request);}catch{return invalid("Solicitud JSON incorrecta.");}
      if(typeof body.id!=="string"||!/^[a-f0-9-]{36}$/i.test(body.id))
        return invalid("Usuario inválido.",400);
      const key="invite:"+body.id,person=await env.SUBSCRIPTIONS.get(key,"json");
      if(!person)return invalid("Usuario no encontrado.",404);
      if(!person.revokedAt){
        person.revokedAt=new Date().toISOString();
        person.accessUpdatedAt=person.revokedAt;
        await env.SUBSCRIPTIONS.put(key,JSON.stringify(person));
      }
      const records=await devices(env);
      return reply({ok:true,id:person.id,suspended:true,
        devicesPreserved:records.filter(x=>x.value?.inviteId===person.id).length});
    }
    if (path === "/api/admin/reactivate" && request.method === "POST") {
      if (!adminAuthorized(request,env))return invalid("Clave de administrador requerida.",401);
      let body;
      try{body=await jsonBody(request);}catch{return invalid("Solicitud JSON incorrecta.");}
      if(typeof body.id!=="string"||!/^[a-f0-9-]{36}$/i.test(body.id))
        return invalid("Usuario inválido.",400);
      const key="invite:"+body.id,person=await env.SUBSCRIPTIONS.get(key,"json");
      if(!person)return invalid("Usuario no encontrado.",404);
      const indexed=(await codeIndexes(env)).filter(x=>x.id===person.id);
      if(!indexed.length)
        return invalid("No hay código asociado. Regenera el código para este mismo usuario.",409);
      // Las cuentas antiguas no tenían codeHash. Recuperar solo el HASH del
      // índice existente; el código plano nunca se revela ni puede reconstruirse.
      if(person.codeHash && !indexed.some(x=>x.key==="code:"+person.codeHash))
        return invalid("El código vinculado no se encuentra. Sustituye el código de esta misma cuenta.",409);
      if(!person.codeHash)person.codeHash=indexed[0].key.slice("code:".length);
      person.revokedAt=null;
      person.reactivatedAt=new Date().toISOString();
      person.accessUpdatedAt=person.reactivatedAt;
      await env.SUBSCRIPTIONS.put(key,JSON.stringify(person));
      const records=await devices(env);
      return reply({ok:true,reactivated:true,personId:person.id,
        sameCodeRetained:true,
        devicesPreserved:records.filter(x=>x.value?.inviteId===person.id).length,
        message:"Cuenta reactivada con el código original; si el dispositivo se borró en una desactivación antigua, suscribirlo nuevamente con ese código."});
    }
    // Solo si se PERDIÓ el código: renovar dentro del mismo registro personal.
    // No crear invitaciones adicionales ni exponer el secreto en listados/logs.
    if (path === "/api/admin/rotate-code" && request.method === "POST") {
      if (!adminAuthorized(request,env))return invalid("Clave de administrador requerida.",401);
      let body;
      try{body=await jsonBody(request);}catch{return invalid("Solicitud JSON incorrecta.");}
      if(typeof body.id!=="string"||!/^[a-f0-9-]{36}$/i.test(body.id))
        return invalid("Usuario inválido.",400);
      const key="invite:"+body.id,person=await env.SUBSCRIPTIONS.get(key,"json");
      if(!person)return invalid("Usuario no encontrado.",404);
      const newPlainCode=newCode(),newDigest=await sha256(newPlainCode);
      const indexed=(await codeIndexes(env)).filter(x=>x.id===person.id);
      // Primero dar de alta el índice nuevo; después actualizar el hash
      // autorizado, que invalida lógicamente todos los códigos anteriores.
      await env.SUBSCRIPTIONS.put("code:"+newDigest,person.id);
      person.codeHash=newDigest;
      person.codeChangedAt=new Date().toISOString();
      person.accessUpdatedAt=person.codeChangedAt;
      await env.SUBSCRIPTIONS.put(key,JSON.stringify(person));
      for(const old of indexed){
        if(old.key!=="code:"+newDigest)await env.SUBSCRIPTIONS.delete(old.key);
      }
      return reply({ok:true,personId:person.id,code:newPlainCode,
        samePerson:true,devicesPreserved:(await devices(env)).filter(
          x=>x.value?.inviteId===person.id).length,
        message:"Código reemplazado para el mismo usuario. Copia el nuevo código ahora."});
    }
    // Borrado definitivo distinto de la pausa reversible y de la revocación
    // histórica. Requiere clave de administrador, nombre exacto y frase
    // de confirmación: no hay manera de recuperar la misma cuenta después.
    if (path === "/api/admin/delete-user" && request.method === "POST") {
      if (!adminAuthorized(request,env))
        return invalid("Clave de administrador requerida.",401);
      let body;
      try {body=await jsonBody(request);}
      catch{return invalid("Solicitud JSON incorrecta.");}
      if(typeof body.id!=="string"||!/^[a-f0-9-]{36}$/i.test(body.id))
        return invalid("Usuario inválido.",400);
      const key="invite:"+body.id;
      const person=await env.SUBSCRIPTIONS.get(key,"json");
      if(!person)return invalid("Usuario no encontrado.",404);
      if(body.confirmName!==person.name||
         body.confirm!=="ELIMINAR DEFINITIVAMENTE")
        return invalid("Confirma el nombre exacto y la eliminación irreversible.",409);

      // Bloquear primero la entrega de nuevas notificaciones. Los dispositivos
      // registrados se eliminan después, NO en las pausas temporales.
      if(!person.revokedAt){
        person.revokedAt=new Date().toISOString();
        await env.SUBSCRIPTIONS.put(key,JSON.stringify(person));
      }
      const [registered,indexed]=await Promise.all([devices(env),codeIndexes(env)]);
      let removedDevices=0,removedCodes=0;
      for(const item of registered){
        if(item.value?.inviteId!==person.id)continue;
        await env.SUBSCRIPTIONS.delete(item.key);
        await env.ALERTS.delete("push:rejected-device:"+await sha256(item.key));
        removedDevices++;
      }
      // Eliminar todos los índices del usuario, también los antiguos previos
      // a la adopción de codeHash. Nunca devolver códigos ni sus huellas.
      const hashes=new Set(indexed.filter(x=>x.id===person.id).map(x=>x.key));
      if(person.codeHash)hashes.add("code:"+person.codeHash);
      for(const codeKey of hashes){
        if(!/^code:[a-f0-9]{64}$/.test(codeKey))continue;
        await env.SUBSCRIPTIONS.delete(codeKey);
        removedCodes++;
      }
      // Eliminar al final: una interrupción no dejará una cuenta activa sin
      // control administrativo ni habilitará un código huérfano.
      await env.SUBSCRIPTIONS.delete(key);
      return reply({ok:true,deleted:true,removedDevices,removedCodes,
        message:"Usuario eliminado definitivamente. El código y los dispositivos vinculados han quedado invalidados."});
    }

    if (path === "/api/admin/remove" && request.method === "POST") {
      if (!adminAuthorized(request, env)) return invalid("Clave de administrador requerida.", 401);
      let body;
      try { body = await jsonBody(request); } catch { return invalid("Solicitud JSON incorrecta."); }
      if (typeof body.id === "string" && /^[a-f0-9-]{36}$/i.test(body.id)) {
        const key = "invite:" + body.id;
        const person = await env.SUBSCRIPTIONS.get(key, "json");
        if (!person) return invalid("Usuario no encontrado.", 404);
        person.revokedAt = person.revokedAt || new Date().toISOString();
        await env.SUBSCRIPTIONS.put(key, JSON.stringify(person));
        let removed = 0;
        for (const item of await devices(env)) {
          if (item.value?.inviteId === body.id) {
            await env.SUBSCRIPTIONS.delete(item.key);
            removed++;
          }
        }
        return reply({ok: true, removed});
      }
      if (typeof body.deviceKey === "string" && /^device:[a-f0-9]{64}$/.test(body.deviceKey)) {
        await env.SUBSCRIPTIONS.delete(body.deviceKey);
        return reply({ok: true, removed: 1});
      }
      return invalid("Registro inválido.");
    }
    // Diagnóstico privado a la propia PWA: prueba si la suscripción actual
    // continúa presente en KV sin exponer otras identidades ni endpoints.
    if (path === "/api/device/check" && request.method === "POST") {
      let data;
      try { data=await jsonBody(request); } catch { return invalid("JSON incorrecto."); }
      const sub=validatedSubscription(data.subscription);
      if (!sub) return invalid("Suscripción del navegador inválida.",400);
      const row=await env.SUBSCRIPTIONS.get("device:"+await sha256(sub.endpoint),"json");
      const item=row?.subscription || row;
      const registered=Boolean(item?.keys?.auth===sub.keys.auth &&
        item?.keys?.p256dh===sub.keys.p256dh);
      let enabled=registered;
      if (registered && row?.inviteId) {
        const owner=await env.SUBSCRIPTIONS.get("invite:"+row.inviteId,"json");
        enabled=Boolean(owner && !owner.revokedAt);
      }
      const rejection=registered?
        await env.ALERTS.get("push:rejected-device:"+
          await sha256("device:"+await sha256(sub.endpoint)),"json"):null;
      return reply({ok:true,registered,enabled,
        pushServiceRejected:!!rejection,
        lastPushServiceStatus:rejection?.httpStatus||null,
        lastPushServiceCheck:rejection?.checkedAt||null});
    }

    if (path === "/api/subscribe" && request.method === "POST") {
      let body;
      try { body = await jsonBody(request); } catch { return invalid("Solicitud JSON incorrecta."); }
      const invite = await getInvite(env, body.code);
      if (!invite) return invalid("Código individual inválido o desactivado.", 403);
      const subscription = validatedSubscription(body.subscription);
      if (!subscription) return invalid("Suscripción Push inválida.", 400);
      const key = "device:" + await sha256(subscription.endpoint);
      const current = await env.SUBSCRIPTIONS.get(key, "json");
      const records = await devices(env);
      const otherDevices = records.filter(r => r.key !== key && r.value?.inviteId === invite.id);
      if (otherDevices.length >= 1) return invalid("Este código ya tiene un dispositivo registrado.", 409);
      if (!current && records.filter(r => r.value).length >= MAX_DEVICES)
        return invalid("Se alcanzó el límite de 20 dispositivos.", 409);
      await env.SUBSCRIPTIONS.put(key, JSON.stringify({subscription, inviteId: invite.id}));
      await env.ALERTS.delete("push:rejected-device:"+await sha256(key));
      return reply({ok: true, message: "Este dispositivo quedó registrado para recibir notificaciones."});
    }
    if (path === "/api/unsubscribe" && request.method === "POST") {
      let body;
      try { body = await jsonBody(request); } catch { return invalid("Solicitud JSON incorrecta."); }
      const subscription = validatedSubscription(body.subscription);
      if (!subscription) return invalid("Suscripción inválida.");
      const key = "device:" + await sha256(subscription.endpoint);
      const existing = await env.SUBSCRIPTIONS.get(key, "json");
      if (!existing) return reply({ok: true});
      const invite = await getInvite(env, body.code);
      if (!(invite && existing.inviteId === invite.id) &&
          !(body.code === env.ENROLL_CODE && !existing.inviteId))
        return invalid("Código no corresponde a este dispositivo.", 403);
      await env.SUBSCRIPTIONS.delete(key);
      return reply({ok: true});
    }

    // Historial consultable desde la aplicación: recuperación cuando iOS no abre el Push.
    // Solo se publican alertas reales del canal (nunca pruebas ni secretos).
    if ((path === "/api/alerts/recent" || path === "/api/admin/publications") && request.method === "GET") {
      const administrative=path === "/api/admin/publications";
      if (administrative && !adminAuthorized(request,env))
        return invalid("Acceso de administrador requerido.",401);
      const cursor=url.searchParams.get("cursor");
      const keys = await env.ALERTS.list({prefix: "alert:", limit: 100,...(cursor?{cursor}:{})});
      const now = Date.now();
      const matches = await Promise.all(keys.keys.map(async item => {
        const value = await env.ALERTS.get(item.name, "json");
        if (!value || value.test === true || !value.id ||
            typeof value.title !== "string" ||
            (!administrative && (value.hiddenFromHistoryAt ||
              value.category==='pronostico_uv'))) return null;
        const created = Date.parse(value.publishedAt || value.observedAt);
        if (!Number.isFinite(created) || created > now + 600000 ||
            now - created > 7 * 86400 * 1000) return null;
        return {id: value.id, title: value.title,
                observedAt: value.observedAt, publishedAt: value.publishedAt || value.observedAt,
                location: value.location, category: value.category || null,
                level: value.level || null,
                ...(administrative?{hiddenFromHistoryAt:value.hiddenFromHistoryAt||null}:{})};
      }));
      return reply({ok: true, alerts: matches.filter(Boolean)
        .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
        // Historial completo de la página (hasta 100): la app relaciona actualizaciones
        // de un mismo evento y permite abrir avisos anteriores.
        .slice(0, 100), partial: keys.list_complete === false,
        nextCursor:keys.list_complete===false?(keys.cursor||null):null});
    }


    // Retirar del historial visible conserva el detalle y la deduplicación operativa.
    if (path === "/api/admin/publications/visibility" && request.method === "POST") {
      if (!adminAuthorized(request,env)) return invalid("Acceso de administrador requerido.",401);
      let body;
      try { body=await jsonBody(request); } catch { return invalid("Solicitud JSON incorrecta."); }
      if (typeof body.id!=="string" || !/^[0-9a-f-]{36}$/i.test(body.id) ||
          typeof body.hidden!=="boolean") return invalid("Publicación o acción inválida.");
      const key="alert:"+body.id;
      const alert=await env.ALERTS.get(key,"json");
      if (!alert || alert.test===true) return invalid("Publicación no encontrada.",404);
      const created=Date.parse(alert.publishedAt||alert.observedAt);
      const expires=Number.isFinite(created)?Math.floor(created/1000)+14*86400:0;
      if (expires<=Math.floor(Date.now()/1000)) return invalid("Publicación vencida.",404);
      const hidden=Boolean(alert.hiddenFromHistoryAt);
      if (hidden!==body.hidden) {
        if (body.hidden) alert.hiddenFromHistoryAt=new Date().toISOString();
        else delete alert.hiddenFromHistoryAt;
        alert.historyVisibilityChangedAt=new Date().toISOString();
        await env.ALERTS.put(key,JSON.stringify(alert),{expiration:expires});
      }
      return reply({ok:true,id:body.id,hidden:body.hidden,notificationSent:false});
    }

    if (path.startsWith("/api/alerts/") && request.method === "GET") {
      const id = path.slice("/api/alerts/".length);
      if (!/^[0-9a-f-]{36}$/i.test(id)) return invalid("Aviso no encontrado.", 404);
      const alert = await env.ALERTS.get("alert:" + id, "json");
      if (!alert) return invalid("Aviso no encontrado o vencido.", 404);
      return reply({ok: true, alert: publicAlert(alert)});
    }

    if (path === "/api/test" && request.method === "POST") {
      if (!adminAuthorized(request, env)) return invalid("Acceso de administrador requerido.", 401);
      const alert = {
        id: crypto.randomUUID(),
        title: "PRUEBA · Vigilancia Santo Domingo",
        body: "Notificación de prueba. No existe una emergencia asociada a este mensaje.",
        location: "Santo Domingo, Ecuador",
        source: "Prueba técnica del sistema (simulada)",
        observedAt: new Date().toISOString(),
        recommendation: "Confirma que apareció con la pantalla bloqueada y que al tocarla se abrió el detalle.",
        test: true
      };
      const delivery = await publish(env, alert);
      return reply({ok: true, alertId: alert.id, delivery});
    }

    if (path === "/api/publish" && request.method === "POST") {
      if (!adminAuthorized(request, env)) return invalid("Acceso de administrador requerido.", 401);
      let body;
      try { body = await jsonBody(request); } catch { return invalid("Solicitud JSON incorrecta."); }
      if (!validateIncident(body)) return invalid("Evento no verificado o datos insuficientes.", 422);
      // Guardia definitiva contra duplicados del respaldo externo (GitHub):
      // si Cloudflare vigila al día, sus propios avisos de SAT, lluvia, UV e
      // INAMHI ya se emitieron; el respaldo no puede repetirlos con otra hora.
      const covered=await coveredByCloudflare(env,body);
      if(covered)return reply({ok:true,duplicate:true,delegatedToCloudflare:covered,
        delivery:{acceptedByPushService:0,failed:0}});
      const result=await publishMonitored(env,body);
      return reply(result);
    }
    return invalid("Ruta no encontrada.", 404);
  },
  async scheduled(controller,env,ctx) {
    // INAMHI CAP, riesgos viales y estaciones/SAT se ejecutan de forma independiente.
    // Los registros NO incluyen secretos, tokens VAPID, suscripciones ni IP.
    // Usar el minuto programado evita que variaciones de latencia omitan el siguiente corte.
    const date=new Date(Math.floor((controller.scheduledTime ?? Date.now())/60000)*60000);
    const officialDue=date.getUTCMinutes()%5===0;
    // Reporte hidrológico INAMHI (Hydroviewer + FFGS + PERSIANN): etapas en minutos propios.
    if([3,7,9,11,13,19,21,33,51].includes(date.getUTCMinutes()))
      ctx.waitUntil(runHydroReport(env,{now:date.getTime(),publish:alert=>publishMonitored(env,alert)})
        .then(r=>({ok:true,result:r}),error=>({ok:false,error:String(error?.message||error).slice(0,160)}))
        .then(async status=>{
          if(status.ok)console.info("BCBSD_HYDRO",JSON.stringify(status.result));else console.error("BCBSD_HYDRO_ERROR",status.error);
          // Estado visible en /api/inamhi/hydro-report para diagnóstico sin acceso a registros.
          try{await env.ALERTS.put("hydro:status",JSON.stringify({at:date.toISOString(),...status}),{expirationTtl:3*86400});}catch{}
        }));
    // Solo aviso temporal aprobado; independiente del ciclo de vigilancia.
    ctx.waitUntil(sendTemporaryAlluriquinBulletin(env,{now:date}).catch(()=>console.error("BCBSD_TEMPORARY_BULLETIN_ERROR")));
    // INAMHI textual: NO se disparan capturas de imágenes ni jobs de GitHub.
    // Continúan en Cloudflare las advertencias CAP, boletines y pronóstico diario.
    // Tarea Waze opcional y aislada: no retrasa ni bloquea los monitores existentes.
    if(env.WAZE_FEED_URL && date.getUTCMinutes()%2===0)
      ctx.waitUntil(runWazeMonitor(env,{now:date,publish:alert=>publishMonitored(env,alert)})
        .then(r=>console.info("BCBSD_WAZE",JSON.stringify({
          state:r.state,alerts:r.alerts||0,jams:r.jams||0,errors:r.errors?.length||0
        })))
        .catch(()=>console.error("BCBSD_WAZE_MONITOR_ERROR")));
    ctx.waitUntil((async()=>{
      const kinds=["sensores_bcb_sd"];
      const checks=[
        runNativeMonitor(env,{now:date,publish:alert=>publishMonitored(env,alert)})
      ];
      // Fuentes oficiales independientes: se consultan aunque falle un SAT.
      if(officialDue){
        kinds.push("advertencias_inamhi_cap","novedades_viales","actualizaciones_pronostico","pronostico_diario_inamhi","estaciones_publicas_complementarias","estaciones_lluvia_visor_inamhi");
        checks.push(
          checkOfficialWarnings(env,{now:date,publish:alert=>publishMonitored(env,alert)}),
          checkRoadReports(env,{now:date,publish:alert=>publishMonitored(env,alert)}),
          checkForecastBulletins(env,{now:date,publish:alert=>publishMonitored(env,alert)}),
          checkDailyForecast(env,{now:date,publish:alert=>publishMonitored(env,alert)}),
          runPublicWeatherMonitor(env,{now:date,publish:alert=>publishMonitored(env,alert)}),
          runInamhiStations(env,{now:date})
        );
      }
      // Agrupar al terminar SOLO los lectores meteorológicos; INAMHI/vías no
      // deben retrasar un ascenso de lluvia. Los monitores SAT no esperan esto.
      const rainWork=env.RAIN_COORDINATOR&&env.RAIN_GROUP_ENABLED!=='false'?(async()=>{
        try{
          const sources=await Promise.allSettled([checks[0],...(officialDue?[checks[5],checks[6]]:[])]);
          await runGroupedRain(env,{now:date,
            native:sources[0]?.status==='fulfilled'?sources[0].value.rainObservations:{checkedAt:date.toISOString(),stations:[]},
            publicData:officialDue?(sources[1]?.status==='fulfilled'?sources[1].value:{checkedAt:date.toISOString(),stations:[]}):undefined,
            inamhiData:officialDue?(sources[2]?.status==='fulfilled'?sources[2].value:{checkedAt:date.toISOString(),stations:[]}):undefined});
        }catch(error){
          console.error('BCBSD_RAIN_GROUP_ERROR');
          await env.ALERTS.put('rain-group:error',JSON.stringify({checkedAt:date.toISOString(),type:error?.name||'Error'}),{expirationTtl:86400}).catch(()=>{});
        }
      })():null;
      const outcomes=await Promise.allSettled(checks);
      // Captura histórica aislada: errores estadísticos nunca bloquean alertas ni Telegram.
      if(officialDue)try{await captureDashboard(env,{now:date});}
      catch{console.error("BCBSD_DASHBOARD_CAPTURE_ERROR");}
      if(rainWork)await rainWork;
      try{await drainTelegram(env,{now:date.getTime()});}
      catch{console.error("BCBSD_TELEGRAM_DRAIN_ERROR");}
      const services=outcomes.map((outcome,i)=>{
        if(outcome.status==="rejected")return {
          name:kinds[i],status:"error",cause:String(outcome.reason).slice(0,140)
        };
        const result=outcome.value;
        if(i===0)return {
          name:kinds[i],status:result?.errors?.length?"parcial":"revisado",
          stations:result?.sources?.weather??0,
          sat2:result?.sources?.sat2===true,sat3:result?.sources?.sat3===true,
          candidates:result?.candidates??0,
          acceptedPush:(result?.delivery||[]).reduce((n,v)=>n+(v.accepted||0),0),
          errors:(result?.errors||[]).length,skipped:result?.skipped===true
        };
        if(i===1)return {
          name:kinds[i],status:result?.errors?.length?"parcial":"revisado",
          capDocuments:result?.sources??0,
          candidates:result?.candidates??0,
          acceptedPush:result?.accepted??0,
          errors:(result?.errors||[]).length
        };
        if(i===5)return {name:kinds[i],status:result.errors?.length?"parcial":"revisado",stations:result.stations?.filter(s=>!s.stale).length||0,acceptedPush:(result.delivery||[]).reduce((n,v)=>n+(v.accepted||0),0),errors:result.errors?.length||0};
        if(i===4)return {name:kinds[i],status:result.state,acceptedPush:result.delivery?.accepted||0,failedPush:result.delivery?.failed||0};
        if(i===3)return {name:kinds[i],status:result?.errors?.length?"parcial":"revisado",
          discovered:result.discovered,validated:result.validated,
          acceptedPush:(result.delivery||[]).reduce((n,v)=>n+(v.accepted||0),0),errors:(result.errors||[]).length};
        return {name:kinds[i],status:result?.errors?.length?"parcial":"revisado",
          reports:result?.reports?.length??0,errors:(result?.errors||[]).length};
      });
      const morning=date.getUTCHours()>=13 && date.getUTCHours()<17;
      if(date.getUTCMinutes()%30===0 || (morning&&officialDue)){
        try{
          const daily=outcomes[kinds.indexOf("pronostico_diario_inamhi")];
          const result=(daily?.status==="fulfilled"&&daily.value?.forecastRefresh)||await refreshForecast(env,{now:date});
          const uv=await checkUVForecast(env,{now:date,forecast:result?.forecast});
          services.push({name:"pronostico_uv_inamhi",status:uv.state,
            uv:uv.uv,acceptedPush:uv.delivery?.accepted||0,failedPush:uv.delivery?.failed||0});
          services.push({name:"pronostico_inamhi",status:result?.errors?.length?"parcial":"revisado",
            errors:result?.errors?.length||0});
        }catch(error){services.push({name:"pronostico_inamhi",status:"error",errors:1});}
      }
      // Precipitación POR ESTACIÓN medida en la última hora, NO pronóstico.
      // Evitar presentar datos del corte anterior si el cron omitió la lectura.
      const sensors=outcomes[0].status==="fulfilled" && !outcomes[0].value?.skipped ?
        await env.ALERTS.get("native:weather-visual","json").catch(()=>null) : null;
      const stations=sensors?.generatedAt===date.toISOString() ?
        (sensors.stations||[]).map(v=>({
          id:v.id,rainLastHourMm:v.hourlyRainMm,observedAt:v.observedAt
        })) : [];
      console.info("BCBSD_CRON",JSON.stringify({
        at:date.toISOString(),scheduledCron:controller.cron||"desconocido",
        services,stations
      }));
      if(outcomes.some(v=>v.status==="rejected"))
        console.error("BCBSD_CRON_ERROR","Una o más verificaciones fallaron; revisar servicios individuales.");
    })());
  }
};




// Respuesta estable ante fallos de almacenamiento o infraestructura; nunca exponer secretos.
export default {
  ...application,
  async fetch(request, env) {
    try { return await application.fetch(request, env); }
    catch {
      console.error("BCBSD_API_ERROR", new URL(request.url).pathname);
      return invalid("Servicio temporalmente no disponible. Vuelve a intentarlo.", 503);
    }
  }
};










