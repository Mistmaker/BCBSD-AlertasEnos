import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeInamhiWrf} from '../src/inamhi-wrf.js';
import {INAMHI_STATIONS,runInamhiStations,inamhiRainStatus} from '../src/inamhi-stations.js';
const now=new Date('2026-10-25T13:15:00Z');
const wrf=(station=INAMHI_STATIONS[0],date='2026-09-30T00:00:00',value=70)=>({id_estacion_origen:station.stationId,id_estacion_virtual:15586,resultados:[{name:'PRECIPITACION',description:'PRECIPITACION - WRF',units:'mm',measure_type:'WRF',data:[{date,value}]}]});
const observed=value=>({series:[{code:'017140801h',name:'PRECIPITACION',description:'PRECIPITACION ACUMULADA HORARIA - SUM',units:'mm',measure_type:'SUM',data:[{date:'2026-10-25T13:00:00Z',value}]}]});
function environment(){const values=new Map();return {values,ALERTS:{get:async k=>{assert.equal(k,'inamhi-rain:status');return values.get(k)||null;},put:async(k,v)=>{assert.equal(k,'inamhi-rain:status');values.set(k,JSON.parse(v));}}};}
test('WRF de septiembre vencido no se interpreta como pronóstico actual ni lluvia observada',()=>{
 const r=normalizeInamhiWrf(wrf(),INAMHI_STATIONS[0],now);
 assert.equal(r.status,'pronostico_vencido');assert.equal(r.usable,false);assert.equal(r.notificationEligible,false);
 for(const payload of [null,{}, {id_estacion_origen:INAMHI_STATIONS[0].stationId,resultados:{}},{id_estacion_origen:INAMHI_STATIONS[0].stationId,resultados:[null]}])assert.equal(normalizeInamhiWrf(payload,INAMHI_STATIONS[0],now).usable,false);
 assert.equal(r.sourceEnd,'2026-09-30T00:00:00');assert.equal(r.accumulationPeriodMinutes,null);assert.equal(r.timezone,null);
});
test('WRF futuro sin emisión y período verificables no aplica umbrales de mm/h',()=>{
 const r=normalizeInamhiWrf(wrf(undefined,'2026-10-26T00:00:00'),INAMHI_STATIONS[0],now);
 assert.equal(r.status,'metadatos_por_verificar');assert.equal(r.usable,false);assert.equal(r.issuedAt,null);
 assert.equal(normalizeInamhiWrf(wrf(INAMHI_STATIONS[1]),INAMHI_STATIONS[0],now).status,'respuesta_no_corresponde');
 for(const n of [null,'80',-1,NaN])assert.equal(normalizeInamhiWrf(wrf(undefined,undefined,n),INAMHI_STATIONS[0],now).status,'pronostico_invalido');
});
test('cada estación mantiene su medición aunque fallen otra estación y WRF; nunca lee BCB/Ambient',async()=>{
 const env=environment(),values=new Map(INAMHI_STATIONS.map((s,i)=>[s.stationId,20+i]));
 const result=await runInamhiStations(env,{now,read:async(url,options)=>{
  if(options.method==='GET')throw Error('WRF no disponible');
  const id=JSON.parse(options.body).id_estacion;
  if(id===INAMHI_STATIONS[2].stationId)throw Error('una estación falló');
  return observed(values.get(id));
 }});
 for(const [i,s] of result.stations.entries()){
  assert.equal(s.stale,i===2);assert.equal(s.wrf.status,'consulta_fallida');
  if(i!==2)assert.equal(s.hourlyRain,20+i);
 }
 const view=await inamhiRainStatus(env,now);
 assert.equal(view.stations[2].status,'consulta_fallida');assert.equal(view.stations[0].status,'activo');
 assert.equal((await inamhiRainStatus(env,new Date(+now+13*60000))).stations[0].status,'consulta_atrasada');
});
test('consulta observaciones cada 5 minutos y WRF cada hora sin alterar horarios existentes',async()=>{
 const env=environment();let rain=0,forecast=0;
 const read=async(url,opts)=>{if(opts.method==='GET'){forecast++;return wrf(INAMHI_STATIONS.find(s=>url.includes('id_estacion='+s.stationId)));}rain++;return observed(0);};
 for(const minutes of [0,5,10,60])await runInamhiStations(env,{now:new Date(+now+minutes*60000),read});
 assert.equal(rain,28);assert.equal(forecast,14);
});
