import test from "node:test";
import assert from "node:assert/strict";
import {findAloag,findEsmeraldas,findMercedes,checkRoadReports,roadSituation} from "../src/road-monitor.js";

import {validateIncident} from "../src/validate-incident.js";
import {documentedAloagExtension,documentedAloagReopened,documentedRoadReports,roadReportsForSituation} from "../src/road-evidence.js";

const clock=iso=>new Date(iso);
const now=clock("2026-10-12T00:15:00-05:00");
const aloag='<html><h2>Vía Alóag-Santo Domingo</h2><p>Cierre programado para el martes 13 de octubre: desde las 05:00 hasta las 18:00. Colocación de cuatro alcantarillas en los kilómetros 88 y 91, sector Unión del Toachi.</p></html>';
const ave='<html><h1>Socavón obliga a cerrar un tramo de la avenida Esmeraldas</h1><p>Las fuertes lluvias ocasionaron cierre temporal en el sector Niño de Belén, entre Hólger Polanco y Río Zamora. Tránsito suspendido.</p></html>';
class KV {
  constructor(){this.values=new Map();}
  async get(key){let x=this.values.get(key);if(x===undefined)return null;
    try{return JSON.parse(x);}catch{return x;}}
  async put(key,value){this.values.set(key,value);}
}
const fetcher=async url=>new Response(url.includes("gptsachila")?aloag:
  url.includes("lahora.com")?ave:
  "<html><p>Socavón provoca cierre temporal de la Av. Esmeraldas.</p></html>",
  {status:200,headers:{"content-type":"text/html"}});

test("la Prefectura anuncia cierre futuro, nunca se presenta como activo hoy",()=>{
  const result=findAloag(aloag,now);
  assert.equal(result.kind,"programado");
  assert.equal(result.status,"programado");
  assert.match(result.description,/13 de octubre/);
  assert.match(result.description,/05:00 a 18:00/);
  assert.match(result.location,/km 88 y 91/);
  assert.match(result.source,/gptsachila\.gob\.ec/);
  const during=findAloag(aloag,clock("2026-10-13T09:00:00-05:00"));
  assert.match(during.status,/ejecución sin verificar/);
  const after=findAloag(aloag,clock("2026-10-13T19:00:00-05:00"));
  assert.match(after.status,/reapertura no confirmada/);
  assert.equal(findAloag(aloag,clock("2026-10-15T00:00:00-05:00")),null);
});
test("avenida Esmeraldas conserva fecha histórica y no inventa reapertura ni cierre activo",()=>{
  const av=findEsmeraldas(ave,now);
  assert.ok(av);
  assert.equal(av.kind,"cierre_reportado");
  assert.match(av.status,/reapertura o continuidad sin verificar/);
  assert.match(av.location,/Hólger Polanco y Río Zamora/);
  assert.match(av.description,/9 de octubre/);
  assert.equal(findEsmeraldas("<h1>Esmeraldas</h1>",now),null);
  assert.equal(findEsmeraldas(ave,clock("2026-10-17T00:00:00-05:00")),null);
});
test("dos reportes viales simultáneos se publican por separado y se antirrepiten entre cortes",async()=>{
  const env={ALERTS:new KV()},sent=[],calls=[],accepted=new Set();
  const publish=async alert=>{
    calls.push(alert);
    if(accepted.has(alert.eventKey))return {duplicate:true};
    accepted.add(alert.eventKey);sent.push(alert);return {delivery:{acceptedByPushService:2}};
  };
  const first=await checkRoadReports(env,{now,fetcher,publish});
  assert.equal(first.reports.length,2);
  assert.equal(first.reports[0].kind,"programado");
  assert.equal(first.reports[1].kind,"cierre_reportado");
  assert.equal(sent.length,2);
  assert.equal(new Set(sent.map(x=>x.eventKey)).size,2);
  assert.ok(sent.every(x=>x.category==="otro_incidente" && x.verified===true));
  assert.match(sent[1].body,/continuidad y reapertura posteriores sin verificar/);
  const next=await checkRoadReports(env,{
    now:clock("2026-10-12T01:17:00-05:00"),fetcher,publish});
  assert.equal(next.reports.length,2);
  assert.equal(sent.length,2,"El publicador por dispositivo deduplica avisos recibidos");
  assert.equal(calls.length,4,"Cada corte reintenta destinatarios pendientes");
  assert.match(roadSituation(next,clock("2026-10-12T01:20:00-05:00"))||"",/ALÓAG/);
  assert.match(roadSituation(next,clock("2026-10-12T01:20:00-05:00"))||"",/ESMERALDAS/);
});
test("descubre la actualización de un incidente desde el índice y conserva la última fecha con fuentes caídas",async()=>{
  const env={ALERTS:new KV()},sent=[];
  const url="https://eldiario.ec/centro/transito-en-santo-domingo-conozca-las-vias-alternas-por-el-socavon-en-la-avenida-esmeraldas-12102026/";
  const time=clock("2026-10-12T20:45:00-05:00");
  const html='<meta property="article:published_time" content="2026-10-12T16:22:00-05:00"><meta name="description" content="El cierre de avenida Esmeraldas por socavón en Santo Domingo obliga a tomar rutas alternas."><h1>Tránsito en Santo Domingo: vías alternas por socavón en avenida Esmeraldas</h1>';
  const fetcher=async target=>new Response(target===url?html:target.includes("/centro/")?`<a href="${url}">Avenida Esmeraldas: socavón</a>`:"",{status:200});
  const publish=async a=>{assert.ok(validateIncident(a,time.getTime()));sent.push(a);return {delivery:{acceptedByPushService:1}}};
  const first=await checkRoadReports(env,{now:time,fetcher,publish});
  const updated=first.reports.find(r=>r.id==="esmeraldas-socavon-20261009");
  assert.equal(updated.publishedAt,"2026-10-12T21:22:00.000Z");
  assert.match(updated.basis,/descubierta/);
  assert.equal(first.discovery.parsedReports,1);
  const alert=sent.find(a=>a.eventKey.includes("esmeraldas"));
  assert.match(alert.eventKey,/cierre_reportado-/);
  assert.equal(alert.source,url);
  assert.match(alert.body,/16:22/);
  const second=await checkRoadReports(env,{now:clock("2026-10-12T20:50:00-05:00"),fetcher:async()=>{throw Error("red");},publish});
  assert.equal(second.reports.find(r=>r.id===updated.id).publishedAt,updated.publishedAt);
  assert.equal(sent.filter(a=>a.eventKey===alert.eventKey).length,2,"El mismo evento se reintenta y el publicador por destinatario evita duplicados");
});
test("fuentes caídas conservan documentos verificados y sí notifican sin decir vía libre",async()=>{
  const env={ALERTS:new KV()},sent=[];
  const result=await checkRoadReports(env,{now,
    fetcher:async()=>{throw Error("HTTP 503");},
    publish:async alert=>{sent.push(alert);return {delivery:{acceptedByPushService:1}};}});
  assert.equal(result.reports.length,2);
  assert.ok(result.errors.length>=2);
  assert.equal(sent.length,2);
  assert.ok(result.reports.every(x=>x.basis==="documentado; no revalidado en vivo"));
  assert.match(sent[1].body,/continuidad y reapertura posteriores sin verificar/);
  assert.equal((await env.ALERTS.get("road:latest")).reports.length,2);
});
const mercedes='<article><p>Actualizado: 12 oct 2026 - 07:06</p><h1>Colapsa la vía Las Mercedes–Los Bancos por el fuerte temporal en Santo Domingo</h1></article>';
const later=clock("2026-10-12T15:50:00-05:00");
test("Mercedes requiere fecha de publicación, localidad, colapso y vigencia estricta",()=>{
  assert.ok(findMercedes(mercedes,later));
  assert.equal(findMercedes(mercedes,now),null,"No publicar noticias futuras");
  assert.equal(findMercedes(mercedes,clock("2026-10-14T07:06:00-05:00")),null);
  assert.equal(findMercedes(mercedes.replace("12 oct 2026 - 07:06","12 oct 2026"),later),null);
  assert.equal(findMercedes(mercedes.replace("Santo Domingo","Otra provincia"),later),null);
  assert.equal(findMercedes(mercedes.replace("Colapsa","Reparan"),later),null);
  assert.equal(findMercedes(mercedes.replace("12 oct 2026","11 oct 2026"),later),null);
});
test("Mercedes vive y documentación usan misma identidad; no hay doble publicación",async()=>{
  const env={ALERTS:new KV()},sent=[];
  const result=await checkRoadReports(env,{now:later,
    fetcher:async url=>new Response(url.includes("teleamazonas.com")?mercedes:"",{status:200}),
    publish:async alert=>{sent.push(alert);return {delivery:{acceptedByPushService:1}};}});
  assert.equal(result.reports.length,3);
  assert.equal(sent.filter(x=>x.eventKey==="vial-mercedes-bancos-colapso-20261012").length,1);
  assert.equal(sent.find(x=>x.eventKey.includes("mercedes")).observedAt,later.toISOString());
  assert.match(sent.find(x=>x.eventKey.includes("mercedes")).body,/Fecha de la fuente:.*07:06/);
});
test("rechazo o entrega parcial no consume marcador y se reintenta próximo corte",async()=>{
  const env={ALERTS:new KV()},sent=[];
  const options={now:later,fetcher:async()=>{throw Error("red");},publish:async alert=>{
    sent.push(alert);return {delivery:{acceptedByPushService:1,failed:1}};
  }};
  await checkRoadReports(env,options);
  assert.equal(await env.ALERTS.get("road:notified:mercedes-bancos-colapso-20261012"),null);
  await checkRoadReports(env,options);
  assert.equal(sent.filter(x=>x.eventKey.includes("mercedes")).length,2);
});

test("documentos anteriores conservan fecha fuente pero hora revisión válida para Push",async()=>{
  const env={ALERTS:new KV()},time=clock("2026-10-13T12:00:00-05:00"),sent=[];
  await checkRoadReports(env,{now:time,fetcher:async()=>{throw Error("red");},
    publish:async alert=>{
      assert.ok(validateIncident(alert,time.getTime()));
      assert.equal(alert.observedAt,time.toISOString());
      assert.ok(alert.source.length<=150 && alert.body.length<=350);
      sent.push(alert);return {delivery:{acceptedByPushService:1}};
    }});
  assert.equal(sent.length,3);
  const historical=sent.find(x=>x.eventKey.includes("esmeraldas"));
  assert.match(historical.body,/Fecha de la fuente:.*12.*10.*2026/);
  assert.match(historical.body,/continuidad y reapertura posteriores sin verificar/);
});

test("comunicado institucional de Prefectura: se publica prórroga, no reapertura",()=>{
 const when=clock("2026-10-13T17:38:00-05:00");
 const item=documentedAloagExtension(when);
 assert.ok(item);
 assert.equal(item.id,"aloag-20261013-km88-91");
 assert.equal(item.kind,"cierre_reportado");
 assert.match(item.title,/CIERRE EXTENDIDO HASTA NUEVO AVISO/);
 assert.match(item.status,/hasta nuevo aviso/);
 assert.match(item.description,/alcantarilla.*tubería matriz/);
 assert.equal(item.documentPath,"/comunicados/aloag-km91-20261013.html");
 assert.equal(item.publishedAt,null,"Recepción de captura no es hora oficial de publicación");
 assert.match(item.basis,/gráfica/);
 const rows=documentedRoadReports(when);
 const aloag=rows.filter(r=>r.id===item.id);
 assert.equal(aloag.length,1,"la prórroga debe sustituir el cierre programado, no duplicarlo");
 assert.equal(aloag[0].revision,item.revision);
 const shown=roadReportsForSituation({checkedAt:when.toISOString(),reports:[]},when);
 assert.equal(shown.find(r=>r.id===item.id).revision,item.revision);
});
test("comunicado de Prefectura genera aviso distinto al programado y admite entrega Push",async()=>{
 const when=clock("2026-10-13T17:38:00-05:00");
 const env={ALERTS:new KV()},delivered=[];
 const result=await checkRoadReports(env,{
   now:when,fetcher:async()=>{throw Error("fuentes inaccesibles");},
   publish:async raw=>{
     assert.ok(validateIncident(raw,when.getTime()),"Incidente mal validado: "+raw.title);
     delivered.push(raw);return {delivery:{acceptedByPushService:2,failed:0}};
   }
 });
 const alert=delivered.find(x=>x.eventKey.includes("prefectura-comunicado-prorroga"));
 assert.ok(alert,"debe publicar la novedad aun cuando los portales fallen");
 assert.equal(alert.level,"actualizado");
 assert.match(alert.body,/hasta nuevo aviso/);
 assert.match(alert.body,/Unión del Toachi/);
 assert.match(alert.source,/GAD Provincial/);
 assert.equal(result.reports.find(r=>r.id==="aloag-20261013-km88-91").kind,"cierre_reportado");
 assert.equal(result.delivery.find(x=>x.id==="aloag-20261013-km88-91").accepted,2);
});
test("comunicado aportado no se muestra antes de recibido ni se presenta indefinidamente como lectura actual",()=>{
 assert.equal(documentedAloagExtension(clock("2026-10-13T17:00:00-05:00")),null);
 assert.equal(documentedAloagExtension(clock("2026-10-17T00:01:00-05:00")),null);
});

test("reapertura Prefectura del 13/10 sustituye a cierre sin inventar hora oficial",()=>{
 const when=clock("2026-10-13T21:39:00-05:00");
 const published=documentedAloagReopened(when);
 assert.ok(published);
 assert.equal(published.kind,"reapertura_reportada");
 assert.equal(published.revision,"prefectura-comunicado-habilitada-km91-20261013");
 assert.equal(published.publishedAt,null);
 assert.match(published.certainty,/no indica fecha u hora/);
 assert.equal(published.documentPath,"/comunicados/aloag-habilitada-20261013.html");
 const current=documentedRoadReports(when);
 const road=current.filter(x=>x.id===published.id);
 assert.equal(road.length,1,"la reapertura reemplaza el cierre y no se duplica");
 assert.equal(road[0].phase,"reapertura_reportada");
 assert.doesNotMatch(road[0].status,/hasta nuevo aviso|continúa cerrado/);
});
test("reapertura se envía con identificador Push nuevo y se muestra con fuentes bloqueadas",async()=>{
 const when=clock("2026-10-13T21:39:00-05:00"),env={ALERTS:new KV()},sent=[];
 const status=await checkRoadReports(env,{now:when,fetcher:async()=>{throw Error("fuente externa caída");},
   publish:async raw=>{assert.ok(validateIncident(raw,when.getTime()));
      sent.push(raw);return {delivery:{acceptedByPushService:2,failed:0}};}});
 const alert=sent.find(v=>v.eventKey.includes("prefectura-comunicado-habilitada"));
 assert.ok(alert);
 assert.match(alert.title,/VÍA HABILITADA/);
 assert.match(alert.body,/TRABAJOS CULMINADOS/);
 assert.equal(alert.level,"actualizado");
 const row=status.reports.find(v=>v.id==="aloag-20261013-km88-91");
 assert.equal(row.kind,"reapertura_reportada");
 assert.equal(status.delivery.find(v=>v.id===row.id).accepted,2);
 const situation=roadReportsForSituation({checkedAt:when.toISOString(),reports:status.reports},when);
 assert.equal(situation.find(v=>v.id===row.id).phase,"reapertura_reportada");
});
test("el aviso posterior no puede deshacerse por el cierre previo cacheado",()=>{
 const when=clock("2026-10-13T21:39:00-05:00");
 const prior=documentedAloagExtension(when);
 const live={checkedAt:when.toISOString(),reports:[prior]};
 const current=roadReportsForSituation(live,when);
 assert.equal(current.filter(x=>x.id==="aloag-20261013-km88-91").length,1);
 assert.equal(current.find(x=>x.id==="aloag-20261013-km88-91").phase,"reapertura_reportada");
 assert.equal(documentedAloagReopened(clock("2026-10-13T21:00:00-05:00")),null);
});
