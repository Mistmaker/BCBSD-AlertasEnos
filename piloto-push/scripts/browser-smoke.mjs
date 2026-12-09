// Prueba aislada: datos ficticios, sin publicar ni enviar notificaciones reales.
// Requiere Playwright: npm install --no-save playwright && npx playwright install chromium
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url),{chromium}=require('playwright');
const root=fileURLToPath(new URL('../public/',import.meta.url));
const now=new Date().toISOString(),id='11111111-1111-4111-8111-111111111111';
const report={generatedAt:now,advertencia:'PRUEBA: sin advertencia simulada.',situacion:'PRUEBA: observaciones ficticias.',
  tendencia:'PRUEBA: pronóstico separado.',sngr:'PRUEBA: sin resolución simulada.',novedades:'PRUEBA: novedades ficticias.',
  fuentes:'Datos sintéticos de prueba.',operativa:'Solo ensayo de interfaz.'};
const alert={id,title:'REPORTE DIARIO DE PRUEBA',body:'Informe de prueba, sin emergencia.',publishedAt:now,
  observedAt:now,location:'Santo Domingo',source:'Prueba técnica',category:'alerta_oficial',dailyReport:true,
  level:'nuevo',recommendation:'Solo ensayo de interfaz.',report};
let failingDetail=false;
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(req.method!=='GET'){res.writeHead(405);res.end();return;}
  if(url.pathname.startsWith('/api/')){
    let status=200,data={ok:true};
    switch(url.pathname){
      case '/api/alerts/recent':data={ok:true,alerts:[alert],partial:false};break;
      case '/api/alerts/'+id:data=failingDetail?{ok:false,error:'Fallo simulado'}:{ok:true,alert};status=failingDetail?503:200;break;
      case '/api/weather-visual':data={ok:true,ageMinutes:0,stale:false,report:{generatedAt:now,stations:
        ['1','2','3','5','6'].map((n,i)=>({id:'ambient-'+n,name:'Estación de prueba '+n,location:'Sector de prueba '+n,
          observedAt:now,hourlyRainMm:i*11,rainLevel:'fuerte'}))}};break;
      case '/api/vigilancia/status':data={ok:true,lastCheckedAt:now,minutesSinceCheck:0,operational:true,sensorHealth:true,
        sourcesVerified:true,stationsChecked:5,sat2Verified:true,sat3Verified:true,newCandidates:0,acceptedPush:0,errors:[]};break;
      case '/api/official/status':data={ok:true,lastCheckedAt:now,ageMinutes:0,channel:'CAP de prueba',documents:0,errors:[]};break;
      case '/api/cantonal':data={ok:true,report,detailedReport:report,ageMinutes:0,stale:false,roadWarnings:[],officialWarning:null};break;
      case '/api/config':status=503;data={ok:false,error:'Notificaciones deshabilitadas en la prueba aislada.'};break;
      default:status=404;data={ok:false,error:'Ruta no simulada'};
    }
    res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data));return;
  }
  try{
    const path=resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
    if(!path.startsWith(root)){res.writeHead(403);res.end();return;}
    const body=await readFile(path);const types={'.html':'text/html','.js':'application/javascript','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
    res.writeHead(200,{'content-type':types[extname(path)]||'application/octet-stream',
      'content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"});res.end(body);
  }catch{res.writeHead(404);res.end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const base='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),
    args:['--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader']});
  for(const width of [390,768,1366]){
    const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'}),page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error' && /Content Security Policy|Refused to/.test(m.text()))errors.push(m.text());});
    await page.goto(base+'/?alert='+id);
    await page.locator('#selectedReportSections section').nth(6).waitFor();
    assert.equal(await page.locator('#enosSelectedTitle').textContent(),alert.title);
    assert.equal(await page.locator('#enosSelectedLevel').textContent(),'Reporte meteorológico diario BCB-SD');
    for(const tab of ['tabCantonal','tabGuide','tabHealth','tabSettings','tabAlerts']){
      await page.locator('#'+tab).click();
      assert.equal(await page.locator('#'+tab).getAttribute('aria-selected'),'true');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'Desbordamiento horizontal '+width+' '+tab);
    }
    await page.locator('#tabCantonal').click();
    await page.locator('#enosTendencia').filter({hasText:report.tendencia}).waitFor();
    if(process.env.QA_SCREENSHOTS)await page.screenshot({path:resolve(process.env.QA_SCREENSHOTS,`situacion-${width}.png`),fullPage:true});
    failingDetail=true;await page.goto(base+'/?alert='+id);
    await page.locator('#alertTitle').filter({hasText:'No se pudo abrir'}).waitFor();
    assert.equal(await page.locator('#alertSource').textContent(),'');failingDetail=false;
    assert.deepEqual(errors,[]);await context.close();
    console.log('OK: '+width+' px, cinco pestañas, siete secciones, reporte diario, error de detalle y sin errores JavaScript/CSP.');
  }
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}
