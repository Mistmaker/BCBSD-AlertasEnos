// Consulta de lectura del reporte oficial para el gráfico del dashboard.
// Sin temporizadores, sin proveedores externos nuevos, con caché de 2 minutos.
let pending=null,cached=null,expiresAt=0;
const FRESH_CACHE_MS=120000;
export async function getHydroReport({force=false}={}){
 if(!force&&cached&&Date.now()<expiresAt)return cached;
 if(pending)return pending;
 pending=(async()=>{
  const response=await fetch('/api/inamhi/hydro-report',{cache:'no-store'});
  if(!response.ok)throw new Error('Reporte INAMHI no disponible');
  const data=await response.json();
  if(!data?.ok||!data.report||!Array.isArray(data.report.sectors))
   throw new Error('Reporte INAMHI incompleto');
  cached=data;
  expiresAt=Date.now()+FRESH_CACHE_MS;
  return data;
 })();
 try{return await pending;}finally{pending=null;}
}
