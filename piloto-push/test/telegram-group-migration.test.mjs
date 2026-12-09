import test from 'node:test';
import assert from 'node:assert/strict';
import {queueTelegram,drainTelegram,diagnoseTelegramGroups} from '../src/telegram-channel.js';
class KV{data=new Map();async get(k,m){const v=this.data.get(k);return v==null?null:m==='json'?JSON.parse(v):v;}async put(k,v){this.data.set(k,v);}async delete(k){this.data.delete(k);}async list({prefix,limit}){return {keys:[...this.data.keys()].filter(k=>k.startsWith(prefix)).slice(0,limit).map(name=>({name}))};}}
const env=()=>({ALERTS:new KV(),TELEGRAM_ENABLED:'true',TELEGRAM_CHAT_ID:'-123',TELEGRAM_BOT_TOKEN:'123:abcdefghijklmnopqrstuv'});
const now=Date.now(),alert={id:'migration-test',test:false,category:'monitoreo_inactivo',title:'Sin datos',body:'Lectura antigua',location:'SAT 2',source:'BCB-SD',observedAt:new Date(now).toISOString(),recommendation:'Verificar'};
test('migración informada por Telegram conserva el mismo grupo y no reenvía al destino anterior',async()=>{
 const e=env(),targets=[];await queueTelegram(e,alert,now);
 const read=async(_u,o)=>{const b=JSON.parse(o.body);targets.push(b.chat_id);return targets.length===1?
  new Response(JSON.stringify({ok:false,error_code:400,parameters:{migrate_to_chat_id:-100456}}),{status:400}):new Response('{"ok":true}');};
 const result=await drainTelegram(e,{now,read});assert.equal(result.accepted,1);
 assert.deepEqual(targets,['-123','-100456']);assert.equal(e.TELEGRAM_CHAT_ID,'-123');
 assert.equal(await e.ALERTS.get('telegram:migration:-123'),'-100456');
 await queueTelegram(e,alert,now);await drainTelegram(e,{now,read});assert.equal(targets.length,2);
});
test('sin parámetro de migración no cambia el destino y registra causa controlada',async()=>{
 const e=env();await queueTelegram(e,alert,now);
 await drainTelegram(e,{now,read:async()=>new Response('{"ok":false,"error_code":400,"description":"Bad Request: chat not found"}',{status:400})});
 const job=await e.ALERTS.get('telegram:pending:migration-test:-123','json');
 assert.equal(job.lastErrorCode,400);assert.equal(job.lastErrorReason,'CHAT_NOT_FOUND');
 assert.equal(await e.ALERTS.get('telegram:migration:-123'),null);
});
test('dos avisos del mismo grupo reutilizan la migración sin otra escritura KV',async()=>{
 const e=env();const originalGet=e.ALERTS.get.bind(e.ALERTS),originalPut=e.ALERTS.put.bind(e.ALERTS);
 let writes=0;const targets=[];
 e.ALERTS.get=async(k,m)=>k.startsWith('telegram:migration:')?null:originalGet(k,m);
 e.ALERTS.put=async(k,v)=>{if(k.startsWith('telegram:migration:'))writes++;return originalPut(k,v);};
 await queueTelegram(e,alert,now);await queueTelegram(e,{...alert,id:'second'},now);
 await drainTelegram(e,{now,read:async(_u,o)=>{const id=JSON.parse(o.body).chat_id;targets.push(id);
  return id==='-123'?new Response('{"ok":false,"error_code":400,"parameters":{"migrate_to_chat_id":-100456}}',{status:400}):new Response('{"ok":true}');}});
 assert.equal(writes,1);assert.deepEqual(targets,['-123','-100456','-100456']);
});
test('diagnóstico de grupo no envía mensajes ni revela tokens o identidades',async()=>{
 const e=env();let calls=0;const d=await diagnoseTelegramGroups(e,{read:async(u)=>{
  calls++;assert.ok(u.endsWith('/getChat')||u.endsWith('/getChatMember'));return new Response('{"ok":true,"result":{"type":"group","status":"member"}}');}});
 assert.equal(calls,2);assert.equal(d.groups[0].member.status,'member');assert.equal(d.groups[0].type,'group');assert.equal(d.groups[0].ok,true);
 assert.ok(!JSON.stringify(d).includes(e.TELEGRAM_BOT_TOKEN));assert.equal(e.ALERTS.data.size,0);
});
