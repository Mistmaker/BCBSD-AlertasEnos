// Plantilla única para pronóstico oficial del día: datos verificados, nunca cifras fijas.
const clean=s=>String(s??'').trim();
const normal=s=>clean(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const val=n=>typeof n==='number'&&Number.isFinite(n)?new Intl.NumberFormat('es-EC',{maximumFractionDigits:1}).format(n):'No disponible';
export const FORECAST_PERIODS=['Madrugada','Mañana','Tarde','Noche'];
export function forecastPeriodIcon(condition){
 const s=normal(condition);
 return /torment|electri/.test(s)?'⛈️':/chubasc/.test(s)?'🌦️':/lluv|lloviz/.test(s)?'🌧️':
  /parcial/.test(s)?'🌤️':/nubl/.test(s)?'☁️':/despej|solead/.test(s)?'☀️':'🌦️';
}
export function dailyForecastTemplate(f){
 if(!f||!Array.isArray(f.periods))return '';
 const lines=['PRONÓSTICO INAMHI · '+clean(f.date)+' · Santo Domingo','',
  '🌡️ Temperatura prevista: mínima '+val(f.temperatureMin)+' °C · máxima '+val(f.temperatureMax)+' °C.',
  '☀️ Índice UV previsto: '+val(f.uv)+'.'];
 for(const name of FORECAST_PERIODS){
  const p=f.periods.find(x=>normal(x?.name)===normal(name));
  lines.push((p?forecastPeriodIcon(p.condition):'🌦️')+' '+name+': '+(p?clean(p.condition):'No publicado')+'.');
 }
 lines.push('','Condiciones previstas para el día; no son mediciones actuales ni confirman una emergencia.');
 return lines.join('\n');
}
export function dailyRainRecommendation(f){
 if(!Array.isArray(f?.periods))return '';
 const severe=f.periods.some(p=>/(torment|chubasc.{0,22}fuerte|lluv.{0,22}fuerte|lluv.{0,20}intens|precipitacion.{0,20}fuerte|precipitaciones.{0,20}fuerte)/.test(normal(p.condition)));
 if(!severe)return '';
 return '⛈️ Lluvia fuerte o tormentas previstas: vigila cauces y drenajes; evita cruzar vías anegadas y zonas propensas a deslizamientos. Mantente informado por los canales oficiales del BCB-SD, INAMHI y la Secretaría Nacional de Gestión de Riesgos. Ante una emergencia llama al ECU 911.';
}
