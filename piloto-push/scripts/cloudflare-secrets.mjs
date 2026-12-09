// Configura secretos del Worker sin imprimir claves en logs.
// Genera VAPID solo una vez. En despliegues posteriores conserva el mismo par
// para que las suscripciones iPhone sigan funcionando.
import {execFileSync} from "node:child_process";
import {generateKeyPairSync} from "node:crypto";

const required=["ENROLL_CODE","ADMIN_TOKEN","VAPID_SUBJECT"];
for(const name of required) {
  if(!process.env[name]) throw new Error("Falta secreto de GitHub: "+name);
}
if(process.env.ENROLL_CODE.length<12 || process.env.ADMIN_TOKEN.length<20)
  throw new Error("ENROLL_CODE (>=12 caracteres) y ADMIN_TOKEN (>=20) deben ser códigos distintos y robustos.");
if(process.env.ENROLL_CODE===process.env.ADMIN_TOKEN)
  throw new Error("Código de invitación y clave de administrador deben ser distintos.");
if(!/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(process.env.VAPID_SUBJECT))
  throw new Error("VAPID_SUBJECT debe tener formato mailto:correo@dominio.ec");

function wrangler(args,input=null) {
  return execFileSync("npx",["wrangler",...args],{
    input: input===null ? undefined : input,
    encoding:"utf8",
    stdio:["pipe","pipe","pipe"],
    maxBuffer:1024*1024
  });
}
const items=JSON.parse(wrangler(["secret","list","--format","json"]));
if(!Array.isArray(items))throw new Error("Cloudflare no devolvió la lista de secretos.");
const names=new Set(items.map(x=>x.name));
const hasPublic=names.has("VAPID_PUBLIC_KEY");
const hasPrivate=names.has("VAPID_PRIVATE_KEY");
if(hasPublic!==hasPrivate)
  throw new Error("Par VAPID incompleto. Corregir manualmente antes de desplegar.");

const secrets={
  ENROLL_CODE:process.env.ENROLL_CODE,
  ADMIN_TOKEN:process.env.ADMIN_TOKEN,
  VAPID_SUBJECT:process.env.VAPID_SUBJECT
};
if(!hasPublic){
  const {publicKey,privateKey}=generateKeyPairSync("ec",{namedCurve:"prime256v1"});
  const jwk=publicKey.export({format:"jwk"});
  const privateJwk=privateKey.export({format:"jwk"});
  const rawPublic=Buffer.concat([Buffer.from([4]),Buffer.from(jwk.x,"base64url"),Buffer.from(jwk.y,"base64url")]);
  secrets.VAPID_PUBLIC_KEY=rawPublic.toString("base64url");
  secrets.VAPID_PRIVATE_KEY=privateJwk.d;
  console.log("Par VAPID nuevo generado para la primera instalación.");
}else{
  console.log("Par VAPID existente conservado, sin invalidar teléfonos registrados.");
}
try {
  wrangler(["secret","bulk"],JSON.stringify(secrets));
} catch {
  throw new Error("No fue posible cargar los secretos en Cloudflare (revisar permisos y configuración).");
}
console.log("Secretos configurados correctamente (sin mostrar valores).");
