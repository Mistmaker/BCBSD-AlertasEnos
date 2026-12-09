import {groupedRainRank,rainStationKnown,rainFreshMinutes,RAIN_STATION_COUNT} from './rain-group.js';
const validDate=s=>typeof s==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(s)&&Number.isFinite(Date.parse(s));
export function validateRainGroup(r,observedAt){
 if(!r||r.version!==1||r.generatedAt!==observedAt||!validDate(r.generatedAt)||!Number.isSafeInteger(r.sequence)||r.sequence<1||
  !Array.isArray(r.stations)||!r.stations.length||r.stations.length>RAIN_STATION_COUNT||!Array.isArray(r.reasons)||!r.reasons.length||r.reasons.length>RAIN_STATION_COUNT)return null;
 const used=new Set(),stations=[];
 for(const s of r.stations){
  if(!s||typeof s.id!=='string'||!rainStationKnown(s.id)||used.has(s.id)||
   typeof s.name!=='string'||!s.name.trim()||s.name.length>85||!Number.isInteger(s.rank)||s.rank<3||s.rank>5||s.rank!==groupedRainRank(s.intensity)||s.intensity<20||s.closed===true||
   !['hour_mean','rate'].includes(s.intensityBasis)||!validDate(s.observedAt)||!validDate(s.startedAt)||
   Date.parse(s.startedAt)>Date.parse(s.observedAt)||Date.parse(r.generatedAt)-Date.parse(s.observedAt)>rainFreshMinutes(s.id)*60000||
   Date.parse(s.observedAt)-Date.parse(r.generatedAt)>5*60000||
   !(s.dailyRain===null||typeof s.dailyRain==='number'&&Number.isFinite(s.dailyRain)&&s.dailyRain>=0&&s.dailyRain<=5000)||
   !['ecuador_today','source_day','unverified'].includes(s.dailyPeriod)||
   !(s.dailyTimezone===null||typeof s.dailyTimezone==='string'&&s.dailyTimezone.length<=60)||
   (s.dailyPeriod==='ecuador_today'&&s.dailyTimezone!=='America/Guayaquil')||(s.dailyPeriod==='source_day'&&!s.dailyTimezone)||
   typeof s.source!=='string'||s.source.length>250)return null;
  used.add(s.id);stations.push({id:s.id,name:s.name.trim(),rank:s.rank,intensity:s.intensity,intensityBasis:s.intensityBasis,
   observedAt:s.observedAt,startedAt:s.startedAt,dailyRain:s.dailyRain,...(validDate(s.dailyObservedAt)?{dailyObservedAt:s.dailyObservedAt}:{}),dailyPeriod:s.dailyPeriod,dailyTimezone:s.dailyTimezone,
   interrupted:s.interrupted===true,pendingDecrease:s.pendingDecrease===true,trigger:s.trigger===true,closed:s.closed===true,source:s.source});
 }
 const reasons=[];
 for(const x of r.reasons){
  // Ningún canal puede aceptar avisos de descenso o recordatorios legados.
  // Cada motivo debe demostrar un cruce ascendente de categoría.
  if(!x||!['entry','rise'].includes(x.kind)||typeof x.text!=='string'||!x.text.trim()||x.text.length>220||
   !used.has(x.id)||!Number.isInteger(x.from)||!Number.isInteger(x.to)||
   x.from<0||x.to>5||x.to<=x.from)return null;
  reasons.push({kind:x.kind,text:x.text.trim(),...(x.id?{id:x.id}:{}),...(Number.isInteger(x.from)?{from:x.from,to:x.to}:{})});
 }
 return {version:1,generatedAt:r.generatedAt,sequence:r.sequence,maxRank:Math.max(0,...stations.map(s=>s.rank)),reasons,stations,
  nextReminderAt:validDate(r.nextReminderAt)?r.nextReminderAt:null};
}

