import {validSatCrossing,queuedSatStillCurrent} from './river-notices.js';
import {dailyForecastText,dailyRainRecommendation} from "./forecast-daily.js";
import {weatherSnapshotText} from "./weather-snapshot.js";
import {rainReportText} from '../public/rain-report.js';
import {hydroReportText} from '../public/hydro-report.js';
import {rainMessageAboveThreshold,revalidatePendingRain} from './rain-pending-guard.js';
const BASE="https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev";
const PREFIX="telegram:pending:";
function failureReason(data){
 const text=String(data.description||'').toLowerCase();
 return data.parameters?.migrate_to_chat_id?'GROUP_MIGRATED':/chat not found/.test(text)?'CHAT_NOT_FOUND':
  /not enough rights|have no rights|forbidden|kicked|not a member/.test(text)?'GROUP_ACCESS':
  /too many requests/.test(text)?'RATE_LIMIT':'PROVIDER_REJECTED';
}
export async function diagnoseTelegramGroups(env,{read=fetch}={}){
 if(!telegramConfigured(env))return {configured:false,groups:[]};
 const groups=[];
 for(const id of telegramChats(env).filter(x=>x.startsWith('-'))){
  try{
   const r=await read('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/getChat',{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:id}),
    signal:AbortSignal.timeout(10000),redirect:'manual'});
   const data=await r.json().catch(()=>({}));
   let member=null;
   if(r.ok&&data.ok===true){
    const response=await read('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/getChatMember',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({chat_id:id,user_id:Number(env.TELEGRAM_BOT_TOKEN.split(':')[0])}),
      signal:AbortSignal.timeout(10000),redirect:'manual'});
    const info=await response.json().catch(()=>({}));
    member=info.ok===true?{status:info.result?.status||null,
      canSendMessages:info.result?.can_send_messages??null}:{status:null,code:info.error_code||response.status,reason:failureReason(info)};
   }
   groups.push({ok:r.ok&&data.ok===true,type:data.result?.type||null,member,
    defaultCanSendMessages:data.result?.permissions?.can_send_messages??null,
    code:data.error_code||r.status,reason:data.ok===true?null:failureReason(data),
    migrationReported:!!data.parameters?.migrate_to_chat_id});
  }catch{groups.push({ok:false,code:'TRANSPORT',reason:'TRANSPORT'});}
 }
 return {configured:true,groups};
}
export function telegramChats(env){
 const raw=env.TELEGRAM_CHAT_IDS||env.TELEGRAM_CHAT_ID||"";
 if(typeof raw!=="string")return [];
 const ids=[...new Set(raw.split(/[,;\s]+/).filter(Boolean))];
 return ids.length>0&&ids.length<=10&&ids.every(id=>/^-?\d+$/.test(id))?ids:[];
}
export function telegramConfiguration(env){
 const token=typeof env.TELEGRAM_BOT_TOKEN==="string"?env.TELEGRAM_BOT_TOKEN:"";
 const chats=env.TELEGRAM_CHAT_IDS||env.TELEGRAM_CHAT_ID||"";
 const tokenStatus=!token?"missing":/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)?"format_valid":"invalid_format";
 const chatStatus=!chats?"missing":telegramChats(env).length?"format_valid":"invalid_format";
 const enabled=env.TELEGRAM_ENABLED==="true";
 return {enabled,tokenStatus,chatStatus,destinations:telegramChats(env).length,
  missingOrInvalid:[
   ...(!enabled?["TELEGRAM_ENABLED debe ser texto true"]:[]),
   ...(tokenStatus!=="format_valid"?["TELEGRAM_BOT_TOKEN "+tokenStatus]:[]),
   ...(chatStatus!=="format_valid"?["TELEGRAM_CHAT_IDS "+chatStatus]:[])
  ]};
}
export function telegramConfigured(env){
 return env.TELEGRAM_ENABLED==="true" &&
  /^\d+:[A-Za-z0-9_-]{20,}$/.test(env.TELEGRAM_BOT_TOKEN||"") &&
  telegramChats(env).length>0;
}
export async function queueTelegram(env,alert,now=Date.now()){
 if(!telegramConfigured(env)||alert.test===true||alert.category==='radiacion_uv'||!rainMessageAboveThreshold(alert))return;
 try{
  const sensor=["lluvia","ascenso_sat","radiacion_uv","viento"].includes(alert.category);
  const uvDate=alert.category==="pronostico_uv"?new Intl.DateTimeFormat("en-CA",{
   timeZone:"America/Guayaquil",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(alert.observedAt)):null;
  const expiresAt=Math.min(now+24*3600000,Date.parse(alert.observedAt)+(sensor?30*60000:24*3600000),
   uvDate?Date.parse(uvDate+"T15:00:00-05:00"):Infinity,
   ["pronostico_diario","actualizacion_pronostico"].includes(alert.category)?Date.parse((alert.dailyForecast?.date||new Intl.DateTimeFormat("en-CA",{timeZone:"America/Guayaquil",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(alert.observedAt)))+"T23:59:59-05:00"):Infinity);
  if(!Number.isFinite(expiresAt)||expiresAt<=now)return;
  for(const chatId of telegramChats(env)){
   const recipientKey=alert.id+":"+chatId,key=PREFIX+recipientKey;
   if(await env.ALERTS.get("telegram:sent:"+recipientKey)||await env.ALERTS.get(key))continue;
   await env.ALERTS.put(key,JSON.stringify({alert,chatId,recipientKey,attempts:0,nextAt:now,expiresAt}),{expirationTtl:86400});
  }
 }catch{console.error("BCBSD_TELEGRAM_QUEUE_ERROR");}
}
// Enlace directo al punto en el mapa de Waze (solo avisos viales de Waze con punto validado).
export function wazeMapLine(alert){
  const p=alert?.wazePoint;
  if(!String(alert?.source||"").startsWith("Waze App")||!Number.isFinite(p?.lat)||!Number.isFinite(p?.lon))return null;
  return "🗺️ Ver en el mapa de Waze: https://www.waze.com/ul?ll="+p.lat.toFixed(5)+"%2C"+p.lon.toFixed(5)+"&z=8&utm_source=bcbsd";
}
export function telegramMessage(alert){
 return telegramMessageRaw(alert).replace(/\bSanta\s+del\s+Toachi\b/gi,'Santa María del Toachi');
}
function telegramMessageRaw(alert){
 if(alert.category==='reporte_hidrologico'&&alert.hydroReport)return hydroReportText(alert.hydroReport);
 if(alert.category==="informacion_temporal")return [alert.title,alert.body,"🔗 Ver comunicado en la aplicación: "+BASE+"/?tab=cantonal"].join("\n\n").slice(0,4000);
 if(alert.category==='pronostico_diario'&&alert.dailyForecast){
  const esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const time=new Date(alert.observedAt).toLocaleString('es-EC',{timeZone:'America/Guayaquil',
   day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const weather=dailyRainRecommendation(alert.dailyForecast);
  const body=dailyForecastText(alert.dailyForecast).split('\n').map((line,i)=>{
   if(i===0)return '<b>'+esc(line)+'</b>';
   const m=line.match(/^(🌡️|☀️|🌧️|🌦️|⛈️|☁️|🌤️) ([^:]+): (.*)$/u);
   return m?m[1]+' <b>'+esc(m[2])+':</b> '+esc(m[3]):esc(line);
  }).join('\n');
  return ['<b>'+esc(alert.title)+'</b>',body,'<b>Sector:</b> '+esc(alert.location),
   '<b>Lectura / publicación:</b> '+esc(time),
   '<b>Fuente:</b> '+esc(alert.source),
   '<b>📌 RECOMENDACIÓN</b>',esc(alert.recommendation),weather?esc(weather):null,
   '<b>Detalle:</b> '+esc(BASE+'/?alert='+encodeURIComponent(alert.id))]
   .filter(Boolean).join('\n\n').slice(0,4000);
 }
 if(alert.category==='lluvia'&&alert.rainReport)return [alert.title,rainReportText(alert.rainReport),
  'Fuente: '+alert.source,'Detalle: '+BASE+'/?alert='+encodeURIComponent(alert.id),
  '📌 RECOMENDACIÓN PREVENTIVA: '+alert.recommendation].join('\n\n');
 return [alert.title,alert.category==='lluvia'&&alert.rainReport?rainReportText(alert.rainReport):alert.category==="pronostico_diario"?dailyForecastText(alert.dailyForecast):alert.body,
  alert.category==="lluvia"&&alert.weatherSnapshot?weatherSnapshotText(alert.weatherSnapshot):null,"Sector: "+alert.location,
  wazeMapLine(alert),
  "Lectura / publicación: "+new Date(alert.observedAt).toLocaleString("es-EC",{timeZone:"America/Guayaquil",hourCycle:"h23"}),
  "Fuente: "+alert.source,alert.recommendation,"Detalle: "+BASE+"/?alert="+encodeURIComponent(alert.id)]
  .filter(Boolean).join("\n\n").slice(0,4000);
}
export async function drainTelegram(env,{now=Date.now(),read=fetch}={}){
 if(!telegramConfigured(env))return {enabled:false,accepted:0,failed:0};
 const summary={enabled:true,checkedAt:new Date(now).toISOString(),accepted:0,failed:0,expired:0};
 const migrations=new Map();
 const list=await env.ALERTS.list({prefix:PREFIX,limit:10});
 for(const item of list.keys){
  const job=await env.ALERTS.get(item.name,"json");
  if(!job)continue;
  if(job.alert?.category==='ascenso_sat'){
   // Retirar únicamente avisos SAT legados sin evidencia de cruce ascendente.
   const crossing=job.alert.satCrossing;
   if(!validSatCrossing(crossing,job.alert.observedAt)||job.expiresAt<=now){await env.ALERTS.delete(item.name);continue;}
   const state=await env.ALERTS.get('native:state','json');
   const record=state?.sat?.[crossing.sensor];
   // KV puede propagar la cola antes del estado. Esperar, sin publicar ni borrar.
   if(!record||Date.parse(record.lastObserved)<Date.parse(job.alert.observedAt))continue;
   if(!queuedSatStillCurrent(job.alert,record,now)){await env.ALERTS.delete(item.name);continue;}
  }
  if(job.alert?.category==='radiacion_uv'){await env.ALERTS.delete(item.name);continue;}
  // Primero depurar estaciones válidas de una cola mixta heredada.
  if(job.alert?.category==='lluvia'&&job.alert.rainReport&&env.RAIN_NOTIFICATION_STATE){
   const reviewed=revalidatePendingRain(
    {category:'lluvia',rainReport:job.alert.rainReport},env.RAIN_NOTIFICATION_STATE,now);
   if(!reviewed){await env.ALERTS.delete(item.name);continue;}
   job.alert={...job.alert,rainReport:reviewed.rainReport,title:reviewed.title,
    body:reviewed.body,level:reviewed.level,importance:reviewed.importance,
    recommendation:reviewed.recommendation};
  }
  if(!rainMessageAboveThreshold(job.alert)){await env.ALERTS.delete(item.name);continue;}
  // Sustituir sólo la cola de avisos individuales de lluvia de estaciones;
  // los avisos combinados, SAT y las demás categorías conservan su entrega.
  if(env.RAIN_COORDINATOR&&env.RAIN_GROUP_ENABLED!=='false'&&job.alert?.category==='lluvia'&&!job.alert.rainReport&&
    /^[🟢🟡🟠🔴🚨🟣\s]*(?:ACTUALIZACIÓN )?LLUVIA (?:DÉBIL \(BAJA\)|MODERADA \(MEDIA\)|FUERTE \(ALTA\)|MUY FUERTE \(MUY ALTA\)|EXTREMA \(CRÍTICA\)) ·/u.test(job.alert.title||'')){
    await env.ALERTS.delete(item.name);continue;
  }
  if(!telegramChats(env).includes(job.chatId)){await env.ALERTS.delete(item.name);continue;}
  if(job.expiresAt<=now){await env.ALERTS.delete(item.name);summary.expired++;continue;}
  if(job.nextAt>now)continue;
  const sentKey="telegram:sent:"+job.recipientKey;
  if(await env.ALERTS.get(sentKey)){await env.ALERTS.delete(item.name);continue;}
  // INAMHI solo texto: no pedir imágenes ni posponer la entrega por falta de PNG.
  // Se preserva por separado la fotografía autorizada de un comunicado histórico.
  const communicationPhoto=job.alert.id==="7dcce18a-896e-4403-9a25-ac674585eb08"
    ?BASE+"/comunicados/inamhi-el-nino-20261023.jpeg":null;
  const text=telegramMessage(job.alert),photo=!!communicationPhoto||
    ["radiacion_uv","pronostico_uv"].includes(job.alert.category);
  const migrationKey='telegram:migration:'+job.chatId;
  const migrated=migrations.has(job.chatId)?migrations.get(job.chatId):await env.ALERTS.get(migrationKey);
  let target=/^-100\d+$/.test(migrated||'')?migrated:job.chatId;
  const request=async(withPhoto)=>{
   const body={chat_id:target,disable_notification:false,
    ...(withPhoto?{photo:communicationPhoto||BASE+"/uv-proteccion.png",
      caption:(communicationPhoto?job.alert.title+"\n\nINAMHI · Gobierno del Ecuador · 23 oct 2026.\nDocumento original completo.":text).slice(0,1000)}:
      {text,...(job.alert.category==='pronostico_diario'&&job.alert.dailyForecast?{parse_mode:'HTML'}:{}),link_preview_options:{is_disabled:true}}),
    reply_markup:{inline_keyboard:[[{text:"Leer detalle",url:BASE+"/?alert="+encodeURIComponent(job.alert.id)}]]}};
   const response=await read("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/"+(withPhoto?"sendPhoto":"sendMessage"),
    {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),
     signal:AbortSignal.timeout(10000),redirect:"manual"});
   const data=await response.json().catch(()=>({}));
   const migration=data.parameters?.migrate_to_chat_id;
   return {ok:response.ok&&data.ok===true,code:data.error_code||response.status,retryAfter:data.parameters?.retry_after,
    reason:data.ok===true?null:failureReason(data),
    migrateTo:response.status===400&&Number.isSafeInteger(migration)&&String(migration).startsWith('-100')?String(migration):null};
  };
  let result;
  try{
   result=await request(photo);
   // Telegram certifica el cambio del MISMO grupo; conservar el destino configurado y los recibos.
   if(!result.ok&&result.migrateTo&&job.chatId.startsWith('-')){
    target=result.migrateTo;
    await env.ALERTS.put(migrationKey,target);
    migrations.set(job.chatId,target);
    result=await request(photo);
   }
   if(photo&&!communicationPhoto&&!result.ok&&result.code===400)result=await request(false);
  }
  catch{result={ok:false,code:"TRANSPORT"};}
  if(result.ok){
   await env.ALERTS.put(sentKey,"1",{expirationTtl:14*86400});
   await env.ALERTS.delete(item.name);summary.accepted++;
  }else{
   summary.failed++;job.attempts++;job.lastErrorCode=result.code;job.lastErrorReason=result.reason||'TRANSPORT';
   // Timeout puede significar respuesta perdida tras entrega: no prometer exactamente una entrega.
   const delay=Math.max(60000*Math.min(2**job.attempts,60),Math.min(Number(result.retryAfter)||0,3600)*1000);
   job.nextAt=now+delay;
   if(job.attempts>=6||[401,403].includes(result.code))await env.ALERTS.delete(item.name);
   else await env.ALERTS.put(item.name,JSON.stringify(job),{expirationTtl:86400});
   summary.lastErrorCode=result.code;
  }
 }
 await env.ALERTS.put("telegram:status",JSON.stringify(summary),{expirationTtl:7*86400});
 return summary;
}








