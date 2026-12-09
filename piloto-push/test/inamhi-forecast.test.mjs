import test from "node:test";
import assert from "node:assert/strict";
import {selectForecast,refreshForecast,currentForecast,forecastText,ecuadorDate,FORECAST_SOURCE} from "../src/inamhi-forecast.js";
const now=new Date("2026-10-12T20:50:00Z");
const period=(name="Mañana",condition="Mayormente nublado",date="2026-10-12")=>({
  period_name:name,condition_name:condition,status:true,
  period_start:date+"T06:00:00-05:19",period_end:date+"T11:59:59-05:19"});
const row=(date="2026-10-12")=>({fk_locality_id:2301,fk_province_id:23,
  locality_name:"Santo Domingo",date,status:true,is_finish:true,
  min_temperature:"23",max_temperature:"30.5",uv_radiation:7,forecast:[period("Mañana","Mayormente nublado",date)]});
const payload=r=>({version:1,date:"2026-10-13",today:[r],next:[]});
class KV{
  constructor(){this.values=new Map();this.writes=[];}
  async get(k,mode){const v=this.values.get(k);return v==null?null:mode==="json"?JSON.parse(v):v;}
  async put(k,v){this.values.set(k,v);this.writes.push(k);}
}
test("elige fecha territorial actual, normaliza números y declara desfase sin convertir horas",()=>{
  const result=selectForecast(payload(row()),now);
  assert.equal(result.date,"2026-10-12");
  assert.equal(result.location,"Santo Domingo");
  assert.deepEqual(result.periods,[{name:"Mañana",condition:"Mayormente nublado"}]);
  assert.equal(result.temperatureMin,23);assert.equal(result.temperatureMax,30.5);
  assert.equal(result.uv,7);assert.equal(result.source,FORECAST_SOURCE);
  assert.match(result.errors.join(" "),/desfase horario/);
  assert.equal(result.periods[0].period_start,undefined);
});
test("ayer, futuro, fila incompleta y otra provincia nunca describen hoy",()=>{
  for(const bad of [row("2026-10-11"),row("2026-10-13"),
    {...row(),status:false},{...row(),is_finish:false},{...row(),fk_province_id:1},
    {...row(),fk_locality_id:2302,locality_name:"Otra localidad"}])
    assert.equal(selectForecast(payload(bad),now),null);
});
test("next puede contener hoy Ecuador después de medianoche UTC; ignora date global",()=>{
  const utcMidnight=new Date("2026-10-13T01:10:00Z");
  assert.equal(ecuadorDate(utcMidnight),"2026-10-12");
  const data={date:"2026-10-13",today:[row("2026-10-11")],next:[row()]};
  assert.equal(selectForecast(data,utcMidnight).date,"2026-10-12");
});
test("localidad 2301 o nombre exacto Santo Domingo exige provincia23",()=>{
  assert.ok(selectForecast(payload({...row(),fk_locality_id:9999}),now));
  assert.ok(selectForecast(payload({...row(),locality_name:"Rótulo genérico"}),now));
  assert.equal(selectForecast(payload({...row(),fk_locality_id:9999,locality_name:"Santo Domingo vecino"}),now),null);
});
test("periodos ausentes o inválidos se omiten, nunca se completan",()=>{
  const value=row();value.forecast=[period(),{...period("Noche"),status:false},
    {...period("Tarde"),condition_name:""},{...period("Madrugada"),period_start:"2026-10-11T00:00:00-05:00"},
    {...period("Tarde"),period_end:"2026-10-12T05:00:00-05:19"},period("Nombre desconocido")];
  const result=selectForecast(payload(value),now);
  assert.equal(result.periods.length,1);assert.match(result.errors.join(" "),/Periodo omitido/);
  assert.equal(selectForecast(payload({...row(),forecast:[]}),now),null);
});
test("temperatura invertida o valores no numéricos se omiten",()=>{
  const result=selectForecast(payload({...row(),min_temperature:35,max_temperature:23,uv_radiation:true}),now);
  assert.equal(result.temperatureMin,null);assert.equal(result.temperatureMax,null);assert.equal(result.uv,null);
});
test("consulta guarda pronóstico y diagnóstico sin generar alerta",async()=>{
  const env={ALERTS:new KV()},requests=[];
  const status=await refreshForecast(env,{now,fetcher:async(url,options)=>{
    requests.push({url,options});return new Response(JSON.stringify(payload(row())));
  }});
  assert.equal(status.ok,true);assert.equal(requests[0].url,FORECAST_SOURCE);
  assert.ok(requests[0].options.signal);assert.equal(requests[0].options.cache,"no-store");
  assert.deepEqual(env.ALERTS.writes,["forecast:latest","forecast:last-check"]);
  assert.equal((await env.ALERTS.get("forecast:latest","json")).date,"2026-10-12");
});
test("error conserva historial de ayer y diagnóstico no devuelve forecast actual",async()=>{
  const env={ALERTS:new KV()};
  await env.ALERTS.put("forecast:latest",JSON.stringify({date:"2026-10-11",checkedAt:"2026-10-11T13:00:00Z"}));
  for(const fetcher of [async()=>{throw Error("red caída");},async()=>new Response("bad-json"),
    async()=>new Response("",{status:503}),async()=>new Response(JSON.stringify(payload(row("2026-10-11"))))]){
    const result=await refreshForecast(env,{now,fetcher});
    assert.equal(result.ok,false);assert.equal(result.forecast,undefined);
    assert.ok(result.errors.length);assert.equal((await env.ALERTS.get("forecast:latest","json")).date,"2026-10-11");
  }
});
test("limita tamaño por cabecera y cuerpo incluso sin content-length",async()=>{
  const env={ALERTS:new KV()};
  for(const response of [new Response("{}",{headers:{"content-length":"2000001"}}),
    new Response("x".repeat(2000001))]){
    const result=await refreshForecast(env,{now,fetcher:async()=>response});
    assert.equal(result.ok,false);assert.match(result.errors.join(" "),/demasiado grande/);
    assert.equal(await env.ALERTS.get("forecast:latest","json"),null);
  }
});
test("respuesta antigua no sobrescribe consulta posterior",async()=>{
  const env={ALERTS:new KV()},newer="2026-10-12T22:00:00Z";
  await env.ALERTS.put("forecast:latest",JSON.stringify({date:"2026-10-12",checkedAt:newer}));
  await env.ALERTS.put("forecast:last-check",JSON.stringify({checkedAt:newer}));
  await refreshForecast(env,{now,fetcher:async()=>new Response(JSON.stringify(payload(row())))});
  assert.equal((await env.ALERTS.get("forecast:latest","json")).checkedAt,newer);
  assert.equal((await env.ALERTS.get("forecast:last-check","json")).checkedAt,newer);
});
test("consumidor rechaza ayer y otro territorio y texto no inventa periodos ausentes",()=>{
  const fc=selectForecast(payload(row()),now);
  assert.ok(currentForecast(fc,now));
  for(const bad of [{...fc,date:"2026-10-11"},{...fc,date:"2026-10-13"},
    {...fc,location:"Quito"},{...fc,source:"https://otro.example"}]){
    assert.equal(currentForecast(bad,now),null);
    assert.equal(forecastText(bad,now),"Pronóstico INAMHI del día pendiente de actualización.");
  }
  const description=forecastText(fc,now);
  assert.match(description,/PRONÓSTICO INAMHI DEL 12 oct 2026/);
  assert.match(description,/Mañana: Mayormente nublado/);
  assert.doesNotMatch(description,/Tarde:|Noche:/);
  assert.match(description,/no es lluvia observada/);
  assert.match(description,/UV previsto: 7/);
  assert.ok(description.length<=550);
});
