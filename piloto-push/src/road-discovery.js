import {classifyTerritorialThreat,isSpeculativeTerritorialHeadline,isSantoDomingoTerritory} from "./territorial-threats.js";
// Descubrimiento de publicaciones públicas: ninguna noticia se incorpora desde un chat.
// Los estados describen lo publicado y su fecha, nunca certifican tránsito en vivo.
export const ROAD_INDEXES = [
  "https://eldiario.ec/centro/", "https://www.eldiario.ec/categoria/santo-domingo-2/",
  "https://www.lahora.com.ec/santodomingo", "https://gptsachila.gob.ec/",
  "https://www.primicias.ec/sociedad/", "https://www.ecuavisa.com/ecuador"
];
const HOSTS=new Set(["eldiario.ec","www.eldiario.ec","lahora.com.ec","www.lahora.com.ec","gptsachila.gob.ec",
  "primicias.ec","www.primicias.ec","ecuavisa.com","www.ecuavisa.com",
  "eluniverso.com","www.eluniverso.com","teleamazonas.com","www.teleamazonas.com",
  "elcomercio.com","www.elcomercio.com"]);
export const normalize=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const decode=s=>String(s||"").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1")
  .replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'")
  .replace(/&nbsp;/g," ").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n)));
const plain=s=>decode(s).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ")
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi," ").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim();
export function allowedRoadURL(value){try{const u=new URL(value);return u.protocol==="https:"&&(HOSTS.has(u.hostname)||u.hostname==="news.google.com"&&/^\/(?:rss\/)?articles\//.test(u.pathname))&&!u.username&&!u.password&&u.port===""&&u.href.length<=800;}catch{return false;}}
const roadName=s=>{
  const n=normalize(s).replace(/[-–—]/g," ");
  if(/(?:avenida|av\.?)[\s-]+esmeraldas/.test(n)&&/socavon|hundimiento|cerrad|cierre|habilitad|reapertura/.test(n))return "esmeraldas";
  if(/las mercedes.{0,35}(?:los bancos|san miguel)|(?:los bancos|san miguel).{0,35}las mercedes/.test(n))return "mercedes";
  // Ruta estratégica antes omitida: Alóag–Santo Domingo, Unión del Toachi–KFC.
  if(/aloag.{0,30}santo domingo|union del toachi.{0,30}(?:kfc|santo domingo)/.test(n) &&
     /cerrad|cierre|cerrar|restring|extiend|prolong|hasta nuevo aviso|habilitad|reapertura|paso controlado|alcantarill|obra|km\s*(?:88|91)/.test(n))
    return "aloag";
  if(classifyTerritorialThreat(n)||/colapso|accidente.{0,25}(?:grave|fatal)|fallecid.{0,25}accidente/.test(n))return "territorial";
  return null;
};
export function discoverRoadLinks(html,base){
  const found=new Set();
  for(const match of String(html).matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)){
    try{
      const u=new URL(decode(match[1]),base);u.hash="";
      if(!allowedRoadURL(u.href)||!roadName(decodeURIComponent(u.pathname)+" "+plain(match[2])))continue;
      if(u.pathname===new URL(base).pathname)continue;
      found.add(u.href);
    }catch{}
  }
  return [...found].slice(0,8);
}
function meta(html,name){
  for(const tag of html.match(/<meta\b[^>]*>/gi)||[]){
    const attrs=Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*["']([^"']*)["']/g)].map(x=>[x[1].toLowerCase(),decode(x[2])]));
    if(attrs.property===name||attrs.name===name)return attrs.content||"";
  }return "";
}
function articleDate(html,head){
  const published=meta(html,"article:published_time");
  if(published && /(?:Z|[+-]\d{2}:\d{2})$/.test(published)&&Number.isFinite(Date.parse(published)))return published;
  // Sólo metadatos NewsArticle, nunca fecha de otras noticias ni del calendario del portal.
  for(const script of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
    try{
      const root=JSON.parse(script[1]);const list=Array.isArray(root)?root:root["@graph"]||[root];
      for(const item of list){
        if(!/^(?:NewsArticle|Article)$/.test(item["@type"])||normalize(item.headline)!==normalize(head))continue;
        if(typeof item.datePublished==="string" && /(?:Z|[+-]\d{2}:\d{2})$/.test(item.datePublished)&&Number.isFinite(Date.parse(item.datePublished)))return item.datePublished;
      }
    }catch{}
  }
  const h1end=html.search(/<\/h1>/i);if(h1end<0)return null;
  const header=plain(html.slice(h1end, h1end+2500).split(/<(?:aside|footer)\b|<h[1-6]\b[^>]*>\s*(?:m[aá]s|[uú]ltimas|noticias)/i)[0]);
  const m=normalize(header).match(/(\d{1,2}) de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?: de)? (\d{4})\s*(?:[•|,-]|hs)?\s*(\d{2}):(\d{2})/);
  if(!m)return null;
  const months=["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
  return `${m[3]}-${String(months.indexOf(m[2])+1).padStart(2,"0")}-${m[1].padStart(2,"0")}T${m[4]}:${m[5]}:00-05:00`;
}
export function parseRoadArticle(html,url,now=new Date()){
  if(!allowedRoadURL(url))return null;
  const head=plain(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||meta(html,"og:title"));
  const road=roadName(head);if(!road)return null;
  const published=articleDate(html,head),time=Date.parse(published);
  if(!Number.isFinite(time)||time>now.getTime()||now.getTime()-time>72*3600000)return null;
  const h1end=html.search(/<\/h1>/i);
  const article=html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1]||html.slice(Math.max(0,h1end),Math.max(0,h1end)+12000);
  // Extraer sólo el encabezado público; no leer ni evadir contenidos reservados.
  const publicPart=article.split(/(?:contenido exclusivo|desbloquear todo|m[aá]s de la categor[ií]a|noticias en la web)/i)[0];
  const description=plain(meta(html,"description")||meta(html,"og:description")||publicPart.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/i)?.[1]||"");
  const evidence=[head,description,...(publicPart.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi)||[]).map(plain)].filter(Boolean);
  const relevant=evidence.filter(s=>roadName(s)===road);
  const context=normalize(evidence.join(" "));
  if(road==="aloag" && !/km\s*(?:88|91)|kilometro\s*(?:88|91)|union del toachi|kfc/.test(context))
    return null; // No mezclar incidentes de otros segmentos o vías.
  if(road==="esmeraldas"&&!/santo domingo|holger polanco|rio zamora|nino de belen/.test(context))return null;
  if(road==="territorial"&&!isSantoDomingoTerritory(head+" "+description))return null;
  if(!description && relevant.length<2 &&
     !(road==="aloag" && /cierre|cerrad|extiend|prolong|prorrog|hasta nuevo aviso/.test(context)))
    return null;
  // Para Alóag, la precisión del título más el texto del artículo permite
  // leer una actualización "se extiende el cierre" en el párrafo siguiente.
  const statements=road==="aloag"?context:relevant.map(normalize).join(" ");
  const threat=road==="territorial"?classifyTerritorialThreat(head):null;
  if(road==="territorial"&&isSpeculativeTerritorialHeadline(head))return null;
  const future=/se habilitara|sera habilitad|preven habilitar|esperan habilitar|reabrira|se restablecera|reapertura (?:prevista|programada)/.test(statements);
  const negative=/no\b[^.!?]{0,45}(?:habilitad|abiert|reabiert|reabr|reapertura|restableci)|sin\b[^.!?]{0,30}(?:habilitacion|reapertura)|sigue cerrad|permanece cerrad/.test(statements);
  const partial=/habilitad[ao] parcialmente|parcialmente habilitad|habilit(?:o|an|acion)[^.!?]{0,15}parcial|reabiert[ao] parcialmente|paso (?:parcial|controlado)|un solo carril/.test(statements);
  // La apertura debe estar en el titular de ESTA vía; palabras de rutas alternas no son evidencia.
  const headline=normalize(head);
  const clauses=headline.split(/[.;:!?]|\b(?:mientras|pero)\b/).filter(s=>roadName(s)===road);
  const multipleRoads=(road==="mercedes"&&/aloag|avenida esmeraldas/.test(headline))||
    (road==="esmeraldas"&&/aloag|las mercedes|avenida tsachila/.test(headline))||
    (road==="aloag"&&/las mercedes|avenida esmeraldas/.test(headline));
  const openingTitle=/habilitad[ao]|reabiert[ao]|restablecid[ao]|se habilito|se reabrio/.test(headline)&&
    !/rutas? alternas?|vias? alternas?|calles habilitadas/.test(headline);
  const reopening=!future&&!negative&&!partial&&openingTitle&&!multipleRoads&&clauses.length===1&&
    /habilitad[ao]|reabiert[ao]|restablecid[ao]|se habilito|se reabrio/.test(clauses[0])&&
    !/afectad|colaps|socavon|cerrad|restringid/.test(clauses[0]);
  const closure=/cerrad|cierre|restringid|suspendid.{0,30}(?:circulacion|transito)|colaps|socavon|inundac|deslizamiento|derrumbe|accidente.{0,25}(?:grave|fatal)/.test(statements);
  // El fenómeno territorial no implica automáticamente un cierre vial.
  if(!reopening&&!closure&&!partial&&!(road==="territorial"&&threat))return null;
  const extended=road==="aloag" &&
    /(?:extiend|extendid|prolong|prorrog|amplia).{0,55}(?:cierre|restriccion)|(?:cierre|restriccion).{0,80}(?:hasta nuevo aviso|sin fecha de reapertura|por tiempo indefinido|se prolonga|se extiende)|(?:hasta nuevo aviso).{0,50}(?:cierre|cerrad)/.test(statements);
  const scheduled=road==="aloag" && !extended &&
    /programad|previst|cerrara|se cerrara|de 05:00 a 18:00/.test(statements);
  const label=road==="esmeraldas"?"AVENIDA ESMERALDAS":road==="mercedes"?"LAS MERCEDES–LOS BANCOS":"NOVEDAD TERRITORIAL";
  const officialOpen=reopening&&road!=="territorial"&&new URL(url).hostname==="gptsachila.gob.ec";
  const phase=road==="territorial"?"reporte_publicado":
    officialOpen?"reapertura_reportada":reopening?"reporte_publicado":partial?"paso_controlado":
    scheduled?"reporte_publicado":"cierre_reportado";
  const genericId="territorial-"+new URL(url).pathname.replace(/[^A-Za-z0-9]+/g,"-").slice(-65);
  return {id:road==="esmeraldas"?"esmeraldas-socavon-20261009":
    road==="mercedes"?"mercedes-bancos-colapso-20261012":
    road==="aloag"?"aloag-20261013-km88-91":genericId,
    kind:phase,phase,revision:`${phase}-${time}`,
    ...(threat?{threatType:threat.type,threatLabel:threat.label}:{}),
    title:road==="territorial"?((threat?.icon||"🚨")+" "+head).slice(0,150):
      road==="aloag"?("🚧 VÍA ALÓAG–SANTO DOMINGO · "+
        (extended?"CIERRE PRORROGADO":scheduled?"CIERRE PROGRAMADO":
          reopening?"REAPERTURA POR VERIFICAR":partial?"PASO CONTROLADO":"ACTUALIZACIÓN DEL CIERRE")):
      `${officialOpen?"✅":"🚧"} ${label} · ${officialOpen?"HABILITACIÓN INFORMADA POR PREFECTURA":reopening?"REPORTE POR VERIFICAR":partial?"PASO PARCIAL REPORTADO":"ACTUALIZACIÓN VIAL"}`,
    location:road==="esmeraldas"?"Avenida Esmeraldas, Santo Domingo":
      road==="mercedes"?"Vía Las Mercedes–Los Bancos":
      road==="aloag"?"Alóag–Santo Domingo, tramo Unión del Toachi–KFC, km 91":
        "Cantón Santo Domingo; ubicación según publicación",
    status:road==="aloag"&&extended?
      "la publicación informa prolongación del cierre; sin nueva hora de reapertura confirmada":
      road==="aloag"&&scheduled?
      "cierre programado según la fuente; no confirma estado actual":
      officialOpen?"vía habilitada según información de la Prefectura en la fecha indicada":
      reopening?"el medio informa habilitación; no confirmada por la autoridad":
      partial?"paso parcial/controlado informado por la fuente":
      road==="territorial"?"novedad territorial publicada; consecuencias y estado actual pendientes de comprobación":
        "restricción o afectación informada por la fuente",
    description:description.slice(0,450),source:url,publishedAt:new Date(time).toISOString(),
    certainty:"Reporte público fechado; no certifica condiciones de tránsito posteriores a su publicación.",
    basis:"publicación descubierta y consultada automáticamente",expiresAt:new Date(time+72*3600000).toISOString()};
}
export function mergeLatestRoadReports(groups,now=new Date()){
  const records=new Map();
  for(const group of groups)for(const r of group||[]){
    if(!r?.id||!r.source||!r.description||r.expiresAt&&Date.parse(r.expiresAt)<=now.getTime())continue;
    const legacyEnd=!r.revision&&["aloag-20261013-km88-91","esmeraldas-socavon-20261009"].includes(r.id)?Date.parse("2026-10-14T10:00:00-05:00"):null;
    if(legacyEnd&&now.getTime()>=legacyEnd)continue;
    if(r.phase==="reapertura_reportada"||r.kind==="reapertura_reportada"){
      // Una reapertura solo puede provenir del sitio de Prefectura o de
      // este expediente gráfico exacto aportado y transcrito. Nunca de
      // titulares ambiguos, notas genéricas ni fuentes arbitrarias.
      const manualReopened=r.id==="aloag-20261013-km88-91" &&
        r.revision==="prefectura-comunicado-habilitada-km91-20261013" &&
        r.documentPath==="/comunicados/aloag-habilitada-20261013.html" &&
        r.source==="GAD Provincial Santo Domingo de los Tsáchilas — comunicado gráfico recibido por BCB-SD";
      if(!manualReopened){
        try{if(new URL(r.source).hostname!=="gptsachila.gob.ec")continue;}catch{continue;}
      }
    }
    const old=records.get(r.id),date=Date.parse(r.publishedAt||r.evidenceReceivedAt)||0,oldDate=Date.parse(old?.publishedAt||old?.evidenceReceivedAt)||0;
    // La foto oficial de habilitación revoca el cierre anterior. Una noticia
    // genérica de prensa (o la caché del cierre) no puede volver a cerrar la
    // vía por ser descubierta después; requerir NUEVA publicación de Prefectura.
    if(r.id==="aloag-20261013-km88-91" &&
       old?.revision==="prefectura-comunicado-habilitada-km91-20261013" &&
       r.revision!==old.revision){
      const newerOfficial=/^https:\/\/gptsachila\.gob\.ec\//.test(r.source) &&
        Number.isFinite(Date.parse(r.publishedAt)) &&
        Date.parse(r.publishedAt)>oldDate;
      if(!newerOfficial)continue;
    }
    if(r.id==="mercedes-bancos-colapso-20261012"&&!r.revision&&now.getTime()>=Date.parse("2026-10-13T18:00:00-05:00"))continue;
    if(!old||date>oldDate||date===oldDate&&(!old.revision||headlineOnly(old)&&!headlineOnly(r)))records.set(r.id,r);
  }
  // La misma noticia puede llegar por el portal del medio (id según URL) y por
  // el RSS de Google News (id según titular). Agruparlas por titular para que la
  // app y Telegram no muestren dos veces el mismo hecho; se conserva la versión
  // con contenido recuperado y no la de solo titular.
  const byHeadline=new Map();
  for(const r of records.values()){
    const key=r.id.startsWith("territorial-")?headlineKey(r.title):"id:"+r.id;
    const old=byHeadline.get(key);
    if(!old||headlineOnly(old)&&!headlineOnly(r)||
       headlineOnly(old)===headlineOnly(r)&&(Date.parse(r.publishedAt)||0)>(Date.parse(old.publishedAt)||0))
      byHeadline.set(key,r);
  }
  return [...byHeadline.values()].slice(0,10);
}
const headlineOnly=r=>/titular p[uú]blico|contenido original no recuperado/i.test(String(r?.basis||""));
export function headlineKey(title){
  const n=normalize(title).replace(/novedad publicada/g," ").replace(/[^a-z0-9]+/g," ").trim();
  return "head:"+(n||String(title||""));
}
async function read(url,fetcher){
  const response=await fetcher(url,{headers:{accept:"text/html"},cache:"no-store",signal:AbortSignal.timeout(13000)});
  if(!response.ok)throw Error("HTTP "+response.status);
  if(response.url&&!allowedRoadURL(response.url))throw Error("Redirección fuera de fuentes permitidas");
  if(Number(response.headers.get("content-length"))>2000000)throw Error("Fuente demasiado grande");
  const html=await response.text();if(html.length>2000000)throw Error("Fuente demasiado grande");return html;
}
export async function discoverRoadReports({now=new Date(),fetcher=fetch}={}){
  const indexes=await Promise.allSettled(ROAD_INDEXES.map(url=>read(url,fetcher)));
  const batches=indexes.map((v,i)=>v.status==="fulfilled"?discoverRoadLinks(v.value,ROAD_INDEXES[i]):[]);
  const selected=new Set();
  // Repartir el presupuesto entre portales; un solo índice no excluye las otras fuentes.
  for(let position=0;position<8&&selected.size<12;position++)for(const batch of batches){
    if(batch[position]&&selected.size<12)selected.add(batch[position]);
  }
  const links=[...selected];
  const pages=await Promise.allSettled(links.map(url=>read(url,fetcher)));
  const reports=pages.flatMap((v,i)=>v.status==="fulfilled"?[parseRoadArticle(v.value,links[i],now)].filter(Boolean):[]);
  return {reports,discoveredLinks:links.length,parsedReports:reports.length,
    sourceChecks:ROAD_INDEXES.map((url,i)=>({url,available:indexes[i].status==="fulfilled",kind:"índice de publicaciones"})),
    errors:indexes.flatMap((v,i)=>v.status==="rejected"?["Índice vial no accesible: "+ROAD_INDEXES[i]]:[])
      .concat(pages.flatMap((v,i)=>v.status==="rejected"?["Publicación vial no accesible: "+links[i]]:[]))};
}
export const NEWS_RSS="https://news.google.com/rss/search?q="+encodeURIComponent('"Santo Domingo" (inundación OR deslizamiento OR derrumbe OR hundimiento OR socavón OR vendaval OR "déficit hídrico" OR sequía OR "Alóag" OR "Las Mercedes" OR "vía") when:2d')+"&hl=es-419&gl=EC&ceid=EC:es-419";
const xmlTag=(xml,tag)=>decode(xml.match(new RegExp("<"+tag+"(?:\\s[^>]*)?>([\\s\\S]*?)<\\/"+tag+">","i"))?.[1]||"").trim();
export function parseNewsRSS(xml,now=new Date(),trustedSource=null){
 const reports=[];
 for(const item of String(xml).matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)){
  const data=item[1],source=data.match(/<source\b[^>]*url=["']([^"']+)["'][^>]*>([\s\S]*?)<\/source>/i);
  if(!source && !trustedSource)continue;
  const sourceURL=source?decode(source[1]):trustedSource;
  try{if(!HOSTS.has(new URL(sourceURL).hostname))continue;}catch{continue;}
  const publisher=source?plain(source[2]):"Primicias";
  const rawTitle=plain(xmlTag(data,"title"));
  const suffix=" - "+publisher;
  const head=rawTitle.endsWith(suffix)?rawTitle.slice(0,-suffix.length):rawTitle;
  const road=roadName(head),link=xmlTag(data,"link"),date=Date.parse(xmlTag(data,"pubDate"));
  if(!road||!allowedRoadURL(link)||!Number.isFinite(date)||date>now.getTime()||now.getTime()-date>48*3600000)continue;
  const local=isSantoDomingoTerritory(head);
  if(road!=="mercedes"&&!local)continue;
  if(road==="territorial"&&isSpeculativeTerritorialHeadline(head))continue;
  if(/pronostico|riesgo de|posibles? (?:inundac|desliz)|se preve/.test(normalize(head)))continue;
  const threat=road==="territorial"?classifyTerritorialThreat(head):null;
  // El RSS sólo respalda título, medio y fecha. No inferir estado vial desde un resumen.
  const t=Math.floor(date/60000)*60000;
  const id=road==="esmeraldas"?"esmeraldas-socavon-20261009":
    road==="mercedes"?"mercedes-bancos-colapso-20261012":
    road==="aloag"?"aloag-20261013-km88-91":
    "territorial-"+normalize(head).replace(/[^a-z0-9]+/g,"-").slice(0,65);
  reports.push({id,kind:"reporte_publicado",phase:"reporte_publicado",revision:`reporte_publicado-${t}`,
   ...(threat?{threatType:threat.type,threatLabel:threat.label}:{}),
   title:((threat?.icon||"🚧")+" NOVEDAD PUBLICADA · "+head).slice(0,150),
   location:road==="esmeraldas"?"Avenida Esmeraldas, Santo Domingo":
     road==="mercedes"?"Vía Las Mercedes–Los Bancos":
     road==="aloag"?"Vía Alóag–Santo Domingo, Unión del Toachi–KFC":
       "Cantón Santo Domingo; ubicación según titular",
   status:"nuevo reporte de prensa identificado; estado actual pendiente de comprobación",
   description:(publisher+" publicó: "+head+". Se dispone del titular y fecha del canal público; no del contenido completo.").slice(0,450),
   source:link,publisher,publisherURL:sourceURL,publishedAt:new Date(t).toISOString(),
   certainty:"Titular y fecha del RSS público; no certifica que el fenómeno haya ocurrido ni su situación actual. Consultar publicación y autoridad competente.",
   basis:"titular público descubierto automáticamente; contenido original no recuperado",
   expiresAt:new Date(t+48*3600000).toISOString()});
 }
 return mergeLatestRoadReports([reports],now);
}
export const PRIMICIAS_RSS="https://www.primicias.ec/rss/sociedad.xml";
export async function discoverNewsReports({now=new Date(),fetcher=fetch}={}){
 const sources=[NEWS_RSS,PRIMICIAS_RSS];
 const jobs=await Promise.allSettled(sources.map(async url=>{
   const response=await fetcher(url,{headers:{accept:"application/rss+xml,application/xml"},
     cache:"no-store",signal:AbortSignal.timeout(13000)});
   if(!response.ok)throw Error("HTTP "+response.status);
   const xml=await response.text();
   if(xml.length>1000000)throw Error("RSS demasiado grande");
   if(!/<rss\b/i.test(xml))throw Error("Respuesta sin RSS");
   return parseNewsRSS(xml,now,url===PRIMICIAS_RSS?"https://www.primicias.ec":null);
 }));
 const sourceChecks=sources.map((url,i)=>({url,available:jobs[i].status==="fulfilled",
   kind:"RSS público de descubrimiento vial y multiamenaza"}));
 const errors=jobs.flatMap((v,i)=>v.status==="rejected"?
   ["Feed de novedades territoriales no accesible: "+sources[i]+" · "+String(v.reason?.message||v.reason).slice(0,80)]:[]);
 return {reports:mergeLatestRoadReports(jobs.flatMap(x=>x.status==="fulfilled"?[x.value]:[]),now),
   available:jobs.some(x=>x.status==="fulfilled"),errors,sourceChecks};
}
// Orden del administrador (21/10/2026): la app y Telegram NO publican noticias
// de diarios ni titulares de prensa (Primicias, El Diario, La Hora, Google News,
// etc.). Solo comunicados oficiales (Prefectura u otros entregados a BCB-SD).
const PRESS_HOST=/(?:^|\.)(?:eldiario\.ec|lahora\.com\.ec|primicias\.ec|ecuavisa\.com|eluniverso\.com|teleamazonas\.com|elcomercio\.com|expreso\.ec|extra\.ec|news\.google\.com)$/i;
// Vigente desde la orden; los escenarios históricos anteriores no cambian.
export const PRESS_BLOCK_FROM=Date.parse("2026-10-21T18:45:00-05:00");
export function isPressReport(r,now=new Date()){
 if(!r||now.getTime()<PRESS_BLOCK_FROM)return false;
 for(const url of [r.source,r.publisherURL]){
  try{if(url&&PRESS_HOST.test(new URL(url).hostname))return true;}catch{}
 }
 return false;
}
