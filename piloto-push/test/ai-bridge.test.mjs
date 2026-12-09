import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
class Memory {
  constructor(){this.items=new Map();}
  async get(key,kind){const value=this.items.get(key);return value===undefined?null:kind==="json"?JSON.parse(value):value;}
  async put(key,value){this.items.set(key,value);}
}
const base="https://example.com/api/integrations/";
const request=(provider,token)=>new Request(base+provider+"/summary",{
  ...(token?{headers:{authorization:"Bearer "+token}}:{})
});
test("los dos puentes están apagados sin claves exclusivas",async()=>{
 const env={ALERTS:new Memory()};
 for(const p of ["chatgpt","claude"]){
   const res=await worker.fetch(request(p),env);
   assert.equal(res.status,404);
 }
});
test("cada proveedor usa su propia credencial",async()=>{
 const env={ALERTS:new Memory(),CHATGPT_BRIDGE_TOKEN:"alpha-test",CLAUDE_BRIDGE_TOKEN:"beta-test"};
 assert.equal((await worker.fetch(request("chatgpt","beta-test"),env)).status,401);
 assert.equal((await worker.fetch(request("claude","alpha-test"),env)).status,401);
});
test("consulta autorizada: lectura sin datos de dispositivos ni mutaciones",async()=>{
 const kv=new Memory(),timestamp=new Date().toISOString();
 await kv.put("native:weather-visual",JSON.stringify({generatedAt:timestamp,
   stations:[{id:"ambient-6",name:"Alluriquín",observedAt:timestamp,hourlyRainMm:0.6,
    rainLevel:"leve",privateIdentifier:"INTERNAL"}]}));
 await kv.put("native:last-monitor",JSON.stringify({consultedAt:timestamp,sources:{weather:5,sat2:true,sat3:true},secret:"INTERNAL"}));
 const env={ALERTS:kv,CHATGPT_BRIDGE_TOKEN:"alpha-test",CLAUDE_BRIDGE_TOKEN:"beta-test"};
 const before=[...kv.items.entries()];
 for(const p of ["chatgpt","claude"]){
   const response=await worker.fetch(request(p,p==="chatgpt"?"alpha-test":"beta-test"),env);
   assert.equal(response.status,200);
   const data=await response.json();
   assert.equal(data.readOnly,true);
   assert.equal(data.weather.stations[0].hourlyRainMm,0.6);
   assert.equal(data.monitoring.lastCheckedAt,timestamp);
   assert.equal(JSON.stringify(data).includes("INTERNAL"),false);
   assert.equal(response.headers.get("cache-control"),"no-store");
 }
 assert.deepEqual([...kv.items.entries()],before);
});
