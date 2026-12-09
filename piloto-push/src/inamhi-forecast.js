// Pronóstico oficial del día: nunca convertirlo en lluvia observada o alerta.
export const FORECAST_SOURCE="https://servicios.inamhi.gob.ec/wp-json/inamhi/v1/banner";
const MAX_BYTES=2_000_000;
export function ecuadorDate(now=new Date()){
  return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Guayaquil",
    year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
}
const text=(value,max=100)=>typeof value==="string"?value.trim().slice(0,max):"";
const normalized=value=>text(value).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
function numeric(value,min,max){
  if(typeof value!=="number" && typeof value!=="string")return null;
  if(typeof value==="string" && !/^-?\d+(?:\.\d+)?$/.test(value.trim()))return null;
  const n=Number(value);
  return Number.isFinite(n)&&n>=min&&n<=max?n:null;
}
function nominalStamp(value,date){
  if(typeof value!=="string")return null;
  const match=value.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(Z|[+-]\d{2}:\d{2})$/);
  if(!match||match[1]!==date||Number(match[2])>23||Number(match[3])>59||Number(match[4])>59)return null;
  if(match[5]!=="Z" && (Number(match[5].slice(1,3))>23||Number(match[5].slice(4))>59))return null;
  return {seconds:Number(match[2])*3600+Number(match[3])*60+Number(match[4]),offset:match[5]};
}
export function selectForecast(payload,now=new Date()){
  const date=ecuadorDate(now);
  if(!payload || typeof payload!=="object")return null;
  for(const bucket of [payload.today,payload.next]){
    if(!Array.isArray(bucket))continue;
    for(const row of bucket){
      if(!row || row.date!==date || row.status!==true || row.is_finish!==true ||
        String(row.fk_province_id)!=="23" ||
        !(String(row.fk_locality_id)==="2301" || normalized(row.locality_name)==="santo domingo") ||
        !Array.isArray(row.forecast))continue;
      const errors=[],periods=[],seen=new Set();
      for(const entry of row.forecast){
        const key=normalized(entry?.period_name),name=text(entry?.period_name,35);
        const condition=text(entry?.condition_name,100);
        const start=nominalStamp(entry?.period_start,date),end=nominalStamp(entry?.period_end,date);
        if(entry?.status!==true || !["madrugada","manana","tarde","noche"].includes(key) ||
          !condition || !start || !end || end.seconds<start.seconds || seen.has(key)){
          errors.push("Periodo omitido: datos incompletos o no comparables con la fecha del pronóstico.");
          continue;
        }
        seen.add(key);periods.push({name,condition});
        if(start.offset!=="-05:00"||end.offset!=="-05:00")
          errors.push("La fuente publica un desfase horario distinto de Ecuador; se muestran etiquetas del periodo y fecha, sin convertir sus horas.");
      }
      if(!periods.length)continue;
      let temperatureMin=numeric(row.min_temperature,-20,60),temperatureMax=numeric(row.max_temperature,-20,60);
      if(temperatureMin!==null&&temperatureMax!==null&&temperatureMin>temperatureMax){
        temperatureMin=null;temperatureMax=null;errors.push("Temperaturas mínima y máxima incompatibles; se omiten.");
      }
      const uv=numeric(row.uv_radiation,0,30);
      return {date,location:"Santo Domingo",periods,temperatureMin,temperatureMax,uv,
        checkedAt:now.toISOString(),source:FORECAST_SOURCE,
        ...(errors.length?{errors:[...new Set(errors)]}:{})};
    }
  }
  return null;
}
export function currentForecast(record,now=new Date()){
  if(!record || record.date!==ecuadorDate(now) || record.location!=="Santo Domingo" ||
    record.source!==FORECAST_SOURCE || !Array.isArray(record.periods) || !record.periods.length ||
    !Number.isFinite(Date.parse(record.checkedAt)) || Date.parse(record.checkedAt)>now.getTime()+300000)
    return null;
  const seen=new Set(),periods=[];
  for(const period of record.periods){
    const key=normalized(period?.name),condition=text(period?.condition,100);
    if(!["madrugada","manana","tarde","noche"].includes(key)||!condition||seen.has(key))return null;
    seen.add(key);periods.push({name:text(period.name,35),condition});
  }
  return {...record,periods};
}
export function forecastText(record,now=new Date()){
  const current=currentForecast(record,now);
  if(!current)return "Pronóstico INAMHI del día pendiente de actualización.";
  const [y,mo,d]=String(current.date).split("-").map(Number);
  const longDate=y&&mo&&d?d+" "+["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"][mo-1]+" "+y:current.date;
  const ec=n=>String(n).replace(".",",");
  const parts=["PRONÓSTICO INAMHI DEL "+longDate+" · Santo Domingo. "+
    "Perspectiva del día; no es lluvia observada."];
  parts.push(current.periods.map(p=>p.name+": "+p.condition).join("; ")+".");
  const missing=["Mañana","Tarde","Noche"].filter(name=>
    !current.periods.some(p=>normalized(p.name)===normalized(name)));
  if(missing.length)parts.push("Periodos no publicados: "+missing.join(", ")+".");
  const min=numeric(current.temperatureMin,-20,60),max=numeric(current.temperatureMax,-20,60);
  if(min!==null)parts.push("Temperatura mínima: "+ec(min)+" °C.");
  if(max!==null)parts.push("Temperatura máxima: "+ec(max)+" °C.");
  const uv=numeric(current.uv,0,30);
  if(uv!==null)parts.push("Índice UV previsto: "+ec(uv)+".");
  return parts.join(" ").slice(0,550);
}
async function readJSON(response){
  if(Number(response.headers?.get("content-length"))>MAX_BYTES)throw Error("Documento INAMHI demasiado grande");
  const reader=response.body?.getReader?.();
  if(!reader)throw Error("Respuesta INAMHI sin cuerpo legible");
  const decoder=new TextDecoder();let size=0,raw="";
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;if(size>MAX_BYTES)throw Error("Documento INAMHI demasiado grande");
      raw+=decoder.decode(value,{stream:true});}
    raw+=decoder.decode();return JSON.parse(raw.replace(/^\uFEFF/,""));
  }catch(error){await reader.cancel().catch(()=>{});throw error;}
  finally{reader.releaseLock();}
}
export async function refreshForecast(env,{now=new Date(),fetcher=fetch}={}){
  const checkedAt=now.toISOString(),status={checkedAt,date:ecuadorDate(now),source:FORECAST_SOURCE,ok:false,errors:[]};
  try{
    const response=await fetcher(FORECAST_SOURCE,{cache:"no-store",headers:{accept:"application/json"},
      signal:AbortSignal.timeout(13000)});
    if(!response.ok)throw Error("HTTP "+response.status);
    const selected=selectForecast(await readJSON(response),now);
    if(!selected)throw Error("Sin pronóstico oficial completo y válido para Santo Domingo en la fecha actual de Ecuador.");
    // Preserve a newer refresh if an older invocation completes out of order.
    const previous=await env.ALERTS.get("forecast:latest","json");
    if(!previous?.checkedAt || !Number.isFinite(Date.parse(previous.checkedAt)) ||
       Date.parse(previous.checkedAt)<=now.getTime())
      await env.ALERTS.put("forecast:latest",JSON.stringify(selected),{expirationTtl:3*86400});
    status.ok=true;status.forecast=selected;status.errors=selected.errors||[];
  }catch(error){status.errors.push(String(error?.message||error).slice(0,220));}
  const prior=await env.ALERTS.get("forecast:last-check","json");
  if(!prior?.checkedAt || !Number.isFinite(Date.parse(prior.checkedAt)) || Date.parse(prior.checkedAt)<=now.getTime())
    await env.ALERTS.put("forecast:last-check",JSON.stringify(status),{expirationTtl:3*86400});
  return status;
}
