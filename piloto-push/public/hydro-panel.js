// Reporte hidrológico provincial en Situación cantonal (etiqueta desplegable). La CSP
// (script-src 'self') bloquea scripts en línea.
(async function(){
 const status=document.getElementById('dashRiverSummary'),box=document.getElementById('dashRiverNames'),source=document.getElementById('dashRiverSource');
 if(!status||!box)return;
 const row=(text,strong)=>{const p=document.createElement('p');p.style.cssText='padding:9px 0;border-bottom:1px solid #365074;line-height:1.5;margin:0';
  if(strong){const b=document.createElement('strong');b.textContent=strong;p.append(b,document.createTextNode(text));}else p.textContent=text;return p;};

 // Repintar el detalle con el mismo objeto recibido por el gráfico, sin otra consulta.
 document.addEventListener('hydro-report-updated',async event=>{
  const data=event.detail,rep=data?.report;
  if(!rep||!Array.isArray(rep.sectors))return;
  const {HYDRO_REPORT_LEVELS,TRENDS,hydroReportSummary,longDate,dayText}=await import('/hydro-report.js');
  box.replaceChildren();
  status.textContent=hydroReportSummary(rep);
  for(const s of [...rep.sectors].sort((a,b)=>b.level-a.level)){
   const level=HYDRO_REPORT_LEVELS[s.level];if(!level)continue;
   box.appendChild(row(' — '+level.name+' · '+(TRENDS[s.trend]||'')+'. '+s.situation+(s.flashFlood?' ⚡ Riesgo de crecida repentina.':''),level.emoji+' '+s.name+' ('+s.rivers.join(', ')+')'));
  }
  for(const o of rep.others||[]){
   const level=HYDRO_REPORT_LEVELS[o.level];if(!level)continue;
   box.appendChild(row(' — '+(o.level>=2?'crecida probable':'posible aumento de caudal')+(o.firstDay?' desde '+dayText(o.firstDay,rep.date):'')+'.',level.emoji+' '+o.label+' ('+o.parish+')'));
  }
  if(source)source.textContent='Fuente: INAMHI Hydroviewer · pronóstico del '+longDate(rep.runDate)+' · actualizado '+new Date(rep.checkedAt).toLocaleString('es-EC',{timeZone:'America/Guayaquil',hourCycle:'h23'})+(data.stale?' · datos anteriores':'')+'. Alertas por inundación, FFGS y lluvia satelital PERSIANN.';
 });
 try{
 const [{HYDRO_REPORT_LEVELS,TRENDS,hydroReportSummary,longDate,dayText},r]=await Promise.all([import('/hydro-report.js'),fetch('/api/inamhi/hydro-report',{cache:'no-store'})]);
 const data=await r.json();
 if(!r.ok||!data.ok||!data.report)throw Error('No disponible');
 const rep=data.report;box.replaceChildren();
 status.textContent=hydroReportSummary(rep);
 for(const s of [...rep.sectors].sort((a,b)=>b.level-a.level)){
  const L=HYDRO_REPORT_LEVELS[s.level];
  box.appendChild(row(' — '+L.name+' · '+TRENDS[s.trend]+'. '+s.situation+(s.flashFlood?' ⚡ Riesgo de crecida repentina.':''),L.emoji+' '+s.name+' ('+s.rivers.join(', ')+')'));
 }
 for(const o of rep.others||[])box.appendChild(row(' — '+(o.level>=2?'crecida probable':'posible aumento de caudal')+(o.firstDay?' desde '+dayText(o.firstDay,rep.date):'')+'.',HYDRO_REPORT_LEVELS[o.level].emoji+' '+o.label+' ('+o.parish+')'));
 source.textContent='Fuente: INAMHI Hydroviewer · pronóstico del '+longDate(rep.runDate)+' · actualizado '+new Date(rep.checkedAt).toLocaleString('es-EC',{timeZone:'America/Guayaquil',hourCycle:'h23'})+(data.stale?' · datos anteriores':'')+'. Alertas por inundación, FFGS y lluvia satelital PERSIANN.';
 }catch{
  try{
   const r=await fetch('/api/inamhi/hydroviewer-alerts',{cache:'no-store'});const data=await r.json();
   if(!r.ok||!data.ok)throw Error('No disponible');
   box.replaceChildren();
   const alerts=Array.isArray(data.alerts)?data.alerts:[];
   for(const a of alerts.slice(0,25)){
    const first=(a.days||[]).find(x=>x.level>=2);
    box.appendChild(row((a.sector?' · '+a.sector:'')+(first?' · día '+first.day:''),(a.level>=10?'🟠 ':'🟡 ')+a.river));
   }
   status.textContent=alerts.length?'Tramos con aumento de caudal previsto: '+alerts.length:'El visor INAMHI no señala aumentos de caudal en los tramos monitoreados.';
  }catch{status.textContent='No fue posible obtener el pronóstico hidrológico del INAMHI en esta consulta.';source.textContent='Fuente: INAMHI Hydroviewer · sin datos actuales disponibles.';}
 }
 })();
