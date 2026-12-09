import test from 'node:test';
import assert from 'node:assert/strict';
import {weatherSnapshot,weatherSnapshotText} from '../src/weather-snapshot.js';
import {parseWeather,runNativeMonitor} from '../src/native-monitor.js';
import {validateIncident} from '../src/validate-incident.js';
import {telegramMessage} from '../src/telegram-channel.js';
const when='2026-10-14T18:00:00.000Z';
const raw={id:'ambient-6',name:'Estación X-6 Alluriquín - BCBSD',location:'Alluriquín',
 stale:false,observedAt:when,hourlyRain:11,dailyRain:14.5,temperature:28.4,humidity:73,
 windSpeed:3.2,windGust:10.4,pressure:948};
class KV{data=new Map();async get(k,m){const v=this.data.get(k);return v==null?null:m==='json'?JSON.parse(v):v;}async put(k,v){this.data.set(k,v);}}
test('valores numéricos se conservan y presentación usa unidades y coma decimal',()=>{
 const s=weatherSnapshot(raw,when),text=weatherSnapshotText(s);
 for(const item of ['Temperatura: 28,4 °C','Humedad: 73 %','Lluvia hora: 11,0 mm/h','Lluvia diaria: 14,5 mm',
  'Viento: 3,2 km/h','Ráfaga: 10,4 km/h','Presión: 948,0 hPa'])assert.ok(text.includes(item),item);
 assert.equal(s.temperature,raw.temperature);assert.equal(s.pressure,raw.pressure);assert.equal(s.observedAt,when);
});
test('campos ausentes o inválidos no se rellenan con cero; cero medido sí se conserva',()=>{
 const s=weatherSnapshot({...raw,temperature:null,humidity:120,windSpeed:'3.2',windGust:0,pressure:0},when);
 assert.equal(s.temperature,null);assert.equal(s.humidity,null);assert.equal(s.windSpeed,null);
 assert.equal(s.pressure,null);assert.equal(s.windGust,0);
 assert.match(weatherSnapshotText(s),/Temperatura: No disponible/);assert.match(weatherSnapshotText(s),/Ráfaga: 0,0 km\/h/);
 assert.equal(weatherSnapshot({hourlyRain:0},when),null);
});
test('la alerta transporta los datos de la estación y de esa lectura, sin alterar umbrales',async()=>{
 const env={ALERTS:new KV()},sent=[];
 const result=await runNativeMonitor(env,{now:new Date(when),fetchJson:async url=>url.includes('weather.php')?{devices:[{...raw,hourlyRain:20}]}:{status:'failed'},
  publish:async a=>{sent.push(a);return {ok:true,delivery:{acceptedByPushService:1,failed:0}};}});
 assert.equal(sent.length,1);assert.equal(sent[0].category,'lluvia');assert.equal(sent[0].level,'fuerte');
 assert.equal(sent[0].weatherSnapshot.observedAt,when);assert.equal(sent[0].weatherSnapshot.temperature,28.4);
 const saved=validateIncident(sent[0],Date.parse(when));assert.equal(saved.weatherSnapshot.pressure,948);
 const text=telegramMessage(saved);assert.match(text,/Temperatura: 28,4 °C/);assert.match(text,/Presión: 948,0 hPa/);
 assert.equal(result.candidates,1);
});
test('lector y validador rechazan fichas de otra hora y mantienen alertas anteriores sin ficha',()=>{
 assert.ok(parseWeather(raw,new Date(when)).weatherSnapshot);
 assert.equal(parseWeather({...raw,observedAt:'2026-10-14T12:00:00Z'},new Date(when)),null);
 const base={verified:true,category:'lluvia',importance:'alta',level:'moderada',eventKey:'lluvia-test',
  title:'Aviso',body:'Medición',location:'Alluriquín',source:'BCB-SD',observedAt:when,recommendation:'Vigilar'};
 assert.equal(validateIncident(base,Date.parse(when)).weatherSnapshot,undefined);
 const other={...base,weatherSnapshot:{...weatherSnapshot(raw,when),observedAt:'2026-10-13T18:00:00Z'}};
 assert.equal(validateIncident(other,Date.parse(when)).weatherSnapshot,undefined);
});
