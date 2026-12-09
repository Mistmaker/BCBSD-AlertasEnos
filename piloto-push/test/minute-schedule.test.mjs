import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import vm from "node:vm";
const source=await readFile(new URL("../src/worker.js",import.meta.url),"utf8");
const handler=source.slice(source.lastIndexOf("async scheduled("),source.indexOf("\n};", source.lastIndexOf("async scheduled("))).trim();
async function execute(minute,{failSensors=false,seconds=37,hour="11"}={}){
  const calls=[],logs=[];
  const summary={sources:{weather:5,sat2:true,sat3:true},errors:[],delivery:[]};
  const worker=vm.runInNewContext("({"+handler+"})",{
    Date,Promise,console:{info:(...args)=>logs.push(args),error:()=>{}},
    runNativeMonitor:async(_,options)=>{
      calls.push({kind:"sensors",at:options.now.toISOString()});
      if(failSensors)throw Error("sensor unavailable");
      return summary;
    },
    checkOfficialWarnings:async()=>{calls.push({kind:"official"});return {errors:[],sources:1};},
    checkRoadReports:async()=>{calls.push({kind:"roads"});return {errors:[],reports:[]};},
    checkForecastBulletins:async()=>{calls.push({kind:"bulletins"});return {errors:[],discovered:1,validated:1,delivery:[]};},
    runPublicWeatherMonitor:async()=>{calls.push({kind:"publicWeather"});return {stations:[],delivery:[],errors:[]};},
    runInamhiStations:async()=>{calls.push({kind:'inamhiRain'});return {stations:[],errors:[]};},
    checkDailyForecast:async()=>{calls.push({kind:"dailyForecast"});return {state:"revisado"};},
    // Si alguien vuelve a activar capturas, las listas de eventos esperados
    // fallarán en las tres pruebas de cron sin tocar el servicio real.
    requestGraphicCapture:async()=>{calls.push({kind:"captura_inamhi_prohibida"});return {configured:true};},
    sendTemporaryAlluriquinBulletin:async()=>({skipped:true}),
    runHydroReport:async(_,options)=>{calls.push({kind:"hydro",at:new Date(options.now).toISOString()});return {skipped:true};},
    refreshForecast:async()=>{calls.push({kind:"forecast"});return {errors:[]};},
    checkDailyReport:async()=>{calls.push({kind:"daily"});return {accepted:1,failed:0};},
    publishMonitored:async()=>{throw Error("No event was requested");}
  });
  const pending=[];
  await worker.scheduled({cron:"* * * * *",scheduledTime:Date.parse("2026-10-12T"+hour+":"+minute+":"+String(seconds).padStart(2,"0")+"Z")},
    {ALERTS:{get:async()=>null}},{waitUntil:p=>pending.push(p)});
  await Promise.all(pending);
  return {calls,logs};
}
test("cada minuto consulta instrumentos usando el tiempo programado",async()=>{
  for(const minute of ["01","02"]){
    const {calls}=await execute(minute);
    assert.deepEqual(calls.map(c=>c.kind),["sensors"]);
    assert.equal(calls[0].at,"2026-10-12T11:"+minute+":00.000Z");
  }
});

test("08:00 Ecuador conserva pronóstico y vigilancia, sin producir informe diario",async()=>{
  const {calls}=await execute("00",{hour:"13",failSensors:true});
  assert.deepEqual(calls.map(x=>x.kind),["sensors","official","roads","bulletins","dailyForecast","publicWeather","inamhiRain","forecast"]);
  assert.equal(calls[0].at,"2026-10-12T13:00:00.000Z");
  const noon=await execute("00",{hour:"17"});
  assert.equal(noon.calls.some(x=>x.kind==="daily"),false);
});
test("cada cinco minutos consulta INAMHI y vías aunque fallen sensores",async()=>{
  for(const failSensors of [false,true]){
    const {calls,logs}=await execute("05",{failSensors});
    assert.deepEqual(calls.map(c=>c.kind),["sensors","official","roads","bulletins","dailyForecast","publicWeather","inamhiRain"]);
    const record=JSON.parse(logs.find(x=>x[0]==="BCBSD_CRON")[1]);
    assert.equal(record.scheduledCron,"* * * * *");
    assert.equal(record.services[0].status,failSensors?"error":"revisado");
    assert.equal(record.services.length,7);
  }
});

test("el reporte hidrológico INAMHI corre en sus propios minutos sin alterar los demás monitores",async()=>{
  for(const minute of ["07","09","11","13","19","21","33","51"]){
    const {calls}=await execute(minute);
    assert.deepEqual(calls.map(c=>c.kind),["hydro","sensors"]);
  }
  const morning=await execute("03",{hour:"13"});
  assert.deepEqual(morning.calls.map(c=>c.kind),["hydro","sensors"]);
});
