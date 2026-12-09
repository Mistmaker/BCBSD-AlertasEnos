import test from 'node:test';
import assert from 'node:assert/strict';
import {WIND_RULES,WIND_BANDS,parseWind,nextWind,windRank} from '../src/wind-monitor.js';
import {runNativeMonitor} from '../src/native-monitor.js';
import {validateIncident} from '../src/validate-incident.js';
import {telegramMessage,queueTelegram} from '../src/telegram-channel.js';
const origin=Date.parse('2026-10-14T23:00:00Z'),now=m=>new Date(origin+m*60000);
const device=(speed=20,gust=25,m=0,extra={})=>({id:'ambient-6',name:'Estación X-6 Alluriquín',location:'Alluriquín',stale:false,
 windSpeed:speed,windGust:gust,observedAt:now(m).toISOString(),...extra});
function decision(r,speed,gust,m=0){const x=parseWind(device(speed,gust,m),now(m));const c=x&&nextWind(r,x);
 if(c){assert.ok(validateIncident(c.alert,now(m).getTime()));r.notifiedRank=c.rank;}return c?.alert;}
test('50 inclusive: solo primera entrada y nuevos niveles, sin recordatorios ni avisos por ráfagas',()=>{
 const r={};
 for(const [minute,speed,expected] of [[0,38.999,false],[1,39,false],[2,49.999,false],
  [3,50,true],[4,61.999,false],[5,40,false],[6,50,false],[7,62,true],
  [8,74.999,false],[9,75,true],[10,88.999,false],[11,89,true],
  [12,102.999,false],[13,103,true],[14,117.999,false],[15,118,true],[16,130,false]])
  assert.equal(!!decision(r,speed,200,minute),expected,'velocidad '+speed);
 for(let minute=17;minute<140;minute++)assert.equal(decision(r,130,250,minute),undefined);
});
test('migración desde umbrales anteriores conserva categoría ya notificada y no repite al desplegar',()=>{
 for(const basis of ['speed-ge39-v1','speed-ge20-v1','speed-gt20-v1']){
  const r={basis,active:true,notifiedRank:4,cycle:7,lastObserved:now(0).toISOString()};
  assert.equal(decision(r,50,200,1),undefined);assert.equal(r.cycle,7);
  assert.equal(decision(r,39,200,2),undefined);assert.equal(decision(r,50,200,3),undefined);
  assert.ok(decision(r,62,200,4));assert.equal(r.cycle,7);
 }
});
test('umbral desde 50 inclusive y rangos sin redondear datos',()=>{
 assert.equal(WIND_RULES.thresholdKmh,50);assert.equal(windRank(49.999),0);assert.equal(windRank(39),0);assert.equal(windRank(50),4);
 assert.deepEqual(WIND_BANDS.map(x=>windRank(x.min===20?20.001:x.min)),[0,0,0,4,5,6,7,8,9]);
 assert.equal(windRank(28.999),0);assert.equal(windRank(29),0);assert.equal(windRank(102.999),7);assert.equal(windRank(103),8);
});
test('cinco estaciones permitidas; rechaza móvil, campos inválidos, lecturas antiguas y futuras',()=>{
 for(const id of ['ambient-1','ambient-2','ambient-3','ambient-5','ambient-6'])assert.ok(parseWind(device(20,25,0,{id}),now(0)));
 for(const d of [device(20,25,0,{id:'ambient-4'}),device(20,25,0,{stale:true}),device(20,25,0,{name:''}),
  device('20','25'),device(null,null),device(-1,-2),device(401,Infinity),device(20,25,0,{observedAt:'2026-10-14T23:00:00'})])assert.equal(parseWind(d,now(0)),null);
 assert.equal(parseWind(device(),now(31)),null);assert.equal(parseWind(device(20,25,6),now(0)),null);
});
test('sólo velocidad desde 50 activa y clasifica; ráfagas no generan ni elevan avisos',()=>{
 for(const speed of [0,3,20,29,39,49.999,null])assert.equal(decision({},speed,118),undefined);
 const wind=decision({},50,118);assert.match(wind.title,/🟠🌬️ AVISO DE VIENTO/);
 assert.match(wind.body,/50,0 km\/h/);assert.match(wind.body,/Ráfaga \(informativa\): 118,0 km\/h/);assert.equal(wind.level,'viento_precaucion');
 assert.ok(decision({},50,null));
 const r={};assert.ok(decision(r,50,25));assert.equal(decision(r,50,118,1),undefined);
});
test('no repite al mismo rango; avisa escaladas y rearma tras tres lecturas bajas nuevas',()=>{
 const r={};assert.ok(decision(r,50,20));assert.equal(decision(r,50.1,21,1),undefined);
 const high=decision(r,62,118,2);assert.ok(high);assert.equal(high.level,'viento_peligro');
 assert.equal(decision(r,39,118,3),undefined);
 for(let i=4;i<7;i++)assert.equal(decision(r,5,10,i),undefined);
 const again=decision(r,50,20,7);assert.ok(again);assert.notEqual(again.eventKey,high.eventKey);
});
test('no rearma con marcas repetidas ni lecturas fuera de orden; no exige ráfaga',()=>{
 const r={};decision(r,50,20);
 decision(r,0,0,1);decision(r,0,0,1);decision(r,0,0,1);assert.equal(r.active,true);
 decision(r,0,null,2);assert.equal(r.active,true);decision(r,0,null,3);assert.equal(r.active,false);
 assert.equal(decision(r,118,118,0),undefined);
});
test('todos los rangos incluyen detalle, recomendación y efectos condicionales; datos válidos para Telegram',()=>{
 for(const b of WIND_BANDS.filter(b=>b.min>=50)){const a=decision({},b.min===20?20.1:b.min,118);assert.ok(a);
  assert.match(a.body,/18:00.*hora de Ecuador/);assert.ok(a.recommendation);assert.match(a.body,/Pueden|Puede|riesgo|no confirma/);
  const message=telegramMessage({...a,id:'wind'});assert.ok(message.includes(a.title));assert.ok(message.includes(a.body));
  assert.match(message,/Detalle: https:/);assert.ok(message.includes(a.recommendation));
 }
});
class KV{data=new Map();async get(k,type){const v=this.data.get(k);return v==null?null:type==='json'?JSON.parse(v):v;}async put(k,v){this.data.set(k,v);}}
const ids=['ambient-1','ambient-2','ambient-3','ambient-5','ambient-6'];
function cycle(env,minute,extras={},publish,reportOnly=false){const time=now(minute);
 return runNativeMonitor(env,{now:time,reportOnly,fetchJson:async url=>url.includes('weather.php')?
  {devices:ids.map(id=>device(0,0,minute,{id,name:'Estación '+id,hourlyRain:0,...extras}))}:
  {status:'success',locid:url.endsWith('101')?101:102,timestamp:'14-Oct-2026 '+new Date(time.getTime()-5*3600000).toISOString().slice(11,19),variables:{'NIVEL DE AGUA':{value:1}}},
  publish:publish|| (async()=>({delivery:{acceptedByPushService:1,failed:0}}))});}
test('integración: cinco avisos independientes y estado persistido sin duplicar; lluvia ausente no bloquea viento',async()=>{
 const env={ALERTS:new KV()},sent=[];const publish=async a=>{sent.push(a);return {delivery:{acceptedByPushService:1,failed:0}};};
 await cycle(env,0,{windSpeed:50,windGust:118,hourlyRain:null},publish);assert.equal(sent.length,5);
 assert.ok(sent.every(a=>a.category==='viento'));assert.equal(new Set(sent.map(a=>a.eventKey)).size,5);
 await cycle(env,1,{windSpeed:50,windGust:28,hourlyRain:0},publish);assert.equal(sent.length,5);
 const d=await env.ALERTS.get('native:wind-diagnostics','json');assert.equal(d.stations.length,5);assert.equal(d.rules.thresholdKmh,50);
});
test('integración: reintenta misma identidad tras entrega parcial y reporte solo no consume episodios',async()=>{
 const env={ALERTS:new KV()},calls=[];let failed=1;
 const publish=async a=>{calls.push(a);return {delivery:{acceptedByPushService:1,failed}};};
 await cycle(env,0,{windSpeed:50},publish);assert.equal(calls.length,5);
 failed=0;await cycle(env,1,{windSpeed:50},publish);assert.equal(calls.length,10);
 assert.equal(calls[0].eventKey,calls[5].eventKey);await cycle(env,2,{windSpeed:50},publish);assert.equal(calls.length,10);
 const fresh={ALERTS:new KV()};await cycle(fresh,0,{windSpeed:50},publish,true);
 assert.equal(await fresh.ALERTS.get('native:state'),null);assert.equal(await fresh.ALERTS.get('native:wind-diagnostics'),null);
});
test('Telegram: viento usa caducidad instrumental de 30 minutos y conserva destinatarios',async()=>{
 const env={ALERTS:new KV(),TELEGRAM_ENABLED:'true',TELEGRAM_BOT_TOKEN:'123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ',TELEGRAM_CHAT_IDS:'123,-456'};
 const a={...decision({},50,118),id:'wind'};await queueTelegram(env,a,origin);
 assert.equal(env.ALERTS.data.size,2);const job=JSON.parse(env.ALERTS.data.values().next().value);assert.equal(job.expiresAt,origin+30*60000);
});

test('estado previo basado en ráfagas no bloquea la nueva velocidad',()=>{
 const r={active:true,notifiedRank:9,cycle:2,lastObserved:now(0).toISOString()};
 const a=decision(r,50,118,1);assert.ok(a);assert.match(a.eventKey,/velocidad-v2/);assert.equal(a.level,'viento_precaucion');
});
test('integración: velocidad menor de 50 y ráfagas altas no publican viento',async()=>{
 const env={ALERTS:new KV()},sent=[];const publish=async a=>{sent.push(a);return {delivery:{acceptedByPushService:1,failed:0}};};
 await cycle(env,0,{windSpeed:49.99,windGust:118},publish);assert.equal(sent.filter(a=>a.category==='viento').length,0);
 await cycle(env,1,{windSpeed:null,windGust:118},publish);assert.equal(sent.filter(a=>a.category==='viento').length,0);
 await cycle(env,2,{windSpeed:50,windGust:118},publish);assert.equal(sent.filter(a=>a.category==='viento').length,5);
});

test('cambio a umbral inclusivo conserva avisos ya entregados por velocidad',()=>{
 const r={basis:'speed-gt20-v1',active:true,notifiedRank:3,cycle:2,lastObserved:now(0).toISOString()};
 assert.equal(decision(r,39,118,1),undefined);assert.ok(decision(r,50,118,2));
});

test('avisos incluyen la categoría de la lámina según velocidad, también en Telegram',()=>{
 const names=["Brisa suave","Brisa fresca","Brisa moderada","Brisa fuerte","Viento fuerte","Viento muy fuerte","Vendaval","Viento de tormenta","Vientos de huracán"];
 for(let i=0;i<WIND_BANDS.length;i++){
  if(WIND_BANDS[i].min<50){assert.equal(decision({},WIND_BANDS[i].min,118),undefined);continue;}
  const a=decision({},WIND_BANDS[i].min,118);
  assert.equal(WIND_BANDS[i].name,names[i]);
  assert.ok(a.title.includes(names[i].toLocaleUpperCase('es')));
  assert.ok(a.body.includes('Clasificación: '+names[i]));
  assert.ok(telegramMessage({...a,id:'wind-named'}).includes(names[i]));
  assert.ok(validateIncident(a,now(0).getTime()));
 }
 assert.equal(decision({},19.9,118),undefined);
});

