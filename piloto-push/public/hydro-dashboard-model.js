// El gráfico circular representa exactamente los niveles de los 17 sectores
// del MISMO reporte hidrológico utilizado por la aplicación y Telegram.
// No recalificar sectores mediante coverage: eso alteraba sus categorías.
export const LEVELS=Object.freeze([
 {code:'normal',name:'NORMAL',color:'#27c779'},
 {code:'vigilancia',name:'VIGILANCIA',color:'#ffc940'},
 {code:'atencion',name:'ATENCIÓN',color:'#fb9b47'},
 {code:'alerta',name:'ALERTA',color:'#f14d60'}
]);
export function summarizeHydroDashboard(report){
 if(!report||!Array.isArray(report.sectors)||!report.sectors.length||report.sectors.length>100)return null;
 const counts=[0,0,0,0];
 for(const sector of report.sectors){
  if(!sector||!Number.isInteger(sector.level)||sector.level<0||sector.level>3)return null;
  counts[sector.level]++;
 }
 const total=report.sectors.length;
 return {total,assessed:total,unassessed:0,
  levels:LEVELS.map((level,i)=>({...level,count:counts[i],percent:Math.round(100*counts[i]/total)}))};
}
