import test from "node:test";
import assert from "node:assert/strict";
import {analyzeCap,checkOfficialWarnings,selectCapBulletins,verifiedRecovery} from "../src/official-monitor.js";

class MemoryKV{
  constructor(){this.items=new Map();}
  async get(key,format){const value=this.items.get(key);
    return value===undefined?null:format==="json"?JSON.parse(value):value;}
  async put(key,value){this.items.set(key,value);}
  async delete(key){this.items.delete(key);}
}
const when=new Date("2026-10-12T05:18:00.000Z");
const env=()=>({ALERTS:new MemoryKV()});
const emptyRss="<rss><channel></channel></rss>";
const link="https://cap-sources.s3.amazonaws.com/ec-inamhi-es/sample.xml";
const sampleCap=`<?xml version="1.0"?>
<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
<identifier>inamhi-1026-79</identifier><sender>INAMHI</sender><sent>2026-10-11T17:00:00-05:00</sent>
<status>Actual</status><msgType>Alert</msgType><scope>Public</scope>
<info><language>es-EC</language><category>Met</category>
<event>Lluvias intensas</event><expires>2026-10-14T10:00:00-05:00</expires>
<headline>Advertencia 79 lluvias</headline><description>Tormentas dispersas en Santo Domingo.</description>
<instruction>Precaución en el cantón.</instruction><area><areaDesc>Santo Domingo de los Tsáchilas</areaDesc></area></info>
</alert>`;

test("registro contrastado INAMHI 79: vigente entre 11 y 14, desaparece al finalizar",()=>{
  const record=verifiedRecovery(when);
  assert.equal(record.id,"inamhi-79-2026-10-11");
  assert.equal(record.url,"https://x.com/inamhi_ec/status/2109379233210593446");
  assert.match(record.description,/PRONÓSTICO/);
  assert.ok(record.expiresAt);
  assert.equal(verifiedRecovery(new Date("2026-10-14T15:00:00.000Z")),null);
  assert.equal(verifiedRecovery(new Date("2026-10-11T16:00:00.000Z")),null);
});

test("CAP XML: identifica territorio, vigencia y publicación oficial sin confundir con lluvia medida",()=>{
  assert.deepEqual(selectCapBulletins(
    "<rss><channel><item><link>"+link+"</link></item></channel></rss>"),[link]);
  const notices=analyzeCap(sampleCap,when,link);
  assert.equal(notices.length,1);
  assert.equal(notices[0].incident.category,"alerta_oficial");
  assert.equal(notices[0].incident.verified,true);
  assert.ok(notices[0].incident.eventKey.startsWith("inamhi-cap-"));
  assert.match(notices[0].incident.body,/Pronóstico/);
  assert.equal(notices[0].notice.scope,"Santo Domingo de los Tsáchilas");
  const elsewhere=sampleCap.replaceAll("Santo Domingo","Galápagos");
  assert.equal(analyzeCap(elsewhere,when,link).length,0);
  assert.equal(analyzeCap(sampleCap,new Date("2026-10-14T15:00:00Z"),link).length,0);
});

test("Cloudflare revisa destinatarios del aviso vigente aunque haya sido enviado antes",async()=>{
  const e=env(),published=[];
  const fail=async()=>{throw Error("CAP fuera de servicio");};
  const send=async a=>{
    published.push(a);
    return published.length===1 ? {delivery:{acceptedByPushService:2}} : {duplicate:true,delivery:{acceptedByPushService:0}};
  };
  const first=await checkOfficialWarnings(e,{now:when,fetcher:fail,publish:send});
  assert.equal(first.candidates,1);
  assert.equal(first.accepted,2);
  assert.equal(published.length,1);
  assert.match(published[0].title,/79/);
  assert.match(published[0].body,/PRONÓSTICO/);
  assert.ok(first.errors.some(x=>x.includes("CAP no disponible")));
  const second=await checkOfficialWarnings(e,{now:new Date(when.getTime()+35*60000),
    fetcher:fail,publish:send});
  assert.equal(second.accepted,0);
  assert.equal(second.duplicates,1);
  assert.equal(published.length,2);
  assert.equal((await e.ALERTS.get("official:latest","json")).id,"inamhi-79-2026-10-11");
});

test("CAP 79 tiene prioridad sobre la recuperación y se emite una sola alerta oficial",async()=>{
  const e=env(), sent=[];
  const mocked=async url=>new Response(url===link?sampleCap:
    "<rss><channel><item><link>"+link+"</link></item></channel></rss>",{status:200});
  const r=await checkOfficialWarnings(e,{now:when,fetcher:mocked,publish:async incident=>{
    sent.push(incident);
    return {delivery:{acceptedByPushService:1}};
  }});
  assert.equal(r.sources,1);
  assert.equal(r.candidates,1);
  assert.equal(r.accepted,1);
  assert.equal(sent.length,1);
  assert.equal((await e.ALERTS.get("official:latest","json")).origin,"INAMHI CAP (OMM)");
  assert.equal(await e.ALERTS.get("official:sent:inamhi-79-2026-10-11"),"1");
  // Aunque desaparezca temporalmente CAP, no duplicar el aviso ya notificado.
  const second=await checkOfficialWarnings(e,{now:new Date(when.getTime()+35*60000),
    fetcher:async()=>{throw Error("CAP inaccesible");},
    publish:async warning=>{sent.push(warning);return{duplicate:true,delivery:{acceptedByPushService:0}};}});
  assert.equal(second.accepted,0);
  assert.equal(second.duplicates,1);
  assert.equal(sent.length,2);
  assert.equal(sent[0].eventKey,sent[1].eventKey);
});

test("rechazo Push oficial reintenta sin marcar falsamente como enviado",async()=>{
  const e=env(),throws=async()=>{throw Error("403 temporal");};
  let attempts=0;
  const first=await checkOfficialWarnings(e,{now:when,fetcher:throws,publish:async()=>{
    attempts++;return {delivery:{acceptedByPushService:0}};
  }});
  assert.equal(first.accepted,0);
  assert.equal(attempts,1);
  assert.equal(await e.ALERTS.get("official:sent:inamhi-79-2026-10-11"),null);
  const second=await checkOfficialWarnings(e,{now:new Date(when.getTime()+35*60000),
    fetcher:throws,publish:async()=>{attempts++;return {delivery:{acceptedByPushService:1}};}});
  assert.equal(attempts,2);
  assert.equal(second.accepted,1);
});

test("marca global antigua no bloquea destinatario pendiente; aviso vencido no se reenvía",async()=>{
  const e=env();let attempts=0;
  await e.ALERTS.put("official:sent:inamhi-79-2026-10-11","1");
  const publish=async()=>{attempts++;return{delivery:{acceptedByPushService:1}};};
  const r=await checkOfficialWarnings(e,{now:when,fetcher:async()=>new Response(emptyRss),publish});
  assert.equal(attempts,1);assert.equal(r.accepted,1);
  await checkOfficialWarnings(e,{now:new Date("2026-10-14T15:01:00Z"),
    fetcher:async()=>new Response(emptyRss),publish});
  assert.equal(attempts,1);
});

