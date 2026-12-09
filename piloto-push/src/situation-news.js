// Diferencia pronósticos oficiales, reportes viales y hechos observados.
export function composeSituationNews({warning=null,roads=[],now=new Date()}={}) {
  const today=now.getTime();
  const hasWarning=warning && typeof warning.title==="string" &&
    typeof warning.expiresAt==="string" &&
    Number.isFinite(Date.parse(warning.expiresAt)) &&
    Date.parse(warning.expiresAt)>today;
  const confirmedRoads=Array.isArray(roads)?roads.filter(r=>
    r&&typeof r.title==="string"&&typeof r.status==="string"
  ).slice(0,5):[];
  const lines=[];
  if(hasWarning){
    const expires=new Intl.DateTimeFormat("es-EC",{
      timeZone:"America/Guayaquil",day:"2-digit",month:"short",
      hour:"2-digit",minute:"2-digit",hour12:false
    }).format(new Date(warning.expiresAt));
    const title=warning.title.replace(/^[^A-Za-zÁÉÍÓÚÑ]*\s*/,"").trim().slice(0,67);
    lines.push((Date.parse(warning.startsAt)>today?"⚠️ ADVERTENCIA OFICIAL EMITIDA · VIGENCIA PRÓXIMA: ":"⚠️ ADVERTENCIA OFICIAL VIGENTE: ")+title+
      ". PRONÓSTICO hasta "+expires+" (Ecuador).");
  }
  const roadItems=confirmedRoads.filter(r=>!r.threatType);
  const hazardItems=confirmedRoads.filter(r=>r.threatType);
  if(roadItems.length){
    const labels=roadItems.map(r=>
      (r.phase==="reporte_publicado"?r.location:r.title.replace(/^[^A-Za-zÁÉÍÓÚÑ]*\s*/,"").split(" · ")[0]).slice(0,31)+" ("+
      (r.phase==="reapertura_reportada"?"habilitación reportada":r.phase==="paso_controlado"?"paso parcial":r.phase==="reporte_publicado"?"nuevo reporte de prensa":r.status.slice(0,39))+")").join("; ");
    lines.push("🚧 REPORTES VIALES: "+labels+
      ". Programado no significa cierre activo. Estados según fuentes fechadas.");
  }
  if(hazardItems.length){
    const labels=hazardItems.map(r=>
      (r.threatLabel||r.threatType).slice(0,27)+" en "+r.location.slice(0,45)+
      " (reporte publicado, por verificar)").join("; ");
    lines.push("🚨 NOVEDADES TERRITORIALES: "+labels+
      ". No son mediciones instrumentales ni confirman afectación actual.");
  }
  if(!lines.length)lines.push("Sin nuevas advertencias ni reportes territoriales o viales vigentes "+
    "en las fuentes consultadas. No implica ausencia de riesgos.");
  // Esta advertencia operativa debe aparecer SIEMPRE, incluso cuando el
  // resumen de 550 caracteres contiene un aviso y dos novedades viales.
  const foot="ℹ️ INCIDENTES TERRITORIALES: no se confirma ni descarta "+
    "la existencia de otras emergencias.";
  let text=lines.join("\n\n");
  if(text.length+foot.length+2>550)
    text=text.slice(0,550-foot.length-5).trimEnd()+"…";
  return text+"\n\n"+foot;
}

