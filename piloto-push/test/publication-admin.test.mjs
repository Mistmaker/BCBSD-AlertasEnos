import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
const id="7afec404-0611-490b-a4a7-f5c9489de2b3";
class KV {
  constructor(){this.data=new Map();this.expirations=new Map();}
  async get(key,format){const value=this.data.get(key);return value===undefined?null:format==="json"?JSON.parse(value):value;}
  async put(key,value,options={}){this.data.set(key,value);this.expirations.set(key,options.expiration);}
  async list({prefix=""}={}){return {keys:[...this.data.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})),list_complete:true};}
}
async function setup(){
  const env={ADMIN_TOKEN:"private-admin",ALERTS:new KV(),SUBSCRIPTIONS:new KV(),
    VAPID_PUBLIC_KEY:"p",VAPID_PRIVATE_KEY:"s",VAPID_SUBJECT:"mailto:test@example.com",ENROLL_CODE:"enroll"};
  const time=new Date().toISOString();
  await env.ALERTS.put("alert:"+id,JSON.stringify({id,title:"Lluvia registrada",body:"Medición real",
    location:"Alluriquín",observedAt:time,publishedAt:time,source:"sensor",test:false}));
  await env.ALERTS.put("native:state",'{"rain":{"level":2},"sat":{"level":1}}');
  await env.ALERTS.put("incident:dedupe-example","keep");
  return env;
}
async function call(env,path,body,token){
  const response=await worker.fetch(new Request("https://test.example"+path,{
    method:body===undefined?"GET":"POST",headers:{
      ...(body===undefined?{}:{"content-type":"application/json"}),
      ...(token?{"x-admin-token":token}:{})
    },...(body===undefined?{}:{body:JSON.stringify(body)})
  }),env);
  return {status:response.status,data:await response.json()};
}
test("solo administrador puede consultar y retirar publicaciones",async()=>{
  const env=await setup();
  for(const token of [undefined,"wrong"]){
    assert.equal((await call(env,"/api/admin/publications",undefined,token)).status,401);
    assert.equal((await call(env,"/api/admin/publications/visibility",{id,hidden:true},token)).status,401);
  }
  assert.equal((await call(env,"/api/alerts/recent")).data.alerts.length,1);
  assert.equal((await env.ALERTS.get("alert:"+id,"json")).hiddenFromHistoryAt,undefined);
});
test("retirar y restaurar cambia solo la lista; conserva detalle, estado y antirrepetición",async()=>{
  const env=await setup();
  const alert=await env.ALERTS.get("alert:"+id,"json");
  const state=await env.ALERTS.get("native:state");
  const hidden=await call(env,"/api/admin/publications/visibility",{id,hidden:true},"private-admin");
  assert.equal(hidden.status,200);
  assert.equal(hidden.data.notificationSent,false);
  assert.equal((await call(env,"/api/alerts/recent")).data.alerts.length,0);
  const admin=(await call(env,"/api/admin/publications",undefined,"private-admin")).data;
  assert.equal(admin.alerts.length,1);
  assert.ok(admin.alerts[0].hiddenFromHistoryAt);
  const detail=(await call(env,"/api/alerts/"+id)).data.alert;
  assert.equal(detail.title,alert.title);
  assert.equal(detail.hiddenFromHistoryAt,undefined);
  assert.equal(await env.ALERTS.get("native:state"),state);
  assert.equal(await env.ALERTS.get("incident:dedupe-example"),"keep");
  const expiration=Math.floor(Date.parse(alert.publishedAt)/1000)+14*86400;
  assert.equal(env.ALERTS.expirations.get("alert:"+id),expiration);
  const restored=await call(env,"/api/admin/publications/visibility",{id,hidden:false},"private-admin");
  assert.equal(restored.status,200);
  assert.equal(restored.data.notificationSent,false);
  assert.equal((await call(env,"/api/alerts/recent")).data.alerts.length,1);
  assert.equal(env.ALERTS.expirations.get("alert:"+id),expiration);
});
test("rechaza acciones inválidas, pruebas y avisos vencidos",async()=>{
  const env=await setup();
  assert.equal((await call(env,"/api/admin/publications/visibility",{id,hidden:"yes"},"private-admin")).status,400);
  await env.ALERTS.put("alert:"+id,JSON.stringify({id,test:true}));
  assert.equal((await call(env,"/api/admin/publications/visibility",{id,hidden:true},"private-admin")).status,404);
  await env.ALERTS.put("alert:"+id,JSON.stringify({id,test:false,publishedAt:"2000-01-01T00:00:00Z"}));
  assert.equal((await call(env,"/api/admin/publications/visibility",{id,hidden:true},"private-admin")).status,404);
});

test("administrador puede consultar la siguiente página del historial",async()=>{
  const env=await setup();
  const seen=[];
  env.ALERTS.list=async options=>{
    seen.push(options.cursor);
    return options.cursor
      ? {keys:[{name:"alert:"+id}],list_complete:true}
      : {keys:[],list_complete:false,cursor:"next-page"};
  };
  const first=await call(env,"/api/admin/publications",undefined,"private-admin");
  assert.equal(first.data.nextCursor,"next-page");
  const second=await call(env,"/api/admin/publications?cursor=next-page",undefined,"private-admin");
  assert.equal(second.data.nextCursor,null);
  assert.equal(second.data.alerts[0].id,id);
  assert.deepEqual(seen,[undefined,"next-page"]);
});
