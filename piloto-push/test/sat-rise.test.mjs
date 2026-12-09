import test from "node:test";
import assert from "node:assert/strict";
import {runNativeMonitor} from "../src/native-monitor.js";
class KV{
  constructor(){this.data=new Map();}
  async get(key,format){const value=this.data.get(key);return value===undefined?null:format==="json"?JSON.parse(value):value;}
  async put(key,value){this.data.set(key,value);}
}
const origin=new Date("2026-10-12T19:20:00Z");
const satDate=t=>new Intl.DateTimeFormat("en-GB",{timeZone:"America/Guayaquil",
  day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false})
  .format(t).replace(",","").replace(" ","-").replace(" ","-");
function readings(time,levels){
  const stamp=satDate(time);
  return async url=>url.includes("weather.php")?{devices:["ambient-1","ambient-2","ambient-3","ambient-5","ambient-6"]
    .map(id=>({id,name:id,stale:false,observedAt:time.toISOString(),hourlyRain:0}))}
    :{status:"success",locid:url.includes("101")?101:102,timestamp:stamp,
      variables:{"NIVEL DE AGUA":{value:levels[url.includes("101")?0:1]}}};
}
function monitor(env,minute,levels,publish,measuredMinute=minute){
  const now=new Date(origin.getTime()+minute*60000);
  const measured=new Date(origin.getTime()+measuredMinute*60000);
  return runNativeMonitor(env,{now,fetchJson:readings(measured,levels),publish});
}

test('SAT integrado: 2,49 m y cada 10 cm de ascenso, sin amarillos ni descensos',async()=>{
 const env={ALERTS:new KV()},sent=[];const publish=async a=>{sent.push(a);return {ok:true,delivery:{acceptedByPushService:1,failed:0}};};
 for(const [i,levels] of [[2.0,2.0],[2.4,2.4],[2.49,2.49],[2.58,2.58],[2.59,2.59],[2.69,2.69],[2.4,2.4],[2.49,2.49]].entries())await monitor(env,i,levels,publish);
 assert.equal(sent.length,8);assert.ok(sent.every(a=>a.category==='ascenso_sat'&&a.level!=='rio_aviso'));
 assert.ok(sent.every(a=>/^sat-(101|102)-ascenso-\d+$/.test(a.eventKey)));
});
test('entrega parcial reintenta el mismo evento sin duplicar lecturas iguales',async()=>{
 const env={ALERTS:new KV()},calls=[];let failed=1;
 const publish=async a=>{calls.push(a);return {ok:true,delivery:{acceptedByPushService:1,failed}};};
 await monitor(env,0,[2.48,1],publish);await monitor(env,1,[2.49,1],publish);
 failed=0;await monitor(env,2,[2.49,1],publish,1);
 assert.equal(calls.length,2);assert.equal(calls[0].eventKey,calls[1].eventKey);
 await monitor(env,3,[2.58,1],publish);assert.equal(calls.length,2);
 await monitor(env,4,[2.59,1],publish);assert.equal(calls.length,3);
});
test('reinicio conserva referencia de 10 cm desde el último aviso',async()=>{
 const env={ALERTS:new KV()},sent=[];const publish=async a=>{sent.push(a);return {delivery:{acceptedByPushService:1}};};
 await monitor(env,0,[2.48,1],publish);await monitor(env,1,[2.49,1],publish);
 const copy={ALERTS:new KV()};copy.ALERTS.data=new Map(env.ALERTS.data);
 await monitor(copy,2,[2.58,1],publish);assert.equal(sent.length,1);
 await monitor(copy,3,[2.59,1],publish);assert.equal(sent.length,2);
});
test('informe sin envío no consume ascenso ni referencia de antirrepetición',async()=>{
 const env={ALERTS:new KV()},sent=[];const publish=async a=>{sent.push(a);return {delivery:{acceptedByPushService:1}};};
 await monitor(env,0,[1,1],publish);const now=new Date(origin.getTime()+60000);
 await runNativeMonitor(env,{now,reportOnly:true,fetchJson:readings(now,[2.5,1])});
 assert.equal((await env.ALERTS.get('native:state','json')).sat['101'].lastLevel,1);
 await monitor(env,1,[2.5,1],publish);assert.equal(sent.length,1);
});
