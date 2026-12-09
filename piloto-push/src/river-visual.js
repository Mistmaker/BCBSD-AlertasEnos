import {RIVER_RULES,riverRank} from './river-notices.js';
// Sólo lee el estado ya persistido por la vigilancia. Nunca consulta sensores,
// escribe KV, genera alertas ni expone registros de entregas o datos personales.
export async function riverVisual(env,now=new Date()){
 const state=await env.ALERTS.get('native:state','json');
 const checked=await env.ALERTS.get('native:last-monitor','json');
 return {ok:true,checkedAt:checked?.consultedAt||null,readOnly:true,rules:{noticeMeters:RIVER_RULES.noticeMeters,warningMeters:RIVER_RULES.warningMeters,redMeters:RIVER_RULES.redMeters,alertMeters:RIVER_RULES.alertMeters,silenceMinutes:RIVER_RULES.silenceMinutes},
  stations:['101','102'].map((id,i)=>{
   const r=state?.sat?.[id],stamp=typeof r?.lastObserved==='string'?Date.parse(r.lastObserved):NaN;
   const age=now.getTime()-stamp,valid=typeof r?.lastLevel==='number'&&Number.isFinite(r.lastLevel)&&r.lastLevel>=0&&r.lastLevel<=30;
   const fresh=valid&&Number.isFinite(age)&&age>=-5*60000&&age<RIVER_RULES.silenceMinutes*60000;
   return {id:'sat-'+id,name:'SAT '+(i+2),levelMeters:fresh?r.lastLevel:null,observedAt:Number.isFinite(stamp)?new Date(stamp).toISOString():null,
    stale:!fresh,band:fresh?riverRank(r.lastLevel):null};
  })};
}
