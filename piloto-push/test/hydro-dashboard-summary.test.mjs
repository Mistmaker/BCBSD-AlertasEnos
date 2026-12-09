import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {summarizeHydroDashboard,LEVELS} from '../public/hydro-dashboard-model.js';

const make=(level,coverage=1,extra={})=>({level,coverage,flashFlood:false,...extra});
test('gráfico usa exclusivamente los sectores de un reporte, sin cantidades fijas ni ríos inventados',()=>{
 const sectors=[...Array.from({length:12},()=>make(0)),...Array.from({length:3},()=>make(1)),make(2),make(3)];
 const summary=summarizeHydroDashboard({sectors,rivers:Array.from({length:300},()=>({river:'Ejemplo'}))});
 assert.equal(summary.total,17);
 assert.equal(summary.assessed,17);
 assert.deepEqual(summary.levels.map(x=>x.count),[12,3,1,1]);
 assert.equal(summary.levels.reduce((n,x)=>n+x.count,0),17);
 assert.ok(summary.levels.every(x=>x.percent>=0&&x.percent<=100));
 assert.equal(LEVELS.length,4);
});
test('el gráfico cuenta el nivel publicado de cada sector, sin recalificar por cobertura',()=>{
 const result=summarizeHydroDashboard({sectors:[make(0,0),make(0,1),make(2,0,{flashFlood:true}),make(1,0)]});
 assert.deepEqual(result.levels.map(x=>x.count),[2,1,1,0]);
 assert.equal(result.assessed,4);
 assert.equal(result.unassessed,0);
 assert.equal(summarizeHydroDashboard({sectors:[make(0,0)]}).assessed,1);
});
test('modelo rechaza datos incompletos y categorías fuera de escala',()=>{
 assert.equal(summarizeHydroDashboard({sectors:[]}),null);
 assert.equal(summarizeHydroDashboard({sectors:[make(9)]}),null);
 assert.equal(summarizeHydroDashboard(null),null);
});
test('panel se ubica DESPUÉS del histórico y ANTES del pie del dashboard',()=>{
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 const h=html.indexOf('id="dashMonthlyChart"');
 const chart=html.indexOf('id="hydroDashboardCard"');
 const footer=html.indexOf('id="dashStatus"');
 const closing=html.indexOf('</section>\n</section>\n<section id="healthPanel"',chart);
 assert.ok(h>0&&h<chart&&chart<footer&&footer<closing);
 for(const id of ['hydroDashRing','hydroDashCount','hydroDashLevels','hydroDashAge','hydroDashMore'])assert.equal(html.split('id="'+id+'"').length-1,1);
 assert.equal(html.split('src="/hydro-dashboard.js"').length-1,1);
 assert.match(html,/REPORTE HIDROLÓGICO PROVINCIAL · HYDROVIEWER INAMHI/);
 assert.doesNotMatch(html.slice(chart,footer),/12 ríos|18 ríos|4 ríos|2 ríos/);
 const js=readFileSync(new URL('../public/hydro-dashboard.js',import.meta.url),'utf8');
 const client=readFileSync(new URL('../public/hydro-report-client.js',import.meta.url),'utf8');
 assert.match(client,/\/api\/inamhi\/hydro-report/);
 assert.doesNotMatch(js,/fetch\(['"]https:\/\//);
});
