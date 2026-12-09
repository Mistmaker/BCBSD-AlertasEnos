import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceRainGroup,groupedRainAlert} from '../src/rain-group.js';
import {revalidatePendingRain,rainMessageAboveThreshold} from '../src/rain-pending-guard.js';
import {validateIncident} from '../src/validate-incident.js';
const base=Date.parse('2026-10-17T11:00:00Z');
const at=m=>new Date(base+m*60000).toISOString();
const obs=(id,rate,m=0)=>({id,name:id,stale:false,rainRate:rate,dailyRain:80,
 dailyRainTimezone:'America/Guayaquil',checkedAt:at(m),observedAt:at(m),source:'BCB-SD'});
test('filtra estaciones que han descendido del umbral al reintentar Push/Telegram',()=>{
 const starting=advanceRainGroup(null,[obs('ambient-6',48),obs('public-concordia',24)],base);
 const pending=groupedRainAlert(starting.report);
 const newer=advanceRainGroup(starting.state,[obs('ambient-6',11,1),obs('public-concordia',24,1)],base+60000);
 const checked=revalidatePendingRain(pending,newer.state,base+60000);
 assert.ok(checked);
 assert.deepEqual(checked.rainReport.stations.map(s=>s.id),['public-concordia']);
 assert.ok(checked.rainReport.stations.every(s=>s.intensity>=20));
 assert.ok(checked.rainReport.reasons.every(x=>x.id==='public-concordia'));
 assert.ok(validateIncident(checked,base+60000));
 assert.ok(!checked.body.includes('ambient-6'));
});
test('si todas las estaciones caen bajo 20 se cancela el reporte pendiente',()=>{
 const starting=advanceRainGroup(null,[obs('ambient-6',42)],base);
 const pending=groupedRainAlert(starting.report);
 const newer=advanceRainGroup(starting.state,[obs('ambient-6',11,1)],base+60000);
 assert.equal(revalidatePendingRain(pending,newer.state,base+60000),null);
 assert.equal(newer.report,null);
 assert.equal(newer.state.nextReminderAt,null);
});
test('datos antiguos, intensidad inicial inferior y recordatorio legado no pasan el filtro',()=>{
 const first=advanceRainGroup(null,[obs('ambient-6',20)],base);
 const pending=groupedRainAlert(first.report);
 assert.equal(revalidatePendingRain(pending,first.state,base+31*60000),null);
 assert.equal(rainMessageAboveThreshold({...pending,level:'moderada'}),false);
 const legacy={...pending,rainReport:{...pending.rainReport,stations:[{...pending.rainReport.stations[0],intensity:11,rank:2}]}};
 assert.equal(rainMessageAboveThreshold(legacy),false);
 assert.equal(validateIncident(legacy,base),null);
});
test('un ascenso de categoría válida activa nuevo aviso inmediato sin promediar fuentes',()=>{
 const first=advanceRainGroup(null,[obs('ambient-6',20),obs('public-concordia',19.99)],base);
 assert.equal(first.report.stations.length,1);
 const second=advanceRainGroup(first.state,[obs('ambient-6',42,1),obs('public-concordia',20,1)],base+60000);
 assert.equal(second.report.reasons.length,2);
 assert.ok(second.report.reasons.some(x=>x.kind==='rise'&&x.id==='ambient-6'));
 assert.ok(second.report.reasons.some(x=>x.kind==='entry'&&x.id==='public-concordia'));
 assert.equal(second.report.stations.length,2);
 assert.equal(second.report.nextReminderAt,null);
});

test('rechaza por todos los canales reportes heredados de descenso y recordatorio',()=>{
 const first=advanceRainGroup(null,[obs('ambient-6',42)],base);
 const pending=groupedRainAlert(first.report);
 for(const reason of [
  {id:'ambient-6',kind:'decrease',from:4,to:3,text:'disminuyó de Muy fuerte a Fuerte'},
  {kind:'reminder',text:'Seguimiento programado de lluvia vigente'}
 ]){
  const legacy={...pending,rainReport:{...pending.rainReport,reasons:[reason]}};
  assert.equal(revalidatePendingRain(legacy,first.state,base),null);
  assert.equal(rainMessageAboveThreshold(legacy),false);
  assert.equal(validateIncident(legacy,base),null);
 }
});
test('un ascenso declarado sin aumento real de categoría se rechaza',()=>{
 const first=advanceRainGroup(null,[obs('ambient-6',42)],base);
 const pending=groupedRainAlert(first.report);
 const forged={...pending,rainReport:{...pending.rainReport,reasons:[
  {id:'ambient-6',kind:'rise',from:4,to:4,text:'ascenso falso'}]}};
 assert.equal(rainMessageAboveThreshold(forged),false);
 assert.equal(validateIncident(forged,base),null);
});
