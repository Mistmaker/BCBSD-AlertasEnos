// Confirma configuración y autorización existentes sin leer ni reescribir claves.
const base="https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev";
const token=process.env.ADMIN_TOKEN;
if(!token)throw Error("Falta autorización administrativa.");
const health=await fetch(base+"/api/health",{signal:AbortSignal.timeout(15000),cache:"no-store"});
const state=await health.json();
if(!health.ok||state.configured!==true)throw Error("El Worker requiere inicializar secretos.");
const admin=await fetch(base+"/api/admin/people",{
  headers:{"x-admin-token":token},signal:AbortSignal.timeout(15000),cache:"no-store"
});
const check=await admin.json();
if(!admin.ok||!check.ok)throw Error("La autorización del Worker no coincide con GitHub.");
console.log("Configuración existente y autorización verificadas; claves Push conservadas.");
