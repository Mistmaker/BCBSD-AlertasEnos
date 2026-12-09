import {advanceRainGroup,groupedRainAlert,RAIN_GROUP_RULES,RAIN_STATION_COUNT} from './rain-group.js';
import {queueTelegram,drainTelegram,telegramChats,telegramConfigured} from './telegram-channel.js';
import {revalidatePendingRain} from './rain-pending-guard.js';
// Sólo los recibos/colas de lluvia se trasladan al almacén consistente. Los
// documentos siguen publicándose en ALERTS para el detalle y la lista existentes.
export class RainDeliveryStore{
 constructor(storage,external,now=Date.now()){this.storage=storage;this.external=external;this.now=now;}
 owns(key){return /^(?:delivery:|telegram:(?:pending:|sent:|status$))/.test(key);}
 async get(key,type){if(!this.owns(key))return this.external.get(key,type);
  const x=await this.storage.get('delivery:'+key);if(!x||x.expiresAt<=this.now)return null;
  return (type==='json'||type?.type==='json')?JSON.parse(x.value):x.value;
 }
 async put(key,value,options={}){if(!this.owns(key))return this.external.put(key,value,options);
  return this.storage.put('delivery:'+key,{value,expiresAt:this.now+(options.expirationTtl||14*86400)*1000});
 }
 async delete(key){return this.owns(key)?this.storage.delete('delivery:'+key):this.external.delete(key);}
 async list({prefix='',limit=100}={}){
  if(!this.owns(prefix))return this.external.list({prefix,limit});
  const found=await this.storage.list({prefix:'delivery:'+prefix});const keys=[];
  for(const [key,value] of found){if(value.expiresAt<=this.now){await this.storage.delete(key);continue;}
   let due=true;if(prefix==='telegram:pending:')try{due=JSON.parse(value.value).nextAt<=this.now;}catch{}
   keys.push({name:key.slice(9),due});
  }
  keys.sort((a,b)=>Number(b.due)-Number(a.due));
  return {keys:keys.slice(0,limit).map(({name})=>({name})),list_complete:keys.length<=limit};
 }
}
export class RainCoordinatorBase{
 constructor(ctx,env,publish,read=fetch){this.ctx=ctx;this.env=env;this.publish=publish;this.read=read;this.tail=Promise.resolve();}
 serial(fn){const p=this.tail.then(fn);this.tail=p.catch(()=>{});return p;}
 async loadState(){
  const state=await this.ctx.storage.get('state');if(!state)return null;
  state.outbox=(await Promise.all((state.outbox||[]).map(job=>typeof job==='string'?this.ctx.storage.get(job):job))).filter(Boolean);
  return state;
 }
 async saveState(state){
  // Cada reporte ocupa su propia clave (límite de tamaño por valor de DO).
  // El índice, los episodios y los nuevos reportes se confirman atómicamente.
  await this.ctx.storage.transaction(async storage=>{
   const keys=[];
   for(const job of state.outbox||[]){const key='rain-outbox:'+job.raw.eventKey;keys.push(key);await storage.put(key,job);}
   const previous=await storage.get('state');
   for(const key of previous?.outbox||[])if(typeof key==='string'&&!keys.includes(key))await storage.delete(key);
   await storage.put('state',{...state,outbox:keys});
  });
 }
 async fetch(request){return this.serial(async()=>{
  if(request.method==='GET'&&new URL(request.url).pathname==='/status'){
   const state=await this.loadState();return Response.json({ok:true,initialized:!!state,sequence:state?.sequence||0,lastProcessedAt:state?.lastProcessedAt||null});
  }
  if(request.method!=='POST')return new Response('Método no permitido',{status:405});
  const text=await request.text();if(text.length>40000)return new Response('Demasiados datos',{status:413});
  const input=JSON.parse(text),now=Date.parse(input.now);
  if(!Number.isFinite(now)||!Array.isArray(input.stations)||input.stations.length>RAIN_STATION_COUNT)return new Response('Corte inválido',{status:400});
  const saved=await this.loadState()||{version:1,sequence:0,stations:{},outbox:[]};
  let report=null,state=saved;
  if(!saved.lastProcessedAt||now>=Date.parse(saved.lastProcessedAt)){
   ({state,report}=advanceRainGroup(saved,input.stations,now));state.lastProcessedAt=input.now;
   state.outbox ||= [];
   if(report)state.outbox.push({raw:groupedRainAlert(report),createdAt:now,expiresAt:now+30*60000,appDone:false,attempts:0,nextAt:now});
   // Estado y outbox se escriben juntos ANTES de cualquier envío externo.
   await this.saveState(state);
  }
  const result=await this.flush(state,now);
  return Response.json({ok:true,generated:!!report,...result});
 });}
 async flush(state,now){
  const alerts=new RainDeliveryStore(this.ctx.storage,this.env.ALERTS,now),env={...this.env,ALERTS:alerts,RAIN_NOTIFICATION_STATE:state};
  let attempted=0;
  // Revalidar todas las colas antes de enviar Push o Telegram. Los recibos
  // aceptados se conservan individualmente para impedir duplicados.
  for(const job of state.outbox||[]){
   if(job.expired||job.expiresAt<=now){job.expired=true;continue;}
   const reviewed=revalidatePendingRain(job.raw,state,now);
   if(!reviewed){job.expired=true;job.appStatus='cancelado_por_umbral_o_vigencia';continue;}
   job.raw=reviewed;
   if(job.alert)job.alert={...job.alert,rainReport:reviewed.rainReport,
    title:reviewed.title,body:reviewed.body,level:reviewed.level,
    importance:reviewed.importance,recommendation:reviewed.recommendation};
  }
  for(const job of state.outbox||[]){
   if(job.expired||job.expiresAt<=now){job.expired=true;continue;}
   if(job.appDone||job.nextAt>now||attempted>=4)continue;attempted++;
   try{
    const result=await this.publish(env,job.raw),d=result.delivery||{};job.alertId=result.alertId;job.alert=result.alert||job.alert;
    job.appDone=result.ok===true&&!d.failed&&((d.acceptedByPushService||0)+(d.alreadyAccepted||0)>0||d.subscribed===0||result.duplicate===true);
    job.appStatus=job.appDone?'entrega_completada':'pendiente';
   }catch{job.appStatus='pendiente';}
   job.attempts++;job.nextAt=now+Math.min(15,2**Math.min(job.attempts-1,4))*60000;
   await this.saveState(state);
  }
  // Reintentar el encolado aunque Push ya esté confirmado. queueTelegram usa
  // los recibos por destinatario del mismo almacén consistente.
  for(const job of state.outbox||[])if(!job.expired&&job.alert)await queueTelegram(env,job.alert,now);
  // Su propio almacén de recibos mantiene Telegram independiente de Push.
  const telegram=await drainTelegram(env,{now,read:this.read}).catch(()=>({failed:1}));
  const pending=await alerts.list({prefix:'telegram:pending:',limit:100});
  for(const job of state.outbox||[]){
   if(!telegramConfigured(env)){job.telegramStatus='no_configurado';continue;}
   const recipients=telegramChats(env),receipts=job.alertId?await Promise.all(recipients.map(id=>alerts.get('telegram:sent:'+job.alertId+':'+id))):[];
   job.telegramStatus=receipts.length&&receipts.every(Boolean)?'entrega_completada':job.expired?'caducado':pending.keys.some(k=>k.name.startsWith('telegram:pending:'+job.alertId+':'))?'pendiente':'sin_entrega_confirmada';
  }
  const latest=(state.outbox||[]).find(job=>job.raw.observedAt===state.lastReportAt);
  if(latest)state.lastReportDelivery={alertId:latest.alertId||null,application:latest.appStatus||'pendiente',telegram:latest.telegramStatus||'pendiente'};
  state.outbox=(state.outbox||[]).filter(j=>!j.expired&&(!j.appDone||!['entrega_completada','no_configurado'].includes(j.telegramStatus)));
  await this.saveState(state);
  const summary={version:1,checkedAt:new Date(now).toISOString(),rules:RAIN_GROUP_RULES,lastReportAt:state.lastReportAt||null,
   nextReminderAt:state.nextReminderAt||null,lastReportDelivery:state.lastReportDelivery||null,configuredStations:RAIN_STATION_COUNT,stations:Object.entries(state.stations).map(([id,r])=>({id,name:r.last?.name||r.name||id,
    observedAt:r.last?.observedAt||null,episodeStartedAt:r.episode?.startedAt||null,interrupted:r.episode?.interrupted===true,
    stale:r.currentAt!==state.lastProcessedAt,rank:r.last?.rank??null,notifiedRank:r.episode?.notifiedRank??null})),pendingApplication:state.outbox.filter(j=>!j.appDone).length,pendingTelegram:state.outbox.filter(j=>!['entrega_completada','no_configurado'].includes(j.telegramStatus)).length};
  await this.env.ALERTS.put('rain-group:status',JSON.stringify(summary),{expirationTtl:2*86400});
  if(summary.pendingApplication||summary.pendingTelegram)await this.ctx.storage.setAlarm(Date.now()+60000);
  return {reportsPending:state.outbox.length,applicationPending:summary.pendingApplication,telegramPending:summary.pendingTelegram,telegramAccepted:telegram.accepted||0};
 }
 async alarm(){return this.serial(async()=>{if(this.env.RAIN_GROUP_ENABLED==='false')return;const state=await this.loadState();if(state)await this.flush(state,Date.now());});}
}
export async function runGroupedRain(env,{now=new Date(),native:providedNative,publicData:providedPublic,inamhiData:providedInamhi}={}){
 if(!env.RAIN_COORDINATOR||env.RAIN_GROUP_ENABLED==='false')return {enabled:false};
 const [native,publicData,inamhiData]=await Promise.all([
  providedNative===undefined?env.ALERTS.get('native:rain-observations','json'):providedNative,
  providedPublic===undefined?env.ALERTS.get('public-weather:status','json'):providedPublic,
  providedInamhi===undefined?env.ALERTS.get('inamhi-rain:status','json'):providedInamhi]);
 const stations=[...(native?.stations||[]).map(s=>({...s,checkedAt:native.checkedAt})),
  ...(publicData?.stations||[]).map(s=>({...s,checkedAt:publicData.checkedAt})),
  ...(inamhiData?.stations||[]).map(s=>({...s,checkedAt:inamhiData.checkedAt}))];
 const target=env.RAIN_COORDINATOR.get(env.RAIN_COORDINATOR.idFromName('lluvia-diez-estaciones-v1'));
 const response=await target.fetch('https://rain.internal/advance',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({now:now.toISOString(),stations})});
 if(!response.ok)throw Error('Coordinador de lluvia no disponible');return response.json();
}

