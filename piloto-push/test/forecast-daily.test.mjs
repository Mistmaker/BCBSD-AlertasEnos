import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkDailyForecast,dailyForecastSnapshot,dailyForecastText,uvProtectionText} from '../src/forecast-daily.js';
import {FORECAST_SOURCE} from '../src/inamhi-forecast.js';
import {validateIncident} from '../src/validate-incident.js';
import {telegramMessage,queueTelegram} from '../src/telegram-channel.js';
class KV{data=new Map();async get(k,type){const v=this.data.get(k);return type==='json'&&v?JSON.parse(v):v??null;}async put(k,v){this.data.set(k,v);}}
const now=new Date('2026-10-15T13:00:00Z');
const forecast=()=>({date:'2026-10-15',location:'Santo Domingo',source:FORECAST_SOURCE,checkedAt:now.toISOString(),temperatureMin:24,temperatureMax:31,uv:9,periods:['Madrugada','Mañana','Tarde','Noche'].map((name,i)=>({name,condition:['Lluvia y llovizna','Parcial nublado día','Tormenta','Tormenta débil'][i]}))});
test('no publica antes de las 08:00 Ecuador; publica una vez desde las 08:00',async()=>{const env={ALERTS:new KV()};let calls=0;const publish=async raw=>{calls++;assert.ok(validateIncident(raw,+now));assert.equal(raw.dailyForecast.periods.length,4);return {ok:true,alertId:'forecast',delivery:{acceptedByPushService:2,failed:0}};};await checkDailyForecast(env,{now:new Date(+now-60000),forecast:forecast(),publish});assert.equal(calls,0);assert.equal((await checkDailyForecast(env,{now,forecast:forecast(),publish})).state,'publicado');assert.equal((await checkDailyForecast(env,{now:new Date(+now+300000),publish})).state,'ya_publicado');assert.equal(calls,1);});
test('rechaza ayer, otro lugar, fuente incorrecta, periodos incompletos y consulta vieja',()=>{for(const changes of [{date:'2026-10-14'},{location:'Quito'},{source:'https://example.com'},{periods:forecast().periods.slice(1)},{checkedAt:new Date(+now-41*60000).toISOString()}])assert.equal(dailyForecastSnapshot({...forecast(),...changes},now),null);assert.equal(dailyForecastSnapshot({...forecast(),uv:null},now).uv,null);});
test('publicación parcial reintenta el mismo evento y conserva todo el detalle',async()=>{const env={ALERTS:new KV()};let first;await checkDailyForecast(env,{now,forecast:forecast(),publish:async raw=>{first=raw;return {ok:true,delivery:{failed:1}};}});const later=new Date(+now+45*60000);await checkDailyForecast(env,{now:later,publish:async raw=>{assert.deepEqual(raw,first);assert.ok(validateIncident(raw,+later));return {ok:true,delivery:{failed:0}};}});assert.equal((await env.ALERTS.get('forecast:daily-day:2026-10-15','json')).pending,null);});
test('Telegram incluye las cuatro franjas y expira al terminar el día',async()=>{const env={ALERTS:new KV(),TELEGRAM_ENABLED:'true',TELEGRAM_BOT_TOKEN:'123456789:abcdefghijklmnopqrstuvwx',TELEGRAM_CHAT_IDS:'-123'};let raw;await checkDailyForecast(env,{now,forecast:forecast(),publish:async value=>{raw=value;return {ok:true};}});const alert=validateIncident(raw,+now);assert.ok(alert);for(const word of ['Madrugada','Mañana','Tarde','Noche','24','31','9'])assert.ok(telegramMessage(alert).includes(word));await queueTelegram(env,alert,+now);const job=JSON.parse([...env.ALERTS.data.entries()].find(([k])=>k.startsWith('telegram:pending:'))[1]);assert.equal(job.expiresAt,Date.parse('2026-10-15T23:59:59-05:00'));assert.ok(dailyForecastText(forecast()).includes('no son mediciones'));});
test('espera fuente de hoy y recupera después sin inventar el pronóstico',async()=>{const env={ALERTS:new KV()};let calls=0;const status=await checkDailyForecast(env,{now,fetcher:async()=>new Response(JSON.stringify({today:[],next:[]}),{headers:{'content-type':'application/json'}}),publish:async()=>{calls++;}});assert.equal(status.state,'pendiente_fuente');assert.equal(calls,0);await checkDailyForecast(env,{now:new Date(+now+300000),forecast:forecast(),publish:async()=>{calls++;return {ok:true};}});assert.equal(calls,1);});

test('mensaje de pronóstico se publica SIN imagen y no repite al día siguiente de consulta',async()=>{
 const env={ALERTS:new KV()};let calls=0;
 const result=await checkDailyForecast(env,{now,forecast:forecast(),publish:async raw=>{
  calls++;assert.equal(raw.category,'pronostico_diario');
  assert.equal(raw.dailyForecast.periods.length,4);
  assert.ok(validateIncident(raw,+now));
  return {ok:true,alertId:'texto-inamhi',delivery:{failed:0,acceptedByPushService:1}};
 }});
 assert.equal(result.state,'publicado');
 assert.equal(result.graphicRequired,undefined);
 assert.equal(await env.ALERTS.get('forecast:graphic-meta:2026-10-15'),null);
 const second=await checkDailyForecast(env,{now:new Date(+now+300000),publish:async()=>{
  calls++;throw Error('El mensaje no debe repetirse');
 }});
 assert.equal(second.state,'ya_publicado');
 assert.equal(calls,1);
});

test('recomendaciones UV de prevención forman parte del pronóstico INAMHI, no alerta adicional',async()=>{
 const env={ALERTS:new KV()};
 let message;
 await checkDailyForecast(env,{now,forecast:forecast(),publish:async raw=>{
   message=raw;return {ok:true,delivery:{failed:0}};
 }});
 assert.equal(message.category,'pronostico_diario');
 assert.equal(message.dailyForecast.uv,9);
 for(const term of ['sombra','sombrero','protector solar','10h00 a 15h00']){
  assert.ok(message.body.includes(term),term);
  assert.ok(message.recommendation.includes(term),term);
 }
 assert.match(dailyForecastText(forecast()),/Índice UV previsto: 9/);
 assert.match(message.recommendation,/Protección UV muy alta/);
 assert.match(uvProtectionText(11),/extrema/);
 assert.match(uvProtectionText(7),/alta/);
 assert.doesNotMatch(uvProtectionText(null),/extrema/);
});
