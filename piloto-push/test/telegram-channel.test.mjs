import test from 'node:test';
import assert from 'node:assert/strict';
import {queueTelegram,drainTelegram,telegramMessage} from '../src/telegram-channel.js';
import {advanceRainGroup,groupedRainAlert} from '../src/rain-group.js';
class KV {
 data=new Map();
 async get(k,f){const v=this.data.get(k);return v===undefined?null:f==='json'?JSON.parse(v):v;}
 async put(k,v){this.data.set(k,v);}
 async delete(k){this.data.delete(k);}
 async list({prefix,limit}){return {keys:[...this.data.keys()].filter(k=>k.startsWith(prefix)).slice(0,limit).map(name=>({name}))};}
}
const now=Date.parse('2026-10-14T17:00:00Z');
const alert={id:'test-id',category:'lluvia',title:'Lluvia fuerte',body:'Medición observada',location:'Santo Domingo',source:'Estación BCB-SD',observedAt:new Date(now).toISOString(),recommendation:'Precaución',test:false};
const env=()=>({ALERTS:new KV(),TELEGRAM_ENABLED:'true',TELEGRAM_BOT_TOKEN:'123:abcdefghijklmnopqrstuv',TELEGRAM_CHAT_ID:'-123'});
test('pronóstico UV conserva imagen y caduca a las 15h00 del día previsto',async()=>{
 const e=env();const a={...alert,category:'pronostico_uv',title:'Pronóstico UV',body:'UV previsto 8'};
 await queueTelegram(e,a,now);
 const job=await e.ALERTS.get('telegram:pending:test-id:-123','json');
 assert.equal(job.expiresAt,Date.parse('2026-10-14T20:00:00Z'));
 let calls=0;
 await drainTelegram(e,{now,read:async(url,opts)=>{calls++;assert.match(url,/sendPhoto$/);
   assert.match(JSON.parse(opts.body).photo,/uv-proteccion.png$/);return new Response('{"ok":true}');}});
 assert.equal(calls,1);
 const late=env();await queueTelegram(late,a,Date.parse('2026-10-14T20:01:00Z'));
 assert.equal(late.ALERTS.data.size,0);
});
test('Telegram desactivado no consulta ni afecta otros canales',async()=>{
 const e=env();delete e.TELEGRAM_ENABLED;
 await queueTelegram(e,alert,now);assert.equal(e.ALERTS.data.size,0);
 assert.equal((await drainTelegram(e,{read:()=>{throw Error('No consultar')}})).enabled,false);
});
test('Telegram entrega una vez y conserva enlace al detalle sin exponer credenciales',async()=>{
 const e=env();let calls=0;
 const read=async(url,opts)=>{calls++;const b=JSON.parse(opts.body);assert.equal(b.chat_id,'-123');assert.match(b.text,/Medición observada/);assert.match(b.text,/\?alert=test-id/);return new Response(JSON.stringify({ok:true}),{status:200});};
 await queueTelegram(e,alert,now);await queueTelegram(e,alert,now);
 assert.equal((await drainTelegram(e,{now,read})).accepted,1);
 await queueTelegram(e,alert,now);await drainTelegram(e,{now,read});assert.equal(calls,1);
 assert.ok(!JSON.stringify(await e.ALERTS.get('telegram:status','json')).includes(e.TELEGRAM_BOT_TOKEN));
});
test('Telegram falla independientemente y reintenta respetando cola',async()=>{
 const e=env();await queueTelegram(e,alert,now);
 const first=await drainTelegram(e,{now,read:async()=>new Response(JSON.stringify({ok:false,error_code:429,parameters:{retry_after:180}}),{status:429})});
 assert.equal(first.failed,1);
 let calls=0;
 await drainTelegram(e,{now:now+60000,read:()=>{calls++;}});assert.equal(calls,0);
 assert.equal((await drainTelegram(e,{now:now+181000,read:async()=>new Response(JSON.stringify({ok:true}))})).accepted,1);
});
test('Telegram no envía pruebas ni sensores vencidos',async()=>{
 const e=env();await queueTelegram(e,{...alert,test:true},now);await queueTelegram(e,{...alert,observedAt:new Date(now-3600000).toISOString()},now);
 assert.equal(e.ALERTS.data.size,0);
});
test('Telegram no envía radiación UV individual por estación',async()=>{
 const e=env();await queueTelegram(e,{...alert,category:'radiacion_uv'},now);
 let calls=0;
 const result=await drainTelegram(e,{now,read:()=>{calls++;throw Error('UV individual bloqueado')}});
 assert.equal(result.accepted,0);assert.equal(calls,0);
 // Solo queda el resumen de estado; ninguna cola UV pendiente.
 assert.deepEqual([...e.ALERTS.data.keys()].filter(k=>k!=='telegram:status'),[]);
});

test('Telegram personal y grupo: fallo de uno no repite al otro',async()=>{
 const e=env();e.TELEGRAM_CHAT_IDS='123,-456,123';delete e.TELEGRAM_CHAT_ID;
 const calls=[];
 const read=async(url,opts)=>{const chat=JSON.parse(opts.body).chat_id;calls.push(chat);return new Response(JSON.stringify(chat==='-456'&&calls.length===2?{ok:false,error_code:503}:{ok:true}),{status:chat==='-456'&&calls.length===2?503:200});};
 await queueTelegram(e,alert,now);const first=await drainTelegram(e,{now,read});
 assert.equal(first.accepted,1);assert.equal(first.failed,1);
 await drainTelegram(e,{now:now+121000,read});
 assert.deepEqual(calls,['123','-456','-456']);
 await queueTelegram(e,alert,now);await drainTelegram(e,{now:now+122000,read});assert.equal(calls.length,3);
});
test('Telegram no envía a destino retirado ni acepta lista malformada',async()=>{
 const e=env();e.TELEGRAM_CHAT_IDS='123,-456';await queueTelegram(e,alert,now);
 e.TELEGRAM_CHAT_IDS='123';let calls=0;
 await drainTelegram(e,{now,read:async(u,o)=>{calls++;assert.equal(JSON.parse(o.body).chat_id,'123');return new Response(JSON.stringify({ok:true}));}});
 assert.equal(calls,1);
 e.TELEGRAM_CHAT_IDS='123,invalid';await queueTelegram(e,{...alert,id:'second'},now);
 assert.equal((await drainTelegram(e,{now})).enabled,false);
});


test('Telegram nunca encola ni reenvía lluvia leve/moderada heredada',async()=>{
 const e=env(),low={...alert,level:'moderada'};
 await queueTelegram(e,low,now);
 assert.equal(e.ALERTS.data.size,0);
 const key='telegram:pending:test-id:-123';
 await e.ALERTS.put(key,JSON.stringify({alert:low,chatId:'-123',recipientKey:'test-id:-123',attempts:1,nextAt:now,expiresAt:now+600000}));
 let calls=0;
 const status=await drainTelegram(e,{now,read:()=>{calls++;throw Error('No debe enviar');}});
 assert.equal(calls,0);assert.equal(status.accepted,0);
 assert.equal(await e.ALERTS.get(key),null);
});
test('Telegram revalida la cola agrupada antes del reintento y excluye lluvia inferior',async()=>{
 const e=env();
 const stamp=m=>new Date(now+m*60000).toISOString();
 const device=(id,value,m=0)=>({id,name:id,stale:false,rainRate:value,hourlyRain:value,
  dailyRain:63,dailyRainTimezone:'America/Guayaquil',observedAt:stamp(m),checkedAt:stamp(m),source:'BCB-SD'});
 const first=advanceRainGroup(null,[device('ambient-6',42),device('public-concordia',24)],now);
 const a={...groupedRainAlert(first.report),id:'group-1',test:false};
 await queueTelegram(e,a,now);
 const next=advanceRainGroup(first.state,[device('ambient-6',11,1),device('public-concordia',24,1)],now+60000);
 e.RAIN_NOTIFICATION_STATE=next.state;
 const sent=[];
 const result=await drainTelegram(e,{now:now+60000,read:async(_url,opts)=>{
  sent.push(JSON.parse(opts.body).text);return Response.json({ok:true});
 }});
 assert.equal(result.accepted,1);assert.equal(sent.length,1);
 assert.match(sent[0],/public-concordia/);assert.doesNotMatch(sent[0],/ambient-6/);
});

test('Telegram filtra aviso mixto antiguo y envía solo estaciones vigentes >=20',async()=>{
 const e=env(),at=m=>new Date(now+m*60000).toISOString();
 const station=(id,value)=>({id,name:id,stale:false,rainRate:value,hourlyRain:value,dailyRain:34,
  dailyRainTimezone:'America/Guayaquil',observedAt:at(0),checkedAt:at(0),source:'BCB-SD'});
 const first=advanceRainGroup(null,[station('ambient-6',25)],now);
 const oldLow={...first.report.stations[0],id:'public-concordia',name:'Concordia',intensity:11,rank:2};
 const oldReport={...first.report,stations:[...first.report.stations,oldLow]};
 const oldAlert={...groupedRainAlert(oldReport),id:'legacy-2',test:false};
 const key='telegram:pending:legacy-2:-123';
 await e.ALERTS.put(key,JSON.stringify({alert:oldAlert,chatId:'-123',recipientKey:'legacy-2:-123',
  attempts:1,nextAt:now,expiresAt:now+600000}));
 e.RAIN_NOTIFICATION_STATE=first.state;
 let sent='';
 const output=await drainTelegram(e,{now,read:async(_url,opts)=>{
  sent=JSON.parse(opts.body).text;return Response.json({ok:true});
 }});
 assert.equal(output.accepted,1);assert.match(sent,/ambient-6/);
 assert.doesNotMatch(sent,/Mindo|11 mm\/h/);
 assert.equal(await e.ALERTS.get(key),null);
});

test('pronóstico INAMHI se entrega por sendMessage sin imagen, fuente y antirrepetición',async()=>{
 const e=env();
 const a={...alert,category:'actualizacion_pronostico',id:'forecast-text-1',
  title:'🌦️ PRONÓSTICO OFICIAL INAMHI',
  body:'Pronóstico vigente para Santo Domingo; no es una medición observada.',
  source:'https://www.inamhi.gob.ec/pronostico/PronosticoEcuador.pdf'};
 await queueTelegram(e,a,now);
 const calls=[];
 const result=await drainTelegram(e,{now,read:async(url,opts)=>{
  calls.push({url,payload:JSON.parse(opts.body)});
  return new Response(JSON.stringify({ok:true}),{status:200});
 }});
 assert.equal(result.accepted,1);assert.equal(calls.length,1);
 assert.match(calls[0].url,/sendMessage$/);
 assert.match(calls[0].payload.text,/Pronóstico vigente/);
 assert.match(calls[0].payload.text,/PronosticoEcuador\.pdf/);
 assert.equal('photo' in calls[0].payload,false);
 await queueTelegram(e,a,now);
 await drainTelegram(e,{now,read:()=>{throw Error('Duplicado no autorizado');}});
 assert.equal(calls.length,1);
});
test('Telegram envía texto del pronóstico diario con cuatro franjas sin fotografía',async()=>{
 const e=env(),date='2026-10-14';
 const dailyForecast={date,location:'Santo Domingo',temperatureMin:21,temperatureMax:29,uv:8,
  periods:['Madrugada','Mañana','Tarde','Noche'].map((name,i)=>({
   name,condition:['Nublado','Lluvias dispersas','Tormentas aisladas','Parcial nublado'][i]
  }))};
 const a={...alert,category:'pronostico_diario',id:'forecast-day-text',
  title:'🌦️ PRONÓSTICO INAMHI SANTO DOMINGO',dailyForecast};
 await queueTelegram(e,a,now);
 const calls=[];
 const result=await drainTelegram(e,{now,read:async(url,opts)=>{
  calls.push({url,payload:JSON.parse(opts.body)});
  return new Response(JSON.stringify({ok:true}),{status:200});
 }});
 assert.equal(result.accepted,1);assert.equal(calls.length,1);
 assert.match(calls[0].url,/sendMessage$/);
 for(const span of ['Madrugada','Mañana','Tarde','Noche','UV','INAMHI'])
  assert.ok(calls[0].payload.text.includes(span),span);
 assert.equal('photo' in calls[0].payload,false);
 assert.equal(calls[0].payload.chat_id,'-123');
});
test('Telegram no espera una imagen cuando llega un pronóstico válido por PDF',async()=>{
 const e=env(),a={...alert,category:'actualizacion_pronostico',id:'forecast-no-picture'};
 await queueTelegram(e,a,now);
 let calls=0;
 const first=await drainTelegram(e,{now,read:async(url)=>{
  calls++;assert.match(url,/sendMessage$/);return new Response(JSON.stringify({ok:true}));
 }});
 assert.equal(first.accepted,1);assert.equal(calls,1);
 assert.equal(await e.ALERTS.get('telegram:pending:forecast-no-picture:-123'),null);
});
