// Gráfico hidrológico de alto nivel, al pie del dashboard meteorológico.
// No calcula pronósticos ni consulta modelos externos: consume el mismo reporte INAMHI.
import {getHydroReport} from '/hydro-report-client.js';
import {summarizeHydroDashboard} from '/hydro-dashboard-model.js';

const el=id=>document.getElementById(id);
const ring=el('hydroDashRing'),center=el('hydroDashCount'),categories=el('hydroDashLevels');
const banner=el('hydroDashAge'),meta=el('hydroDashMeta');
const note='Clasificación operativa de pronósticos; no equivale a niveles observados ni a una alerta oficial SNGR.';
const labelTime=value=>{
 const date=new Date(value);
 return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('es-EC',{
  timeZone:'America/Guayaquil',day:'2-digit',month:'2-digit',
  hour:'2-digit',minute:'2-digit',hourCycle:'h23'
 }).format(date):'hora no disponible';
};
function reset(message){
 if(!ring||!categories||!center||!banner||!meta)return;
 ring.style.background='conic-gradient(#354763 0deg 360deg)';
 ring.setAttribute('aria-label','Gráfico hidrológico sin datos verificables');
 center.textContent='—';
 el('hydroDashDenominator').textContent='sectores con datos';
 categories.replaceChildren();
 banner.textContent='SIN DATOS';
 banner.dataset.stale='true';
 meta.textContent=message+' '+note;
}
function draw(data){
 const report=data.report,summary=summarizeHydroDashboard(report);
 if(!summary||summary.assessed===0){
  reset('No existe cobertura suficiente del reporte provincial para elaborar este gráfico.');
  return;
 }
 const {total,assessed,levels}=summary;
 const stale=Boolean(data.stale)||!Number.isFinite(Date.parse(report.checkedAt));
 const parts=[];let position=0;
 for(const level of levels){
  if(!level.count)continue;
  const end=position+360*level.count/total;
  parts.push(level.color+' '+position.toFixed(3)+'deg '+end.toFixed(3)+'deg');
  position=end;
 }
 ring.style.background='conic-gradient('+parts.join(',')+')';
 ring.setAttribute('aria-label',levels.map(l=>l.name+': '+l.count+' sectores').join('; '));
 center.textContent=String(assessed);
 el('hydroDashDenominator').textContent='de '+total+' sectores con datos';
 categories.replaceChildren();
 for(const level of levels){
  if(level.code==='sin-datos'&&!level.count)continue;
  const item=document.createElement('div');item.className='hydro-dash-level';
  const name=document.createElement('span');name.className='hydro-dash-level-name';
  const dot=document.createElement('span');dot.className='hydro-dash-dot';dot.style.background=level.color;
  const title=document.createElement('strong');title.textContent=level.name;
  name.append(dot,title);
  const count=document.createElement('span');count.className='hydro-dash-value';
  count.textContent=level.count+' '+(level.count===1?'sector':'sectores');
  const percent=document.createElement('span');percent.className='hydro-dash-percent';
  percent.textContent=level.percent+'%';percent.style.color=level.color;
  const track=document.createElement('div');track.className='hydro-dash-track';
  const progress=document.createElement('span');progress.className='hydro-dash-progress';
  progress.style.background=level.color;
  progress.style.width=(100*level.count/total).toFixed(2)+'%';
  track.append(progress);item.append(name,count,percent,track);
  categories.append(item);
 }
 banner.textContent=(stale?'DATOS ANTERIORES · ':'CORTE · ')+labelTime(report.checkedAt);
 banner.dataset.stale=String(stale);
 const forecast=report.runDate?'Pronóstico: '+report.runDate+'. ':'';
 meta.textContent=forecast+assessed+' de '+total+' sectores evaluados. '+
  (summary.unassessed?summary.unassessed+' sectores sin cobertura suficiente. ':'')+note+
  (stale?' Consulte la fecha antes de tomar decisiones.':'');
 document.dispatchEvent(new CustomEvent('hydro-report-updated',{detail:data}));
}
async function load(options={}){
 if(!ring)return;
 try{draw(await getHydroReport(options));}
 catch{reset('No fue posible consultar el reporte provincial del INAMHI.');}
}
if(ring){
 void load({force:true});
 // Misma fuente del reporte provincial; sin cálculos paralelos ni consultas a Hydroviewer.
 // Solo cuando la pantalla está visible para reducir peticiones al Worker.
 const refreshVisible=()=>{if(!document.hidden)void load({force:true});};
 window.setInterval(refreshVisible,300000);
 document.addEventListener('visibilitychange',refreshVisible);
 window.addEventListener('focus',refreshVisible);
 el('hydroDashMore')?.addEventListener('click',()=>{
  const details=el('hydroSituationReport');
  if(!details)return;
  details.open=true;
  details.scrollIntoView({behavior:'smooth',block:'start'});
 });
 for(const id of ['dashReload','refreshCantonal']){
  el(id)?.addEventListener('click',()=>{void load({force:true});});
 }
}
