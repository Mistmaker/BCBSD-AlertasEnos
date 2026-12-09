import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeLatestRoadReports} from '../src/road-discovery.js';
import {buildDetailedSituation} from '../src/situation-detailed.js';

const NOW=new Date('2026-10-21T02:10:00Z');
const head='Santo Domingo: agentes de tránsito se metieron al socavón para rescatar a un motociclista';
const article={id:'territorial-seguridad-santo-domingo-agentes-de-transito-se-metieron-al-socavon',
 kind:'reporte_publicado',phase:'reporte_publicado',revision:'reporte_publicado-1',
 title:'⚠️ '+head,location:'Cantón Santo Domingo; ubicación según publicación',
 status:'novedad territorial publicada; consecuencias y estado actual pendientes de comprobación',
 description:'Un motociclista cayó en el enorme socavón de la avenida Esmeraldas. Agentes de tránsito lo rescataron.',
 source:'https://www.eldiario.ec/seguridad/santo-domingo-agentes-19102026/',
 publishedAt:'2026-10-19T21:39:00.000Z',certainty:'Reporte público fechado.',
 basis:'publicación descubierta y consultada automáticamente',expiresAt:'2026-10-22T21:39:00.000Z'};
const rss={...article,id:'territorial-santo-domingo-agentes-de-transito-se-metieron-al-socavon-para-rescatar',
 title:'⚠️ NOVEDAD PUBLICADA · '+head,
 description:'El Diario Ecuador publicó: '+head+'. Se dispone del titular y fecha del canal público; no del contenido completo.',
 source:'https://news.google.com/rss/articles/CBMiabc',
 basis:'titular público descubierto automáticamente; contenido original no recuperado'};
const esmeraldas={...article,id:'esmeraldas-socavon-20261009',title:'🚧 AVENIDA ESMERALDAS · ACTUALIZACIÓN VIAL',
 description:'El socavón reduce las ventas de los comercios.',source:'https://eldiario.ec/centro/negocios-20102026/',
 publishedAt:'2026-10-20T19:51:00.000Z'};

test('la misma noticia por portal y por Google News se publica una sola vez, con el contenido completo',()=>{
 for(const order of [[article,rss],[rss,article]]){
  const merged=mergeLatestRoadReports([order,[esmeraldas]],NOW);
  assert.equal(merged.length,2);
  const territorial=merged.filter(r=>r.id.startsWith('territorial-'));
  assert.equal(territorial.length,1);
  assert.match(territorial[0].source,/eldiario\.ec/);
  assert.doesNotMatch(territorial[0].title,/NOVEDAD PUBLICADA/);
 }
});

test('si solo existe el titular RSS, se conserva',()=>{
 const merged=mergeLatestRoadReports([[rss]],NOW);
 assert.equal(merged.length,1);
 assert.match(merged[0].source,/news\.google\.com/);
});

test('noticias distintas no se agrupan',()=>{
 const other={...article,id:'territorial-otra',title:'🌊 Inundación en la vía a Quinindé',source:'https://eldiario.ec/otra/'};
 assert.equal(mergeLatestRoadReports([[article,other]],NOW).length,2);
});

test('Novedades ofrece un resumen breve para no repetir el detalle de las tarjetas',()=>{
 const report=buildDetailedSituation({now:NOW,roadWarnings:mergeLatestRoadReports([[article,rss,esmeraldas]],NOW)});
 assert.match(report.novedadesResumen,/2 novedades/);
 assert.doesNotMatch(report.novedadesResumen,/motociclista|Fuente: https/);
 assert.match(report.novedades,/motociclista/);
 assert.equal((report.novedades.match(/agentes de tránsito se metieron/g)||[]).length,1);
});
