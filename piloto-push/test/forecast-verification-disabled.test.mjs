import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFile} from "node:fs/promises";
const source=await readFile(new URL("../scripts/verify-forecast-bulletins.mjs",import.meta.url),"utf8");
async function run(daily){
 const checks=[];
 const data={
  "/api/official/status":{ok:true,activeWarning:null},
  "/api/admin/check-forecast-bulletins":{ok:true,status:{checkedAt:"2026-10-14T07:00:00Z",errors:[]}},
  "/api/forecast-updates/status":{ok:true,bulletin:null,status:{checkedAt:"2026-10-14T07:00:00Z"}},
  "/api/cantonal":{ok:true,detailedReport:{tendencia:"Pronóstico separado"}},
  "/api/daily/status":daily
 };
 return vm.runInNewContext("(async()=>{"+source+"})()",{
  process:{env:{ADMIN_TOKEN:"prueba-aislada"}},console:{log:()=>{}},
  fetch:async url=>{const path=new URL(url).pathname;checks.push(path);return {ok:true,json:async()=>data[path]};}
 });
}
test("comprobación de pronósticos respeta el reporte08 habilitado",async()=>{
 await run({ok:true,enabled:true,schedule:"08:00 America/Guayaquil"});
});
test("comprobación detecta una desactivación accidental del reporte matinal",async()=>{
 await assert.rejects(run({ok:true,enabled:false,schedule:null,nextAt:null}),/debe estar habilitado/);
});
