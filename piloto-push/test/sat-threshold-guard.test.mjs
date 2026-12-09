import test from 'node:test';
import assert from 'node:assert/strict';
import {nextRiverNotice,validSatCrossing,queuedSatStillCurrent} from '../src/river-notices.js';
import {validateIncident} from '../src/validate-incident.js';
import {drainTelegram} from '../src/telegram-channel.js';
const t=Date.parse('2026-10-25T01:00:00Z');
function event(){const r={};nextRiverNotice(r,'102',{level:2.48,when:new Date(t)},new Date(t));
 const c=nextRiverNotice(r,'102',{level:2.49,when:new Date(t+60000)},new Date(t+60000));return {r,alert:c.alert};}
test('cruce queda acreditado en la alerta que se guarda y recibe Telegram',()=>{
 const {alert}=event();assert.ok(validSatCrossing(alert.satCrossing,alert.observedAt));
 const saved=validateIncident(alert,t+60000);assert.deepEqual(saved.satCrossing,alert.satCrossing);
 assert.equal(validSatCrossing({...alert.satCrossing,toLevel:2.40,toBand:1},alert.observedAt),false);
});
test('migración elimina un aviso viejo por +10 cm dentro de banda',()=>{
 const r={mode:'damas-levels-v1',lastObserved:new Date(t).toISOString(),lastLevel:2.3,pendingRiver:{kind:'repeat',band:1,level:2.4,observedAt:new Date(t).toISOString()}};
 assert.equal(nextRiverNotice(r,'102',{level:2.4,when:new Date(t+60000)},new Date(t+60000)),null);
 assert.equal(r.pendingRiver,undefined);assert.equal(r.lastLevel,2.4);
});
test('revalidación descarta un cruce ya revertido antes de enviar Telegram',()=>{
 const {r,alert}=event();assert.equal(queuedSatStillCurrent(alert,r,t+60000),true);
 assert.equal(queuedSatStillCurrent(alert,{...r,lastLevel:2.40,lastObserved:new Date(t+120000).toISOString()},t+120000),false);
 assert.equal(queuedSatStillCurrent(alert,r,t+30*60000),false);
 assert.equal(queuedSatStillCurrent(alert,{...r,lastLevel:2.55,lastDirection:-1,lastObserved:new Date(t+120000).toISOString()},t+120000),false);
 assert.equal(queuedSatStillCurrent(alert,{...r,lastDirection:0,lastObserved:new Date(t+120000).toISOString()},t+120000),false);
});
test('cola SAT legada o cruce revertido se retiran sin enviar, preservando otros avisos',async()=>{
 for(const legacy of [true,false]){
  const {alert}=event();const map=new Map();
  const job={alert:{...alert,id:'sat-test'},chatId:'12345',recipientKey:'sat-test:12345',expiresAt:t+30*60000,nextAt:0};
  if(legacy)delete job.alert.satCrossing;
  map.set('telegram:pending:sat-test:12345',JSON.stringify(job));map.set('otro-aviso','conservar');
  map.set('native:state',JSON.stringify({sat:{'102':{lastLevel:2.4,lastObserved:new Date(t+120000).toISOString()}}}));
  const env={TELEGRAM_ENABLED:'true',TELEGRAM_BOT_TOKEN:'123456:'+'x'.repeat(30),TELEGRAM_CHAT_IDS:'12345',ALERTS:{
   get:async(k,f)=>{const v=map.get(k);return v===undefined?null:f==='json'?JSON.parse(v):v;},
   put:async(k,v)=>map.set(k,v),delete:async k=>map.delete(k),
   list:async()=>({keys:[{name:'telegram:pending:sat-test:12345'}]})}};
  let sent=0;await drainTelegram(env,{now:t+120000,read:async()=>{sent++;throw Error('No debe enviar');}});
  assert.equal(sent,0);assert.equal(map.has('telegram:pending:sat-test:12345'),false);assert.equal(map.get('otro-aviso'),'conservar');
 }
});
