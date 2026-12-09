// Verifica el pronóstico independiente de la antigua notificación de 08:00.
// Nunca publica reportes diarios ni envía Push.
const base="https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev";
if(!process.env.ADMIN_TOKEN)throw Error("Falta autorización de verificación");
// INAMHI puede responder lento (p. ej. cerca de las 08:00): tres intentos.
let response=null,lastError=null;
for(let attempt=1;attempt<=3&&!response?.ok;attempt++){
 try{
  response=await fetch(base+"/api/admin/check-forecast",{method:"POST",
   headers:{"content-type":"application/json","x-admin-token":process.env.ADMIN_TOKEN},body:"{}",
   signal:AbortSignal.timeout(45000)});
  if(!response.ok)lastError=Error("Consulta pronóstico HTTP "+response.status);
 }catch(error){lastError=error;response=null;}
 if(!response?.ok&&attempt<3)await new Promise(r=>setTimeout(r,15000*attempt));
}
if(!response?.ok){console.log("::error::check-forecast: "+String(lastError?.message||"sin respuesta").slice(0,200));throw lastError||Error("Consulta pronóstico sin respuesta");}
const result=await response.json();
const [forecastResponse,statusResponse]=await Promise.all([
 fetch(base+"/api/forecast",{signal:AbortSignal.timeout(30000)}),
 fetch(base+"/api/daily/status",{signal:AbortSignal.timeout(30000)})
]);
if(!forecastResponse.ok||!statusResponse.ok){
 console.log("::error::/api/forecast HTTP "+forecastResponse.status+" · /api/daily/status HTTP "+statusResponse.status);
 throw Error("Estado pronóstico o estado de informe diario no disponibles");}
const forecast=await forecastResponse.json(),daily=await statusResponse.json();
if(!result.ok||!forecast.ok||!daily.ok){
 console.log("::error::ok check="+result.ok+" forecast="+forecast.ok+" daily="+daily.ok+" detalle="+JSON.stringify(result.error||result.status?.errors||forecast.error||daily.error||null).slice(0,300));
 throw Error("Respuesta inválida de pronóstico");}
if(daily.enabled!==true||daily.schedule!=='08:00 America/Guayaquil'){
 console.log("::error::daily enabled="+daily.enabled+" schedule="+daily.schedule+" nextAt="+daily.nextAt);
 throw Error("El pronóstico automático de las 08:00 debe estar habilitado");}
console.log(JSON.stringify({forecastCheckedAt:result.status?.checkedAt||null,
 forecastAvailable:!!forecast.forecast,
 dailyAt0800:"habilitado",vigilanciaPronostico:"independiente",
 errors:result.status?.errors||[],notificationSent:false}));
