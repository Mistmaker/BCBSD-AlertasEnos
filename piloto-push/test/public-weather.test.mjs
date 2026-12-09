import test from 'node:test';
import assert from 'node:assert/strict';
import {PUBLIC_WEATHER_STATIONS as stations,normalizePublicStation} from '../src/public-weather-stations.js';
import {runPublicWeatherMonitor,publicWeatherStatus} from '../src/public-weather-monitor.js';
import {validateIncident} from '../src/validate-incident.js';
import {telegramMessage} from '../src/telegram-channel.js';
class KV{map=new Map();async get(k,type){const v=this.map.get(k);return type==='json'&&v?JSON.parse(v):v??null;}async put(k,v){this.map.set(k,v);}}
const now=new Date('2026-10-15T14:00:00Z');
function payload(s,time=now,fields={}){return {data:[{macAddress:'not-for-public-api',settings:{secret:'not-for-public-api'},info:{name:s.name,slug:s.slug,coords:{coords:{lat:-0.23,lon:-79.19}}},lastData:{dateutc:+time,tempf:77,humidity:90,hourlyrainin:1,dailyrainin:0.3,windspeedmph:2,windgustmph:4,uv:1,solarradiation:120,...fields}}]};}
function reader(time=now,fields={}){return async url=>{const s=stations.find(s=>url.endsWith(s.slug));assert.ok(s);return payload(s,time,fields);};}
const accepted=async a=>({ok:true,alertId:a.eventKey,delivery:{acceptedByPushService:1,failed:0}});
test('convierte sólo números válidos, preserva precisión y no publica datos privados',()=>{
 const d=normalizePublicStation(payload(stations[0],now,{hourlyrainin:0.1}),stations[0],now);assert.equal(d.temperature,25);assert.equal(d.hourlyRain,2.54);assert.equal(d.dailyRain,7.619999999999999);assert.equal(d.windSpeed,3.218688);assert.equal(d.pressure,null);assert.equal(d.public,true);assert.equal(d.stale,false);assert.equal(d.macAddress,undefined);assert.equal(d.settings,undefined);
 const invalid=normalizePublicStation(payload(stations[0],now,{hourlyrainin:'0.5',humidity:101,tempf:null,uv:-1}),stations[0],now);assert.equal(invalid.hourlyRain,null);assert.equal(invalid.humidity,null);assert.equal(invalid.temperature,null);assert.equal(invalid.uv,null);
});
test('rechaza otra identidad, fecha futura y estructuras inválidas; reconoce lectura antigua',()=>{
 const s=stations[0];assert.equal(normalizePublicStation(payload(stations[1]),s,now),null);assert.equal(normalizePublicStation({data:[]},s,now),null);assert.equal(normalizePublicStation(payload(s,new Date(+now+6*60000)),s,now),null);assert.equal(normalizePublicStation(payload(s,new Date(+now-31*60000)),s,now).stale,true);
});
test('tres avisos individuales, fuente correcta, detalle meteorológico y Telegram; mismas lecturas no duplican',async()=>{
 const env={ALERTS:new KV()};let alerts=[];const publish=async a=>{assert.ok(validateIncident(a,+now));alerts.push(a);return accepted(a);};
 const first=await runPublicWeatherMonitor(env,{now,read:reader(),publish});assert.equal(first.stations.length,3);assert.equal(first.delivery.length,3);assert.equal(alerts.length,3);
 for(let i=0;i<3;i++){const a=alerts[i];assert.ok(a.title.includes(stations[i].name));assert.ok(a.eventKey.startsWith('publica-lluvia-public-'));assert.ok(a.source.includes(stations[i].slug));assert.ok(a.weatherSnapshot);assert.ok(telegramMessage(a).includes('Temperatura'));assert.ok(!a.source.includes('cbsd.gob.ec'));}
 assert.ok(alerts[2].location.includes('La Concordia'));
 await runPublicWeatherMonitor(env,{now:new Date(+now+5*60000),read:reader(),publish});assert.equal(alerts.length,3);
 assert.equal((await runPublicWeatherMonitor(env,{now:new Date(+now+6*60000),read:()=>{throw Error('No consultar antes de cinco minutos');},publish})).skipped,true);
 assert.equal(await env.ALERTS.get('native:state'),null);assert.equal(await env.ALERTS.get('availability:state'),null);
});
test('fallo de una fuente no bloquea las otras; fallos y recuperación tienen estado propio',async()=>{
 const env={ALERTS:new KV()},alerts=[];const publish=async a=>{alerts.push(a);return accepted(a);};
 for(let k=0;k<3;k++){
  const time=new Date(+now+k*300000);await runPublicWeatherMonitor(env,{now:time,read:async url=>{if(url.endsWith(stations[1].slug))throw Error('offline');return reader(time,{hourlyrainin:0})(url);},publish});
 }
 assert.equal(alerts.filter(a=>a.category==='monitoreo_inactivo').length,1);assert.ok(alerts[0].title.includes('Plan Piloto'));
 for(let k=3;k<5;k++){const time=new Date(+now+k*300000);await runPublicWeatherMonitor(env,{now:time,read:reader(time,{hourlyrainin:0}),publish});}
 assert.equal(alerts.filter(a=>a.category==='monitoreo_recuperado').length,1);
 const status=await publicWeatherStatus(env,new Date(+now+40*60000));assert.ok(status.stations.every(d=>d.stale));
});
test('lluvia diaria no activa lluvia; UV observado y viento tienen avisos independientes',async()=>{
 const env={ALERTS:new KV()},alerts=[];
 await runPublicWeatherMonitor(env,{now,read:reader(now,{hourlyrainin:0,dailyrainin:3,uv:8,windspeedmph:32}),publish:async a=>{assert.ok(validateIncident(a,+now));alerts.push(a);return accepted(a);}});
 assert.equal(alerts.filter(a=>a.category==='lluvia').length,0);assert.equal(alerts.filter(a=>a.category==='radiacion_uv').length,3);assert.equal(alerts.filter(a=>a.category==='viento').length,3);assert.ok(alerts.filter(a=>a.category==='radiacion_uv').every(a=>a.body.includes('no pronóstico')));
});
test('sin lectura fresca o lluvia ausente nunca fabrica un aviso de lluvia',async()=>{
 const env={ALERTS:new KV()},alerts=[];await runPublicWeatherMonitor(env,{now,read:reader(new Date(+now-31*60000)),publish:async a=>{alerts.push(a);return accepted(a);}});assert.equal(alerts.length,0);
 const time=new Date(+now+300000);await runPublicWeatherMonitor(env,{now:time,read:reader(time,{hourlyrainin:null}),publish:async a=>{alerts.push(a);return accepted(a);}});assert.equal(alerts.length,0);
});

test('entrega parcial reintenta la misma identidad y actualización exige aumento real',async()=>{
 const env={ALERTS:new KV()},events=[];let attempt=0;
 const read=async url=>url.endsWith(stations[0].slug)?payload(stations[0],now):{data:[]};
 await runPublicWeatherMonitor(env,{now,read,publish:async a=>{events.push(a.eventKey);return {ok:true,delivery:{acceptedByPushService:1,failed:1}};}});
 await runPublicWeatherMonitor(env,{now:new Date(+now+300000),read,publish:async a=>{events.push(a.eventKey);return accepted(a);}});
 assert.equal(events.length,2);assert.equal(events[0],events[1]);
 // 1,0 -> 1,1 pulgadas/h equivale a 25,4 -> 27,94 mm/h: sigue Fuerte.
 // No enviar variaciones internas de una categoría.
 const newer=new Date(+now+600000);
 await runPublicWeatherMonitor(env,{now:newer,read:async url=>url.endsWith(stations[0].slug)?payload(stations[0],newer,{hourlyrainin:1.1}):{data:[]},
  publish:async a=>{if(a.category==='lluvia')attempt++;return accepted(a);}});
 assert.equal(attempt,0,'no notificar subida dentro de Fuerte');
 // Sólo el cruce real a Muy fuerte (42 mm/h) origina un nuevo aviso.
 const higher=new Date(+now+900000);
 await runPublicWeatherMonitor(env,{now:higher,read:async url=>url.endsWith(stations[0].slug)?payload(stations[0],higher,{hourlyrainin:42/25.4}):{data:[]},
  publish:async a=>{if(a.category==='lluvia'){attempt++;assert.ok(a.eventKey.includes('-categoria-4'));}return accepted(a);}});
 assert.equal(attempt,1,'avisar únicamente el ascenso a Muy fuerte');
});

test('tras una interrupción prolongada recupera avisos sin inventar el inicio anterior',async()=>{
 const env={ALERTS:new KV()},alerts=[];const publish=async a=>{alerts.push(a);return accepted(a);};
 await runPublicWeatherMonitor(env,{now,read:reader(now),publish});const later=new Date(+now+60*60000);
 await runPublicWeatherMonitor(env,{now:later,read:reader(later),publish});assert.equal(alerts.length,6);assert.notEqual(alerts[0].eventKey,alerts[3].eventKey);assert.ok(alerts[3].body.includes('inicio exacto no determinado'));
});

test('estaciones públicas: ráfagas altas con velocidad baja o ausente no activan viento',async()=>{
 for(const speed of [2,null]){
  const env={ALERTS:new KV()},alerts=[];
  await runPublicWeatherMonitor(env,{now,read:reader(now,{hourlyrainin:0,uv:0,windspeedmph:speed,windgustmph:100}),publish:async a=>{alerts.push(a);return accepted(a);}});
  assert.equal(alerts.filter(a=>a.category==='viento').length,0);
 }
});

test('filtro >=20 compartido por tres complementarias, sin perder lecturas',async()=>{
 const env={ALERTS:new KV()},alerts=[];const publish=async a=>{alerts.push(a);return accepted(a);};
 await runPublicWeatherMonitor(env,{now,read:reader(now,{hourlyrainin:19.999/25.4,dailyrainin:8}),publish});assert.equal(alerts.length,0);
 const low=await publicWeatherStatus(env,now);assert.equal(low.stations.length,3);assert.ok(low.stations.every(s=>s.hourlyRain===19.999));
 const later=new Date(+now+300000);await runPublicWeatherMonitor(env,{now:later,read:reader(later,{hourlyrainin:20/25.4,dailyrainin:8}),publish});
 assert.equal(alerts.filter(a=>a.category==='lluvia').length,3);assert.equal(new Set(alerts.map(a=>a.location)).size,3);
});

