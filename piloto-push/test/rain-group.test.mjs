import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceRainGroup,groupedRainRank,rainObservation,groupedRainAlert,NATIVE_RAIN_IDS,PUBLIC_RAIN_IDS} from '../src/rain-group.js';
import {rainReportText,rainNumber} from '../public/rain-report.js';
import {validateIncident} from '../src/validate-incident.js';
import {telegramMessage} from '../src/telegram-channel.js';
const base=Date.parse('2026-10-16T08:00:00Z');
const at=m=>new Date(base+m*60000).toISOString();
const obs=(id,n,m=0,extra={})=>({id,name:id,stale:false,rainRate:n,hourlyRain:99,dailyRain:76,
 dailyRainTimezone:'America/Guayaquil',observedAt:at(m),checkedAt:at(m),source:'https://monitor.cbsd.gob.ec/',...extra});
const one=(n,m=0,extra={})=>obs('ambient-6',n,m,extra);
function harness(){let state;return {step(m,readings){const result=advanceRainGroup(state,readings,base+m*60000);state=result.state;return result.report;},get state(){return state;},restore(x){state=JSON.parse(JSON.stringify(x));}};}
test('clasificación decimal exacta y límites, sin acumulado diario ni redondeo',()=>{
 for(const [value,rank] of [[0,0],[10.9,1],[10.9999,1],[11,2],[19.9,2],[20,3],[41.9,3],[42,4],[69.9,4],[70,5]]){
  assert.equal(groupedRainRank(value),rank);assert.equal(rainObservation(one(value),base).rank,rank);
 }
 assert.equal(groupedRainRank(null),null);assert.equal(groupedRainRank('20'),null);
 assert.equal(rainObservation(one(0,0,{dailyRain:1000}),base).rank,0);
 assert.equal(rainObservation(one(11,0,{hourlyRain:70}),base).intensity,11);
 assert.equal(rainNumber(10.99999),'10,9');
 // Un decimal, como la fuente (casos reales del 20–21 oct).
 for(const [v,txt] of [[37.795199999999994,'37,8'],[32.791399999999996,'32,8'],[22.8092,'22,8'],[83.3882,'83,4'],
   [21.081999999999997,'21,1'],[11.5,'11,5'],[19.999,'19,9'],[41.96,'41,9'],[69.95,'69,9'],[20,'20,0'],[0.04,'< 0,1'],[0,'0,0']])
  assert.equal(rainNumber(v),txt,String(v));
});
test('las lecturas menores de 20 mm/h no generan aviso y siguen visibles en estado',()=>{
 const h=harness();for(let m=0;m<20;m++)assert.equal(h.step(m,[one(19.999,m,{dailyRain:m*10})]),null);
 assert.equal(h.state.stations['ambient-6'].last.intensity,19.999);
 const r=h.step(20,[one(20,20)]);assert.ok(r);assert.equal(r.reasons[0].kind,'entry');
});
test('las ocho estaciones aplican 20 inclusivo y no 11 a 19,999, con categorías originales',()=>{
 const h=harness(),ids=[...NATIVE_RAIN_IDS,...PUBLIC_RAIN_IDS];
 const low=ids.map((id,i)=>obs(id,i%2?11:19.999));
 assert.equal(h.step(0,low),null);
 const r=h.step(1,ids.map((id,i)=>obs(id,i%2?20:19.999,1)));
 assert.ok(r);assert.equal(r.stations.length,4);
 assert.ok(r.reasons.every(x=>x.kind==='entry'&&x.to===3));
 for(const id of ids)assert.equal(h.state.stations[id].last.rank,id===ids.find((_,i)=>ids[i]===id&&i%2===1)?3:2);
 assert.equal(r.nextReminderAt,null);
});
test('no notificar descenso bajo 20 y migrar episodios antiguos sin alterar lecturas',()=>{
 const h=harness();assert.ok(h.step(0,[one(42)]));
 for(let i=1;i<=12;i++)assert.equal(h.step(i,[one(19.999,i)]),null,
  'descenso por debajo del umbral no debe generar alerta de lluvia leve');
 assert.equal(h.state.stations['ambient-6'].last.intensity,19.999);
 const legacy=harness();legacy.step(0,[one(20)]);
 const old=structuredClone(legacy.state);
 old.stations['ambient-6'].episode.hadReport=true;
 old.stations['ambient-6'].episode.notifiedRank=2;
 legacy.restore(old);
 assert.equal(legacy.step(1,[one(19.999,1)]),null);
 const report=legacy.step(2,[one(20,2)]);
 assert.equal(report.reasons[0].kind,'entry');
 assert.equal(report.reasons[0].to,3);
});
test('un reporte reúne intensidades independientes y ascensos simultáneos, sin promedios',()=>{
 const h=harness();let r=h.step(0,[one(25),obs('ambient-5',48),obs('public-concordia',5)]);
 assert.equal(r.stations.length,2);assert.deepEqual(r.stations.map(s=>s.intensity),[48,25]);
 assert.ok(!rainReportText(r).includes('public-concordia'));
 assert.equal(r.reasons.length,2);assert.equal(r.stations.filter(s=>s.trigger).length,2);
 assert.equal(r.nextReminderAt,null);
 r=h.step(1,[one(48,1),obs('ambient-5',70,1),obs('public-concordia',5,1)]);
 assert.equal(r.reasons.length,2);assert.ok(r.reasons.every(x=>x.kind==='rise'));assert.equal(r.nextReminderAt,null);
});
test('estaciones con lluvia leve no aparecen en Alertas ni Telegram si otra estación activa el reporte',()=>{
 const h=harness();
 const r=h.step(0,[obs('ambient-6',1.778,0,{name:'X-6 Alluriquín'}),
   obs('ambient-2',0.508,0,{name:'X-2 Abraham Calazacón'}),
   obs('public-garita5',1.803,0,{name:'Portón del Consejo Provincial'}),
   obs('ambient-5',20,0,{name:'X-7 Santa María del Toachi'})]);
 assert.ok(r,'la estación fuerte inicia el aviso');
 assert.deepEqual(r.stations.map(s=>s.id),['ambient-5']);
 assert.equal(r.reasons.length,1);
 assert.match(rainReportText(r),/Santa María del Toachi/);
 assert.doesNotMatch(rainReportText(r),/Alluriquín|Abraham Calazacón|Consejo Provincial|1,778|0,508|1,803/);
 const validated=validateIncident(groupedRainAlert(r),base);
 assert.ok(validated);
 const telegram=telegramMessage(validated);
 assert.match(telegram,/Santa María del Toachi/);
 assert.doesNotMatch(telegram,/Alluriquín|Abraham Calazacón|Consejo Provincial/);
 assert.equal(h.state.stations['ambient-6'].last.intensity,1.778,
   'el monitoreo sigue almacenando las lecturas leves');
});

test('los avisos ya existentes tampoco muestran estaciones leves ajenas al motivo del reporte',()=>{
 const h=harness();const r=h.step(0,[one(20)]);
 const old={...r,stations:r.stations.concat([{
  ...r.stations[0],id:'public-garita5',name:'Portón del Consejo Provincial',
  rank:1,intensity:1.803,trigger:false,closed:false
 }])};
 const shown=rainReportText(old);
 assert.match(shown,/ambient-6/);
 assert.doesNotMatch(shown,/Portón del Consejo Provincial|1,803/);
});

test('no hay recordatorios: solo avisos al superar categoría',()=>{
 for(const [value,interval] of [[20,30],[42,15],[70,10]]){
  const h=harness();assert.ok(h.step(0,[one(value)]));
  for(let m=1;m<=interval*2;m++)assert.equal(h.step(m,[one(value,m)]),null);
 }
});
test('nueva estación fuerte y ascenso inmediato no programan recordatorios',()=>{
 const h=harness();h.step(0,[one(20)]);const a=h.step(1,[one(20,1),obs('ambient-2',20,1)]);
 assert.equal(a.reasons[0].kind,'entry');assert.equal(a.nextReminderAt,null);
 const b=h.step(2,[one(42,2),obs('ambient-2',20,2)]);assert.equal(b.reasons[0].kind,'rise');assert.equal(b.nextReminderAt,null);
});
test('X-2: Muy fuerte a Fuerte no genera alerta ni al confirmarse el descenso',()=>{
 const h=harness();h.step(0,[obs('ambient-2',48,0)]);
 for(let m=1;m<=25;m++)assert.equal(h.step(m,[obs('ambient-2',25,m)]),null);
 assert.equal(h.state.stations['ambient-2'].last.rank,3);
 assert.equal(h.state.stations['ambient-2'].episode.notifiedRank,4);
 assert.equal(h.step(26,[obs('ambient-2',48,26)]),null,'rebote al máximo anterior no alerta');
 const rise=h.step(27,[obs('ambient-2',72,27)]);
 assert.equal(rise.reasons[0].kind,'rise');
 assert.equal(rise.reasons[0].to,5);
});
test('cese y caídas bajo 20 nunca originan notificación, sí quedan en el historial',()=>{
 const h=harness();h.step(0,[one(20),obs('ambient-2',11),obs('ambient-3',1)]);
 for(let m=1;m<=11;m++)assert.equal(h.step(m,[one(0,m),obs('ambient-2',0,m),obs('ambient-3',0,m)]),null);
 assert.equal(h.state.nextReminderAt,null);
 assert.equal(h.state.stations['ambient-6'].last.intensity,0);
 const recovered=h.step(12,[one(20,12)]);
 assert.ok(recovered);assert.equal(recovered.reasons[0].kind,'entry');
});
test('descensos sobre 20 solo actualizan lecturas sin mensaje',()=>{
 const h=harness();h.step(0,[one(42),obs('ambient-2',20)]);
 for(let m=1;m<=15;m++)assert.equal(h.step(m,[one(20,m),obs('ambient-2',0,m)]),null);
 assert.equal(h.state.stations['ambient-6'].last.intensity,20);
 assert.equal(h.state.stations['ambient-6'].episode.notifiedRank,4);
});
test('pausas menores de diez minutos mantienen el inicio, incluso a medianoche',()=>{
 const midnight=Date.parse('2026-10-16T04:55:00Z');let state;
 const step=(m,n,daily)=>{const t=new Date(midnight+m*60000).toISOString();const r=advanceRainGroup(state,[one(n,0,{observedAt:t,checkedAt:t,dailyRain:daily})],midnight+m*60000);state=r.state;return r.report;};
 const initial=step(0,20,70);for(let m=1;m<=6;m++)step(m,m<4?0:20,m<5?70:0);
 const r=step(7,42,3);assert.equal(r.stations[0].startedAt,initial.stations[0].startedAt);
 assert.equal(r.stations[0].dailyRain,3);assert.equal(r.stations[0].dailyPeriod,'ecuador_today');
 assert.doesNotMatch(rainReportText(r),/Tiempo observado/);assert.doesNotMatch(rainReportText(r),/24 horas/);
});
test('datos ausentes y vencidos no son cero; recuperación señala continuidad desconocida',()=>{
 const h=harness();h.step(0,[one(20)]);
 assert.equal(h.step(1,[]),null);assert.ok(h.state.stations['ambient-6'].episode.interrupted);
 assert.equal(h.step(31,[one(70,0,{checkedAt:at(31)})]),null);
 const r=h.step(32,[one(42,32)]);assert.equal(r.stations[0].interrupted,true);
 assert.doesNotMatch(rainReportText(r),/Tiempo observado|continuidad no comprobada/);
 assert.equal(r.stations[0].startedAt,at(0));
});
test('fuente sin tasa identifica media horaria; diario sin horario no se llama de hoy',()=>{
 const s=rainObservation(one(null,0,{hourlyRain:25,dailyRainTimezone:null}),base);
 assert.equal(s.intensity,25);assert.equal(s.intensityBasis,'hour_mean');assert.equal(s.dailyPeriod,'unverified');
 const r=advanceRainGroup(null,[one(null,0,{hourlyRain:25,dailyRainTimezone:'UTC'})],base).report;
 assert.match(rainReportText(r),/media de 1 h/);assert.match(rainReportText(r),/día de la fuente \(UTC\)/);assert.doesNotMatch(rainReportText(r),/Acumulado de hoy/);
});
test('reinicio mantiene episodio y categoría máxima notificada',()=>{
 const a=harness();a.step(0,[one(20)]);const b=harness();b.restore(a.state);
 assert.equal(b.step(1,[one(20,1)]),null);assert.equal(b.state.nextReminderAt,null);assert.equal(b.state.stations['ambient-6'].episode.startedAt,at(0));
});
test('ocho estaciones y motivaciones completas caben en Telegram, con categoría y fecha por estación',()=>{
 const ids=[...NATIVE_RAIN_IDS,...PUBLIC_RAIN_IDS],names=['RPAS · Ex Aeropuerto','Santa Martha · X-1','Abraham Calazacón · X-2','Santa María del Toachi · X-7','Alluriquín · X-6','Portón del Consejo Provincial','Plan Piloto','Concordia'];
 const r=advanceRainGroup(null,ids.map((id,i)=>obs(id,70+i,0,{name:names[i]})),base).report;
 const alert=groupedRainAlert(r),validated=validateIncident(alert,base);assert.ok(validated);assert.equal(validated.rainReport.stations.length,8);
 const msg=telegramMessage(validated);assert.ok(msg.length<4000,'No truncar datos de ocho estaciones');
 for(const name of names)assert.ok(msg.includes(name));assert.match(msg,/MOTIVA EL AVISO/);assert.match(msg,/no constituyen.*oficial/);
 const formatted=rainReportText(validated.rainReport);assert.equal((formatted.match(/Última lectura/g)||[]).length,8);
 assert.equal(validateIncident({...alert,rainReport:{...r,stations:[r.stations[0],r.stations[0]]}},base),null);
});
test('estado anterior con Mindo y Los Bancos se depura: ocho estaciones existentes más siete del visor INAMHI',()=>{
 const old={version:1,sequence:3,stations:{'public-mindo':{name:'Mindo'},'public-choco':{name:'Los Bancos'}},nextReminderAt:null};
 const {state}=advanceRainGroup(old,[],base);
 assert.equal(Object.keys(state.stations).length,15);
 assert.ok(!('public-mindo' in state.stations)&&!('public-choco' in state.stations));
});
test('lluvia que oscila alrededor de 20 mm/h no repite «ingresó en Fuerte»; se rearma tras 45 min por debajo',()=>{
 // Caso real X-6 (18 oct): 21,6 → 19 → 21,1 → 19 → 22,9 mm/h generaba cuatro ingresos.
 const h=harness();
 const first=h.step(0,[one(21.6)]);assert.equal(first.reasons[0].kind,'entry');
 let reports=0;
 for(let m=1;m<=24;m++){const r=h.step(m,[one(m%6<3?19:21.1,m)]);if(r){reports++;assert.notEqual(r.reasons[0].kind,'entry');}}
 assert.equal(reports,0,'las oscilaciones bajo 45 min no generan ingresos nuevos');
 // Un ascenso real de categoría sí se avisa de inmediato.
 const rise=h.step(25,[one(44,25)]);assert.equal(rise.reasons[0].kind,'rise');
 // 44 min por debajo de 20 mm/h todavía no rearman el aviso.
 const probe=harness();probe.restore(h.state);
 for(let m=26;m<=69;m++)probe.step(m,[one(15,m)]);
 const early=probe.step(70,[one(22,70)]);assert.ok(!early||early.reasons[0].kind!=='entry');
 // Tras 45 min seguidos por debajo de 20 mm/h, un nuevo cruce vuelve a ser ingreso.
 for(let m=26;m<=71;m++)h.step(m,[one(15,m)]);
 const again=h.step(72,[one(22,72)]);assert.equal(again.reasons[0].kind,'entry');
});


test('el aviso incluye temperatura y viento solo cuando constan en la lectura',()=>{
 const withData=advanceRainGroup(null,[one(44.4,0,{temperature:28.4,windSpeed:12.6,dailyRain:26.4})],base).report;
 const text=rainReportText(withData);
 assert.match(text,/🌡️ Temperatura: 28,4 °C/);
 assert.match(text,/💨 Viento: 12,6 km\/h/);
 assert.equal((text.match(/Acumulado/g)||[]).length,1);
 assert.doesNotMatch(text,/Tiempo observado/);
 const without=rainReportText(advanceRainGroup(null,[one(44.4)],base).report);
 assert.doesNotMatch(without,/Temperatura|💨 Viento/);
});
