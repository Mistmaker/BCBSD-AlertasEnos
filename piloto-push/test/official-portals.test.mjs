import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const portalStart = html.indexOf('<section class="portal-shortcuts"');
const portalEnd = html.indexOf('id="alertsPanel"', portalStart);
const portals = html.slice(portalStart, portalEnd);
const extractLinks = [...portals.matchAll(/<a\s+class="portal-tab(?: portal-tab-main| portal-sub)?"\s+href="([^"]+)"\s+target="([^"]+)"\s+rel="([^"]+)"/g)];

test("seis accesos conducen a enlaces exactos, encabezados por el monitor institucional",()=>{
  assert.ok(portalStart > html.indexOf('<nav class="tabs"'));
  assert.ok(portalEnd > portalStart);
  assert.equal(extractLinks.length,6);
  assert.deepEqual(extractLinks.map(x=>x[1]),[
    "https://monitor.cbsd.gob.ec/",
    "https://inamhi.geoglows.org/apps/hydroviewer",
    "https://servicios.inamhi.gob.ec/pronostico/",
    "https://alertasecuador.gob.ec/el_nino/",
    "https://alertasecuador.gob.ec/lluvia#p7",
    "https://www.gestionderiesgos.gob.ec/sitrep-eventos-de-lluvias-por-alerta-roja/"
  ]);
  assert.ok(extractLinks.every(x=>x[2]==="_blank"));
  assert.ok(extractLinks.every(x=>x[3].split(" ").includes("noopener")
    && x[3].split(" ").includes("noreferrer")));
});
test("cada acceso conserva icono, identificación del portal y aviso de navegación externa",()=>{
  assert.match(portals,/<h2 id="portalLinksTitle">🌐 Portales de consulta<\/h2>/);
  assert.match(portals,/🚒[\s\S]*?Monitor BCB-SD[\s\S]*?Institucional/);
  assert.match(portals,/🌊[\s\S]*?Hydroviewer[\s\S]*?INAMHI/);
  assert.doesNotMatch(portals,/GeoGLOWS|GEOGLOWS|GEOGloWS/);   // solo queda el dominio oficial del INAMHI
  assert.match(portals,/🌦️[\s\S]*?Pronóstico[\s\S]*?INAMHI/);
  assert.match(portals,/🚨[\s\S]*?El Niño[\s\S]*?Alertas Ecuador/);
  // Cuatro tarjetas: Monitor, INAMHI (agrupa 2), El Niño y SNGR (agrupa 2).
  assert.equal((portals.match(/class="portal-tab(?: portal-tab-main| portal-group)?"/g)||[]).length,4);
  assert.equal((portals.match(/<details class="portal-tab portal-group"/g)||[]).length,2);
  assert.match(portals,/data-group="inamhi"[\s\S]*?src="\/inamhi-logo\.png"[\s\S]*?>INAMHI<[\s\S]*?hydroviewer[\s\S]*?pronostico[\s\S]*?<\/details>/);
  assert.match(portals,/data-group="sngr"[\s\S]*?src="\/sngr-icono\.png"[\s\S]*?>SNGR<[\s\S]*?lluvia#p7[\s\S]*?sitrep[\s\S]*?<\/details>/);
  assert.equal((portals.match(/class="portal-tab portal-sub"/g)||[]).length,4);
  assert.equal((portals.match(/aria-label="Abrir [^"]+ en otra pestaña"/g)||[]).length,6);
  assert.match(portals,/Monitor institucional y fuentes externas para consulta directa/);
});
test("los enlaces externos no son tabs internos, no modifican historial ni receptores Push",()=>{
  assert.equal((html.match(/role="tab" id="tab/g)||[]).length,6);
  assert.doesNotMatch(portals,/role="tab"|data-onclick|onclick=|<iframe|id="activate"/);
  assert.match(html,/id="tabAlerts"[^>]*aria-controls="alertsPanel"/);
  assert.match(html,/id="tabGuide"[^>]*aria-controls="guidePanel"/);
  assert.match(app,/showTab\(name, updateUrl = true\)/);
});
test("iPhone muestra cuatro accesos en dos filas y conserva contraste y navegación táctil",()=>{
  assert.match(html,/\.portal-tabs\{display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\);gap:8px\}/);
  assert.match(html,/@media\(max-width:600px\)\{\.portal-tabs\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\);gap:8px\}\}/);
  assert.match(html,/\.portal-tab-main\{border-color:/);
  assert.match(html,/\.portal-tab\{[^}]*min-height:78px/);
  assert.match(html,/\.portal-tab:focus-visible\{outline:3px/);
  assert.match(html,/@media\(max-width:360px\)/);
});
