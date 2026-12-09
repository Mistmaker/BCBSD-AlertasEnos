// Actualizaciones por ESTACIÓN. No cambian los umbrales de intensidad.
export const RAIN_UPDATE_RULES=Object.freeze({increaseMm:2,refreshMinutes:15,refreshChangeMm:1});
export const rainNoticeSnapshot=(x,r)=>({cycle:r.cycle,observedAt:x.when.toISOString(),mm:x.mm,rainRate:x.rainRate});
export function confirmRainNotice(r,snapshot,rank){
 r.lastRainNotice={...snapshot,rank};r.notifiedRank=Math.max(r.notifiedRank||0,rank);
 delete r.pendingRainUpdate;
}
export function nextRainUpdate(r,x,rank,build){
 // Los cambios de magnitud dentro de la misma categoría (aunque aumenten
 // 2 mm/h), los descensos y los refrescos de 15 min son solo datos en pantalla.
 // Una alerta se permite únicamente si se supera el rango máximo notificado.
 if(!rank||rank<=Math.max(r.notifiedRank||0,r.lastRainNotice?.rank||0)){
  delete r.pendingRainUpdate;
  return null;
 }
 const stamp=x.when.toISOString();
 const old=r.lastRainNotice?.cycle===r.cycle?r.lastRainNotice:null;
 if(old&&stamp<=old.observedAt)return null;
 const pending=r.pendingRainUpdate;
 if(pending&&pending.rank===rank&&pending.snapshot?.cycle===r.cycle)
  return {rank:pending.rank,record:r,alert:pending.alert,rainNotice:pending.snapshot};
 const alert=build();
 alert.eventKey+='-ascenso-'+x.when.getTime();
 alert.title=alert.title.replace(' LLUVIA ',' ASCENSO LLUVIA ');
 alert.body='Ascenso a un umbral superior de lluvia. '+alert.body;
 const snapshot=rainNoticeSnapshot(x,r);
 r.pendingRainUpdate={rank,alert,snapshot};
 return {rank,record:r,alert,rainNotice:snapshot};
}
