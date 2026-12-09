import {PRESS_BLOCK_FROM} from "./road-discovery.js";
// Actualizaciones de pronóstico nacional: canal separado de advertencias CAP y observaciones.
export const FORECAST_FEED="https://www.primicias.ec/rss/sociedad.xml";
const HOST="www.primicias.ec",MAX_AGE=72*3600000;
const norm=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const decode=s=>String(s||"").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1").replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;/g,"'");
const plain=s=>decode(s).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim();
export const allowedForecastURL=url=>{try{const u=new URL(url);return u.protocol==="https:"&&u.hostname===HOST&&!u.username&&!u.password&&!u.port&&/^\/sociedad\//.test(u.pathname)&&u.href.length<=800;}catch{return false;}};
export function discoverForecastLinks(xml,now=new Date()){
 const found=new Set(),tag=(s,n)=>decode(s.match(new RegExp("<"+n+"(?:\\s[^>]*)?>([\\s\\S]*?)<\\/"+n+">","i"))?.[1]||"").trim();
 for(const m of String(xml).matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)){
  const item=m[1],title=norm(plain(tag(item,"title"))),url=tag(item,"link"),published=Date.parse(tag(item,"pubDate"));
  if(!/inamhi/.test(title)||!/pronostic|preve|clima|lluvia|tormenta/.test(title)||!allowedForecastURL(url)||
     !Number.isFinite(published)||published>now.getTime()||now.getTime()-published>MAX_AGE)continue;
  found.add(url);
 }
 return [...found].slice(0,8);
}
function period(text,year){
 const months="enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(" ");
 const names=months.join("|");
 const m=norm(text).match(new RegExp("(?:del|desde el)\\s+(\\d{1,2})(?: de)?\\s+("+names+")(?: de (\\d{4}))?\\s+(?:al|hasta el)\\s+(\\d{1,2})(?: de)?\\s+("+names+")(?: de (\\d{4}))?"));
 if(!m)return null;
 const a=months.indexOf(m[2])+1,b=months.indexOf(m[5])+1;
 const startYear=m[3]?Number(m[3]):year,endYear=m[6]?Number(m[6]):startYear+(b<a?1:0);
 const start=`${startYear}-${String(a).padStart(2,"0")}-${m[1].padStart(2,"0")}`;
 const end=`${endYear}-${String(b).padStart(2,"0")}-${m[4].padStart(2,"0")}`;
 const validDate=s=>Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
 if(!validDate(start)||!validDate(end)||Date.parse(end)<Date.parse(start)||Date.parse(end)-Date.parse(start)>15*86400000)return null;
 return {start,end};
}
export function parseForecastBulletin(html,url,now=new Date()){
 if(!allowedForecastURL(url))return null;
 let article;
 for(const m of String(html).matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
  try{const root=JSON.parse(m[1]);const list=Array.isArray(root)?root:root["@graph"]||[root];
   article=list.find(x=>[].concat(x["@type"]||[]).includes("NewsArticle"));if(article)break;
  }catch{}
 }
 if(!article)return null;
 const published=Date.parse(article.datePublished),modified=Date.parse(article.dateModified||article.datePublished);
 if(!Number.isFinite(published)||published>now.getTime()||now.getTime()-published>MAX_AGE||
    !Number.isFinite(modified)||modified<published||modified>now.getTime())return null;
 const headline=plain(article.headline),description=plain(article.description),body=plain(article.articleBody);
 const nationalBody=body.split(/Seg[uú]n la advertencia|As[ií] estar[aá]|Advertencia meteorol[oó]gica/i)[0];
 const localForecast=norm(description.split(/Se mantiene la alerta|Seg[uú]n la advertencia|Advertencia meteorol[oó]gica|As[ií] estar[aá]/i)[0]+" "+nationalBody);
 const text=norm(headline)+" "+localForecast;
 if(!/inamhi/.test(norm(headline))||!/(?:pronostic|preve)/.test(norm(headline))||
    !/santo domingo/.test(localForecast)||!/lluvia|tormenta/.test(text))return null;
 // El período del pronóstico nacional se toma de su cita explícita, nunca del aviso N.º 79.
 const rendered=plain(html),national=norm(rendered).indexOf("pronostico nacional");
 if(national<0)return null;
 const dates=period(rendered.slice(national,national+800),new Date(published).getUTCFullYear());
 if(!dates)return null;
 const expiresAt=dates.end+"T23:59:59-05:00";
 if(Date.parse(expiresAt)<=now.getTime())return null;
 const target=localForecast;
 const flags=["moderada","fuerte","intensa","tormenta"].filter(w=>target.includes(w));
 const summary="INAMHI, según Primicias: perspectiva de lluvias"+(flags.includes("tormenta")?" y tormentas":"")+
  " para Santo Domingo de los Tsáchilas. Período nacional informado: "+dates.start+" al "+dates.end+
  ". Es pronóstico, no precipitación observada. No cambia por sí mismo la vigencia de una advertencia CAP.";
 // Sólo cambios meteorológicos estructurados originan otra revisión; no cambios SEO o de reloj.
 const revision=dates.start+"-"+dates.end+"-"+flags.join("-");
 return {id:"pronostico-inamhi-"+revision,revision,forecastStart:dates.start,forecastEnd:dates.end,
  publishedAt:new Date(published).toISOString(),updatedAt:new Date(modified).toISOString(),expiresAt,
  summary,source:url,origin:"Pronóstico INAMHI informado por Primicias",locality:"Santo Domingo de los Tsáchilas"};
}
export function currentBulletin(record,now=new Date()){
 if(now.getTime()>=PRESS_BLOCK_FROM)return null; // Fuente periodística desactivada.
 return record?.expiresAt&&Date.parse(record.expiresAt)>now.getTime()&&
  Number.isFinite(Date.parse(record.publishedAt))&&Date.parse(record.publishedAt)<=now.getTime()&&
  allowedForecastURL(record.source)&&record.summary?record:null;
}
async function read(url,fetcher){
 const response=await fetcher(url,{headers:{accept:"application/rss+xml,text/html,application/xml"},cache:"no-store",signal:AbortSignal.timeout(13000)});
 if(!response.ok)throw Error("HTTP "+response.status);
 if(response.url&&new URL(response.url).hostname!==HOST)throw Error("Redirección fuera del proveedor");
 const text=await response.text();if(text.length>2000000)throw Error("Fuente demasiado grande");return text;
}
export async function checkForecastBulletins(env,{now=new Date(),fetcher=fetch,publish}={}){
 if(typeof publish!=="function")throw Error("Publicador de pronóstico no configurado");
 // Fuente periodística (Primicias): desactivada por la orden de solo comunicados
 // oficiales. El pronóstico oficial llega por INAMHI directamente.
 if(now.getTime()>=PRESS_BLOCK_FROM){
  const status={checkedAt:now.toISOString(),source:FORECAST_FEED,discovered:0,validated:0,delivery:[],errors:[],
   disabled:"Fuente periodística desactivada: solo comunicados oficiales (21/10/2026)."};
  await env.ALERTS.put("forecast:bulletin-status",JSON.stringify(status),{expirationTtl:8*86400});
  await env.ALERTS.delete?.("forecast:bulletin-latest");
  return status;
 }
 const errors=[];let urls=[];
 try{urls=discoverForecastLinks(await read(FORECAST_FEED,fetcher),now);}catch(e){errors.push("RSS de pronósticos: "+e.message);}
 const results=await Promise.allSettled(urls.map(url=>read(url,fetcher)));
 const bulletins=results.flatMap((r,i)=>r.status==="fulfilled"?[parseForecastBulletin(r.value,urls[i],now)].filter(Boolean):[])
   .sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
 results.forEach((r,i)=>{if(r.status==="rejected")errors.push("Publicación no accesible: "+urls[i]);});
 const old=await env.ALERTS.get("forecast:bulletin-latest","json");
 const latest=bulletins[0]&&(!currentBulletin(old,now)||Date.parse(bulletins[0].publishedAt)>=Date.parse(old.publishedAt))?bulletins[0]:currentBulletin(old,now);
 const status={checkedAt:now.toISOString(),source:FORECAST_FEED,discovered:urls.length,validated:bulletins.length,delivery:[],errors};
 if(latest){
  await env.ALERTS.put("forecast:bulletin-latest",JSON.stringify(latest),{expirationTtl:8*86400});
  try{
   const result=await publish({verified:true,category:"actualizacion_pronostico",importance:"informativa",level:"actualizado",
    eventKey:latest.id,title:"🌦️ ACTUALIZACIÓN DE PRONÓSTICO · INAMHI",body:(latest.summary+" Fuente actualizada: "+new Intl.DateTimeFormat("es-EC",{timeZone:"America/Guayaquil",dateStyle:"short",timeStyle:"short"}).format(new Date(latest.updatedAt))+" (Ecuador).").slice(0,350),location:latest.locality,
    source:latest.source,observedAt:now.toISOString(),recommendation:"Planifica actividades con el pronóstico y verifica la advertencia vigente. Las mediciones locales se consultan por separado."});
   status.delivery.push({id:latest.id,accepted:result.delivery?.acceptedByPushService||0,failed:result.delivery?.failed||0,duplicate:result.duplicate===true});
  }catch(e){errors.push("Envío de pronóstico: "+e.message);}
 }
 await env.ALERTS.put("forecast:bulletin-status",JSON.stringify(status),{expirationTtl:8*86400});
 return status;
}
