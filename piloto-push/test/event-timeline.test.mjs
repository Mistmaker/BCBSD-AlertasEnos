import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import vm from "node:vm";

// Extrae la lógica de relación de eventos de app.js y la evalúa aislada.
const app=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
const start=app.indexOf("const EVENT_GAP_MS"),end=app.indexOf("async function renderEventTimeline");
const ctx={allRecentAlerts:[]};vm.createContext(ctx);
vm.runInContext(app.slice(start,end)+";this.eventTimelineFor=eventTimelineFor;",ctx);
const a=(id,category,location,at,title=id)=>({id,category,location,title,publishedAt:at});
const list=[
 a("s1","ascenso_sat","Río Damas – sector de SAT 2","2026-10-20T03:45:00Z","Ascenso leve"),
 a("s2","ascenso_sat","Río Damas – sector de SAT 2","2026-10-20T04:05:00Z","Ascenso continuo"),
 a("s3","ascenso_sat","Río Damas – sector de SAT 2","2026-10-20T06:15:00Z","Sin alerta"),
 a("t1","ascenso_sat","Río Damas – sector de SAT 3","2026-10-20T03:10:00Z"),
 a("old","ascenso_sat","Río Damas – sector de SAT 2","2026-10-19T08:00:00Z"),
 a("m1","monitoreo_inactivo","Río Damas · SAT 2","2026-10-20T07:54:00Z"),
 a("m2","monitoreo_recuperado","Río Damas · SAT 2","2026-10-20T22:39:00Z")];

test("las actualizaciones del mismo SAT quedan relacionadas en orden",()=>{
 assert.deepEqual([...ctx.eventTimelineFor("s2",list)].map(x=>x.id),["s1","s2","s3","m1"]);
});
test("no mezcla otro sensor ni un episodio separado por más de 6 h",()=>{
 assert.ok(!ctx.eventTimelineFor("s1",list).some(x=>x.id==="t1"||x.id==="old"));
 assert.equal(ctx.eventTimelineFor("old",list).length,0);
});
test("el mismo SAT relaciona nivel, sin datos y recuperación dentro de 6 h",()=>{
 // s3 (06:15) y m1 sin datos (07:54) son el mismo sensor; m2 llega 14 h después.
 assert.deepEqual([...ctx.eventTimelineFor("m1",list)].map(x=>x.id),["s1","s2","s3","m1"]);
 assert.equal(ctx.eventTimelineFor("m2",list).length,0);
 const close=[...list,a("m3","monitoreo_recuperado","Río Damas · SAT 2","2026-10-20T09:30:00Z")];
 assert.deepEqual([...ctx.eventTimelineFor("m3",close)].map(x=>x.id),["s1","s2","s3","m1","m3"]);
});
test("estaciones distintas no se mezclan",()=>{
 const st=[a("x1","monitoreo_inactivo","Estación X-6 Alluriquín","2026-10-20T10:00:00Z"),
  a("x2","monitoreo_recuperado","Estación X-6 Alluriquín","2026-10-20T11:00:00Z"),
  a("y1","monitoreo_inactivo","Estación X-7 Santa María del Toachi","2026-10-20T10:30:00Z")];
 assert.deepEqual([...ctx.eventTimelineFor("x1",st)].map(x=>x.id),["x1","x2"]);
});
