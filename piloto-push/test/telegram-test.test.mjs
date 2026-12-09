import test from "node:test";
import assert from "node:assert/strict";
import {testTelegramConnection} from "../src/telegram-test.js";
class KV{data=new Map();async get(k){return this.data.get(k)||null;}async put(k,v){this.data.set(k,v);}}
const env=()=>({ALERTS:new KV(),TELEGRAM_ENABLED:"true",TELEGRAM_BOT_TOKEN:"123:abcdefghijklmnopqrstuv",TELEGRAM_CHAT_IDS:"123,-456"});
const opts={runId:"connection-20261014-example",expectedChats:["123","-456"]};
test("prueba Telegram solo dos destinos confirmados y sin alertas de aplicación",async()=>{
 const e=env(),seen=[];
 const read=async(url,o)=>{seen.push({url,body:JSON.parse(o.body)});return new Response(JSON.stringify({ok:true,result:url.endsWith("getMe")?{username:"MonitoreoENOSSD_bot"}:{message_id:1}}));};
 const first=await testTelegramConnection(e,{...opts,read});
 assert.equal(first.accepted,2);assert.equal(seen.length,3);
 assert.deepEqual(seen.slice(1).map(x=>x.body.chat_id),["123","-456"]);
 assert.ok(seen.slice(1).every(x=>x.body.text.includes("PRUEBA DE CONEXIÓN")));
 const again=await testTelegramConnection(e,{...opts,read});assert.equal(again.skipped,true);assert.equal(seen.length,3);
 assert.ok([...e.ALERTS.data.keys()].every(k=>!k.startsWith("alert:")));
});
test("prueba Telegram rechaza destinos distintos y bot incorrecto sin enviar",async()=>{
 const e=env();
 const bad=await testTelegramConnection(e,{...opts,expectedChats:["123","-999"],read:()=>{throw Error("No consultar");}});
 assert.equal(bad.ok,false);
 let calls=0;
 const wrong=await testTelegramConnection(e,{...opts,read:async()=>{calls++;return new Response(JSON.stringify({ok:true,result:{username:"otro_bot"}}));}});
 assert.equal(wrong.ok,false);assert.equal(calls,1);
});
test("fallo Telegram no expone token ni repite automáticamente la prueba",async()=>{
 const e=env(),read=async()=>{throw Error(e.TELEGRAM_BOT_TOKEN);};
 const result=await testTelegramConnection(e,{...opts,read});
 assert.equal(result.ok,false);assert.ok(!JSON.stringify(result).includes(e.TELEGRAM_BOT_TOKEN));
 assert.equal((await testTelegramConnection(e,{...opts,read})).skipped,true);
});
