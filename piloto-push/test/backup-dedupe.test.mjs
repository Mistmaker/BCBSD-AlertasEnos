import test from "node:test";
import assert from "node:assert/strict";
import worker, {backupCoveredKind} from "../src/worker.js";

// El respaldo de GitHub publica por /api/publish. Si Cloudflare vigila al día,
// los avisos que Cloudflare ya emite (SAT, lluvia, UV, INAMHI) no se repiten.
class MemoryKV{constructor(){this.data=new Map();}
 async get(k,f){const v=this.data.get(k);return v===undefined?null:f==="json"?JSON.parse(v):v;}
 async put(k,v){this.data.set(k,v);} async delete(k){this.data.delete(k);}
 async list({prefix=""}={}){return {keys:[...this.data.keys()].filter(x=>x.startsWith(prefix)).map(name=>({name}))};}}
const env=()=>({ADMIN_TOKEN:"admin",ENROLL_CODE:"x",VAPID_PUBLIC_KEY:"p",VAPID_PRIVATE_KEY:"k",
 VAPID_SUBJECT:"mailto:t@e.org",SUBSCRIPTIONS:new MemoryKV(),ALERTS:new MemoryKV()});
const call=async(e,body)=>{const r=await worker.fetch(new Request("https://t.example/api/publish",{method:"POST",
 headers:{"content-type":"application/json","x-admin-token":"admin"},body:JSON.stringify(body)}),e);
 return {status:r.status,payload:await r.json()};};
const ago=m=>new Date(Date.now()-m*60000).toISOString();
const sat={verified:true,category:"ascenso_sat",importance:"informativa",level:"rio_aviso",
 eventKey:"sat-102-ascenso-"+Date.parse(ago(2)),title:"🟡🌊 RÍO DAMAS · SAT 3 · AVISO – Ascenso leve",
 body:"Nivel del agua: 1,60 m.",location:"Río Damas – sector de SAT 3",source:"SAT BCB-SD, locid=102",
 observedAt:ago(2),recommendation:"Vigilar el cauce."};
const inamhi={verified:true,category:"alerta_oficial",importance:"alta",level:"finalizado",
 eventKey:"fin-abc123",title:"INAMHI · FIN DE VIGENCIA",body:"Finalizó la vigencia del aviso.",
 location:"Cantón Santo Domingo",source:"INAMHI CAP",observedAt:ago(2),recommendation:"Consultar INAMHI."};

test("clasifica qué avisos del respaldo emite Cloudflare por su cuenta",()=>{
 assert.equal(backupCoveredKind(sat),"sat");
 assert.equal(backupCoveredKind(inamhi),"inamhi");
 assert.equal(backupCoveredKind({category:"lluvia",eventKey:"lluvia-ambient-6-ciclo-4-categoria-3"}),"lluvia");
 assert.equal(backupCoveredKind({category:"radiacion_uv",eventKey:"uv-ambient-1-ciclo-1-categoria-2"}),"uv");
 assert.equal(backupCoveredKind({category:"otro_incidente",eventKey:"sngr-evento-55"}),null);
});

test("con Cloudflare al día, el SAT del respaldo no se vuelve a notificar",async()=>{
 const e=env();
 await e.ALERTS.put("native:last-monitor",JSON.stringify({consultedAt:ago(1),sources:{weather:4,sat2:true,sat3:true}}));
 const r=await call(e,sat);
 assert.equal(r.status,200);
 assert.equal(r.payload.duplicate,true);
 assert.equal(r.payload.delegatedToCloudflare,"sat");
 assert.equal([...e.ALERTS.data.keys()].filter(k=>k.startsWith("alert:")).length,0);
});

test("con INAMHI consultado por Cloudflare, el fin de vigencia del respaldo no se repite",async()=>{
 const e=env();
 await e.ALERTS.put("official:cap-last",JSON.stringify({checkedAt:ago(3)}));
 const r=await call(e,inamhi);
 assert.equal(r.payload.delegatedToCloudflare,"inamhi");
});

test("si Cloudflare está atrasado o su SAT no tiene lectura, el respaldo sí puede publicar",async()=>{
 for(const monitor of [{consultedAt:ago(40),sources:{sat2:true,sat3:true}},
                       {consultedAt:ago(1),sources:{sat2:true,sat3:false}},null]){
  const e=env();
  if(monitor)await e.ALERTS.put("native:last-monitor",JSON.stringify(monitor));
  const r=await call(e,sat);
  assert.notEqual(r.payload.delegatedToCloudflare,"sat",JSON.stringify(monitor));
 }
});
