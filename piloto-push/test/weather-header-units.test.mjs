import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const start=app.indexOf('function renderWeatherHeader(data){');
const end=app.indexOf('// ── Cielo dinámico',start);
if(start<0||end<start)throw new Error('Weather renderer not found');

test('cada estación lleva mm/h individualmente; sin indicadores duplicados',()=>{
  const ids=['ambient-1','ambient-2','ambient-3','ambient-5','public-garita5','public-concordia'];
  const stationNames=['Ex Aeropuerto','Abraham Calazacón','Portón del Consejo Provincial','Plan Piloto','La Concordia (ref. San Jacinto del Búa)','Santa María del Toachi'];
  const amounts=[7.1,6.1,3,3,1.2,0.5];
  const elements=new Map();
  const el=id=>{
    if(!elements.has(id))elements.set(id,{dataset:{},title:'',textContent:''});
    return elements.get(id);
  };
  const context={
    WEATHER_STATIONS:['ambient-1','ambient-2','ambient-3','ambient-5','ambient-6'],
    PUBLIC_HEADER_STATIONS:['public-garita5','public-santaclara4','public-concordia'],
    TOTAL_STATIONS:8,el,
    weatherStationPlace:st=>st.name,
    hourInEcuador:()=>17,
    rainClass:()=> 'leve',
    updateSky:()=>null,
    message:(id,str)=>{el(id).textContent=str;}
  };
  vm.createContext(context);
  vm.runInContext(app.slice(start,end),context);
  const timestamp='2026-10-25T22:44:00Z';
  const stations=ids.map((id,i)=>({
    id,name:stationNames[i],observedAt:timestamp,
    hourlyRainMm:amounts[i],
    ...(i===1?{dailyRainMm:44.4}:{})
  }));
  context.renderWeatherHeader({
    expectedStationCount:8,ageMinutes:2,stale:false,
    report:{generatedAt:timestamp,stations}
  });
  const detail=el('heroWeatherTime').textContent;
  const format=new Intl.NumberFormat('es-EC',{maximumFractionDigits:1,minimumFractionDigits:1});
  const pieces=detail.split('\n')[0].split(' · ');
  assert.equal(pieces.length,6);
  for(let i=0;i<6;i++){
    assert.ok(pieces[i].includes(stationNames[i]),'Nombre de estación '+i);
    assert.ok(pieces[i].endsWith(format.format(amounts[i])+'\u00a0mm/h'),'Unidad faltante en '+stationNames[i]+': '+pieces[i]);
  }
  assert.doesNotMatch(detail,/Transmitiendo:/);
  assert.doesNotMatch(detail,/Acumulado hoy:/);
  assert.equal(el('heroWeatherStatus').textContent,'Lluvia débil ahora · 6 estaciones');
  assert.equal(el('heroWeatherTime').title,detail);
});
