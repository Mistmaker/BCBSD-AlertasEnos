import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
test('reporte hidrológico solo en etiqueta desplegable de Situación cantonal',()=>{
  const situation=html.indexOf('<section id="cantonalPanel"');
  const dashboard=html.indexOf('<section class="card enos-dashboard"');
  const label=html.indexOf('id="hydroSituationReport"');
  assert.ok(situation>=0&&situation<label&&label<dashboard);
  assert.match(html.slice(situation,dashboard),/<details id="hydroSituationReport"[^>]*>[\s\S]*?<summary>🌊 REPORTE HIDROLÓGICO PROVINCIAL · HYDROVIEWER INAMHI<\/summary>/);
  for(const id of ['dashRiverSummary','dashRiverNames','dashRiverSource']){
    assert.equal(html.split('id="'+id+'"').length-1,1);
    assert.ok(html.indexOf('id="'+id+'"')<dashboard);
  }
  assert.equal(html.split('src="/hydro-panel.js"').length-1,1);
  assert.ok(html.indexOf('src="/hydro-panel.js"')<dashboard);
  assert.doesNotMatch(html.slice(dashboard),/dashRiverSummary|dashRiverNames|dashRiverSource|hydro-panel\.js|Reporte hidrológico provincial/);
});
