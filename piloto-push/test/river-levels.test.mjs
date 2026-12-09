import test from 'node:test';
import assert from 'node:assert/strict';
import {RIVER_RULES,riverRank,nextRiverNotice,confirmRiverNotice} from '../src/river-notices.js';
import {validateIncident} from '../src/validate-incident.js';
const origin=Date.parse('2026-10-14T22:00:00Z');
function cycle(r,id,m,level,accept=true,observed=m){const now=new Date(origin+m*60000);
 const c=nextRiverNotice(r,id,{level,when:new Date(origin+observed*60000)},now);
 if(c){assert.ok(validateIncident(c.alert,now.getTime()));if(accept)confirmRiverNotice(r,c.rank);}
 return c?.alert;}
test('límites inclusivos y configurables, sin redondear la lectura',()=>{
 // Escala aprobada (21/10/2026): hasta 1,99 · 2,00–2,48 · 2,49–2,99 · 3,00–3,99 · ≥4,00 m.
 assert.deepEqual([1.999,2,2.48,2.489,2.49,2.999,3,3.999,4].map(riverRank),[0,1,1,1,2,2,3,3,4]);
 assert.equal(RIVER_RULES.repeatRiseMeters,.1);assert.equal(RIVER_RULES.silenceMinutes,30);
});
test('ambos SAT: vigilancia por debajo de 2,49, ingreso ascendente y cada 10 cm',()=>{
 for(const id of ['101','102']){const r={};
  for(const [m,n] of [[0,1.99],[1,2],[2,2.1],[3,2.4],[4,2.48]])assert.equal(cycle(r,id,m,n),undefined);
  const first=cycle(r,id,5,2.49);assert.equal(first.level,'rio_advertencia');
  assert.equal(cycle(r,id,6,2.58),undefined);assert.ok(cycle(r,id,7,2.59));
  assert.equal(cycle(r,id,8,2.65),undefined);assert.ok(cycle(r,id,9,2.69));
 }
});
test('descensos y recuperaciones inferiores al último aviso +10 cm quedan en silencio',()=>{
 const r={};cycle(r,'101',0,2.48);cycle(r,'101',1,2.49);cycle(r,'101',2,2.79);
 for(const [m,n] of [[3,2.6],[4,2.7],[5,2.8],[6,2.88]])assert.equal(cycle(r,'101',m,n),undefined);
 assert.ok(cycle(r,'101',7,2.89));
});
test('bajar de 2,49 no avisa; un nuevo ingreso ascendente sí',()=>{
 const r={};cycle(r,'102',0,2.48);cycle(r,'102',1,2.49);
 assert.equal(cycle(r,'102',2,2.4),undefined);assert.ok(cycle(r,'102',3,2.49));
});
test('primer dato alto y vacío de datos generan referencia silenciosa',()=>{
 const r={};assert.equal(cycle(r,'101',0,3),undefined);
 assert.equal(cycle(r,'101',1,3.09),undefined);assert.ok(cycle(r,'101',2,3.10));
 assert.equal(cycle(r,'101',23,3.5),undefined);assert.equal(cycle(r,'101',24,3.59),undefined);assert.ok(cycle(r,'101',25,3.6));
});
test('salto grande genera un solo aviso con la categoría actual',()=>{
 const r={};cycle(r,'102',0,2.48);const a=cycle(r,'102',1,4.2);assert.equal(a.level,'rio_alerta');
 assert.equal(cycle(r,'102',2,4.2),undefined);
});
test('reintento mantiene identidad; descenso cancela aviso pendiente',()=>{
 const r={};cycle(r,'101',0,2.48);const a=cycle(r,'101',1,2.49,false);
 const retry=cycle(r,'101',2,2.49,true,1);assert.equal(a.eventKey,retry.eventKey);
 assert.equal(cycle(r,'101',3,2.49,true,2),undefined);
 cycle(r,'101',4,2.59,false);assert.equal(cycle(r,'101',5,2.5),undefined);assert.equal(r.pendingRiver,undefined);
});
test('migración descarta pendientes amarillos sin reiniciar historial',()=>{
 const r={mode:'damas-levels-v1',lastLevel:2.3,lastObserved:new Date(origin).toISOString(),pendingRise:{level:2.4}};
 assert.equal(cycle(r,'101',1,2.4),undefined);assert.equal(r.pendingRise,undefined);
 assert.equal(r.mode,'damas-249-rise10-v3');assert.ok(cycle(r,'101',2,2.49));
});
