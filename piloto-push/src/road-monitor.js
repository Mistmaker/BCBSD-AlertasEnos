import {documentedRoadReports,MERCEDES_URL,MERCEDES_PRIMICIAS,MERCEDES_DIARIO,MERCEDES_EXPIRES} from "./road-evidence.js";
import {discoverRoadReports,discoverNewsReports,NEWS_RSS,mergeLatestRoadReports,allowedRoadURL,isPressReport} from "./road-discovery.js";
const withoutPress=(list,now=new Date())=>(list||[]).filter(r=>!isPressReport(r,now));
import {TERRITORIAL_TYPES,classifyTerritorialThreat,territorialRecommendation} from "./territorial-threats.js";
// Vigilancia vial focalizada: anuncios corroborados, no estado vial en tiempo real.
const ALOAG="https://gptsachila.gob.ec/prefectura-coordina-acciones-para-garantizar-seguridad-vial-durante-el-feriado-del-9-de-octubre/";
const AV="https://www.lahora.com.ec/santodomingo/socavon-obliga-a-cerrar-un-tramo-de-la-avenida-esmeraldas-20261009-0010.html";
const MUNICIPAL="https://www.govserv.org/EC/Santo-Domingo-de-Los-Colorados/1420205544921824/Municipalidad-Santo-Domingo";
const START=Date.parse("2026-10-13T05:00:00-05:00"),END=Date.parse("2026-10-13T18:00:00-05:00");
const AV_DATE=Date.parse("2026-10-09T13:07:00-05:00"),AV_END=Date.parse("2026-10-16T00:00:00-05:00");
const normalize=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const clean=html=>normalize(html).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi," ")
  .replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/g," ").replace(/&[a-z]+;|&#\d+;/g," ").replace(/\s+/g," ");
async function read(url,fetcher){
 const res=await fetcher(url,{headers:{accept:"text/html"},cache:"no-store",signal:AbortSignal.timeout(13000)});
 if(!res.ok)throw Error("HTTP "+res.status);
 const body=await res.text();
 if(body.length>3000000)throw Error("Documento demasiado grande");
 return clean(body);
}
export function findAloag(html,now=new Date()){
 const s=clean(html),t=now.getTime();
 if(t>END+24*3600000||t<START-15*86400000 ||
  !/aloag.{0,10}santo domingo/.test(s) ||!/cierre programado/.test(s)||
  !/martes 13 de octubre/.test(s)||!/05:00/.test(s)||!/18:00/.test(s)||
  !/(?:km|kilometros)\s*88/.test(s)||!/91/.test(s)||!/alcantarillas/.test(s))return null;
 const status=t<START?"programado":t<=END?
  "horario previsto; ejecución sin verificar en tiempo real":
  "horario previsto concluido; reapertura no confirmada";
 return {id:"aloag-20261013-km88-91",kind:"programado",
  title:"🚧 VÍA ALÓAG–SANTO DOMINGO · CIERRE PROGRAMADO",status,
  location:"Unión del Toachi–KFC, km 88 y 91",
  description:"Prefectura: cierre previsto para el martes 13 de octubre, de 05:00 a 18:00, por instalación de cuatro alcantarillas. Confirmar modificaciones antes de viajar.",
  source:ALOAG,expiresAt:new Date(END+24*3600000).toISOString(),certainty:"Anuncio oficial de planificación; no verifica cierre activo."};
}
export function findEsmeraldas(html,now=new Date()){
 const s=clean(html),t=now.getTime();
 if(t<AV_DATE||t>AV_END||!/avenida esmeraldas|av. esmeraldas/.test(s)||
  !/socavon/.test(s)||!/cierre|cerrad|suspendida|bloqueo/.test(s)||
  !/holger polanco/.test(s)||!/rio zamora/.test(s))return null;
 return {id:"esmeraldas-socavon-20261009",kind:"cierre_reportado",
  title:"🚧 AV. ESMERALDAS · CIERRE REPORTADO POR SOCAVÓN",
  status:"cierre reportado el 09/10; reapertura o continuidad sin verificar",
  location:"Av. Esmeraldas, entre Hólger Polanco y Río Zamora",
  description:"Socavón reportado el 9 de octubre, sector Niño de Belén. Se informó suspensión de tránsito; no se ha confirmado la reapertura.",
  source:AV,expiresAt:new Date(AV_END).toISOString(),certainty:"Reporte de prensa que cita medidas municipales; no es parte vial actualizado."};
}
export function findMercedes(html,now=new Date(),source=MERCEDES_URL){
 const s=clean(html),t=now.getTime();
 if(![MERCEDES_URL,MERCEDES_PRIMICIAS,MERCEDES_DIARIO].includes(source) ||
    !/las mercedes[–—-]los bancos|las mercedes\s*[–—-]\s*los bancos/.test(s) ||
    !/santo domingo/.test(s) || !/colaps(?:o|a|o total)/.test(s))return null;
 // Article publication/update date, never the current date in a site masthead.
 const stamp=s.match(/12(?: de)? (?:octubre(?: de)?|oct) 2026\s*(?:[-–—•]|&bull;)?\s*(\d{2}):(\d{2})/);
 if(!stamp)return null;
 const publishedAt=`2026-10-12T${stamp[1]}:${stamp[2]}:00-05:00`;
 const publication=Date.parse(publishedAt);
 if(!Number.isFinite(publication)||t<publication||t>=MERCEDES_EXPIRES)return null;
 return {id:"mercedes-bancos-colapso-20261012",kind:"colapso_reportado",
   title:"🚧 LAS MERCEDES–LOS BANCOS · COLAPSO REPORTADO",
   location:"Vía Las Mercedes–Los Bancos, Santo Domingo de los Tsáchilas",
   status:"colapso reportado el 12/10; continuidad y rehabilitación posteriores sin verificar",
   description:"La publicación del 12 de octubre reporta un colapso en la vía Las Mercedes–Los Bancos asociado a las lluvias. Confirmar el estado con las autoridades de tránsito antes de viajar.",
   source,publishedAt:new Date(publication).toISOString(),
   certainty:"Fuente periodística fechada consultada; no certifica cierre activo ni rehabilitación en tiempo real.",
   expiresAt:new Date(MERCEDES_EXPIRES).toISOString()};
}
function incident(entry,now){
 const prefecturaExtension=entry.id==="aloag-20261013-km88-91" &&
   entry.revision==="prefectura-comunicado-prorroga-km91-20261013";
 const prefecturaReopened=entry.id==="aloag-20261013-km88-91" &&
   entry.revision==="prefectura-comunicado-habilitada-km91-20261013";
 const sourceDate=entry.publishedAt?"Fecha de la fuente: "+new Date(entry.publishedAt).toLocaleString("es-EC",{
   timeZone:"America/Guayaquil",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false})+" Ecuador. ":"";
 return {verified:true,category:"otro_incidente",importance:"alta",
  level:prefecturaExtension||prefecturaReopened?"actualizado":"nuevo",
  eventKey:"vial-"+entry.id+(entry.revision?"-"+entry.revision:""),title:entry.title,
  body:prefecturaReopened?
    "ACTUALIZACIÓN VIAL · La Prefectura comunica VÍA HABILITADA y TRABAJOS CULMINADOS en Alóag–Santo Domingo, tramo Unión del Toachi–KFC. Este comunicado sustituye al cierre anterior. Imagen institucional recibida el 13/10; sin hora de publicación visible. Consulta la novedad en Situación.":
    prefecturaExtension?
    "Prefectura: se extiende el cierre del tramo Unión del Toachi–KFC, km 91 de la vía Alóag–Santo Domingo, hasta nuevo aviso. Trabajos de excavación para instalar una alcantarilla bajo la tubería matriz de agua potable. Imagen institucional recibida el 13/10; sin hora de publicación visible. Consulta el texto íntegro en Situación.":
    (sourceDate+"Estado: "+entry.status+". "+entry.certainty+" "+entry.description).slice(0,350),
  location:entry.location,source:entry.source,observedAt:now.toISOString(),
  recommendation:entry.threatType?territorialRecommendation(entry.threatType):
    entry.kind==="ruta_alterna_anunciada"?"MIT señala esta alternativa; circula con precaución y atiende las restricciones de tránsito.":entry.kind==="reporte_publicado"?"Abre la publicación original y confirma los detalles y el estado actual con la entidad competente.":entry.kind==="reapertura_reportada"?
    "La fuente informa habilitación; confirma restricciones y condiciones actuales con tránsito antes de viajar.":
    entry.kind==="paso_controlado"?"Respeta el paso controlado y las restricciones informadas por tránsito.":
    entry.id==="aloag-20261013-km88-91"?
    "No ingreses al tramo Unión del Toachi–KFC mientras rija la restricción. No presupongas reapertura a las 18:00; comprueba el aviso de la Prefectura y planifica rutas seguras.":entry.kind==="programado"?
    "Planifica rutas alternativas y confirma el estado con la Prefectura antes de viajar.":
    entry.kind==="colapso_reportado"||entry.id.startsWith("mercedes-")?
    "No asumas que Las Mercedes–Los Bancos está habilitada como alternativa. Confirma rutas y estado con tránsito antes de viajar.":
    entry.id.startsWith("territorial-")?"Consulta la fuente original, evita el sector afectado y sigue las indicaciones de los organismos competentes.":
    "Evita el área del socavón y confirma la rehabilitación con la entidad municipal."};
}
export async function checkRoadReports(env,{now=new Date(),fetcher=fetch,publish}={}){
 if(typeof publish!=="function")throw Error("Publicador vial no configurado");
 const feeds=[ALOAG,AV,MUNICIPAL,MERCEDES_URL,MERCEDES_PRIMICIAS,MERCEDES_DIARIO];
 const [values,discovery,news,previous]=await Promise.all([
  Promise.allSettled(feeds.map(url=>read(url,fetcher))),
  discoverRoadReports({now,fetcher}),discoverNewsReports({now,fetcher}),env.ALERTS.get("road:latest","json")
 ]);
 const errors=[],reports=[];
 if(values[0].status==="fulfilled"){
  const found=findAloag(values[0].value,now);
  if(found)reports.push(found);
  else errors.push("Prefectura: no se identificó un anuncio vigente");
 }else errors.push("Prefectura: fuente no accesible");
 const media=values[1].status==="fulfilled"?findEsmeraldas(values[1].value,now):null;
 const town=values[2].status==="fulfilled"?findEsmeraldas(values[2].value,now):null;
 if(media)reports.push({...media,certainty:town?
   "Medio local corroborado por publicación municipal replicada; reapertura no verificada.":
   media.certainty});
 else if(now.getTime()<=AV_END)errors.push("Av. Esmeraldas: publicación vial no accesible");
 const mercedes=values.slice(3).map((v,i)=>v.status==="fulfilled"?
   findMercedes(v.value,now,feeds[i+3]):null).filter(Boolean);
 if(mercedes.length)reports.push({...mercedes[0],corroboratingSources:mercedes.slice(1).map(x=>x.source)});
 else if(now.getTime()>=Date.parse("2026-10-12T07:06:00-05:00") && now.getTime()<MERCEDES_EXPIRES)
   errors.push("Las Mercedes–Los Bancos: publicación fechada no revalidada en vivo");
 const combined=mergeLatestRoadReports([documentedRoadReports(now),
  reports.map(x=>({...x,basis:"fuente consultada automáticamente"})),
  previous?.reports||[],news.reports,discovery.reports].map(l=>withoutPress(l,now)),now);
 reports.splice(0,reports.length,...withoutPress(combined,now));
 errors.push(...discovery.errors,...news.errors);
 const status={checkedAt:now.toISOString(),reports,errors,
  sourceChecks:feeds.map((url,i)=>({url,available:values[i].status==="fulfilled"}))
    .concat(discovery.sourceChecks,news.sourceChecks||[{url:NEWS_RSS,available:news.available,kind:"RSS público de descubrimiento"}]),
  discovery:{discoveredLinks:discovery.discoveredLinks,parsedReports:discovery.parsedReports,publicHeadlines:news.reports.length},
  delivery:[],note:"Reportes viales y multiamenaza basados en fuentes fechadas. Titulares de prensa no certifican un incidente, condiciones actuales ni niveles instrumentales."};
 // Persistir el resultado una sola vez, al terminar los intentos de entrega.
 for(const entry of reports){
  if(entry.kind==="programado" && (now.getTime()<START-48*3600000 || now.getTime()>END))continue;
  const key="road:notified:"+entry.id;
  try{
   const result=await publish(incident(entry,now));
   status.delivery.push({id:entry.id,revision:entry.revision||null,accepted:result?.delivery?.acceptedByPushService||0,
    failed:result?.delivery?.failed||0,duplicate:result?.duplicate===true});
   if((result?.duplicate||result?.delivery?.acceptedByPushService>0) &&
      !(result?.delivery?.failed>0))
    await env.ALERTS.put(key,now.toISOString(),{expirationTtl:8*86400});
   else errors.push("Novedad vial sin aceptación Push: "+entry.id);
  }catch(e){errors.push("Error al notificar "+entry.id+": "+String(e).slice(0,75));}
 }
 await env.ALERTS.put("road:latest",JSON.stringify(status),{expirationTtl:8*86400});
 return status;
}
// Respaldo autenticado: un lector programado en GitHub utiliza el MISMO parser
// de fuentes públicas cuando los portales bloquean la dirección IP de Cloudflare.
export async function acceptDiscoveredRoadReports(env,input,{now=new Date(),publish}={}){
 if(!Array.isArray(input?.reports)||input.reports.length>6)throw Error("Lote de publicaciones inválido");
 const phases=["cierre_reportado","reapertura_reportada","paso_controlado","reporte_publicado"];
 for(const r of input.reports){
  const t=Date.parse(r?.publishedAt);
  if(!r||!allowedRoadURL(r.source)||!phases.includes(r.phase)||r.kind!==r.phase||
   r.phase==="reapertura_reportada"&&new URL(r.source).hostname!=="gptsachila.gob.ec"||
   !/^(?:aloag-20261013-km88-91|esmeraldas-socavon-20261009|mercedes-bancos-colapso-20261012|territorial-[A-Za-z0-9-]{1,65})$/.test(r.id)||
   (r.threatType!=null && (!TERRITORIAL_TYPES.includes(r.threatType) ||
      classifyTerritorialThreat(r.title)?.type!==r.threatType))||
   !Number.isFinite(t)||t>now.getTime()||now.getTime()-t>72*3600000||r.revision!==`${r.phase}-${t}`||
   ["title","description","location","status","certainty","basis"].some(k=>typeof r[k]!=="string"||!r[k].trim()||r[k].length>(k==="description"?450:250)))throw Error("Publicación sin procedencia o fecha válida");
 }
 const old=await env.ALERTS.get("road:latest","json");
 const accepted=withoutPress(input.reports,now);
 const reports=withoutPress(mergeLatestRoadReports([documentedRoadReports(now),old?.reports||[],accepted].map(l=>withoutPress(l,now)),now),now);
 const delivery=[],errors=[...(old?.errors||[])];
 const status={...old,checkedAt:now.toISOString(),reports,delivery,
  discovery:{reader:"GitHub · respaldo de lectura pública",discoveredLinks:input.discoveredLinks||0,parsedReports:input.reports.length},
  externalReadAt:now.toISOString(),errors,sourceChecks:old?.sourceChecks||[]};
 for(const entry of accepted){
  const latest=reports.find(r=>r.id===entry.id);
  if(latest?.revision!==entry.revision)continue;
  try{const result=await publish(incident(entry,now));
   delivery.push({id:entry.id,revision:entry.revision,accepted:result?.delivery?.acceptedByPushService||0,
    failed:result?.delivery?.failed||0,duplicate:result?.duplicate===true});
  }catch(e){errors.push("Error al publicar actualización: "+entry.id);}
 }
 await env.ALERTS.put("road:latest",JSON.stringify(status),{expirationTtl:8*86400});
 return status;
}
export function roadSituation(value,now=new Date()){
 if(!value || !Number.isFinite(Date.parse(value.checkedAt))||
   now.getTime()-Date.parse(value.checkedAt)>100*60000 ||
   !Array.isArray(value.reports) || !withoutPress(value.reports,now).length)return null;
 const parts=withoutPress(value.reports,now).map(r=>r.title+"; "+r.status+
  "; "+r.location+". Fuente: "+r.source);
 const text=parts.join(" | ");
 return text.length>550?text.slice(0,547)+"...":text;
}

