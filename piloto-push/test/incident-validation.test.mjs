import test from "node:test";
import assert from "node:assert/strict";
import {validateIncident, dedupeIdentity} from "../src/validate-incident.js";

const NOW = Date.parse("2026-10-11T17:00:00Z");
function validEvent(overrides={}) {
  return {
    verified:true,
    importance:"alta",
    category:"cierre_vial",
    eventKey:"santo-domingo-alluriquin-km-50-incidente-123",
    title:"🚧 Cierre total de vía reportado",
    body:"Vía cerrada en tramo indicado por reporte oficial verificable.",
    location:"Vía Santo Domingo–Alluriquín",
    roadSection:"Km 50, sector de acceso",
    impact:"cierre_total",
    status:"activo",
    source:"Entidad responsable de la vía (ejemplo)",
    verificationReference:"Boletín verificado #123 (ejemplo)",
    observedAt:"2026-10-11T16:55:00Z",
    recommendation:"Evitar circular por el tramo hasta información oficial.",
    ...overrides
  };
}
test("acepta cierre total verificado de importancia alta",()=>{
  const r=validateIncident(validEvent(),NOW);
  assert.equal(r.category,"cierre_vial");
  assert.equal(r.roadSection,"Km 50, sector de acceso");
  assert.equal(r.impact,"cierre_total");
});
test("acepta accidente grave y colapso de infraestructura",()=>{
  for(const category of ["accidente_grave","colapso_vial","colapso_estructural"]) {
    assert.equal(validateIncident(validEvent({category}),NOW)?.category,category);
  }
});
test("rechaza reporte no verificado e incidente menor",()=>{
  assert.equal(validateIncident(validEvent({verified:false}),NOW),null);
  assert.equal(validateIncident(validEvent({importance:"baja"}),NOW),null);
  assert.equal(validateIncident(validEvent({category:"accidente"}),NOW),null);
});
test("rechaza incidente sin tramo, impacto o referencia",()=>{
  for(const changes of [
    {roadSection:""},{impact:""},{verificationReference:""},{status:""},{source:""}
  ]) assert.equal(validateIncident(validEvent(changes),NOW),null);
});
test("rechaza eventos viejos o demasiado en el futuro",()=>{
  assert.equal(validateIncident(validEvent({observedAt:"2026-10-09T10:00:00Z"}),NOW),null);
  assert.equal(validateIncident(validEvent({observedAt:"2026-10-11T18:00:00Z"}),NOW),null);
});
test("permite avisar restablecimiento sin repetir cierre activo",()=>{
  const closed=validEvent(), reopened=validEvent({status:"restablecido",impact:"paso_controlado"});
  assert.equal(dedupeIdentity(closed),dedupeIdentity(validEvent()));
  assert.notEqual(dedupeIdentity(closed),dedupeIdentity(reopened));
});
test("admite lluvia verificada sin campos viales",()=>{
  const data=validEvent({category:"lluvia"});
  delete data.roadSection;
  delete data.impact;
  delete data.status;
  delete data.verificationReference;
  assert.equal(validateIncident(data,NOW)?.category,"lluvia");
});

test("admite aviso informativo de lluvia leve con nivel verificable",()=>{
  const {roadSection, impact, status, verificationReference, ...base}=validEvent({category:"lluvia",importance:"informativa",level:"leve"});
  const alert=validateIncident(base,NOW);
  assert.equal(alert?.level,"leve");
  assert.equal(alert?.importance,"informativa");
});
test("admite UV 7 sin calificarlo como extremo",()=>{
  const {roadSection, impact, status, verificationReference, ...base}=validEvent({category:"radiacion_uv",importance:"informativa",level:"alto"});
  const alert=validateIncident(base,NOW);
  assert.equal(alert?.category,"radiacion_uv");
  assert.equal(alert?.level,"alto");
});
test("descarta niveles de alerta desconocidos",()=>{
  const {roadSection, impact, status, verificationReference, ...base}=validEvent({category:"lluvia",importance:"informativa",level:"tsunami"});
  assert.equal(validateIncident(base,NOW),null);
});

test("el reporte ENOS acepta siete secciones y mantiene incidentes múltiples",()=>{
  const {roadSection,impact,status,verificationReference,...event} = validEvent({
    category:"otro_incidente",level:"incidente",importance:"alta"
  });
  const report={
    generatedAt:"2026-10-11T16:55:00Z",
    advertencia:"Boletín vigente consultado",
    situacion:"Lluvia medida en estación",
    tendencia:"Variación observada, no pronóstico",
    sngr:"Novedad publicada por SNGR",
    novedades:"Inundaciones, deslizamientos, aluviones, colapsos, accidentes y socavones",
    fuentes:"Estaciones BCB-SD; SNGR; INAMHI; ECU 911 no conectado",
    operativa:"Verificar la zona y mantener las comunicaciones"
  };
  const result=validateIncident({...event,report},NOW);
  assert.equal(result.report?.novedades,report.novedades);
  assert.equal(Date.parse(result.report?.generatedAt),Date.parse(report.generatedAt));
});
test("rechaza reportes ENOS incompletos, largos o con propiedades no autorizadas",()=>{
  const {roadSection,impact,status,verificationReference,...event} = validEvent({category:"lluvia"});
  const base={
    generatedAt:"2026-10-11T16:55:00Z", advertencia:"nueva",
    situacion:"local",tendencia:"observada",sngr:"sin nuevos reportes",
    novedades:"sin reporte verificable",fuentes:"BCBSD",operativa:"verificar"
  };
  for(const report of [
    {...base,novedades:""}, {...base,novedades:"x".repeat(551)},
    {...base,generatedAt:"2026-10-09T16:00:00Z"},
    {...base,injection:"<script>alert(1)</script>"}
  ]) assert.equal(validateIncident({...event,report},NOW),null);
  assert.equal(validateIncident({...event,report:base},NOW)?.report.novedades,base.novedades);
});
