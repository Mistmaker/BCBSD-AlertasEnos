// Avisos a corto plazo (nowcasting) del INAMHI: NO se publican en el canal CAP.
// El INAMHI los sube a un PDF de dirección fija; se lee en cada corte oficial y
// solo se publica si el número es nuevo, la vigencia está activa y el texto
// incluye Santo Domingo. Pronóstico: no confirma lluvia ni crecida observada.
import {firstPageText,readPDF} from './forecast-pdf.js';
export const NOWCASTING_PDF='https://www.inamhi.gob.ec/pronostico/nowcasting.pdf';
const MONTHS='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const fold=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const two=n=>String(n).padStart(2,'0');
const clock=d=>new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d);
function stamp(h,m,d,mon,y){
 const mi=MONTHS.indexOf(fold(mon));if(mi<0)return null;
 const t=Date.parse(`${y}-${two(mi+1)}-${two(d)}T${two(h)}:${two(m)}:00-05:00`);
 return Number.isFinite(t)?t:null;
}
function noticeFrom({number,start,end,description,url,origin}){
 const day=new Date(start-5*3600000).toISOString().slice(0,10).replace(/-/g,'');
 return {id:'inamhi-acp-'+number+'-'+day,number,startsAt:new Date(start).toISOString(),expiresAt:new Date(end).toISOString(),
  title:'⚠️ INAMHI · AVISO A CORTO PLAZO N.º '+number+' · LLUVIAS Y TORMENTAS',
  description:(description+' Vigencia: '+clock(new Date(start))+' a '+clock(new Date(end))+' (Ecuador). Pronóstico: no confirma lluvia ni crecida observada.').slice(0,350),
  url,origin,scope:'Santo Domingo de los Tsáchilas'};
}
export function parseNowcasting(text,now=new Date()){
 const t=String(text||'').replace(/\s+/g,' ');
 const num=t.match(/AVISO\s+A\s+CORTO\s+PLAZO\s*N\s*[°ºo.]*\s*(\d{1,4})/i);
 const rx=/DESDE\s*(\d{1,2})\s*h\s*(\d{2})\s*(?:del?\s*)?(\d{1,2})\s*(?:de\s*)?([A-Za-zÁÉÍÓÚáéíóú]+)\s*(?:de(?:l)?\s*)?(\d{4})\s*HASTA\s*(\d{1,2})\s*h\s*(\d{2})\s*(?:del?\s*)?(\d{1,2})\s*(?:de\s*)?([A-Za-zÁÉÍÓÚáéíóú]+)\s*(?:de(?:l)?\s*)?(\d{4})/i;
 const v=t.match(rx);
 if(!num||!v||!/santo\s+domingo/i.test(t))return null;
 const start=stamp(v[1],v[2],v[3],v[4],v[5]),end=stamp(v[6],v[7],v[8],v[9],v[10]);
 if(!start||!end||end<=start||end-start>72*3600000)return null;
 if(end<=now.getTime()||start-now.getTime()>24*3600000)return null;
 const floods=/crecida/i.test(t)&&/crecidas?[^.]{0,200}santo\s+domingo/i.test(t);
 const description='INAMHI prevé lluvias y tormentas con Santo Domingo entre las zonas afectadas'+
  (floods?'; riesgo de crecidas de cuerpos de agua':'')+'. Posible acumulación de agua, vías afectadas, descargas eléctricas y ráfagas de viento.';
 return noticeFrom({number:Number(num[1]),start,end,description,url:NOWCASTING_PDF,origin:'INAMHI · Aviso a corto plazo (PDF oficial)'});
}
export async function nowcastingNotice({now=new Date(),fetcher=fetch,extract=firstPageText}={}){
 const response=await fetcher(NOWCASTING_PDF+'?revision='+Math.floor(+now/300000),{
  cache:'no-store',headers:{accept:'application/pdf','cache-control':'no-cache'},signal:AbortSignal.timeout(25000)});
 return parseNowcasting(await extract(await readPDF(response)),now);
}
// Aviso N.º 56 difundido por el INAMHI solo como imágenes (el PDF fijo seguía
// en el N.º 55). Incorporación documental facilitada por BCB-SD el 18/10/2026.
const DOCUMENTED=[{number:56,start:Date.parse('2026-10-18T15:00:00-05:00'),end:Date.parse('2026-10-19T10:00:00-05:00'),
 description:'INAMHI prevé lluvias y tormentas; mayor intensidad en el Litoral, incluido Santo Domingo, con riesgo de crecidas de cuerpos de agua. Acumulación de agua, vías afectadas, descargas eléctricas y ráfagas. Litoral: hasta 42–80 mm/día en nivel muy alto.',
 url:'https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev/boletines/inamhi-aviso-corto-plazo-56-20261018.pdf',
 origin:'INAMHI · Aviso a corto plazo N.º 56 aportado a BCB-SD'}];
export function documentedNowcasting(now=new Date()){
 const d=DOCUMENTED.find(x=>now.getTime()>=x.start-6*3600000&&now.getTime()<x.end);
 return d?{...noticeFrom(d),provenance:'Incorporación documental de la publicación INAMHI; no implica detección automática.'}:null;
}
