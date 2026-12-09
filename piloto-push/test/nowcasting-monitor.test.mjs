import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseNowcasting,documentedNowcasting} from '../src/nowcasting-monitor.js';
const TXT='AVISO A CORTO PLAZO N° 56 PRONÓSTICO PARA LAS PRÓXIMAS HORAS DESDE 15h00 del 18 octubre 2026 HASTA 10h00 del 19 octubre 2026 FENÓMENO: LLUVIAS y TORMENTAS Riesgo crecidas de cuerpos de agua en Esmeraldas, Santo Domingo T., Los Ríos';
test('aviso a corto plazo: número, vigencia y Santo Domingo',()=>{
 const n=parseNowcasting(TXT,new Date('2026-10-18T21:00:00Z'));
 assert.equal(n.number,56);assert.equal(n.id,'inamhi-acp-56-20261018');
 assert.equal(n.startsAt,'2026-10-18T20:00:00.000Z');assert.equal(n.expiresAt,'2026-10-19T15:00:00.000Z');
 assert.match(n.description,/crecidas/);assert.ok(n.description.length<=350);
});
test('aviso vencido, sin Santo Domingo o antiguo (N.º 55) no se publica',()=>{
 assert.equal(parseNowcasting(TXT,new Date('2026-10-19T16:00:00Z')),null);
 assert.equal(parseNowcasting(TXT.replace(/Santo Domingo/g,'Guayas'),new Date('2026-10-18T21:00:00Z')),null);
 const old='AVISO A CORTO PLAZO N° 55 DESDE 15h00 del 6 de octubre de 2026 HASTA 09h00 del 7 de octubre de 2026 Santo Domingo';
 assert.equal(parseNowcasting(old,new Date('2026-10-18T21:00:00Z')),null);
});
test('incorporación documental del N.º 56 solo durante su vigencia',()=>{
 assert.equal(documentedNowcasting(new Date('2026-10-18T23:00:00Z')).id,'inamhi-acp-56-20261018');
 assert.equal(documentedNowcasting(new Date('2026-10-19T15:00:00Z')),null);
});
