import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseSngrBulletin,SNGR_BULLETIN_PDF} from '../src/sngr-bulletin.js';
import {validateIncident} from '../src/validate-incident.js';
const text=await readFile(new URL('./fixtures-boletin-80.txt',import.meta.url),'utf8');
test('boletín N.º 80 real: número, estatus, vigencia y Santo Domingo',()=>{
 const n=parseSngrBulletin(text,new Date('2026-10-16T12:00:00-05:00'));
 assert.ok(n);assert.equal(n.number,80);assert.equal(n.status,'ADVERTENCIA');
 assert.equal(n.startsAt,'2026-10-15T17:00:00.000Z');assert.equal(n.expiresAt,'2026-10-19T04:00:00.000Z');
 assert.match(n.title,/ADVERTENCIA METEOROLÓGICA N\.º 80/);
 assert.match(n.description,/crecidas/);assert.match(n.description,/42[–-]100 mm\/24 h/);
 assert.match(n.description,/no confirma lluvia ni crecida observada/);
 assert.equal(n.url,SNGR_BULLETIN_PDF);
});
test('boletín vencido, cancelado o sin Santo Domingo no se publica',()=>{
 assert.equal(parseSngrBulletin(text,new Date('2026-10-19T14:00:00-05:00')),null,'vencido');
 assert.equal(parseSngrBulletin(text.replace('ADVERTENCIA','CANCELACIÓN'),new Date('2026-10-16T12:00:00-05:00')),null);
 assert.equal(parseSngrBulletin(text.replace(/Santo Domingo/g,'Otra provincia'),new Date('2026-10-16T12:00:00-05:00')),null);
});
test('un nuevo número (p. ej. 81) se detecta con su propia vigencia',()=>{
 const t81=text.replace('Nro. 80','Nro. 81').replace('desde 12H00 del 15 hasta las 23H00 del 18 de octubre de 2026','desde 13H00 del 19 hasta las 23H00 del 21 de octubre de 2026');
 const n=parseSngrBulletin(t81,new Date('2026-10-19T14:10:00-05:00'));
 assert.equal(n.number,81);assert.equal(n.id,'inamhi-boletin-81');
 assert.equal(n.startsAt,'2026-10-19T18:00:00.000Z');assert.equal(n.expiresAt,'2026-10-22T04:00:00.000Z');
});
import {checkOfficialWarnings} from '../src/official-monitor.js';
test('CAP del mismo episodio no duplica ni reemplaza al boletín numerado',async()=>{
 const t81=text.replace('Nro. 80','Nro. 81').replace('desde 12H00 del 15 hasta las 23H00 del 18 de octubre de 2026','desde 15H00 del 19 hasta las 23H00 del 22 de octubre de 2026');
 class KV{m=new Map();async get(k,t){const v=this.m.get(k);return v==null?null:t==='json'?JSON.parse(v):v;}async put(k,v){this.m.set(k,v);}async delete(k){this.m.delete(k);}}
 const env={ALERTS:new KV()};
 await env.ALERTS.put('official:latest',JSON.stringify({id:'inamhi-cap-x',title:'⚠️ INAMHI · ADVERTENCIA OFICIAL',description:'cap',startsAt:'2026-10-19T20:36:25.000Z',expiresAt:'2026-10-23T04:00:00.000Z',url:'https://cap-sources.s3.amazonaws.com/ec-inamhi-es/x.xml',origin:'CAP',scope:'Santo Domingo de los Tsáchilas'}));
 const fetcher=async url=>{if(String(url).includes('alertasecuador'))return new Response('%PDF-1.4',{status:200});throw Error('sin red');};
 const sent=[];
 // Simular el boletín leído:
 const res=await checkOfficialWarnings(env,{now:new Date('2026-10-19T15:50:00-05:00'),fetcher,publish:async i=>{sent.push(i);return {delivery:{acceptedByPushService:1}};},
   extractBulletin:async()=>t81}).catch(e=>({error:String(e)}));
 const latest=await env.ALERTS.get('official:latest','json');
 assert.equal(latest.id,'inamhi-boletin-81');assert.match(latest.title,/N\.º 81/);
 assert.ok(sent.every(i=>!/inamhi-cap-/.test(i.eventKey)),'no se reenvía el CAP del mismo episodio');
});
