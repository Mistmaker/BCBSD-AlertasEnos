import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import worker, {pushNotificationText} from "../src/worker.js";

const b64 = bytes => Buffer.from(bytes).toString("base64url");
test("SAT con entrega parcial reintenta sólo el teléfono pendiente y conserva un único detalle",async()=>{
 const keys=await makeKeys(),one=await subscription(),two=await subscription();two.endpoint+="-two";
 const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,VAPID_SUBJECT:"mailto:test@example.com",
  ADMIN_TOKEN:"admin",ENROLL_CODE:"test",SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV()};
 await env.SUBSCRIPTIONS.put("device:one",JSON.stringify(one));await env.SUBSCRIPTIONS.put("device:two",JSON.stringify(two));
 const counts=new Map(),oldFetch=globalThis.fetch;
 globalThis.fetch=async endpoint=>{counts.set(endpoint,(counts.get(endpoint)||0)+1);return new Response("",{status:endpoint===two.endpoint&&counts.get(endpoint)===1?503:201});};
 const event={verified:true,category:"ascenso_sat",importance:"alta",level:"ascenso_confirmado",eventKey:"sat-101-ascenso-"+Date.now(),
  title:"SAT 2 · ascenso confirmado",body:"Subió de 1.49 a 1.50 m.",location:"Río Damas",source:"SAT BCB-SD",observedAt:new Date().toISOString(),recommendation:"Vigilar el cauce."};
 try{
  const first=await call(env,"/api/publish",event,"admin");assert.equal(first.payload.delivery.failed,1);
  const second=await call(env,"/api/publish",event,"admin");assert.equal(second.payload.delivery.acceptedByPushService,1);
  assert.equal(second.payload.alertId,first.payload.alertId);assert.equal(counts.get(one.endpoint),1);assert.equal(counts.get(two.endpoint),2);
  const third=await call(env,"/api/publish",event,"admin");assert.equal(third.payload.duplicate,true);
  assert.equal((await env.ALERTS.list({prefix:"alert:"})).keys.length,1);
 }finally{globalThis.fetch=oldFetch;}
});
test("diagnóstico detecta una vigilancia de minuto retrasada antes de mostrarla operativa",async()=>{
 const env={ALERTS:new MemoryKV(),SUBSCRIPTIONS:new MemoryKV()};
 await env.ALERTS.put("native:last-monitor",JSON.stringify({consultedAt:new Date(Date.now()-4*60000).toISOString(),sources:{weather:5,sat2:true,sat3:true},errors:[]}));
 const result=await call(env,"/api/vigilancia/status");assert.equal(result.payload.stale,true);assert.equal(result.payload.operational,false);
});
test("retira habilitación falsa, corrige detalle y notifica la rectificación una sola vez por dispositivo",async()=>{
 const keys=await makeKeys(),push=await subscription();
 const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,VAPID_SUBJECT:"mailto:test@example.com",
  ADMIN_TOKEN:"admin",ENROLL_CODE:"test",SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV()};
 await env.SUBSCRIPTIONS.put("device:one",JSON.stringify(push));
 const id=crypto.randomUUID();
 await env.ALERTS.put("alert:"+id,JSON.stringify({id,category:"otro_incidente",importance:"alta",level:"nuevo",
  title:"✅ AVENIDA ESMERALDAS · HABILITACIÓN REPORTADA",body:"Vía habilitada según la fuente.",
  location:"Avenida Esmeraldas, Santo Domingo",source:"https://eldiario.ec/centro/rutas-alternas-socavon/",
  observedAt:new Date().toISOString(),publishedAt:new Date().toISOString(),recommendation:"Viajar."}));
 let sent=0;const oldFetch=globalThis.fetch;
 globalThis.fetch=async()=>{sent++;return new Response("",{status:201});};
 try{
  const denied=await call(env,"/api/admin/retract-road-errors",{});assert.equal(denied.status,401);
  const first=await call(env,"/api/admin/retract-road-errors",{},"admin");
  assert.equal(first.payload.corrected.length,1);assert.equal(sent,1);
  const original=await env.ALERTS.get("alert:"+id,"json");
  assert.ok(original.hiddenFromHistoryAt);assert.match(original.title,/RETIRADO/);
  assert.equal(original.retractedOriginal.body,"Vía habilitada según la fuente.");
  const detail=await call(env,"/api/alerts/"+id);assert.match(detail.payload.alert.body,/queda retirado/);
  const again=await call(env,"/api/admin/retract-road-errors",{},"admin");assert.equal(sent,1);
  assert.equal(again.payload.corrected.length,0);
  assert.equal(again.payload.skippedAlreadyCorrected,1);
 }finally{globalThis.fetch=oldFetch;}
});

test("rectificación histórica antigua no genera 503 ni vuelve a enviar dos veces",async()=>{
 const keys=await makeKeys(),push=await subscription(),id=crypto.randomUUID();
 const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,VAPID_SUBJECT:"mailto:test@example.com",
  ADMIN_TOKEN:"admin",ENROLL_CODE:"test",SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV()};
 await env.SUBSCRIPTIONS.put("device:one",JSON.stringify(push));
 const originalDate=new Date(Date.now()-72*3600*1000).toISOString();
 await env.ALERTS.put("alert:"+id,JSON.stringify({id,category:"otro_incidente",
  title:"⚠️ AVISO RETIRADO · AVENIDA ESMERALDAS",body:"Corrección anterior",location:"Avenida Esmeraldas",
  source:"https://eldiario.ec/centro/rutas-alternas/",retractedOriginal:{
    title:"✅ AVENIDA ESMERALDAS · HABILITACIÓN REPORTADA",body:"Apertura no corroborada"
  },retractedAt:originalDate,hiddenFromHistoryAt:originalDate}));
 let attempts=0;const oldFetch=globalThis.fetch;
 globalThis.fetch=async()=>{attempts++;return new Response("",{status:201});};
 try{
  const first=await call(env,"/api/admin/retract-road-errors",{},"admin");
  assert.equal(first.status,200);assert.equal(first.payload.corrected.length,1);
  assert.equal(first.payload.pending,false);
  assert.equal(attempts,1);
  const preserved=await env.ALERTS.get("alert:"+id,"json");
  assert.equal(preserved.retractedAt,originalDate,"no reescribir fecha de retiro histórico");
  const again=await call(env,"/api/admin/retract-road-errors",{},"admin");
  assert.equal(again.status,200);assert.equal(again.payload.corrected.length,0);
  assert.equal(again.payload.skippedAlreadyCorrected,1);assert.equal(attempts,1);
 }finally{globalThis.fetch=oldFetch;}
});

test("rectificación vial en lotes usa cursor y termina sin escanear todo en una sola solicitud",async()=>{
 class PaginatedKV extends MemoryKV {
  async list({prefix="",limit=25,cursor}={}){
   const keys=[...this.data.keys()].filter(x=>x.startsWith(prefix)).sort();
   const start=cursor?Number(cursor):0,subset=keys.slice(start,start+limit);
   const finish=start+limit>=keys.length;
   return {keys:subset.map(name=>({name})),list_complete:finish,cursor:finish?undefined:String(start+limit)};
  }
 }
 const env={ADMIN_TOKEN:"admin",ALERTS:new PaginatedKV(),SUBSCRIPTIONS:new MemoryKV()};
 for(let i=0;i<56;i++)await env.ALERTS.put("alert:"+String(i).padStart(4,"0"),JSON.stringify({id:"nonroad-"+i,title:"Alerta no vial",source:"BCB-SD"}));
 let cursor=null,total=0,calls=0;
 do{
  const response=await call(env,"/api/admin/retract-road-errors",cursor?{cursor}:{},"admin");
  assert.equal(response.status,200);assert.ok(response.payload.scanned<=25);
  assert.equal(response.payload.errors.length,0);
  total+=response.payload.scanned;calls++;cursor=response.payload.nextCursor;
  if(!cursor)assert.equal(response.payload.complete,true);
 }while(cursor&&calls<6);
 assert.equal(total,56);assert.equal(calls,3);
});

test("reporte diario actualiza pronóstico pendiente sin otra notificación ni otra publicación",async()=>{
  const keys=await makeKeys(),push=await subscription();
  const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,
    VAPID_SUBJECT:"mailto:test@example.com",ADMIN_TOKEN:"admin",ENROLL_CODE:"enroll",
    SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV()};
  await env.SUBSCRIPTIONS.put("device:one",JSON.stringify(push));
  const report=Object.fromEntries(["advertencia","situacion","tendencia","sngr","novedades","fuentes","operativa"]
    .map(k=>[k,k==="tendencia"?"Pronóstico del día pendiente de actualización.":"Texto confirmado."]));
  report.generatedAt=new Date().toISOString();
  const event={verified:true,category:"alerta_oficial",importance:"informativa",level:"nuevo",
    eventKey:"reporte-diario-2026-10-13",title:"🌦️ REPORTE METEOROLÓGICO – SANTO DOMINGO",
    body:"Reporte matinal.",location:"Santo Domingo",source:"INAMHI y BCB-SD",
    observedAt:new Date().toISOString(),recommendation:"Consultar reporte.",report};
  const oldFetch=globalThis.fetch;let sent=0;
  globalThis.fetch=async()=>{sent++;return new Response("",{status:201});};
  try{
    const first=await call(env,"/api/publish",event,"admin");
    assert.equal(first.status,200);assert.equal(sent,1);
    report.tendencia="PRONÓSTICO INAMHI DEL DÍA: nublado.";
    const next=await call(env,"/api/publish",event,"admin");
    assert.equal(next.payload.duplicate,true);assert.equal(sent,1);
    assert.equal(next.payload.alertId,first.payload.alertId);
    const detail=await call(env,"/api/alerts/"+first.payload.alertId);
    assert.equal(detail.payload.alert.dailyReport,true);
    assert.equal(detail.payload.alert.report.tendencia,report.tendencia);
    assert.equal((await env.ALERTS.list({prefix:"alert:"})).keys.length,1);
  }finally{globalThis.fetch=oldFetch;}
});

for(const kind of ["alerta_oficial","otro_incidente"]){
test("avisos documentales "+kind+": reintenta solo fallidos y recupera teléfonos nuevos",async()=>{
  const keys=await makeKeys();
  const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,
    VAPID_SUBJECT:"mailto:test@example.com",ADMIN_TOKEN:"admin",ENROLL_CODE:"enroll",
    SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV()};
  const first=await subscription(),second=await subscription(),third=await subscription();
  first.endpoint+="-one";second.endpoint+="-two";third.endpoint+="-three";
  await env.SUBSCRIPTIONS.put("device:one",JSON.stringify(first));
  await env.SUBSCRIPTIONS.put("device:two",JSON.stringify(second));
  const counts=new Map(),oldFetch=globalThis.fetch;
  globalThis.fetch=async endpoint=>{
    counts.set(endpoint,(counts.get(endpoint)||0)+1);
    return new Response("",{status:endpoint===second.endpoint && counts.get(endpoint)===1?503:201});
  };
  const event={verified:true,category:kind,importance:"alta",level:"nuevo",
    eventKey:kind==="alerta_oficial"?"inamhi-test-current":"vial-test-current",
    title:"Aviso vigente comprobado",body:"Documento de fuente verificada.",
    location:"Santo Domingo",source:"https://example.org/fuente",
    observedAt:new Date().toISOString(),recommendation:"Consultar el detalle."};
  try{
    const a=await call(env,"/api/publish",event,"admin");
    assert.equal(a.status,200);assert.equal(a.payload.delivery.acceptedByPushService,1);
    assert.equal(a.payload.delivery.failed,1);
    const b=await call(env,"/api/publish",event,"admin");
    assert.equal(b.payload.alertId,a.payload.alertId);
    assert.equal(b.payload.delivery.acceptedByPushService,1);
    assert.equal(counts.get(first.endpoint),1);assert.equal(counts.get(second.endpoint),2);
    await env.SUBSCRIPTIONS.put("device:three",JSON.stringify(third));
    const c=await call(env,"/api/publish",event,"admin");
    assert.equal(c.payload.delivery.acceptedByPushService,1);
    assert.equal(c.payload.delivery.alreadyAccepted,2);
    const d=await call(env,"/api/publish",event,"admin");
    assert.equal(d.payload.duplicate,true);
    assert.equal(counts.get(third.endpoint),1);
    assert.equal((await env.ALERTS.list({prefix:"alert:"})).keys.length,1);
    if(kind==="otro_incidente"){
      const update={...event,eventKey:event.eventKey+"-revision",body:"Nueva actualización comprobada del incidente."};
      const fresh=await call(env,"/api/publish",update,"admin");
      assert.equal(fresh.payload.delivery.acceptedByPushService,3);
      assert.notEqual(fresh.payload.alertId,a.payload.alertId);
      const detail=await call(env,"/api/alerts/"+fresh.payload.alertId);
      assert.equal(detail.payload.alert.body,update.body,"Una revisión no reutiliza el cuerpo antiguo por compartir título y fuente");
      const repeated=await call(env,"/api/publish",update,"admin");
      assert.equal(repeated.payload.duplicate,true);
    }
  }finally{globalThis.fetch=oldFetch;}
});
}

class MemoryKV {
  constructor() { this.data = new Map(); }
  async get(key, format) {
    const value = this.data.get(key);
    return value === undefined ? null : format === "json" ? JSON.parse(value) : value;
  }
  async put(key, value) { this.data.set(key, value); }
  async delete(key) { this.data.delete(key); }
  async list({prefix = "",limit = 100} = {}) {
    return {keys:[...this.data.keys()].filter(x=>x.startsWith(prefix)).slice(0,limit).map(name=>({name}))};
  }
}

async function makeKeys() {
  const pair = await webcrypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const publicKey = new Uint8Array(await webcrypto.subtle.exportKey("raw",pair.publicKey));
  const privateJwk = await webcrypto.subtle.exportKey("jwk",pair.privateKey);
  return {publicKey:b64(publicKey),privateKey:privateJwk.d};
}
async function subscription() {
  const pair=await webcrypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);
  const p256dh = new Uint8Array(await webcrypto.subtle.exportKey("raw",pair.publicKey));
  return {
    endpoint:"https://web.push.apple.com/QWL_test_subscription_123456789",
    keys: {
      auth:b64(webcrypto.getRandomValues(new Uint8Array(16))),
      p256dh:b64(p256dh)
    }
  };
}
function request(path,body,token) {
  return new Request("https://vigilancia-test.example"+path,{
    method:body===undefined?"GET":"POST",
    headers:{
      ...(body===undefined?{}:{"content-type":"application/json"}),
      ...(token?{"x-admin-token":token}:{})
    },
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
}
async function call(env,path,body,token) {
  const response=await worker.fetch(request(path,body,token),env);
  return {status:response.status,payload:await response.json()};
}

test("recuperación de informe exige administrador y solo consulta fuentes reales",async()=>{
  const env={VAPID_PUBLIC_KEY:"public",VAPID_PRIVATE_KEY:"private",VAPID_SUBJECT:"mailto:test@example.com",
    ENROLL_CODE:"enroll",ADMIN_TOKEN:"admin",SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV()};
  assert.equal((await call(env,"/api/admin/refresh-report",{})).status,401);
  const originalFetch=globalThis.fetch;
  const urls=[];
  globalThis.fetch=async url=>{urls.push(url);return new Response(JSON.stringify({devices:[]}),{status:200});};
  try {
    const res=await call(env,"/api/admin/refresh-report",{},"admin");
    assert.equal(res.status,200); // Diagnóstico ejecutado: sensores no verificados.
    assert.equal(res.payload.ok,true);
    assert.equal(res.payload.complete,false);
    assert.equal(res.payload.degraded,true);
    assert.deepEqual(res.payload.missingSources,{weatherExpected:5,weatherVerified:0,
      sat2Verified:false,sat3Verified:false});
    assert.equal(res.payload.notificationSent,false);
    assert.equal(urls.length,3);
    assert.ok(urls.every(url=>url.startsWith("https://monitor.cbsd.gob.ec/")));
    assert.equal(await env.ALERTS.get("native:state"),null);
    assert.equal(await env.ALERTS.get("native:last-monitor"),null);
  } finally {globalThis.fetch=originalFetch;}
});

test("flujo completo: inscribir iPhone, cifrar aviso Web Push real, abrir detalle y evitar repetidos",async()=>{
  const keys=await makeKeys();
  const env={
    VAPID_PUBLIC_KEY:keys.publicKey,
    VAPID_PRIVATE_KEY:keys.privateKey,
    VAPID_SUBJECT:"mailto:alertas@ejemplo.org",
    ENROLL_CODE:"CodigoMuySeguro12345",
    ADMIN_TOKEN:"TokenAdministradorDistintoSeguro123",
    SUBSCRIPTIONS:new MemoryKV(),
    ALERTS:new MemoryKV(),
    ASSETS:{fetch:async()=>new Response("ok")}
  };
  const push=await subscription();
  const initial=await call(env,"/api/health");
  assert.equal(initial.status,200);
  assert.equal(initial.payload.configured,true);
  assert.equal((await call(env,"/api/config")).payload.vapidPublicKey,keys.publicKey);

  const denied=await call(env,"/api/subscribe",{code:"incorrecto",subscription:push});
  assert.equal(denied.status,403);
  const oldSharedCode=await call(env,"/api/subscribe",{code:env.ENROLL_CODE,subscription:push});
  assert.equal(oldSharedCode.status,403); // Código antiguo ya no abre altas nuevas.
  const forbiddenCreate=await call(env,"/api/admin/create",{name:"Gestor Uno"});
  assert.equal(forbiddenCreate.status,401);
  const created=await call(env,"/api/admin/create",{name:"Gestor Uno"},env.ADMIN_TOKEN);
  assert.equal(created.status,201);
  assert.match(created.payload.code,/^SD-[A-F0-9]{36}$/);
  const before=await call(env,"/api/admin/people",undefined,env.ADMIN_TOKEN);
  assert.equal(before.payload.people.length,1);
  assert.equal(before.payload.people[0].devices,0);
  assert.equal(before.payload.people[0].code,undefined); // Nunca revelar el código otra vez.
  const enroll=await call(env,"/api/subscribe",{code:created.payload.code,subscription:push});
  assert.equal(enroll.status,200);
  assert.equal((await env.SUBSCRIPTIONS.list({prefix:"device:"})).keys.length,1);
  const phoneCheck=await call(env,"/api/device/check",{subscription:push});
  assert.equal(phoneCheck.status,200);
  assert.equal(phoneCheck.payload.registered,true);
  assert.equal(phoneCheck.payload.enabled,true);
  const unauthorized=await call(env,"/api/test",{},"unauthorized");
  assert.equal(unauthorized.status,401);

  const sends=[];
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async (target,options)=>{
    sends.push({target,options});
    return new Response(null,{status:201});
  };
  try {
    const testPush=await call(env,"/api/test",{},env.ADMIN_TOKEN);
    assert.equal(testPush.status,200,JSON.stringify(testPush));
    assert.equal(testPush.payload.delivery.subscribed,1);
    assert.equal(testPush.payload.delivery.acceptedByPushService,1);
    assert.equal(sends.length,1);
    assert.match(sends[0].target,/^https:\/\/web\.push\.apple\.com\//);
    assert.equal(sends[0].options.method.toLowerCase(),"post");
    assert.match(String(sends[0].options.headers.authorization),/^vapid t=/);
    assert.equal(sends[0].options.headers["content-encoding"],"aes128gcm");
    assert.ok(sends[0].options.body.byteLength>=100);
    const recentAfterTest=await call(env,"/api/alerts/recent");
    assert.equal(recentAfterTest.status,200);
    assert.equal(recentAfterTest.payload.alerts.length,0); // La prueba no se presenta como aviso real.

    const stored=await call(env,"/api/alerts/"+testPush.payload.alertId);
    assert.equal(stored.status,200);
    assert.equal(stored.payload.alert.test,true);
    assert.match(stored.payload.alert.title,/PRUEBA/);
    assert.ok(stored.payload.alert.location && stored.payload.alert.source && stored.payload.alert.recommendation);

    const observedAt=new Date().toISOString();
    const input={
      verified:true,importance:"alta",category:"cierre_vial",
      eventKey:"cierre-test-vial-01",
      title:"🚧 Cierre vial importante confirmado",
      body:"Incidente de prueba confirmado por fuente de prueba.",
      location:"Tramo de prueba, Santo Domingo",
      roadSection:"Km 23, sector ficticio",
      impact:"cierre_total",status:"activo",
      source:"Fuente de prueba verificada",
      verificationReference:"Reporte de prueba 001",
      observedAt,
      recommendation:"Verificar vía habilitada por fuentes oficiales."
    };
    const publish=await call(env,"/api/publish",input,env.ADMIN_TOKEN);
    assert.equal(publish.status,200,JSON.stringify(publish));
    assert.equal(publish.payload.delivery.acceptedByPushService,1);
    assert.equal(sends.length,2);

    const recentAlerts=await call(env,"/api/alerts/recent");
    assert.equal(recentAlerts.status,200);
    assert.equal(recentAlerts.payload.alerts.length,1);
    assert.equal(recentAlerts.payload.alerts[0].id,publish.payload.alertId);
    assert.equal(recentAlerts.payload.alerts[0].title,input.title);
    assert.ok(Number.isFinite(Date.parse(recentAlerts.payload.alerts[0].publishedAt)));

    const repeated=await call(env,"/api/publish",input,env.ADMIN_TOKEN);
    assert.equal(repeated.payload.duplicate,true);
    assert.equal(sends.length,2);

    const reopening=await call(env,"/api/publish",{
      ...input,status:"restablecido",impact:"paso_controlado",
      title:"✅ Paso controlado restablecido"
    },env.ADMIN_TOKEN);
    assert.equal(reopening.status,200,JSON.stringify(reopening));
    assert.equal(sends.length,3);
    const details=await call(env,"/api/alerts/"+reopening.payload.alertId);
    const recentAfterReopen=await call(env,"/api/alerts/recent");
    assert.equal(recentAfterReopen.payload.alerts.length,2);
    assert.equal(details.payload.alert.status,"restablecido");
    assert.equal(details.payload.alert.roadSection,"Km 23, sector ficticio");
    assert.equal(details.payload.alert.verificationReference,"Reporte de prueba 001");
    const badRemove=await call(env,"/api/admin/remove",{id:created.payload.person.id});
    assert.equal(badRemove.status,401);
    const removed=await call(env,"/api/admin/remove",{id:created.payload.person.id},env.ADMIN_TOKEN);
    assert.equal(removed.status,200);
    assert.equal(removed.payload.removed,1);
    const badReenroll=await call(env,"/api/subscribe",{code:created.payload.code,subscription:push});
    assert.equal(badReenroll.status,403);
    const listAfter=await call(env,"/api/admin/people",undefined,env.ADMIN_TOKEN);
    assert.equal(listAfter.payload.deviceCount,0);
    const afterCheck=await call(env,"/api/device/check",{subscription:push});
    assert.equal(afterCheck.payload.registered,false);
    const after=await call(env,"/api/test",{},env.ADMIN_TOKEN);
    assert.equal(after.payload.delivery.subscribed,0);
    assert.equal(sends.length,3);
  } finally {
    globalThis.fetch=originalFetch;
  }
});

test("permite eliminar un dispositivo antiguo sin interrumpir los demás",async()=>{
  const keys=await makeKeys();
  const env={
    VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,
    VAPID_SUBJECT:"mailto:alertas@ejemplo.org",
    ENROLL_CODE:"CodigoMuySeguro12345",
    ADMIN_TOKEN:"TokenAdministradorDistintoSeguro123",
    SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV(),
    ASSETS:{fetch:async()=>new Response("ok")}
  };
  const oldDevice=await subscription();
  const oldKey="device:"+await (async()=>{
    const hash=await webcrypto.subtle.digest("SHA-256",new TextEncoder().encode(oldDevice.endpoint));
    return Buffer.from(hash).toString("hex");
  })();
  await env.SUBSCRIPTIONS.put(oldKey,JSON.stringify(oldDevice));
  const list=await call(env,"/api/admin/people",undefined,env.ADMIN_TOKEN);
  assert.equal(list.payload.legacy.length,1);
  const deleted=await call(env,"/api/admin/remove",{deviceKey:oldKey},env.ADMIN_TOKEN);
  assert.equal(deleted.status,200);
  assert.equal((await call(env,"/api/admin/people",undefined,env.ADMIN_TOKEN)).payload.deviceCount,0);
});

test("un envío rechazado permite reintentar el mismo evento",async()=>{
  const keys=await makeKeys();
  const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,
    VAPID_SUBJECT:"mailto:alertas@ejemplo.org",ENROLL_CODE:"CodigoMuySeguro12345",
    ADMIN_TOKEN:"TokenAdministradorDistintoSeguro123",
    SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV(),ASSETS:{fetch:async()=>new Response("ok")}};
  const data={verified:true,importance:"alta",category:"lluvia",level:"fuerte",
    eventKey:"retry-rain",title:"Lluvia fuerte",body:"Medición de prueba de unidad",
    location:"Santo Domingo",source:"Prueba de unidad",observedAt:new Date().toISOString(),
    recommendation:"Seguir instrucciones locales"};
  const empty=await call(env,"/api/publish",data,env.ADMIN_TOKEN);
  assert.equal(empty.payload.delivery.acceptedByPushService,0);
  assert.equal([...env.ALERTS.data.keys()].some(k=>k.startsWith("dedupe:")),false);
  const sub=await subscription();
  await env.SUBSCRIPTIONS.put("device:test",JSON.stringify(sub));
  const originalFetch=globalThis.fetch;
  try {
    globalThis.fetch=async()=>new Response("rejected",{status:503});
    const failed=await call(env,"/api/publish",data,env.ADMIN_TOKEN);
    assert.equal(failed.payload.delivery.failed,1);
    assert.equal([...env.ALERTS.data.keys()].some(k=>k.startsWith("dedupe:")),false);
    globalThis.fetch=async()=>new Response("accepted",{status:201});
    const retry=await call(env,"/api/publish",data,env.ADMIN_TOKEN);
    assert.equal(retry.payload.delivery.acceptedByPushService,1);
    const duplicate=await call(env,"/api/publish",data,env.ADMIN_TOKEN);
    assert.equal(duplicate.payload.duplicate,true);
  } finally {globalThis.fetch=originalFetch;}
});


test("el panorama cantonal se guarda sin Push aunque no existan nuevas alertas",async()=>{
  const env={
    VAPID_PUBLIC_KEY:"test",VAPID_PRIVATE_KEY:"test",VAPID_SUBJECT:"mailto:test@example.org",
    ENROLL_CODE:"test",ADMIN_TOKEN:"token-prueba",
    SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV(),ASSETS:{fetch:async()=>new Response("ok")}
  };
  const empty=await call(env,"/api/cantonal");
  assert.equal(empty.status,200);
  assert.equal(empty.payload.report,null);

  const report={
    generatedAt:new Date().toISOString(),
    advertencia:"Boletín vigente no confirmado en este corte.",
    situacion:"Lluvia verificada en estación Santa Martha: 8.4 mm.",
    tendencia:"Disminución observada de lluvia horaria.",
    sngr:"Sin boletín nuevo verificado.",
    novedades:"Sin incidentes nuevos verificados; no demuestra ausencia de emergencia.",
    fuentes:"Estaciones BCBSD 5/5; INAMHI consultado.",
    operativa:"Vigilar las condiciones y avisar a las autoridades competentes."
  };
  const unauthorized=await call(env,"/api/cantonal",{report});
  assert.equal(unauthorized.status,401);
  const malformed=await call(env,"/api/cantonal",{report:{...report,situacion:""}},env.ADMIN_TOKEN);
  assert.equal(malformed.status,422);
  const posted=await call(env,"/api/cantonal",{report},env.ADMIN_TOKEN);
  assert.equal(posted.status,200);
  assert.equal(posted.payload.updated,true);
  const reading=await call(env,"/api/cantonal");
  assert.equal(reading.status,200);
  assert.equal(reading.payload.report.situacion,report.situacion);
  assert.equal(reading.payload.stale,false);
  assert.equal(reading.payload.source,"monitoreo");
  assert.equal((await env.SUBSCRIPTIONS.list({prefix:"device:"})).keys.length,0);
  assert.equal((await env.ALERTS.list({prefix:"alert:"})).keys.length,0);

  const old={...report,generatedAt:new Date(Date.now()-10*60*1000).toISOString()};
  const ignored=await call(env,"/api/cantonal",{report:old},env.ADMIN_TOKEN);
  assert.equal(ignored.payload.updated,false);
  assert.equal((await call(env,"/api/cantonal")).payload.report.situacion,report.situacion);
  const staleReport={...report,generatedAt:new Date(Date.now()-80*60*1000).toISOString()};
  await env.ALERTS.put("cantonal:latest",JSON.stringify(staleReport));
  const health=await call(env,"/api/cantonal");
  assert.equal(health.status,200);
  assert.equal(health.payload.stale,true);
  assert.ok(health.payload.ageMinutes>=79);
});

test("diagnóstico público de cron solo devuelve información agregada y refleja retrasos",async()=>{
  const env={VAPID_PUBLIC_KEY:"test",VAPID_PRIVATE_KEY:"test",VAPID_SUBJECT:"mailto:prueba@ejemplo.org",
    ENROLL_CODE:"clave-prueba",ADMIN_TOKEN:"admin-prueba",SUBSCRIPTIONS:new MemoryKV(),
    ALERTS:new MemoryKV(),ASSETS:{fetch:async()=>new Response("ok")}};
  const initial=await call(env,"/api/vigilancia/status");
  assert.equal(initial.status,200);
  assert.equal(initial.payload.lastCheckedAt,null);
  assert.equal(initial.payload.stale,true);
  await env.ALERTS.put("native:last-monitor",JSON.stringify({
    consultedAt:new Date(Date.now()-95*60000).toISOString(),
    sources:{weather:5,sat2:true,sat3:true},candidates:2,
    delivery:[{accepted:1},{accepted:0}],errors:[]
  }));
  const stale=await call(env,"/api/vigilancia/status");
  assert.equal(stale.payload.stale,true);
  assert.equal(stale.payload.stationsChecked,5);
  assert.equal(stale.payload.acceptedPush,1);
  assert.equal(stale.payload.sat2Verified,true);
  assert.equal(stale.payload.sat3Verified,true);
});


test("un cron reciente con sensores faltantes no aparece como vigilancia verificada",async()=>{
  const env={VAPID_PUBLIC_KEY:"test",VAPID_PRIVATE_KEY:"test",VAPID_SUBJECT:"mailto:test@example.org",
    ENROLL_CODE:"test",ADMIN_TOKEN:"test",SUBSCRIPTIONS:new MemoryKV(),
    ALERTS:new MemoryKV(),ASSETS:{fetch:async()=>new Response("ok")}};
  await env.ALERTS.put("native:last-monitor",JSON.stringify({
    consultedAt:new Date().toISOString(),
    sources:{weather:4,sat2:true,sat3:false},candidates:2,
    delivery:[{accepted:0,failed:1,duplicate:false},{accepted:1,failed:0,duplicate:false}],
    errors:["SAT 3 sin lectura válida","Push rechazado por 1 destinatario(s)"]
  }));
  const check=await call(env,"/api/vigilancia/status");
  assert.equal(check.status,200);
  assert.equal(check.payload.stale,false);
  assert.equal(check.payload.operational,false);
  assert.equal(check.payload.sourcesVerified,false);
  assert.equal(check.payload.failedPush,1);
  assert.equal(check.payload.unacceptedAlerts,1);
  assert.equal(check.payload.acceptedPush,1);
  await env.ALERTS.put("native:last-monitor",JSON.stringify({
    consultedAt:new Date().toISOString(),
    sources:{weather:5,sat2:true,sat3:true},candidates:0,delivery:[],errors:[]
  }));
  const restored=await call(env,"/api/vigilancia/status");
  assert.equal(restored.payload.operational,true);
  assert.equal(restored.payload.unacceptedAlerts,0);
});

test("se permite nueva lluvia después de medirse cero, incluso antes de tres horas",async()=>{
  const keys=await makeKeys();
  const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,
    VAPID_SUBJECT:"mailto:alertas@ejemplo.org",ENROLL_CODE:"secure-enroll-code",
    ADMIN_TOKEN:"secure-admin-token",SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV(),
    ASSETS:{fetch:async()=>new Response("ok")}};
  await env.SUBSCRIPTIONS.put("device:estacion",JSON.stringify(await subscription()));
  const observation=new Date(Date.now()-2*60000).toISOString();
  const lastAlert=new Date(Date.now()-25*60000).toISOString();
  const zero=new Date(Date.now()-12*60000).toISOString();
  await env.ALERTS.put("canonical:lluvia:ambient-3",JSON.stringify({
    sentAt:lastAlert,observedAt:lastAlert,rank:3
  }));
  await env.ALERTS.put("native:state",JSON.stringify({
    version:1,sat:{},uv:{},rain:{"ambient-3":{lastZeroObserved:zero}}
  }));
  const alert={verified:true,importance:"alta",category:"lluvia",level:"fuerte",
    eventKey:"lluvia-ambient-3-ciclo-2-categoria-3",
    title:"Lluvia fuerte - Abraham Calazacón",body:"Nueva precipitación verificada",
    location:"Abraham Calazacón",source:"BCB-SD",observedAt:observation,
    recommendation:"Seguir información de fuentes oficiales."};
  const oldFetch=globalThis.fetch;
  try {
    globalThis.fetch=async()=>new Response(null,{status:201});
    const first=await call(env,"/api/publish",alert,env.ADMIN_TOKEN);
    assert.equal(first.status,200,JSON.stringify(first));
    assert.equal(first.payload.duplicate,false);
    assert.equal(first.payload.delivery.acceptedByPushService,1);
    const again=await call(env,"/api/publish",alert,env.ADMIN_TOKEN);
    assert.equal(again.payload.duplicate,true);
  } finally {globalThis.fetch=oldFetch;}
});

test("API distingue fallo Push de sensores completamente verificados",async()=>{
  const env={VAPID_PUBLIC_KEY:"test",VAPID_PRIVATE_KEY:"test",VAPID_SUBJECT:"mailto:test@example.org",
    ENROLL_CODE:"test",ADMIN_TOKEN:"test",
    SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV(),ASSETS:{fetch:async()=>new Response("ok")}};
  const stamp=new Date().toISOString();
  await env.ALERTS.put("native:last-monitor",JSON.stringify({
    consultedAt:stamp,lastVerifiedAt:stamp,sourceHealth:"completa",
    sources:{weather:5,sat2:true,sat3:true},candidates:1,
    delivery:[{accepted:0,failed:1,duplicate:false}],
    errors:["Push rechazado por 1 destinatario(s)"]
  }));
  const result=await call(env,"/api/vigilancia/status");
  assert.equal(result.status,200);
  assert.equal(result.payload.sourcesVerified,true);
  assert.equal(result.payload.sensorHealth,true);
  assert.equal(result.payload.operational,false);
  assert.equal(result.payload.failedPush,1);
  assert.equal(result.payload.unacceptedAlerts,1);
  assert.equal(result.payload.lastVerifiedAt,stamp);
});

test("varias novedades relevantes de un mismo corte conservan todas sus notificaciones y detalles individuales",async()=>{
  const keys=await makeKeys();
  const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,
    VAPID_SUBJECT:"mailto:alertas@ejemplo.org",ENROLL_CODE:"prueba-segura",
    ADMIN_TOKEN:"admin-seguro",SUBSCRIPTIONS:new MemoryKV(),
    ALERTS:new MemoryKV(),ASSETS:{fetch:async()=>new Response("ok")}};
  await env.SUBSCRIPTIONS.put("device:iPhone",JSON.stringify(await subscription()));
  const time=new Date().toISOString();
  const alerts=[
    {category:"viento",importance:"alta",level:"viento_precaucion",eventKey:"multi-viento-ambient-1",
      title:"Viento fuerte verificado Santa Martha",location:"Santa Martha"},
    {category:"lluvia",importance:"alta",level:"muy_fuerte",eventKey:"multi-ambient-2",
      title:"Lluvia muy fuerte verificada Abraham Calazacón",location:"Abraham Calazacón"},
    {category:"ascenso_sat",importance:"alta",level:"umbral_superado",eventKey:"multi-sat-101",
      title:"SAT 2 río Damas alcanzó umbral",location:"Alluriquín"}
  ];
  const originalFetch=globalThis.fetch;
  let pushCalls=0;
  try{
    globalThis.fetch=async()=>{pushCalls++;return new Response(null,{status:201});};
    const ids=[];
    for(const event of alerts){
      const delivered=await call(env,"/api/publish",{
        verified:true,...event,observedAt:time,source:"Fuente simulada de pruebas automáticas",
        body:"Novedad diferenciada y validada por el test",
        recommendation:"Seguir información preventiva."
      },env.ADMIN_TOKEN);
      assert.equal(delivered.status,200,JSON.stringify(delivered.payload));
      assert.equal(delivered.payload.delivery.acceptedByPushService,1);
      ids.push(delivered.payload.alertId);
    }
    assert.equal(pushCalls,3);
    assert.equal(new Set(ids).size,3);
    const history=await call(env,"/api/alerts/recent");
    assert.equal(history.payload.alerts.length,3);
    for(let n=0;n<3;n++){
      const detail=await call(env,"/api/alerts/"+ids[n]);
      assert.equal(detail.status,200);
      assert.equal(detail.payload.alert.title,alerts[n].title);
    }
    const repeat=await call(env,"/api/publish",{
      verified:true,...alerts[0],observedAt:time,source:"Fuente simulada de pruebas automáticas",
      body:"Novedad diferenciada y validada por el test",
      recommendation:"Seguir información preventiva."
    },env.ADMIN_TOKEN);
    assert.equal(repeat.payload.duplicate,true);
    assert.equal(pushCalls,3);
  }finally{globalThis.fetch=originalFetch;}
});


test("endpoint de condiciones meteorológicas expone medidas por estación sin pronosticar sol",async()=>{
  const env={VAPID_PUBLIC_KEY:"public",VAPID_PRIVATE_KEY:"private",
    VAPID_SUBJECT:"mailto:pruebas@ejemplo.org",ENROLL_CODE:"enroll",ADMIN_TOKEN:"admin",
    SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV()};
  const empty=await call(env,"/api/weather-visual");
  assert.equal(empty.status,200);
  assert.equal(empty.payload.report,null);
  const iso=new Date().toISOString();
  const visual={generatedAt:iso,stations:[{
    id:"ambient-1",name:"Unidad Aérea RPAS - BCBSD",
    location:"Santo Domingo",hourlyRainMm:0,rainLevel:null,observedAt:iso
  }],missingStations:["ambient-2","ambient-3","ambient-5","ambient-6"]};
  await env.ALERTS.put("native:weather-visual",JSON.stringify(visual));
  const response=await call(env,"/api/weather-visual");
  assert.equal(response.status,200);
  assert.equal(response.payload.stale,false);
  assert.equal(response.payload.observedOnly,true);
  assert.equal(response.payload.report.stations[0].hourlyRainMm,0);
  assert.equal(response.payload.report.stations[0].rainLevel,null);
  assert.equal(response.payload.source,"estaciones BCB-SD");
  assert.equal(response.payload.report.stations[0].forecast,undefined);
  visual.generatedAt=new Date(Date.now()-95*60000).toISOString();
  await env.ALERTS.put("native:weather-visual",JSON.stringify(visual));
  const stale=await call(env,"/api/weather-visual");
  assert.equal(stale.payload.stale,true);
  assert.ok(stale.payload.ageMinutes>=94);
});

test("Situación cantonal conserva advertencia INAMHI 79 tras nuevos cortes de sensores",async(t)=>{
  // Fecha del escenario: las fuentes documentadas deben seguir vigentes en la prueba.
  t.mock.timers.enable({apis:["Date"],now:new Date("2026-10-13T13:00:00Z")});
  const kv=new MemoryKV();
  const env={VAPID_PUBLIC_KEY:"public",VAPID_PRIVATE_KEY:"private",VAPID_SUBJECT:"mailto:pruebas@ejemplo.org",
    ENROLL_CODE:"enroll",ADMIN_TOKEN:"admin",SUBSCRIPTIONS:new MemoryKV(),ALERTS:kv};
  const note={
    id:"inamhi-79-2026-10-11",startsAt:"2026-10-11T15:00:00-05:00",
    expiresAt:"2026-10-14T10:00:00-05:00",
    title:"⚠️ INAMHI · ADVERTENCIA METEOROLÓGICA N.º 79",
    description:"Aumentará la intensidad de lluvia; es pronóstico, no medición.",
    origin:"INAMHI, publicación original",
    url:"https://x.com/inamhi_ec/status/2109379233210593446"
  };
  await kv.put("official:latest",JSON.stringify(note));
  await kv.put("official:cap-last",JSON.stringify({checkedAt:new Date().toISOString(),
    channel:"INAMHI CAP + recuperación documentada",sources:2,candidates:1,
    accepted:2,errors:[]}));
  for(let i=0;i<2;i++){
    const report={generatedAt:new Date(Date.now()-i*60000).toISOString(),
      advertencia:"En este corte no se consultó INAMHI",
      situacion:"Mediciones de estaciones",tendencia:"Local",
      sngr:"SNGR no consultado",novedades:"No consultadas",
      fuentes:"BCB-SD",operativa:"Seguimiento"};
    await kv.put("cantonal:latest",JSON.stringify(report));
    const current=await call(env,"/api/cantonal");
    assert.equal(current.status,200);
    assert.equal(current.payload.officialWarning.id,note.id);
    assert.match(current.payload.report.advertencia,/ADVERTENCIA METEOROLÓGICA N.º 79/);
    assert.match(current.payload.report.advertencia,/2026-10-14/);
    assert.equal(current.payload.report.situacion,"Mediciones de estaciones");
    assert.equal(current.payload.report.sngr,"SNGR no consultado");
  }
  const official=await call(env,"/api/official/status");
  assert.equal(official.status,200);
  assert.equal(official.payload.stale,false);
  assert.equal(official.payload.activeWarning.id,note.id);
  assert.equal(official.payload.acceptedPush,2);
});
test("una advertencia vencida se retira automáticamente de Situación",async()=>{
  const kv=new MemoryKV();
  const env={VAPID_PUBLIC_KEY:"public",VAPID_PRIVATE_KEY:"private",VAPID_SUBJECT:"mailto:pruebas@ejemplo.org",
    ENROLL_CODE:"enroll",ADMIN_TOKEN:"admin",SUBSCRIPTIONS:new MemoryKV(),ALERTS:kv};
  await kv.put("official:latest",JSON.stringify({id:"vieja",startsAt:"2026-10-01T10:00:00Z",
    expiresAt:"2026-10-02T10:00:00Z",title:"Boletín caducado",description:"NO vigente"}));
  await kv.put("cantonal:latest",JSON.stringify({
    generatedAt:new Date().toISOString(),advertencia:"Fuentes oficiales no verificadas",situacion:"Local"
  }));
  const res=await call(env,"/api/cantonal");
  assert.equal(res.payload.officialWarning,null);
  assert.equal(res.payload.report.advertencia,"Fuentes oficiales no verificadas");
  assert.equal((await call(env,"/api/official/status")).payload.activeWarning,null);
});

test("sin estaciones ni SAT, el aviso INAMHI sigue visible en Situación",async(t)=>{
  // Fecha del escenario: las fuentes documentadas deben seguir vigentes en la prueba.
  t.mock.timers.enable({apis:["Date"],now:new Date("2026-10-13T13:00:00Z")});
  const kv=new MemoryKV();
  const env={VAPID_PUBLIC_KEY:"public",VAPID_PRIVATE_KEY:"private",VAPID_SUBJECT:"mailto:pruebas@ejemplo.org",
    ENROLL_CODE:"enroll",ADMIN_TOKEN:"admin",SUBSCRIPTIONS:new MemoryKV(),ALERTS:kv};
  const record={id:"inamhi-79-sin-sensores",startsAt:"2026-10-11T15:00:00-05:00",
    expiresAt:"2026-10-14T10:00:00-05:00",
    title:"INAMHI · Advertencia 79",description:"Lluvias pronosticadas",
    scope:"Santo Domingo",origin:"INAMHI",url:"https://www.inamhi.gob.ec/"};
  await kv.put("official:latest",JSON.stringify(record));
  const response=await call(env,"/api/cantonal");
  assert.equal(response.status,200);
  assert.equal(response.payload.report,null);
  assert.equal(response.payload.officialWarning.id,"inamhi-79-sin-sensores");
  assert.match(response.payload.message,/Sin último corte instrumental validado/);
});

test("revisión oficial inmediata exige clave de administrador y no envía alertas simuladas",async()=>{
  const env={VAPID_PUBLIC_KEY:"p",VAPID_PRIVATE_KEY:"k",VAPID_SUBJECT:"mailto:test@example.org",
    ENROLL_CODE:"enroll",ADMIN_TOKEN:"admin",
    SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV()};
  const unauthorized=await call(env,"/api/admin/check-official",{});
  assert.equal(unauthorized.status,401);
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async()=>new Response("<rss><channel></channel></rss>",{status:200});
    const authorized=await call(env,"/api/admin/check-official",{},"admin");
    assert.equal(authorized.status,200);
    assert.equal(authorized.payload.ok,true);
    assert.equal(typeof authorized.payload.status.checkedAt,"string");
    assert.match(authorized.payload.status.channel,/INAMHI CAP/);
    const official=await call(env,"/api/official/status");
    assert.equal(official.status,200);
    assert.equal(official.payload.ok,true);
    assert.equal(official.payload.lastCheckedAt,authorized.payload.status.checkedAt);
  }finally{globalThis.fetch=original;}
});

test("novedades viales verificadas aparecen en Situación y nunca afirman reapertura",async(t)=>{
  // Fecha del escenario: las fuentes documentadas deben seguir vigentes en la prueba.
  t.mock.timers.enable({apis:["Date"],now:new Date("2026-10-13T13:00:00Z")});
  const kv=new MemoryKV();
  const env={VAPID_PUBLIC_KEY:"public",VAPID_PRIVATE_KEY:"private",VAPID_SUBJECT:"mailto:test@example.org",
    ENROLL_CODE:"enroll",ADMIN_TOKEN:"admin",SUBSCRIPTIONS:new MemoryKV(),ALERTS:kv};
  const now=new Date().toISOString();
  await kv.put("cantonal:latest",JSON.stringify({
    generatedAt:now,advertencia:"Sin datos INAMHI",situacion:"Estaciones 5/5",
    tendencia:"Sin variaciones",sngr:"SNGR",novedades:"Incidentes no consultados",
    fuentes:"Estaciones BCB-SD",operativa:"Precaución"}));
  await kv.put("road:latest",JSON.stringify({checkedAt:now,reports:[{
    id:"aloag-20261013-km88-91",kind:"programado",
    title:"🚧 VÍA ALÓAG–SANTO DOMINGO · CIERRE PROGRAMADO",
    status:"programado",location:"Unión del Toachi–KFC, km 88 y 91",
    description:"13 de octubre, 05:00–18:00, alcantarillas",
    certainty:"Prefectura",source:"https://gptsachila.gob.ec/"
  },{
    id:"esmeraldas-socavon-20261009",kind:"cierre_reportado",
    title:"🚧 AV. ESMERALDAS · CIERRE REPORTADO",
    status:"cierre reportado el 09/10; reapertura sin verificar",
    location:"Entre Hólger Polanco y Río Zamora",
    description:"Socavón; sin confirmación posterior",certainty:"Medio que cita Municipalidad",
    source:"https://www.lahora.com.ec/"
  }],errors:[]}));
  const response=await call(env,"/api/cantonal");
  assert.equal(response.status,200);
  assert.ok(response.payload.roadWarnings.some(x=>x.id==="aloag-20261013-km88-91"));
  assert.ok(response.payload.roadWarnings.some(x=>x.id==="esmeraldas-socavon-20261009"));
  assert.match(response.payload.report.novedades,/ALÓAG/);
  assert.match(response.payload.report.novedades,/ESMERALDAS/);
  assert.match(response.payload.report.novedades,/Estados según fuentes fechadas/);
  assert.equal(response.payload.report.situacion,"Estaciones 5/5");
  const road=await call(env,"/api/road/status");
  assert.equal(road.status,200);
  assert.equal(road.payload.stale,false);
  assert.ok(road.payload.reports.some(x=>x.id==="aloag-20261013-km88-91"));
  assert.ok(road.payload.reports.some(x=>x.id==="esmeraldas-socavon-20261009"));
  await kv.put("road:latest",JSON.stringify({checkedAt:new Date(Date.now()-2*3600000).toISOString(),
    reports:[{id:"vencido",title:"NO VIGENTE"}]}));
  const stale=await call(env,"/api/cantonal");
  // Al caer la última consulta, las publicaciones documentadas y fechadas
  // siguen visibles como contexto, nunca como confirmación de tránsito actual.
  assert.ok(stale.payload.roadWarnings.some(x=>x.id==="aloag-20261013-km88-91"));
  assert.ok(stale.payload.roadWarnings.some(x=>x.id==="esmeraldas-socavon-20261009"));
  assert.match(stale.payload.report.novedades,/ALÓAG/);
  assert.match(stale.payload.report.novedades,/ESMERALDAS/);
  assert.doesNotMatch(stale.payload.report.novedades,/Incidentes no consultados/);
  const roadStatus=await call(env,"/api/road/status");
  assert.equal(roadStatus.payload.stale,true);
  assert.equal(roadStatus.payload.documentedFallback,true);
});


test("consulta visual se considera atrasada tras más de 12 minutos aunque el monitor Push siga activo",async()=>{
  const kv=new MemoryKV(),env={
    VAPID_PUBLIC_KEY:"x",VAPID_PRIVATE_KEY:"x",VAPID_SUBJECT:"mailto:x@y.ec",
    ENROLL_CODE:"x",ADMIN_TOKEN:"x",SUBSCRIPTIONS:new MemoryKV(),ALERTS:kv
  };
  const consulted=new Date(Date.now()-15*60000).toISOString();
  const observed=new Date(Date.now()-20*60000).toISOString();
  await kv.put("native:weather-visual",JSON.stringify({
    generatedAt:consulted,stations:[{id:"ambient-1",name:"Alluriquín",
      location:"San José de Alluriquín",hourlyRainMm:4.8,observedAt:observed}]
  }));
  const res=await call(env,"/api/weather-visual");
  assert.equal(res.status,200);
  assert.equal(res.payload.stale,true);
  assert.ok(res.payload.ageMinutes>=14);
  assert.equal(res.payload.latestObservedAt,observed);
  assert.equal(res.payload.report.stations[0].hourlyRainMm,4.8);
});

test("ascensos SAT distintos no quedan bloqueados tres horas y el mismo aviso sí se deduplica",async()=>{
  const keys=await makeKeys();
  const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,
    VAPID_SUBJECT:"mailto:test@example.com",ADMIN_TOKEN:"admin",ENROLL_CODE:"enroll",
    SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV()};
  await env.SUBSCRIPTIONS.put("device:rise-test",JSON.stringify(await subscription()));
  const time=Date.now();
  await env.ALERTS.put("canonical:sat:101",JSON.stringify({
    rank:1,sentAt:new Date(time-60000).toISOString(),observedAt:new Date(time-60000).toISOString()
  }));
  let sends=0;
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async()=>{sends++;return new Response(null,{status:201});};
  const event=offset=>({
    verified:true,category:"ascenso_sat",importance:"alta",level:"ascenso_confirmado",
    eventKey:"sat-101-ascenso-"+(time+offset),
    observedAt:new Date(time+offset).toISOString(),
    title:"SAT 2 · ascenso registrado",body:"Subió de 0.90 a 0.91 m.",
    location:"Río Damas",source:"SAT BCB-SD",recommendation:"Vigila la evolución del río."
  });
  try{
    const first=await call(env,"/api/publish",event(0),"admin");
    const second=await call(env,"/api/publish",event(1000),"admin");
    assert.equal(first.status,200);
    assert.equal(first.payload.duplicate,false);
    assert.equal(second.payload.duplicate,false);
    assert.equal(sends,2);
    const repeated=await call(env,"/api/publish",event(1000),"admin");
    assert.equal(repeated.payload.duplicate,true);
    assert.equal(sends,2);
  }finally{globalThis.fetch=originalFetch;}
});


test("diagnóstico push muestra códigos agregados sin datos privados",async()=>{
  const env={VAPID_PUBLIC_KEY:"test",VAPID_PRIVATE_KEY:"test",VAPID_SUBJECT:"mailto:qa@example.org",
    ENROLL_CODE:"test",ADMIN_TOKEN:"test",SUBSCRIPTIONS:new MemoryKV(),
    ALERTS:new MemoryKV(),ASSETS:{fetch:async()=>new Response("ok")}};
  const now=new Date().toISOString();
  await env.ALERTS.put("native:last-monitor",JSON.stringify({
    consultedAt:now,sources:{weather:5,sat2:true,sat3:true},candidates:1,
    delivery:[{accepted:0,failed:8,providerFailures:{"web.push.apple.com:HTTP_403":8}}],
    errors:["Push rechazado por 8 destinatario(s) para lluvia"]
  }));
  await env.ALERTS.put("native:rain-diagnostics",JSON.stringify({
    checkedAt:now,stations:[{id:"ambient-6",name:"Estación X-6 Alluriquín",
      hourlyRainMm:1.778,rainRateMmH:null,status:"alerta_candidata",
      observedAt:now,alertEventKey:"lluvia-ambient-6-ciclo-1-categoria-1"}]
  }));
  const status=await call(env,"/api/vigilancia/status");
  assert.equal(status.status,200);
  assert.equal(status.payload.failedPush,8);
  assert.equal(status.payload.providerFailures["web.push.apple.com:HTTP_403"],8);
  assert.equal(status.payload.alluriquin.hourlyRainMm,1.778);
  const diagnosis=await call(env,"/api/diagnostico-lluvia");
  assert.equal(diagnosis.status,200);
  assert.equal(diagnosis.payload.diagnostic.stations[0].status,"alerta_candidata");
  assert.ok(!JSON.stringify(diagnosis.payload).includes("subscription.endpoint"));
});

test("autodiagnóstico criptográfico exige administrador y nunca envía Push",async()=>{
  const env={VAPID_PUBLIC_KEY:"test",VAPID_PRIVATE_KEY:"test",VAPID_SUBJECT:"mailto:qa@example.org",
    ENROLL_CODE:"test",ADMIN_TOKEN:"secret-admin",SUBSCRIPTIONS:new MemoryKV(),
    ALERTS:new MemoryKV(),ASSETS:{fetch:async()=>new Response("ok")}};
  const forbidden=await call(env,"/api/admin/diagnose-push",{},null);
  assert.equal(forbidden.status,401);
  const allowed=await call(env,"/api/admin/diagnose-push",{},env.ADMIN_TOKEN);
  assert.equal(allowed.status,200);
  assert.equal(allowed.payload.notificationSent,false);
  assert.equal(allowed.payload.sent,false);
  assert.equal(allowed.payload.examined,0);
});

test("entrega Web Push usa redirección manual, sin seguir destinos externos",async()=>{
  const keys=await makeKeys(),device=await subscription();
  const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,
    VAPID_SUBJECT:"mailto:qa@example.org",ADMIN_TOKEN:"admin",
    ENROLL_CODE:"test",SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV()};
  await env.SUBSCRIPTIONS.put("device:test",JSON.stringify(device));
  const original=globalThis.fetch,seen=[];
  globalThis.fetch=async (url,opts)=>{
    seen.push({url,redirect:opts?.redirect});
    return new Response("",{status:201});
  };
  try{
    const value=await call(env,"/api/publish",{
      verified:true,category:"viento",importance:"alta",level:"viento_precaucion",
      eventKey:"viento-ambient-6-ciclo-999-categoria-4",
      title:"Viento verificado de prueba BCB-SD",body:"Medición ficticia solo en QA.",
      location:"San José de Alluriquín",source:"Test automatizado",
      observedAt:new Date().toISOString(),recommendation:"No difundir: test aislado"
    },"admin");
    assert.equal(value.status,200);
    assert.equal(value.payload.delivery.acceptedByPushService,1);
    assert.equal(seen.length,1);
    assert.equal(seen[0].redirect,"manual");
  }finally{globalThis.fetch=original;}
});

test("estado de vigilancia conserva el último fallo sin exponer suscripciones",async()=>{
  const env={ALERTS:new MemoryKV(),SUBSCRIPTIONS:new MemoryKV()};
  const now=new Date().toISOString();
  await env.ALERTS.put("native:last-monitor",JSON.stringify({
    consultedAt:now,sources:{weather:5,sat2:true,sat3:true},candidates:0,
    delivery:[],errors:[]
  }));
  const last={stationId:"ambient-6",at:now,hourlyRainMm:1.778,failed:8,
    acceptedByPushService:0,providerFailures:{"web.push.apple.com:HTTP_503":5}};
  await env.ALERTS.put("native:rain-last-push:ambient-6",JSON.stringify(last));
  await env.ALERTS.put("native:rain-last-failed-push:ambient-6",JSON.stringify(last));
  const res=await call(env,"/api/vigilancia/status");
  assert.equal(res.status,200);
  assert.equal(res.payload.operational,true);
  assert.equal(res.payload.lastRainPush.failed,8);
  assert.equal(res.payload.lastFailedRainPush.failed,8);
  assert.equal(res.payload.acceptedPush,0);
  assert.ok(!JSON.stringify(res.payload).includes("endpoint"));
});

test("no elimina el dispositivo si una invitación no está momentáneamente disponible",async()=>{
  const keys=await makeKeys(), sub=await subscription();
  const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,
    VAPID_SUBJECT:"mailto:qa@example.org",ADMIN_TOKEN:"admin",ENROLL_CODE:"test",
    ALERTS:new MemoryKV(),SUBSCRIPTIONS:new MemoryKV()};
  const sha=Buffer.from(await webcrypto.subtle.digest("SHA-256",
    new TextEncoder().encode(sub.endpoint))).toString("hex");
  const key="device:"+sha;
  await env.SUBSCRIPTIONS.put(key,JSON.stringify({
    subscription:sub,inviteId:"invitacion-sin-lectura"
  }));
  const orig=globalThis.fetch;
  globalThis.fetch=async()=>{throw Error("No debe contactar al proveedor");};
  try{
    const result=await call(env,"/api/test",{},env.ADMIN_TOKEN);
    assert.equal(result.status,200);
    assert.equal(result.payload.delivery.skippedDisabled,1);
    assert.equal(result.payload.delivery.expiredRemoved,0);
    assert.ok(await env.SUBSCRIPTIONS.get(key));
  }finally{globalThis.fetch=orig;}
});
test("HTTP 410 marca suscripción para revisión pero conserva dispositivo y se recupera tras 201",async()=>{
  const keys=await makeKeys(),sub=await subscription();
  const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,
    VAPID_SUBJECT:"mailto:qa@example.org",ADMIN_TOKEN:"admin",ENROLL_CODE:"test",
    ALERTS:new MemoryKV(),SUBSCRIPTIONS:new MemoryKV()};
  const person=await call(env,"/api/admin/create",{name:"Gestor QA"},env.ADMIN_TOKEN);
  assert.equal(person.status,201);
  assert.equal((await call(env,"/api/subscribe",{code:person.payload.code,subscription:sub})).status,200);
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async()=>new Response(null,{status:410});
    const rejected=await call(env,"/api/test",{},env.ADMIN_TOKEN);
    assert.equal(rejected.payload.delivery.failed,1);
    assert.equal(rejected.payload.delivery.expiredRemoved,0);
    assert.equal(rejected.payload.delivery.failureCodes["web.push.apple.com:HTTP_410"],1);
    const check=await call(env,"/api/device/check",{subscription:sub});
    assert.equal(check.payload.registered,true);
    assert.equal(check.payload.enabled,true);
    assert.equal(check.payload.pushServiceRejected,true);
    assert.equal(check.payload.lastPushServiceStatus,410);
    globalThis.fetch=async()=>new Response(null,{status:201});
    const accepted=await call(env,"/api/test",{},env.ADMIN_TOKEN);
    assert.equal(accepted.payload.delivery.acceptedByPushService,1);
    const recovered=await call(env,"/api/device/check",{subscription:sub});
    assert.equal(recovered.payload.pushServiceRejected,false);
  }finally{globalThis.fetch=original;}
});

test("pausar y reactivar conserva mismo código, mismo usuario y misma suscripción",async()=>{
  const keys=await makeKeys(),push=await subscription();
  const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,
    VAPID_SUBJECT:"mailto:qa@example.org",ADMIN_TOKEN:"admin",ENROLL_CODE:"legacy",
    ALERTS:new MemoryKV(),SUBSCRIPTIONS:new MemoryKV()};
  const created=await call(env,"/api/admin/create",{name:"Persona Permanente"},env.ADMIN_TOKEN);
  const id=created.payload.person.id,code=created.payload.code;
  assert.equal((await call(env,"/api/subscribe",{code,subscription:push})).status,200);
  assert.equal((await call(env,"/api/admin/suspend",{id})).status,401);
  const paused=await call(env,"/api/admin/suspend",{id},env.ADMIN_TOKEN);
  assert.equal(paused.payload.devicesPreserved,1);
  assert.equal((await call(env,"/api/device/check",{subscription:push})).payload.enabled,false);
  assert.equal((await call(env,"/api/subscribe",{code,subscription:push})).status,403);
  assert.equal((await env.SUBSCRIPTIONS.list({prefix:"device:"})).keys.length,1);
  const original=globalThis.fetch;
  let sent=0;globalThis.fetch=async()=>{sent++;return new Response(null,{status:201});};
  try{
    const pausedTest=await call(env,"/api/test",{},env.ADMIN_TOKEN);
    assert.equal(pausedTest.payload.delivery.acceptedByPushService,0);
    assert.equal(pausedTest.payload.delivery.skippedDisabled,1);
    assert.equal(sent,0);
    const again=await call(env,"/api/admin/reactivate",{id},env.ADMIN_TOKEN);
    assert.equal(again.payload.sameCodeRetained,true);
    assert.equal(again.payload.devicesPreserved,1);
    assert.equal((await call(env,"/api/device/check",{subscription:push})).payload.enabled,true);
    const after=await call(env,"/api/test",{},env.ADMIN_TOKEN);
    assert.equal(after.payload.delivery.acceptedByPushService,1);
    assert.equal(sent,1);
  }finally{globalThis.fetch=original;}
  const people=(await call(env,"/api/admin/people",undefined,env.ADMIN_TOKEN)).payload.people;
  assert.equal(people.length,1);
  assert.equal(people[0].id,id);
  assert.equal(people[0].code,undefined);
  assert.equal(people[0].codeHash,undefined);
  assert.equal(people[0].codeRetained,true);
});
test("reactivar usuario revocado antes de mejora reutiliza el código anterior",async()=>{
  const keys=await makeKeys();
  const env={ADMIN_TOKEN:"admin",VAPID_PUBLIC_KEY:keys.publicKey,
    VAPID_PRIVATE_KEY:keys.privateKey,VAPID_SUBJECT:"mailto:qa@example.org",
    ENROLL_CODE:"legacy",SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV()};
  const c=await call(env,"/api/admin/create",{name:"Usuario antiguo"},env.ADMIN_TOKEN);
  const id=c.payload.person.id,code=c.payload.code;
  const gone=await call(env,"/api/admin/remove",{id},env.ADMIN_TOKEN);
  assert.equal(gone.payload.removed,0);
  const restored=await call(env,"/api/admin/reactivate",{id},env.ADMIN_TOKEN);
  assert.equal(restored.status,200);
  assert.equal(restored.payload.sameCodeRetained,true);
  assert.equal(restored.payload.devicesPreserved,0);
  const device=await subscription();
  assert.equal((await call(env,"/api/subscribe",{code,subscription:device})).status,200);
  const people=(await call(env,"/api/admin/people",undefined,env.ADMIN_TOKEN)).payload.people;
  assert.equal(people.length,1);
  assert.equal(people[0].revokedAt,null);
  assert.equal(people[0].devices,1);
});
test("si se pierde código se reemplaza dentro de la misma persona y se invalida el viejo",async()=>{
  const keys=await makeKeys();
  const env={ADMIN_TOKEN:"admin",VAPID_PUBLIC_KEY:keys.publicKey,
    VAPID_PRIVATE_KEY:keys.privateKey,VAPID_SUBJECT:"mailto:qa@example.org",
    ENROLL_CODE:"legacy",SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV()};
  const created=await call(env,"/api/admin/create",{name:"Usuario sin código"},env.ADMIN_TOKEN);
  const id=created.payload.person.id,oldCode=created.payload.code;
  assert.equal((await call(env,"/api/admin/rotate-code",{id})).status,401);
  const updated=await call(env,"/api/admin/rotate-code",{id},env.ADMIN_TOKEN);
  assert.equal(updated.status,200);
  assert.equal(updated.payload.personId,id);
  assert.equal(updated.payload.samePerson,true);
  assert.notEqual(updated.payload.code,oldCode);
  const device=await subscription();
  assert.equal((await call(env,"/api/subscribe",{code:oldCode,subscription:device})).status,403);
  assert.equal((await call(env,"/api/subscribe",{code:updated.payload.code,subscription:device})).status,200);
  const people=(await call(env,"/api/admin/people",undefined,env.ADMIN_TOKEN)).payload.people;
  assert.equal(people.length,1);
  assert.equal(people[0].id,id);
  assert.equal(people[0].codeRetained,true);
  assert.equal(people[0].code,undefined);
});

test("eliminar definitivamente exige administrador y confirmación exacta; invalida código y dispositivo",async()=>{
  const keys=await makeKeys(),sub=await subscription();
  const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,
    VAPID_SUBJECT:"mailto:qa@example.org",ADMIN_TOKEN:"admin",ENROLL_CODE:"legacy",
    ALERTS:new MemoryKV(),SUBSCRIPTIONS:new MemoryKV()};
  const created=await call(env,"/api/admin/create",{name:"Responsable a eliminar"},env.ADMIN_TOKEN);
  assert.equal(created.status,201);
  const id=created.payload.person.id,code=created.payload.code;
  assert.equal((await call(env,"/api/subscribe",{code,subscription:sub})).status,200);
  assert.equal((await call(env,"/api/admin/delete-user",{
    id,confirmName:"Responsable a eliminar",confirm:"ELIMINAR DEFINITIVAMENTE"
  })).status,401);
  assert.equal((await call(env,"/api/admin/delete-user",{
    id,confirmName:"otro",confirm:"ELIMINAR DEFINITIVAMENTE"
  },env.ADMIN_TOKEN)).status,409);
  assert.equal((await call(env,"/api/admin/delete-user",{
    id,confirmName:"Responsable a eliminar",confirm:"BORRAR"
  },env.ADMIN_TOKEN)).status,409);
  assert.equal((await call(env,"/api/device/check",{subscription:sub})).payload.enabled,true);
  const done=await call(env,"/api/admin/delete-user",{
    id,confirmName:"Responsable a eliminar",confirm:"ELIMINAR DEFINITAMENTE"
  },env.ADMIN_TOKEN);
  assert.equal(done.status,409);
  const removed=await call(env,"/api/admin/delete-user",{
    id,confirmName:"Responsable a eliminar",confirm:"ELIMINAR DEFINITIVAMENTE"
  },env.ADMIN_TOKEN);
  assert.equal(removed.status,200);
  assert.equal(removed.payload.deleted,true);
  assert.equal(removed.payload.removedDevices,1);
  assert.equal(removed.payload.removedCodes,1);
  assert.equal((await env.SUBSCRIPTIONS.list({prefix:"invite:"})).keys.length,0);
  assert.equal((await env.SUBSCRIPTIONS.list({prefix:"device:"})).keys.length,0);
  assert.equal((await env.SUBSCRIPTIONS.list({prefix:"code:"})).keys.length,0);
  const after=(await call(env,"/api/admin/people",undefined,env.ADMIN_TOKEN)).payload;
  assert.equal(after.people.length,0);
  assert.equal(after.deviceCount,0);
  assert.equal((await call(env,"/api/device/check",{subscription:sub})).payload.registered,false);
  assert.equal((await call(env,"/api/subscribe",{code,subscription:sub})).status,403);
  assert.equal((await call(env,"/api/admin/reactivate",{id},env.ADMIN_TOKEN)).status,404);
  assert.equal((await call(env,"/api/admin/delete-user",{
    id,confirmName:"Responsable a eliminar",confirm:"ELIMINAR DEFINITIVAMENTE"
  },env.ADMIN_TOKEN)).status,404);
});
test("eliminar usuario pausado no altera otros usuarios y suscriptores",async()=>{
  const keys=await makeKeys(),a=await subscription(),b=await subscription();
  b.endpoint+="-other-user";
  const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,
    VAPID_SUBJECT:"mailto:qa@example.org",ADMIN_TOKEN:"admin",ENROLL_CODE:"legacy",
    ALERTS:new MemoryKV(),SUBSCRIPTIONS:new MemoryKV()};
  const one=await call(env,"/api/admin/create",{name:"Usuario pausado"},env.ADMIN_TOKEN);
  const two=await call(env,"/api/admin/create",{name:"Usuario conservado"},env.ADMIN_TOKEN);
  assert.equal((await call(env,"/api/subscribe",{code:one.payload.code,subscription:a})).status,200);
  assert.equal((await call(env,"/api/subscribe",{code:two.payload.code,subscription:b})).status,200);
  assert.equal((await call(env,"/api/admin/suspend",{id:one.payload.person.id},env.ADMIN_TOKEN)).status,200);
  const deleted=await call(env,"/api/admin/delete-user",{
    id:one.payload.person.id,confirmName:"Usuario pausado",
    confirm:"ELIMINAR DEFINITIVAMENTE"
  },env.ADMIN_TOKEN);
  assert.equal(deleted.payload.removedDevices,1);
  assert.equal(deleted.payload.removedCodes,1);
  const people=(await call(env,"/api/admin/people",undefined,env.ADMIN_TOKEN)).payload;
  assert.equal(people.people.length,1);
  assert.equal(people.people[0].id,two.payload.person.id);
  assert.equal(people.deviceCount,1);
  assert.equal((await call(env,"/api/device/check",{subscription:b})).payload.enabled,true);
  assert.equal((await call(env,"/api/device/check",{subscription:a})).payload.registered,false);
  assert.equal((await call(env,"/api/subscribe",{code:one.payload.code,subscription:a})).status,403);
});

test("Push de lluvia muestra título de color y cuerpo directo aunque tenga reporte",()=>{
  const rain={
    category:"lluvia",importance:"informativa",level:"leve",
    title:"🟢 LLUVIA DÉBIL (BAJA) · Alluriquín · desde 14:30",
    body:"Comenzó a llover entre las 14:25 y las 14:30. Intensidad: 0,3 mm en la última hora.",
    location:"Alluriquín",report:{situacion:"Reporte completo"}
  };
  const message=pushNotificationText(rain);
  assert.equal(message.title,rain.title);
  assert.equal(message.body,rain.body);
  assert.doesNotMatch(message.title,/AVISO ENOS|ALERTA ENOS/);
});
test("Push SAT, vías, INAMHI, UV y reporte diario mantienen textos anteriores byte por byte",()=>{
  const report={situacion:"Detalle de otras fuentes"};
  for(const category of ["cierre_vial","alerta_oficial","radiacion_uv"]){
    for(const importance of ["informativa","alta"]){
      const x={category,importance,title:"TÍTULO ORIGINAL",body:"MENSAJE ORIGINAL",
        report,location:"Santo Domingo"};
      const out=pushNotificationText(x);
      assert.equal(out.title,importance==="informativa"?
        "🌦️ AVISO ENOS – SANTO DOMINGO":"🚨 ALERTA ENOS – SANTO DOMINGO");
      assert.equal(out.body,"TÍTULO ORIGINAL · Santo Domingo · Toca para ver el reporte.");
      assert.deepEqual(pushNotificationText({...x,report:null}),{
        title:x.title,body:x.body
      });
    }
  }
  // SAT conserva explícitamente los colores y el texto completo en Push y Telegram.
  const sat={category:"ascenso_sat",importance:"alta",title:"🟠🌊⬆️ RÍO DAMAS · SAT 3 · ADVERTENCIA",
    body:"Nivel del agua: 2.70 m. Lectura 20:05 (hora de Ecuador).",report,location:"Alluriquín"};
  assert.deepEqual(pushNotificationText(sat),{title:sat.title,body:sat.body});
  const daily={category:"alerta_oficial",dailyReport:true,
    title:"🌦️ REPORTE DIARIO",body:"Informativo",location:"Santo Domingo",report};
  assert.equal(pushNotificationText(daily).title,daily.title);
  assert.equal(pushNotificationText(daily).body,
    "🌦️ REPORTE DIARIO · Santo Domingo · Toca para ver el reporte.");
});


test("viento conserva icono y detalle en Push aunque lleve informe",()=>{
 const x={category:"viento",title:"🟡🌬️ AVISO DE RÁFAGA · Alluriquín",
 body:"Viento registrado: 3,0 km/h. Ráfaga: 20,0 km/h.",importance:"informativa",report:{situacion:"Detalle"},location:"Alluriquín"};
 assert.deepEqual(pushNotificationText(x),{title:x.title,body:x.body});
});
test("viento publica detalle y cola Telegram; reintento parcial no duplica destinatarios",async()=>{
 const keys=await makeKeys(),one=await subscription(),two=await subscription();two.endpoint+="-wind";
 const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,VAPID_SUBJECT:"mailto:test@example.com",
 ADMIN_TOKEN:"admin",ENROLL_CODE:"test",SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV(),
 TELEGRAM_ENABLED:"true",TELEGRAM_BOT_TOKEN:"123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ",TELEGRAM_CHAT_IDS:"123,-456"};
 await env.SUBSCRIPTIONS.put("device:one",JSON.stringify(one));await env.SUBSCRIPTIONS.put("device:two",JSON.stringify(two));
 const counts=new Map(),oldFetch=globalThis.fetch;
 globalThis.fetch=async endpoint=>{counts.set(endpoint,(counts.get(endpoint)||0)+1);return new Response("",{status:endpoint===two.endpoint&&counts.get(endpoint)===1?503:201});};
 const event={verified:true,category:"viento",importance:"informativa",level:"viento_aviso",eventKey:"viento-ambient-6-ciclo-1-categoria-1",
 title:"🟡🌬️ AVISO DE VIENTO · Alluriquín",body:"Viento registrado: 20,0 km/h. Ráfaga: 25,0 km/h.",
 location:"Alluriquín",source:"Cinco estaciones BCB-SD",observedAt:new Date().toISOString(),recommendation:"Asegura objetos sueltos."};
 try{
 const first=await call(env,"/api/publish",event,"admin");assert.equal(first.status,200);assert.equal(first.payload.delivery.failed,1);
 const second=await call(env,"/api/publish",event,"admin");assert.equal(second.payload.alertId,first.payload.alertId);
 assert.equal(second.payload.delivery.acceptedByPushService,1);assert.equal(counts.get(one.endpoint),1);assert.equal(counts.get(two.endpoint),2);
 assert.equal((await env.ALERTS.list({prefix:"alert:"})).keys.length,1);
 assert.equal((await env.ALERTS.list({prefix:"telegram:pending:"})).keys.length,2);
 const detail=await call(env,"/api/alerts/"+first.payload.alertId);
 assert.equal(detail.payload.alert.category,"viento");
 }finally{globalThis.fetch=oldFetch;}
});

test("lluvia bajo 20 no se envía; al alcanzar 20 se permite y no duplica Push",async()=>{
 const keys=await makeKeys(),one=await subscription();
 const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,VAPID_SUBJECT:"mailto:test@example.com",
 ADMIN_TOKEN:"admin",ENROLL_CODE:"test",SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV(),
 TELEGRAM_ENABLED:"true",TELEGRAM_BOT_TOKEN:"123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ",TELEGRAM_CHAT_IDS:"123,-456"};
 await env.SUBSCRIPTIONS.put("device:one",JSON.stringify(one));
 let calls=0;const oldFetch=globalThis.fetch;globalThis.fetch=async()=>{calls++;return new Response("",{status:201});};
 const key="lluvia-ambient-1-ciclo-1-categoria-1";
 const a={verified:true,category:"lluvia",importance:"informativa",level:"leve",eventKey:key,title:"🟢 LLUVIA DÉBIL · RPAS",
 body:"Estación RPAS. Intensidad: 0,3 mm en la última hora.",location:"Santo Domingo",source:"Estaciones BCB-SD",
 observedAt:new Date().toISOString(),recommendation:"Mantener vigilancia."};
 try{
  const first=await call(env,"/api/publish",a,"admin");assert.equal(first.payload.filteredByThreshold,true);
  assert.equal(calls,0);
  assert.equal((await env.ALERTS.list({prefix:"telegram:pending:"})).keys.length,0);
  const active={...a,importance:"alta",level:"fuerte",eventKey:"lluvia-ambient-1-ciclo-2-categoria-3",
    title:"🟠 LLUVIA FUERTE · RPAS",body:"Estación RPAS. Intensidad: 20 mm/h."};
  const second=await call(env,"/api/publish",active,"admin");
  assert.equal(second.payload.delivery.acceptedByPushService,1);assert.equal(calls,1);
  await call(env,"/api/publish",active,"admin");assert.equal(calls,1);
  assert.equal((await env.ALERTS.list({prefix:"telegram:pending:"})).keys.length,2);
 }finally{globalThis.fetch=oldFetch;}
});

test('pronóstico diario conserva detalle, Push y cola Telegram sin duplicar',async()=>{
 const {ecuadorDate,FORECAST_SOURCE}=await import('../src/inamhi-forecast.js');
 const date=new Date(),keys=await makeKeys(),push=await subscription();
 const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,VAPID_SUBJECT:'mailto:test@example.com',ADMIN_TOKEN:'admin',ENROLL_CODE:'test',SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV(),TELEGRAM_ENABLED:'true',TELEGRAM_BOT_TOKEN:'123456789:abcdefghijklmnopqrstuvwx',TELEGRAM_CHAT_IDS:'-123'};
 await env.SUBSCRIPTIONS.put('device:one',JSON.stringify(push));
 const forecast={date:ecuadorDate(date),location:'Santo Domingo',source:FORECAST_SOURCE,checkedAt:date.toISOString(),temperatureMin:24,temperatureMax:31,uv:9,periods:['Madrugada','Mañana','Tarde','Noche'].map(name=>({name,condition:'Lluvia'}))};
 const event={verified:true,category:'pronostico_diario',importance:'informativa',level:'nuevo',eventKey:'pronostico-diario-inamhi-'+forecast.date,title:'🌦️ PRONÓSTICO DEL DÍA · INAMHI',body:'Pronóstico; no es una observación.',location:'Santo Domingo',source:FORECAST_SOURCE,observedAt:date.toISOString(),dailyForecast:forecast,recommendation:'Verificar advertencias del INAMHI.'};
 let sent=0;const old=globalThis.fetch;globalThis.fetch=async()=>{sent++;return new Response('',{status:201});};
 try{const first=await call(env,'/api/publish',event,'admin');assert.equal(first.status,200);assert.equal(first.payload.delivery.acceptedByPushService,1);const detail=await call(env,'/api/alerts/'+first.payload.alertId);assert.deepEqual(detail.payload.alert.dailyForecast,forecast);assert.equal((await env.ALERTS.list({prefix:'telegram:pending:'})).keys.length,1);const again=await call(env,'/api/publish',event,'admin');assert.equal(again.payload.alertId,first.payload.alertId);assert.equal(sent,1);assert.equal((await call(env,'/api/forecast-daily/status')).payload.enabled,true);assert.equal((await call(env,'/api/daily/status')).payload.enabled,true);}finally{globalThis.fetch=old;}
});

test('estación pública usa el envío existente y conserva un detalle y una cola Telegram',async()=>{
 const keys=await makeKeys(),push=await subscription();
 const env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,VAPID_SUBJECT:'mailto:test@example.com',ADMIN_TOKEN:'admin',ENROLL_CODE:'test',SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV(),TELEGRAM_ENABLED:'true',TELEGRAM_BOT_TOKEN:'123456789:abcdefghijklmnopqrstuvwx',TELEGRAM_CHAT_IDS:'-123'};
 await env.SUBSCRIPTIONS.put('device:one',JSON.stringify(push));
 const event={verified:true,category:'lluvia',importance:'alta',level:'fuerte',eventKey:'publica-lluvia-public-concordia-ciclo-1-categoria-3',title:'🟠 LLUVIA FUERTE · La Concordia · BanaField',body:'Estación pública: 20 mm/h observado.',location:'La Concordia · estación pública complementaria',source:'https://ambientweather.net/dashboard/161647364ac7ca07861b08f890eea265/tiles',observedAt:new Date().toISOString(),recommendation:'Vigilar cambios locales.'};
 const old=globalThis.fetch;let sent=0;globalThis.fetch=async()=>{sent++;return new Response('',{status:201});};
 try{const first=await call(env,'/api/publish',event,'admin');assert.equal(first.status,200);assert.equal(first.payload.delivery.acceptedByPushService,1);const again=await call(env,'/api/publish',event,'admin');assert.equal(again.payload.alertId,first.payload.alertId);assert.equal(sent,1);assert.equal((await env.ALERTS.list({prefix:'telegram:pending:'})).keys.length,1);const status=await call(env,'/api/public-weather/status');assert.equal(status.payload.stations.length,3);assert.ok(status.payload.stations.every(s=>s.stale));}finally{globalThis.fetch=old;}
});

test("estación en mantenimiento no deja la vigilancia como no operativa",async()=>{
  const env={VAPID_PUBLIC_KEY:"test",VAPID_PRIVATE_KEY:"test",VAPID_SUBJECT:"mailto:test@example.org",
    ENROLL_CODE:"test",ADMIN_TOKEN:"test",SUBSCRIPTIONS:new MemoryKV(),
    ALERTS:new MemoryKV(),ASSETS:{fetch:async()=>new Response("ok")}};
  await env.ALERTS.put("native:last-monitor",JSON.stringify({
    consultedAt:new Date().toISOString(),sources:{weather:4,sat2:true,sat3:true},
    candidates:0,delivery:[],errors:["estación ambient-3 sin lectura válida"]}));
  const ok=await call(env,"/api/vigilancia/status");
  assert.equal(ok.payload.operational,true);
  assert.equal(ok.payload.sourcesVerified,true);
  assert.deepEqual(ok.payload.stationsWithoutReading,["ambient-3"]);
  await env.ALERTS.put("native:last-monitor",JSON.stringify({
    consultedAt:new Date().toISOString(),sources:{weather:0,sat2:true,sat3:true},
    candidates:0,delivery:[],errors:["estación ambient-1 sin lectura válida"]}));
  const none=await call(env,"/api/vigilancia/status");
  assert.equal(none.payload.operational,false);
  assert.equal(none.payload.sourcesVerified,false);
  await env.ALERTS.put("native:last-monitor",JSON.stringify({
    consultedAt:new Date().toISOString(),sources:{weather:4,sat2:true,sat3:false},
    candidates:0,delivery:[],errors:["SAT 3 sin lectura válida"]}));
  assert.equal((await call(env,"/api/vigilancia/status")).payload.operational,false);
});
