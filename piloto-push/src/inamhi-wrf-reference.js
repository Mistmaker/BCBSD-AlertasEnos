/** WRF INAMHI: pronóstico, nunca observación ni disparador de alertas. */
export const WRF_INAMHI=Object.freeze({
 source:'https://servicios.inamhi.gob.ec/modelacion-numerica/',
 precipitationGraphics:Object.freeze({
  pichincha:'https://www.inamhi.gob.ec/pronostico/animacion_modelo/zar_p_3h.gif',
  guayaquil:'https://www.inamhi.gob.ec/pronostico/animacion_modelo/wrf_gye_p_3d.gif'
 }),
 maxAgeHours:36,
 forecastHorizonHours:72,
 status:'referencia_grafica_no_cuantitativa'
});
/** No extraer milímetros de GIF ni adjudicar una predicción puntual a una estación. */
export function evaluateWrfMetadata({sourceUpdatedAt,checkedAt=new Date()}={}){
 const t=Date.parse(sourceUpdatedAt||'');
 const now=new Date(checkedAt).getTime();
 const fresh=Number.isFinite(t)&&Number.isFinite(now)&&t<=now&&now-t<=WRF_INAMHI.maxAgeHours*3600000;
 return {source:'INAMHI WRF',type:'forecast',fresh,sourceUpdatedAt:fresh?new Date(t).toISOString():null,
  quantifiable:false,mayTriggerAlert:false,observedRain:false,
  reason:fresh?'Referencia gráfica de precipitación pronosticada; no permite obtener milímetros por sector.':'Fecha de actualización ausente o fuera de vigencia; no usar para inferir riesgo.'};
}
