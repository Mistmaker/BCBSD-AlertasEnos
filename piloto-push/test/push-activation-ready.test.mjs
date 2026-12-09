import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
function harness({ready,active=false,permission='granted',timers={setTimeout,clearTimeout}}={}){
 const nodes=new Map(),requests=[];let subscriptions=0;
 const el=id=>{if(!nodes.has(id))nodes.set(id,{value:'SD-'+'A'.repeat(36),disabled:false,hidden:false,
  textContent:'',dataset:{},addEventListener(){},setAttribute(){},append(){},replaceChildren(){},querySelectorAll(){return[];}});return nodes.get(id);};
 const subscription={toJSON:()=>({endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{auth:'auth',p256dh:'key'}})};
 const registration={active:active?{}:null,pushManager:{getSubscription:async()=>null,
  subscribe:async()=>{assert.ok(registration.active,'subscribe requiere servicio activo');subscriptions++;return subscription;}}};
 const context={document:{getElementById:el,createElement:()=>el('new')},navigator:{userAgent:'Android',serviceWorker:{
  ready:ready?ready(registration):Promise.resolve(registration),addEventListener(){}}},
  window:{addEventListener(){}},matchMedia:()=>({matches:false}),location:{href:'https://test.example/'},history:{},
  Notification:{permission,requestPermission:async()=>permission},URL,Intl,Date,console,Uint8Array,atob,
  ...timers,fetch:async(path,options)=>{requests.push({path,options});return {ok:true,status:200,json:async()=>({ok:true})};}};
 vm.createContext(context);
 vm.runInContext(source.replace(/setup\(\)\.catch\([^\n]+\);/,'')+
  '\n globalThis.testAPI={activate,waitForPushService,setRegistration:r=>{registration=r;vapidKey="AAAA";}};',context);
 context.testAPI.setRegistration(registration);
 return {api:context.testAPI,el,registration,requests,subscriptions:()=>subscriptions};
}
test('primera instalación espera activación antes de suscribir y enviar código',async()=>{
 let finish;const h=harness({ready:r=>new Promise(resolve=>{finish=()=>{r.active={};resolve(r);};})});
 const pending=h.api.activate();await Promise.resolve();await Promise.resolve();
 assert.equal(h.subscriptions(),0);assert.equal(h.requests.length,0);finish();await pending;
 assert.equal(h.subscriptions(),1);assert.equal(h.requests.filter(x=>x.path==='/api/subscribe').length,1);
 assert.match(h.el('subscriptionStatus').textContent,/Teléfono registrado/);assert.equal(h.el('activate').disabled,false);
});
test('dispositivo con servicio activo continúa sin esperar otro registro',async()=>{
 const h=harness({active:true,ready:()=>new Promise(()=>{})});await h.api.activate();
 assert.equal(h.subscriptions(),1);assert.equal(h.requests[0].path,'/api/subscribe');
});
test('servicio bloqueado tiene plazo y no registra un teléfono incompleto',async()=>{
 const h=harness({ready:()=>new Promise(()=>{}),timers:{setTimeout:fn=>setTimeout(fn,5),clearTimeout}});
 await h.api.activate();assert.equal(h.subscriptions(),0);assert.equal(h.requests.length,0);
 assert.match(h.el('subscriptionStatus').textContent,/tardó en instalarse/);assert.equal(h.el('activate').disabled,false);
});
test('permiso rechazado no suscribe ni envía el código al servidor',async()=>{
 const h=harness({active:true,permission:'denied'});await h.api.activate();
 assert.equal(h.subscriptions(),0);assert.equal(h.requests.length,0);
 assert.match(h.el('subscriptionStatus').textContent,/Permiso de notificaciones rechazado/);
});
