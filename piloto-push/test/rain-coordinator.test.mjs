import test from 'node:test';
import {scopedStationName} from '../src/station-names.js';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import worker,{publishGroupedRain} from '../src/worker.js';
import {RainCoordinatorBase,RainDeliveryStore,runGroupedRain} from '../src/rain-coordinator.js';
import {validateIncident} from '../src/validate-incident.js';
import {runNativeMonitor} from '../src/native-monitor.js';
import {runPublicWeatherMonitor} from '../src/public-weather-monitor.js';
import {PUBLIC_WEATHER_STATIONS} from '../src/public-weather-stations.js';
class KV{
 data=new Map();async get(k,t){const x=this.data.get(k);return x===undefined?null:t==='json'?JSON.parse(x):x;}
 async put(k,v){this.data.set(k,v);}async delete(k){this.data.delete(k);}
 async list({prefix='',limit=100}={}){return {keys:[...this.data.keys()].filter(k=>k.startsWith(prefix)).slice(0,limit).map(name=>({name}))};}
}
class Storage{
 data=new Map();async get(k){return structuredClone(this.data.get(k));}
 async put(k,v){this.data.set(k,structuredClone(v));}async delete(k){return this.data.delete(k);}
 async list({prefix=''}={}){return new Map([...this.data].filter(([k])=>k.startsWith(prefix)).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,structuredClone(v)]));}
 async setAlarm(t){this.alarm=t;}
 async transaction(fn){const backup=structuredClone(this.data);try{return await fn(this);}catch(e){this.data=backup;throw e;}}
}
const base=Math.floor(Date.now()/60000)*60000,at=m=>new Date(base+m*60000).toISOString();
const station=(m=0,rate=20,id='ambient-6')=>({id,name:'Alluriquín',observedAt:at(m),checkedAt:at(m),stale:false,rainRate:rate,dailyRain:50,source:'BCB-SD'});
const env=()=>({ALERTS:new KV(),SUBSCRIPTIONS:new KV(),TELEGRAM_ENABLED:'true',TELEGRAM_BOT_TOKEN:'123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ',TELEGRAM_CHAT_IDS:'1,-2'});
const req=(m=0,stations=[station(m)])=>new Request('https://rain.internal/advance',{method:'POST',body:JSON.stringify({now:at(m),stations})});
function publisher(counter,{failFirst=false}={}){return async(_env,raw)=>{
 counter.calls++;const alert=validateIncident(raw,Date.parse(raw.observedAt));assert.ok(alert);alert.id='11111111-1111-4111-8111-111111111111';
 return {ok:true,alertId:alert.id,alert,delivery:{subscribed:1,acceptedByPushService:failFirst&&counter.calls===1?0:1,failed:failFirst&&counter.calls===1?1:0}};
};}
test('ejecuciones simultáneas y reinicio generan un solo reporte y una entrega por destino',async()=>{
 const storage=new Storage(),settings=env(),counter={calls:0},deliveries=[];
 const read=async(_url,options)=>{deliveries.push(JSON.parse(options.body));return Response.json({ok:true});};
 let object=new RainCoordinatorBase({storage},settings,publisher(counter),read);
 const responses=await Promise.all([object.fetch(req()),object.fetch(req()),object.fetch(req())]);
 assert.ok((await responses[0].json()).generated);assert.equal(counter.calls,1);assert.equal(deliveries.length,2);
 object=new RainCoordinatorBase({storage},settings,publisher(counter),read);await object.fetch(req(1));
 assert.equal(counter.calls,1);assert.equal(deliveries.length,2);assert.equal((await storage.get('state')).sequence,1);
});
test('Telegram fallido reintenta sin repetir Push ni el destinatario ya entregado',async()=>{
 const storage=new Storage(),settings=env(),counter={calls:0},sent=new Map();
 const read=async(_url,options)=>{const id=String(JSON.parse(options.body).chat_id);sent.set(id,(sent.get(id)||0)+1);return id==='-2'&&sent.get(id)===1?Response.json({ok:false,error_code:503},{status:503}):Response.json({ok:true});};
 const a=new RainCoordinatorBase({storage},settings,publisher(counter),read);await a.fetch(req());
 assert.equal(counter.calls,1);assert.equal((await a.loadState()).outbox[0].appDone,true);
 const b=new RainCoordinatorBase({storage},settings,publisher(counter),read);await b.fetch(req(2));
 assert.equal(counter.calls,1);assert.equal(sent.get('1'),1);assert.equal(sent.get('-2'),2);assert.equal((await storage.get('state')).outbox.length,0);
});
test('Push fallido reintenta independientemente sin duplicar Telegram ya confirmado',async()=>{
 const storage=new Storage(),settings=env(),counter={calls:0};let telegramCalls=0;
 const read=async()=>{telegramCalls++;return Response.json({ok:true});};
 const a=new RainCoordinatorBase({storage},settings,publisher(counter,{failFirst:true}),read);await a.fetch(req());
 assert.equal(counter.calls,1);assert.equal(telegramCalls,2);
 const b=new RainCoordinatorBase({storage},settings,publisher(counter,{failFirst:true}),read);await b.fetch(req(1));
 assert.equal(counter.calls,2);assert.equal(telegramCalls,2);assert.equal((await storage.get('state')).outbox.length,0);
});
test('el estado/outbox se persiste antes del envío; fallo de almacenamiento no notifica',async()=>{
 const storage=new Storage(),save=storage.put.bind(storage),counter={calls:0};let fail=true;
 storage.put=async(k,v)=>{if(k==='state'&&fail){fail=false;throw Error('almacenamiento no disponible');}return save(k,v);};
 const settings=env();settings.TELEGRAM_ENABLED='false';const a=new RainCoordinatorBase({storage},settings,publisher(counter));
 await assert.rejects(a.fetch(req()));assert.equal(counter.calls,0);
 const b=new RainCoordinatorBase({storage},settings,publisher(counter));await b.fetch(req());assert.equal(counter.calls,1);
});
test('el coordinador reúne el mismo corte nativo y complementario sin consultar sensores otra vez',async()=>{
 const settings=env();await settings.ALERTS.put('native:rain-observations',JSON.stringify({checkedAt:at(0),stations:[station()]}));
 await settings.ALERTS.put('public-weather:status',JSON.stringify({checkedAt:at(0),stations:[{...station(),id:'public-concordia'}]}));
 let input;settings.RAIN_COORDINATOR={idFromName:n=>n,get:()=>({fetch:async(_url,options)=>{input=JSON.parse(options.body);return Response.json({ok:true});}})};
 await runGroupedRain(settings,{now:new Date(base)});assert.equal(input.stations.length,2);assert.equal(input.stations[1].checkedAt,at(0));
});
test('recibos consistentes por teléfono sobreviven al fallo parcial del transporte existente',async()=>{
 const storage=new Storage(),settings=env();settings.TELEGRAM_ENABLED='false';settings.ADMIN_TOKEN='admin';settings.ENROLL_CODE='enroll';const b64=x=>Buffer.from(x).toString('base64url');
 const keys=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 settings.VAPID_PUBLIC_KEY=b64(await webcrypto.subtle.exportKey('raw',keys.publicKey));settings.VAPID_PRIVATE_KEY=(await webcrypto.subtle.exportKey('jwk',keys.privateKey)).d;settings.VAPID_SUBJECT='mailto:test@example.com';
 for(const name of ['one','two']){const keys=await webcrypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);await settings.SUBSCRIPTIONS.put('device:'+name,JSON.stringify({endpoint:'https://web.push.apple.com/'+name,keys:{auth:b64(webcrypto.getRandomValues(new Uint8Array(16))),p256dh:b64(await webcrypto.subtle.exportKey('raw',keys.publicKey))}}));}
 const sent=new Map(),old=globalThis.fetch;globalThis.fetch=async endpoint=>{sent.set(endpoint,(sent.get(endpoint)||0)+1);return new Response('',{status:endpoint.endsWith('/two')&&sent.get(endpoint)===1?503:201});};
 try{
  let a=new RainCoordinatorBase({storage},settings,publishGroupedRain);await a.fetch(req());
  a=new RainCoordinatorBase({storage},settings,publishGroupedRain);await a.fetch(req(1));
  assert.equal(sent.get('https://web.push.apple.com/one'),1);assert.equal(sent.get('https://web.push.apple.com/two'),2);
  const documents=(await settings.ALERTS.list({prefix:'alert:'})).keys;assert.equal(documents.length,1);
  const id=documents[0].name.slice(6),detail=await worker.fetch(new Request('https://test/api/alerts/'+id),settings);
  const saved=await detail.json();assert.equal(saved.alert.rainReport.stations.length,1);
 }finally{globalThis.fetch=old;}
});
test('activar agrupación conserva exactamente avisos SAT 2/SAT 3, su estado y reglas',async()=>{
 const t=new Date('2026-10-16T09:00:00Z'),read=async url=>url.includes('weather.php')?{devices:[{id:'ambient-1',name:'RPAS',stale:false,observedAt:t.toISOString(),hourlyRain:20,dailyRain:40}]}:{status:'success',locid:url.endsWith('101')?101:102,timestamp:'16-Oct-2026 04:00:00',variables:{'NIVEL DE AGUA':{value:2.7}}};
 const outputs=[];for(const grouped of [false,true,'disabled']){
  const settings={ALERTS:new KV(),...(grouped?{RAIN_COORDINATOR:{}}:{}),...(grouped==='disabled'?{RAIN_GROUP_ENABLED:'false'}:{})},sent=[];
  await runNativeMonitor(settings,{now:t,fetchJson:read,publish:async a=>{sent.push(a);return {delivery:{acceptedByPushService:1,failed:0}};}});
  outputs.push({sat:sent.filter(a=>a.category==='ascenso_sat'),state:(await settings.ALERTS.get('native:state','json')).sat,other:sent.filter(a=>a.category==='lluvia').length});
 }
 assert.deepEqual(outputs[0].sat,outputs[1].sat);assert.deepEqual(outputs[0].state,outputs[1].state);assert.equal(outputs[0].other,1);assert.equal(outputs[1].other,0);
 assert.deepEqual(outputs[0],outputs[2],'La reversión sólo devuelve el camino anterior de lluvia');
});
test('respaldo antiguo no reintroduce lluvia individual; un SAT sigue publicándose por su camino anterior',async()=>{
 const settings=env();settings.RAIN_COORDINATOR={};settings.TELEGRAM_ENABLED='false';settings.ADMIN_TOKEN='admin';settings.ENROLL_CODE='enroll';settings.VAPID_PUBLIC_KEY='public';settings.VAPID_PRIVATE_KEY='private';settings.VAPID_SUBJECT='mailto:test@example.com';
 const event={verified:true,category:'lluvia',importance:'alta',level:'fuerte',eventKey:'lluvia-ambient-6-ciclo-1-categoria-3',title:'Lluvia',body:'Lluvia observada',location:'Alluriquín',source:'BCB-SD',observedAt:at(0),recommendation:'Vigilar'};
 const post=raw=>worker.fetch(new Request('https://test/api/publish',{method:'POST',headers:{'content-type':'application/json','x-admin-token':'admin'},body:JSON.stringify(raw)}),settings);
 const oldRain=await(await post(event)).json();assert.equal(oldRain.groupedRain,true);assert.equal((await settings.ALERTS.list({prefix:'alert:'})).keys.length,0);
 const sat=await(await post({...event,category:'ascenso_sat',level:'rio_aviso',eventKey:'sat-101-ascenso-'+base,title:'🟡🌊 RÍO DAMAS · SAT 2 · AVISO'})).json();assert.equal(sat.ok,true);assert.ok(sat.alertId);assert.equal((await settings.ALERTS.list({prefix:'alert:'})).keys.length,1);
});
test('complementarias dejan de emitir lluvia individual y conservan viento/UV y nombres',async()=>{
 const settings={ALERTS:new KV(),RAIN_COORDINATOR:{}},sent=[];
 const result=await runPublicWeatherMonitor(settings,{now:new Date(base),read:async url=>{const s=PUBLIC_WEATHER_STATIONS.find(s=>url.endsWith(s.slug));return {data:[{info:{slug:s.slug},lastData:{dateutc:base,hourlyrainin:1,dailyrainin:2,tz:'America/Guayaquil',uv:9,windspeedmph:32,windgustmph:50}}]};},publish:async a=>{sent.push(a);return {ok:true,delivery:{acceptedByPushService:1,failed:0}};}});
 assert.equal(sent.filter(a=>a.category==='lluvia').length,0);assert.equal(sent.filter(a=>a.category==='viento').length,3);assert.equal(sent.filter(a=>a.category==='radiacion_uv').length,3);
 // Nombres con alcance territorial: las externas llevan (regional)/(otro cantón).
 assert.deepEqual(result.stations.map(s=>s.name),PUBLIC_WEATHER_STATIONS.map(s=>scopedStationName(s.id,s.name)));
 assert.ok(result.stations.some(s=>s.name==='Concordia (ref. San Jacinto del Búa)'));assert.ok(result.stations.every(s=>s.dailyRainTimezone==='America/Guayaquil'));
});
