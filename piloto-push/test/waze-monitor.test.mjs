import test from "node:test";
import assert from "node:assert/strict";
import {normalizeWaze,wazeNotice,eligibleWazeNotice,runWazeMonitor,wazeStatus,readWaze,wazeRemovalNotice} from "../src/waze-monitor.js";
const fixed=new Date("2026-10-15T21:22:31.000Z");
const ms=(n=0)=>fixed.getTime()+n*60000;
const place={x:-79.182045,y:-0.242046};
function alert({id="7f8e4ec8-e05a-4ed0-a702-f651a3891293",type="HAZARD",
  subtype="HAZARD_WEATHER_FLOOD",minsAgo=1,reliability=10,city="Santo Domingo de los Colorados"}={}){
  return {uuid:id,type,subtype,location:place,street:"Av. Quevedo",city,
    pubMillis:ms(-minsAgo),reliability,confidence:-1};
}
function feed(changes={}){return {alerts:[alert()],jams:[],irregularities:[],
  endTimeMillis:ms(),...changes};}
function kv(){
 const map=new Map();
 return {map,async get(k,kind){const v=map.get(k);return kind==="json"&&v?JSON.parse(v):v??null;},
   async put(k,v){map.set(k,v);},async delete(k){map.delete(k);}};
}
test("muestra Waze: arrays, cierres antiguos y confianza -1",()=>{
 const data=normalizeWaze(feed({alerts:[alert(),alert({minsAgo:1000000,
   type:"ROAD_CLOSED",subtype:"ROAD_CLOSED_EVENT"})]}),fixed);
 assert.equal(data.alerts.length,1);
 assert.equal(data.totals.historicalAlerts,1);
 assert.equal(data.alerts[0].confidence,-1);
 assert.equal(data.alerts[0].category,"inundacion");
});
test("jam id numérico, retraso -1 como bloqueo y congestión reciente",()=>{
 const data=normalizeWaze(feed({jams:[
   {id:123456,uuid:123456,level:5,delay:-1,speedKMH:0,length:350,
     line:[{x:-79.18,y:-.24},{x:-79.19,y:-.25}],pubMillis:ms(-2)},
   {id:99,level:3,delay:120,line:[{x:-79.18,y:-.24},{x:-79.19,y:-.25}],pubMillis:ms(-200)}
 ]}),fixed);
 assert.equal(data.jams.length,1);
 assert.equal(data.jams[0].id,"123456");
 assert.equal(data.jams[0].blocked,true);
 assert.equal(data.jams[0].delayMinutes,null);
 assert.equal(data.totals.oldJams,1);
});
test("procesa irregularidades, tendencia y resumen agregado con formato updateTime",()=>{
 const data=normalizeWaze({updateTime:ms(),alerts:[],jams:[],
  usersOnJams:[{jamLevel:0,wazersCount:16}],
  lengthOfJams:[{jamLevel:3,jamLength:13864}],
  routes:[],
  irregularities:[{id:1121543896,updateDateMillis:String(ms(-2)),
   line:[{x:-79.200554,y:-0.274466},{x:-79.201595,y:-0.275572}],
   speed:17.53,regularSpeed:44.68,delaySeconds:670,length:4371,trend:1}]},fixed);
 assert.equal(data.irregularities.length,1);
 assert.equal(data.irregularities[0].id,"1121543896");
 assert.equal(data.irregularities[0].delayMinutes,11.2);
 assert.equal(data.irregularities[0].trend,1);
 assert.equal(data.metrics.lengths[0].lengthM,13864);
 assert.equal(data.metrics.usersOnJams[0].weightedCount,16);
});
test("no transforma un informe de otro cantón en notificación",()=>{
 const a=normalizeWaze(feed({alerts:[alert({city:"El Carmen"})]}),fixed).alerts[0];
 assert.equal(a.scope,"fuera");
 assert.equal(eligibleWazeNotice(a,fixed,new Date(ms(-10)).toISOString()),false);
});
test("rechaza datos incompletos, fechas futuras y feed atrasado",()=>{
 assert.throws(()=>normalizeWaze({alerts:[]},fixed),/estructura_invalida/);
 assert.throws(()=>normalizeWaze(feed({endTimeMillis:ms(-20)}),fixed),/feed_desactualizado/);
 assert.throws(()=>normalizeWaze(feed({endTimeMillis:ms(11)}),fixed),/feed_desactualizado/);
});
test("aviso explica que Waze no confirma y recomienda a primera respuesta",()=>{
 const a=normalizeWaze(feed(),fixed).alerts[0],n=wazeNotice(a);
 assert.match(n.body,/no confirmada por BCB-SD/);
 assert.match(n.recommendation,/Primera respuesta/);
 assert.match(n.recommendation,/Ciudadanía/);
 assert.match(n.recommendation,/rutas alternas/);
 assert.match(n.eventKey,/^vial-waze-/);
 assert.ok(n.recommendation.length<=350);
});
test("deshabilitado: toma datos pero nunca envía ni activa Telegram",async()=>{
 const store=kv(),env={WAZE_FEED_URL:"https://example.org/private-token",WAZE_NOTIFY:"false",ALERTS:store};
 let sends=0;
 const x=await runWazeMonitor(env,{now:fixed,read:async()=>feed(),
   publish:async()=>{sends++;}});
 assert.equal(x.state,"revisado");assert.equal(sends,0);
 const s=await wazeStatus(env,{now:fixed});
 assert.equal(s.notificationsEnabled,false);
 assert.equal(JSON.stringify(s).includes("private-token"),false);
});
test("primer encendido de notificaciones no dispara reportes ya recibidos",async()=>{
 const store=kv(),env={WAZE_FEED_URL:"https://example.org/x",WAZE_NOTIFY:"false",ALERTS:store};
 let sent=0;const publish=async()=>{sent++;return {delivery:{acceptedByPushService:1}};};
 await runWazeMonitor(env,{now:fixed,read:async()=>feed(),publish});
 env.WAZE_NOTIFY="true";
 await runWazeMonitor(env,{now:new Date(ms(2)),read:async()=>feed({endTimeMillis:ms(2)}),publish});
 assert.equal(sent,0);
});
test("dos lecturas nuevas, éxito y antirrepetición por incidente",async()=>{
 const store=kv(),env={WAZE_FEED_URL:"https://example.org/x",WAZE_NOTIFY:"true",ALERTS:store};
 let sent=0;const publish=async()=>{sent++;return {delivery:{acceptedByPushService:1}};};
 await runWazeMonitor(env,{now:fixed,read:async()=>feed({alerts:[]}),publish});
 const fresh=alert({minsAgo:-1});
 await runWazeMonitor(env,{now:new Date(ms(2)),read:async()=>feed({endTimeMillis:ms(2),alerts:[fresh]}),publish});
 assert.equal(sent,0);
 await runWazeMonitor(env,{now:new Date(ms(4)),read:async()=>feed({endTimeMillis:ms(4),alerts:[fresh]}),publish});
 assert.equal(sent,1);
 await runWazeMonitor(env,{now:new Date(ms(6)),read:async()=>feed({endTimeMillis:ms(6),alerts:[fresh]}),publish});
 assert.equal(sent,1);
});
test("fallo de entrega no marca incidente como notificado",async()=>{
 const store=kv(),env={WAZE_FEED_URL:"https://example.org/x",WAZE_NOTIFY:"true",ALERTS:store};
 await runWazeMonitor(env,{now:fixed,read:async()=>feed({alerts:[]})});
 const fresh=alert({minsAgo:-1});
 await runWazeMonitor(env,{now:new Date(ms(2)),read:async()=>feed({endTimeMillis:ms(2),alerts:[fresh]})});
 const result=await runWazeMonitor(env,{now:new Date(ms(4)),read:async()=>feed({endTimeMillis:ms(4),alerts:[fresh]}),
   publish:async()=>({delivery:{acceptedByPushService:0,failed:1}})});
 assert.equal(result.delivery[0].pushAccepted,false);
 assert.equal(store.map.has("waze:notified:"+fresh.uuid),false);
});
test("ante fallo del feed conserva última consulta sin alertar",async()=>{
 const store=kv(),env={WAZE_FEED_URL:"https://example.org/x",ALERTS:store};
 await runWazeMonitor(env,{now:fixed,read:async()=>feed()});
 const result=await runWazeMonitor(env,{now:new Date(ms(2)),read:async()=>{throw Error("secret:https://example.org/x");}});
 assert.equal(result.state,"parcial");
 assert.equal(result.errors[0].reason,"consulta_fallida");
 assert.equal(result.alerts,1);
 assert.equal(JSON.stringify(result).includes("example.org"),false);
});
test("lector no sigue redirecciones y restringe respuestas malformadas",async()=>{
 const fetcher=async(url,opts)=>{
   assert.equal(opts.redirect,"manual");
   return {ok:true,headers:new Headers(),text:async()=>"{invalid"};
 };
 await assert.rejects(()=>readWaze("https://example.org/private",fetcher),/json_invalido/);
 await assert.rejects(()=>readWaze("http://example.org/private",fetcher),/configuracion_insegura/);
});

test("Waze retiró reporte: avisa solo tras tres cortes nuevos, sin afirmar reapertura",async()=>{
  const store=kv(),env={WAZE_FEED_URL:"https://example.org/x",WAZE_NOTIFY:"true",ALERTS:store};
  const sent=[],publish=async e=>{sent.push(e);return {delivery:{acceptedByPushService:1}};};
  const initial=alert({minsAgo:-1});
  await runWazeMonitor(env,{now:fixed,read:async()=>feed({alerts:[]}),publish});
  for(const minute of [2,4]){
    await runWazeMonitor(env,{now:new Date(ms(minute)),
      read:async()=>feed({endTimeMillis:ms(minute),alerts:[initial]}),publish});
  }
  assert.equal(sent.length,1);
  assert.match(sent[0].title,/POSIBLE ANEGAMIENTO/);
  for(const minute of [6,8]){
    await runWazeMonitor(env,{now:new Date(ms(minute)),
      read:async()=>feed({endTimeMillis:ms(minute),alerts:[]}),publish});
  }
  assert.equal(sent.length,1,"La primera y segunda ausencia no provocan retirada");
  const finished=await runWazeMonitor(env,{now:new Date(ms(10)),
    read:async()=>feed({endTimeMillis:ms(10),alerts:[]}),publish});
  assert.equal(sent.length,2);
  assert.match(sent[1].title,/WAZE RETIRÓ/);
  assert.match(sent[1].body,/NO confirma que la vía esté habilitada/);
  assert.equal(sent[1].observedAt,new Date(ms(10)).toISOString());
  assert.notEqual(sent[1].eventKey,sent[0].eventKey);
  assert.equal(finished.delivery.filter(x=>x.kind==="retirado_de_waze").length,1);
  await runWazeMonitor(env,{now:new Date(ms(12)),
    read:async()=>feed({endTimeMillis:ms(12),alerts:[]}),publish});
  assert.equal(sent.length,2,"No reiterar retiradas ya notificadas");
});
test("Si reaparece el mismo UUID antes del tercer corte, se cancela la retirada",async()=>{
  const store=kv(),env={WAZE_FEED_URL:"https://example.org/x",WAZE_NOTIFY:"true",ALERTS:store};
  const item=alert({minsAgo:-1}),sent=[];
  const publish=async e=>{sent.push(e);return {delivery:{acceptedByPushService:1}};};
  await runWazeMonitor(env,{now:fixed,read:async()=>feed({alerts:[]}),publish});
  for(const n of [2,4])await runWazeMonitor(env,{now:new Date(ms(n)),
    read:async()=>feed({endTimeMillis:ms(n),alerts:[item]}),publish});
  for(const n of [6,8,10,12,14]){
    const visible=n===8||n===14;
    await runWazeMonitor(env,{now:new Date(ms(n)),
      read:async()=>feed({endTimeMillis:ms(n),alerts:visible?[item]:[]}),publish});
  }
  assert.equal(sent.length,1,"No notificar ausencias interrumpidas por reaparición");
});
test("Una nueva lectura del mismo feed no cuenta como confirmación adicional",async()=>{
  const store=kv(),env={WAZE_FEED_URL:"https://example.org/x",WAZE_NOTIFY:"true",ALERTS:store};
  const item=alert({minsAgo:-1}),sent=[];
  const publish=async e=>{sent.push(e);return {delivery:{acceptedByPushService:1}};};
  await runWazeMonitor(env,{now:fixed,read:async()=>feed({alerts:[]}),publish});
  for(const n of [2,4])await runWazeMonitor(env,{now:new Date(ms(n)),
    read:async()=>feed({endTimeMillis:ms(n),alerts:[item]}),publish});
  for(const n of [6,8,10,12])await runWazeMonitor(env,{now:new Date(ms(n)),
    read:async()=>feed({endTimeMillis:ms(6),alerts:[]}),publish,force:true});
  assert.equal(sent.length,1);
});
test("Sin conexión o con fuente incompleta no se comunica la retirada",async()=>{
  const store=kv(),env={WAZE_FEED_URL:"https://example.org/x",WAZE_NOTIFY:"true",ALERTS:store};
  const sent=[],publish=async e=>{sent.push(e);return {delivery:{acceptedByPushService:1}};};
  const alerted=alert({minsAgo:-1});
  const other=Array.from({length:50},(_,i)=>alert({
    id:"a"+String(i).padStart(35,"0"),minsAgo:0}));
  await runWazeMonitor(env,{now:fixed,read:async()=>feed({alerts:other}),publish});
  for(const n of [2,4])await runWazeMonitor(env,{now:new Date(ms(n)),
    read:async()=>feed({endTimeMillis:ms(n),alerts:[alerted,...other]}),publish});
  assert.equal(sent.length,1,"Solo aviso relevante confirmado, no los 50 históricos");
  for(const n of [6,8,10]){
    const res=await runWazeMonitor(env,{now:new Date(ms(n)),
      read:async()=>n===8?Promise.reject(Error("feed indisponible")):
        feed({endTimeMillis:ms(n),alerts:[]}),publish});
    if(n===8)assert.equal(res.state,"parcial");
  }
  assert.equal(sent.length,1,"Caída o reducción brusca no prueba cierre resuelto");
});
test("Si falla el envío de la retirada, se reintenta sin duplicar la publicación",async()=>{
  const store=kv(),env={WAZE_FEED_URL:"https://example.org/x",WAZE_NOTIFY:"true",ALERTS:store};
  const alerted=alert({minsAgo:-1});
  let removed=0;
  const publish=async e=>{
    if(e.eventKey.includes("retirado")){removed++;return {delivery:{acceptedByPushService:removed===1?0:1,failed:removed===1?1:0}};}
    return {delivery:{acceptedByPushService:1}};
  };
  await runWazeMonitor(env,{now:fixed,read:async()=>feed({alerts:[]}),publish});
  for(const n of [2,4])await runWazeMonitor(env,{now:new Date(ms(n)),read:async()=>feed({endTimeMillis:ms(n),alerts:[alerted]}),publish});
  for(const n of [6,8,10,12,14])await runWazeMonitor(env,{now:new Date(ms(n)),read:async()=>feed({endTimeMillis:ms(n),alerts:[]}),publish});
  assert.equal(removed,2);
});
test("Si Waze conserva UUID aunque el registro cumpla 24h no se notifica retirada",async()=>{
  const store=kv(),env={WAZE_FEED_URL:"https://example.org/x",WAZE_NOTIFY:"true",ALERTS:store};
  const existing=alert(),normalized=normalizeWaze(feed(),fixed).alerts[0];
  await store.put("waze:tracked-notified",JSON.stringify([{
    id:normalized.id,category:normalized.category,street:normalized.street,
    city:normalized.city,reportedAt:normalized.reportedAt,lastSeenAt:fixed.toISOString(),
    missingCount:0,missingSince:null,lastMissingFeedAt:null,state:"visible"
  }]));
  let sent=0;
  for(const n of [24*60+2,24*60+4,24*60+6]){
    const now=new Date(ms(n));
    const result=await runWazeMonitor(env,{now,read:async()=>feed({
      endTimeMillis:ms(n),alerts:[existing]}),
      publish:async()=>{sent++;return {delivery:{acceptedByPushService:1}};}});
    assert.equal(result.state,"revisado");
  }
  assert.equal(sent,0,"La caducidad del filtro interno no equivale a retiro por Waze");
});
test("Al desactivar avisos Waze no envía actualizaciones de retirada",async()=>{
  const store=kv(),env={WAZE_FEED_URL:"https://example.org/x",WAZE_NOTIFY:"false",ALERTS:store};
  const normalized=normalizeWaze(feed(),fixed).alerts[0];
  await store.put("waze:tracked-notified",JSON.stringify([{
    id:normalized.id,category:normalized.category,street:normalized.street,
    city:normalized.city,reportedAt:normalized.reportedAt,missingCount:2,
    missingSince:fixed.toISOString(),lastMissingFeedAt:fixed.toISOString(),state:"visible"
  }]));
  let sent=0;
  await runWazeMonitor(env,{now:new Date(ms(4)),
    read:async()=>feed({endTimeMillis:ms(4),alerts:[]}),
    publish:async()=>{sent++;return {delivery:{acceptedByPushService:1}};}});
  assert.equal(sent,0);
});
test("El aviso de retirada respeta el validador de la plataforma",async()=>{
  const a=normalizeWaze(feed(),fixed).alerts[0];
  const n=wazeRemovalNotice(a,fixed);
  assert.equal(n.verified,true);
  assert.equal(n.importance,"informativa");
  assert.match(n.recommendation,/transitabilidad/);
  assert.ok(n.body.length<=350);
});
import {heavyTrafficNotice,eligibleHeavyTraffic} from "../src/waze-monitor.js";
import {validateIncident} from "../src/validate-incident.js";
const irr=(over={})=>({id:7001,updateDateMillis:String(ms(-1)),street:"E20",city:"",
 line:[{x:-79.05,y:-0.29},{x:-79.04,y:-0.30}],speed:5.2,regularSpeed:30.6,delaySeconds:2040,length:3500,trend:1,...over});
test("tránsito inusual (como el correo Waze «Heavy traffic»): avisa una vez por vía, en el cantón",async()=>{
 const store=kv(),env={WAZE_FEED_URL:"https://example.org/x",WAZE_NOTIFY:"true",ALERTS:store},sent=[];
 const publish=async n=>{sent.push(n);return {ok:true,delivery:{acceptedByPushService:1}};};
 const f=(t,i)=>feed({alerts:[],endTimeMillis:ms(t),irregularities:i.map(x=>({...x,updateDateMillis:String(ms(t-1))}))});
 await runWazeMonitor(env,{now:new Date(ms(0)),read:async()=>f(0,[irr()]),publish});assert.equal(sent.length,0,"exige dos cortes");
 await runWazeMonitor(env,{now:new Date(ms(2)),read:async()=>f(2,[irr()]),publish});
 const heavy=sent.filter(n=>n.eventKey.startsWith("vial-waze-trafico-"));assert.equal(heavy.length,1);
 assert.match(heavy[0].body,/83 % más lento/);assert.match(heavy[0].body,/34 min/);assert.match(heavy[0].body,/3,5 km/);
 assert.ok(validateIncident(heavy[0],ms(2)));
 // Misma vía con otra irregularidad dentro de 90 min: no repite.
 await runWazeMonitor(env,{now:new Date(ms(4)),read:async()=>f(4,[irr(),irr({id:7002})]),publish});
 await runWazeMonitor(env,{now:new Date(ms(6)),read:async()=>f(6,[irr(),irr({id:7002})]),publish});
 assert.equal(sent.filter(n=>n.eventKey.startsWith("vial-waze-trafico-")).length,1);
});
test("tránsito inusual: no avisa demoras menores, colas cortas ni fuera del cantón",()=>{
 const base={id:"1",scope:"por_verificar",lat:-0.29,lon:-79.05,delayMinutes:34,lengthM:3500};
 assert.equal(eligibleHeavyTraffic(base),true);
 assert.equal(eligibleHeavyTraffic({...base,delayMinutes:12}),false);
 assert.equal(eligibleHeavyTraffic({...base,lengthM:500}),false);
 assert.equal(eligibleHeavyTraffic({...base,lat:-0.45,lon:-78.6}),false);
 assert.equal(eligibleHeavyTraffic({...base,scope:"fuera"}),false);
 const n=heavyTrafficNotice({...base,street:"E20",city:"",speedKmh:5.2,usualSpeedKmh:30.6,reportedAt:fixed.toISOString()});
 assert.match(n.title,/TRÁNSITO INUSUAL EN E20/);assert.match(n.body,/no confirmado por BCB-SD/);
});
import {telegramMessage,wazeMapLine} from "../src/telegram-channel.js";
test("tránsito inusual en Telegram incluye enlace al punto en el mapa de Waze",()=>{
 const n=heavyTrafficNotice({id:"1",scope:"por_verificar",lat:-0.29,lon:-79.05,delayMinutes:34,lengthM:3500,
  street:"E20",city:"",speedKmh:5.2,usualSpeedKmh:30.6,reportedAt:fixed.toISOString()});
 const alert={...validateIncident(n,fixed.getTime()),id:"abc",wazePoint:n.wazePoint};
 const msg=telegramMessage(alert);
 assert.match(msg,/Ver en el mapa de Waze: https:\/\/www\.waze\.com\/ul\?ll=-0\.29000%2C-79\.05000/);
 assert.match(msg,/Detalle: /);
 assert.equal(wazeMapLine({source:"INAMHI",wazePoint:{lat:1,lon:1}}),null);
});
import {wazeIncidentKind} from "../src/waze-monitor.js";
test("todo peligro o suceso en la vía es elegible, con texto e importancia propios",()=>{
 const base={id:"7f8e4ec8-e05a-4ed0-a702-f651a3891293",scope:"prioritario",reliability:8,reportedAt:fixed.toISOString(),street:"E20",city:"Santo Domingo",lat:-0.25,lon:-79.17};
 const since=new Date(ms(-60)).toISOString();
 assert.equal(eligibleWazeNotice({...base,category:"accidente",detail:"ACCIDENT_MINOR"},fixed,since),false,"accidente leve no se avisa");
 assert.equal(eligibleWazeNotice({...base,category:"accidente",detail:"ACCIDENT_MAJOR"},fixed,since),true);
 assert.equal(eligibleWazeNotice({...base,category:"peligro",detail:"HAZARD_ON_ROAD_TRAFFIC_LIGHT_FAULT"},fixed,since),false,"semáforo dañado no se avisa");
 for(const [category,detail] of [["peligro","HAZARD_ON_ROAD_OBJECT"],["peligro","HAZARD_ON_SHOULDER_CAR_STOPPED"],["clima","HAZARD_WEATHER_FOG"]])
  assert.equal(eligibleWazeNotice({...base,category,detail},fixed,since),true,detail);
 assert.equal(eligibleWazeNotice({...base,category:"otro",detail:"POLICE"},fixed,since),false);
 assert.equal(eligibleWazeNotice({...base,category:"peligro",detail:"HAZARD_ON_ROAD_OBJECT",reliability:5},fixed,since),false);
 const slide=wazeNotice({...base,category:"peligro",detail:"HAZARD_ON_ROAD_OBJECT",description:"derrumbe tapa un carril"});
 assert.match(slide.title,/DESLIZAMIENTO O DERRUMBE/);assert.equal(slide.importance,"alta");assert.match(slide.body,/Comentario del conductor/);
 assert.ok(validateIncident(slide,fixed.getTime()));
 const minor=wazeNotice({...base,category:"accidente",detail:"ACCIDENT_MINOR"});
 assert.match(minor.title,/ACCIDENTE DE TRÁNSITO/);assert.equal(minor.importance,"informativa");
 assert.equal(wazeIncidentKind({...base,category:"clima",detail:"HAZARD_WEATHER_FOG"}).text,"Neblina densa");
});
