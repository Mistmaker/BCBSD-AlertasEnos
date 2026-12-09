// Imagen auténtica del pronóstico de Santo Domingo: captura del mapa INAMHI
// cuando la fecha coincide; en su defecto, recorte del PDF oficial vigente.
// No se infieren condiciones ni se convierten iconos en mediciones.
import {ecuadorDate} from './inamhi-forecast.js';
export const INAMHI_GRAPHIC_SOURCE='https://servicios.inamhi.gob.ec/pronostico/';
export const INAMHI_GRAPHIC_PDF='https://www.inamhi.gob.ec/pronostico/PronosticoEcuador.pdf';
export const MAX_FORECAST_GRAPHIC_BYTES=1_800_000;
const pngSignature=[137,80,78,71,13,10,26,10];
export const forecastGraphicKey=date=>'forecast:graphic:'+date;
export const forecastGraphicMetaKey=date=>'forecast:graphic-meta:'+date;
export function validGraphicDate(date,now=new Date()){
 return typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&
  date===ecuadorDate(now);
}
export function isVerifiedPng(bytes){
 const buf=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes||[]);
 if(buf.length<1000||buf.length>MAX_FORECAST_GRAPHIC_BYTES)return false;
 if(!pngSignature.every((v,i)=>buf[i]===v))return false;
 const view=new DataView(buf.buffer,buf.byteOffset,buf.byteLength);
 const w=view.getUint32(16),h=view.getUint32(20);
 return w>=400&&w<=3200&&h>=100&&h<=1600;
}
export async function saveForecastGraphic(env,{date,source,bytes,now=new Date()}){
 if(!validGraphicDate(date,now)||!['map','pdf'].includes(source)||!isVerifiedPng(bytes))
  return {ok:false,error:'Imagen, fecha u origen del pronóstico no válidos.'};
 const existing=await env.ALERTS.get(forecastGraphicMetaKey(date),'json');
 // La tarjeta vigente del mapa tiene preferencia sobre un PDF válido del mismo día.
 // Una captura previa casi vacía (<15 KB) se reemplaza por una completa.
 if(existing?.source===source&&!(existing.bytes<15000&&bytes.byteLength>existing.bytes))return {ok:true,duplicate:true,meta:existing,notificationSent:false};
 if(existing?.source==='map'&&source==='pdf')
  return {ok:true,duplicate:true,meta:existing,notificationSent:false};
 const meta={date,source,sourceUrl:source==='map'?INAMHI_GRAPHIC_SOURCE:INAMHI_GRAPHIC_PDF,
  generatedAt:now.toISOString(),bytes:bytes.byteLength};
 await env.ALERTS.put(forecastGraphicKey(date),bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),{expirationTtl:3*86400});
 await env.ALERTS.put(forecastGraphicMetaKey(date),JSON.stringify(meta),{expirationTtl:3*86400});
 return {ok:true,stored:true,meta,notificationSent:false};
}
export async function forecastGraphicState(env,{date=ecuadorDate(),now=new Date()}={}){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||
    Math.abs(now.getTime()-Date.parse(date+'T12:00:00-05:00'))>3*86400000)
    return {ok:false,available:false};
 const meta=await env.ALERTS.get(forecastGraphicMetaKey(date),'json');
 return {ok:true,available:meta?.date===date,date,meta:meta?.date===date?meta:null};
}
