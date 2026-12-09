import test from 'node:test';
import assert from 'node:assert/strict';
import {ecuadorDate} from '../src/inamhi-forecast.js';
import {saveForecastGraphic,forecastGraphicState,isVerifiedPng} from '../src/forecast-graphic.js';
const now=new Date('2026-10-17T15:05:00Z');
const date=ecuadorDate(now);
class KV{
 data=new Map();
 async get(key,type){const v=this.data.get(key);return v==null?null:type==='json'?JSON.parse(v):v;}
 async put(key,v){this.data.set(key,v);}
}
function makePng(){
 const b=new Uint8Array(2000);
 b.set([137,80,78,71,13,10,26,10]);
 const view=new DataView(b.buffer);view.setUint32(16,900);view.setUint32(20,245);
 return b;
}
test('no se acepta una imagen falsa, demasiado pequeña o fecha antigua',async()=>{
 const env={ALERTS:new KV()};
 assert.equal(isVerifiedPng(new Uint8Array(25)),false);
 assert.equal((await saveForecastGraphic(env,{date:'2026-10-15',source:'map',bytes:makePng(),now})).ok,false);
 assert.equal((await saveForecastGraphic(env,{date,source:'no-oficial',bytes:makePng(),now})).ok,false);
 assert.equal(env.ALERTS.data.size,0);
});
test('PNG del día permanece accesible y distingue mapa de PDF, con prioridad por fuente',async()=>{
 const env={ALERTS:new KV()},png=makePng();
 assert.equal((await saveForecastGraphic(env,{date,source:'pdf',bytes:png,now})).stored,true);
 assert.ok((await env.ALERTS.get('forecast:graphic:'+date)) instanceof ArrayBuffer);
 assert.equal((await forecastGraphicState(env,{date,now})).available,true);
 assert.equal((await forecastGraphicState(env,{date:'2026-10-16',now})).available,false);
 assert.equal((await saveForecastGraphic(env,{date,source:'map',bytes:png,now})).stored,true);
 const state=await forecastGraphicState(env,{date,now});
 assert.equal(state.meta.source,'map');
 assert.equal((await saveForecastGraphic(env,{date,source:'pdf',bytes:png,now})).duplicate,true);
 assert.equal((await forecastGraphicState(env,{date,now})).meta.source,'map');
});
test('la aplicación INAMHI muestra solo texto y nunca solicita gráficos',async()=>{
 const {readFile}=await import('node:fs/promises');
 const app=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
 const worker=await readFile(new URL('../src/worker.js',import.meta.url),'utf8');
 const daily=await readFile(new URL('../src/forecast-daily.js',import.meta.url),'utf8');
 assert.ok(app.includes('Pronóstico INAMHI por franjas'));
 assert.ok(app.includes("item.category==='pronostico_diario'&&item.dailyForecast"));
 assert.ok(app.includes('dailyForecastTemplate(item.dailyForecast)'));
 assert.ok(html.includes('PRONÓSTICO INAMHI · TEXTO OFICIAL'));
 assert.ok(!html.includes('id="enosForecastGraphic"'));
 assert.ok(!app.includes('/api/forecast-graphic?date='));
 assert.ok(!app.includes('/api/forecast-graphic/status'));
 assert.ok(!worker.includes('requestGraphicCapture('));
 assert.ok(worker.includes("mode:'desactivado_inamhi_solo_texto'"));
 assert.ok(!worker.includes('configured:!!env.GH_DISPATCH_TOKEN'));
 assert.ok(!daily.includes('pendiente_imagen'));
});
