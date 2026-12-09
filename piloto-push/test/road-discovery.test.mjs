import test from "node:test";
import assert from "node:assert/strict";
import {discoverRoadLinks,parseRoadArticle,mergeLatestRoadReports,parseNewsRSS,discoverNewsReports,allowedRoadURL} from "../src/road-discovery.js";

const now=new Date("2026-10-12T20:30:00-05:00");
test("titular oficial con dos vías no transfiere la apertura de Alóag a Mercedes",()=>{
 const result=parseRoadArticle(article("Habilitada la vía Alóag Santo Domingo; Las Mercedes Los Bancos está afectada",
 "La Prefectura informa novedades viales en Santo Domingo."),"https://gptsachila.gob.ec/novedades-viales/",now);
 assert.equal(result,null,"Un titular ambiguo no justifica un aviso de apertura");
});
test("antecedentes legados no sobreviven indefinidamente tras caducar",()=>{
 const old={id:"esmeraldas-socavon-20261009",source:"https://www.lahora.com.ec/",description:"Socavón del 9 de octubre.",publishedAt:"2026-10-12T05:01:00Z"};
 assert.deepEqual(mergeLatestRoadReports([[old]],new Date("2027-01-01T00:00:00Z")),[]);
});
const mercedes="https://eldiario.ec/lamarea/habilitada-la-via-las-mercedes-los-bancos-12102026/";
const esmeraldas="https://www.lahora.com.ec/santodomingo/avenida-esmeraldas-continua-cerrada-20261012/";
function article(title,description,published="2026-10-12T16:22:00-05:00",extra=""){
 return `<html><head><meta property="article:published_time" content="${published}">
 <meta name="description" content="${description}">${extra}</head>
 <body><article><h1>${title}</h1><p>${description}</p></article></body></html>`;
}
const closed=()=>parseRoadArticle(article("Avenida Esmeraldas sigue cerrada por socavón en Santo Domingo",
 "La avenida Esmeraldas continúa cerrada entre Hólger Polanco y Río Zamora, en Santo Domingo."),esmeraldas,now);
const reopened=()=>parseRoadArticle(article("Habilitada la vía Las Mercedes–Los Bancos en Santo Domingo",
 "La circulación fue restablecida en la vía Las Mercedes–Los Bancos, provincia de Santo Domingo de los Tsáchilas."),mercedes,now);
test("regresión del aviso incorrecto: calles alternas habilitadas no abren Avenida Esmeraldas",()=>{
 const item=parseRoadArticle(article("Tránsito en Santo Domingo: conozca las vías alternas por el socavón en la avenida Esmeraldas",
 "Conozca las rutas alternas por el socavón en la avenida Esmeraldas de Santo Domingo y las calles habilitadas para llegar a la avenida Tsáchila."),esmeraldas,now);
 assert.ok(item);assert.equal(item.phase,"cierre_reportado");
 assert.doesNotMatch(item.title,/HABILITACIÓN/);
 assert.doesNotMatch(item.status,/vía habilitada/);
});
const officiallyReopened=()=>parseRoadArticle(article("Habilitada la vía Las Mercedes–Los Bancos en Santo Domingo",
 "La Prefectura informa que la circulación fue restablecida en la vía Las Mercedes–Los Bancos."),
 "https://gptsachila.gob.ec/habilitada-la-via-las-mercedes-los-bancos/",now);

test("descubrimiento limita rutas y hosts sin aceptar dominios parecidos",()=>{
 const html=`<a href="/lamarea/habilitada-la-via-las-mercedes-los-bancos-12102026/">Vía Las Mercedes Los Bancos</a>
 <a href="https://eldiario.ec.evil.test/avenida-esmeraldas-cerrada/">Avenida Esmeraldas</a>
 <a href="https://evil.test/aloag-santo-domingo/">Alóag Santo Domingo</a>
 <a href="/deportes/futbol/">Campeonato provincial</a>
 <a href="${mercedes}">Duplicado</a>`;
 assert.deepEqual(discoverRoadLinks(html,"https://eldiario.ec/"),[mercedes]);
});
test("cierre reciente de avenida Esmeraldas conserva fecha de fuente e identidad del incidente",()=>{
 const item=closed();
 assert.ok(item);
 assert.equal(item.id,"esmeraldas-socavon-20261009");
 assert.equal(item.kind,"cierre_reportado");
 assert.equal(item.publishedAt,"2026-10-12T21:22:00.000Z");
 assert.equal(item.source,esmeraldas);
});
test("titular de prensa Mercedes sobre habilitación no certifica reapertura",()=>{
 const item=reopened();
 assert.ok(item);
 assert.equal(item.id,"mercedes-bancos-colapso-20261012");
 assert.equal(item.kind,"reporte_publicado");
 assert.match(item.status,/no confirmad|pendiente/i);
});
test("publicación oficial con titular explícito Mercedes permite reapertura reportada",()=>{
 const item=officiallyReopened();
 assert.ok(item);
 assert.equal(item.kind,"reapertura_reportada");
 assert.match(item.status,/habilitad|reabiert|restablecid/i);
});
test("habilitación de otra vía en artículo oficial no abre Mercedes",()=>{
 const html=article("Colapso afecta la vía Las Mercedes Los Bancos",
 "La vía Las Mercedes Los Bancos continúa afectada. La vía Alóag Santo Domingo fue habilitada al tránsito.");
 const item=parseRoadArticle(html,"https://gptsachila.gob.ec/colapso-via-las-mercedes-los-bancos/",now);
 assert.ok(item);
 assert.notEqual(item.kind,"reapertura_reportada");
});
test("negación no se clasifica como reapertura",()=>{
 const item=parseRoadArticle(article("Vía Las Mercedes Los Bancos no está habilitada en Santo Domingo",
 "La vía Las Mercedes Los Bancos sigue cerrada y no está habilitada para circular."),mercedes,now);
 assert.ok(item);
 assert.notEqual(item.kind,"reapertura_reportada");
});
test("paso parcial o controlado no equivale a reapertura completa",()=>{
 const item=parseRoadArticle(article("Paso controlado en vía Las Mercedes Los Bancos en Santo Domingo",
 "Se habilitó parcialmente el paso en la vía Las Mercedes Los Bancos con circulación controlada."),mercedes,now);
 assert.ok(item);
 assert.notEqual(item.kind,"reapertura_reportada");
 assert.match(item.status,/parcial|controlad/i);
});
test("rechaza publicaciones futuras, antiguas o sin fecha propia",()=>{
 for(const date of ["2026-10-13T16:22:00-05:00","2026-10-08T16:22:00-05:00",""]){
  const html=article("Avenida Esmeraldas cerrada en Santo Domingo","Un socavón mantiene cerrado el tramo.",date);
  assert.equal(parseRoadArticle(html,esmeraldas,now),null);
 }
});
test("fecha del pie y noticia relacionada no rejuvenecen una publicación",()=>{
 const html=`<article><h1>Avenida Esmeraldas cerrada en Santo Domingo</h1><p>Socavón en la calzada.</p></article>
 <aside><h2>Noticias relacionadas</h2><time datetime="2026-10-12T16:22:00-05:00">12 octubre 2026 16:22</time></aside>
 <footer>12 de octubre de 2026 20:30</footer>`;
 assert.equal(parseRoadArticle(html,esmeraldas,now),null);
});
test("fechaModified reciente no convierte noticia antigua en evento nuevo",()=>{
 const html=article("Avenida Esmeraldas cerrada en Santo Domingo","Socavón obliga a cerrar la vía.",
 "2026-10-08T16:22:00-05:00",'<meta property="article:modified_time" content="2026-10-12T20:00:00-05:00">');
 assert.equal(parseRoadArticle(html,esmeraldas,now),null);
});
test("página bloqueada u otro territorio no se presenta como novedad local",()=>{
 assert.equal(parseRoadArticle("<h1>Just a moment</h1>",esmeraldas,now),null);
 assert.equal(parseRoadArticle(article("Cierre de avenida Esmeraldas en Quito",
 "Socavón obliga a cerrar un tramo en Quito."),esmeraldas,now),null);
});
test("fusión conserva último estado probado aunque se relea el cierre antiguo",()=>{
 const open=officiallyReopened();
 const old={...open,kind:"colapso_reportado",status:"colapso reportado",publishedAt:"2026-10-12T12:06:00.000Z"};
 const merged=mergeLatestRoadReports([[open],[old]],now);
 assert.equal(merged.length,1);
 assert.equal(merged[0].kind,"reapertura_reportada");
 assert.equal(merged[0].publishedAt,open.publishedAt);
});
test("fusión excluye documentos cuyo vencimiento explícito ya pasó",()=>{
 const expired={...closed(),expiresAt:"2026-10-12T20:00:00-05:00"};
 assert.deepEqual(mergeLatestRoadReports([[expired]],now),[]);
});
test("novedad territorial local se admite sin confundir un incidente extranjero",()=>{
 const localURL="https://eldiario.ec/centro/deslizamiento-en-alluriquin/";
 const local=parseRoadArticle(article("Deslizamiento afecta a Alluriquín",
 "Las lluvias provocaron un deslizamiento en Alluriquín, cantón Santo Domingo."),localURL,now);
 assert.ok(local);
 assert.match(local.id,/^territorial-/);
 assert.match(local.description,/Alluriquín/);
 const foreign=parseRoadArticle(article("Deslizamiento afecta a Quito",
 "Las lluvias provocaron un deslizamiento en el cantón Quito."),localURL,now);
 assert.equal(foreign,null);
});
test("fecha pública junto a cabecera permite lectura sin metadatos de fecha",()=>{
 const html=`<html><body><article><h1>Avenida Esmeraldas continúa cerrada por socavón</h1>
 <h2>El socavón afecta la circulación en Santo Domingo.</h2>
 <div class="publication-date">12 de octubre de 2026 • 16:22</div>
 <p>La avenida Esmeraldas sigue cerrada por el socavón entre Hólger Polanco y Río Zamora.</p>
 </article></body></html>`;
 const record=parseRoadArticle(html,esmeraldas,now);
 assert.ok(record);
 assert.equal(record.publishedAt,"2026-10-12T21:22:00.000Z");
});
function rssItem(title,date="Mon, 12 Oct 2026 21:22:31 GMT",publisher="https://www.lahora.com.ec",link="https://news.google.com/rss/articles/CBMifake?oc=5"){
 return `<item><title><![CDATA[${title} - La Hora]]></title><link>${link.replaceAll("&","&amp;")}</link>
 <pubDate>${date}</pubDate><source url="${publisher}">La Hora</source></item>`;
}
const rss=items=>`<rss><channel>${items.join("")}</channel></rss>`;
test("RSS agrupa notas Esmeraldas y conserva la actualización pública de las16:22",()=>{
 const reports=parseNewsRSS(rss([
  rssItem("Socavón mantiene cerrada la avenida Esmeraldas en Santo Domingo","Mon, 12 Oct 2026 05:01:00 GMT"),
  rssItem("Avenida Esmeraldas en Santo Domingo sigue cerrada por socavón")
 ]),now);
 assert.equal(reports.length,1);
 assert.equal(reports[0].id,"esmeraldas-socavon-20261009");
 assert.equal(reports[0].publishedAt,"2026-10-12T21:22:00.000Z");
 assert.equal(reports[0].kind,"reporte_publicado");
});
test("RSS rechaza fuentes extranjeras, futuro, antiguo y falta de ubicaciónlocal",()=>{
 const title="Socavón mantiene cerrada la avenida Esmeraldas en Santo Domingo";
 const items=[rssItem(title,undefined,"https://www.lahora.com.ec.evil.test"),
  rssItem(title,"Tue, 13 Oct 2026 21:22:31 GMT"),
  rssItem(title,"Fri, 09 Oct 2026 21:22:31 GMT"),
  rssItem("Socavón mantiene cerrada la avenida Esmeraldas en Quito")];
 assert.deepEqual(parseNewsRSS(rss(items),now),[]);
});
test("titular RSS de habilitación no certifica reapertura",()=>{
 const reports=parseNewsRSS(rss([rssItem("Habilitada la vía Las Mercedes Los Bancos")]),now);
 assert.equal(reports.length,1);
 assert.equal(reports[0].kind,"reporte_publicado");
 assert.match(reports[0].status,/pendiente/);
 assert.match(reports[0].basis,/contenido original no recuperado/);
});
test("URLs Google Noticias sólo admiten artículos y rutas RSS de artículos",()=>{
 for(const url of ["https://news.google.com/articles/CBMiabc?hl=es-419",
  "https://news.google.com/rss/articles/CBMiabc?oc=5"]){assert.equal(allowedRoadURL(url),true);}
 for(const url of ["https://news.google.com/rss/search?q=SantoDomingo",
  "https://news.google.com/search?q=SantoDomingo","https://news.google.com.evil.test/articles/CBMiabc",
  "http://news.google.com/articles/CBMiabc"]){assert.equal(allowedRoadURL(url),false);}
});

test("ALÓAG: detecta ampliación de cierre hasta nuevo aviso como revisión nueva",()=>{
 const when=new Date("2026-10-13T17:34:00-05:00");
 const published="2026-10-13T17:05:00-05:00";
 const title="Se extiende el cierre de la vía Alóag-Santo Domingo en el km 91";
 const description="Prefectura informa que se extiende el cierre del tramo Unión del Toachi-KFC hasta nuevo aviso.";
 const url="https://gptsachila.gob.ec/actualizacion-cierre-aloag-santo-domingo-km91/";
 const result=parseRoadArticle(article(title,description,published),url,when);
 assert.ok(result);
 assert.equal(result.id,"aloag-20261013-km88-91");
 assert.equal(result.kind,"cierre_reportado");
 assert.match(result.title,/PRORROGADO/);
 assert.match(result.status,/sin nueva hora de reapertura/);
 assert.equal(result.publishedAt,"2026-10-13T22:05:00.000Z");
 const original={id:result.id,kind:"programado",source:url,
   description:"Cierre inicial programado",publishedAt:null};
 const merged=mergeLatestRoadReports([[original],[result]],when);
 assert.equal(merged.length,1);
 assert.equal(merged[0].revision,result.revision);
});
test("ALÓAG: anuncio inicial no se confunde con prórroga indefinida",()=>{
 const when=new Date("2026-10-13T17:34:00-05:00");
 const title="Cierre programado de la vía Alóag-Santo Domingo el 13 de octubre";
 const result=parseRoadArticle(article(title,
   "Se prevé el cierre de 05:00 a 18:00 en Unión del Toachi-KFC por alcantarillas.",
   "2026-10-12T18:40:00-05:00"),
   "https://www.ecuavisa.com/ecuador/via-aloag-santo-domingo-cierre-20261012.html",when);
 assert.ok(result);
 assert.equal(result.kind,"reporte_publicado");
 assert.doesNotMatch(result.title,/PRORROGADO/);
 assert.match(result.status,/no confirma estado actual/);
});
test("ALÓAG: Google RSS y Primicias RSS reconocen la vía sin inventar estado",()=>{
 const when=new Date("2026-10-13T17:34:00-05:00");
 const item=`<item><title>Se extiende cierre de la vía Alóag-Santo Domingo, km 91</title>
   <link>https://www.primicias.ec/sociedad/via-aloag-cierre-131026/</link>
   <pubDate>Tue, 13 Oct 2026 22:12:00 GMT</pubDate></item>`;
 const xml="<rss><channel>"+item+"</channel></rss>";
 assert.deepEqual(parseNewsRSS(xml,when),[],"un RSS arbitrario sin fuente no es evidencia");
 const [event]=parseNewsRSS(xml,when,"https://www.primicias.ec");
 assert.ok(event);
 assert.equal(event.id,"aloag-20261013-km88-91");
 assert.equal(event.phase,"reporte_publicado");
 assert.match(event.status,/pendiente de comprobación/);
});
test("ALÓAG: un titular sin ubicación verificable no confirma un tramo",()=>{
 const when=new Date("2026-10-13T17:34:00-05:00");
 const url="https://gptsachila.gob.ec/aloag-santo-domingo/";
 const result=parseRoadArticle(article("Se extiende cierre de la vía Alóag-Santo Domingo",
   "La entidad informó cierre por obras.", "2026-10-13T16:00:00-05:00"),url,when);
 assert.equal(result,null);
});

test("RSS Primicias: detecta novedad vial aunque Google Noticias responda HTTP 503",async()=>{
 const now=new Date("2026-10-13T17:34:00-05:00");
 const xml=`<?xml version="1.0" encoding="UTF-8"?>
 <rss version="2.0"><channel>
 <item><title>Se extiende cierre de la vía Alóag-Santo Domingo, km 91</title>
 <link>https://www.primicias.ec/sociedad/via-aloag-cierre-131026/</link>
 <pubDate>Tue, 13 Oct 2026 22:12:00 GMT</pubDate></item>
 </channel></rss>`;
 const fetcher=async url=>url.includes("news.google.com")
   ?new Response("Error", {status:503})
   :new Response(xml,{status:200,headers:{"content-type":"application/rss+xml"}});
 const result=await discoverNewsReports({now,fetcher});
 assert.equal(result.available,true);
 assert.equal(result.reports.length,1);
 assert.equal(result.reports[0].id,"aloag-20261013-km88-91");
 assert.ok(result.sourceChecks.find(x=>x.url.includes("primicias.ec")&&x.available));
 assert.equal(result.errors.length,1);
});
