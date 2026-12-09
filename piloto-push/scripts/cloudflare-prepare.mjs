// Prepara automáticamente los dos almacenes KV independientes de Bomberos.
// Se ejecuta únicamente en GitHub Actions con un token Cloudflare limitado.
import {readFileSync, writeFileSync} from "node:fs";

const token=process.env.CLOUDFLARE_API_TOKEN;
const account=process.env.CLOUDFLARE_ACCOUNT_ID;
if (!token || !/^[0-9a-f]{32}$/i.test(account||"")) {
  throw new Error("Configura los secretos CLOUDFLARE_API_TOKEN y CLOUDFLARE_ACCOUNT_ID.");
}

const endpoint="https://api.cloudflare.com/client/v4/accounts/"+account+"/storage/kv/namespaces";
const headers={Authorization:"Bearer "+token,"Content-Type":"application/json"};

async function call(url, options={}) {
  const response=await fetch(url,{...options,headers});
  const data=await response.json();
  if (!response.ok || !data.success)
    throw new Error("Cloudflare KV API rechazó la operación (HTTP "+response.status+"). Revisa permisos Workers KV Storage.");
  return data;
}
async function find(title) {
  for (let page=1;page<=50;page++){
    const data=await call(endpoint+"?per_page=100&page="+page);
    const match=data.result.find(x=>x.title===title);
    if (match) return match.id;
    if(data.result.length<100)return null;
  }
  throw new Error("Demasiados namespaces; revisa manualmente Cloudflare.");
}
async function ensure(title){
  const existing=await find(title);
  if(existing){
    console.log("Namespace KV existente reutilizado:",title);
    return existing;
  }
  const data=await call(endpoint,{method:"POST",body:JSON.stringify({title})});
  console.log("Namespace KV creado:",title);
  return data.result.id;
}

const path="wrangler.jsonc";
const config=JSON.parse(readFileSync(path,"utf8"));
if (!config.name || !Array.isArray(config.kv_namespaces))
  throw new Error("Configuración Wrangler incompleta.");

const bindings=[
  {binding:"SUBSCRIPTIONS",title:config.name+"-subscriptions"},
  {binding:"ALERTS",title:config.name+"-alerts"}
];
for (const item of bindings){
  const target=config.kv_namespaces.find(x=>x.binding===item.binding);
  if(!target)throw new Error("Falta binding KV: "+item.binding);
  target.id=await ensure(item.title);
}
writeFileSync(path,JSON.stringify(config,null,2)+"\n","utf8");
console.log("Bindings KV listos para desplegar; las IDs solo se escribieron en el entorno temporal de GitHub Actions.");
