import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
const base = "https://vigilancia-sd.example/";
const id = "7afec404-0611-490b-a4a7-f5c9489de2b3";

async function click(windowClients, openWindow) {
  const handlers = {};
  vm.runInNewContext(source, {
    URL, console,
    self: {
      location: {origin: new URL(base).origin},
      addEventListener: (type, handler) => {handlers[type] = handler;},
      registration: {showNotification:async()=>{}}
    },
    clients: {matchAll: async () => windowClients, openWindow}
  });
  let awaited;
  let closed = false;
  handlers.notificationclick({
    notification: {data: {url:"/?alert=" + id}, close(){closed = true;}},
    waitUntil(promise){awaited = promise;}
  });
  await awaited;
  assert.equal(closed,true);
}

test("tocar alerta desde iPhone reabre detalle y comunica su id a la PWA",async()=>{
  const messages = [];
  let navigated = "", focused = false, opened = false;
  const client = {
    url:base,
    async navigate(url){navigated=url;return this;},
    async focus(){focused=true;return this;},
    postMessage(value){messages.push(value);}
  };
  await click([client],async()=>{opened=true;});
  assert.equal(navigated,base+"?alert="+id);
  assert.equal(focused,true);
  assert.equal(messages.length,1);
  assert.equal(messages[0].type,"OPEN_ALERT");
  assert.equal(messages[0].alertId,id);
  assert.equal(opened,false);
});

test("si iOS falla al navegar, intenta mostrar reporte en ventana existente",async()=>{
  let messages = [], focused = false, opened = false;
  const client = {
    url:base,
    async navigate(){throw Error("no disponible en iOS");},
    async focus(){focused=true;},
    postMessage(x){messages.push(x);}
  };
  await click([client],async()=>{opened=true;});
  assert.equal(focused,true);
  assert.equal(messages[0].alertId,id);
  assert.equal(opened,false);
});

test("sin ventana previa, abre el enlace directo y no solamente la portada",async()=>{
  let destination;
  await click([],async(url)=>{destination=url;});
  assert.equal(destination,base+"?alert="+id);
});

test('Push con JSON null no rompe el service worker y muestra aviso genérico',async()=>{
  const handlers={},shown=[];
  vm.runInNewContext(source,{URL,console,self:{location:{origin:new URL(base).origin},
    addEventListener:(type,handler)=>handlers[type]=handler,
    registration:{showNotification:async(title,options)=>shown.push({title,options})}}});
  let pending;handlers.push({data:{json:()=>null},waitUntil:p=>pending=p});await pending;
  assert.equal(shown.length,1);assert.equal(shown[0].options.data.url,'/');
});
