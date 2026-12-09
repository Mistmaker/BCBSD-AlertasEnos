import test from "node:test";
import assert from "node:assert/strict";
import {documentedRoadReports,roadReportsForSituation} from "../src/road-evidence.js";
import {buildDetailedSituation} from "../src/situation-detailed.js";
import {composeSituationNews} from "../src/situation-news.js";
import worker from "../src/worker.js";

const now=new Date("2026-10-12T06:44:00Z"); // 01:44 Ecuador
test("comunicado MIT aportado actualiza Mercedes sin inventar fecha de publicación ni habilitación total",()=>{
 const time=new Date("2026-10-12T21:35:00-05:00");
 const road=documentedRoadReports(time).find(r=>r.id==="mercedes-bancos-colapso-20261012");
 assert.equal(road.phase,"ruta_alterna_anunciada");assert.equal(road.publishedAt,null);
 assert.match(road.basis,/aportado/);assert.doesNotMatch(road.status,/vía habilitada/);
 const old={...road,kind:"colapso_reportado",phase:null,revision:null,publishedAt:"2026-10-12T12:06:00Z",evidenceReceivedAt:null};
 const merged=roadReportsForSituation({checkedAt:time.toISOString(),reports:[old]},time);
 assert.equal(merged.find(r=>r.id===road.id).phase,"ruta_alterna_anunciada");
});
class MemoryKV {
  constructor(){this.data=new Map();}
  async get(k,mode){const v=this.data.get(k);return v==null?null:mode==="json"?JSON.parse(v):v;}
  async put(k,v){this.data.set(k,v);}
  async delete(k){this.data.delete(k);}
  async list(){return {keys:[],list_complete:true};}
}
const env=()=>({ALERTS:new MemoryKV(),SUBSCRIPTIONS:new MemoryKV(),
  ADMIN_TOKEN:"test",ENROLL_CODE:"test",VAPID_PUBLIC_KEY:"a",
  VAPID_PRIVATE_KEY:"b",VAPID_SUBJECT:"mailto:test@example.com"});

test("dos fuentes verificadas aparecen incluso con red caída y sin reportes en KV",()=>{
  const reports=roadReportsForSituation(null,now);
  assert.equal(reports.length,2);
  assert.equal(reports[0].id,"aloag-20261013-km88-91");
  assert.equal(reports[1].id,"esmeraldas-socavon-20261009");
  assert.match(reports[0].description,/13 de octubre.*05:00 a 18:00/);
  assert.match(reports[0].status,/programado/);
  assert.match(reports[0].source,/gptsachila\.gob\.ec/);
  assert.match(reports[1].location,/Hólger Polanco y Río Zamora/);
  assert.match(reports[1].description,/12 de octubre/);
  assert.match(reports[1].source,/lahora\.com\.ec/);
  assert.match(reports[1].certainty,/no certifica el estado de tránsito/);
  assert.equal(reports[0].publishedAt,null,"La Prefectura no indicó hora de publicación verificable");
  assert.equal(reports[1].publishedAt,"2026-10-12T05:01:00.000Z");
  assert.ok(reports.every(r=>r.basis.includes("documentado")));
});
test("fallos actuales de fuentes no borran reportes documentados, pero se distingue verificación",()=>{
  const checked={checkedAt:now.toISOString(),reports:[],errors:["Prefectura no accesible"]};
  assert.equal(roadReportsForSituation(checked,now).length,2);
  const recent={checkedAt:now.toISOString(),reports:[{
    id:"esmeraldas-socavon-20261009",title:"Reporte automático nuevo",
    description:"Afectación ratificada por nota de prensa revisada",location:"Avenida Esmeraldas",
    status:"reapertura sin verificar",source:"https://www.lahora.com.ec/santodomingo/xxx"
  }]};
  const merged=roadReportsForSituation(recent,now);
  assert.equal(merged.length,2);
  assert.equal(merged[1].basis,"fuente consultada automáticamente");
  assert.equal(merged[0].basis,"documentado; no revalidado en vivo");
  assert.equal(merged[1].title,"Reporte automático nuevo");
});
test("el informe Situación describe dos afectaciones, fechas, origen y sin decir 'no reportes'",()=>{
  const reports=roadReportsForSituation(null,now);
  const detailed=buildDetailedSituation({roadWarnings:reports,now});
  assert.match(detailed.novedades,/ALÓAG/);
  assert.match(detailed.novedades,/ESMERALDAS/);
  assert.match(detailed.novedades,/Hólger Polanco y Río Zamora/);
  assert.match(detailed.novedades,/13 de octubre/);
  assert.match(detailed.novedades,/05:00 a 18:00/);
  assert.match(detailed.novedades,/Fecha de la fuente/);
  assert.match(detailed.novedades,/documentado; no revalidado en vivo/);
  assert.doesNotMatch(detailed.novedades,/No hay un reporte vial actual verificable/);
  const summary=composeSituationNews({roads:reports,now});
  assert.match(summary,/REPORTES VIALES/);
});
test("cierre previsto se sustituye cuando llega comunicado de Prefectura hasta nuevo aviso",()=>{
  const during=roadReportsForSituation(null,new Date("2026-10-13T09:00:00-05:00"));
  assert.match(during[0].status,/ejecución real no confirmada/);
  const after=roadReportsForSituation(null,new Date("2026-10-13T19:00:00-05:00"));
  assert.equal(after[0].id,"aloag-20261013-km88-91");
  assert.equal(after[0].revision,"prefectura-comunicado-prorroga-km91-20261013");
  assert.match(after[0].status,/hasta nuevo aviso/);
  assert.doesNotMatch(after[0].status,/reapertura sin verificar/);
  const beyondInitial=roadReportsForSituation(null,new Date("2026-10-14T10:30:00-05:00"));
  assert.equal(beyondInitial.length,1,"el comunicado no desaparece con el antiguo horario programado");
  assert.match(beyondInitial[0].title,/VÍA HABILITADA/);
  assert.equal(beyondInitial[0].phase,"reapertura_reportada");
  const ended=roadReportsForSituation(null,new Date("2026-10-17T00:01:00-05:00"));
  assert.deepEqual(ended,[],"caduca la presentación documental sin afirmar vigencia indefinida");
});
test("backend API Situación nunca silencia documentos cuando fallan páginas externas",async(t)=>{
  // Fecha del escenario: las fuentes documentadas deben seguir vigentes en la prueba.
  t.mock.timers.enable({apis:["Date"],now:new Date("2026-10-13T13:00:00Z")});
  const e=env();
  // API no debe necesitar conexión de red ni una notificación previa para mostrar contexto.
  const response=await worker.fetch(new Request("https://example.com/api/cantonal"),e);
  assert.equal(response.status,200);
  const report=await response.json();
  assert.equal(report.roadWarnings.length,documentedRoadReports(new Date()).length);
  assert.match(report.detailedReport.novedades,/ALÓAG/);
  assert.match(report.detailedReport.novedades,/ESMERALDAS/);
  assert.match(report.newsSummary,/REPORTES VIALES/);
  assert.equal(report.report,null);
  const diag=await worker.fetch(new Request("https://example.com/api/road/status"),e);
  const d=await diag.json();
  assert.equal(d.reports.length,documentedRoadReports(new Date()).length);
  assert.equal(d.documentedFallback,true);
  assert.equal(d.lastCheckedAt,null);
  assert.equal(d.stale,true);
});


test("Mercedes documentado tiene fecha, procedencia y caduca; nunca estado activo inferido",()=>{
  const time=new Date("2026-10-12T15:50:00-05:00");
  const reports=documentedRoadReports(time);
  assert.equal(reports.length,3);
  const road=reports.find(x=>x.id==="mercedes-bancos-colapso-20261012");
  assert.equal(road.publishedAt,"2026-10-12T12:06:00.000Z");
  assert.equal(road.corroboratingSources.length,2);
  assert.match(road.certainty,/no certifica cierre activo/);
  assert.match(road.status,/rehabilitación posteriores sin verificar/);
  assert.ok(roadReportsForSituation({checkedAt:time.toISOString(),reports:[]},time).some(x=>x.id===road.id));
  const expires=new Date("2026-10-14T07:06:00-05:00");
  assert.ok(!documentedRoadReports(expires).some(x=>x.id===road.id));
  const staleLive={checkedAt:expires.toISOString(),reports:[road]};
  assert.ok(!roadReportsForSituation(staleLive,expires).some(x=>x.id===road.id));
});

