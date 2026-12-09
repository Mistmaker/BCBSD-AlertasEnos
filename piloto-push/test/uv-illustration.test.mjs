import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFile} from "node:fs/promises";
test("UV: imagen local autorizada en Push; otras alertas y URLs externas no reciben imagen",async()=>{
 const source=await readFile(new URL("../public/sw.js",import.meta.url),"utf8");
 for(const [image,expected] of [["/uv-proteccion.png",true],[undefined,false],["https://evil.invalid/track.png",false]]){
  const listeners={},shown=[];
  vm.runInNewContext(source,{self:{addEventListener:(k,f)=>listeners[k]=f,registration:{showNotification:async(t,o)=>shown.push(o)}},console,URL});
  let completion;
  listeners.push({data:{json:()=>({title:"UV",image,url:"/?alert=example"})},waitUntil:p=>completion=p});
  await completion;
  assert.equal(shown[0].image,expected?"/uv-proteccion.png":undefined);
  assert.equal(shown[0].data.url,"/?alert=example");
 }
});
test("UV: recurso de ilustración existe y conserva formato PNG",async()=>{
 const file=await readFile(new URL("../public/uv-proteccion.png",import.meta.url));
 assert.deepEqual([...file.subarray(0,8)],[137,80,78,71,13,10,26,10]);
});
