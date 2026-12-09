import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import {checkDailyReport} from '../src/daily-report.js';
import {checkRoadReports} from '../src/road-monitor.js';
import {parseSat} from '../src/native-monitor.js';

class KV {
  values=new Map(); writes=new Set();
  reset(){this.writes.clear();}
  async get(key,mode){const value=this.values.get(key);return value==null?null:mode==='json'?JSON.parse(value):value;}
  async put(key,value){
    assert.equal(this.writes.has(key),false,'Dos escrituras a la misma clave en un ciclo inmediato: '+key);
    this.writes.add(key);this.values.set(key,value);
  }
  async list({prefix='',cursor='',limit=100}={}){
    const keys=[...this.values.keys()].filter(k=>k.startsWith(prefix)).sort();
    const start=Number(cursor)||0, end=start+limit;
    return {keys:keys.slice(start,end).map(name=>({name})),list_complete:end>=keys.length,cursor:end<keys.length?String(end):undefined};
  }
}
const env=()=>({ALERTS:new KV(),SUBSCRIPTIONS:new KV(),ADMIN_TOKEN:'admin',ENROLL_CODE:'invite',
  VAPID_PUBLIC_KEY:'unused',VAPID_PRIVATE_KEY:'unused',VAPID_SUBJECT:'mailto:test@example.com'});
async function call(e,path,data,raw=false){
  return worker.fetch(new Request('https://test.example'+path,data===undefined?{}:{method:'POST',
    headers:{'content-type':'application/json','x-admin-token':'admin'},body:raw?data:JSON.stringify(data)}),e);
}
const report=()=>({generatedAt:new Date().toISOString(),...Object.fromEntries(
  ['advertencia','situacion','tendencia','sngr','novedades','fuentes','operativa'].map(k=>[k,'Corte de prueba técnica.']))});

test('primer reporte diario guarda detalle y recibo sin escrituras KV dobles',async()=>{
  const e=env(),r=report();
  const event={verified:true,category:'alerta_oficial',importance:'informativa',level:'nuevo',
    eventKey:'reporte-diario-2026-10-13',title:'Reporte diario de prueba',body:'Datos observados.',
    location:'Santo Domingo',source:'BCB-SD',observedAt:new Date().toISOString(),recommendation:'Vigilar.',report:r};
  const response=await call(e,'/api/publish',event);
  assert.equal(response.status,200);const first=await response.json();assert.ok(first.alertId);
  const detail=await (await call(e,'/api/alerts/'+first.alertId)).json();assert.equal(detail.alert.dailyReport,true);
  e.ALERTS.reset();
  const second=await (await call(e,'/api/publish',{...event,report:{...r,tendencia:'Pronóstico actualizado.'}})).json();
  assert.equal(second.alertId,first.alertId);
  const changed=await (await call(e,'/api/alerts/'+first.alertId)).json();assert.equal(changed.alert.report.tendencia,'Pronóstico actualizado.');
});
test('reporte matinal conserva corte y pendientes con una escritura por clave y ejecución',async()=>{
  const e=env(),morning=new Date('2026-10-13T13:00:00Z');
  await assert.rejects(checkDailyReport(e,{now:morning,publish:async()=>{throw Error('Sin servicio');}}),/Sin servicio/);
  const pending=await e.ALERTS.get('daily:latest','json');assert.equal(pending.pending,true);
  e.ALERTS.reset();
  await checkDailyReport(e,{now:new Date('2026-10-13T13:05:00Z'),publish:async value=>{
    assert.equal(value.report.generatedAt,morning.toISOString());return {alertId:'one',delivery:{acceptedByPushService:1}};
  }});
  assert.equal((await e.ALERTS.get('daily:latest','json')).pending,false);
});
test('consulta vial persiste una sola vez incluso cuando ninguna fuente ni entrega responde',async()=>{
  const e=env();const result=await checkRoadReports(e,{now:new Date('2026-10-13T14:00:00Z'),
    fetcher:async()=>{throw Error('fuente caída');},publish:async()=>{throw Error('Push caído');}});
  assert.ok(result.errors.length);assert.equal(e.ALERTS.writes.has('road:latest'),true);
  assert.deepEqual((await e.ALERTS.get('road:latest','json')).errors,result.errors);
});
test('JSON null, array o primitivo se rechaza como solicitud inválida',async()=>{
  for(const raw of ['null','[]','3','"texto"']){
    assert.equal((await call(env(),'/api/admin/create',raw,true)).status,400);
    assert.equal((await call(env(),'/api/subscribe',raw,true)).status,400);
  }
});
test('fallo KV devuelve JSON controlado, sin filtrar mensaje interno',async()=>{
  const e=env();e.ALERTS.get=async()=>{throw Error('secret-token-internal');};
  const response=await call(e,'/api/official/status');assert.equal(response.status,503);
  const text=await response.text();assert.doesNotMatch(text,/secret-token/);assert.equal(JSON.parse(text).ok,false);
  assert.equal((await call({},'/api/health')).status,200);
  assert.equal((await call({},'/api/forecast')).status,503);
});
test('timestamp inválido o muy futuro nunca marca vigilancia operativa',async()=>{
  for(const consultedAt of ['invalid','2099-01-01T00:00:00Z']){
    const e=env();await e.ALERTS.put('native:last-monitor',JSON.stringify({consultedAt,sources:{weather:5,sat2:true,sat3:true},errors:[]}));
    const data=await (await call(e,'/api/vigilancia/status')).json();assert.equal(data.operational,false);assert.equal(data.stale,true);
  }
});
test('historial público entrega cursor y permite recuperar aviso posterior a primera página',async()=>{
  const e=env(),now=Date.now();
  for(let i=0;i<101;i++){
    const id=String(i).padStart(8,'0')+'-1111-4111-8111-111111111111';
    await e.ALERTS.put('alert:'+id,JSON.stringify({id,title:'Alerta '+i,publishedAt:new Date(now-101000+i*1000).toISOString()}));
  }
  const first=await (await call(e,'/api/alerts/recent')).json();assert.equal(first.partial,true);assert.equal(first.nextCursor,'100');
  const second=await (await call(e,'/api/alerts/recent?cursor='+first.nextCursor)).json();
  assert.equal(second.alerts[0].title,'Alerta 100');assert.equal(second.partial,false);
});
test('fecha SAT imposible no se normaliza a otro día válido',()=>{
  const payload={status:'success',locid:101,timestamp:'31-Feb-2026 10:00:00',variables:{'NIVEL DE AGUA':{value:2}}};
  assert.equal(parseSat(payload,'101',new Date('2026-03-03T15:00:00Z')),null);
});

test('cuerpo JSON se limita por bytes UTF-8 aun sin Content-Length',async()=>{
  const raw=JSON.stringify({name:'á'.repeat(6100)});
  assert.ok(raw.length<12000);assert.ok(new TextEncoder().encode(raw).length>12000);
  assert.equal((await call(env(),'/api/admin/create',raw,true)).status,400);
});
test('CAP y recuperación de la misma advertencia no escriben dos veces el marcador',async()=>{
  const {checkOfficialWarnings}=await import('../src/official-monitor.js');
  const e=env(),link='https://cap-sources.s3.amazonaws.com/ec-inamhi-es/test.xml';
  const xml='<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2"><identifier>cap-79</identifier><sent>2026-10-12T06:00:00Z</sent><status>Actual</status><msgType>Alert</msgType><info><language>es-EC</language><expires>2026-10-14T15:00:00Z</expires><headline>Advertencia 79</headline><description>Lluvias</description><area><areaDesc>Santo Domingo</areaDesc></area></info></alert>';
  const result=await checkOfficialWarnings(e,{now:new Date('2026-10-13T13:00:00Z'),
    fetcher:async url=>new Response(url===link?xml:'<rss><item><link>'+link+'</link></item></rss>'),
    publish:async()=>({delivery:{acceptedByPushService:1}})});
  assert.equal(result.accepted,1);assert.deepEqual(result.errors,[]);
});

test('advertencia nueva con igual título y fuente conserva su propio contenido e identidad',async()=>{
  const e=env();const base={verified:true,category:'alerta_oficial',importance:'alta',level:'nuevo',title:'Advertencia INAMHI',
    location:'Santo Domingo',source:'INAMHI',observedAt:new Date().toISOString(),recommendation:'Vigilar.'};
  const first=await (await call(e,'/api/publish',{...base,eventKey:'boletin-uno',body:'Lluvias para hoy.'})).json();
  e.ALERTS.reset();
  const second=await (await call(e,'/api/publish',{...base,eventKey:'boletin-dos',body:'Nueva advertencia ampliada.'})).json();
  assert.notEqual(first.alertId,second.alertId);
  const detail=await (await call(e,'/api/alerts/'+second.alertId)).json();assert.equal(detail.alert.body,'Nueva advertencia ampliada.');
});
