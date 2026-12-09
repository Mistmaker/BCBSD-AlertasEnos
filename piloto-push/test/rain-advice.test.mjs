import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceRainGroup,groupedRainAlert} from '../src/rain-group.js';
import {telegramMessage} from '../src/telegram-channel.js';
import {validateIncident} from '../src/validate-incident.js';
const now=Date.parse('2026-10-17T11:00:00Z');
const stamp=new Date(now).toISOString();
const station=value=>({id:'ambient-6',name:'Alluriquín',rainRate:value,
 dailyRain:68,dailyRainTimezone:'America/Guayaquil',observedAt:stamp,
 checkedAt:stamp,stale:false,source:'Estación BCB-SD'});
for(const [value,part] of [[20,'Lluvia fuerte'],[42,'Lluvia muy fuerte'],[70,'Lluvia extrema']]){
 test('recomendación contextual y canales oficiales para '+value+' mm/h',()=>{
  const report=advanceRainGroup(null,[station(value)],now).report;
  const raw=groupedRainAlert(report),alert=validateIncident(raw,now);
  assert.ok(alert);assert.ok(raw.recommendation.startsWith(part));
  assert.match(raw.recommendation,/canales oficiales del BCB-SD, INAMHI y la Secretaría Nacional de Gestión de Riesgos/);
  const body=telegramMessage(alert);
  assert.ok(body.endsWith('📌 RECOMENDACIÓN PREVENTIVA: '+alert.recommendation));
  assert.match(body,/68,0 mm/); // un decimal, como la fuente
  assert.match(body,/20|42|70/);
 });
}
