import test from 'node:test';
import assert from 'node:assert/strict';
import {INAMHI_STATIONS,normalizeInamhiRain,runInamhiStations,inamhiRainStatus} from '../src/inamhi-stations.js';
import {advanceRainGroup,groupedRainAlert,RAIN_STATION_COUNT} from '../src/rain-group.js';
import {validateRainGroup} from '../src/rain-group-validation.js';
import {revalidatePendingRain} from '../src/rain-pending-guard.js';
import {rainReportText} from '../public/rain-report.js';
const station=INAMHI_STATIONS[0],now=new Date('2026-10-25T00:15:00Z');
const series=(value=25,date='2026-10-25T00:00:00Z')=>({series:[{code:'017140801h',name:'PRECIPITACION',description:'PRECIPITACION ACUMULADA HORARIA - SUM',units:'mm',measure_type:'SUM',data:[{date,value}]},{code:'017140801d',name:'PRECIPITACION',description:'PRECIPITACION ACUMULADA DIARIA - SUM',units:'mm',measure_type:'SUM',data:[{date:'2026-10-23T00:00:00Z',value:80}]}]});
const observation=(value,date='2026-10-25T00:00:00Z',cut=now)=>({...normalizeInamhiRain(series(value,date),station,cut),checkedAt:cut.toISOString()});
test('siete automáticas inequívocas (Puerto Limón M5286 y El Carmen M0160 incluidas); M0025 retirada',()=>{
 assert.equal(INAMHI_STATIONS.length,7);assert.equal(RAIN_STATION_COUNT,15);
 assert.deepEqual(INAMHI_STATIONS.map(s=>s.stationId),[65597,66907,66893,66892,63986,66899,64181]);
 assert.deepEqual(INAMHI_STATIONS.slice(5).map(s=>[s.code,s.entity,s.lat,s.lon]),[['M5286','CELEC-EP',-0.390667,-79.372314],['M0160','INAMHI',-0.259722,-79.426944]]);
 assert.ok(!INAMHI_STATIONS.some(s=>s.code==='M0025'));
 assert.equal(INAMHI_STATIONS.find(s=>s.code==='M5282').altitudeReported,0);
});
test('hora y diario separados con fecha; no deducir intensidad instantánea',()=>{
 const d=normalizeInamhiRain(series(),station,now);
 assert.equal(d.hourlyRain,25);assert.equal(d.rainRate,null);assert.equal(d.dailyRain,80);
 assert.equal(d.dailyObservedAt,'2026-10-23T00:00:00Z');assert.equal(d.dailyRainTimezone,null);
 assert.equal(d.periodMinutes,60);assert.equal(d.stale,false);
});
test('rechaza unidades y suma distintas, WRF, diarios solos y serie duplicada',()=>{
 for(const field of ['code','units','measure_type','description']){
  const p=series();p.series[0][field]='WRF';assert.equal(normalizeInamhiRain(p,station,now),null);
 }
 const p=series();p.series.shift();assert.equal(normalizeInamhiRain(p,station,now),null);
 const q=series();q.series.push(q.series[0]);assert.equal(normalizeInamhiRain(q,station,now),null);
});
test('lecturas inválidas no se convierten en cero ni recuperan una lluvia anterior',()=>{
 for(const value of [null,'25',-1,NaN,Infinity]){
  const p=series(value);p.series[0].data.unshift({date:'2026-10-24T23:00:00Z',value:80});
  const d=normalizeInamhiRain(p,station,now);assert.equal(d.hourlyRain,null);assert.equal(d.stale,true);
 }
 const p=series();p.series[0].data.push({date:p.series[0].data[0].date,value:50});
 assert.equal(normalizeInamhiRain(p,station,now).stale,true);
});
test('no alarma por datos viejos, futuros o el acumulado diario de 80 mm',()=>{
 for(const date of ['2026-10-24T21:00:00Z','2026-10-25T01:00:00Z']){
  const raw=observation(80,date);assert.equal(raw.stale,true);
  assert.equal(advanceRainGroup(null,[raw],+now).report,null);
 }
 for(const mm of [0,19.99])assert.equal(advanceRainGroup(null,[observation(mm)],+now).report,null);
});
test('ascensos 20/42/70; silencio en mismo nivel, descensos y recuperación al nivel avisado',()=>{
 let state=null;
 for(const [minute,value,wanted] of [[0,20,true],[60,25,false],[120,42,true],[180,70,true],[240,42,false],[300,70,false]]){
  const t=new Date(Date.parse('2026-10-25T00:00:00Z')+minute*60000),cut=new Date(+t+15*60000);
  const result=advanceRainGroup(state,[observation(value,t.toISOString(),cut)],+cut);state=result.state;
  assert.equal(!!result.report,wanted);
  if(result.report){const raw=groupedRainAlert(result.report);assert.ok(validateRainGroup(raw.rainReport,raw.observedAt));assert.ok(revalidatePendingRain(raw,state,+cut));}
 }
});
test('un reporte por consulta para las cinco estaciones y conserva lectura diaria fechada',()=>{
 const raw=INAMHI_STATIONS.map(s=>({...normalizeInamhiRain(series(25),s,now),checkedAt:now.toISOString()}));
 const {state,report}=advanceRainGroup(null,raw,+now);assert.equal(report.stations.length,7);
 assert.equal(state.sequence,1);assert.ok(validateRainGroup(report,report.generatedAt));
 const text=rainReportText(report);assert.match(text,/2026-10-23/);assert.match(text,/80/);assert.ok(text.length<3500);
 assert.equal(advanceRainGroup(state,raw,+now).report,null);
});
test('control de edad especial solo INAMHI: lecturas horarias de 90 min no son instantáneas',()=>{
 const raw=observation(25,'2026-10-24T23:00:00Z',new Date('2026-10-25T00:30:00Z'));
 const {state,report}=advanceRainGroup(null,[raw],Date.parse(raw.checkedAt));assert.ok(report);
 assert.ok(validateRainGroup(report,report.generatedAt));
 assert.ok(revalidatePendingRain(groupedRainAlert(report),state,Date.parse(raw.checkedAt)));
});
test('fallo parcial mantiene historial marcado, sin fingir lectura fresca ni enviar alertas',async()=>{
 const values=new Map();const env={ALERTS:{get:async k=>values.get(k)||null,put:async(k,v)=>values.set(k,JSON.parse(v))}};
 const good=await runInamhiStations(env,{now,read:async()=>series()});assert.equal(good.stations.length,7);
 const later=new Date(+now+6*60000);
 const partial=await runInamhiStations(env,{now:later,read:async()=>{throw Error('offline');}});
 assert.equal(partial.stations[0].hourlyRain,25);assert.equal(partial.stations[0].stale,true);
 const view=await inamhiRainStatus(env,later);assert.ok(view.stations.every(s=>s.stale));
 assert.equal(advanceRainGroup(null,view.stations,+later).report,null);
});

test('quince estaciones comparten un mensaje Telegram completo',async()=>{
 const {telegramMessage}=await import('../src/telegram-channel.js');
 const native=['ambient-1','ambient-2','ambient-3','ambient-5','ambient-6','public-garita5','public-santaclara4','public-concordia'].map(id=>({id,name:'Estación '+id,rainRate:25,hourlyRain:25,dailyRain:80,observedAt:'2026-10-25T00:00:00Z',checkedAt:now.toISOString(),stale:false,source:'https://ambientweather.net/'}));
 const other=INAMHI_STATIONS.map(s=>({...normalizeInamhiRain(series(25),s,now),checkedAt:now.toISOString()}));
 const {report}=advanceRainGroup(null,[...native,...other],+now);
 assert.equal(report.stations.length,15);const checked=validateRainGroup(report,report.generatedAt);assert.ok(checked);
 const message=telegramMessage({...groupedRainAlert(checked),id:'test-no-enviar'});
 assert.ok(message.length<=4000,'longitud: '+message.length);
 for(const s of [...native,...other])assert.ok(message.includes(s.name));
});
