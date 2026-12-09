import test from 'node:test';
import assert from 'node:assert/strict';
import {checkMonitorAvailability} from '../src/monitor-availability.js';
import {validateIncident} from '../src/validate-incident.js';
import {runNativeMonitor} from '../src/native-monitor.js';
class KV{values=new Map();async get(k,m){const v=this.values.get(k);return v==null?null:m==='json'?JSON.parse(v):v;}async put(k,v){this.values.set(k,v);}}
const start=Date.parse('2026-10-14T17:15:00Z');
const sensor=(ok=false)=>({id:'sat-101',kind:'sat',name:'Río Damas · SAT 2',ok,reason:'lectura_antigua',
 source:'https://monitor.cbsd.gob.ec/api/proxi_monitor_rio_damas.php?locid=101',lastObservedAt:new Date(start-3600000).toISOString()});
function harness(){const env={ALERTS:new KV()},sent=[];return {env,sent,
 run:async(min,rows=[sensor()],publish)=>checkMonitorAvailability(env,{now:new Date(start+min*60000),snapshots:rows,
 publish:publish|| (async a=>{sent.push(a);return {ok:true,alertId:'alert',delivery:{acceptedByPushService:1,failed:0}};})})};}
test('confirma tres cortes; no cuenta dos consultas del mismo minuto ni repite un fallo persistente',async()=>{
 const h=harness();await h.run(0);await h.run(0);await h.run(1);assert.equal(h.sent.length,0);
 await h.run(2);assert.equal(h.sent.length,1);assert.equal(h.sent[0].category,'monitoreo_inactivo');
 assert.ok(validateIncident(h.sent[0],start+2*60000));assert.match(h.sent[0].body,/No confirma una avería/);
 for(let i=3;i<20;i++)await h.run(i);assert.equal(h.sent.length,1);
});
test('fallo transitorio y hueco entre comprobaciones no equivalen a tres fallos consecutivos',async()=>{
 const h=harness();await h.run(0);await h.run(1,[sensor(true)]);await h.run(2);await h.run(9);await h.run(10);
 assert.equal(h.sent.length,0);await h.run(11);assert.equal(h.sent.length,1);
});
test('recuperación requiere dos lecturas válidas y un nuevo fallo origina otro episodio',async()=>{
 const h=harness();for(let i=0;i<3;i++)await h.run(i);
 await h.run(3,[sensor(true)]);assert.equal(h.sent.length,1);
 await h.run(4,[sensor(true)]);assert.equal(h.sent.length,2);assert.equal(h.sent[1].category,'monitoreo_recuperado');
 await h.run(5,[sensor(true)]);assert.equal(h.sent.length,2);
 for(let i=6;i<9;i++)await h.run(i);assert.equal(h.sent.length,3);
 assert.notEqual(h.sent[0].eventKey,h.sent[2].eventKey);
});
test('reintento parcial conserva identidad, espera cinco minutos y respeta la confirmación de recuperación',async()=>{
 const h=harness();let n=0;const events=[];
 const publish=async a=>{events.push(a);return {ok:true,alertId:'same',delivery:{acceptedByPushService:1,failed:++n===1?1:0}};};
 for(let i=0;i<7;i++)await h.run(i,[sensor()],publish);assert.equal(events.length,1);
 await h.run(7,[sensor()],publish);assert.equal(events.length,2);assert.equal(events[0].eventKey,events[1].eventKey);
 await h.run(8,[sensor()],publish);assert.equal(events.length,2);
});
test('fuente meteorológica caída produce sólo aviso de la fuente, no cinco averías',async()=>{
 const h=harness(),source={id:'weather-api',kind:'source',name:'Fuente de las cinco estaciones BCB-SD',ok:false,
  source:'https://monitor.cbsd.gob.ec/api/weather.php',reason:'consulta_fallida'};
 for(let i=0;i<3;i++)await h.run(i,[source]);assert.equal(h.sent.length,1);
 assert.match(h.sent[0].body,/fuente no respondió/);assert.doesNotMatch(h.sent[0].body,/cinco averías/);
});
test('reinicio del monitor conserva episodio y no repite el aviso',async()=>{
 const h=harness();for(let i=0;i<3;i++)await h.run(i);
 await checkMonitorAvailability(h.env,{now:new Date(start+3*60000),snapshots:[sensor()],publish:async()=>{throw Error('No reenviar');}});
 const s=await h.env.ALERTS.get('availability:status','json');assert.equal(s.errors.length,0);assert.equal(s.sources[0].state,'inactivo');
});
test('fallo que nunca pudo publicarse no anuncia una recuperación aislada',async()=>{
 const h=harness();for(let i=0;i<3;i++)await h.run(i,[sensor()],async()=>{throw Error('red');});
 await h.run(3,[sensor(true)]);await h.run(4,[sensor(true)]);assert.equal(h.sent.length,0);
});
const devices=()=>[1,2,3,5,6].map(n=>({id:'ambient-'+n,name:'Estación BCB-SD '+n,
 location:'Santo Domingo',stale:false,hourlyRain:0,observedAt:new Date(start).toISOString()}));
test('integración: SAT bajo 1.50 m y UV ausente no impiden alertar dos SAT sin lectura reciente',async()=>{
 const h=harness();
 const read=async url=>url.includes('weather.php')?{devices:devices()}:{status:'success',
  locid:url.endsWith('101')?101:102,timestamp:'13-Oct-2026 20:14:00',variables:{'NIVEL DE AGUA':{value:0.9}}};
 for(let i=0;i<3;i++)await runNativeMonitor(h.env,{now:new Date(start+i*60000),fetchJson:read,
  publish:async a=>{h.sent.push(a);return {ok:true,alertId:'test',delivery:{acceptedByPushService:1,failed:0}};}});
 assert.equal(h.sent.length,2);assert.ok(h.sent.every(a=>a.category==='monitoreo_inactivo'));
 const s=await h.env.ALERTS.get('availability:status','json');
 assert.equal(s.sources.filter(s=>s.state==='inactivo').length,2);
 assert.equal(s.sources.filter(s=>s.kind==='station'&&s.state==='activo').length,5);
});
test('integración: API común caída no se transforma en cinco fallos independientes',async()=>{
 const h=harness();
 const read=async url=>{if(url.includes('weather.php'))throw Error('Sin conexión');
  return {status:'success',locid:url.endsWith('101')?101:102,timestamp:'14-Oct-2026 12:15:00',variables:{'NIVEL DE AGUA':{value:0.9}}};};
 for(let i=0;i<3;i++)await runNativeMonitor(h.env,{now:new Date(start+i*60000),fetchJson:read,
  publish:async a=>{h.sent.push(a);return {ok:true,alertId:'test',delivery:{acceptedByPushService:1,failed:0}};}});
 assert.equal(h.sent.length,1);assert.match(h.sent[0].title,/Fuente de las cinco estaciones/);
});
test('actualizar únicamente el informe no modifica avisos de disponibilidad',async()=>{
 const h=harness();await runNativeMonitor(h.env,{now:new Date(start),reportOnly:true,fetchJson:async()=>{throw Error('Red');}});
 assert.equal(await h.env.ALERTS.get('availability:state','json'),null);assert.equal(h.sent.length,0);
});

test('SAT: sin datos exactamente a los 30 min y recuperación inmediata',async()=>{
 const h=harness(),last=new Date(start).toISOString();
 const row={...sensor(),name:'Río Damas · SAT 3',id:'sat-102',silenceMinutes:30,lastObservedAt:last};
 for(let i=0;i<30;i++)await h.run(i,[row]);assert.equal(h.sent.length,0);
 await h.run(30,[row]);assert.equal(h.sent.length,1);assert.equal(h.sent[0].title,'⚫📡 SAT 3 · SIN DATOS');
 await h.run(31,[row]);assert.equal(h.sent.length,1);
 await h.run(32,[{...row,ok:true,lastObservedAt:new Date(start+32*60000).toISOString()}]);
 assert.equal(h.sent.length,2);assert.equal(h.sent[1].title,'✅📡 SAT 3 · REPORTA NUEVAMENTE');
});
test('SAT sin fecha conocida espera 30 min desde primera consulta fallida',async()=>{
 const h=harness(),row={...sensor(),silenceMinutes:30,lastObservedAt:null};
 for(let i=0;i<30;i++)await h.run(i,[row]);assert.equal(h.sent.length,0);
 await h.run(30,[row]);assert.equal(h.sent.length,1);
});


test('estación intermitente: no alterna «sin datos / recuperado» con lecturas breves',async()=>{
 const st=(ok)=>({id:'ambient-6',kind:'station',name:'Estación X-6 Alluriquín - BCBSD',ok,reason:'lectura_antigua',
  source:'https://monitor.cbsd.gob.ec/api/weather.php',lastObservedAt:new Date(start).toISOString()});
 const h=harness();for(let i=0;i<3;i++)await h.run(i,[st(false)]);
 assert.equal(h.sent.length,1);assert.equal(h.sent[0].category,'monitoreo_inactivo');
 // Transmite 5 minutos y vuelve a caer: ni recuperación ni nuevo aviso de falla.
 for(let i=3;i<8;i++)await h.run(i,[st(true)]);
 for(let i=8;i<12;i++)await h.run(i,[st(false)]);
 assert.equal(h.sent.length,1);
 const status=await h.env.ALERTS.get('availability:status','json');assert.equal(status.sources[0].state,'inactivo');
 // Recuperación sostenida (15 min): se anuncia una sola vez.
 for(let i=12;i<26;i++)await h.run(i,[st(true)]);assert.equal(h.sent.length,1);
 const mid=await h.env.ALERTS.get('availability:status','json');assert.equal(mid.sources[0].state,'verificando_recuperacion');
 await h.run(26,[st(true)]);assert.equal(h.sent.length,2);assert.equal(h.sent[1].category,'monitoreo_recuperado');
});
test('estación intermitente: tras recuperarse, un nuevo corte antes de 3 h no se notifica otra vez',async()=>{
 const st=(ok=false)=>({id:'ambient-6',kind:'station',name:'Estación X-6 Alluriquín - BCBSD',ok,reason:'lectura_antigua',
  source:'https://monitor.cbsd.gob.ec/api/weather.php',lastObservedAt:new Date(start).toISOString()});
 const h=harness();
 for(let i=0;i<3;i++)await h.run(i,[st()]);
 assert.equal(h.sent.length,1);assert.equal(h.sent[0].category,'monitoreo_inactivo');
 for(let i=3;i<19;i++)await h.run(i,[st(true)]);
 assert.equal(h.sent.length,2);assert.equal(h.sent[1].category,'monitoreo_recuperado');
 // Vuelve a caer 30 min después: queda en Estado, sin notificación ni nueva recuperación.
 for(let i=50;i<53;i++)await h.run(i,[st()]);
 for(let i=53;i<70;i++)await h.run(i,[st(true)]);
 assert.equal(h.sent.length,2);
 // Pasadas más de 3 h desde la recuperación, un nuevo corte sí se notifica.
 for(let i=260;i<263;i++)await h.run(i,[st()]);
 assert.equal(h.sent.length,3);assert.equal(h.sent[2].category,'monitoreo_inactivo');
});
test('los SAT del río siempre notifican su corte, aunque se hayan recuperado hace poco',async()=>{
 const h=harness();
 for(let i=0;i<3;i++)await h.run(i);await h.run(3,[sensor(true)]);await h.run(4,[sensor(true)]);
 assert.equal(h.sent.length,2);
 for(let i=10;i<13;i++)await h.run(i);
 assert.equal(h.sent.length,3);assert.equal(h.sent[2].category,'monitoreo_inactivo');
});
