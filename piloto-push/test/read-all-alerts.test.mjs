import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import vm from "node:vm";

const appSource=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
const id1="10111111-1111-4111-8111-111111111111";
const id2="10222222-2222-4222-8222-222222222222";
const id3="10333333-3333-4333-8333-333333333333";
const now=new Date().toISOString();
const report={generatedAt:now,advertencia:"INAMHI con seguimiento",
  situacion:"Lluvia en Santo Domingo: Estación Santa Martha: 8.4 mm (leve); " +
    "Abraham Calazacón: 43.2 mm (muy fuerte). Niveles: SAT 2: 0.94 m; SAT 3: 1.30 m.",
  tendencia:"Variaciones observadas",sngr:"Avisos verificados",
  novedades:"Incidentes verificables",
  fuentes:"Estaciones BCB-SD 5/5; SAT 2 y SAT 3: OK/OK",
  operativa:"Vigilar sectores críticos"};
const alerts=[
  {id:id1,title:"🌧️ LLUVIA FUERTE – Santa Martha",body:"31.8 mm en la última hora",
   location:"Santa Martha",source:"BCB-SD",observedAt:now,publishedAt:now,report,category:"lluvia"},
  {id:id2,title:"🌧️ LLUVIA FUERTE – Abraham Calazacón",body:"23.4 mm en la última hora",
   location:"Abraham Calazacón",source:"BCB-SD",observedAt:now,publishedAt:now,report,category:"lluvia"},
  {id:id3,title:"INAMHI · NUEVO AVISO",body:"Boletín vigente del INAMHI",
   location:"Santo Domingo",source:"INAMHI",observedAt:now,publishedAt:now,report,category:"alerta_oficial"}
];

class Element {
  constructor(id=""){this.id=id;this.hidden=false;this.disabled=false;this.textContent="";
    this.children=[];this.dataset={};this.handlers={};this.attrs={};this.className="";
    this.scrollCalls=[];}
  addEventListener(type,fn){this.handlers[type]=fn;}
  click(){this.handlers.click?.();}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=[...nodes];}
  querySelectorAll(selector){return selector===".recent-alert" ? this.children.filter(c=>c.className==="recent-alert"):[];}
  querySelector(selector){return selector==="button"?this.children.find(x=>x.id==="button"):null;}
  setAttribute(name,value){this.attrs[name]=String(value);}
  scrollIntoView(options){this.scrollCalls.push(options||{});}
}
function renderContext(delays={}, cantonalPayload=null) {
  const ids=new Map();
  const root=new URL("https://vigila.example/");
  const location={href:root.href,pathname:root.pathname,search:root.search};
  const elements={getElementById(id){
    if(!ids.has(id))ids.set(id,new Element(id));
    return ids.get(id);
  },createElement(tag){return new Element(tag);}};
  const calls=[];
  const context=vm.createContext({
    document:elements,location,
    history:{
      pushState(_a,_b,url){const parsed=new URL(url,location.href);
        location.href=parsed.href;location.pathname=parsed.pathname;location.search=parsed.search;},
      replaceState(_a,_b,url){const parsed=new URL(url,location.href);
        location.href=parsed.href;location.pathname=parsed.pathname;location.search=parsed.search;}
    },
    matchMedia:()=>({matches:false}),navigator:{},Notification:undefined,
    PushManager:undefined,
    Intl,URL,Date,RegExp,console,
    window:{
      scrollTo(){throw Error("Prohibido saltar al inicio de la página al leer una alerta");},
      requestAnimationFrame(callback){callback();},
      addEventListener(){}
    },
    fetch:async path=>{
      calls.push(path);
      const id=path.slice("/api/alerts/".length);
      if(delays[id])await new Promise(ok=>setTimeout(ok,delays[id]));
      if(path==="/api/vigilancia/status")
        return {ok:true,json:async()=>({ok:true,lastCheckedAt:now,
          minutesSinceCheck:3,stale:false,operational:true,
          sensorHealth:true,sourcesVerified:true,stationsChecked:5,
          sat2Verified:true,sat3Verified:true,newCandidates:2,acceptedPush:1,
          failedPush:0,unacceptedAlerts:0,errors:[]})};
      if(path==="/api/cantonal")
        return {ok:true,json:async()=>cantonalPayload || ({ok:true,report,
          source:"monitoreo",ageMinutes:3,stale:false})};
      if(path==="/api/alerts/recent")
        return {ok:true,json:async()=>({ok:true,alerts:alerts.map(a=>({id:a.id,title:a.title,
          observedAt:a.observedAt,publishedAt:a.publishedAt,location:a.location,category:a.category}))})};
      const found=alerts.find(a=>a.id===id);
      if(found)return {ok:true,json:async()=>({ok:true,alert:found})};
      return {ok:false,json:async()=>({error:"Aviso inexistente"})};
    }
  });
  vm.runInContext(appSource+"\n globalThis.__test={openAlert,openAdjacentAlert,loadRecentAlerts,showDetail,"+
    "minimizeOrExpandReport,closeAlertAndReturn,showTab,loadCantonalReport,renderWeatherHeader,loadWeatherVisual};",context);
  return {context,ids,calls,element:id=>elements.getElementById(id)};
}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

test("cada alerta de un mismo corte muestra su identidad y lectura distintas",async()=>{
  const app=renderContext();
  await app.context.__test.loadRecentAlerts();
  app.context.__test.openAlert(id1);
  await wait(10);
  assert.match(app.element("enosSelectedTitle").textContent,/Santa Martha/);
  assert.match(app.element("enosSelectedBody").textContent,/31.8 mm/);
  assert.match(app.element("enosSelectedInfo").textContent,/Santa Martha/);
  assert.equal(app.element("enosPosition").textContent,"Aviso 1 de 3");
  assert.equal(app.element("nextEnos").disabled,false);
  assert.equal(app.element("previousEnos").disabled,true);
  app.context.__test.openAdjacentAlert(1);
  await wait(10);
  assert.match(app.element("enosSelectedTitle").textContent,/Abraham Calazacón/);
  assert.match(app.element("enosSelectedBody").textContent,/23.4 mm/);
  assert.equal(app.element("enosPosition").textContent,"Aviso 2 de 3");
  app.context.__test.openAdjacentAlert(1);
  await wait(10);
  assert.match(app.element("enosSelectedTitle").textContent,/INAMHI/);
  assert.equal(app.element("enosPosition").textContent,"Aviso 3 de 3");
  assert.equal(app.element("nextEnos").disabled,true);
  app.context.__test.openAdjacentAlert(-1);
  await wait(10);
  assert.match(app.element("enosSelectedTitle").textContent,/Abraham/);
  assert.equal(app.element("reportEnos").hidden,false);
});

test("un detalle lento no pisa al último aviso seleccionado",async()=>{
  const app=renderContext({[id1]:35,[id2]:0});
  await app.context.__test.loadRecentAlerts();
  app.context.__test.openAlert(id1);
  app.context.__test.openAlert(id2);
  await wait(60);
  assert.match(app.element("enosSelectedTitle").textContent,/Abraham Calazacón/);
  assert.match(app.element("enosSelectedBody").textContent,/23.4 mm/);
  assert.equal(app.element("enosPosition").textContent,"Aviso 2 de 3");
});


test("los avisos individuales aparecen solo en pestaña Alertas",async()=>{
  const app=renderContext();
  await app.context.__test.loadRecentAlerts();
  app.context.__test.openAlert(id1);
  await wait(10);
  assert.equal(app.element("alertsPanel").hidden,false);
  assert.equal(app.element("cantonalPanel").hidden,true);
  assert.match(app.element("enosSelectedTitle").textContent,/Santa Martha/);
  assert.equal(app.element("reportEnos").hidden,false);
  app.context.__test.openAdjacentAlert(1);
  await wait(10);
  assert.match(app.element("enosSelectedTitle").textContent,/Abraham Calazacón/);
  assert.equal(app.element("cantonalPanel").hidden,true);
  app.context.__test.closeAlertAndReturn();
  assert.equal(app.element("detail").hidden,true);
  assert.equal(new URL(app.context.location.href).searchParams.has("alert"),false);
});

test("la situación cantonal aparece en pestaña separada y no genera otra notificación",async()=>{
  const app=renderContext();
  app.context.__test.showTab("cantonal");
  await wait(20);
  assert.equal(app.element("alertsPanel").hidden,true);
  assert.equal(app.element("cantonalPanel").hidden,false);
  assert.equal(app.element("tabCantonal").attrs["aria-selected"],"true");
  assert.equal(app.element("tabAlerts").attrs["aria-selected"],"false");
  assert.equal(app.element("enosSections").hidden,false);
  assert.match(app.element("enosSituacion").textContent,/Lluvia en Santo Domingo/);
  assert.match(app.element("cantonalStatus").textContent,/3 min/);
  assert.equal(new URL(app.context.location.href).searchParams.get("tab"),"cantonal");
  assert.ok(app.calls.includes("/api/cantonal"));
  assert.equal(app.element("cantonalMaxRain").textContent,"—");
  assert.match(app.element("cantonalRainKind").textContent,/Sin acumulados diarios vigentes/);
  assert.equal(app.element("maxRainMetric").dataset.level,"sin-lectura");
  assert.equal(app.element("cantonalStationStatus").textContent,"0 / 8");
  assert.match(app.element("cantonalBcbStationCount").textContent,/BCB-SD validadas en el corte: 0\/5/);
  assert.match(app.element("cantonalComplementaryCount").textContent,/complementarias validadas en el corte: 0\/3/);
  assert.equal(app.element("cantonalSat2").textContent,"0,94 m");
  assert.equal(app.element("cantonalSat3").textContent,"1,30 m");
  app.context.__test.minimizeOrExpandReport();
  assert.equal(app.element("enosSections").hidden,false,
    "Situación es permanente; el desplegable redundante no la oculta");
  app.context.__test.showTab("alerts");
  assert.equal(app.element("cantonalPanel").hidden,true);
  assert.equal(app.element("alertsPanel").hidden,false);
  assert.equal(new URL(app.context.location.href).searchParams.has("tab"),false);
});

test("volver desde Situación cantonal a alerta seleccionada no mezcla los informes",async()=>{
  const app=renderContext();
  await app.context.__test.loadRecentAlerts();
  app.context.__test.openAlert(id2);
  await wait(10);
  app.context.__test.showTab("cantonal");
  await wait(20);
  assert.equal(app.element("detail").hidden,false);
  assert.equal(app.element("alertsPanel").hidden,true);
  app.context.__test.openAlert(id3);
  await wait(10);
  assert.equal(app.element("alertsPanel").hidden,false);
  assert.equal(app.element("cantonalPanel").hidden,true);
  assert.match(app.element("enosSelectedTitle").textContent,/INAMHI/);
  assert.match(app.element("enosSituacion").textContent,/Lluvia en Santo Domingo/);
  assert.match(app.element("enosSituacion").textContent,/43\.2 mm \(muy fuerte\)/);
});

test("iPhone: Leer alerta completa lleva al detalle, nunca al Estado del monitoreo",async()=>{
  const app=renderContext();
  await app.context.__test.loadRecentAlerts();
  const cards=app.element("recentList").children;
  assert.equal(cards.length,3);

  // Pulsar el botón real de la primera tarjeta (regresión del salto al inicio).
  cards[0].children[2].click();
  await wait(12);
  const detail=app.element("detail");
  assert.equal(detail.hidden,false);
  assert.equal(app.element("alertsPanel").hidden,false);
  assert.ok(detail.scrollCalls.length>=1,"Debe desplazarse a la alerta seleccionada");
  assert.ok(detail.scrollCalls.some(x=>x.block==="start"));
  assert.equal(app.element("monitorHealth").scrollCalls.length,0);
  assert.match(app.element("enosSelectedTitle").textContent,/Santa Martha/);

  // También los botones de otras tarjetas deben llevar a su propia ficha.
  const before=detail.scrollCalls.length;
  cards[1].children[2].click();
  await wait(12);
  assert.ok(detail.scrollCalls.length>before);
  assert.match(app.element("enosSelectedTitle").textContent,/Abraham Calazacón/);
  assert.equal(app.element("monitorHealth").scrollCalls.length,0);
});

test("iPhone: al abrir por Push y pasar a Siguiente, se mantiene el reporte en pantalla",async()=>{
  const app=renderContext();
  await app.context.__test.loadRecentAlerts();
  await app.context.__test.showDetail(id1); // apertura directa desde /?alert=ID
  assert.ok(app.element("detail").scrollCalls.length>=1);
  assert.match(app.element("enosSelectedTitle").textContent,/Santa Martha/);
  const before=app.element("detail").scrollCalls.length;
  app.context.__test.openAdjacentAlert(1); // botón Siguiente
  await wait(12);
  assert.ok(app.element("detail").scrollCalls.length>before);
  assert.equal(app.element("reportEnos").hidden,false);
  assert.match(app.element("enosSelectedTitle").textContent,/Abraham/);
  assert.equal(app.element("monitorHealth").scrollCalls.length,0);
});

test("las pestañas móviles dejan margen para que el título de alerta no quede tapado",async()=>{
  const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
  assert.match(html,/#detail\s*\{\s*scroll-margin-top\s*:/);
  assert.match(html,/\.alert-toolbar\{position:sticky;top:calc\(env\(safe-area-inset-top,0px\) \+ 67px\)/);
  assert.doesNotMatch(appSource,/window\.scrollTo\(\{top:\s*0/);
});

test("cuatro pestañas: Estado y Configuración no aparecen encima de las alertas",async()=>{
  const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
  assert.match(html,/id="tabAlerts"[^>]*aria-controls="alertsPanel"/);
  assert.match(html,/id="tabCantonal"[^>]*aria-controls="cantonalPanel"/);
  assert.match(html,/id="tabHealth"[^>]*aria-controls="healthPanel"/);
  assert.match(html,/id="tabSettings"[^>]*aria-controls="settingsPanel"/);
  const tabsStart=html.indexOf("<nav class=\"tabs\"");
  const alertsStart=html.indexOf('id="alertsPanel"');
  const cantonalStart=html.indexOf('id="cantonalPanel"');
  const healthStart=html.indexOf('id="healthPanel"');
  const monitorStart=html.indexOf('id="monitorHealth"');
  const settingsStart=html.indexOf('id="settingsPanel"');
  assert.ok(tabsStart<alertsStart && alertsStart<cantonalStart &&
    cantonalStart<healthStart && healthStart<monitorStart &&
    monitorStart<settingsStart);
  assert.match(html,/id="healthPanel"[^>]*hidden/);
  assert.match(html,/id="settingsPanel"[^>]*hidden/);
  const app=renderContext();
  // setup() carga el historial de manera asíncrona antes de seleccionar
  // la pestaña inicial; el DOM simulado no interpreta atributos HTML.
  await wait(15);
  assert.equal(app.element("alertsPanel").hidden,false);
  assert.equal(app.element("cantonalPanel").hidden,true);
  assert.equal(app.element("healthPanel").hidden,true);
  assert.equal(app.element("settingsPanel").hidden,true);
});

test("tercera pestaña muestra diagnóstico y puede regresar a leer alertas",async()=>{
  const app=renderContext();
  await app.context.__test.loadRecentAlerts();
  app.context.__test.showTab("health");
  await wait(15);
  assert.equal(app.element("alertsPanel").hidden,true);
  assert.equal(app.element("cantonalPanel").hidden,true);
  assert.equal(app.element("healthPanel").hidden,false);
  assert.equal(app.element("tabHealth").attrs["aria-selected"],"true");
  assert.equal(app.element("tabAlerts").attrs["aria-selected"],"false");
  assert.equal(app.element("tabHealth").dataset.health,"ok");
  assert.match(app.element("healthSources").textContent,/5\/5/);
  assert.equal(new URL(app.context.location.href).searchParams.get("tab"),"health");
  assert.ok(app.calls.includes("/api/vigilancia/status"));
  app.context.__test.showTab("alerts");
  assert.equal(app.element("healthPanel").hidden,true);
  assert.equal(app.element("alertsPanel").hidden,false);
  assert.equal(new URL(app.context.location.href).searchParams.has("tab"),false);
  app.context.__test.openAlert(id1);
  await wait(12);
  assert.match(app.element("enosSelectedTitle").textContent,/Santa Martha/);
  assert.equal(app.element("monitorHealth").scrollCalls.length,0);
});

test("al abrir una notificación desde Estado prevalece el detalle de la alerta",async()=>{
  const app=renderContext();
  await app.context.__test.loadRecentAlerts();
  app.context.__test.showTab("health");
  await wait(10);
  app.context.__test.openAlert(id2);
  await wait(15);
  assert.equal(app.element("alertsPanel").hidden,false);
  assert.equal(app.element("healthPanel").hidden,true);
  assert.equal(new URL(app.context.location.href).searchParams.has("tab"),false);
  assert.equal(new URL(app.context.location.href).searchParams.get("alert"),id2);
  assert.match(app.element("enosSelectedBody").textContent,/23.4 mm/);
  assert.ok(app.element("detail").scrollCalls.length>=1);
});

test("iPhone tiene seis pestañas táctiles, organizadas 3+3 en móviles",async()=>{
  const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
  assert.match(html,/\.tabs button\{[^}]*flex:1 1 15%/);
  assert.match(html,/grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
  assert.match(html,/\.tabs #tabHealth,\.tabs #tabSettings\{grid-column:span 2\}/);
  assert.match(html,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(html,/#detail\s*\{\s*scroll-margin-top/);
  assert.doesNotMatch(appSource,/window\.scrollTo\(\{top:\s*0/);
  assert.match(appSource,/\["tabAlerts","alerts"\],\["tabCantonal","cantonal"\],\["tabMap","map"\],\["tabGuide","guide"\],\["tabHealth","health"\],\["tabSettings","settings"\]/);
});

test("Configuración contiene registro del iPhone y administración, no la pestaña Alertas",async()=>{
  const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
  const alertsPart=html.split('id="alertsPanel"')[1].split('id="cantonalPanel"')[0];
  const settingsPart=html.split('id="settingsPanel"')[1].split("</section>\n<footer>")[0];
  assert.doesNotMatch(alertsPart,/Activar notificaciones/);
  assert.doesNotMatch(alertsPart,/Administración y pruebas del sistema/);
  for(const marker of [
    "Activar notificaciones","Código de invitación","id=\"activate\"",
    "id=\"unsubscribe\"","id=\"installTip\"","id=\"subscriptionStatus\"",
    "id=\"adminSettings\"","id=\"adminToken\"","id=\"testButton\"",
    "id=\"createCode\"","id=\"listPeople\""
  ]) assert.ok(settingsPart.includes(marker), "Falta en Configuración: "+marker);
  const app=renderContext();
  await app.context.__test.loadRecentAlerts();
  app.context.__test.showTab("settings");
  assert.equal(app.element("settingsPanel").hidden,false);
  assert.equal(app.element("alertsPanel").hidden,true);
  assert.equal(app.element("cantonalPanel").hidden,true);
  assert.equal(app.element("healthPanel").hidden,true);
  assert.equal(app.element("tabSettings").attrs["aria-selected"],"true");
  assert.equal(new URL(app.context.location.href).searchParams.get("tab"),"settings");
  app.context.__test.showTab("alerts");
  assert.equal(app.element("settingsPanel").hidden,true);
  assert.equal(app.element("alertsPanel").hidden,false);
  app.context.__test.openAlert(id2);
  await wait(15);
  assert.match(app.element("enosSelectedTitle").textContent,/Abraham Calazacón/);
  assert.ok(app.element("detail").scrollCalls.length>0);
  assert.equal(app.element("monitorHealth").scrollCalls.length,0);
});

test("el botón de configuración no afecta las claves ni desactiva notificaciones Push",async()=>{
  const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
  const app=appSource;
  assert.equal((html.match(/id="activate"/g)||[]).length,1);
  assert.equal((html.match(/id="unsubscribe"/g)||[]).length,1);
  assert.equal((html.match(/id="adminToken"/g)||[]).length,1);
  assert.match(app,/el\("activate"\)\.addEventListener\("click", activate\)/);
  assert.match(app,/el\("unsubscribe"\)\.addEventListener\("click", unsubscribe\)/);
  assert.match(app,/el\("testButton"\)\.addEventListener\("click", testPush\)/);
  // La pestaña es un interruptor (abre/recoge); solo muestra u oculta el panel.
  assert.match(app,/el\("tabSettings"\)\.addEventListener\("click", \(\) => toggleTab\("settings"\)\)/);
  assert.doesNotMatch(app,/pushManager\.unsubscribe\(/);
});

test("Guía de riesgos es pestaña propia, fuera del historial de alertas",async()=>{
  const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
  const alertIndex=html.indexOf('id="alertsPanel"');
  const guideIndex=html.indexOf('id="guidePanel"');
  const cantonalIndex=html.indexOf('id="cantonalPanel"');
  assert.ok(alertIndex>=0 && guideIndex>alertIndex && cantonalIndex>guideIndex);
  const alertsMarkup=html.slice(alertIndex,guideIndex);
  const guideMarkup=html.slice(guideIndex,cantonalIndex);
  assert.doesNotMatch(alertsMarkup,/Cómo interpretamos los avisos/);
  assert.doesNotMatch(alertsMarkup,/id="qualitativeCriteria"/);
  assert.match(guideMarkup,/Cómo interpretamos los avisos/);
  assert.match(guideMarkup,/id="qualitativeCriteria"/);
  assert.match(html,/id="tabGuide"[^>]*aria-controls="guidePanel"/);
  assert.match(guideMarkup,/Conoce las alertas: guía de riesgos ENOS/);
  assert.equal((html.match(/class="legend" role="list"/g)||[]).length,1);
  assert.equal((html.match(/class="hazard-guide"/g)||[]).length,6);
});
test("Abrir Guía y regresar a Alertas no altera la selección ni provoca salto al monitoreo",async()=>{
  const app=renderContext();
  await app.context.__test.loadRecentAlerts();
  const button=app.element("openGuide");
  button.click();
  assert.equal(app.element("guidePanel").hidden,false);
  assert.equal(app.element("alertsPanel").hidden,true);
  assert.equal(app.element("cantonalPanel").hidden,true);
  assert.equal(app.element("healthPanel").hidden,true);
  assert.equal(app.element("settingsPanel").hidden,true);
  assert.equal(app.element("tabGuide").attrs["aria-selected"],"true");
  assert.equal(new URL(app.context.location.href).searchParams.get("tab"),"guide");
  app.context.__test.showTab("alerts");
  app.context.__test.openAlert(id2);
  await wait(12);
  assert.equal(app.element("guidePanel").hidden,true);
  assert.equal(app.element("alertsPanel").hidden,false);
  assert.match(app.element("enosSelectedTitle").textContent,/Abraham/);
  assert.ok(app.element("detail").scrollCalls.length>0);
  assert.equal(app.element("monitorHealth").scrollCalls.length,0);
});
test("Enlace directo a Guía y notificación Push mantienen rutas independientes",async()=>{
  const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
  assert.match(appSource,/\["cantonal","map","guide","health","settings"\]/);
  assert.match(appSource,/else if \(view === "guide"\) \{/);
  assert.match(appSource,/el\("openGuide"\)\.addEventListener\("click", \(\) => showTab\("guide"\)\)/);
  assert.equal((html.match(/id="tabGuide"/g)||[]).length,1);
  assert.equal((html.match(/id="openGuide"/g)||[]).length,1);
  const app=renderContext();
  app.context.__test.showTab("guide");
  app.context.__test.openAlert(id1); // simulación de notificación
  await wait(12);
  assert.equal(app.element("alertsPanel").hidden,false);
  assert.equal(app.element("guidePanel").hidden,true);
  assert.equal(new URL(app.context.location.href).searchParams.get("alert"),id1);
  assert.match(app.element("enosSelectedTitle").textContent,/Santa Martha/);
});



test("encabezado principal: lluvia de cualquier estación activa escena animada",()=>{
  const app=renderContext();
  const t="2026-10-11T23:17:00.000Z";
  app.context.__test.renderWeatherHeader({
    report:{generatedAt:t,stations:[
      {id:"ambient-1",name:"Estación meteorológica de monitoreo territorial Santa María del Toachi",location:"Santo Domingo",observedAt:t,hourlyRainMm:43.2},
      {id:"ambient-2",name:"Santa Martha",location:"Santa Martha",observedAt:t,hourlyRainMm:7.2},
      {id:"ambient-3",name:"Abraham Calazacón",location:"Santo Domingo",observedAt:t,hourlyRainMm:0},
      {id:"ambient-5",name:"Alluriquín",location:"San José de Alluriquín",observedAt:t,hourlyRainMm:18.6},
      {id:"ambient-6",name:"Unidad RPAS",location:"Santo Domingo",observedAt:t,hourlyRainMm:0}
    ]},ageMinutes:2,stale:false
  });
  assert.equal(app.element("mainHeader").dataset.weather,"rain");
  assert.equal(app.element("mainHeader").dataset.rainlevel,"muy-fuerte");
  assert.equal(app.element("heroWeatherIcon").textContent,"🌧️");
  assert.equal(app.element("heroWeatherStatus").textContent,
    "Lluvia muy fuerte ahora · 3 estaciones");
  assert.match(app.element("heroWeatherTime").textContent,/^Santa María del Toachi\s43,2\smm\/h · /);
  assert.match(app.element("heroWeatherTime").textContent,/\smm\/h/);
  assert.match(app.element("heroWeatherTime").textContent,/Santa Martha/);
  assert.match(app.element("heroWeatherTime").textContent,/San José de Alluriquín/);
  assert.doesNotMatch(app.element("heroWeatherStatus").textContent,/ambient-|Estación meteorológica/);
});
test("cinco estaciones sin lluvia: sol diurno o luna nocturna solo ilustrativos",()=>{
  const app=renderContext();
  const fill=t=>["ambient-1","ambient-2","ambient-3","ambient-5","ambient-6"].map(id=>
    ({id,observedAt:t,hourlyRainMm:0}));
  const day="2026-10-11T19:17:00.000Z"; // 14:17 EC
  app.context.__test.renderWeatherHeader({
    report:{generatedAt:day,stations:fill(day)},ageMinutes:3,stale:false
  });
  assert.equal(app.element("mainHeader").dataset.weather,"dry");
  assert.equal(app.element("mainHeader").dataset.daypart,"day");
  assert.equal(app.element("heroWeatherIcon").textContent,"🌤️");
  assert.match(app.element("heroWeatherTime").textContent,/No confirma cielo despejado/);
  const night="2026-10-11T23:17:00.000Z"; // 18:17 EC
  app.context.__test.renderWeatherHeader({
    report:{generatedAt:night,stations:fill(night)},ageMinutes:3,stale:false
  });
  assert.equal(app.element("mainHeader").dataset.weather,"dry");
  assert.equal(app.element("mainHeader").dataset.daypart,"night");
  assert.equal(app.element("heroWeatherIcon").textContent,"🌙");
});
test("corte incompleto sin lluvia y corte vencido no declaran sol",()=>{
  const app=renderContext();
  const t="2026-10-11T23:17:00.000Z";
  const first={generatedAt:t,stations:[{id:"ambient-1",observedAt:t,hourlyRainMm:0}]};
  app.context.__test.renderWeatherHeader({report:first,ageMinutes:2,stale:false});
  assert.equal(app.element("mainHeader").dataset.weather,"unknown");
  assert.equal(app.element("heroWeatherIcon").textContent,"☁️");
  assert.match(app.element("heroWeatherStatus").textContent,/1\/5/);
  assert.equal(app.element("mainHeader").dataset.rainlevel,"none");
  app.context.__test.renderWeatherHeader({report:first,ageMinutes:92,stale:true});
  assert.equal(app.element("mainHeader").dataset.weather,"stale");
  assert.equal(app.element("heroWeatherIcon").textContent,"⏱️");
  app.context.__test.renderWeatherHeader(null);
  assert.equal(app.element("mainHeader").dataset.weather,"unknown");
  assert.match(app.element("heroWeatherStatus").textContent,/Sin lecturas meteorológicas recientes/);
});
test("datos de 5 estaciones se validan; faltantes o datos malformados no fuerzan lluvia",()=>{
  const app=renderContext();
  const t="2026-10-11T23:17:00.000Z";
  app.context.__test.renderWeatherHeader({
    report:{generatedAt:t,stations:[
      {id:"ambient-1",observedAt:t,hourlyRainMm:-1},
      {id:"ambient-2",observedAt:t,hourlyRainMm:"55"},
      {id:"ambient-4",observedAt:t,hourlyRainMm:150},
      {id:"ambient-3",observedAt:"no es una fecha",hourlyRainMm:30}
    ]},ageMinutes:0,stale:false
  });
  assert.equal(app.element("mainHeader").dataset.weather,"unknown");
  assert.equal(app.element("mainHeader").dataset.rainlevel,"none");
});
test("solo el encabezado contiene la escena meteorológica, no hay tarjetas adicionales",async()=>{
  const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
  const manifest=JSON.parse(await readFile(new URL("../public/manifest.webmanifest",import.meta.url),"utf8"));
  assert.match(html,/<header class="hero-weather" id="mainHeader"/);
  assert.match(html,/<h1>Monitoreo El Niño <span>Santo Domingo<\/span><\/h1>/);
  assert.match(html,/class="hero-sky" aria-hidden="true"/);
  assert.match(html,/class="sky-rain"/);
  assert.match(html,/@keyframes heroRain/);
  assert.match(html,/@media\(prefers-reduced-motion:reduce\)/);
  assert.doesNotMatch(html,/class="weather-observed"|id="weatherOverview"|id="weatherStationGrid"/);
  assert.match(html,/id="cantonalPanel"/);
  assert.match(html,/<h2>🌧️ SITUACIÓN CANTONAL/);
  assert.match(appSource,/async function loadWeatherVisual\(\)/);
  assert.match(appSource,/apiFetch\("\/api\/weather-visual"/);
  assert.match(appSource,/async function setup\(\) \{\s*void loadWeatherVisual\(\);/);
  assert.match(appSource,/checkMonitorStatus\(\), loadRecentAlerts\(\), loadWeatherVisual\(\)/);
  assert.equal(manifest.name,"Monitoreo El Niño · Santo Domingo");
  assert.equal(manifest.short_name,"Monitoreo SD");
});


test("encabezado presenta primero el sector real de la estación con mayor precipitación",()=>{
  const app=renderContext();
  const t="2026-10-11T23:17:00.000Z";
  app.context.__test.renderWeatherHeader({
    report:{generatedAt:t,stations:[
      {id:"ambient-1",name:"Abraham Calazacón",location:"Santo Domingo",observedAt:t,hourlyRainMm:5.4},
      {id:"ambient-2",name:"Estación Calazacón",location:"Av. Abraham Calazacón",observedAt:t,hourlyRainMm:22.6},
      {id:"ambient-3",name:"Estación BCB",location:"Santo Domingo",observedAt:t,hourlyRainMm:0},
      {id:"ambient-5",name:"Alluriquín",location:"San José de Alluriquín",observedAt:t,hourlyRainMm:7.4},
      {id:"ambient-6",name:"Toachi",location:"Santa María del Toachi",observedAt:t,hourlyRainMm:37.8}
    ]},ageMinutes:3,stale:false
  });
  assert.equal(app.element("heroWeatherStatus").textContent,
    "Lluvia fuerte ahora · 4 estaciones");
  const text=app.element("heroWeatherTime").textContent;
  // Orden de mayor a menor, con el valor actual de cada estación.
  assert.match(text,/^Santa María del Toachi\s37,8\smm\/h · Av. Abraham Calazacón\s22,6\smm\/h · San José de Alluriquín\s7,4\smm\/h · Abraham Calazacón\s5,4\smm\/h/);
  assert.equal(app.element("mainHeader").dataset.rainlevel,"fuerte");
});

test("encabezado de una sola estación con lluvia usa su nombre, no el identificador técnico",()=>{
  const app=renderContext();
  const t="2026-10-11T23:17:00.000Z";
  app.context.__test.renderWeatherHeader({
    report:{generatedAt:t,stations:[
      {id:"ambient-1",name:"Estación meteorológica San José de Alluriquín",
       location:"Santo Domingo",observedAt:t,hourlyRainMm:13.2},
      {id:"ambient-2",name:"Otra estación",location:"Santo Domingo",observedAt:t,hourlyRainMm:0}
    ]},ageMinutes:1,stale:false
  });
  assert.equal(app.element("heroWeatherStatus").textContent,
    "Lluvia moderada ahora · 1 estación");
  assert.match(app.element("heroWeatherTime").textContent,/^San José de Alluriquín\s13,2\smm\/h/);
  assert.doesNotMatch(app.element("heroWeatherTime").textContent,/Transmitiendo:/);
  assert.equal(app.element("mainHeader").dataset.rainlevel,"moderada");
  assert.doesNotMatch(app.element("heroWeatherTime").textContent,/También:/);
});

test("nombre o ubicación no suministrados no se inventan en el encabezado",()=>{
  const app=renderContext();
  const t="2026-10-11T23:17:00.000Z";
  app.context.__test.renderWeatherHeader({
    report:{generatedAt:t,stations:[
      {id:"ambient-1",observedAt:t,hourlyRainMm:17.1}
    ]},ageMinutes:1,stale:false
  });
  assert.equal(app.element("heroWeatherStatus").textContent,
    "Lluvia moderada ahora · 1 estación");
  assert.match(app.element("heroWeatherTime").textContent,/^ambient-1\s17,1\smm\/h/);
  assert.doesNotMatch(app.element("heroWeatherStatus").textContent,/Santa María del Toachi/);
});

test("Situación muestra siete apartados completos, sin sobrescribir Novedades con resumen de 550 caracteres",async()=>{
  const comprehensive={
    generatedAt:now,
    advertencia:"INAMHI · ADVERTENCIA METEOROLÓGICA N.º 79. Vigencia: 11 al 14 de octubre. Tormentas dispersas.",
    situacion:"Cinco estaciones observadas. SAT 2 y SAT 3 sin desbordamiento confirmado.",
    tendencia:"Mayor atención madrugada del lunes 12 y martes 13. Es pronóstico, NO dato observado.",
    sngr:"Estado de alertas SNGR no integrado automáticamente. Confirmar en Alertas Ecuador.",
    novedades:"Vía Alóag–Santo Domingo: intervención vial programada; cierre activo no confirmado.",
    fuentes:"Publicación oficial INAMHI, monitoreo CAP y cinco estaciones BCB-SD.",
    operativa:"Mantener comunicación con siete parroquias y reportar emergencias por ECU 911."
  };
  const app=renderContext({},{
    ok:true,report,ageMinutes:3,stale:false,source:"monitoreo",
    detailedReport:comprehensive,officialWarning:null,
    roadWarnings:[],newsSummary:"⚠️ ADVERTENCIA OFICIAL VIGENTE · texto corto de 550 caracteres"
  });
  await app.context.__test.loadCantonalReport();
  const mapping=[
    ["enosAdvertencia","advertencia"],["enosSituacion","situacion"],
    ["enosTendencia","tendencia"],["enosSngr","sngr"],
    ["enosNovedades","novedades"],["enosFuentes","fuentes"],
    ["enosOperativa","operativa"]
  ];
  for(const [id,key] of mapping)assert.equal(app.element(id).textContent,comprehensive[key]);
  assert.doesNotMatch(app.element("enosNovedades").textContent,/ADVERTENCIA OFICIAL VIGENTE/);
  assert.match(app.element("enosTendencia").textContent,/lunes 12/);
  assert.equal(app.element("enosSections").hidden,false);
  assert.equal(app.element("newsStandalone").hidden,true);
});
test("sin instrumentación, la advertencia completa continúa visible en Situación",async()=>{
  const detailedReport={
    generatedAt:now,
    advertencia:"ADVERTENCIA INAMHI N.º 79 · vigente hasta el 14 de octubre.",
    situacion:"No se dispone de lecturas recientes de las cinco estaciones ni de los SAT.",
    tendencia:"Precipitaciones previstas; no es lluvia observada.",
    sngr:"Fuente no verificada",novedades:"Vías sin estado actual confirmado.",
    fuentes:"INAMHI · publicación oficial",operativa:"Prevenir y comunicar."
  };
  const app=renderContext({},{
    ok:true,report:null,detailedReport,newsSummary:"Resumen breve",
    officialWarning:null,roadWarnings:[],
    message:"No existe último corte instrumental"
  });
  await app.context.__test.loadCantonalReport();
  assert.equal(app.element("enosSections").hidden,false);
  assert.equal(app.element("toggleReport").disabled,false);
  assert.match(app.element("enosAdvertencia").textContent,/79/);
  assert.match(app.element("cantonalStatus").textContent,/Sin corte instrumental actualizado/);
  assert.equal(app.element("cantonalMaxRain").textContent,"—");
});


test("cabecera aclara hora de consulta y hora de medición, sin confundirlas con el celular",()=>{
  const app=renderContext();
  const checked="2026-10-12T07:25:00Z"; // 02:25 Ecuador
  const observed="2026-10-12T07:20:00Z"; // 02:20 Ecuador
  app.context.__test.renderWeatherHeader({report:{generatedAt:checked,stations:[
    {id:"ambient-1",name:"San José de Alluriquín",observedAt:observed,hourlyRainMm:4.8}
  ]},ageMinutes:2,stale:false});
  const info=app.element("heroWeatherFreshness").title;
  assert.equal(app.element("heroWeatherFreshness").textContent,"En vivo · medición 12 oct 2026 · 02:20 · Ecuador");
  assert.match(info,/consulta 02:25/);
  assert.match(info,/hace 2 min/);
  assert.match(info,/medición 12 oct 2026 · 02:20/);
  assert.match(info,/última medición hace 7 min/);
  assert.match(info,/hora Ecuador/);
  assert.match(app.element("heroWeatherTime").textContent,/San José de Alluriquín\s4,8\smm\/h/);
});
test("cabecera distingue consulta antigua y el caso sin lecturas",()=>{
  const app=renderContext();
  const t="2026-10-12T07:20:00.000Z";
  app.context.__test.renderWeatherHeader({report:{generatedAt:t,stations:[
    {id:"ambient-1",name:"Santo Domingo",observedAt:t,hourlyRainMm:0}
  ]},ageMinutes:15,stale:true});
  assert.equal(app.element("mainHeader").dataset.weather,"stale");
  assert.match(app.element("heroWeatherFreshness").title,/hace 15 min/);
  assert.match(app.element("heroWeatherFreshness").textContent,/Desactualizado/);
  app.context.__test.renderWeatherHeader(null);
  assert.equal(app.element("mainHeader").dataset.weather,"unknown");
  assert.match(app.element("heroWeatherFreshness").textContent,/sin mediciones vigentes/);
});

test("encabezado en tiempo real: valores por estación y acumulado del día por separado",()=>{
  const app=renderContext();
  const t="2026-10-19T01:52:00.000Z";
  app.context.__test.renderWeatherHeader({report:{generatedAt:t,stations:[
    {id:"ambient-1",name:"Unidad Aérea RPAS - BCBSD · Ex Aeropuerto",observedAt:t,hourlyRainMm:4.32,dailyRainMm:42.42},
    {id:"ambient-2",name:"Estación X-1 Santa Martha - BCBSD",observedAt:t,hourlyRainMm:3.05,dailyRainMm:71.63},
    {id:"ambient-5",name:"Estación X-7 Santa del Toachi",observedAt:t,hourlyRainMm:3.56,dailyRainMm:51.31}
  ]},ageMinutes:1,stale:false});
  assert.equal(app.element("heroWeatherStatus").textContent,"Lluvia débil ahora · 3 estaciones");
  const text=app.element("heroWeatherTime").textContent;
  assert.match(text,/^Ex Aeropuerto\s4,3\smm\/h · Santa María del Toachi\s3,6\smm\/h · Santa Martha\s3,1\smm\/h/);
  assert.doesNotMatch(text,/Acumulado hoy:/);
  assert.match(app.element("heroWeatherFreshness").textContent,/^En vivo · medición(?:es)? \d{1,2} [a-z]{3} \d{4} · \d{2}:\d{2} · Ecuador$/);
  assert.doesNotMatch(app.element("heroWeatherFreshness").textContent,/–/);
});

test("encabezado identifica estaciones fuera del cantón (regional / otro cantón)",()=>{
  const app=renderContext();
  const t="2026-10-19T02:54:00.000Z";
  app.context.__test.renderWeatherHeader({report:{generatedAt:t,stations:[
    {id:"public-santaclara4",name:"Plan Piloto",observedAt:t,hourlyRainMm:10.8},
    {id:"ambient-1",name:"Unidad Aérea RPAS - BCBSD · Ex Aeropuerto",observedAt:t,hourlyRainMm:1.3},
    {id:"public-concordia",name:"Concordia",location:"La Concordia · estación pública complementaria",observedAt:t,hourlyRainMm:1.2}
  ]},expectedStationCount:8,ageMinutes:1,stale:false});
  const text=app.element("heroWeatherTime").textContent;
  assert.match(text,/Plan Piloto\s10,8/);
  assert.doesNotMatch(text,/Plan Piloto \(/);
  assert.match(text,/Ex Aeropuerto\s1,3/);
  assert.match(text,/\(ref\. San Jacinto del Búa\)\s1,2/);
});
test("las pestañas se abren al tocarlas y se recogen al tocarlas otra vez",async()=>{
  const app=appSource;
  assert.match(app,/function toggleTab\(name,open=\(\)=>showTab\(name\)\)/);
  assert.match(app,/if\(panel&&!panel\.hidden&&tab\?\.getAttribute\("aria-selected"\)==="true"\)\{\n\s*panel\.hidden=true;/);
  for(const [id,name] of [["tabAlerts","alerts"],["tabCantonal","cantonal"],["tabGuide","guide"],["tabHealth","health"],["tabSettings","settings"]])
    assert.match(app,new RegExp('el\\("'+id+'"\\)\\.addEventListener\\("click", \\(\\) => toggleTab\\("'+name+'"\\)\\)'));
  assert.match(app,/el\("tabMap"\)\.addEventListener\("click", \(\) => toggleTab\("map"/);
});
