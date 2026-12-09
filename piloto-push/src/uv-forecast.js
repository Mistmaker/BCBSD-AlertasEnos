import {currentForecast,ecuadorDate,FORECAST_SOURCE} from './inamhi-forecast.js';

export function uvForecastLevel(value){
  if(typeof value!=='number'||!Number.isFinite(value)||value<7||value>25)return null;
  return value>=11?{rank:3,level:'extremo',label:'extremo'}:
    value>=8?{rank:2,level:'muy_alto',label:'muy alto'}:{rank:1,level:'alto',label:'alto'};
}

// El índice UV previsto permanece disponible solo como diagnóstico.
// Las recomendaciones de protección solar están incluidas en el pronóstico
// diario INAMHI. No se genera un aviso independiente, ni se reintentan
// pendientes históricos de pronóstico UV.
export async function checkUVForecast(env,{forecast,now=new Date()}={}){
  const date=ecuadorDate(now);
  const current=currentForecast(forecast,now);
  const level=current&&uvForecastLevel(current.uv);
  const fresh=Boolean(current)&&now-Date.parse(current.checkedAt)>=0&&
    now-Date.parse(current.checkedAt)<=40*60000;
  const status={
    checkedAt:now.toISOString(),date,type:'pronostico',source:FORECAST_SOURCE,
    threshold:7,comparison:'>=',uv:fresh?current.uv:null,
    level:fresh?level?.level||null:null,
    state:!fresh?'pendiente_fuente':current.uv==null?'sin_indice_uv':
      'integrado_en_pronostico_diario',
    delivery:null,notificationsEnabled:false
  };
  // Evitar reenvíos de eventos pendientes guardados antes de este ajuste.
  await env.ALERTS.put('forecast:uv-status',JSON.stringify(status),{expirationTtl:3*86400});
  return status;
}
