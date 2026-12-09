import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {telegramMessage} from '../src/telegram-channel.js';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const fn=app.slice(app.indexOf('function localDate('),app.indexOf('function urlBase64ToArray('));
const context=vm.createContext({Intl,Date});vm.runInContext(fn,context);
test('aplicación: Ecuador en 24 horas, incluyendo medianoche, sin AM/PM',()=>{
 for(const [stamp,expected] of [['2026-10-15T05:10:00Z','00:10'],['2026-10-15T17:10:00Z','12:10'],['2026-10-15T23:10:00Z','18:10']]){
  const text=context.localDate(stamp);assert.ok(text.includes(expected),text);assert.doesNotMatch(text,/a\.?\s*m\.?|p\.?\s*m\.?/i);
 }
 assert.equal(context.localDate('invalid'),'Fecha no disponible');
});
test('Telegram: la fecha de lectura usa Ecuador y formato de 24 horas',()=>{
 const a={id:'test',category:'lluvia',title:'Lluvia',body:'Estación RPAS',location:'Santo Domingo',source:'BCB-SD',recommendation:'Vigilar',observedAt:'2026-10-15T05:10:00Z'};
 const text=telegramMessage(a);assert.match(text,/00:10/);assert.doesNotMatch(text,/a\.?\s*m\.?|p\.?\s*m\.?/i);
});
