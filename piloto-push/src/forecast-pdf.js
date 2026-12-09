// Respaldo documental: los pictogramas no se interpretan como observaciones.
import {ecuadorDate} from './inamhi-forecast.js';
export const FORECAST_PDF='https://www.inamhi.gob.ec/pronostico/PronosticoEcuador.pdf';
export async function existingPDFNotice(env,now){
 const eventKey='pronostico-pdf-inamhi-'+ecuadorDate(now);
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(eventKey+'|actualizacion_pronostico'));
 const hash=[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('');
 const saved=await env.ALERTS.get('delivery:document:'+hash,'json');
 const a=saved?.alert;
 if(!a||a.source!==FORECAST_PDF||a.category!=='actualizacion_pronostico'||!Number.isFinite(Date.parse(a.observedAt))||ecuadorDate(new Date(a.observedAt))!==ecuadorDate(now))return null;
 return {...a,verified:true,eventKey};
}
// El PDF oficial del 17-oct-2026 ocupa 8.119.816 bytes; aceptar hasta 12 MB,
// sin admitir archivos excesivos ni deshabilitar la validación de fecha.
const LIMIT=12_000_000;
const months='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
export function forecastPDFDate(text){
 const m=String(text).match(new RegExp('(\\d{1,2})\\s+de\\s+('+months.join('|')+')\\s+de\\s+(\\d{4})','i'));
 if(!m)return null;
 const date=m[3]+'-'+String(months.indexOf(m[2].toLowerCase())+1).padStart(2,'0')+'-'+m[1].padStart(2,'0');
 const parsed=new Date(date+'T00:00:00Z');
 return Number.isFinite(+parsed)&&parsed.toISOString().slice(0,10)===date?date:null;
}
export async function firstPageText(bytes){
 // Cargar PDF.js sólo cuando la API estructurada no ofrece el día vigente.
 const {getDocumentProxy}=await import('unpdf');
 const pdf=await getDocumentProxy(bytes,{isEvalSupported:false,useSystemFonts:false,disableFontFace:true});
 try{
  const page=await pdf.getPage(1);
  const content=await page.getTextContent();
  return content.items.map(item=>item.str||'').join(' ');
 }finally{await pdf.loadingTask.destroy();}
}
export async function readPDF(response){
 if(!response.ok)throw Error('PDF INAMHI HTTP '+response.status);
 if(response.url&&!['www.inamhi.gob.ec','inamhi.gob.ec','alertasecuador.gob.ec','www.alertasecuador.gob.ec'].includes(new URL(response.url).hostname))throw Error('Origen PDF inesperado');
 if(Number(response.headers.get('content-length'))>LIMIT)throw Error('PDF INAMHI demasiado grande');
 const reader=response.body?.getReader();if(!reader)throw Error('PDF sin cuerpo');
 const chunks=[];let length=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;
  length+=value.length;if(length>LIMIT)throw Error('PDF INAMHI demasiado grande');chunks.push(value);
 }}catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}
 const bytes=new Uint8Array(length);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 if(new TextDecoder().decode(bytes.subarray(0,5))!=='%PDF-')throw Error('Documento no es PDF');
 return bytes;
}
export async function officialPDFNotice({now=new Date(),fetcher=fetch,extract=firstPageText}={}){
 const date=ecuadorDate(now);
 const response=await fetcher(FORECAST_PDF+'?revision='+date+'-'+Math.floor(+now/300000),{
  cache:'no-store',headers:{accept:'application/pdf','cache-control':'no-cache'},signal:AbortSignal.timeout(25000)});
 const text=await extract(await readPDF(response));
 if(forecastPDFDate(text)!==date||!/REGI[ÓO]N\s+LITORAL/i.test(text))return null;
 // Misma identidad que el respaldo GitHub: el Worker reutiliza sus recibos.
 return {verified:true,category:'actualizacion_pronostico',importance:'informativa',level:'nuevo',
  eventKey:'pronostico-pdf-inamhi-'+date,title:'🌦️ PRONÓSTICO OFICIAL INAMHI · '+date,
  body:'Ya está disponible el pronóstico oficial del '+date+'. Consulta Santo Domingo en la lámina de la región Litoral. La fecha fue verificada dentro del PDF. Es pronóstico, no lluvia observada.',
  location:'Santo Domingo, Ecuador',source:FORECAST_PDF,observedAt:now.toISOString(),
  recommendation:'Consulta el boletín oficial y el índice UV del día. Para protegerte del sol, busca sombra, utiliza sombrero, ropa que cubra la piel y protector solar. En jornadas con radiación alta, evita exposición prolongada de 10h00 a 15h00. Revisa tu plan familiar y comunitario.'};
}
