import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {advanceRainGroup} from '../src/rain-group.js';

const src=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const start=src.indexOf('// INAMHI publica precipitación ACUMULADA en una hora');
const end=src.indexOf('async function loadPublicWeather(){',start);
if(start<0||end<=start)throw Error('No se encuentra el visor INAMHI');

class Node {
 constructor(){this.textContent='';this.dataset={};this.children=[];this.className='';}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
}
const timestamp=()=>new Date().toISOString();
function fixture(value,{stale=false,status='activo'}={}){
 return {id:'inamhi-M1262',name:'La Palma',code:'M1262',entity:'INAMHI',location:'Alluriquín',
  observedAt:timestamp(),checkedAt:timestamp(),hourlyRain:value,
  dailyRain:1.2,dailyObservedAt:'2026-10-25T00:00:00Z',stale,status,
  wrf:{status:'metadatos_por_verificar'}};
}
function harness(stations){
 const nodes=new Map(),get=id=>{
  if(!nodes.has(id))nodes.set(id,new Node());
  return nodes.get(id);
 };
 const messages=new Map(),ctx={
  document:{getElementById:get,createElement:()=>new Node()},
  apiFetch:async path=>{
   assert.equal(path,'/api/inamhi-rain/status');
   return {ok:true,json:async()=>({ok:true,checkedAt:timestamp(),stations})};
  },
  message:(id,value)=>messages.set(id,value),
  localDate:date=>String(date),Intl,Date,Number
 };
 vm.createContext(ctx);
 vm.runInContext(src.slice(start,end)+'\nglobalThis.displayQA={rainReading:inamhiRainReading,load:loadInamhiRain};',ctx);
 return {nodes,get,messages,api:ctx.displayQA};
}
test('0,0 mm/h confirma transmisión sin decir que llueve',async()=>{
 const h=harness([fixture(0)]);await h.api.load();
 assert.match(h.messages.get('inamhiRainCount'),/^1\/1 transmiten · 0 con lluvia/);
 assert.match(h.get('inamhiRainPreview').textContent,/transmite, sin lluvia/);
 const content=h.get('inamhiRainCards').children[0].children.map(n=>n.textContent).join(' ');
 assert.match(content,/Sin lluvia registrada/);
 assert.doesNotMatch(content,/se evalúa el aviso por ascenso de categoría/);
});
test('0,09 mm/h no califica como lluvia visible; 0,1 sí, sin avisar',async()=>{
 const a=harness([fixture(0.09)]);
 const b=harness([fixture(0.1)]);
 await a.api.load();await b.api.load();
 assert.equal(a.api.rainReading(fixture(0.09),true).rain,false);
 assert.equal(b.api.rainReading(fixture(0.1),true).rain,true);
 assert.match(b.get('inamhiRainPreview').textContent,/La Palma: 0,1 mm\/h/);
 assert.match(b.get('inamhiRainCards').children[0].children.map(n=>n.textContent).join(' '),/sin alerta por estar debajo de 20 mm\/h/);
});
test('19,9 mm/h es visible, y 20 mm/h activa solo la evaluación del aviso',async()=>{
 for(const [v,want] of [[19.9,false],[20,true]]){
  const h=harness([fixture(v)]);await h.api.load();
  const card=h.get('inamhiRainCards').children[0];
  const message=card.children.map(n=>n.textContent).join(' ');
  assert.equal(message.includes('Lluvia ≥ 20 mm/h: se evalúa el aviso'),want);
  assert.equal(h.api.rainReading(fixture(v),true).alertThreshold,want);
  assert.equal(advanceRainGroup(null,[],Date.now()).report,null);
 }
});
test('dato anterior o consulta fallida nunca se muestra como lluvia vigente',async()=>{
 const h=harness([fixture(40,{stale:true,status:'consulta_fallida'})]);
 await h.api.load();
 assert.match(h.messages.get('inamhiRainCount'),/^0\/1 transmiten/);
 assert.doesNotMatch(h.get('inamhiRainPreview').textContent,/40 mm\/h/);
 assert.match(h.get('inamhiRainCards').children[0].children.map(n=>n.textContent).join(' '),/Sin lectura de lluvia vigente/);
});
test('la vista oficial presenta los cinco sensores sin cambiar umbrales ni consultar servicios adicionales',()=>{
 assert.equal(html.split('id="inamhiRainPreview"').length-1,1);
 assert.match(src,/INAMHI_MIN_VISIBLE_RAIN_MM_H=0\.1/);
 assert.match(src,/value>=20/);
 assert.equal(src.slice(start,end).split("'/api/inamhi-rain/status'").length-1,1);
});
