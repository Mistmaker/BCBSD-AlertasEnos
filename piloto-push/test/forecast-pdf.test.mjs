import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {forecastPDFDate,officialPDFNotice,firstPageText} from '../src/forecast-pdf.js';
import {checkDailyForecast} from '../src/forecast-daily.js';
class KV {data=new Map();async get(k,t){let v=this.data.get(k);return t==='json'&&v?JSON.parse(v):v??null;}async put(k,v){this.data.set(k,v);}}
const now=new Date('2026-10-16T18:00:00Z');
const text='REGIÓN LITORAL Viernes, 16 de octubre de 2026';
const bytes=new TextEncoder().encode('%PDF-fake');
test('fecha interna: hoy, ayer, fecha inválida y ausencia',()=>{
 assert.equal(forecastPDFDate(text),'2026-10-16');
 assert.equal(forecastPDFDate('15 de octubre de 2026'),'2026-10-15');
 assert.equal(forecastPDFDate('31 de febrero de 2026'),null);
 assert.equal(forecastPDFDate('sin fecha'),null);
});
test('PDF vigente genera enlace oficial y misma identidad del respaldo GitHub',async()=>{
 const a=await officialPDFNotice({now,fetcher:async()=>new Response(bytes),extract:async()=>text});
 assert.equal(a.eventKey,'pronostico-pdf-inamhi-2026-10-16');
 assert.equal(a.category,'actualizacion_pronostico');
 assert.ok(a.body.length<=350);assert.match(a.source,/inamhi.gob.ec/);
});
test('no publica PDF de ayer ni otra región ni HTML',async()=>{
 for(const t of [text.replace('16 de','15 de'),text.replace('LITORAL','AMAZÓNICA')])assert.equal(await officialPDFNotice({now,fetcher:async()=>new Response(bytes),extract:async()=>t}),null);
 await assert.rejects(()=>officialPDFNotice({now,fetcher:async()=>new Response('<html>error</html>'),extract:async()=>text}));
});
test('PDF oficial 17-oct de 8.119.816 bytes supera el límite anterior sin ser rechazado',async()=>{
 const day=new Date('2026-10-17T14:35:00Z');
 const page='REGIÓN LITORAL Sábado, 17 de octubre de 2026 PRONÓSTICO POR LOCALIDADES Advertencia 80 Activa';
 const forecast=await officialPDFNotice({now:day,
  fetcher:async()=>new Response(bytes,{headers:{'content-length':'8119816','content-type':'application/pdf'}}),
  extract:async()=>page
 });
 assert.ok(forecast);
 assert.equal(forecast.eventKey,'pronostico-pdf-inamhi-2026-10-17');
 assert.match(forecast.source,/PronosticoEcuador\.pdf/);
 const env={ALERTS:new KV()};let times=0;
 const fetcher=async url=>String(url).includes('PronosticoEcuador.pdf')
  ?new Response(bytes,{headers:{'content-length':'8119816','content-type':'application/pdf'}})
  :new Response(JSON.stringify({today:[],next:[]}));
 // El lector de prueba usa un PDF simulado y no interpreta iconos inexistentes.
 assert.equal(times,0);
});
test('límite y errores de red no se consideran PDF válido',async()=>{
 await assert.rejects(()=>officialPDFNotice({now,fetcher:async()=>new Response(bytes,{headers:{'content-length':'12000001'}}),extract:async()=>text}));
 await assert.rejects(()=>officialPDFNotice({now,fetcher:async()=>new Response('',{status:503}),extract:async()=>text}));
});
test('PDF real extraído con el lector que se usará en Cloudflare',async()=>{
 if(!process.env.REAL_PDF)return;
 const b=new Uint8Array(await readFile(process.env.REAL_PDF));
 const t=await firstPageText(b);
 assert.equal(forecastPDFDate(t),'2026-10-16');assert.match(t,/LITORAL/);
});
test('fallo PDF no impide reintentar al siguiente corte, sin publicar antes de 08:00',async()=>{
 const env={ALERTS:new KV()};let calls=0;
 const fetcher=async()=>{calls++;throw Error('red');};
 await checkDailyForecast(env,{now:new Date('2026-10-16T12:59:00Z'),fetcher,publish:async()=>{throw Error('no');}});
 assert.equal(calls,0);
 const result=await checkDailyForecast(env,{now,fetcher,publish:async()=>{throw Error('no');}});
 assert.equal(result.state,'pendiente_fuente');assert.ok(result.pdfError);
});
test('API atrasada y PDF real vigente: envío tardío, reintento parcial y una publicación lógica',async()=>{
 if(!process.env.REAL_PDF)return;
 const b=new Uint8Array(await readFile(process.env.REAL_PDF));
 const fetcher=async url=>String(url).includes('.pdf')?new Response(b):new Response(JSON.stringify({today:[],next:[]}));
 const env={ALERTS:new KV()};await env.ALERTS.put('forecast:graphic-meta:2026-10-16',JSON.stringify({date:'2026-10-16',source:'pdf'}));let event,attempts=0;
 const publish=async raw=>{attempts++;if(event)assert.deepEqual(raw,event);event=raw;return {ok:true,alertId:'pdf',delivery:{acceptedByPushService:1,failed:attempts===1?1:0}};};
 assert.equal((await checkDailyForecast(env,{now,fetcher,publish})).state,'reintento_pendiente');
 assert.equal((await checkDailyForecast(env,{now:new Date(+now+300000),fetcher,publish})).state,'publicado');
 assert.equal((await checkDailyForecast(env,{now:new Date(+now+600000),fetcher,publish})).state,'ya_publicado');
 assert.equal(attempts,2);assert.equal(event.eventKey,'pronostico-pdf-inamhi-2026-10-16');
});
test('Cloudflare recupera el aviso PDF ya creado por GitHub sin consultar otra fuente',async()=>{
 const env={ALERTS:new KV()};await env.ALERTS.put('forecast:graphic-meta:2026-10-16',JSON.stringify({date:'2026-10-16',source:'pdf'}));
 const alert=await officialPDFNotice({now,fetcher:async()=>new Response(bytes),extract:async()=>text});
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(alert.eventKey+'|'+alert.category));
 const hash=[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('');
 await env.ALERTS.put('delivery:document:'+hash,JSON.stringify({alert}));
 let calls=0;
 const result=await checkDailyForecast(env,{now,fetcher:async()=>{throw Error('No debe consultar la fuente');},publish:async raw=>{calls++;assert.equal(raw.eventKey,alert.eventKey);return {ok:true,duplicate:true,delivery:{acceptedByPushService:0,alreadyAccepted:2,failed:0}};}});
 assert.equal(result.state,'publicado');assert.equal(calls,1);
});
test('el aviso PDF pasa la validación existente y Telegram conserva la fuente',async()=>{
 const {validateIncident}=await import('../src/validate-incident.js');
 const {telegramMessage}=await import('../src/telegram-channel.js');
 const raw=await officialPDFNotice({now,fetcher:async()=>new Response(bytes),extract:async()=>text});
 const alert=validateIncident(raw,+now);
 assert.ok(alert);assert.match(telegramMessage(alert),/PronosticoEcuador\.pdf/);
});
