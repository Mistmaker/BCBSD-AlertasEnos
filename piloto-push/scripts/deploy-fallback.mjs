// Alternativa cuando Wrangler no puede leer el historial de deployments.
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
const config=JSON.parse(readFileSync("wrangler.jsonc","utf8"));
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
if(!account||!token)throw Error("Falta autorización para publicar.");
const output=execFileSync("npx",["wrangler","versions","upload"],{
  encoding:"utf8",maxBuffer:10*1024*1024,timeout:180000
});
process.stdout.write(output);
const match=output.match(/(?:Worker Version ID|Version ID|Uploaded Version ID):\s*([a-f0-9-]{36})/i);
if(!match)throw Error("No se obtuvo el ID de la versión cargada; no se publica una versión supuesta.");
const response=await fetch(
  "https://api.cloudflare.com/client/v4/accounts/"+encodeURIComponent(account)+
  "/workers/scripts/"+encodeURIComponent(config.name)+"/deployments",{
    method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},
    body:JSON.stringify({strategy:"percentage",versions:[{version_id:match[1],percentage:100}]}),
    signal:AbortSignal.timeout(30000)
  });
const result=await response.json();
if(!response.ok||!result.success)throw Error("Cloudflare rechazó la publicación: HTTP "+response.status);
console.log("Versión publicada al 100%: "+match[1]);
execFileSync("npx",["wrangler","triggers","deploy"],{stdio:"inherit",timeout:120000});
