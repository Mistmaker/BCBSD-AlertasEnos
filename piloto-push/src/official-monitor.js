// Vigilancia de la fuente CAP registrada por INAMHI ante la OMM.
// Se consulta en el cron de Cloudflare INDEPENDIENTEMENTE de los sensores.
// Advertencias publicadas solo en redes sociales pueden no figurar en CAP.
import {nowcastingNotice,documentedNowcasting} from "./nowcasting-monitor.js";
import {sngrBulletinNotice} from "./sngr-bulletin.js";
const CAP_RSS="https://cap-sources.s3.amazonaws.com/ec-inamhi-es/rss.xml";
const STATUS_KEY="official:cap-last";
const LATEST_KEY="official:latest";
// Recuperación única del aviso 79, contrastado con la publicación INAMHI.
// La recuperación es una referencia verificada, NO una detección automática
// de X. Las advertencias futuras requieren fuentes automáticamente accesibles.
const VERIFIED_RECOVERY=Object.freeze({
  id:"inamhi-79-2026-10-11",
  startsAt:"2026-10-11T15:00:00-05:00",
  expiresAt:"2026-10-14T10:00:00-05:00",
  title:"⚠️ INAMHI · ADVERTENCIA METEOROLÓGICA N.º 79",
  description:"INAMHI prevé incremento de lluvias del 11 al 14 de octubre en el Litoral y cordillera occidental, con especial incidencia en Santo Domingo de los Tsáchilas; se esperan tormentas dispersas y ráfagas de viento. Riesgo de crecidas y movimientos en masa. Es un PRONÓSTICO, no lluvia ni crecida observadas.",
  url:"https://x.com/inamhi_ec/status/2109379233210593446",
  origin:"Publicación oficial INAMHI en X · aviso 79, 11/10/2026",
  scope:"Santo Domingo de los Tsáchilas"
});
// PDF facilitado por BCB-SD; no implica descubrimiento automático en CAP.
const RECOVERY_80=Object.freeze({
 id:"inamhi-80-2026-10-15",issuedAt:"2026-10-15T10:20:00-05:00",number:80,
 startsAt:"2026-10-15T12:00:00-05:00",expiresAt:"2026-10-18T23:00:00-05:00",
 title:"🟠 INAMHI · ADVERTENCIA METEOROLÓGICA N.º 80",
 description:"PRONÓSTICO INAMHI para Santo Domingo: lluvias moderadas a fuertes, tormentas y ráfagas. Vigencia: 15/10/2026 12:00 a 18/10/2026 23:00 (Ecuador). Mayor intensidad: tarde del 15–madrugada del 16 y tarde del 17–madrugada del 18. Riesgo de crecidas y deslizamientos; no son mediciones actuales.",
 url:"https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev/boletines/inamhi-advertencia-80-20261015.pdf",
 origin:"INAMHI · PDF aportado a BCB-SD · emisión 15/10/2026 10:20",scope:"Santo Domingo de los Tsáchilas"
});
export function verifiedRecovery(now=new Date()) {
 const record=now.getTime()>=Date.parse(RECOVERY_80.issuedAt)?RECOVERY_80:VERIFIED_RECOVERY;
 if(now.getTime()<Date.parse(record.issuedAt||record.startsAt)||now.getTime()>=Date.parse(record.expiresAt))return null;
 return {...record,provenance:record===RECOVERY_80?
  "Incorporación documental del PDF INAMHI facilitado por BCB-SD; no implica detección automática en CAP.":
  "Recuperación documentada de un aviso oficial ya difundido; no implica lectura automática de X."};
}
function incidentForNotice(note,now) {
  return {verified:true,category:"alerta_oficial",importance:"alta",level:"nuevo",
    eventKey:note.id,title:note.title,body:note.description.slice(0,350),
    location:note.scope,source:note.origin+" · "+note.url,
    observedAt:now.toISOString(),
    recommendation:"Mantener vigilancia de cauces y laderas de sectores expuestos; consultar las advertencias oficiales y comunicar cambios por los canales de emergencia."};
}

const xmlValue=(text,name)=>{
  const hit=String(text||"").match(new RegExp("<(?:[A-Za-z0-9_-]+:)?"+name+"(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_-]+:)?"+name+">","i"));
  return hit?.[1]?.replace(/^<!\[CDATA\[/,"").replace(/\]\]>$/,"")
    .replace(/<[^>]+>/g," ").replace(/&amp;/g,"&").replace(/&lt;/g,"<")
    .replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'")
    .replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n)))
    .replace(/\s+/g," ").trim()||"";
};
const chunk=(s,tag)=>[...String(s||"").matchAll(new RegExp("<(?:[A-Za-z0-9_-]+:)?"+tag+"(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_-]+:)?"+tag+">","gi"))].map(x=>x[1]);
const normalized=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const safe=(s,n=150)=>String(s||"").replace(/\s+/g," ").trim().slice(0,n);
// Recorte en límite de palabra con "…" (evita textos como "con ma").
const clip=(s,n)=>{const t=safe(s,1000);if(t.length<=n)return t;const c=t.slice(0,n-1);const i=c.lastIndexOf(" ");return (i>n*0.6?c.slice(0,i):c).replace(/[\s,;:.]+$/,"")+"…";};
const date=s=>{const t=Date.parse(s);return Number.isFinite(t)?t:null;};
const allowedCapLink=url=>/^https:\/\/cap-sources\.s3\.amazonaws\.com\/ec-inamhi-es\/[A-Za-z0-9_./%~-]+(?:\?[^\s]*)?$/.test(url) &&
  !url.includes("..") && url.length<800;
async function readText(url,fetcher){
  const res=await fetcher(url,{headers:{accept:"application/xml, application/rss+xml, text/xml"},
    signal:AbortSignal.timeout(12000),cache:"no-store"});
  if(!res.ok)throw Error("HTTP "+res.status);
  const body=await res.text();
  if(body.length>1200000)throw Error("Respuesta CAP excesiva");
  return body;
}
export function selectCapBulletins(rss){
  const out=[];
  for(const item of chunk(rss,"item").slice(0,32)){
    const link=xmlValue(item,"link");
    if(allowedCapLink(link)&&!out.includes(link))out.push(link);
  }
  return out.slice(0,20);
}
export function analyzeCap(xml,now=new Date(),url=CAP_RSS){
  const created=now.getTime();
  if(!xml.includes("urn:oasis:names:tc:emergency:cap:1.2") && !/<(?:\w+:)?alert\b/.test(xml))return [];
  const sent=date(xmlValue(xml,"sent")),expires=date(xmlValue(xml,"expires"));
  if(sent===null||expires===null||sent>created+300000||expires<=created ||
     created-sent>48*3600*1000)return [];
  if(xmlValue(xml,"status").toLowerCase()!=="actual")return [];
  const msgType=xmlValue(xml,"msgType");
  if(!["Alert","Update"].includes(msgType))return [];
  const identifier=xmlValue(xml,"identifier");
  if(!identifier||identifier.length>180)return [];
  const results=[];
  for(const info of chunk(xml,"info")){
    if(!normalized(xmlValue(info,"language")).startsWith("es"))continue;
    const headline=xmlValue(info,"headline");
    const description=xmlValue(info,"description");
    const instruction=xmlValue(info,"instruction");
    const zones=chunk(info,"area").map(x=>xmlValue(x,"areaDesc")).filter(Boolean);
    const local=zones.some(x=>normalized(x).includes("santo domingo"));
    const nationwide=zones.some(x=>["ecuador","todo el pais","nacional","region litoral","litoral"]
      .includes(normalized(x)));
    const regional=nationwide && normalized(headline+" "+description+" "+instruction)
      .includes("santo domingo");
    if(!local&&!regional)continue;
    const end=date(xmlValue(info,"expires"))??expires;
    if(end<=created)continue;
    const key="inamhi-cap-"+identifier.replace(/[^A-Za-z0-9_-]/g,"-").slice(0,85)+
      "-"+String(sent);
    const title=safe("⚠️ INAMHI · ADVERTENCIA OFICIAL "+(headline||"meteorológica"),150);
    const body=safe((regional&&!local?"Cobertura regional; confirmar afectación local. ":"")+
      clip(description||headline,185)+" Vigente hasta: "+new Date(end).toLocaleString("es-EC",{
        timeZone:"America/Guayaquil",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"
      })+" (Ecuador). Pronóstico: no confirma lluvia ni crecida observada.",350);
    const notice={id:key,startsAt:new Date(sent).toISOString(),
      expiresAt:new Date(end).toISOString(),title,
      description:body,url,origin:"INAMHI CAP (OMM)",
      scope:"Santo Domingo de los Tsáchilas",
      provenance:"Registro CAP INAMHI verificado automáticamente"};
    results.push({incident:incidentForNotice(notice,now),notice});
    break; // una notificación por documento CAP, no por cada polígono o zona
  }
  return results;
}
export async function checkOfficialWarnings(env,{now=new Date(),fetcher=fetch,publish,extractBulletin}={}){
  if(typeof publish!=="function")throw Error("Publicador oficial no configurado");
  const summary={checkedAt:now.toISOString(),channel:"INAMHI CAP + recuperación documentada",
    sources:0,candidates:0,accepted:0,duplicates:0,errors:[],
    coverage:"CAP no cubre necesariamente publicaciones difundidas solo por redes sociales o PDF"};
  const found=[];
  // Consultar CAP cada cron, independientemente de sensores y SAT.
  try {
    const rss=await readText(CAP_RSS,fetcher);
    const links=selectCapBulletins(rss);
    summary.sources=links.length;
    if(!links.length)summary.errors.push("CAP sin documentos accesibles; no equivale a ausencia de advertencias");
    const settled=await Promise.allSettled(links.map(url=>readText(url,fetcher)));
    for(let i=0;i<settled.length;i++){
      const result=settled[i];
      if(result.status!=="fulfilled"){
        summary.errors.push("Documento CAP "+(i+1)+" no disponible");continue;
      }
      found.push(...analyzeCap(result.value,now,links[i]));
    }
  }catch(error){
    summary.errors.push("CAP no disponible: "+String(error).slice(0,125));
  }
  // Avisos a corto plazo (nowcasting): no figuran en CAP. Se leen del PDF fijo
  // del INAMHI y, si aún no se actualiza, de la incorporación documental.
  try{
    const acp=await nowcastingNotice({now,fetcher});
    summary.nowcasting=acp?{number:acp.number,expiresAt:acp.expiresAt}:"sin aviso vigente para Santo Domingo";
    if(acp)found.push({incident:incidentForNotice(acp,now),notice:acp});
  }catch(error){summary.nowcasting="PDF de avisos a corto plazo no disponible";}
  // Boletín numerado (advertencias N.º 80, 81…) publicado como PDF en Alertas Ecuador.
  try{
    const diag={};
    const b=await sngrBulletinNotice({now,fetcher,diag,...(extractBulletin?{extract:extractBulletin}:{})});
    summary.bulletin=b?{number:b.number,status:b.status,startsAt:b.startsAt,expiresAt:b.expiresAt}:{result:"sin advertencia vigente para Santo Domingo",...diag};
    if(b&&!found.some(x=>x.notice.id===b.id))found.push({incident:incidentForNotice(b,now),notice:b});
  }catch(error){summary.bulletin={result:"PDF del boletín (Alertas Ecuador) no disponible",error:String(error?.message||error).slice(0,120)};}
  // CAP y el boletín numerado describen el mismo episodio cuando terminan a la
  // misma hora (±3 h): se conserva el boletín (lleva el N.º) y se omite el CAP.
  const numbered=found.find(x=>/^inamhi-boletin-\d+$/.test(x.notice.id));
  if(numbered){
    const end=Date.parse(numbered.notice.expiresAt);
    for(let i=found.length-1;i>=0;i--){const n=found[i].notice;
      if(n!==numbered.notice&&/^inamhi-cap-/.test(n.id)&&Math.abs(Date.parse(n.expiresAt)-end)<=3*3600000)found.splice(i,1);}
  }
  const documented=documentedNowcasting(now);
  if(documented&&!found.some(x=>x.notice.id===documented.id))
    found.push({incident:incidentForNotice(documented,now),notice:documented});
  // CAP y la recuperación documental pueden describir la misma advertencia 79.
  // Priorizar CAP, sin publicar dos veces el mismo episodio meteorológico.
  const recovery=verifiedRecovery(now);
  const recoveryNumber=recovery?.number||79;
  const matchesRecovery=({notice})=>recovery && (
    new RegExp("(?:advertencia|boletin|aviso)[^0-9]{0,24}(?:no?\\.?\\s*|#)?"+recoveryNumber+"\\b").test(
      normalized(notice.title+" "+notice.description)
    ) || normalized(notice.id).includes("inamhi-"+recoveryNumber+"-")
  );
  if(recovery && !found.some(matchesRecovery))
    found.push({incident:incidentForNotice(recovery,now),notice:recovery});
  // CAP y recuperación comparten entrega por dispositivo para el mismo aviso.
  for(const item of found)if(matchesRecovery(item))item.incident.eventKey=recovery.id;
  const noteIdDifferent=(a,b)=>a.id!==b.id;
  const seen=new Set();
  const current=await env.ALERTS.get(LATEST_KEY,"json");
  let latest=current && Date.parse(current.expiresAt)>now.getTime()?current:null;
  if(numbered&&latest&&/^inamhi-cap-/.test(latest.id)&&
     Math.abs(Date.parse(latest.expiresAt)-Date.parse(numbered.notice.expiresAt))<=3*3600000)latest=numbered.notice;
  // Conservar la entrega de un documento vigente ya contrastado si CAP deja
  // de listar ese archivo. La fecha de vencimiento continúa siendo obligatoria.
  if(latest && !found.some(x=>x.notice.id===latest.id ||
      (matchesRecovery(x) && matchesRecovery({notice:latest})))){
    const incident=incidentForNotice(latest,now);
    if(matchesRecovery({notice:latest}))incident.eventKey=recovery.id;
    found.push({incident,notice:latest});
  }
  for(const {incident,notice} of found){
    if(seen.has(incident.eventKey))continue;
    seen.add(incident.eventKey);
    summary.candidates++;
    if(!latest || Date.parse(notice.startsAt)>Date.parse(latest.startsAt))
      latest=notice;
    const dedupeKey="official:sent:"+incident.eventKey;
    // Siempre revisar destinatarios: official:sent es un registro histórico,
    // no prueba que todos los teléfonos actuales hayan aceptado el mensaje.
    try{
      const receipt=await publish(incident);
      if(receipt?.delivery?.failed>0)
        summary.errors.push("Entregas Push pendientes: "+receipt.delivery.failed);
      if(receipt?.duplicate||receipt?.delivery?.acceptedByPushService>0){
        if(receipt?.duplicate)summary.duplicates++;
        else summary.accepted+=receipt.delivery.acceptedByPushService;
        // Persistir antirrepetición hasta después del vencimiento oficial.
        const lifetime=Math.max(600,Math.ceil((Date.parse(notice.expiresAt)-
          now.getTime())/1000)+86400);
        await env.ALERTS.put(dedupeKey,"1",{expirationTtl:lifetime});
        // Si CAP ya entregó el #79, su recuperación documental debe quedar
        // antirrepetida aunque CAP deje de responder en el próximo ciclo.
        if(recovery && matchesRecovery({notice}) && noteIdDifferent(notice,recovery) &&
           dedupeKey!=="official:sent:"+recovery.id){
          await env.ALERTS.put("official:sent:"+recovery.id,"1",{expirationTtl:lifetime});
        }
      }else if(receipt?.delivery?.alreadyAccepted>0 && !receipt?.delivery?.failed){
        summary.duplicates++;
      }else summary.errors.push("Push no aceptado: "+incident.eventKey.slice(0,90));
    }catch(error){
      summary.errors.push("Error al publicar aviso "+incident.eventKey.slice(0,70)+": "+
        String(error).slice(0,100));
    }
  }
  if(latest)await env.ALERTS.put(LATEST_KEY,JSON.stringify(latest),{
    expirationTtl:Math.max(60,Math.ceil((Date.parse(latest.expiresAt)-now.getTime())/1000)+86400)
  });
  else await env.ALERTS.delete(LATEST_KEY);
  await env.ALERTS.put(STATUS_KEY,JSON.stringify(summary));
  return summary;
}

