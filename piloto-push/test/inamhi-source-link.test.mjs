import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const PDF='https://www.inamhi.gob.ec/pronostico/PronosticoEcuador.pdf';
const MAP='https://servicios.inamhi.gob.ec/pronostico/';
test('enlace oficial INAMHI existe en Fuentes sin alterar las otras secciones',async()=>{
 const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
 assert.match(html,/<div class="enos-sec" data-section="fuentes">/);
 assert.ok(html.includes('href="'+MAP+'"'));
 assert.ok(html.includes('🔗 FUENTES Y CONSULTAS OFICIALES'));
 assert.ok(html.includes('href="'+MAP+'" target="_blank" rel="noopener noreferrer"'));
});
test('detalle del pronóstico ofrece fuente INAMHI clicable, no para otras amenazas',async()=>{
 const js=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 assert.ok(js.includes('["actualizacion_pronostico","pronostico_diario"].includes(item.category)'));
 assert.ok(js.includes('link.href="'+MAP+'"'));
 assert.ok(js.includes('el("alertSource").replaceChildren(link)'));
});
