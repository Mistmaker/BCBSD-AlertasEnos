const bounds={temperature:[-60,65],humidity:[0,100],hourlyRain:[0,1000],dailyRain:[0,5000],
 windSpeed:[0,400],windGust:[0,500],pressure:[200,1100]};
export function weatherSnapshot(raw,observedAt){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||!Number.isFinite(Date.parse(observedAt)))return null;
 const result={observedAt:new Date(observedAt).toISOString()};
 let provided=0;
 for(const [key,[min,max]] of Object.entries(bounds)){
  const v=raw[key];result[key]=typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max?v:null;
  if(result[key]!==null)provided++;
 }
 // La ficha es opcional: las lecturas anteriores sin campos meteorológicos no se inventan.
 return provided>1?result:null;
}
const fmt=(n,d=1)=>typeof n==='number'&&Number.isFinite(n)?new Intl.NumberFormat('es-EC',{
 minimumFractionDigits:d,maximumFractionDigits:d}).format(n):null;
export function weatherSnapshotText(s){
 if(!s)return '';
 return [['Temperatura',s.temperature,'°C',1],['Humedad',s.humidity,'%',0],
  ['Lluvia hora',s.hourlyRain,'mm/h (promedio de 1 h)',1],['Lluvia diaria',s.dailyRain,'mm',1],
  ['Viento',s.windSpeed,'km/h',1],['Ráfaga',s.windGust,'km/h',1],['Presión',s.pressure,'hPa',1]]
  .map(([label,n,unit,d])=>label+': '+(fmt(n,d)===null?'No disponible':fmt(n,d)+' '+unit)).join('\n');
}
