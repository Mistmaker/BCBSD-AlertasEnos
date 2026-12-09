import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const source=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
class El {
  hidden=false;disabled=false;textContent='';dataset={};children=[];
  addEventListener(){} setAttribute(){} scrollIntoView(){}
  append(...nodes){this.children.push(...nodes);} replaceChildren(...nodes){this.children=nodes;}
  querySelectorAll(){return [];} querySelector(){return null;}
}
function app(fetcher,{timers=false,confirm=()=>true,prompt=()=>null}={}){
  const nodes=new Map();const el=id=>{if(!nodes.has(id))nodes.set(id,new El());return nodes.get(id);};
  const context={document:{getElementById:el,createElement:()=>new El()},window:{addEventListener(){}},navigator:{},
    location:{href:'https://test.example/',pathname:'/',search:''},history:{replaceState(){},pushState(){}},
    matchMedia:()=>({matches:false}),URL,Intl,Date,console,fetch:fetcher,confirm,prompt,
    ...(timers?{AbortController,setTimeout:fn=>setTimeout(fn,5),clearTimeout}:{})};
  // No iniciar peticiones de arranque: probar cada flujo directamente.
  const text=source.replace(/setup\(\)\.catch\([^\n]+\);/,'');
  vm.createContext(context);vm.runInContext(text+'\n globalThis.testAPI={apiFetch,loadRecentAlerts,showDetail,localDate,showPeople,renderPublicWeather};',context);
  return {api:context.testAPI,el};
}
const answer=data=>({ok:true,status:200,json:async()=>data});
const id1='11111111-1111-4111-8111-111111111111',id2='22222222-2222-4222-8222-222222222222';
test('frontend recorre páginas y ordena el historial globalmente por fecha',async()=>{
  const calls=[];const ui=app(async path=>{
    calls.push(path);return path.includes('?cursor=')?answer({ok:true,partial:false,alerts:[{id:id2,title:'Nuevo',publishedAt:'2026-10-13T13:00:00Z'}]}):
      answer({ok:true,partial:true,nextCursor:'next',alerts:[{id:id1,title:'Anterior',publishedAt:'2026-10-12T13:00:00Z'}]});
  });
  await ui.api.loadRecentAlerts();assert.equal(calls.length,2);
  assert.equal(ui.el('recentList').children[0].children[0].textContent,'Nuevo');
  assert.doesNotMatch(ui.el('recentStatus').textContent,/parcial/);
});
test('cursor repetido detiene paginación y advierte que la lista es parcial',async()=>{
  let calls=0;const ui=app(async()=>{calls++;return answer({ok:true,partial:true,nextCursor:'loop',alerts:[{id:id1,title:'Anterior',publishedAt:'2026-10-12T13:00:00Z'}]});});
  await ui.api.loadRecentAlerts();assert.equal(calls,2);assert.match(ui.el('recentStatus').textContent,/parcial/);
});
test('error en otro detalle limpia los datos del aviso previo',async()=>{
  const ui=app(async path=>path.endsWith(id1)?answer({ok:true,alert:{id:id1,title:'Anterior',body:'Información antigua',location:'Zona antigua',source:'Fuente anterior',recommendation:'Orden anterior',observedAt:'2026-10-13T12:00:00Z'}}):{ok:false,json:async()=>({error:'No disponible'})});
  await ui.api.showDetail(id1);assert.equal(ui.el('alertSource').textContent,'Fuente anterior');
  await ui.api.showDetail(id2);assert.match(ui.el('alertTitle').textContent,/No se pudo/);
  for(const id of ['alertLocation','alertDate','alertSource','alertRecommendation'])assert.equal(ui.el(id).textContent,'');
  assert.equal(ui.el('alertSignal').hidden,true);
});
test('respuesta JSON inválida y fecha corrupta no rompen la interfaz',async()=>{
  const ui=app(async()=>answer(null));await assert.rejects(ui.api.apiFetch('/api/test'),/no válida/);
  assert.equal(ui.api.localDate('invalid'),'Fecha no disponible');
});
test('plazo de conexión aborta consulta sin reintentar ni bloquear indefinidamente',async()=>{
  let calls=0;const ui=app((_path,{signal})=>{calls++;return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('AbortError'))));},{timers:true});
  await assert.rejects(ui.api.apiFetch('/api/test'),/tardó demasiado/);assert.equal(calls,1);
});
test('plazo también aborta cuerpo JSON bloqueado después de recibir cabeceras',async()=>{
  const ui=app(async(_path,{signal})=>({ok:true,json:()=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('AbortError'))))}),{timers:true});
  await assert.rejects(ui.api.apiFetch('/api/test'),/tardó demasiado/);
});

test('administración distingue usuarios activos y revocados sin borrarlos al consultar',async()=>{
  const data={ok:true,deviceCount:1,maxDevices:20,legacy:[],people:[
    {id:'a',name:'Gestor activo',devices:1,revokedAt:null,createdAt:'2026-10-13T18:00:00Z'},
    {id:'b',name:'Gestor archivado',devices:0,revokedAt:'2026-10-13T20:26:35Z',createdAt:'2026-10-12T18:00:00Z'}
  ]};
  const ui=app(async path=>{
    assert.equal(path,'/api/admin/people');
    return answer(data);
  });
  ui.el('adminToken').value='token-prueba';
  await ui.api.showPeople();
  assert.match(ui.el('peopleStatus').textContent,/Usuarios activos: 1/);
  assert.match(ui.el('peopleStatus').textContent,/desactivados: 1/);
  const listed=ui.el('peopleList').children;
  assert.equal(listed.length,2);
  assert.match(listed[0].children[0].children[1].textContent,/ACTIVO/);
  assert.match(listed[1].children[0].textContent,/1 usuarios desactivados/);
  assert.match(listed[1].children[1].children[0].children[0].textContent,/DESACTIVADO/);
});

test('botón Eliminar definitivamente aparece sin ocultar Pausar y Cambiar código',async()=>{
  const data={ok:true,deviceCount:1,maxDevices:20,legacy:[],people:[
    {id:'1',name:'Persona activa',devices:1,revokedAt:null,codeRetained:true,createdAt:'2026-10-13T18:00:00Z'},
    {id:'2',name:'Persona pausada',devices:0,revokedAt:'2026-10-13T19:00:00Z',codeRetained:true,createdAt:'2026-10-13T17:00:00Z'}
  ]};
  const ui=app(async path=>{
    assert.equal(path,'/api/admin/people');
    return answer(data);
  });
  ui.el('adminToken').value='prueba';
  await ui.api.showPeople();
  const list=ui.el('peopleList').children;
  const activeButtons=list[0].children[1].children.map(x=>x.textContent);
  const inactiveButtons=list[1].children[1].children[1].children.map(x=>x.textContent);
  assert.match(activeButtons[0],/Pausar/);
  assert.match(activeButtons[1],/Cambiar código/);
  assert.match(activeButtons[2],/Eliminar definitivamente/);
  assert.match(inactiveButtons[0],/Reactivar/);
  assert.match(inactiveButtons[2],/Eliminar definitivamente/);
});
test('doble confirmación y nombre exacto impiden borrar por error desde la interfaz',async()=>{
  const data={ok:true,deviceCount:1,maxDevices:20,legacy:[],people:[
    {id:'usuario-1',name:'Persona protegida',devices:1,revokedAt:null,codeRetained:true,createdAt:'2026-10-13T18:00:00Z'}
  ]};
  let posts=0;
  const fetcher=async (path)=>{
    if(path==='/api/admin/people')return answer(data);
    if(path==='/api/admin/delete-user'){posts++;return answer({ok:true,deleted:true,removedDevices:1});}
    throw Error('ruta inesperada');
  };
  const cancelled=app(fetcher,{confirm:()=>true,prompt:()=> 'Nombre distinto'});
  cancelled.el('adminToken').value='token-qa';
  await cancelled.api.showPeople();
  await cancelled.el('peopleList').children[0].children[1].children[2].onclick();
  assert.equal(posts,0);
  assert.match(cancelled.el('peopleStatus').textContent,/cancelada/);
  const confirmed=app(fetcher,{confirm:()=>true,prompt:()=> 'Persona protegida'});
  confirmed.el('adminToken').value='token-qa';
  await confirmed.api.showPeople();
  await confirmed.el('peopleList').children[0].children[1].children[2].onclick();
  assert.equal(posts,1);
  assert.match(confirmed.el('peopleStatus').textContent,/eliminada definitivamente/);
});


test('estaciones públicas muestran valores sólo con lectura vigente y ocultan datos al fallar',()=>{
 const {api,el}=app(async()=>answer({}));const now=new Date().toISOString();
 const station={name:'FRUGALP GARITA 5',location:'Santo Domingo',stale:false,observedAt:now,temperature:25,humidity:95,hourlyRain:0,dailyRain:7.4,windSpeed:1.8,windGust:2,uv:1,solarRadiation:120,pressure:null,source:'https://ambientweather.net/dashboard/e3f4a221119721b37768c367c2b77173/tiles'};
 api.renderPublicWeather({checkedAt:now,stations:[station]});
 const text=node=>[node.textContent,...(node.children||[]).map(text)].join(' ');
 let card=el('publicWeatherCards').children[0];assert.equal(card.dataset.stale,'false');assert.match(text(card),/25,0 °C/);assert.match(text(card),/Presión relativa: No disponible/);
 api.renderPublicWeather({checkedAt:now,stations:[{...station,stale:true}]});card=el('publicWeatherCards').children[0];assert.equal(card.dataset.stale,'true');assert.doesNotMatch(text(card),/25,0 °C/);
 api.renderPublicWeather(null);assert.equal(el('publicWeatherCards').children.length,0);assert.match(el('publicWeatherChecked').textContent,/pendiente o desactualizada/);
});
