import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {wazeNotice,wazeRemovalNotice} from "../src/waze-monitor.js";
import {validateIncident} from "../src/validate-incident.js";

const html=readFileSync(fileURLToPath(new URL("../public/index.html",import.meta.url)),"utf8");
const app=readFileSync(fileURLToPath(new URL("../public/app.js",import.meta.url)),"utf8");
const example={id:"7f8e4ec8-e05a-4ed0-a702-f651a3891293",lat:-0.253,lon:-79.175,
  street:"Av. Quevedo",city:"Santo Domingo",category:"inundacion",
  reportedAt:new Date(Date.now()-60_000).toISOString()};

test("Nueva pestaña Mapa y mapa Waze oficial sin mezclar proveedor cartográfico",()=>{
  for(const id of ["tabMap","mapPanel","wazeMapFrame","openWazeMap","wazeMapStatus"]){
    assert.match(html,new RegExp('id="'+id+'"'));
  }
  assert.match(html,/🗺️ Mapa/);
  assert.match(app,/https:\/\/embed\.waze\.com\/es\/iframe\?/);
  assert.match(app,/https:\/\/www\.waze\.com\/ul/);
  assert.match(app,/pin:"1"/);
  assert.doesNotMatch(html,/maplibre-gl|leaflet\.js/);
});

test("Seis pestañas y mapa diferido compatible con el acceso inicial y con iPhone",()=>{
  assert.match(app,/initialTab = \["cantonal","map","guide","health","settings"\]/);
  assert.match(app,/\{name:"map",tab:"tabMap",panel:"mapPanel"\}/);
  assert.match(app,/if\(selected==="map"\)renderWazeMap\(\)/);
  assert.match(app,/if\s*\(view === "cantonal"\)/);
  assert.match(app,/else if\(view === "map"\)/);
  assert.match(app,/el\("showWazeAlertOnMap"\)\.addEventListener/);
  assert.match(app,/el\("tabMap"\)\.addEventListener/);
  assert.match(html,/id="wazeAlertMapAction" hidden/);
  assert.match(html,/\.tabs #tabHealth,\.tabs #tabSettings\{grid-column:span 2\}/);
});

test("El lector Waze conserva coordenadas del lugar real, sin inventarlas",()=>{
  const aviso=wazeNotice(example);
  assert.deepEqual(aviso.wazePoint,{lat:-0.253,lon:-79.175});
  const retiro=wazeRemovalNotice(example,new Date());
  assert.deepEqual(retiro.wazePoint,{lat:-0.253,lon:-79.175});
  assert.match(retiro.body,/NO confirma que la vía esté habilitada/);
});
test("Los metadatos cartográficos adicionales no afectan la validación existente",()=>{
  const raw=wazeNotice(example);
  const validated=validateIncident(raw);
  assert.equal(validated.category,"otro_incidente");
  assert.equal(validated.level,"incidente");
  assert.equal(validated.source,"Waze App · Waze for Cities");
});
