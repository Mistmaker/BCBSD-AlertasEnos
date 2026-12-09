import {officialPDFNotice,existingPDFNotice} from './forecast-pdf.js';
import {currentForecast,ecuadorDate,FORECAST_SOURCE,refreshForecast} from './inamhi-forecast.js';
import {dailyForecastTemplate,dailyRainRecommendation} from '../public/daily-forecast-template.js';
// Presentación aprobada para los reportes a partir del 27/10/2026; datos oficiales del día, sin cifras del ejemplo.
export const DAILY_FORECAST_RULES=Object.freeze({startHour:8,recheckMinutes:5,maxSourceAgeMinutes:40});
const periodNames=['Madrugada','Mañana','Tarde','Noche'];
const fold=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const number=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max?v:null;
export function dailyForecastSnapshot(raw,now=new Date()){
 const f=currentForecast(raw,now);if(!f||now-Date.parse(f.checkedAt)<0||now-Date.parse(f.checkedAt)>DAILY_FORECAST_RULES.maxSourceAgeMinutes*60000)return null;
 const periods=periodNames.map(name=>{const p=f.periods.find(p=>fold(p.name)===fold(name));return p?{name,condition:p.condition}:null;});
 if(periods.some(p=>!p))return null;
 let temperatureMin=number(f.temperatureMin,-20,60),temperatureMax=number(f.temperatureMax,-20,60);
 if(temperatureMin!==null&&temperatureMax!==null&&temperatureMin>temperatureMax){temperatureMin=null;temperatureMax=null;}
 return {date:f.date,location:'Santo Domingo',source:FORECAST_SOURCE,checkedAt:f.checkedAt,periods,
  temperatureMin,temperatureMax,uv:number(f.uv,0,30)};
}
export {forecastPeriodIcon} from '../public/daily-forecast-template.js';
const format=n=>n===null?'No disponible':String(n).replace('.',',');
export function uvProtectionText(uv){
 const value=number(uv,0,30);
 if(value===null)return '☀️ Protección solar: consulta el índice UV oficial; utiliza sombra y ropa que cubra la piel.';
 if(value<7)return '☀️ Protección solar: utiliza sombra cuando sea posible, sombrero y protector solar.';
 return '☀️ Protección UV '+(value>=11?'extrema':value>=8?'muy alta':'alta')+
  ': busca sombra, utiliza sombrero de ala ancha, ropa que cubra la piel, gafas con filtro UV y protector solar FPS 30 o superior. Evita la exposición prolongada al sol, especialmente de 10h00 a 15h00; protege especialmente a niños y adultos mayores.';
}
export function dailyForecastText(f){return dailyForecastTemplate(f);}
export {dailyRainRecommendation};
function buildNotice(f,now){
 return {verified:true,category:'pronostico_diario',importance:'informativa',level:'nuevo',eventKey:'pronostico-diario-inamhi-'+f.date,
  title:'🌦️ PRONÓSTICO DEL DÍA · INAMHI · SANTO DOMINGO',
  body:'Para hoy '+f.date+': mínima '+format(f.temperatureMin)+' °C, máxima '+format(f.temperatureMax)+' °C; UV previsto '+format(f.uv)+'. ☀️ Protección solar: busca sombra, utiliza sombrero y protector solar, especialmente de 10h00 a 15h00. Consulta las cuatro franjas en el detalle del pronóstico del INAMHI.',
  location:'Santo Domingo, Ecuador',source:'INAMHI · https://servicios.inamhi.gob.ec/pronostico/',observedAt:now.toISOString(),dailyForecast:f,
  recommendation:uvProtectionText(f.uv)};
}
export async function checkDailyForecast(env,{now=new Date(),publish,fetcher=fetch,forecast}={}){
 const date=ecuadorDate(now),hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Guayaquil',hour:'2-digit',hourCycle:'h23'}).format(now));
 const key='forecast:daily-day:'+date;
 const status={enabled:true,checkedAt:now.toISOString(),date,schedule:'08:00 America/Guayaquil',source:FORECAST_SOURCE,
  state:hour<DAILY_FORECAST_RULES.startHour?'antes_de_horario':'pendiente_fuente',delivery:null};
 let forecastRefresh=null;
 if(hour>=DAILY_FORECAST_RULES.startHour){
  const day=await env.ALERTS.get(key,'json')||{pending:null,publishedAt:null};
  if(day.publishedAt&&!day.pending){status.state='ya_publicado';status.publishedAt=day.publishedAt;status.alertId=day.alertId||null;}
  else{
   if(!day.pending){
    // Si GitHub ya publicó el PDF, recuperar ese evento y sus recibos.
    day.pending=await existingPDFNotice(env,now);
   }
   if(!day.pending){
    let selected=dailyForecastSnapshot(forecast||await env.ALERTS.get('forecast:latest','json'),now);
    if(!selected){forecastRefresh=await refreshForecast(env,{now,fetcher});selected=dailyForecastSnapshot(forecastRefresh.forecast,now);}
    if(selected)day.pending=buildNotice(selected,now);
    else{
     try{day.pending=await officialPDFNotice({now,fetcher});}
     catch{status.pdfError='No se pudo validar el PDF oficial; se reintentará';}
    }
    if(day.pending){status.source=day.pending.source;await env.ALERTS.put(key,JSON.stringify(day),{expirationTtl:3*86400});}
   }
   if(day.pending){
    // Pronóstico INAMHI exclusivamente textual: NO requiere fotografía,
    // navegador Chromium ni ejecución de GitHub. El evento mantiene un
    // identificador diario para evitar duplicados en Push y Telegram.
    try{
     const result=await publish(day.pending);
     status.delivery={alertId:result.alertId||null,accepted:result.delivery?.acceptedByPushService||0,failed:result.delivery?.failed||0,duplicate:result.duplicate===true};
     status.state='reintento_pendiente';
     if(result.ok===true&&!status.delivery.failed){
      day.publishedAt=now.toISOString();day.alertId=result.alertId||null;day.pending=null;
      await env.ALERTS.put(key,JSON.stringify(day),{expirationTtl:3*86400});
      status.state='publicado';status.publishedAt=day.publishedAt;status.alertId=day.alertId;
     }
    }catch{status.state='reintento_pendiente';status.error='No se pudo publicar el mensaje de pronóstico diario';}
   }
  }
 }
 await env.ALERTS.put('forecast:daily-status',JSON.stringify(status),{expirationTtl:3*86400});
 return {...status,...(forecastRefresh?{forecastRefresh}:{})};
}

