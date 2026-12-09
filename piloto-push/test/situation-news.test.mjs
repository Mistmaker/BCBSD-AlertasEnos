import test from "node:test";
import assert from "node:assert/strict";
import {composeSituationNews} from "../src/situation-news.js";
import worker from "../src/worker.js";

class MemoryKV {
 constructor(){this.entries=new Map();}
 async get(k,mode){const value=this.entries.get(k);return value===undefined?null:mode==="json"?JSON.parse(value):value;}
 async put(k,v){this.entries.set(k,v);}
 async delete(k){this.entries.delete(k);}
 async list(){return {keys:[]};}
}
const now=new Date("2026-10-12T06:15:00.000Z");
const official={
 id:"inamhi-79-2026-10-11",title:"⚠️ INAMHI · ADVERTENCIA METEOROLÓGICA N.º 79",
 startsAt:"2026-10-11T15:00:00-05:00",expiresAt:"2026-10-14T10:00:00-05:00",
 description:"Incrementarán las lluvias en Santo Domingo",
 url:"https://x.com/inamhi_ec/status/2109379233210593446"
};
const baseReport=()=>({
 generatedAt:new Date().toISOString(),advertencia:"Reporte instrumental sin fuentes oficiales",
 situacion:"Estaciones meteorológicas 5/5",tendencia:"Lluvia estable",
 sngr:"Estado sin verificar",novedades:"Incidentes territoriales no consultados en este corte de sensores.",
 fuentes:"Estaciones BCB-SD 5/5",operativa:"Vigilar condiciones"
});
const env=()=>({
 VAPID_PUBLIC_KEY:"key",VAPID_PRIVATE_KEY:"key",VAPID_SUBJECT:"mailto:test@example.com",
 ENROLL_CODE:"test",ADMIN_TOKEN:"test",SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV()
});
async function cantonal(environment){
 const response=await worker.fetch(new Request("https://test.example/api/cantonal"),environment);
 return response.json();
}
test("el aviso 79 reemplaza inmediatamente el texto genérico de novedades de sensores",async(t)=>{
  // Fecha del escenario: las fuentes documentadas deben seguir vigentes en la prueba.
  t.mock.timers.enable({apis:["Date"],now:new Date("2026-10-13T13:00:00Z")});
 const input=env();await input.ALERTS.put("cantonal:latest",JSON.stringify(baseReport()));
 await input.ALERTS.put("official:latest",JSON.stringify(official));
 const json=await cantonal(input);
 assert.equal(json.ok,true);
 assert.equal(json.officialWarning.id,official.id);
 assert.match(json.report.novedades,/ADVERTENCIA OFICIAL VIGENTE/i);
 assert.match(json.report.novedades,/N.º 79/);
 assert.match(json.report.novedades,/PRONÓSTICO/i);
 assert.match(json.report.novedades,/no se confirma ni descarta/i);
 assert.doesNotMatch(json.report.novedades,/Incidentes territoriales no consultados en este corte de sensores/);
 assert.equal(json.newsSummary,json.report.novedades);
 assert.ok(json.report.novedades.length<=550);
 assert.match(json.report.advertencia,/ADVERTENCIA METEOROLÓGICA N.º 79/);
});
test("un cierre programado aparece como reporte vial, no como cierre activo",async()=>{
 const input=env();await input.ALERTS.put("cantonal:latest",JSON.stringify(baseReport()));
 await input.ALERTS.put("road:latest",JSON.stringify({
   checkedAt:new Date().toISOString(),
   reports:[{id:"aloag",title:"Intervención programada Alóag-Santo Domingo",
     status:"PROGRAMADA",description:"Trabajo vial previsto",source:"https://gptsachila.gob.ec/",publishedAt:new Date().toISOString()}]
 }));
 const result=await cantonal(input);
 assert.match(result.report.novedades,/REPORTES VIALES/i);
 assert.match(result.report.novedades,/programado no significa cierre activo/i);
 assert.equal(result.report.novedades,result.newsSummary);
});
test("sin corte instrumental, la advertencia sigue disponible y no se inventan valores de sensores",async(t)=>{
  // Fecha del escenario: las fuentes documentadas deben seguir vigentes en la prueba.
  t.mock.timers.enable({apis:["Date"],now:new Date("2026-10-13T13:00:00Z")});
 const input=env();await input.ALERTS.put("official:latest",JSON.stringify(official));
 const result=await cantonal(input);
 assert.equal(result.report,null);
 assert.match(result.newsSummary,/ADVERTENCIA OFICIAL/);
 assert.equal(result.officialWarning.id,official.id);
 assert.match(result.message,/Sin último corte instrumental/);
});
test("alerta vencida no se muestra como vigente",async()=>{
 const input=env();await input.ALERTS.put("official:latest",JSON.stringify({...official,
   expiresAt:"2026-10-11T17:00:00-05:00"}));
 const result=await cantonal(input);
 assert.equal(result.officialWarning,null);
 assert.doesNotMatch(result.newsSummary,/ADVERTENCIA OFICIAL VIGENTE/);
});
test("noticias claras no proclaman ausencia total de incidentes",()=>{
 const summary=composeSituationNews({warning:null,roads:[],now});
 assert.match(summary,/No implica ausencia de riesgos/);
 assert.match(summary,/no se confirma ni descarta/i);
});

