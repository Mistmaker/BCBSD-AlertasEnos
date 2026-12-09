// Formato compartido por el detalle de la aplicación y Telegram.
export const RAIN_NAMES=['Sin lluvia','Leve','Moderada','Fuerte','Muy fuerte','Extrema'];
export const RAIN_COLORS=['⚪','🟢','🟡','🟠','🔴','🟣'];
export const rainDate=stamp=>new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(stamp));
// Un decimal, como la fuente (37,2 mm/h · 11,5 mm). Si el redondeo cruzaría un
// umbral (11, 20, 42, 70 mm) se trunca: 19,96 → «19,9», nunca «20,0».
const RAIN_FORMAT=new Intl.NumberFormat('es-EC',{minimumFractionDigits:1,maximumFractionDigits:1});
export const rainNumber=n=>{
 const rounded=Number(n.toFixed(1));
 if(n>0&&rounded===0)return '< 0,1';
 if([11,20,42,70].some(b=>n<b&&rounded>=b))return RAIN_FORMAT.format(Math.floor(n*10)/10);
 return RAIN_FORMAT.format(n);
};
export function rainReportText(report){
 if(!report||report.version!==1||!Array.isArray(report.stations))return '';
 // También filtrar reportes ya guardados: los avisos anteriores pueden contener
 // estaciones con lluvia leve que no motivaron el mensaje.
 // Al presentar avisos históricos, tampoco incluir intensidades inferiores a 20 mm/h.
 const visible=report.stations.filter(s=>s.rank>=3&&s.intensity>=20&&!s.closed);
 const lines=['📅 '+rainDate(report.generatedAt)+' · Ecuador','📢 Motivo: '+report.reasons.map(x=>x.text).join('; ')];
 for(const s of visible){
  const day=s.dailyPeriod==='ecuador_today'?'Acumulado de hoy (00:00 Ecuador)':s.dailyPeriod==='source_day'?'Acumulado del día de la fuente ('+s.dailyTimezone+')':'Acumulado diario de la fuente'+(s.dailyObservedAt?' [registro '+s.dailyObservedAt.slice(0,10)+']':'')+' (período de la fuente)';
  lines.push('\n📍 '+s.name+(s.trigger?' · MOTIVA EL AVISO':''),
   '🌧️ Lluvia actual: '+rainNumber(s.intensity)+' mm/h'+(s.intensityBasis==='hour_mean'?' (media de 1 h)':''),
   '💧 '+day+': '+(s.dailyRain===null?'No disponible':rainNumber(s.dailyRain)+' mm'),
   ...(typeof s.temperature==='number'&&Number.isFinite(s.temperature)?['🌡️ Temperatura: '+rainNumber(s.temperature)+' °C']:[]),
   ...(typeof s.windSpeed==='number'&&Number.isFinite(s.windSpeed)?['💨 Viento: '+rainNumber(s.windSpeed)+' km/h']:[]),
   '⏱️ Lluvia detectada desde: '+rainDate(s.startedAt),
   '🕒 Última lectura: '+rainDate(s.observedAt));
 }
 lines.push('\nCategorías operativas; no constituyen una declaración oficial de alerta territorial.');
 const full=lines.join('\n');
 if(full.length<=2900)return full;
 // La versión compacta conserva todas las estaciones y campos, para que un
 // único mensaje de Telegram no trunque las últimas lecturas.
 const kinds={entry:'Ingresos',rise:'Ascensos',decrease:'Descensos confirmados',close:'Ceses confirmados',reminder:'Recordatorio'};
 const counts={};for(const r of report.reasons)counts[r.kind]=(counts[r.kind]||0)+1;
 const compact=['📅 '+rainDate(report.generatedAt)+' · Ecuador','📢 '+Object.entries(counts).map(([k,n])=>kinds[k]+': '+n).join(' · ')];
 const date=s=>rainDate(s).replace(/\/\d{4}/,'');
 for(const s of visible){
  const day=s.dailyPeriod==='ecuador_today'?'Hoy desde 00:00 Ecuador':s.dailyPeriod==='source_day'?'Día fuente ('+s.dailyTimezone+')':'Diario fuente'+(s.dailyObservedAt?' ['+s.dailyObservedAt.slice(0,10)+']':'');
  compact.push('\n📍 '+s.name+(s.trigger?' · MOTIVA':''),
   '🌧️ '+rainNumber(s.intensity)+' mm/h'+(s.intensityBasis==='hour_mean'?' (media 1 h)':'')+(s.closed?' · Cese':s.pendingDecrease?' · Descenso por confirmar':''),
   '💧 '+day+': '+(s.dailyRain===null?'No disponible':rainNumber(s.dailyRain)+' mm'),
   ...(typeof s.temperature==='number'&&Number.isFinite(s.temperature)?['🌡️ '+rainNumber(s.temperature)+' °C']:[]),
   ...(typeof s.windSpeed==='number'&&Number.isFinite(s.windSpeed)?['💨 '+rainNumber(s.windSpeed)+' km/h']:[]),
   '⏱️ Detectada: '+date(s.startedAt),
   '🕒 Lectura: '+date(s.observedAt));
 }
 compact.push('\nCategorías operativas; no son una alerta territorial oficial.');
 const text=compact.join('\n');
 if(text.length<=2900)return text;
 return ['📅 '+rainDate(report.generatedAt)+' · Ecuador','🌧️ Ascensos de categoría · '+visible.length+' estaciones',...visible.map(s=>'\n📍 '+s.name+'\n'+'🌧️ '+rainNumber(s.intensity)+' mm/h'+(s.intensityBasis==='hour_mean'?' (media 1 h)':'')+'\n💧 Diario: '+(s.dailyRain===null?'No disponible':rainNumber(s.dailyRain)+' mm')+(s.dailyObservedAt?' · registro '+s.dailyObservedAt.slice(0,10):' · período fuente')+'\n🕒 Lectura: '+rainDate(s.observedAt)),'\nCategorías operativas; no son una alerta territorial oficial.'].join('\n');
}

