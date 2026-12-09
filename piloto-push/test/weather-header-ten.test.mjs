import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
const block=source.slice(source.indexOf('const PUBLIC_HEADER_STATIONS='),source.indexOf('function renderWeatherHeader('));
const ctx={};vm.createContext(ctx);vm.runInContext('const WEATHER_STATIONS=["ambient-1","ambient-2","ambient-3","ambient-5","ambient-6"];'+block,ctx);
const now=Date.parse('2026-10-16T01:30:00Z'),stamp=new Date(now).toISOString();
const native={report:{generatedAt:stamp,stations:['ambient-1','ambient-2','ambient-3','ambient-5','ambient-6'].map(id=>({id,observedAt:stamp,hourlyRainMm:0}))}};
const publicData={ok:true,checkedAt:stamp,stations:['public-garita5','public-santaclara4','public-concordia'].map(id=>({id,name:id,observedAt:stamp,stale:false,hourlyRain:0,rainRate:null}))};
test('resumen combina ocho estaciones con su lluvia individual sin modificar las fuentes',()=>{
 const before=JSON.stringify([native,publicData]);const data=structuredClone(publicData);data.stations[2].hourlyRain=14;
 const combined=ctx.combinedWeatherHeader(native,data,now);
 assert.equal(combined.expectedStationCount,8);assert.equal(combined.report.stations.length,8);
 assert.equal(combined.report.stations.find(s=>s.id==='public-concordia').hourlyRainMm,14);
 assert.equal(JSON.stringify([native,publicData]),before);
});
test('fuente complementaria caída no convierte lecturas faltantes en cero',()=>{
 assert.equal(ctx.combinedWeatherHeader(native,null,now).report.stations.length,5);
 const stale=structuredClone(publicData);stale.stations[0].stale=true;stale.stations[1].observedAt='2026-10-16T00:00:00Z';
 assert.equal(ctx.combinedWeatherHeader(native,stale,now).report.stations.length,6);
 const expired=structuredClone(publicData);expired.checkedAt='2026-10-16T00:00:00Z';
 assert.equal(ctx.combinedWeatherHeader(native,expired,now).report.stations.length,5);
 assert.equal(ctx.combinedWeatherHeader(null,publicData,now).report.stations.length,3);
});
