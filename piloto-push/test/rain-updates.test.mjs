import test from 'node:test';
import assert from 'node:assert/strict';
import {runNativeMonitor,rainRank} from '../src/native-monitor.js';
import {validateIncident} from '../src/validate-incident.js';
const origin=Date.parse('2026-10-15T05:00:00Z'),ids=['ambient-1','ambient-2','ambient-3','ambient-5','ambient-6'];
class KV{data=new Map();async get(k,t){const v=this.data.get(k);return v==null?null:t==='json'?JSON.parse(v):v;}async put(k,v){this.data.set(k,v);}}
function harness(){const env={ALERTS:new KV()},sent=[];
 const cycle=async(min,values,extra={})=>{const now=new Date(origin+min*60000);
  return runNativeMonitor(env,{now,fetchJson:async u=>u.includes('weather.php')?{devices:ids.map((id,i)=>({id,name:'Estación '+id,location:'Santo Domingo',stale:false,hourlyRain:values[i]||0,
   dailyRain:50,observedAt:now.toISOString(),...extra}))}:{status:'success',locid:u.endsWith('101')?101:102,timestamp:'15-Oct-2026 '+new Date(now.getTime()-5*3600000).toISOString().slice(11,19),variables:{'NIVEL DE AGUA':{value:1}}},
   publish:async a=>{assert.ok(validateIncident(a,now.getTime()),a.title);sent.push(a);return {delivery:{acceptedByPushService:1,failed:0}};}});};
 return {env,sent,cycle};}
test('lecturas inferiores a 20 permanecen visibles; 20 exactos generan el primer aviso',async()=>{
 const h=harness();await h.cycle(0,[.3]);await h.cycle(1,[6]);await h.cycle(2,[10]);
 assert.equal(h.sent.length,0);const view=await h.env.ALERTS.get('native:weather-visual','json');assert.equal(view.stations[0].hourlyRainMm,10);
 await h.cycle(3,[19.999]);assert.equal(h.sent.length,0);
 await h.cycle(4,[20]);assert.equal(h.sent.length,1);assert.match(h.sent[0].body,/20,0 mm en la última hora/);assert.match(h.sent[0].title,/desde 00:00/);assert.match(h.sent[0].observedAt,/05:04:00/);
});
test('cinco estaciones son independientes y solo avisan cuando suben de categoría',async()=>{
 const h=harness();await h.cycle(0,[20,20,20,20,20]);
 assert.equal(h.sent.length,5);
 await h.cycle(1,[20,24,20,20,20]);assert.equal(h.sent.length,5);
 await h.cycle(2,[20,42,20,20,20]);assert.equal(h.sent.length,6);
 assert.match(h.sent[5].title,/Santa Martha/);
});
test('variaciones de milímetros dentro de Fuerte no generan mensajes',async()=>{
 const h=harness();await h.cycle(0,[20]);
 for(const [m,v] of [[1,20.3],[2,21],[3,21.9],[4,22],[5,28],[16,41]])await h.cycle(m,[v]);
 assert.equal(h.sent.length,1);
 await h.cycle(17,[42]);assert.equal(h.sent.length,2);
});
test('bajada de Muy fuerte a Fuerte no notifica y rebote tampoco',async()=>{
 const h=harness();await h.cycle(0,[48]);assert.equal(h.sent.length,1);
 await h.cycle(1,[25]);await h.cycle(16,[25]);await h.cycle(17,[48]);
 assert.equal(h.sent.length,1);
 await h.cycle(18,[70]);assert.equal(h.sent.length,2);
 assert.equal(h.sent[1].level,'extrema');
});
test('datos constantes, cero y acumulado diario no generan refrescos',async()=>{
 const h=harness();await h.cycle(0,[20]);await h.cycle(16,[20]);
 await h.cycle(17,[0]);await h.cycle(18,[20]);
 assert.equal(h.sent.length,1);
 await h.cycle(19,[42]);assert.equal(h.sent.length,2);
 assert.doesNotMatch(h.sent[1].body,/Intensidad: 50/);
});
test('un cero aislado no rearma lluvia ni provoca alerta repetida',async()=>{
 const h=harness();
 await h.cycle(0,[48]);assert.equal(h.sent.length,1);
 await h.cycle(1,[0]);await h.cycle(2,[25]);await h.cycle(3,[48]);
 assert.equal(h.sent.length,1,'no repetir Muy fuerte tras un cero aislado');
 await h.cycle(4,[70]);assert.equal(h.sent.length,2,'sí avisar Extrema');
});
test('se rearma tras 45 minutos comprobados bajo 20 mm/h',async()=>{
 const h=harness();await h.cycle(0,[20]);assert.equal(h.sent.length,1);
 for(let m=1;m<=46;m++)await h.cycle(m,[0]);
 await h.cycle(47,[20]);assert.equal(h.sent.length,2);
 assert.notEqual(h.sent[0].eventKey,h.sent[1].eventKey);
});
test('una laguna de datos no se interpreta como 45 minutos de lluvia baja',async()=>{
 const h=harness();await h.cycle(0,[20]);
 await h.cycle(1,[0]);await h.cycle(50,[0]);await h.cycle(51,[20]);
 assert.equal(h.sent.length,1,'no reiniciar sin lecturas continuas');
});
test('migración recupera valor vigente del episodio existente, sin reenviar el antiguo',async()=>{
 const h=harness();await h.env.ALERTS.put('native:state',JSON.stringify({version:1,rain:{'ambient-1':{active:true,cycle:4,notifiedRank:2,lastMm:11.8,lastObserved:new Date(origin-60000).toISOString(),rainStartedAt:new Date(origin-3600000).toISOString()}},sat:{},uv:{}}));
 await h.cycle(0,[16]);assert.equal(h.sent.length,0);
 await h.cycle(1,[20]);assert.equal(h.sent.length,1);assert.match(h.sent[0].eventKey,/ciclo-4.*categoria-3/);assert.match(h.sent[0].body,/20,0 mm/);
});
test('umbrales originales de lluvia se conservan',()=>{
 assert.deepEqual([0,.3,6,10.9,11,20,42,70].map(rainRank),[0,1,1,1,2,3,4,5]);
});

test('todos los sensores meteorológicos: >=20 avisa, 19.999 no; diario alto no activa',async()=>{
 const h=harness();await h.cycle(0,[0,0.5,6,19.999,20]);
 assert.equal(h.sent.length,1);assert.match(h.sent[0].title,/Alluriquín/);
 const status=await h.env.ALERTS.get('native:rain-diagnostics','json');
 assert.equal(status.stations.find(x=>x.id==='ambient-5').status,'lluvia_bajo_umbral_notificacion');
 const view=await h.env.ALERTS.get('native:weather-visual','json');assert.equal(view.stations.length,5);assert.equal(view.stations[2].hourlyRainMm,6);
});
test('tasa instrumental desde 20 puede avisar antes del acumulado; 19.999 no',async()=>{
 const h=harness();await h.cycle(0,[0,0,0,0,0],{rainRate:19.999});assert.equal(h.sent.length,0);
 await h.cycle(1,[0,0,0,0,0],{rainRate:20});assert.equal(h.sent.length,5);assert.ok(h.sent.every(a=>a.body.includes('Tasa instantánea')));
});
test('no envía refresco cuando baja de 20',async()=>{
 const h=harness();await h.cycle(0,[20]);await h.cycle(16,[6]);await h.cycle(17,[19.999]);assert.equal(h.sent.length,1);
 await h.cycle(18,[22]);assert.equal(h.sent.length,1);
 await h.cycle(19,[42]);assert.equal(h.sent.length,2);
});
