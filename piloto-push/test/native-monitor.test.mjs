import test from "node:test";
import assert from "node:assert/strict";
import {runNativeMonitor,refreshWeatherVisual,parseWeather,parseSat,rainRank} from "../src/native-monitor.js";

class FakeKV {
  constructor(){this.data=new Map();}
  async get(k,format){let v=this.data.get(k);return v===undefined?null:format==="json"?JSON.parse(v):v;}
  async put(k,v){this.data.set(k,v);}
}
const at=new Date("2026-10-11T23:17:00.000Z");
const fmtSat=t=>new Intl.DateTimeFormat("en-GB",{
  timeZone:"America/Guayaquil",day:"2-digit",month:"short",year:"numeric",
  hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false
}).format(t).replace(",","").replace(" ","-").replace(" ","-");
const station=(id,mm,when=at,extras={})=>({
  id,name:"Estación BCBSD "+id,location:"Santo Domingo",stale:false,
  hourlyRain:mm,observedAt:new Date(when.getTime()-5*60000).toISOString(),...extras
});
const sat=(locid,level,stamp="11-Oct-2026 18:12:00")=>({
  status:"success",locid,variables:{"NIVEL DE AGUA":{value:level}},timestamp:stamp
});
const inputs=(mm=20,sat1=1.1,uv=null,time=at)=>[
  {devices:[station("ambient-1",mm,time,uv===null?{}:{uv}),
    station("ambient-2",0,time),station("ambient-3",0,time),
    station("ambient-5",0,time),station("ambient-6",0,time)]},
  sat(101,sat1),sat(102,1.1)
];
const setup=()=>({ALERTS:new FakeKV()});
test("recuperar informe no envía avisos ni consume el siguiente ciclo automático",async()=>{
  const env=setup();
  const original={version:1,rain:{},uv:{},sat:{}};
  await env.ALERTS.put("native:state",JSON.stringify(original));
  const result=await runNativeMonitor(env,{now:at,reportOnly:true,
    fetchJson:makeRead(inputs(43.2)),publish:()=>{throw Error("No debe enviar");}});
  assert.equal(result.sources.weather,5);
  assert.equal(result.reportOnly,true);
  assert.deepEqual(result.delivery,[]);
  assert.equal(await env.ALERTS.get("native:last-monitor"),null);
  assert.deepEqual(await env.ALERTS.get("native:state","json"),original);
  assert.equal((await env.ALERTS.get("cantonal:latest","json")).generatedAt,at.toISOString());
  let sent=0;
  const next=await runNativeMonitor(env,{now:at,fetchJson:makeRead(inputs(43.2)),
    publish:async()=>{sent++;return {delivery:{acceptedByPushService:1}};}});
  assert.equal(sent,1);
  assert.equal(next.skipped,undefined);
});
function makeRead(payloads){
  return async url=>url.includes("weather.php")?payloads[0]:
    url.includes("locid=101")?payloads[1]:payloads[2];
}
test("umbrales no cambian y lecturas inválidas nunca generan avisos",()=>{
  assert.deepEqual([0,0.1,10,10.99,11,19.99,20,41.99,42,69.99,70].map(rainRank),
    [0,1,1,1,2,2,3,3,4,4,5]);
  assert.equal(parseWeather(station("ambient-1",22,at),at).mm,22);
  assert.equal(parseWeather(station("ambient-1",22,at,{stale:true}),at),null);
  assert.equal(parseWeather(station("ambient-4",22,at),at),null);
  assert.equal(parseWeather(station("ambient-1",22,at,{observedAt:"2026-10-11T15:12:00Z"}),at),null);
  assert.equal(parseSat(sat(101,1.8), "101",at)?.level,1.8);
  assert.equal(parseSat(sat(101,99), "101",at),null);
  assert.equal(parseSat(sat(102,1.8), "101",at),null);
});
test("cloudflare genera alerta de estación con lectura real y produce situación cantonal",async()=>{
  const env=setup(),sent=[];
  const report=await runNativeMonitor(env,{now:at,fetchJson:makeRead(inputs(43.2)),
    publish:async alert=>{sent.push(alert);return {delivery:{acceptedByPushService:1}};}});
  assert.equal(report.sources.weather,5);
  assert.equal(report.sources.sat2,true);
  assert.equal(report.sources.sat3,true);
  assert.equal(report.candidates,1);
  assert.equal(sent.length,1);
  assert.equal(sent[0].level,"muy_fuerte");
  assert.equal(sent[0].category,"lluvia");
  assert.match(sent[0].report.situacion,/Estación BCBSD ambient-1 · Ex Aeropuerto: 43.2 mm/);
  assert.match(sent[0].report.situacion,/SAT 2: 1.10 m/);
  assert.match(sent[0].report.fuentes,/INAMHI y novedades territoriales: consulta independiente cada 5 min/);
  assert.doesNotMatch(sent[0].report.fuentes,/sin consulta en este ciclo/);
  assert.match(sent[0].report.advertencia,/no consultadas/);
  const cantonal=await env.ALERTS.get("cantonal:latest","json");
  assert.ok(cantonal);
  assert.equal(cantonal.generatedAt,at.toISOString());
  assert.ok(cantonal.situacion.includes("ambient-6"));
  const skipped=await runNativeMonitor(env,{now:new Date(at.getTime()+59*1000),
    fetchJson:()=>{throw Error("No debe consultar otra vez");},publish:()=>{}});
  assert.equal(skipped.skipped,true);
});
test("si no hay Push aceptado reintenta sin alterar estado de alerta",async()=>{
  const env=setup(),seen=[];
  let count=0;
  const start=await runNativeMonitor(env,{now:at,fetchJson:makeRead(inputs(20)),
    publish:async a=>{seen.push(a);return {delivery:{acceptedByPushService:count++===0?0:1}};}});
  assert.equal(start.candidates,1);
  const next=new Date(at.getTime()+60*60000);
  const stage=inputs(20,1.1,null,next);
  stage[1].timestamp="11-Oct-2026 19:12:00";
  stage[2].timestamp="11-Oct-2026 19:12:00";
  const result=await runNativeMonitor(env,{now:next,fetchJson:makeRead(stage),
    publish:async a=>{seen.push(a);return {delivery:{acceptedByPushService:1}};}});
  assert.equal(result.candidates,1);
  assert.equal(seen[1].eventKey,seen[0].eventKey);
});
test("Cloudflare no inventa datos con fuentes erróneas; reporta fallos y conserva último informe",async()=>{
  const env=setup();
  let sends=0;
  const broken=await runNativeMonitor(env,{now:at,fetchJson:async()=>{throw Error("HTTP 503");},
    publish:async()=>{sends++;return {delivery:{acceptedByPushService:1}};}});
  assert.equal(broken.sources.weather,0);
  assert.equal(broken.sources.sat2,false);
  assert.equal(broken.errors.length,3);
  assert.equal(broken.candidates,0);
  assert.equal(sends,0);
  assert.equal(await env.ALERTS.get("cantonal:latest"),null);
});
test("monitorea UV medido y SAT por ascenso comparable desde 2,49 metros (alerta naranja)",async()=>{
  const env=setup(),sent=[];
  await env.ALERTS.put("native:state",JSON.stringify({version:1,rain:{},uv:{},sat:{"101":{lastObserved:"2026-10-11T23:11:00.000Z",lastLevel:1.1}}}));
  const measure=inputs(0,2.49,8.2);
  const summary=await runNativeMonitor(env,{now:at,fetchJson:makeRead(measure),
    publish:async a=>{sent.push(a);return {delivery:{acceptedByPushService:1}};}});
  assert.equal(summary.candidates,1);
  assert.equal(sent[0].category,"ascenso_sat");
  assert.match(sent[0].body,/No implica desbordamiento/);
});


test("el informe muestra ambos SAT y cinco estaciones incluso con nombres extensos",async()=>{
  const env=setup(),alerts=[];
  const sensors=inputs(43.2,1.8);
  sensors[0].devices.forEach((d,i)=>{
    d.name="Estación meteorológica de monitoreo territorial BCBSD-"+(i+1);
    d.hourlyRain=i===0?43.2:0;
  });
  const result=await runNativeMonitor(env,{now:at,fetchJson:makeRead(sensors),
    publish:async a=>{alerts.push(a);return {delivery:{acceptedByPushService:1}};}});
  assert.equal(result.sources.weather,5);
  const data=(await env.ALERTS.get("cantonal:latest","json")).situacion;
  assert.match(data,/SAT 2: 1.80 m/);
  assert.match(data,/SAT 3: 1.10 m/);
  for(let i=1;i<=5;i++)
    assert.ok(data.includes("BCBSD-"+i),"Falta la estación "+i);
  assert.ok(data.length<=550);
});

test("si Push es rechazado, registra error y reintenta en la segunda oportunidad",async()=>{
  const env=setup(),sent=[];
  const start=await runNativeMonitor(env,{now:at,fetchJson:makeRead(inputs(20)),
    publish:async event=>{sent.push(event);return {delivery:{acceptedByPushService:0,failed:1}};}});
  assert.equal(start.candidates,1);
  assert.ok(start.errors.some(e=>e.includes("Push")));
  assert.equal(start.delivery[0].accepted,0);
  const after35=new Date(at.getTime()+35*60000);
  const readings=inputs(20,1.1,null,after35);
  readings[1].timestamp="11-Oct-2026 18:47:00";
  readings[2].timestamp="11-Oct-2026 18:47:00";
  const retry=await runNativeMonitor(env,{now:after35,fetchJson:makeRead(readings),
    publish:async event=>{sent.push(event);return {delivery:{acceptedByPushService:1,failed:0}};}});
  assert.equal(retry.skipped,undefined);
  assert.equal(retry.delivery[0].accepted,1);
  assert.equal(sent.length,2);
  assert.equal(sent[0].eventKey,sent[1].eventKey);
});

test("se conserva fecha de última verificación íntegra al fallar una fuente y no se confunde con fallo Push",async()=>{
  const env=setup();
  const ok=await runNativeMonitor(env,{now:at,fetchJson:makeRead(inputs(0)),
    publish:async()=>({delivery:{acceptedByPushService:1}})});
  assert.equal(ok.sourceHealth,"completa");
  assert.equal(ok.lastVerifiedAt,at.toISOString());

  const next=new Date(at.getTime()+60*60000);
  const readings=inputs(0,1.1,null,next);
  readings[0].devices[2].stale=true;
  readings[1].timestamp="11-Oct-2026 19:12:00";
  readings[2].timestamp="11-Oct-2026 19:12:00";
  const partial=await runNativeMonitor(env,{now:next,fetchJson:makeRead(readings),
    publish:async()=>({delivery:{acceptedByPushService:1}})});
  // SAT 2/SAT 3 vigentes y 4 estaciones: vigilancia operativa con una
  // estación sin lectura (p. ej. mantenimiento); se informa, no invalida.
  assert.equal(partial.sourceHealth,"operativa_estacion_sin_lectura");
  assert.equal(partial.lastVerifiedAt,next.toISOString());
  assert.equal(partial.sources.weather,4);

  const after=new Date(at.getTime()+120*60000);
  const none=await runNativeMonitor(env,{now:after,fetchJson:async()=>{throw Error("HTTP 503");},
    publish:async()=>{throw Error("No enviar");}});
  assert.equal(none.sourceHealth,"sin_datos");
  assert.equal(none.lastVerifiedAt,next.toISOString());
});


test("24/7: todas las novedades independientes se notifican en un mismo corte, sin límite de una por hora",async()=>{
  const env=setup(),delivered=[];
  await env.ALERTS.put("native:state",JSON.stringify({version:1,rain:{},uv:{},sat:{
    "101":{lastObserved:"2026-10-11T23:11:00.000Z",lastLevel:1.1},
    "102":{lastObserved:"2026-10-11T23:11:00.000Z",lastLevel:1.1}
  }}));
  const readings=inputs(0,2.51,8.4);
  const amounts=[10.3,18.0,27.0,44.2,70.4];
  readings[0].devices.forEach((device,index)=>{
    device.hourlyRain=amounts[index];
  });
  readings[2].variables["NIVEL DE AGUA"].value=2.52;
  const first=await runNativeMonitor(env,{
    now:at,fetchJson:makeRead(readings),
    publish:async alert=>{
      delivered.push(alert);
      return {delivery:{acceptedByPushService:1,failed:0}};
    }
  });
  // Tres avisos desde 20 mm/h y dos SAT; UV se observa sin aviso individual.
  assert.equal(first.candidates,5);
  assert.equal(first.delivery.length,5);
  assert.equal(delivered.length,5);
  assert.equal(new Set(delivered.map(a=>a.eventKey)).size,5);
  assert.equal(delivered.filter(a=>a.category==="lluvia").length,3);
  assert.equal(delivered.filter(a=>a.category==="radiacion_uv").length,0);
  assert.equal(delivered.filter(a=>a.category==="ascenso_sat").length,2);
  assert.deepEqual(delivered.filter(a=>a.category==="lluvia")
    .map(a=>a.level),["fuerte","muy_fuerte","extrema"]);
  assert.ok(delivered.every(a=>a.verified===true && a.report &&
    a.observedAt && a.source && a.location));

  const next=new Date(at.getTime()+60*60000);
  const same=inputs(0,2.41,8.4,next);
  same[0].devices.forEach((device,index)=>{device.hourlyRain=amounts[index];});
  same[1].timestamp="11-Oct-2026 19:12:00";
  same[2].timestamp="11-Oct-2026 19:12:00";
  same[2].variables["NIVEL DE AGUA"].value=2.52;
  const second=await runNativeMonitor(env,{now:next,fetchJson:makeRead(same),
    publish:async alert=>{
      delivered.push(alert);
      return {delivery:{acceptedByPushService:1,failed:0}};
    }});
  assert.equal(second.skipped,undefined);
  assert.equal(second.sources.weather,5);
  assert.equal(second.candidates,0,"No repetir ocho mensajes idénticos al siguiente corte");
  assert.equal(delivered.length,5);
});

test("configuración de Cloudflare no excluye noches, sábados ni domingos",async()=>{
  const {readFile}=await import("node:fs/promises");
  const raw=await readFile(new URL("../wrangler.jsonc",import.meta.url),"utf8");
  const config=JSON.parse(raw);
  assert.deepEqual(config.triggers.crons,["* * * * *"]);
  // Los asteriscos de hora, día, mes y día de semana equivalen a 24/7.
  for(const expression of config.triggers.crons){
    const parts=expression.split(/\s+/);
    assert.equal(parts.length,5);
    assert.deepEqual(parts.slice(1),["*","*","*","*"]);
  }
});


test("panel meteorológico: registra únicamente las cinco estaciones con observación real, no inventa pronóstico",async()=>{
  const env=setup();
  const payload=inputs(43.2);
  payload[0].devices[1].hourlyRain=7.5;
  payload[0].devices[2].hourlyRain=0;
  payload[0].devices[3].hourlyRain=18.6;
  payload[0].devices[4].hourlyRain=25.8;
  const summary=await runNativeMonitor(env,{now:at,
    fetchJson:makeRead(payload),reportOnly:true});
  assert.equal(summary.sources.weather,5);
  const visual=await env.ALERTS.get("native:weather-visual","json");
  assert.equal(visual.generatedAt,at.toISOString());
  assert.equal(visual.stations.length,5);
  assert.deepEqual(visual.missingStations,[]);
  assert.deepEqual(visual.stations.map(x=>x.hourlyRainMm),[43.2,7.5,0,18.6,25.8]);
  assert.deepEqual(visual.stations.map(x=>x.rainLevel),
    ["muy_fuerte","leve",null,"moderada","fuerte"]);
  assert.ok(visual.stations.every(x=>x.observedAt && x.id && x.name && x.location));
  assert.ok(visual.stations.every(x=>!Object.hasOwn(x,"forecast") &&
    !Object.hasOwn(x,"cloudCover") && !Object.hasOwn(x,"sunny")));
  assert.equal(await env.ALERTS.get("native:last-monitor"),null);
});
test("sin lecturas vigentes, panel visual no declara sol ni ausencia de lluvia",async()=>{
  const env=setup();
  const summary=await runNativeMonitor(env,{now:at,reportOnly:true,
    fetchJson:async()=>{throw Error("HTTP 503");}});
  assert.equal(summary.sources.weather,0);
  const visual=await env.ALERTS.get("native:weather-visual","json");
  assert.deepEqual(visual.stations,[]);
  assert.deepEqual(visual.missingStations,
    ["ambient-1","ambient-2","ambient-3","ambient-5","ambient-6"]);
});


test("refresco de cabecera cada 5 minutos consulta cinco estaciones pero NUNCA notifica ni consume historial",async()=>{
  const env=setup();
  const state={version:1,rain:{},sat:{},uv:{}};
  await env.ALERTS.put("native:state",JSON.stringify(state));
  const t=new Date(at.getTime()+5*60000);
  const result=await refreshWeatherVisual(env,{now:t,fetchJson:makeRead(inputs(12,1.1,null,t))});
  assert.equal(result.verifiedStations,5);
  assert.deepEqual(result.errors,[]);
  const visual=await env.ALERTS.get("native:weather-visual","json");
  assert.equal(visual.generatedAt,t.toISOString());
  assert.equal(visual.stations.length,5);
  assert.equal(visual.stations[0].hourlyRainMm,12);
  assert.equal(await env.ALERTS.get("native:last-monitor"),null);
  assert.deepEqual(await env.ALERTS.get("native:state","json"),state);
  assert.equal(await env.ALERTS.get("cantonal:latest"),null);
  assert.equal(await env.ALERTS.get("alert:example"),null);
});
test("refresco meteorológico no acepta lecturas antiguas ni presenta un corte anterior como nuevo",async()=>{
  const env=setup();
  const next=new Date(at.getTime()+11*60000);
  const source=inputs(30);
  // Las estaciones estaban validas en el corte inicial pero ya son antiguas.
  const stale=await refreshWeatherVisual(env,{now:new Date(at.getTime()+60*60000),
    fetchJson:makeRead(source)});
  assert.equal(stale.verifiedStations,0);
  assert.equal((await env.ALERTS.get("native:weather-visual","json")).stations.length,0);
  // Estado independiente para probar simultaneidad: un corte más antiguo no
  // puede pisar uno reciente; el corte de +60 minutos ya fue tratado aparte.
  const latestEnv=setup();
  const good=await refreshWeatherVisual(latestEnv,{now:next,
    fetchJson:makeRead(inputs(4,1.1,null,next))});
  assert.equal(good.verifiedStations,5);
  const old=await refreshWeatherVisual(latestEnv,{now:at,
    fetchJson:makeRead(inputs(0,1.1,null,at))});
  assert.equal(old.verifiedStations,5);
  assert.equal((await latestEnv.ALERTS.get("native:weather-visual","json")).generatedAt,next.toISOString());
});
test("caída de la API meteorológica informa sin lecturas sin enviar notificaciones",async()=>{
  const env=setup();
  const report=await refreshWeatherVisual(env,{now:at,
    fetchJson:async()=>{throw Error("API 503");}});
  assert.equal(report.verifiedStations,0);
  assert.equal(report.errors.length,1);
  const result=await env.ALERTS.get("native:weather-visual","json");
  assert.deepEqual(result.stations,[]);
  assert.equal(result.generatedAt,at.toISOString());
  assert.equal(result.missingStations.length,5);
});

test("al minuto consulta sensores de nuevo sin repetir alertas de lecturas idénticas",async()=>{
  const env=setup(),sent=[];
  const publish=async alert=>{
    sent.push(alert);
    return {delivery:{acceptedByPushService:1,failed:0}};
  };
  const first=await runNativeMonitor(env,{now:at,fetchJson:makeRead(inputs(20)),publish});
  assert.equal(first.sources.weather,5);
  const initialCount=sent.length;
  assert.ok(initialCount>0);
  let requests=0;
  const read=makeRead(inputs(20));
  const second=await runNativeMonitor(env,{now:new Date(at.getTime()+60000),
    fetchJson:async url=>{requests++;return read(url);},publish});
  assert.equal(second.skipped,undefined);
  assert.equal(requests,3);
  assert.equal(second.sources.weather,5);
  assert.equal(second.candidates,0);
  assert.equal(sent.length,initialCount);
});


test("Alluriquín: tasa instrumental positiva alerta aunque hourlyRain siga en cero",async()=>{
  const env=setup(),sent=[];
  const readings=inputs(0);
  readings[0].devices[4].location="San José de Alluriquín";
  readings[0].devices[4].name="Estación X-6 Alluriquín - BCBSD";
  readings[0].devices[4].rainRate=20.6;
  const summary=await runNativeMonitor(env,{now:at,fetchJson:makeRead(readings),
    publish:async alert=>{sent.push(alert);return {delivery:{acceptedByPushService:1,failed:0}};}});
  assert.equal(summary.candidates,1);
  assert.equal(sent.length,1);
  assert.equal(sent[0].category,"lluvia");
  assert.match(sent[0].title,/Alluriquín/);
  assert.match(sent[0].body,/Intensidad: 0,0 mm en la última hora/);
  assert.match(sent[0].body,/Tasa instantánea: 20,6 mm\/h/);
  const view=await env.ALERTS.get("native:weather-visual","json");
  const allu=view.stations.find(s=>s.id==="ambient-6");
  assert.equal(allu.hourlyRainMm,0);
  assert.equal(allu.rainRateMmH,20.6);
  assert.equal(allu.rainLevel,"fuerte");
  const diagnostic=await env.ALERTS.get("native:rain-diagnostics","json");
  const log=diagnostic.stations.find(s=>s.id==="ambient-6");
  assert.equal(log.status,"alerta_candidata");
  assert.equal(log.delivery.acceptedByPushService,1);
});
test("Alluriquín: cero acumulado y sin tasa positiva no genera una lluvia inventada",async()=>{
  const env=setup(),sent=[];
  const data=inputs(0);
  const check=await runNativeMonitor(env,{now:at,fetchJson:makeRead(data),
    publish:async alert=>{sent.push(alert);return {delivery:{acceptedByPushService:1}};}});
  assert.equal(check.candidates,0);
  assert.equal(sent.length,0);
  const diagnosis=await env.ALERTS.get("native:rain-diagnostics","json");
  const allu=diagnosis.stations.find(s=>s.id==="ambient-6");
  assert.equal(allu.status,"sin_lluvia_instrumental");
  assert.equal(allu.hourlyRainMm,0);
  assert.equal(allu.rainRateMmH,null);
});

test("Alluriquín conserva fallo push histórico aunque estación vuelva a cero",async()=>{
  const env=setup();
  const rainfall=inputs(0);
  rainfall[0].devices[4].hourlyRain=21.778;
  rainfall[0].devices[4].location="San José de Alluriquín";
  const failed=await runNativeMonitor(env,{now:at,fetchJson:makeRead(rainfall),
    publish:async()=>({delivery:{acceptedByPushService:0,failed:8,
      failureCodes:{"web.push.apple.com:HTTP_503":5,"fcm.googleapis.com:HTTP_503":3}}})});
  assert.equal(failed.candidates,1);
  let last=await env.ALERTS.get("native:rain-last-push:ambient-6","json");
  assert.equal(last.failed,8);
  assert.equal(last.providerFailures["web.push.apple.com:HTTP_503"],5);
  const dryAt=new Date(at.getTime()+60000);
  const dry=inputs(0,1.1,null,dryAt);
  const clear=await runNativeMonitor(env,{now:dryAt,fetchJson:makeRead(dry),
    publish:async()=>{throw Error("No debe publicar");}});
  assert.equal(clear.candidates,0);
  last=await env.ALERTS.get("native:rain-last-push:ambient-6","json");
  assert.equal(last.failed,8);
  const failure=await env.ALERTS.get("native:rain-last-failed-push:ambient-6","json");
  assert.equal(failure.failed,8);
});

test("cinco colores y categorías legibles de lluvia sin cambiar niveles ni rangos",async()=>{
  const levels=[
    [10.3,"🟢 LLUVIA DÉBIL (BAJA)"],
    [11,"🟡 LLUVIA MODERADA (MEDIA)"],
    [20,"🟠 LLUVIA FUERTE (ALTA)"],
    [42,"🔴 LLUVIA MUY FUERTE (MUY ALTA)"],
    [70,"🚨🟣 LLUVIA EXTREMA (CRÍTICA)"]
  ];
  for(const [mm,prefix] of levels){
    const env=setup(),sent=[],data=inputs(0);
    data[0].devices[4].hourlyRain=mm;
    data[0].devices[4].location="San José de Alluriquín";
    data[0].devices[4].name="Estación X-6 Alluriquín - BCBSD";
    const originalRanks=[0,1,2,3,4,5];
    await runNativeMonitor(env,{now:at,fetchJson:makeRead(data),
      publish:async alert=>{sent.push(alert);return {delivery:{acceptedByPushService:1,failed:0}};}});
    assert.equal(sent.length,mm>=20?1:0);
    if(mm>=20){
      assert.equal(sent[0].title,prefix+" · Alluriquín · X-6 · desde 18:12");
      assert.match(sent[0].body,/Lluvia detectada a las 18:12/);
      assert.match(sent[0].body,/mm en la última hora/);
      assert.equal(sent[0].eventKey.endsWith("categoria-"+rainRank(mm)),true);
    }
    assert.deepEqual([0,0.3,11,20,42,70].map(rainRank),originalRanks);
  }
});
test("lluvia inicial indica intervalo observado y al aumentar mantiene primera hora positiva",async()=>{
  const env=setup(),sent=[];
  const publish=async alert=>{sent.push(alert);return {delivery:{acceptedByPushService:1,failed:0}};};
  const zero=inputs(0);
  zero[0].devices[4].location="San José de Alluriquín";
  zero[0].devices[4].name="Estación X-6 Alluriquín - BCBSD";
  await runNativeMonitor(env,{now:at,fetchJson:makeRead(zero),publish});
  assert.equal(sent.length,0);
  const five=new Date(at.getTime()+5*60000);
  const weak=inputs(0,1.1,null,five);
  weak[0].devices[4].hourlyRain=10.3;
  weak[0].devices[4].location="San José de Alluriquín";
  weak[0].devices[4].name="Estación X-6 Alluriquín - BCBSD";
  await runNativeMonitor(env,{now:five,fetchJson:makeRead(weak),publish});
  assert.equal(sent.length,0,'lluvia débil visible, pero sin aviso');
  const fortyFive=new Date(at.getTime()+45*60000);
  const high=inputs(0,1.1,null,fortyFive);
  high[1].timestamp=fmtSat(fortyFive);high[2].timestamp=fmtSat(fortyFive);
  high[0].devices[4].hourlyRain=24;
  high[0].devices[4].location="San José de Alluriquín";
  high[0].devices[4].name="Estación X-6 Alluriquín - BCBSD";
  await runNativeMonitor(env,{now:fortyFive,fetchJson:makeRead(high),publish});
  assert.equal(sent.length,1);
  assert.equal(sent[0].title,"🟠 LLUVIA FUERTE (ALTA) · Alluriquín · X-6 · desde 18:17");
  assert.match(sent[0].body,/hace 40 min/);
  assert.match(sent[0].body,/Intensidad: 24,0 mm en la última hora/);
  assert.deepEqual(sent.map(x=>x.level),["fuerte"]);
  assert.deepEqual(sent.map(x=>x.eventKey.match(/categoria-(\d)$/)[1]),["3"]);
});
test("si no hay lectura previa de cero jamás inventa inicio ni intervalo",async()=>{
  const env=setup(),sent=[],data=inputs(0);
  data[0].devices[4].hourlyRain=20.4;
  await runNativeMonitor(env,{now:at,fetchJson:makeRead(data),
    publish:async alert=>{sent.push(alert);return {delivery:{acceptedByPushService:1,failed:0}};}});
  assert.equal(sent.length,1);
  assert.match(sent[0].body,/inicio exacto no determinado/);
  assert.doesNotMatch(sent[0].body,/Comenzó a llover entre/);
});

test("intensidad en Push utiliza un solo decimal sin alterar la lectura",async()=>{
  const env=setup(),sent=[];
  const data=inputs(20.508);
  await runNativeMonitor(env,{now:at,fetchJson:makeRead(data),
    publish:async alert=>{sent.push(alert);return {delivery:{acceptedByPushService:1}};}});
  assert.equal(sent.length,1);
  assert.match(sent[0].body,/Intensidad: 20,5 mm en la última hora/);
  assert.doesNotMatch(sent[0].body,/20,508/);
  const visual=await env.ALERTS.get("native:weather-visual","json");
  assert.equal(visual.stations.find(x=>x.id==="ambient-1").hourlyRainMm,20.508);
});



