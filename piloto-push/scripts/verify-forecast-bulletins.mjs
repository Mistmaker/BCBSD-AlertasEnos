const base="https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev";
if(!process.env.ADMIN_TOKEN)throw Error("Falta autorización de verificación");
async function json(path,options){const r=await fetch(base+path,options);if(!r.ok)throw Error(path+": HTTP "+r.status);return r.json();}
const before=await json("/api/official/status");
const check=await json("/api/admin/check-forecast-bulletins",{method:"POST",headers:{"content-type":"application/json","x-admin-token":process.env.ADMIN_TOKEN},body:"{}"});
const [state,situation,after,daily]=await Promise.all([json("/api/forecast-updates/status"),json("/api/cantonal"),json("/api/official/status"),json("/api/daily/status")]);
if(!check.ok||!state.ok||!state.status?.checkedAt)throw Error("Canal de actualización no revisado");
if(before.activeWarning?.id===after.activeWarning?.id && before.activeWarning?.expiresAt!==after.activeWarning?.expiresAt)
 throw Error("La actualización alteró la vigencia CAP");
if(state.bulletin&&!situation.detailedReport?.tendencia?.includes(state.bulletin.summary))throw Error("Pronóstico nacional no visible en Situación");
if(daily.enabled!==true || daily.schedule!=="08:00 America/Guayaquil")throw Error("El informe matinal INAMHI debe estar habilitado a las 08H00.");
console.log(JSON.stringify({forecastUpdate:state.bulletin,check:check.status,capExpiry:after.activeWarning?.expiresAt,dailyEnabled:daily.enabled,dailySchedule:daily.schedule}));
if(check.status.errors?.length&&!state.bulletin)throw Error("No se pudo comprobar la fuente de pronósticos");
