import test from "node:test";
import assert from "node:assert/strict";
import {checkDailyReport,buildDailyReport,observationText,nextDailyAt} from "../src/daily-report.js";
import {FORECAST_SOURCE} from "../src/inamhi-forecast.js";
import {validateIncident,REPORT_SECTIONS} from "../src/validate-incident.js";
const at=iso=>new Date(iso),morning=at("2026-10-12T08:00:00-05:00");
class KV{
  constructor(){this.values=new Map();}
  async get(k,mode){const v=this.values.get(k);return v==null?null:mode==="json"?JSON.parse(v):v;}
  async put(k,v){this.values.set(k,v);}
}
const env=()=>({ALERTS:new KV()});
const fc=(day="2026-10-12",now=morning)=>({date:day,location:"Santo Domingo",source:FORECAST_SOURCE,
  checkedAt:now.toISOString(),periods:[{name:"Mañana",condition:"Nublado"},{name:"Noche",condition:"Lluvia ocasional"}],
  temperatureMin:23,temperatureMax:30.5,uv:7});
async function readings(e,now=morning,mm=2){
  await e.ALERTS.put("native:weather-visual",JSON.stringify({generatedAt:now.toISOString(),stations:[
    {id:"ambient-1",name:"Estación Santa Martha",hourlyRainMm:mm,observedAt:now.toISOString()}]}));
  await e.ALERTS.put("native:state",JSON.stringify({sat:{"101":{lastLevel:1.2,lastObserved:now.toISOString()}}}));
}
test("antes de08Ecuador no publica, a08 publica informe del día",async()=>{
  const e=env(),sent=[];
  const publish=async value=>{sent.push(value);return {alertId:"id",delivery:{acceptedByPushService:1}};};
  const before=await checkDailyReport(e,{now:at("2026-10-12T07:59:00-05:00"),publish});
  assert.equal(before.skipped,true);assert.equal(sent.length,0);
  assert.equal(before.nextAt,"2026-10-12T13:00:00.000Z");
  await checkDailyReport(e,{now:morning,publish});
  assert.equal(sent.length,1);assert.equal(sent[0].eventKey,"reporte-diario-2026-10-12");
  assert.equal((await e.ALERTS.get("daily:latest","json")).date,"2026-10-12");
});
test("pronóstico y observación son apartados separados y siete campos pasan validación real",async()=>{
  const e=env();await readings(e);await e.ALERTS.put("forecast:latest",JSON.stringify(fc()));
  let captured;
  await checkDailyReport(e,{now:morning,publish:async value=>{
    captured=value;assert.ok(validateIncident(value,morning.getTime()));
    return {alertId:"id",delivery:{acceptedByPushService:1}};
  }});
  const report=captured.report;
  assert.match(report.situacion,/OBSERVACIONES BCB-SD/);
  assert.match(report.situacion,/2,0 mm/);assert.match(report.situacion,/SAT 2: 1\.20 m/);
  assert.doesNotMatch(report.situacion,/Noche: Lluvia ocasional/);
  assert.match(report.tendencia,/PRONÓSTICO INAMHI DEL 12 oct 2026/);
  assert.match(report.tendencia,/Noche: Lluvia ocasional/);assert.match(report.tendencia,/no es lluvia observada/);
  assert.doesNotMatch(report.tendencia,/2,0 mm|1\.20 m/);
  for(const field of REPORT_SECTIONS){
    assert.ok(report[field].length>0 && report[field].length<=550);
    assert.equal(validateIncident({...captured,report:{...report,[field]:""}},morning.getTime()),null,
      "Validación debe exigir sección "+field);
  }
});
test("reintentos conservan clave del día y callback deduplica recepción existente",async()=>{
  const e=env(),keys=[];let accepted=false;
  const publish=async value=>{
    keys.push(value.eventKey);
    if(accepted)return {duplicate:true,alertId:"same",delivery:{acceptedByPushService:0}};
    accepted=true;return {alertId:"same",delivery:{acceptedByPushService:1}};
  };
  const first=await checkDailyReport(e,{now:morning,publish});
  const next=await checkDailyReport(e,{now:at("2026-10-12T08:05:00-05:00"),publish});
  assert.equal(first.accepted,1);assert.equal(next.duplicate,true);assert.equal(next.accepted,0);
  assert.deepEqual(keys,["reporte-diario-2026-10-12","reporte-diario-2026-10-12"]);
});
test("pronóstico tardío actualiza pendiente conservando observaciones y corte original",async()=>{
  const e=env(),sent=[];await readings(e);
  const publish=async value=>{sent.push(structuredClone(value));return {alertId:"same",duplicate:sent.length>1};};
  await checkDailyReport(e,{now:morning,publish});
  assert.match(sent[0].report.tendencia,/pendiente de actualización/);
  const later=at("2026-10-12T08:10:00-05:00");await readings(e,later,17);
  await e.ALERTS.put("forecast:latest",JSON.stringify(fc("2026-10-12",later)));
  await checkDailyReport(e,{now:later,publish});
  assert.match(sent[1].report.tendencia,/PRONÓSTICO INAMHI DEL 12 oct 2026/);
  assert.equal(sent[1].report.situacion,sent[0].report.situacion);
  assert.equal(sent[1].report.generatedAt,sent[0].report.generatedAt);
  assert.equal(sent[1].eventKey,sent[0].eventKey);
  assert.equal((await e.ALERTS.get("daily:latest","json")).forecastUpdatedAt,later.toISOString());
});
test("mañana siguiente utiliza otra clave y nunca presenta pronóstico de ayer",async()=>{
  const e=env(),sent=[];await e.ALERTS.put("forecast:latest",JSON.stringify(fc()));
  const publish=async value=>{sent.push(value);return {delivery:{acceptedByPushService:1}};};
  await checkDailyReport(e,{now:morning,publish});
  await checkDailyReport(e,{now:at("2026-10-13T08:00:00-05:00"),publish});
  assert.equal(sent[1].eventKey,"reporte-diario-2026-10-13");
  assert.notEqual(sent[0].eventKey,sent[1].eventKey);
  assert.match(sent[1].report.tendencia,/pendiente de actualización/);
  assert.doesNotMatch(sent[1].report.tendencia,/2026-10-12|Noche: Lluvia ocasional/);
});
test("sin sensores frescos no infiere cero lluvia, río estable ni ausencia de emergencias",async()=>{
  const e=env();await readings(e,at("2026-10-12T07:00:00-05:00"));
  const current=await buildDailyReport(e,morning);
  assert.match(current.report.situacion,/SAT 2: sin lectura vigente/);
  assert.match(current.report.situacion,/SAT 3: sin lectura vigente/);
  assert.doesNotMatch(current.report.situacion,/2,0 mm|1\.20 m|0,0 mm|río estable/);
  assert.match(current.report.novedades,/no significa que las vías estén habilitadas/);
  const text=observationText(null,null,morning);
  assert.equal((text.match(/sin lectura vigente/g)||[]).length,7);
});
test("nextDailyAt convierte08Ecuador en13UTC y respeta fecha local cerca de medianoche",()=>{
  assert.equal(nextDailyAt(at("2026-10-13T01:00:00Z")),"2026-10-13T13:00:00.000Z");
  assert.equal(nextDailyAt(at("2026-10-13T05:00:00Z")),"2026-10-13T13:00:00.000Z");
  assert.equal(nextDailyAt(morning),"2026-10-13T13:00:00.000Z");
});
test("primer envío rechazado conserva corte08 para reintento posterior",async()=>{
  const e=env();await readings(e);
  const original=await buildDailyReport(e,morning);
  await assert.rejects(checkDailyReport(e,{now:morning,publish:async()=>{throw Error("Push no disponible");}}),/Push no disponible/);
  const later=at("2026-10-12T08:05:00-05:00");await readings(e,later,17);
  let captured;
  await checkDailyReport(e,{now:later,publish:async value=>{
    captured=value;return {delivery:{acceptedByPushService:1}};
  }});
  assert.equal(captured.report.generatedAt,morning.toISOString());
  assert.equal(captured.report.situacion,original.report.situacion);
});
test('reporte diario: nivel SAT con su clasificación de la escala aprobada, formato numérico sin cambios',()=>{
  const now=new Date('2026-10-21T13:00:00Z'),at='2026-10-21T12:55:00Z';
  const t=v=>observationText(null,{sat:{'101':{lastLevel:v,lastObserved:at}}},now);
  assert.match(t(1.99),/SAT 2: 1\.99 m, ⚪ nivel habitual/);
  assert.match(t(2.0),/SAT 2: 2\.00 m, 🟡 alerta amarilla/);
  assert.match(t(2.49),/SAT 2: 2\.49 m, 🟠 alerta naranja/);
  assert.match(t(3.0),/SAT 2: 3\.00 m, 🔴 alerta roja, alistamiento comunitario/);
  assert.match(t(4.0),/SAT 2: 4\.00 m, 🔴🚨 creciente extrema, evacuación inminente/);
});
