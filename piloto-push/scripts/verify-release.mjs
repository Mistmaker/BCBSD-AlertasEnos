// Verificación de producción exclusivamente GET: nunca genera alertas ni cambia datos.
const base='https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev';
async function read(path){
  const res=await fetch(base+path,{cache:'no-store',signal:AbortSignal.timeout(20000)});
  if(!res.ok)throw Error('Verificación de versión: HTTP '+res.status+' en '+path);
  return res;
}
const health=await (await read('/api/health')).json();
if(health.version!=='0.2.0-audit-20261013' || !health.configured)throw Error('La versión corregida aún no está activa o le falta configuración.');
const app=await (await read('/app.js')).text();
if(!app.includes('Reporte meteorológico diario BCB-SD') || !app.includes('nextCursor'))throw Error('El navegador recibiría JavaScript anterior.');
const manifest=await (await read('/manifest.webmanifest')).json();
if(!manifest.icons.some(x=>x.sizes==='192x192') || !manifest.icons.some(x=>x.sizes==='512x512'))throw Error('Iconos PWA incompletos.');
const home=await read('/');
if(!home.headers.get('content-security-policy'))throw Error('Falta política de seguridad de contenido.');
for(const [path,marker,type] of [
  ['/hydro-report.js','hydroReportText','javascript'],
  ['/hydro-panel.js','/api/inamhi/hydro-report','javascript']
]){
 const asset=await read(path);
 if(!String(asset.headers.get('content-type')).includes(type)||!(await asset.text()).includes(marker))
  throw Error('Recurso del formato aprobado ausente o incorrecto: '+path);
}
const hydro=await(await read('/api/inamhi/hydro-report')).json();
if(hydro.ok!==true)throw Error('El reporte hidrológico INAMHI no responde correctamente.');
const monitor=await (await read('/api/vigilancia/status')).json();
const recent=await (await read('/api/alerts/recent')).json();
if(!recent.ok || !Array.isArray(recent.alerts))throw Error('Historial no consultable.');
console.log(JSON.stringify({version:health.version,configured:health.configured,interfaceUpdated:true,
  securityHeaders:true,pwaIcons:true,hydroAssetsVerified:true,recentAlerts:recent.alerts.length,lastMonitor:monitor.lastCheckedAt,
  sourcesVerified:monitor.sourcesVerified,operational:monitor.operational,notificationSent:false}));

