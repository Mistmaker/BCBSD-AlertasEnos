import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {riverVisual} from '../src/river-visual.js';
import worker from '../src/worker.js';
const at=new Date('2026-10-15T21:10:00Z');
function envFor(sat){return {ALERTS:{async get(k){return k==='native:state'?{sat,privateToken:'never-public'}:k==='native:last-monitor'?{consultedAt:at.toISOString(),delivery:[{secret:'never-public'}]}:null;},async put(){throw Error('Vista no debe escribir');},async list(){throw Error('Vista no debe listar');}}};}
const reading=(level,ago=0)=>({lastLevel:level,lastObserved:new Date(+at-ago*60000).toISOString(),pendingRiver:{secret:'never-public'}});
test('vista SAT usa lecturas persistidas, no escribe ni expone datos de entregas',async()=>{
 const data=await riverVisual(envFor({'101':reading(.88),'102':reading(2)}),at);
 assert.equal(data.readOnly,true);assert.deepEqual(data.stations.map(s=>s.levelMeters),[.88,2]);assert.deepEqual(data.stations.map(s=>s.band),[0,1]);
 assert.ok(!JSON.stringify(data).includes('never-public'));assert.equal(data.rules.silenceMinutes,30);
});
test('cada SAT tiene vigencia propia; a 30 minutos oculta lectura y color de nivel',async()=>{
 const data=await riverVisual(envFor({'101':reading(4,30),'102':reading(0,29)}),at);
 assert.equal(data.stations[0].levelMeters,null);assert.equal(data.stations[0].band,null);assert.equal(data.stations[0].stale,true);
 assert.equal(data.stations[1].levelMeters,0);assert.equal(data.stations[1].stale,false);
 for(const value of ['1.2',null,NaN,-1,31])assert.equal((await riverVisual(envFor({'101':reading(value)}),at)).stations[0].levelMeters,null);
 assert.equal((await riverVisual(envFor({'101':reading(2,-6)}),at)).stations[0].levelMeters,null);
});
function renderer(){const nodes=new Map();const get=id=>{if(!nodes.has(id))nodes.set(id,{dataset:{},textContent:'',title:'',setAttribute(k,v){this[k]=v;}});return nodes.get(id);};
 return readFile(new URL('../public/app.js',import.meta.url),'utf8').then(source=>{const code=source.slice(source.indexOf('let riverHeaderRequest=0;'),source.indexOf('function renderCantonalMetrics(info)'));
 const c=vm.createContext({Date,Intl,el:get,message:(id,text)=>{get(id).textContent=text;},localDate:s=>s});vm.runInContext(code+'\nglobalThis.render=renderRiverHeader;',c);return {render:c.render,get};});}
test('encabezado actualiza valores, hora Ecuador, niveles y elimina lectura al caducar',async()=>{
 const ui=await renderer(),data=await riverVisual(envFor({'101':reading(2.5),'102':reading(4)}),at);
 ui.render(data,+at);assert.equal(ui.get('heroSat2Value').textContent,'2,50 m');assert.equal(ui.get('heroSat2Time').textContent,'16:10');assert.equal(ui.get('heroSat2').dataset.level,'advertencia');
 assert.match(ui.get('heroSat3').title,/Creciente extrema · evacuación inminente/);assert.equal(ui.get('heroSat3').dataset.level,'alerta');
 assert.match(ui.get('heroSat2').title,/Alerta naranja/);
 ui.render(await riverVisual(envFor({'101':reading(3),'102':reading(1.99)}),at),+at);
 assert.equal(ui.get('heroSat2').dataset.level,'roja');assert.match(ui.get('heroSat2').title,/Alerta roja · alistamiento comunitario/);
 assert.equal(ui.get('heroSat3').dataset.level,'normal');
 ui.render(data,+at);
 ui.render(data,+at+30*60000);assert.equal(ui.get('heroSat2Value').textContent,'Sin datos');assert.equal(ui.get('heroSat2').dataset.level,'unknown');assert.doesNotMatch(ui.get('heroSat2').title,/Alerta naranja/);
 ui.render(null,+at);assert.equal(ui.get('heroSat3Value').textContent,'Sin consulta');
});
test('GET público de visualización no envía mensajes ni consulta sensores',async()=>{
 const old=globalThis.fetch;globalThis.fetch=()=>{throw Error('No se permiten consultas externas');};
 try{const env=envFor({'101':{lastLevel:1,lastObserved:new Date().toISOString()}});const response=await worker.fetch(new Request('https://test.example/api/river-visual'),env);assert.equal(response.status,200);const data=await response.json();assert.equal(data.readOnly,true);assert.equal(data.stations[0].levelMeters,1);}finally{globalThis.fetch=old;}
});
