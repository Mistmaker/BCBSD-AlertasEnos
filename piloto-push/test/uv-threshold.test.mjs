import test from 'node:test';
import assert from 'node:assert/strict';
import {runNativeMonitor} from '../src/native-monitor.js';
class KV {
  data=new Map();
  async get(k,format){const v=this.data.get(k);return v===undefined?null:format==='json'?JSON.parse(v):v;}
  async put(k,v){this.data.set(k,v);}
}
const start=Date.parse('2026-10-14T17:00:00Z');
const ids=['ambient-1','ambient-2','ambient-3','ambient-5','ambient-6'];
async function cycle(env,uv,minute=0,extra={},publish){
  const now=new Date(start+minute*60000);
  return runNativeMonitor(env,{now,fetchJson:async url=>url.includes('weather.php')?{devices:ids.map(id=>({id,name:id,location:'Santo Domingo',stale:false,hourlyRain:0,observedAt:now.toISOString(),...(id==='ambient-1'?{uv,...extra}:{})}))}:{status:'success',locid:url.endsWith('101')?101:102,
    timestamp:'14-Oct-2026 '+new Date(now.getTime()-5*3600000).toISOString().slice(11,19),
    variables:{'NIVEL DE AGUA':{value:0.9}}},publish:publish|| (async()=>({delivery:{acceptedByPushService:1,failed:0}}))});
}
test('UV: mediciones no generan notificaciones individuales ni reintentos',async()=>{
 const env={ALERTS:new KV()};let calls=0;
 for(const [i,value] of [0,6.9,7,8,11,6.9,9].entries()){
  const result=await cycle(env,value,i,{},async()=>{calls++;return {delivery:{acceptedByPushService:1}};});
  assert.equal(result.uv.threshold,7);
  assert.equal(result.uv.comparison,'>=');
 }
 assert.equal(calls,0);
 const stale=await cycle(env,9,10,{stale:true},async()=>{calls++;});
 assert.equal(calls,0);
 assert.equal(stale.uv.verifiedStations,0);
});
test('UV: diagnóstico muestra campos ausentes sin asumir cero',async()=>{
  const result=await cycle({ALERTS:new KV()},undefined);
  assert.equal(result.uv.verifiedStations,0);assert.deepEqual(result.uv.missingStations,ids);
});
