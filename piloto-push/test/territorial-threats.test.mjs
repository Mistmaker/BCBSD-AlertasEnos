import test from "node:test";
import assert from "node:assert/strict";
import {classifyTerritorialThreat,isSpeculativeTerritorialHeadline,isSantoDomingoTerritory,
  TERRITORIAL_TYPES,territorialRecommendation} from "../src/territorial-threats.js";
import {parseRoadArticle,parseNewsRSS,mergeLatestRoadReports} from "../src/road-discovery.js";
import {composeSituationNews} from "../src/situation-news.js";

const now=new Date("2026-10-13T20:00:00-05:00");
const dated="2026-10-13T18:12:00-05:00";
const url="https://www.primicias.ec/sociedad/novedad-territorial-santo-domingo-13-octubre/";
function article(title,description,published=dated){
 return `<html><head><meta property="article:published_time" content="${published}">
 <meta name="description" content="${description}"></head><body>
 <article><h1>${title}</h1><p>${description}</p></article></body></html>`;
}
const cases=[
 ["inundacion","Inundaciones afectan viviendas en Alluriquín, Santo Domingo",
   "Se reportaron inundaciones en Alluriquín, cantón Santo Domingo."],
 ["deslizamiento","Deslizamiento afecta una ladera en Valle Hermoso, Santo Domingo",
   "Un deslizamiento de tierra fue reportado en Valle Hermoso."],
 ["hundimiento","Hundimiento de la calzada reportado en Santo Domingo",
   "Un hundimiento de la calzada fue reportado en Santo Domingo."],
 ["vendaval","Vendaval destechó viviendas en Puerto Limón, Santo Domingo",
   "Un vendaval causó destechamientos en Puerto Limón, Santo Domingo."],
 ["deficit_hidrico","Déficit hídrico afecta suministro de agua en Santo Domingo",
   "Se reportó déficit hídrico y dificultades en el suministro de agua de Santo Domingo."]
];
test("las cinco amenazas se clasifican y tienen recomendaciones diferenciadas",()=>{
 assert.deepEqual(TERRITORIAL_TYPES,cases.map(x=>x[0]));
 for(const [type,title] of cases){
  const threat=classifyTerritorialThreat(title);
  assert.ok(threat,title);
  assert.equal(threat.type,type);
  assert.ok(threat.label.length>5);
  assert.ok(territorialRecommendation(type).length>40);
 }
});
test("cinco titulares públicos fechados se incorporan como reportes, no como hechos instrumentales",()=>{
 const all=[];
 for(const [type,title,description] of cases){
  const result=parseRoadArticle(article(title,description),url,now);
  assert.ok(result,"No detectado: "+title);
  assert.equal(result.threatType,type);
  assert.equal(result.kind,"reporte_publicado");
  assert.match(result.status,/pendientes de comprobación/);
  assert.equal(result.publishedAt,"2026-10-13T23:12:00.000Z");
  assert.match(result.certainty,/no certifica/);
  all.push(result);
 }
 // Noticias distintas pueden compartir un área, pero el ID debe representar
 // el artículo: este fixture usa mismo URL; por eso se prueba cada una aparte.
 assert.equal(all.length,5);
});
test("rechaza pronósticos, mapas de susceptibilidad, negaciones y zonas ajenas al cantón",()=>{
 for(const title of [
  "Pronóstico prevé posibles inundaciones en Alluriquín Santo Domingo",
  "Riesgo de deslizamientos en Valle Hermoso, Santo Domingo",
  "Alerta preventiva por posibles vendavales en Santo Domingo",
  "Mapa de riesgo de déficit hídrico en Santo Domingo",
  "No se registraron hundimientos en Santo Domingo"
 ]){
  assert.ok(isSpeculativeTerritorialHeadline(title));
  assert.equal(parseRoadArticle(article(title,title),url,now),null,title);
 }
 assert.equal(parseRoadArticle(article("Vendaval afecta viviendas en Quito",
   "Se registraron daños por vendaval en Quito."),url,now),null);
 assert.equal(parseRoadArticle(article("Inundaciones afectan Alluriquín, Santo Domingo",
   "Viviendas reportadas afectadas por inundaciones."),"https://www.primicias.ec.evil.test/noticia/",now),null);
 assert.equal(parseRoadArticle(article(cases[0][1],cases[0][2],
   "2026-10-07T12:00:00-05:00"),url,now),null);
 assert.equal(isSantoDomingoTerritory("La Concordia"),false);
});
test("RSS reconoce inundaciones y déficit hídrico pero conserva la condición editorial",()=>{
 const rss=`<rss><channel>
 <item><title>Vendaval afectó viviendas en Santo Domingo</title>
 <link>https://www.primicias.ec/sociedad/vendaval-santo-domingo/</link>
 <pubDate>Wed, 14 Oct 2026 00:00:00 GMT</pubDate></item>
 <item><title>Déficit hídrico afecta sectores de Santo Domingo</title>
 <link>https://www.primicias.ec/sociedad/deficit-hidrico-santo-domingo/</link>
 <pubDate>Wed, 14 Oct 2026 00:05:00 GMT</pubDate></item>
 <item><title>Pronóstico de posibles inundaciones en Santo Domingo</title>
 <link>https://www.primicias.ec/sociedad/pronostico-inundaciones/</link>
 <pubDate>Wed, 14 Oct 2026 00:10:00 GMT</pubDate></item>
 </channel></rss>`;
 const rows=parseNewsRSS(rss,now,"https://www.primicias.ec");
 assert.equal(rows.length,2);
 assert.deepEqual(rows.map(x=>x.threatType).sort(),["deficit_hidrico","vendaval"]);
 assert.ok(rows.every(x=>x.phase==="reporte_publicado"));
 assert.ok(rows.every(x=>/pendiente de comprobación/.test(x.status)));
});
test("Situación separa peligros territoriales y novedades viales sin certificar desastres",()=>{
 const hazard=parseRoadArticle(article(cases[0][1],cases[0][2]),url,now);
 const vial={id:"aloag",title:"VÍA ALÓAG–SANTO DOMINGO · HABILITADA",
   status:"habilitación reportada",kind:"reapertura_reportada",phase:"reapertura_reportada",
   location:"Alóag–Santo Domingo"};
 const text=composeSituationNews({roads:[hazard,vial],now});
 assert.match(text,/NOVEDADES TERRITORIALES/);
 assert.match(text,/REPORTES VIALES/);
 assert.match(text,/INUNDACIÓN/);
 assert.match(text,/no se confirma ni descarta/i);
 assert.ok(text.length<=550,text.length);
});
