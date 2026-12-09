// Revisión vial pública, independiente del estado de sensores meteorológicos.
// Si falla una comprobación auxiliar, las alertas viales NO deben detenerse.
import {discoverRoadReports,discoverNewsReports,mergeLatestRoadReports} from "../src/road-discovery.js";
const base="https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev";
const token=process.env.ADMIN_TOKEN;
if(!token)throw Error("Falta ADMIN_TOKEN");

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function check(path,{method="GET",body,admin=true,maxAttempts=4}={}){
 let lastStatus=0;
 for(let i=0;i<maxAttempts;i++){
  try{
   const r=await fetch(base+path,{method,headers:{
     ...(admin?{"x-admin-token":token}:{}),
     "content-type":"application/json"
   },...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000)});
   lastStatus=r.status;
   // El 503 de Cloudflare puede ser transitorio tras el despliegue;
   // nunca reintentar errores de validación 400/403.
   if(r.ok){
    const output=await r.json();
    if(output.ok!==true)throw Error("API informó fallo en "+path);
    return output;
   }
   if(r.status!==502&&r.status!==503&&r.status!==504)
    throw Error("API "+path+" respondió HTTP "+r.status);
  }catch(e){
   if(i===maxAttempts-1)throw e;
   console.warn("Fallo transitorio en "+path+"; reintento "+(i+1));
  }
  if(i!==maxAttempts-1)await pause(2000*(i+1));
 }
 throw Error("No se pudo verificar "+path+" (HTTP "+lastStatus+")");
}

// PRIORIDAD: detectar/cambiar estado y publicar primero, no esperar a limpiar
// correcciones históricas. Si Cloudflare está caído, el cron independiente
// permanece habilitado y este proceso falla con error visible (no falsa entrega).
const result=await check("/api/admin/check-roads",{method:"POST",body:{}});

// Consulta complementaria. No reemplaza publicaciones de Prefectura recogidas
// manualmente: las noticias externas requieren fecha y procedencia válidas.
const [reader,news]=await Promise.all([discoverRoadReports(),discoverNewsReports()]);
const records=mergeLatestRoadReports([news.reports,reader.reports]).slice(0,6);
if(records.length){
 try{
  await check("/api/admin/road-reports",{method:"POST",
    body:{reports:records,discoveredLinks:reader.discoveredLinks}});
 }catch(e){console.warn("Respaldo de noticias no disponible: "+String(e.message));}
}

// Retiro de falsos avisos anteriores: importante, pero no condición para avisar
// novedades nuevas. El fallo se registra claramente en logs.
let repairResult={corrected:[],scanned:0,skippedAlreadyCorrected:0,errors:[],warning:null,complete:false};
try{
 let cursor=null,seen=new Set();
 for(let pageIndex=0;pageIndex<80;pageIndex++){
  const page=await check("/api/admin/retract-road-errors",{
   method:"POST",body:cursor?{cursor}:{},maxAttempts:2
  });
  repairResult.corrected.push(...(page.corrected||[]));
  repairResult.scanned+=page.scanned||0;
  repairResult.skippedAlreadyCorrected+=page.skippedAlreadyCorrected||0;
  repairResult.errors.push(...(page.errors||[]));
  if(page.complete===true || !page.nextCursor){repairResult.complete=true;break;}
  if(seen.has(page.nextCursor))throw Error("Cursor de corrección repetido");
  seen.add(page.nextCursor);cursor=page.nextCursor;
 }
 if(!repairResult.complete || repairResult.errors.length){
  repairResult.warning="Corrección histórica parcial: "+
   repairResult.errors.length+" elemento(s) pendientes; "+
   repairResult.scanned+" registros comprobados";
  console.warn(repairResult.warning);
 }
}catch(e){
 repairResult.warning="Corrección histórica pendiente: "+String(e.message);
 console.warn(repairResult.warning);
}
const status=await check("/api/road/status",{admin:false});
const situation=await check("/api/cantonal",{admin:false});
if(!result.ok||!status.discovery||!Array.isArray(situation.roadWarnings))
 throw Error("Diagnóstico de descubrimiento no disponible");
for(const r of status.reports.filter(r=>r.revision)){
 const shown=situation.roadWarnings.find(x=>x.id===r.id);
 if(shown?.revision!==r.revision)
  throw Error("Situación no refleja la última revisión vial: "+r.id);
}
console.log(JSON.stringify({
 checkedAt:status.lastCheckedAt,discovery:status.discovery,
 reports:status.reports.map(({id,kind,revision,publishedAt,basis,source})=>
   ({id,kind,revision,publishedAt,basis,source})),
 sourceChecks:status.sourceChecks,errors:status.errors,delivery:status.delivery,
 retractions:repairResult.corrected,repairScanned:repairResult.scanned,
 repairAlreadyCorrected:repairResult.skippedAlreadyCorrected,repairComplete:repairResult.complete,
 repairErrors:repairResult.errors,repairWarning:repairResult.warning,
 backupReader:{discoveredLinks:reader.discoveredLinks,parsedReports:reader.parsedReports,
   publicHeadlines:news.reports.length,errors:reader.errors.concat(news.errors)}
}));
