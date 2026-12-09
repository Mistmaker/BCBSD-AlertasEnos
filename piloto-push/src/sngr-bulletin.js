// Boletín meteorológico INAMHI difundido por la SNGR en un PDF de dirección fija
// (alertasecuador.gob.ec). Las advertencias numeradas (N.º 80, 81…) pueden no
// figurar en CAP. Se lee en cada corte oficial (cada 5 min) y solo se publica si
// el estatus es ADVERTENCIA/ALERTA/DESARROLLO, la vigencia está activa y el texto
// incluye Santo Domingo. Es un pronóstico: no confirma lluvia ni crecida observada.
import {firstPageText,readPDF} from './forecast-pdf.js';
export const SNGR_BULLETIN_PDF='https://alertasecuador.gob.ec/infografias/pronostico/pronostico.pdf';
const MONTHS='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const fold=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const two=n=>String(n).padStart(2,'0');
const at=(y,mo,d,h,m)=>Date.parse(`${y}-${two(mo)}-${two(d)}T${two(h)}:${two(m)}:00-05:00`);
const clock=t=>new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t));
export function parseSngrBulletin(text,now=new Date()){
 const t=String(text||'').replace(/\s+/g,' ');
 const num=t.match(/Bolet[ií]n\s+Meteorol[oó]gico\s+N(?:ro|º|°|o)?\.?\s*(\d{1,4})/i);
 const status=t.match(/Estatus\s*:\s*([A-ZÁÉÍÓÚÑ]+)/i);
 const v=t.match(/Vigencia\s*:\s*desde\s*(?:las\s*)?(\d{1,2})\s*H\s*(\d{2})\s*del\s*(\d{1,2})(?:\s*de\s*([a-záéíóú]+))?\s*hasta\s*(?:las\s*)?(\d{1,2})\s*H\s*(\d{2})\s*del\s*(\d{1,2})\s*de\s*([a-záéíóú]+)\s*de\s*(\d{4})/i);
 if(!num||!status||!v||!/santo\s+domingo/i.test(t))return null;
 const st=fold(status[1]).toUpperCase();
 if(!/^(ADVERTENCIA|ALERTA|DESARROLLO)$/.test(st))return null;
 const endMonth=MONTHS.indexOf(fold(v[8]))+1,year=Number(v[9]);if(endMonth<1)return null;
 let startMonth=v[4]?MONTHS.indexOf(fold(v[4]))+1:endMonth,startYear=year;
 if(startMonth<1)return null;
 if(!v[4]&&Number(v[3])>Number(v[7])){startMonth=endMonth===1?12:endMonth-1;if(endMonth===1)startYear--;}
 const start=at(startYear,startMonth,Number(v[3]),Number(v[1]),Number(v[2])),end=at(year,endMonth,Number(v[7]),Number(v[5]),Number(v[6]));
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>8*86400000)return null;
 if(end<=now.getTime()||start-now.getTime()>48*3600000)return null;
 const number=Number(num[1]);
 const level=(t.match(/NIVEL\s+AMENAZA\s*:\s*([A-ZÁÉÍÓÚ\s–-]+?)\s+FEN[OÓ]MENO/i)||[])[1];
 const phen=(t.match(/FEN[OÓ]MENO\s*:\s*([A-ZÁÉÍÓÚÑ,\s]+?)\s+DESCRIPCI[OÓ]N/i)||[])[1];
 const litoral=(t.match(/Litoral\s+(\d+\s*[–-]\s*\d+)\s+(\d+\s*[–-]\s*\d+)\s+(\d+\s*[–-]\s*\d+)/i));
 const floods=/crecidas?[^.]{0,200}Santo\s+Domingo/i.test(t);
 const parts=['INAMHI prevé '+(phen?phen.toLowerCase().replace(/\s+/g,' ').trim():'lluvias y tormentas')+' con Santo Domingo entre las zonas de mayor intensidad'];
 if(level)parts.push('nivel de amenaza '+level.replace(/\s+/g,' ').trim().toLowerCase());
 if(floods)parts.push('riesgo de crecidas de cuerpos de agua');
 if(litoral)parts.push('Litoral hasta '+litoral[3].replace(/\s+/g,'')+' mm/24 h en nivel muy alto');
 const description=(parts.join('; ')+'. Vigencia: '+clock(start)+' a '+clock(end)+' (Ecuador). Pronóstico: no confirma lluvia ni crecida observada.').slice(0,350);
 return {id:'inamhi-boletin-'+number,number,status:st,startsAt:new Date(start).toISOString(),expiresAt:new Date(end).toISOString(),
  title:'🟠 INAMHI · '+(st==='ALERTA'?'ALERTA':'ADVERTENCIA')+' METEOROLÓGICA N.º '+number,description,
  url:SNGR_BULLETIN_PDF,origin:'INAMHI · Boletín meteorológico N.º '+number+' (PDF publicado en Alertas Ecuador · SNGR)',
  scope:'Santo Domingo de los Tsáchilas'};
}
export async function sngrBulletinNotice({now=new Date(),fetcher=fetch,extract=firstPageText,diag=null}={}){
 const response=await fetcher(SNGR_BULLETIN_PDF+'?revision='+Math.floor(+now/300000),{
  cache:'no-store',headers:{accept:'application/pdf','cache-control':'no-cache'},signal:AbortSignal.timeout(25000)});
 if(diag)diag.http=response.status;
 const text=await extract(await readPDF(response));
 if(diag){const t=String(text||'').replace(/\s+/g,' ');diag.number=(t.match(/Nro\.?\s*(\d{1,4})/i)||[])[1]||null;
  diag.vigencia=(t.match(/Vigencia[^]{0,90}/i)||[])[0]||null;diag.chars=t.length;}
 return parseSngrBulletin(text,now);
}
