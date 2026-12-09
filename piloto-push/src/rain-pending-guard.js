// Protección final de colas de lluvia. No consulta sensores ni publica alertas.
import {groupedRainAlert,rainFreshMinutes} from './rain-group.js';
export const RAIN_MINIMUM_MM_H=20;

// Se usa inmediatamente antes de Push y antes de cada reintento de Telegram.
// Mantener únicamente estaciones cuya última lectura comprobada sigue por encima
// del umbral y cuya categoría no ha bajado respecto al reporte pendiente.
export function revalidatePendingRain(raw,state,now=Date.now()){
 const report=raw?.rainReport;
 if(raw?.category!=='lluvia'||!report||!state?.stations||
   !Array.isArray(report.stations)||!Array.isArray(report.reasons))return null;
 const eligible=report.stations.filter(s=>{
  if(!s||s.closed||s.rank<3||!(s.intensity>=RAIN_MINIMUM_MM_H))return false;
  const record=state.stations[s.id],last=record?.last;
  const age=now-Date.parse(last?.observedAt),checkedAge=now-Date.parse(record?.currentAt);
  return last?.rank>=3&&last?.intensity>=RAIN_MINIMUM_MM_H&&last.rank>=s.rank&&
   Number.isFinite(age)&&age>=-5*60000&&age<=rainFreshMinutes(s.id)*60000&&
   Number.isFinite(checkedAge)&&checkedAge>=-5*60000&&checkedAge<=12*60000&&
   Date.parse(last.observedAt)>=Date.parse(s.observedAt);
 });
 if(!eligible.length)return null;
 const ids=new Set(eligible.map(s=>s.id));
 // Nunca reintentar ni publicar reportes históricos de descenso o recordatorio.
 const reasons=report.reasons.filter(x=>ids.has(x.id)&&
   ['entry','rise'].includes(x.kind)&&Number(x.to)>Number(x.from));
 if(!reasons.length)return null;
 const checked={...report,stations:eligible,reasons,maxRank:Math.max(...eligible.map(s=>s.rank))};
 const formatted=groupedRainAlert(checked);
 return {...raw,title:formatted.title,body:formatted.body,importance:formatted.importance,
  level:formatted.level,recommendation:formatted.recommendation,rainReport:checked};
}
export function rainMessageAboveThreshold(alert){
 if(alert?.category!=='lluvia')return true;
 if(['leve','moderada'].includes(alert.level))return false;
 if(!alert.rainReport)return true;
 return Array.isArray(alert.rainReport.stations)&&alert.rainReport.stations.length>0&&
  alert.rainReport.stations.every(s=>s.rank>=3&&s.intensity>=RAIN_MINIMUM_MM_H&&!s.closed)&&
  Array.isArray(alert.rainReport.reasons)&&alert.rainReport.reasons.length>0&&
  alert.rainReport.reasons.every(r=>['entry','rise'].includes(r.kind)&&
    Number.isInteger(r.from)&&Number.isInteger(r.to)&&r.to>r.from);
}

