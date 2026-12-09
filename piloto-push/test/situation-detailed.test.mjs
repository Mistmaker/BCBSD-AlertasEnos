import test from "node:test";
import assert from "node:assert/strict";
import {buildDetailedSituation} from "../src/situation-detailed.js";
import worker from "../src/worker.js";

const now=new Date("2026-10-12T06:32:00.000Z");
const stamp="2026-10-12T06:17:00.000Z";
const official={
 id:"inamhi-79-2026-10-11",title:"⚠️ INAMHI · ADVERTENCIA METEOROLÓGICA N.º 79",
 startsAt:"2026-10-11T15:00:00-05:00",expiresAt:"2026-10-14T10:00:00-05:00",
 description:"Incremento de lluvias, tormentas y ráfagas de viento. Posibles crecidas y deslizamientos; cobertura en Santo Domingo.",
 scope:"Santo Domingo de los Tsáchilas",origin:"Publicación oficial INAMHI en X",
 url:"https://x.com/inamhi_ec/status/2109379233210593446"
};
const weather={
 generatedAt:stamp,stations:[
 {id:"ambient-1",name:"San José de Alluriquín",observedAt:stamp,hourlyRainMm:13.1},
 {id:"ambient-2",name:"Santa María del Toachi",observedAt:stamp,hourlyRainMm:0},
 {id:"ambient-3",name:"Av. Abraham Calazacón",observedAt:stamp,hourlyRainMm:42.8},
 {id:"ambient-5",name:"PRJ9+32H",observedAt:stamp,hourlyRainMm:1.4},
 {id:"ambient-6",name:"QQ2V+HC4",observedAt:stamp,hourlyRainMm:0}
]};
const sensors={sat:{
 "101":{lastLevel:1.17,lastObserved:stamp},
 "102":{lastLevel:0.92,lastObserved:stamp}
}};
const roads={checkedAt:stamp,reports:[
 {title:"Vía Alóag–Santo Domingo: cierre programado",publishedAt:"2026-10-12T02:00:00.000Z",description:"Trabajos el 13 de octubre 05:00–18:00.",
  status:"programado",certainty:"Anuncio de planificación; no confirma un cierre activo.",
  source:"https://gptsachila.gob.ec/cierre-programado"}
]};
const officialStatus={checkedAt:stamp,errors:[]};
class KV{
 constructor(){this.data=new Map();}
 async put(k,v){this.data.set(k,v);}
 async get(k,mode){let x=this.data.get(k);return x===undefined?null:mode==="json"?JSON.parse(x):x;}
 async delete(k){this.data.delete(k);}
 async list(){return {keys:[]};}
}
const env=()=>({ALERTS:new KV(),SUBSCRIPTIONS:new KV(),VAPID_PUBLIC_KEY:"test",
 VAPID_PRIVATE_KEY:"test",VAPID_SUBJECT:"mailto:a@b.co",ENROLL_CODE:"test",ADMIN_TOKEN:"test"});

test("advertencia 79 se desarrolla por secciones, con vigencia, lugares y periodos de mayor atención",()=>{
 const result=buildDetailedSituation({warning:official,weather,sensors,roads,
   official:officialStatus,now});
 assert.equal(result.warningId,official.id);
 assert.equal(result.status,"advertencia_vigente");
 assert.match(result.advertencia,/N.º 79/);
 assert.match(result.advertencia,/Santo Domingo de los Tsáchilas/);
 assert.match(result.advertencia,/11 oct.*2026/i);
 assert.match(result.advertencia,/14 oct.*2026/i);
 assert.match(result.tendencia,/madrugada del lunes 12/);
 assert.match(result.tendencia,/martes 13/);
 assert.match(result.tendencia,/PRONÓSTICO|pronóstico/i);
 assert.match(result.sngr,/SNGR/);
 assert.match(result.operativa,/siete parroquias rurales/);
 assert.match(result.operativa,/ECU 911/);
 assert.doesNotMatch(result.novedades,/ADVERTENCIA OFICIAL VIGENTE/);
});
test("cinco estaciones y dos SAT reales aparecen con fecha, valores y diferenciación de observación",()=>{
 const result=buildDetailedSituation({warning:official,weather,sensors,roads,
   official:officialStatus,now});
 assert.equal(result.sensorCount,5);
 for(const name of weather.stations.map(s=>s.name))assert.ok(result.situacion.includes(name),name);
 assert.match(result.situacion,/13,1 mm/);
 assert.match(result.situacion,/42,8 mm/);
 assert.match(result.situacion,/SAT 2: 1,17 m/);
 assert.match(result.situacion,/SAT 3: 0,92 m/);
 assert.match(result.situacion,/lectura.*no confirma.*desbordamiento/i);
 assert.match(result.tendencia,/observaciones locales independientes/);
 assert.match(result.situacion,/no representan todo Santo Domingo/);
});
test("anuncio vial programado no se comunica como cierre actual ni como hecho observado por SAT",()=>{
 const result=buildDetailedSituation({warning:official,weather,sensors,roads,now});
 assert.match(result.novedades,/cierre programado/i);
 assert.match(result.novedades,/Estado de verificación: programado/);
 assert.match(result.novedades,/Un cierre programado no equivale a cierre activo/i);
 assert.match(result.novedades,/no se confirma ni descarta la existencia/i);
});
test("sin mediciones actuales se conserva la advertencia y no se inventan niveles ni lluvia",()=>{
 const old={generatedAt:"2026-10-11T04:00:00.000Z",
  stations:weather.stations.map(s=>({...s,observedAt:"2026-10-11T04:00:00.000Z"}))};
 const result=buildDetailedSituation({warning:official,weather:old,
  sensors:{sat:{"101":{lastLevel:1.85,lastObserved:"2026-10-11T04:00:00.000Z"}}},now});
 assert.equal(result.sensorCount,0);
 assert.match(result.situacion,/Sin lecturas horarias recientes/);
 assert.match(result.situacion,/SAT 2: lectura actual no verificada/);
 assert.match(result.situacion,/SAT 3: lectura actual no verificada/);
 assert.doesNotMatch(result.situacion,/1,85 m/);
 assert.match(result.advertencia,/N.º 79/);
 assert.match(result.sngr,/no está integrada/);
});
test("al vencer advertencia se deja de mostrar como vigente sin ocultar observaciones actuales",()=>{
 const late=new Date("2026-10-14T15:20:00.000Z");
 const state=buildDetailedSituation({warning:official,weather,sensors,now:late});
 assert.equal(state.status,"sin_advertencia_confirmada");
 assert.equal(state.warningId,null);
 assert.doesNotMatch(state.advertencia,/N.º 79/);
 assert.match(state.advertencia,/No hay una advertencia INAMHI vigente confirmada/);
});
test("GET Situación devuelve reporte extenso aunque el informe instrumental falte",async()=>{
 const e=env();
 await e.ALERTS.put("official:latest",JSON.stringify(official));
 const response=await worker.fetch(new Request("https://example.com/api/cantonal"),e);
 const data=await response.json();
 // La advertencia de octubre se evalúa en tiempo de producción, por eso
 // esta aserción verifica la estructura estable y no la vigencia en una fecha artificial.
 assert.equal(response.status,200);
 assert.equal(data.report,null);
 assert.equal(typeof data.detailedReport.advertencia,"string");
 assert.equal(typeof data.detailedReport.novedades,"string");
 assert.equal(typeof data.detailedReport.sngr,"string");
});


test("informe cantonal cuenta ocho estaciones y distingue fuentes de lecturas vigentes",()=>{
 const complementaryWeather={stations: Array.from({length:3},(_,i)=>({
  id:"public-"+i,name:"Complementaria "+(i+1),stale:false,observedAt:stamp,
  hourlyRain:i===2?21:0,source:"https://ambientweather.net/dashboard/publica/tiles"
 }))};
 const result=buildDetailedSituation({warning:official,weather,complementaryWeather,sensors,now});
 assert.equal(result.sensorCount,8);
 assert.match(result.situacion,/8\/8 estaciones vigiladas/);
 assert.match(result.situacion,/BCB-SD: 5\/5; complementarias: 3\/3/);
 assert.match(result.situacion,/Complementaria 3/);
 assert.match(result.fuentes,/5 BCB-SD y 3 complementarias/);
 const old=buildDetailedSituation({weather,complementaryWeather:{
   stations:complementaryWeather.stations.map(s=>({...s,stale:true}))
 },now});
 assert.equal(old.sensorCount,5);
 assert.match(old.situacion,/complementarias: 0\/3/);
});
test("Situación nombra estaciones y SAT sin lectura válida con su última lectura",()=>{
 const t=new Date("2026-10-19T17:45:00Z");
 const w={generatedAt:t.toISOString(),stations:[
  {id:"ambient-1",name:"RPAS",observedAt:t.toISOString(),hourlyRainMm:0},
  {id:"ambient-2",name:"Santa Martha",observedAt:t.toISOString(),hourlyRainMm:0},
  {id:"ambient-5",name:"Toachi",observedAt:t.toISOString(),hourlyRainMm:0},
  {id:"ambient-6",name:"Alluriquín",observedAt:"2026-10-19T16:32:00Z",hourlyRainMm:0},
  {id:"ambient-3",name:"Calazacón",observedAt:"2026-10-16T21:58:00Z",hourlyRainMm:0}]};
 const comp={stations:["public-garita5","public-santaclara4","public-concordia"].map(id=>({id,name:id,stale:false,observedAt:t.toISOString(),hourlyRain:0}))};
 const sens={sat:{"101":{lastLevel:0.88,lastObserved:t.toISOString()},"102":{lastLevel:1.2,lastObserved:"2026-10-19T15:00:00Z"}}};
 const r=buildDetailedSituation({weather:w,complementaryWeather:comp,sensors:sens,now:t});
 assert.match(r.situacion,/SIN LECTURA VÁLIDA: X-2 Abraham Calazacón \(última lectura 16\/10[^)]*\); X-6 Alluriquín \(última lectura 11:32\); SAT 3 Río Damas \(última lectura 10:00\)\./);
 assert.doesNotMatch(r.situacion,/SIN LECTURA VÁLIDA:[^\n]*(SAT 2|Santa Martha|Plan Piloto)/);
});
