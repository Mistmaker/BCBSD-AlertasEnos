import test from 'node:test';
import assert from 'node:assert/strict';
import {FIELD_REPORTS,fieldReportsForSituation,fieldReportText} from '../src/field-reports.js';
import {buildDetailedSituation} from '../src/situation-detailed.js';
const sample={id:'prueba',title:'REPORTE INICIAL · INCENDIO ESTRUCTURAL · PRUEBA',
 eventAt:'2026-10-13T22:10:00-05:00',receivedAt:'2026-10-14T11:48:16-05:00',location:'Sector de prueba',
 background:'Por razones desconocidas, se suscitó un incendio.',situation:'El estado posterior requiere actualización.',
 impacts:'1 familia afectada; EN EVALUACIÓN.',response:'SNGR coordinó con UGR.',source:'Reporte facilitado por el administrador; sin documento original adjunto.'};
test('el incendio fue retirado; el deslizamiento de Alluriquín figura en Novedades y caduca a las 72 h',()=>{
 assert.ok(!FIELD_REPORTS.some(r=>/9 de Diciembre/.test(r.title)));
 const now=new Date('2026-10-21T02:00:00Z');
 const report=buildDetailedSituation({now,fieldReports:fieldReportsForSituation(now)});
 assert.match(report.novedades,/REPORTES DE CAMPO/);
 assert.match(report.novedades,/DESLIZAMIENTO EN ALLURIQUÍN/);
 assert.match(report.novedades,/madrugada del 19 oct 2026/);
 assert.doesNotMatch(report.novedades,/incendio/i);
 assert.ok(fieldReportsForSituation(new Date('2026-10-22T05:01:00Z')).every(x=>!/ALLURIQUÍN/.test(x.title)));
});
test('un reporte de campo se muestra tras recibirse y caduca a las 72 h del evento',()=>{
 assert.equal(fieldReportsForSituation(new Date('2026-10-14T15:00:00Z'),[sample]).length,0);
 assert.equal(fieldReportsForSituation(new Date('2026-10-14T17:00:00Z'),[sample]).length,1);
 assert.equal(fieldReportsForSituation(new Date('2026-10-17T04:00:00Z'),[sample]).length,0);
 const text=fieldReportText([sample]);
 for(const expected of ['13/10/26','22:10','EN EVALUACIÓN','razones desconocidas','SNGR','UGR'])assert.ok(text.includes(expected),expected);
});
test('noticias descubiertas automáticamente caducan a las 48 h; documentos curados siguen su propia vigencia',()=>{
 const now=new Date('2026-10-19T17:00:00Z');
 const old={title:'Socavón antiguo',description:'x',location:'Santo Domingo',status:'publicada',publishedAt:'2026-10-16T17:46:00Z',basis:'publicación descubierta y consultada automáticamente',certainty:'',source:'https://example.org'};
 const fresh={...old,title:'Novedad reciente',publishedAt:'2026-10-19T12:00:00Z'};
 const curated={...old,title:'Cierre hasta nuevo aviso',publishedAt:'2026-10-12T12:00:00Z',basis:'documentado; no revalidado en vivo'};
 const r=buildDetailedSituation({now,roadWarnings:[old,fresh,curated]});
 assert.doesNotMatch(r.novedades,/Socavón antiguo/);
 assert.match(r.novedades,/Novedad reciente/);
 assert.match(r.novedades,/Cierre hasta nuevo aviso/);
});
import {roadReportsForSituation} from '../src/road-evidence.js';
test('tarjetas viales: la noticia del socavón del 16/10 ya no se entrega el 19/10',()=>{
 const now=new Date('2026-10-19T17:00:00Z');
 const live={checkedAt:now.toISOString(),reports:[
  {id:'socavon-ierac-53',revision:'reporte_publicado-1',title:'Socavón IERAC 53',description:'x',source:'https://eldiario.ec/x',publishedAt:'2026-10-16T17:46:00Z'},
  {id:'novedad-hoy',title:'Novedad de hoy',description:'y',source:'https://eldiario.ec/y',publishedAt:'2026-10-19T14:00:00Z'}]};
 const ids=roadReportsForSituation(live,now).map(r=>r.id);
 assert.ok(!ids.includes('socavon-ierac-53'));assert.ok(ids.includes('novedad-hoy'));
});
test('vendaval en Luz de América (21/10) figura en Novedades con afectados, respuesta y fuente; caduca a las 72 h',()=>{
 const now=new Date('2026-10-21T17:50:00Z');
 const r=buildDetailedSituation({now,fieldReports:fieldReportsForSituation(now)});
 for(const t of ['VENDAVAL','Luz de América','escuela 13 de Abril','desprendimiento del techo','EN ATENCIÓN','Cuerpo de Bomberos','ECU 911'])
  assert.ok(r.novedades.includes(t),t);
 assert.ok(fieldReportsForSituation(new Date('2026-10-24T17:11:00Z')).every(x=>!/VENDAVAL/.test(x.title)));
});
