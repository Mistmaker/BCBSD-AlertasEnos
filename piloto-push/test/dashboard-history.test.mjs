import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captureDashboard,dashboardStats} from '../src/dashboard-history.js';
class KV{data=new Map();async get(k,t){const v=this.data.get(k);return t==='json'&&v?JSON.parse(v):v??null;}async put(k,v){this.data.set(k,v);}}
test('dashboard: mm/h actual por estación y serie de lluvia de las últimas 24 h',async()=>{
 const env={ALERTS:new KV()};
 const at=iso=>new Date(iso);
 for(const [t,h,d] of [['2026-10-18T19:00:00Z',2.5,10],['2026-10-18T20:00:00Z',6.1,15]]){
  await env.ALERTS.put('native:weather-visual',JSON.stringify({stations:[{id:'ambient-2',name:'X-1 Santa Martha',observedAt:t,hourlyRainMm:h,dailyRainMm:d}]}));
  await captureDashboard(env,{now:at(t)});
 }
 const s=await dashboardStats(env,{now:at('2026-10-18T20:05:00Z')});
 const st=s.stations.find(x=>x.id==='ambient-2');
 assert.equal(st.latestDaily,15);assert.equal(st.latestHourly,6.1);
 assert.deepEqual(s.hourly24.map(x=>[x.hour,x.mm]),[['14',2.5],['15',6.1]]);
 const later=await dashboardStats(env,{now:at('2026-10-19T21:00:00Z')});
 assert.equal(later.hourly24.length,0);
});

test('histórico anual: promedio cantonal mensual sin duplicar lecturas del mismo día',async()=>{
 const {dashboardYear}=await import('../src/dashboard-history.js');
 const env={ALERTS:new KV()};
 const put=async(t,list)=>{await env.ALERTS.put('native:weather-visual',JSON.stringify({stations:list.map(([id,d])=>({id,name:id,observedAt:t,hourlyRainMm:1,dailyRainMm:d}))}));await captureDashboard(env,{now:new Date(t)});};
 await put('2026-10-18T15:00:00Z',[['ambient-1',10],['ambient-2',20]]);
 await put('2026-10-18T16:00:00Z',[['ambient-1',12],['ambient-2',30]]); // mismo día: se toma el máximo
 await put('2026-10-19T15:00:00Z',[['ambient-1',8]]);
 const y=await dashboardYear(env,{now:new Date('2026-10-19T16:00:00Z')});
 assert.equal(y.year,2026);assert.deepEqual(y.years,[2026]);
 const oct=y.months[9];
 assert.equal(oct.stations,2);
 assert.equal(oct.mm,((12+8)+30)/2);
 assert.equal(y.months[0].mm,null);assert.equal(y.months[10].mm,null);
});

test('tarjetas: hora pico de hoy y promedio de ayer para comparar',async()=>{
 const env={ALERTS:new KV()};
 const put=async(t,list)=>{await env.ALERTS.put('native:weather-visual',JSON.stringify({stations:list.map(([id,h,d])=>({id,name:id,observedAt:t,hourlyRainMm:h,dailyRainMm:d}))}));await captureDashboard(env,{now:new Date(t)});};
 await put('2026-10-18T15:00:00Z',[['ambient-1',0,10],['ambient-2',0,30]]);
 await put('2026-10-19T12:10:00Z',[['ambient-1',9.5,12]]);
 await put('2026-10-19T14:10:00Z',[['ambient-1',2,14]]);
 const s=await dashboardStats(env,{now:new Date('2026-10-19T14:20:00Z')});
 assert.equal(s.yesterdayMean,20);assert.equal(s.yesterdayStations,2);
 assert.equal(s.stations.find(x=>x.id==='ambient-1').peakHour,'07');
});
