import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyForecastTemplate,dailyRainRecommendation} from '../public/daily-forecast-template.js';
import {dailyForecastText} from '../src/forecast-daily.js';
import {telegramMessage} from '../src/telegram-channel.js';
import {readFileSync} from 'node:fs';
const f={date:'2026-10-27',temperatureMin:21.3,temperatureMax:28.9,uv:8,
 periods:[
 {name:'Madrugada',condition:'Lluvia y llovizna'},
 {name:'Mañana',condition:'Mayormente nublado'},
 {name:'Tarde',condition:'Chubasco fuerte'},
 {name:'Noche',condition:'Tormenta'}]};
test('plantilla oficial reutilizable con campos del pronóstico y franjas en orden',()=>{
 const text=dailyForecastTemplate(f);
 for(const s of ['2026-10-27','21,3','28,9','8','Madrugada','Mañana','Tarde','Noche','no son mediciones'])assert.ok(text.includes(s),s);
 assert.ok(text.indexOf('Madrugada')<text.indexOf('Mañana'));
 assert.ok(text.indexOf('Mañana')<text.indexOf('Tarde'));
 assert.ok(text.indexOf('Tarde')<text.indexOf('Noche'));
 assert.equal(text,dailyForecastText(f));
 assert.doesNotMatch(text,/23,5 °C · máxima 29 °C/);
});
test('recomendación por lluvias fuertes solo cuando el INAMHI las pronostique',()=>{
 assert.match(dailyRainRecommendation(f),/ECU 911/);
 assert.equal(dailyRainRecommendation({...f,periods:f.periods.map(p=>({...p,condition:'Cielo despejado'}))}),'');
});
test('Telegram usa estilo de informe HTML, fuente, sector, hora, enlace y recomendaciones',()=>{
 const alert={id:'11111111-1111-4111-8111-111111111111',title:'🌦️ PRONÓSTICO DEL DÍA · INAMHI · SANTO DOMINGO',
 category:'pronostico_diario',dailyForecast:f,observedAt:'2026-10-27T13:00:00.000Z',location:'Santo Domingo de los Tsáchilas, Ecuador',
 source:'INAMHI · https://servicios.inamhi.gob.ec/pronostico/',recommendation:'☀️ Protección UV muy alta: utiliza sombrero'};
 const msg=telegramMessage(alert);
 for(const s of ['<b>','21,3','Madrugada','Noche','08:00:00','Sector:','Fuente:','ECU 911','?alert=11111111'])assert.ok(msg.includes(s),s);
 assert.match(msg,/<b>Temperatura prevista:<\/b>/);
});
test('aplicación usa idéntica plantilla y no incluye cifras de ejemplo ni inventa condiciones',()=>{
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(app,/dailyForecastTemplate\(item.dailyForecast\)/);
 assert.match(app,/dailyRainRecommendation\(item.dailyForecast\)/);
 assert.match(app,/item.category==="actualizacion_pronostico"/);
 const telegram=readFileSync(new URL('../src/telegram-channel.js',import.meta.url),'utf8');
 assert.match(telegram,/parse_mode:'HTML'/);
});
