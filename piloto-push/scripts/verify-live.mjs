// Recuperación de datos reales y diagnóstico sin enviar notificaciones.
const base="https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev";
const token=process.env.ADMIN_TOKEN;
if(!token)throw Error("Falta autorización administrativa");
async function read(path,method="GET") {
  const response=await fetch(base+path,{
    method,headers:{"x-admin-token":token,"content-type":"application/json"},
    ...(method==="POST"?{body:"{}"}:{}),signal:AbortSignal.timeout(60000)
  });
  const data=await response.json();
  if(!response.ok || !data.ok)throw Error("Verificación incompleta en "+path+": HTTP "+response.status);
  return data;
}
const refresh=await read("/api/admin/refresh-report","POST");
if(refresh.notificationSent!==false)throw Error("La recuperación silenciosa generó notificaciones.");
if(refresh.complete!==true)console.warn("BCBSD_FUENTES_PARCIALES",JSON.stringify({
  weatherVerified:refresh.missingSources?.weatherVerified,
  weatherExpected:refresh.missingSources?.weatherExpected,
  sat2Verified:refresh.missingSources?.sat2Verified,
  sat3Verified:refresh.missingSources?.sat3Verified,
  errors:refresh.errors
}));
const people=await read("/api/admin/people");
const monitor=await read("/api/vigilancia/status");
console.log(JSON.stringify({checkedAt:refresh.summary.consultedAt,
  refreshComplete:refresh.complete,refreshDegraded:refresh.degraded,
  sources:refresh.summary.sources,notificationSent:refresh.notificationSent,
  devicesRegistered:people.deviceCount,errors:refresh.summary.errors,
  scheduledMonitor:{lastCheckedAt:monitor.lastCheckedAt,minutesSinceCheck:monitor.minutesSinceCheck,
    operational:monitor.operational,sourcesVerified:monitor.sourcesVerified,failedPush:monitor.failedPush}}));
if(refresh.notificationSent!==false)throw Error("Verificación silenciosa inválida");
if(!people.deviceCount)throw Error("No hay dispositivos registrados; se recuperó el reporte, pero falta registro Push");

