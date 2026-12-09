import {telegramConfigured,telegramChats} from "./telegram-channel.js";
export async function testTelegramConnection(env,{runId,expectedChats,read=fetch}={}){
 if(!telegramConfigured(env))return {ok:false,error:"Telegram no configurado"};
 if(typeof runId!=="string"||!/^connection-[a-z0-9-]{8,70}$/.test(runId))
  return {ok:false,error:"Identificador de prueba inválido"};
 const configured=telegramChats(env);
 if(!Array.isArray(expectedChats)||expectedChats.length!==2||
    new Set(expectedChats).size!==2||configured.length!==2||
    !expectedChats.every(id=>configured.includes(id)))
  return {ok:false,error:"Los destinos no coinciden con los dos chats confirmados"};
 const key="telegram:test:"+runId;
 if(await env.ALERTS.get(key))return {ok:true,skipped:true,reason:"Prueba ya ejecutada"};
 await env.ALERTS.put(key,"claimed",{expirationTtl:86400});
 const summary={test:true,checkedAt:new Date().toISOString(),attempted:0,accepted:0,failed:0,errors:[]};
 const call=async(method,body)=>{
  try{
   const response=await read("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/"+method,{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),
    signal:AbortSignal.timeout(10000),redirect:"manual"});
   const data=await response.json().catch(()=>({}));
   return {ok:response.ok&&data.ok===true,code:data.error_code||response.status,result:data.result};
  }catch{return {ok:false,code:"TRANSPORT"};}
 };
 const identity=await call("getMe",{});
 if(!identity.ok||identity.result?.username!=="MonitoreoENOSSD_bot"){
  summary.failed=2;summary.errors.push(identity.ok?"BOT_DISTINTO":identity.code);
 }else{
  for(const chatId of expectedChats){
   summary.attempted++;
   const result=await call("sendMessage",{chat_id:chatId,
    text:"✅ PRUEBA DE CONEXIÓN · Monitoreo ENOS Santo Domingo\n\nEste es un mensaje de prueba para verificar Telegram. No es una alerta meteorológica ni un incidente.\n\nDestino: "+(chatId.startsWith("-")?"grupo":"chat personal")+
      "\nHora de Ecuador: "+new Date().toLocaleString("es-EC",{timeZone:"America/Guayaquil",hourCycle:"h23"})+
      "\nLas próximas novedades verificadas incluirán su fuente y enlace al detalle.",
    disable_notification:false,link_preview_options:{is_disabled:true}});
   if(result.ok)summary.accepted++;else{summary.failed++;summary.errors.push(result.code);}
  }
 }
 await env.ALERTS.put("telegram:last-test",JSON.stringify(summary),{expirationTtl:7*86400});
 return {ok:summary.failed===0,...summary};
}
