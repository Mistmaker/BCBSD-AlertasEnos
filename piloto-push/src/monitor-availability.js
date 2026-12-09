const STATE='availability:state',STATUS='availability:status';
const RETRY=5*60000;
const STATION_RECOVERY_CHECKS=15;
const FLAP_WINDOW=3*3600000; // estaciones intermitentes: un aviso de corte cada 3 h como máximo
const fmt=s=>new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',dateStyle:'short',timeStyle:'short',hour12:false}).format(new Date(s));
const reasons={consulta_fallida:'La fuente no respondió o no entregó datos utilizables.',
 lectura_antigua:'La última lectura excede el tiempo de vigencia.',
 lectura_invalida:'La fuente no entrega una lectura válida y reciente.',estacion_ausente:'La estación no aparece en la respuesta de la fuente.'};
function notice(s,r,now,recovery){
 const last=r.lastObservedAt;
 const sat=s.kind==='sat'&&Number.isFinite(s.silenceMinutes)&&s.silenceMinutes>0;
 const name=s.name.match(/SAT [23]/)?.[0]||s.name;
 const satLevel=typeof s.level==='number'&&Number.isFinite(s.level)
  ?s.level.toFixed(2).replace('.',',')+' m':'no disponible';
 const satBody=recovery
  ?'Nivel actual: '+satLevel+'. Lectura '+(last?fmt(last):'sin hora válida')+
    ' (hora de Ecuador). Variación no calculable durante la interrupción.'
  :'Sin lecturas nuevas durante al menos '+s.silenceMinutes+
    ' minutos. Nivel actual y variación no disponibles. '+
    (last?'Última lectura: '+fmt(last)+' (hora de Ecuador). ':'')+
    'La ausencia de datos no significa nivel cero ni condiciones seguras.';
 const body=recovery?`Vuelven a estar disponibles datos recientes de ${s.name}, confirmados en dos comprobaciones consecutivas. ${last?'Último dato disponible: '+fmt(last)+' (Ecuador).':''}`:
  `${reasons[s.reason]||reasons.lectura_invalida} ${last?(s.kind==='source'?'Última consulta válida: ':'Última lectura disponible: ')+fmt(last)+' (Ecuador).':'No hay fecha válida de última lectura disponible.'} Confirmado en tres comprobaciones consecutivas. No confirma una avería física del equipo.`;
 return {verified:true,category:recovery?'monitoreo_recuperado':'monitoreo_inactivo',
  importance:recovery?'informativa':'alta',level:recovery?'recuperado':'inactivo',
  eventKey:`disponibilidad-${s.id}-episodio-${r.episode}-${recovery?'recuperado':'inactivo'}`,
  title:sat?(recovery?'✅📡 '+name+' · REPORTA NUEVAMENTE':'⚫📡 '+name+' · SIN DATOS'):
   (recovery?'✅ MONITOREO RESTABLECIDO · ':'⚠️ MONITOREO SIN DATOS RECIENTES · ')+s.name.slice(0,70),
  body:(sat?satBody:body).slice(0,350),location:s.name.slice(0,140),source:s.source,
  observedAt:now.toISOString(),recommendation:recovery?
   'Continuar el seguimiento de las lecturas y verificar que la transmisión siga actualizándose.':
   'Revisar conexión, alimentación y transmisión con el responsable del equipo o la fuente. Mantener vigilancia territorial; un dato ausente o antiguo no equivale a nivel cero ni a ausencia de riesgo.'};
}
export async function checkMonitorAvailability(env,{snapshots,now=new Date(),publish}={}){
 // Caché menor que el ciclo de un minuto, incluida la lectura negativa inicial.
 const raw=await env.ALERTS.get(STATE,{cacheTtl:30});
 let prior;try{prior=typeof raw==='string'?JSON.parse(raw):raw;}catch{prior=null;}
 const records=prior?.records||{},delivery=[],errors=[];
 // Estaciones complementarias retiradas (p. ej. Mindo, Los Bancos): no conservar su estado.
 const current=new Set(snapshots.map(x=>x.id));
 for(const id of Object.keys(records))if(id.startsWith('public-')&&!current.has(id))delete records[id];
 for(const s of snapshots){
  const r=records[s.id]||{state:'desconocido',episode:0,bad:0,good:0};records[s.id]=r;
  const delta=now.getTime()-Date.parse(r.checkedAt);
  if(Number.isFinite(delta)&&delta<60000)continue; // No contar dos solicitudes del mismo minuto.
  if(!Number.isFinite(delta)||delta>5*60000){r.bad=0;r.good=0;}
  r.checkedAt=now.toISOString();r.name=s.name;r.kind=s.kind;r.source=s.source;r.reason=s.ok?null:s.reason;
  const stamp=Date.parse(s.lastObservedAt);
  if(Number.isFinite(stamp)&&stamp<=now.getTime()+5*60000&&
     (!r.lastObservedAt||stamp>=Date.parse(r.lastObservedAt)))r.lastObservedAt=new Date(stamp).toISOString();
  const timedSat=s.kind==='sat'&&Number.isFinite(s.silenceMinutes)&&s.silenceMinutes>0;
  if(s.ok){
   r.unavailableSince=null;r.bad=0;r.good++;
   // Estaciones intermitentes (p. ej. X-6 que transmite unos minutos y vuelve a
   // caer): anunciar recuperación solo tras 15 lecturas válidas consecutivas
   // (~15 min). Evita la secuencia «sin datos → recuperado → sin datos».
   // Solo estaciones BCB-SD (consulta por minuto); las públicas ya se revisan cada 5 min.
   const needed=timedSat?1:s.kind==='station'&&/^ambient-/.test(s.id)?STATION_RECOVERY_CHECKS:2;
   if(r.state==='inactivo'&&r.good>=needed){
    r.state='activo';r.recoveredAt=now.toISOString();
    // No anunciar recuperación si el fallo nunca consiguió publicarse.
    r.pending=r.offlinePublished?notice(s,r,now,true):null;
    r.nextAttempt=0;r.offlinePublished=false;
   }else if(r.state!=='inactivo')r.state='activo';
  }else{
   r.good=0;r.bad++;
   if(!r.unavailableSince)r.unavailableSince=now.toISOString();
   const last=Date.parse(r.lastObservedAt);
   const missingSince=Number.isFinite(last)?last:Date.parse(r.unavailableSince);
   const confirmed=timedSat?now.getTime()-missingSince>=s.silenceMinutes*60000:r.bad>=3;
   if(confirmed&&r.state!=='inactivo'){
    r.state='inactivo';r.episode++;r.offlinePublished=false;
    // Estación intermitente: si se recuperó hace menos de 3 h, el nuevo corte
    // queda registrado en Estado pero no se notifica otra vez (ni su posterior
    // recuperación). Los SAT del río Damas siempre se notifican.
    const recovered=Date.parse(r.recoveredAt);
    const flapping=s.kind==='station'&&Number.isFinite(recovered)&&now.getTime()-recovered<FLAP_WINDOW;
    r.pending=flapping?null:notice(s,r,now,false);r.nextAttempt=0;
    if(flapping)r.silencedFlaps=(r.silencedFlaps||0)+1;
   }
  }
  // No enviar un aviso de fallo mientras una lectura válida está siendo confirmada.
  if(r.pending&&!(s.ok&&r.pending.category==='monitoreo_inactivo')&&
     !(!s.ok&&r.pending.category==='monitoreo_recuperado')&&now.getTime()>=(r.nextAttempt||0)){
   try{
    const result=await publish({...r.pending,observedAt:now.toISOString()});
    const accepted=result.delivery?.acceptedByPushService||0,failed=result.delivery?.failed||0;
    delivery.push({id:s.id,eventKey:r.pending.eventKey,alertId:result.alertId||null,accepted,failed,
      duplicate:result.duplicate===true});
    // Documento persistido + cola Telegram; no confundir aceptación con recepción física.
    if(result.ok===true&&!failed){
      if(r.pending.category==='monitoreo_inactivo')r.offlinePublished=true;
      r.lastNotification={at:now.toISOString(),alertId:result.alertId||null,accepted,failed,category:r.pending.category};
      r.pending=null;
    }
   }catch{errors.push('No se pudo publicar disponibilidad de '+s.id);}
   r.nextAttempt=now.getTime()+RETRY;
  }
 }
 const summary={checkedAt:now.toISOString(),rules:{weatherFreshMinutes:30,satFreshMinutes:30,satFailureMinutes:30,satRecoveryChecks:1,
  failureChecks:3,recoveryChecks:2,stationRecoveryChecks:STATION_RECOVERY_CHECKS,repeatWhileInactive:false},
  sources:Object.entries(records).map(([id,r])=>({id,name:r.name,kind:r.kind,
   state:r.kind==='station'&&snapshots.some(s=>s.id==='weather-api'&&!s.ok)?'sin_consulta':
     r.state==='activo'&&r.bad>0?'verificando':r.state==='inactivo'&&r.good>0?'verificando_recuperacion':r.state,
   checkedAt:r.checkedAt,lastObservedAt:r.lastObservedAt||null,reason:r.reason,
   badChecks:r.bad,goodChecks:r.good,pendingNotification:!!r.pending,lastNotification:r.lastNotification||null})),delivery,errors};
 await env.ALERTS.put(STATE,JSON.stringify({records}));
 await env.ALERTS.put(STATUS,JSON.stringify(summary),{expirationTtl:7*86400});
 return summary;
}

