import test from 'node:test';
import assert from 'node:assert/strict';
import {checkUVForecast,uvForecastLevel} from '../src/uv-forecast.js';
import {FORECAST_SOURCE} from '../src/inamhi-forecast.js';
class KV{
 constructor(){this.map=new Map();}
 async get(k,mode){const v=this.map.get(k);return v==null?null:mode==='json'?JSON.parse(v):v;}
 async put(k,v){this.map.set(k,v);}
}
const now=new Date('2026-10-14T13:00:00Z');
const forecast=(uv=7,date='2026-10-14',checkedAt=now.toISOString())=>({
 date,location:'Santo Domingo',source:FORECAST_SOURCE,checkedAt,uv,
 periods:[{name:'Mañana',condition:'Nublado'}]});
const setup=()=>({env:{ALERTS:new KV()},sent:[]});
test('conserva la clasificación UV 7, 8 y 11 sin enviar alertas',()=>{
 for(const v of [null,undefined,true,'8',6.9,-1,26,Infinity,NaN])assert.equal(uvForecastLevel(v),null);
 assert.equal(uvForecastLevel(7).level,'alto');
 assert.equal(uvForecastLevel(8).level,'muy_alto');
 assert.equal(uvForecastLevel(11).level,'extremo');
});
test('índice alto se integra en reporte diario y no publica evento UV',async()=>{
 const c=setup();
 const result=await checkUVForecast(c.env,{now,forecast:forecast(7),publish:async raw=>{c.sent.push(raw);}});
 assert.equal(result.state,'integrado_en_pronostico_diario');
 assert.equal(result.uv,7);
 assert.equal(result.notificationsEnabled,false);
 assert.equal(result.delivery,null);
 assert.equal(c.sent.length,0);
});
test('consultas sucesivas y subida de categoría nunca generan alertas separadas',async()=>{
 const c=setup();
 for(const uv of [7,7,8,8,9,11,11]){
  const result=await checkUVForecast(c.env,{now,forecast:forecast(uv),publish:async raw=>{c.sent.push(raw);}});
  assert.equal(result.state,'integrado_en_pronostico_diario');
 }
 assert.equal(c.sent.length,0);
 assert.equal((await c.env.ALERTS.get('forecast:uv-status','json')).uv,11);
});
test('pendiente heredado no se reenvía',async()=>{
 const c=setup();
 await c.env.ALERTS.put('forecast:uv-day:2026-10-14',JSON.stringify({
  rank:3,pending:{eventKey:'uv-pronostico-2026-10-14-categoria-3',category:'pronostico_uv'}
 }));
 await checkUVForecast(c.env,{now,forecast:forecast(11),publish:async raw=>{c.sent.push(raw);}});
 assert.equal(c.sent.length,0);
});
test('fuente incompleta se informa sin inventar observaciones',async()=>{
 const c=setup();
 for(const f of [forecast(8,'2026-10-13'),forecast(8,'2026-10-15'),forecast(null),
  {...forecast(8),source:'https://example.com'},forecast(8,'2026-10-14','2026-10-14T12:00:00Z'),
  forecast(8,'2026-10-14','2026-10-14T13:01:00Z')]){
  const status=await checkUVForecast(c.env,{now,forecast:f,publish:async raw=>{c.sent.push(raw);}});
  assert.notEqual(status.state,'publicado');
 }
 assert.equal(c.sent.length,0);
});
