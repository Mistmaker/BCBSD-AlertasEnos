import test from "node:test";
import assert from "node:assert/strict";
import {allowedForecastURL,discoverForecastLinks,parseForecastBulletin,currentBulletin,checkForecastBulletins,FORECAST_FEED} from "../src/forecast-bulletins.js";

const now=new Date("2026-10-13T04:00:00-05:00");
const url="https://www.primicias.ec/sociedad/inamhi-pronostico-lluvias-ecuador/";
function article({body="El INAMHI prevé lluvias moderadas y tormentas en Santo Domingo de los Tsáchilas.",
 published="2026-10-12T14:00:00-05:00",modified=published,
 national="Pronóstico nacional del 13 de octubre al 19 de octubre.",extra=""}={}){
 const record={"@type":"NewsArticle",headline:"INAMHI pronostica lluvias y tormentas en Ecuador",
  description:body,articleBody:body,datePublished:published,dateModified:modified};
 return `<html><script type="application/ld+json">${JSON.stringify(record)}</script><h1>${record.headline}</h1><p>${national}</p>${extra}</html>`;
}
const rss=(title="INAMHI pronostica lluvias en Ecuador",published="Mon, 12 Oct 2026 19:00:00 GMT",link=url)=>
 `<rss><channel><item><title>${title}</title><link>${link}</link><pubDate>${published}</pubDate></item></channel></rss>`;
class KV{constructor(){this.data=new Map();}async get(k,format){const x=this.data.get(k);return x===undefined?null:format==="json"?JSON.parse(x):x;}async put(k,x){this.data.set(k,x);}}

test("pronóstico nacional mantiene período separado de advertencia CAP",()=>{
 const html=article({extra:"<p>Advertencia INAMHI N.º79 del 11 de octubre al 14 de octubre.</p>"});
 const item=parseForecastBulletin(html,url,now);
 assert.ok(item);
 assert.equal(item.forecastStart,"2026-10-13");
 assert.equal(item.forecastEnd,"2026-10-19");
 assert.match(item.summary,/no precipitación observada/);
 assert.match(item.summary,/No cambia.*CAP/);
});
test("sin pronóstico nacional explícito no toma fechas de la advertencia CAP",()=>{
 assert.equal(parseForecastBulletin(article({national:"Advertencia INAMHI N.º79 del 11 de octubre al 14 de octubre."}),url,now),null);
});
test("fuente y RSS filtran proveedor, fechas y asuntos relevantes",()=>{
 assert.equal(allowedForecastURL(url),true);
 assert.equal(allowedForecastURL("https://www.primicias.ec.evil.test/sociedad/x"),false);
 assert.deepEqual(discoverForecastLinks(rss(),now),[url]);
 assert.deepEqual(discoverForecastLinks(rss("Noticias viales"),now),[]);
 assert.deepEqual(discoverForecastLinks(rss(undefined,"Wed, 14 Oct 2026 19:00:00 GMT"),now),[]);
 assert.deepEqual(discoverForecastLinks(rss(undefined,"Wed, 07 Oct 2026 19:00:00 GMT"),now),[]);
});
test("ausencia de Santo Domingo impide atribuir perspectiva local",()=>{
 assert.equal(parseForecastBulletin(article({body:"INAMHI prevé lluvias moderadas y tormentas en Quito y Cuenca."}),url,now),null);
});
test("Santo Domingo mencionado sólo en advertencia CAP no se atribuye al nuevo pronóstico nacional",()=>{
 const body="Pronóstico nacional: INAMHI prevé lluvias para Quito y Cuenca. Según la advertencia N.º79, Santo Domingo tendrá lluvias fuertes.";
 assert.equal(parseForecastBulletin(article({body}),url,now),null);
});
test("publicación vieja o futura y período vencido no notifican",()=>{
 assert.equal(parseForecastBulletin(article({published:"2026-10-08T14:00:00-05:00"}),url,now),null);
 assert.equal(parseForecastBulletin(article({published:"2026-10-14T14:00:00-05:00"}),url,now),null);
 assert.equal(parseForecastBulletin(article({national:"Pronóstico nacional del 9 de octubre al 12 de octubre."}),url,now),null);
 const item=parseForecastBulletin(article(),url,now);
 assert.ok(currentBulletin(item,new Date("2026-10-19T23:59:58-05:00")));
 assert.equal(currentBulletin(item,new Date("2026-10-20T00:00:00-05:00")),null);
});
test("cambio de reloj editorial conserva identidad meteorológica",()=>{
 const a=parseForecastBulletin(article(),url,now);
 const b=parseForecastBulletin(article({modified:"2026-10-13T03:00:00-05:00"}),url,now);
 assert.equal(a.id,b.id);
 assert.notEqual(a.updatedAt,b.updatedAt);
});
test("registro persistido con publicación futura no se reutiliza como vigente",()=>{
 const item=parseForecastBulletin(article(),url,now);
 assert.equal(currentBulletin({...item,publishedAt:"2026-10-14T19:00:00Z"},now),null);
});
test("años explícitos de período archivado no se rejuvenecen al año de publicación",()=>{
 assert.equal(parseForecastBulletin(article({national:"Pronóstico nacional del 13 de octubre de 2025 al 19 de octubre de 2025."}),url,now),null);
});
test("fecha calendario imposible no se normaliza a otro mes",()=>{
 const feb=new Date("2026-02-27T10:00:00-05:00");
 assert.equal(parseForecastBulletin(article({published:"2026-02-26T14:00:00-05:00",
  national:"Pronóstico nacional del 31 de febrero de 2026 al 5 de marzo de 2026."}),url,feb),null);
});
test("fallo de envío conserva pronóstico y reintenta mismo evento aunque caiga RSS",async()=>{
 const env={ALERTS:new KV()},sent=[];
 const fetcher=async address=>new Response(address===FORECAST_FEED?rss():article());
 await checkForecastBulletins(env,{now,fetcher,publish:async event=>{sent.push(event);throw Error("Push temporal");}});
 assert.ok(await env.ALERTS.get("forecast:bulletin-latest","json"));
 const status=await checkForecastBulletins(env,{now,fetcher:async()=>{throw Error("RSS temporal");},
  publish:async event=>{sent.push(event);return {delivery:{acceptedByPushService:1}};}});
 assert.equal(sent.length,2);
 assert.equal(sent[0].eventKey,sent[1].eventKey);
 assert.equal(sent[1].category,"actualizacion_pronostico");
 assert.equal(status.delivery[0].accepted,1);
 assert.ok(status.errors.length);
});
test("sin datos vigentes y fuente caída registra error sin fabricar envío",async()=>{
 const env={ALERTS:new KV()};let count=0;
 const result=await checkForecastBulletins(env,{now,fetcher:async()=>{throw Error("HTTP503");},publish:async()=>{count++;}});
 assert.equal(count,0);
 assert.equal(result.validated,0);
 assert.ok(result.errors.length);
});
