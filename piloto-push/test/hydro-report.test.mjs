import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decodeTile,tilesForBox,lonLatToTile,lonLatToTilePoint} from '../src/mvt.js';
import {parseWarningTiles,fetchFloodWarnings,vigentWarnings,ffgsAt,persiannValue,parseForecastCsv,fetchFfgs,PROVINCE_BOX,ecuadorStamp} from '../src/hydroviewer-source.js';
import {buildHydroReport,hydroReportText,validateHydroReport,hydroReportTitle,hydroReportSummary,HYDRO_SECTORS,
  floodLevel,reachProbability,trendFromFlows,placeFromRow,changesSince,dayText} from '../public/hydro-report.js';
import {runHydroReport as runTask,hydroAlert,sectorPoints,HYDRO_PUBLISH_ENABLED} from '../src/hydro-report-task.js';
// Las pruebas de etapas validan la lógica de publicación; en producción está suspendida.
const runHydroReport=(env,o)=>runTask(env,{...o,forcePublish:true});
import {validateIncident,CATEGORIES} from '../src/validate-incident.js';
import {telegramMessage} from '../src/telegram-channel.js';

const fixture=name=>readFileSync(new URL('./fixtures/'+name,import.meta.url),'utf8');
const tile22=new Uint8Array(Buffer.from(fixture('hydroviewer-warnings-2026-10-22-z9-143-256.b64').trim(),'base64'));
const sd25=JSON.parse(fixture('hydroviewer-sd-2026-10-25.json'));
const extra=JSON.parse(fixture('hydroviewer-ffgs-persiann-2026-10-25.json'));
const reaches25=Object.fromEntries(sd25.rows.map(r=>[r[0],r[5].split(',').map(Number)]));
const num=v=>{const x=Number(v);return Number.isFinite(x)&&x>-900?x:null;};
const ffgs25={run:extra.ffgsRun,sectors:Object.fromEntries(Object.entries(extra.ffgs).map(([k,v])=>[k,{asm:num(v.asm),ffg:num(v.ffg),fmap:num(v.fmap),ffr:num(v.ffr)}]))};
const NOW=Date.parse('2026-10-25T13:03:00Z'); // 08:03 Ecuador
const report25=(over={})=>buildHydroReport({now:NOW,flood:{runDate:'2026-10-25',reaches:reaches25},places:extra.places,
  rain:{sectors:extra.rain},ffgs:ffgs25,meteo:[],...over});

// --- Codificador MVT mínimo para pruebas (polígonos y puntos) ---
function varint(n,out){while(n>127){out.push((n&127)|128);n=Math.floor(n/128);}out.push(n);}
const zz=n=>n<0?-2*n-1:2*n;
function field(no,wire,payload,out){varint(no*8+wire,out);if(wire===2){varint(payload.length,out);out.push(...payload);}else varint(payload,out);}
const str=s=>[...new TextEncoder().encode(s)];
function encodeLayer(name,features){
  const keys=[],values=[],body=[];
  field(15,0,2,body);field(1,2,str(name),body);
  for(const f of features){
    const tags=[];
    for(const [k,v] of Object.entries(f.properties)){
      let ki=keys.indexOf(k);if(ki<0){keys.push(k);ki=keys.length-1;}
      let vi=values.findIndex(x=>x===v);if(vi<0){values.push(v);vi=values.length-1;}
      tags.push(ki,vi);
    }
    const geom=[];let cx=0,cy=0;
    for(const ring of f.rings){
      geom.push(1|(1<<3),zz(ring[0][0]-cx),zz(ring[0][1]-cy));cx=ring[0][0];cy=ring[0][1];
      if(ring.length>1){geom.push(2|((ring.length-1)<<3));for(const [x,y] of ring.slice(1)){geom.push(zz(x-cx),zz(y-cy));cx=x;cy=y;}}
      if(f.type===3)geom.push(7|(1<<3));
    }
    const fb=[];const tb=[];for(const t of tags)varint(t,tb);field(2,2,tb,fb);field(3,0,f.type,fb);
    const gb=[];for(const g of geom)varint(g,gb);field(4,2,gb,fb);
    field(2,2,fb,body);
  }
  for(const k of keys)field(3,2,str(k),body);
  for(const v of values){const vb=[];field(1,2,str(String(v)),vb);field(4,2,vb,body);}
  field(5,0,4096,body);
  const out=[];field(3,2,body,out);return new Uint8Array(out);
}
const square=(cx,cy,r)=>[[cx-r,cy-r],[cx+r,cy-r],[cx+r,cy+r],[cx-r,cy+r]];

test('decodificador MVT reproduce el visor oficial (mosaico real 22/10/2026)',()=>{
  const [layer]=decodeTile(tile22);
  assert.equal(layer.name,'hydroviewer_warnings_points');
  assert.equal(layer.features.length,288);
  const parsed=parseWarningTiles([{x:143,y:256,data:tile22}]);
  assert.deepEqual(parsed.reaches[670073058],[0,0,2,10,0,2,0,0,0,0,0,0,0,0]);
  assert.deepEqual(parsed.points[670073058],[-78.88836,-0.24908]);
  assert.equal(parsed.meta[670073058].canton,'SANTO DOMINGO');
  assert.deepEqual(tilesForBox(PROVINCE_BOX,9).length,9);
});

test('fetchFloodWarnings usa la fecha publicada y recurre al día anterior sin inventar datos',async()=>{
  const asked=[];
  const read=async url=>{asked.push(url);
    return url.includes('datetime=2026-10-22')&&url.includes('/143/256?')?new Response(tile22):new Response(null,{status:204});};
  const flood=await fetchFloodWarnings({read,now:Date.parse('2026-10-23T14:00:00Z')});
  assert.equal(flood.runDate,'2026-10-22');
  assert.ok(flood.provincial>100);
  assert.ok(asked.every(u=>u.startsWith('https://services.geoglows.org/martin/mvt_hydroviewer_warnings_points/9/')));
  await assert.rejects(fetchFloodWarnings({read:async()=>new Response(null,{status:204}),now:Date.parse('2026-10-23T14:00:00Z')}));
});

test('clasificación operativa por sector con datos reales del 25/10/2026',()=>{
  const r=report25();
  const by=Object.fromEntries(r.sectors.map(s=>[s.key,s]));
  assert.equal(r.level,3);                                   // ALERTA: crecida repentina en la cuenca del Baba
  assert.equal(by['julio-moreno'].level,3);                  // misma cuenca FFGS: riesgo 0,92
  assert.equal(by['julio-moreno'].flashFlood,true);
  assert.equal(by['san-gabriel-baba'].level,3);
  assert.equal(by['alluriquin'].level,2);                    // estero de la parroquia con crecida de 10 años
  assert.equal(by['alluriquin'].river,'Estero cerca de Cristal de Lelia');
  assert.equal(by['alluriquin'].firstDay,'2026-10-27');
  assert.equal(by['valle-hermoso'].river,'Cristal');
  assert.equal(HYDRO_SECTORS.length,21);
  assert.deepEqual(HYDRO_SECTORS.find(s=>s.key==="julio-moreno").rivers,["Baba","Malicia"]);
  assert.deepEqual(HYDRO_SECTORS.find(s=>s.key==="nueva-esperanza").rivers,["Baba","Otongo","Tazha","Aquepí"]);
  assert.equal(by['union-toachi'].level,0);
  assert.equal(by['santa-maria-toachi'].firstDay,'2026-10-27');
  assert.equal(r.province.reaches,167);
  assert.equal(r.province.exposed,34);
  assert.ok(!r.others.some(o=>/Cristal de Lelia/.test(o.label)));     // ya pertenece al sector Alluriquín
  assert.deepEqual(r.rivers[0],{river:'Estero cerca de Cristal de Lelia',probability:'Alta',day:3,sector:'Alluriquín'});
  assert.ok(!r.rivers.some(x=>/\//.test(x.river)));
  assert.ok(validateHydroReport(r,r.checkedAt));
});

test('texto ciudadano: formato oficial, sin códigos ni períodos de retorno, dentro del límite de Telegram',()=>{
  const r=report25(),t=hydroReportText(r);
  for(const heading of ['🌊 REPORTE HIDROLÓGICO','SANTO DOMINGO DE LOS TSÁCHILAS','📅 Fecha: 25 oct 2026','🕗 Hora: 08:03',
    '📊 SITUACIÓN GENERAL','📍 SECTORES BAJO VIGILANCIA','🏞️ RÍOS CON MAYOR PROBABILIDAD DE INCREMENTO DE CAUDAL',
    '🧭 RECOMENDACIONES','🔬 JUSTIFICACIÓN HIDROLÓGICA'])assert.ok(t.includes(heading),heading);
  assert.ok(t.includes('🟠 Alluriquín — ATENCIÓN · '));
  assert.ok(t.includes('estero cerca de Cristal de Lelia, desde el mar 27 oct'));
  assert.equal(r.sectors.find(s=>s.key==='alluriquin').situation,'Crecida probable del estero cerca de Cristal de Lelia desde el mar 27 oct.');
  assert.ok(t.includes('🔴 Julio Moreno Espinosa — ALERTA · '));
  assert.ok(t.includes('🔴 San Gabriel del Baba — ALERTA · '));
  assert.ok(t.includes('⚡ Riesgo de crecida repentina (24 h): Julio Moreno Espinosa, San Gabriel del Baba, Luz de América.'));
  assert.ok(t.includes('🌧️ Lluvia estimada por satélite: hasta 48 mm en 24 h en Cooperativa Ecuador (vía Quito) y 90 mm en 72 h'));
  assert.ok(t.includes('🔺 Estero cerca de Cristal de Lelia — Alluriquín — Probabilidad: Alta (desde el mar 27 oct)'));
  assert.doesNotMatch(t,/\b6700\d{5}\b|COMID|per[ií]odo de retorno|\bR(2|5|10|25|50|100)\b|ensamble|<b>/i);
  assert.ok(t.length<=3950&&!t.endsWith('…'));
  assert.equal(hydroReportTitle(r),'🌊 REPORTE HIDROLÓGICO DIARIO · 🔴 ALERTA');
  assert.ok(hydroReportSummary(r).length<=350);
});

test('reglas de nivel: Normal, Vigilancia, Atención y Alerta',()=>{
  const z=Array(14).fill(0),d=(i,v)=>{const a=[...z];a[i]=v;return a;};
  assert.equal(floodLevel(z),0);
  assert.equal(floodLevel(d(10,2)),0);                 // señal débil lejana
  assert.equal(floodLevel(d(4,2)),1);
  assert.equal(floodLevel(d(0,2),{critical:true}),2);
  assert.equal(floodLevel(d(2,5)),2);
  assert.equal(floodLevel(d(5,10)),2);
  assert.equal(floodLevel(d(1,10)),3);
  assert.equal(floodLevel(d(2,25)),3);
  assert.equal(reachProbability(d(2,5)),'Alta');
  assert.equal(reachProbability(d(1,2)),'Moderada');
  assert.equal(reachProbability(d(9,2)),'Baja');
  assert.equal(trendFromFlows(Array.from({length:24},(_,i)=>({mean:i<8?10:14}))),'subiendo');
  assert.equal(trendFromFlows(Array.from({length:24},(_,i)=>({mean:i<8?10:8}))),'bajando');
  assert.equal(dayText('2026-10-26','2026-10-25'),'mañana');
});

test('identificación ciudadana desde el catálogo territorial',()=>{
  assert.deepEqual(placeFromRow({name:'Río Pove · Santo Domingo, Santo Domingo de los Tsáchilas',sector:'Santo Domingo, Santo Domingo de los Tsáchilas',reference:'Comunidad Chiguilpe, a 0,15 km'}),{label:'Río Pove',parish:'Santo Domingo'});
  assert.deepEqual(placeFromRow(extra.places[670074087]),{label:'Estero cerca de Cristal de Lelia',parish:'Alluriquín'});
  assert.equal(placeFromRow(null),null);
});

test('FFGS: polígono que contiene el punto del sector, sin dato -999 y texto numérico',()=>{
  const [lon,lat]=[-79.18832,-0.32767],[x,y]=lonLatToTile(lon,lat,9),[px,py]=lonLatToTilePoint(lon,lat,x,y,9);
  const data=encodeLayer('ffgs',[
    {type:3,properties:{asm:'0.9',ffg:'20.86',fmap:'30.21',ffr:'0.92',basin:'1007402142'},rings:[square(Math.round(px),Math.round(py),40)]},
    {type:3,properties:{asm:'0.5',ffg:'-999.0',fmap:'1',ffr:'-999.0',basin:'1'},rings:[square(Math.round(px)+500,Math.round(py),40)]}]);
  const out=ffgsAt(new Map([[x+'/'+y,data]]),{'julio-moreno':[lon,lat],fuera:[lon+0.02,lat]});
  assert.deepEqual(out['julio-moreno'],{asm:0.9,ffg:20.86,fmap:30.21,ffr:0.92,basin:'1007402142'});
  assert.equal(out.fuera?.ffg??null,null);
});

test('FFGS elige la última corrida disponible del día',async()=>{
  const [lon,lat]=[-79.18832,-0.32767],[x,y]=lonLatToTile(lon,lat,9),[px,py]=lonLatToTilePoint(lon,lat,x,y,9);
  const data=encodeLayer('ffgs',[{type:3,properties:{asm:'0.8',ffg:'40',fmap:'10',ffr:'0'},rings:[square(Math.round(px),Math.round(py),40)]}]);
  const asked=[];
  const read=async url=>{asked.push(decodeURIComponent(url));return url.includes(encodeURIComponent('2026-10-25 07:00:00'))?new Response(data):new Response(null,{status:204});};
  const r=await fetchFfgs({read,now:Date.parse('2026-10-25T15:00:00Z'),points:{'julio-moreno':[lon,lat]}});
  assert.equal(r.run,'2026-10-25T07:00:00-05:00');
  assert.ok(asked[0].includes('2026-10-25 07:00:00'));   // 10:00 Ecuador: aún no hay corrida de las 13
  assert.equal(r.sectors['julio-moreno'].asm,0.8);
});

test('PERSIANN, pronóstico medio y advertencias vigentes',()=>{
  assert.equal(persiannValue('{"features":[{"properties":{"GRAY_INDEX":43}}]}'),43);
  assert.equal(persiannValue('{"features":[{"properties":{"GRAY_INDEX":-9999}}]}'),null);
  const rows=parseForecastCsv(fixture('hydroviewer-flows-sample.csv'));
  assert.deepEqual(rows.map(r=>r.mean),[8.366,5.907,9.243]);
  const list=[{warning:'81',type:'Lluvias, tormentas y viento',start:'2026-10-19T15:00:00',end:'2026-10-22T23:00:00'}];
  assert.equal(vigentWarnings(list,Date.parse('2026-10-22T12:00:00-05:00')).length,1);
  assert.equal(vigentWarnings(list,Date.parse('2026-10-23T00:30:00-05:00')).length,0);
  assert.equal(ecuadorStamp('2026-10-22T23:00:00'),Date.parse('2026-10-23T04:00:00Z'));
});

test('cambios significativos para alertas extraordinarias',()=>{
  const r=report25();
  const previous={sectors:r.sectors.map(s=>({...s,level:s.key==='julio-moreno'?1:s.level,flashFlood:s.key==='luz-america'?s.flashFlood:false,
    firstDay:s.key==='santa-maria-toachi'?'2026-10-28':s.firstDay})),others:[],meteo:[{warning:'81'}]};
  const changes=changesSince(previous,r.sectors,[{warning:'82'}],r.others);
  const types=changes.map(c=>c.type);
  assert.ok(types.includes('sube_nivel'));
  assert.ok(types.includes('adelanto'));
  assert.ok(types.includes('ffgs'));
  const lloaPrev={...previous,others:[]};
  const newPoint=changesSince(lloaPrev,r.sectors,[],[{label:'Río Pove',parish:'Santo Domingo',level:2,firstDay:'2026-10-27'}]);
  assert.ok(newPoint.some(c=>c.type==='nuevo_sector'&&c.text.includes('Río Pove')));
  assert.ok(types.includes('meteo'));
  assert.equal(changesSince({sectors:r.sectors,others:r.others,meteo:[]},r.sectors,[],r.others).length,0);
});

test('aviso válido para aplicación y Telegram (texto plano completo)',()=>{
  const r=report25(),raw=hydroAlert(r);
  assert.ok(CATEGORIES.includes('reporte_hidrologico'));
  assert.equal(raw.eventKey,'publica-hidro-diario-2026-10-25');
  const alert=validateIncident(raw,NOW+1000);
  assert.ok(alert);
  assert.equal(alert.title,'🌊 REPORTE HIDROLÓGICO DIARIO · 🔴 ALERTA');
  assert.equal(alert.importance,'critica');
  const text=telegramMessage(alert);
  assert.ok(text.startsWith('🌊 REPORTE HIDROLÓGICO\nSANTO DOMINGO DE LOS TSÁCHILAS'));
  assert.ok(text.length<=4000);
  assert.equal(validateIncident({...raw,hydroReport:{...r,level:0}},NOW),null);   // nivel incoherente
  assert.equal(validateIncident({...raw,category:'lluvia'},NOW),null);
});

function memoryKV(){
  const m=new Map();
  return {m,get:async(k,t)=>{const v=m.get(k);return v==null?null:t==='json'?JSON.parse(v):v;},put:async(k,v)=>{m.set(k,v);},
    delete:async k=>{m.delete(k);},list:async()=>({keys:[]})};
}
test('etapas del Worker: recolección, reporte diario único y extraordinario solo con cambios',async()=>{
  const ALERTS=memoryKV(),env={ALERTS};
  const flood={runDate:'2026-10-25',checkedAt:new Date(NOW-3600000).toISOString(),provincial:167,reaches:reaches25,
    points:Object.fromEntries(sd25.rows.map(r=>[r[0],[r[3],r[2]]])),meta:{}};
  assert.equal(Object.keys(sectorPoints(flood)).length,HYDRO_SECTORS.length);
  await ALERTS.put('hydro:flood',JSON.stringify(flood));
  await ALERTS.put('hydro:ffgs',JSON.stringify({checkedAt:new Date(NOW-1800000).toISOString(),data:ffgs25}));
  await ALERTS.put('hydro:rain24',JSON.stringify({checkedAt:new Date(NOW-1800000).toISOString(),values:Object.fromEntries(Object.entries(extra.rain).map(([k,v])=>[k,v.h24]))}));
  const published=[];
  const publish=async alert=>{published.push(alert);return {ok:true,alertId:'id-'+published.length};};
  // 07:21 Ecuador: aún no se emite el diario.
  let r=await runHydroReport(env,{now:Date.parse('2026-10-25T12:21:00Z'),publish,stage:'report'});
  assert.equal(r.published,false);
  // 08:03: reporte diario.
  r=await runHydroReport(env,{now:NOW,publish,stage:'report'});
  assert.equal(r.kind,'diario');assert.equal(published.length,1);
  assert.ok(validateIncident(published[0],NOW+1000));
  // Misma información a las 10:21: sin notificación.
  r=await runHydroReport(env,{now:Date.parse('2026-10-25T15:21:00Z'),publish,stage:'report'});
  assert.equal(r.published,false);assert.equal(published.length,1);
  // Nueva crecida en Unión del Toachi: alerta extraordinaria.
  const worse={...flood,reaches:{...reaches25,670108901:[0,10,5,0,0,0,0,0,0,0,0,0,0,0]}};
  await ALERTS.put('hydro:flood',JSON.stringify(worse));
  r=await runHydroReport(env,{now:Date.parse('2026-10-25T16:21:00Z'),publish,stage:'report'});
  assert.equal(r.kind,'extraordinario');assert.equal(r.level,3);
  const extraAlert=published[1];
  assert.equal(extraAlert.importance,'critica');
  assert.ok(extraAlert.hydroReport.changes.some(c=>c.text.includes('La Unión del Toachi: sube a ALERTA')));
  assert.ok(hydroReportText(extraAlert.hydroReport).startsWith('🚨 ALERTA HIDROLÓGICA EXTRAORDINARIA'));
  const stored=JSON.parse(ALERTS.m.get('hydro:report'));
  assert.equal(stored.kind,'extraordinario');
});

test('ruta antigua corregida: el Worker ya no consulta la dirección inexistente',()=>{
  const worker=readFileSync(new URL('../src/worker.js',import.meta.url),'utf8');
  assert.doesNotMatch(worker,/flood-warnings\?date/);
  assert.match(worker,/\/api\/inamhi\/hydro-report/);
  const source=readFileSync(new URL('../src/hydroviewer-source.js',import.meta.url),'utf8');
  assert.match(source,/'user-agent':'BCBSD-Hydroviewer\/1\.0/);
});

test('cuencas altas fuera de la provincia: aviso aguas arriba sin elevar el nivel provincial (datos reales 25/10/2026)',()=>{
  const lloa={670066914:[5,10,10,10,100,100,100,50,100,50,10,5,2,2],670067938:[2,2,25,2,100,100,100,50,25,25,10,2,0,2],
    670059753:[0,0,0,0,10,0,0,0,0,0,0,0,0,0],670037231:[0,0,10,0,2,0,0,0,0,0,0,0,0,0]};
  const places={...extra.places,
    670066914:{name:'Curso de agua · Lloa, Pichincha · cerca de Rayoloma',sector:'Lloa, Pichincha',reference:'Rayoloma, a 0,2 km'},
    670067938:{name:'Curso de agua · Lloa, Pichincha · cerca de Chalguayacu',sector:'Lloa, Pichincha',reference:'Chalguayacu, a 0,3 km'},
    670059753:{name:'Curso de agua · Manuel Cornejo Astorga (Tandapi), Pichincha · cerca de Illolan',sector:'Manuel Cornejo Astorga (Tandapi), Pichincha',reference:'Illolan, a 0,1 km'},
    670037231:{name:'Curso de agua · Sigchos, Cotopaxi · cerca de La Chala',sector:'Sigchos, Cotopaxi',reference:'La Chala, a 0,1 km'}};
  const meta={670066914:{province:'PICHINCHA'},670067938:{province:'PICHINCHA'},670059753:{province:'PICHINCHA'},670037231:{province:'COTOPAXI'}};
  const r=report25({flood:{runDate:'2026-10-25',reaches:{...reaches25,...lloa},meta},places});
  assert.equal(r.level,report25().level);                   // lo de Lloa no modifica el nivel provincial
  assert.ok(r.sectors.every((s,i)=>s.level===report25().sectors[i].level));
  assert.deepEqual(r.upstream[0],{parish:'Lloa',level:3,count:2,firstDay:'2026-10-26'});
  assert.ok(r.upstream.some(u=>u.parish==='Tandapi'&&u.level===2&&u.firstDay==='2026-10-29'));
  assert.ok(r.upstream.some(u=>u.parish==='Sigchos'));
  assert.ok(!r.others.some(o=>/Rayoloma|Chalguayacu/.test(o.label)));
  const t=hydroReportText(r);
  assert.ok(t.includes('⛰️ CUENCAS ALTAS DEL TOACHI Y PILATÓN (fuera de la provincia)'));
  assert.ok(t.includes('🔴 Lloa: crecida fuerte prevista en 2 esteros desde mañana.'));
  assert.ok(validateHydroReport(r,r.checkedAt));
  const prev={sectors:r.sectors,others:r.others,meteo:[],upstream:[]};
  assert.ok(changesSince(prev,r.sectors,[],r.others,r.upstream).some(c=>c.type==='cuenca_alta'&&c.text.includes('Lloa')));
});

test('sin reporte diario fuera de la mañana y corrección única del reporte con tramos de otra provincia',async()=>{
  const ALERTS=memoryKV(),env={ALERTS};
  const night=Date.parse('2026-10-26T02:21:00Z'); // 21:21 Ecuador del 25 oct
  const flood={runDate:'2026-10-25',checkedAt:new Date(night-600000).toISOString(),provincial:167,reaches:reaches25,
    points:Object.fromEntries(sd25.rows.map(r=>[r[0],[r[3],r[2]]])),meta:{}};
  await ALERTS.put('hydro:flood',JSON.stringify(flood));
  const published=[];const publish=async a=>{published.push(a);return {ok:true,alertId:'x'+published.length};};
  let r=await runHydroReport(env,{now:night,publish,stage:'report'});
  assert.equal(r.published,false);                         // 21:21: no se emite diario
  // Estado de la versión anterior (sin upstream) con ALERTA por esteros de Lloa.
  await ALERTS.put('hydro:published',JSON.stringify({checkedAt:'2026-10-26T02:03:00.000Z',date:'2026-10-25',kind:'diario',level:3,
    sectors:[],others:[{label:'Estero cerca de Rayoloma',level:3,firstDay:'2026-10-26'}],meteo:[]}));
  await ALERTS.put('hydro:daily:2026-10-25',JSON.stringify({checkedAt:'2026-10-26T02:03:00.000Z'}));
  r=await runHydroReport(env,{now:night,publish,stage:'report'});
  assert.equal(r.kind,'correccion');
  const alert=validateIncident(published[0],night+1000);
  assert.ok(alert);
  assert.match(alert.title,/^✅ CORRECCIÓN · REPORTE HIDROLÓGICO · /);
  const text=telegramMessage(alert);
  assert.ok(text.includes('Reemplaza al reporte de las 21:03: incluyó esteros de Lloa (Pichincha), fuera de la provincia.'));
  assert.doesNotMatch(text,/Rayoloma/);
  r=await runHydroReport(env,{now:night+3600000,publish,stage:'report'});
  assert.equal(published.length,1);                         // la corrección no se repite
});

test('sin nombres por cercanía: un tramo solo recibe nombre de río verificado (catálogo o IGM)',()=>{
  const points={1:[-79.0205,-0.3405],2:[-79.39,0.081]};
  const reaches={...reaches25,1:[0,0,10,0,0,0,0,0,0,0,0,0,0,0],2:[0,2,0,0,0,0,0,0,0,0,0,0,0,0]};
  const r=report25({flood:{runDate:'2026-10-25',reaches,points}});
  assert.ok(!r.others.some(o=>o.label==='Río Toachi'||o.label==='Río Quinindé'));
  const by=Object.fromEntries(r.sectors.map(s=>[s.key,s]));
  assert.deepEqual(by['santa-maria-toachi'].rivers,['Toachi Grande','Baba','Bimbe','Damas']);
  assert.deepEqual(by['union-toachi'].rivers,['Toachi','Pilatón']);
  assert.equal(by['union-toachi'].name,'La Unión del Toachi');
});

test('matriz de ríos por sector según el administrador (26/10/2026)',()=>{
  const by=Object.fromEntries(HYDRO_SECTORS.map(s=>[s.key,s.rivers]));
  assert.deepEqual(by['el-esfuerzo'],['Baba','El Bolo','Ila']);
  assert.deepEqual(by['puerto-limon'],['Copal','Salgana','Peripa','Congoma','El Poste','Sandima']);
  assert.deepEqual(by['valle-hermoso'],['Toachi','Blanco','Cristal','Mulaute','Meme Chico','Las Juntas','Como Hacemos']);
  assert.deepEqual(by['nuevo-israel'],['Pupusá','Cajones','Guichipe','Copal']);
  assert.deepEqual(by['puerto-nuevo'],['Mulaute','El Dorado','de las Damas']);
  assert.deepEqual(by['ciudad-santo-domingo'],['Pupusá','Pove','Verde','Peripa','Code','Chiguilpe','Chila Grande','Chila Chico','Estero Penipe']);
  assert.deepEqual(by['mar-tranquilidad'],['Mulaute']);
});

test('FFGS crecida repentina: río Baba en ALERTA con datos reales (riesgo 0,92; lluvia prevista 145 % de la crítica)',()=>{
  const r=report25();
  const by=Object.fromEntries(r.sectors.map(s=>[s.key,s]));
  assert.equal(by['san-gabriel-baba'].level,3);
  assert.equal(by['san-gabriel-baba'].situation,'Riesgo alto de crecida repentina y desbordamiento del río Baba en las próximas 24 horas.');
  assert.equal(by['luz-america'].level,3);                  // riesgo 0,75
  assert.match(by['julio-moreno'].situation,/del río Baba en las próximas 24 horas/);
  assert.match(by['luz-america'].situation,/del río Baba en las próximas 24 horas/);
  assert.equal(r.level,3);
  assert.ok(hydroReportText(r).includes('🔴 San Gabriel del Baba'));
});

test('subida a ALERTA sin esperar 2 horas (caso río Baba 25/10/2026 21:33)',async()=>{
  const ALERTS=memoryKV(),env={ALERTS};
  const now=Date.parse('2026-10-26T02:33:00Z');
  const flood={runDate:'2026-10-25',checkedAt:new Date(now-1800000).toISOString(),provincial:167,reaches:reaches25,
    points:Object.fromEntries(sd25.rows.map(r=>[r[0],[r[3],r[2]]])),meta:{}};
  await ALERTS.put('hydro:flood',JSON.stringify(flood));
  await ALERTS.put('hydro:ffgs',JSON.stringify({checkedAt:new Date(now-1200000).toISOString(),data:ffgs25}));
  // Último publicado: versión anterior (sin upstream), 30 min antes, con el Baba en NORMAL.
  await ALERTS.put('hydro:published',JSON.stringify({checkedAt:'2026-10-26T02:03:00.000Z',date:'2026-10-25',kind:'diario',level:3,
    sectors:HYDRO_SECTORS.map(s=>({key:s.key,level:0,firstDay:null,flashFlood:false,rain24:null})),others:[],meteo:[]}));
  await ALERTS.put('hydro:daily:2026-10-25',JSON.stringify({checkedAt:'2026-10-26T02:03:00.000Z'}));
  const published=[];
  const r=await runHydroReport(env,{now,publish:async a=>{published.push(a);return {ok:true,alertId:'b'};},stage:'report'});
  assert.equal(r.kind,'extraordinario');
  const alert=validateIncident(published[0],now+1000);
  assert.ok(alert);
  const text=telegramMessage(alert);
  assert.ok(text.startsWith('🚨 ALERTA HIDROLÓGICA EXTRAORDINARIA'));
  assert.ok(text.includes('🔴 San Gabriel del Baba: sube a ALERTA.'));
  assert.ok(text.includes('🔴 San Gabriel del Baba — ALERTA · ➡️ Estable · crecida repentina del río Baba (24 h) ⚡'));
  assert.equal(alert.hydroReport.sectors.find(s=>s.key==='san-gabriel-baba').situation,'Riesgo alto de crecida repentina y desbordamiento del río Baba en las próximas 24 horas.');
  assert.ok(text.includes('Reemplaza al reporte de las 21:03: incluyó esteros de Lloa (Pichincha), fuera de la provincia.'));
  assert.ok(text.length<=4000);
});

test('publicación activa: el reporte diario sale por la tarea programada del Worker',async()=>{
  assert.equal(HYDRO_PUBLISH_ENABLED,true);
  const ALERTS=memoryKV(),env={ALERTS};
  const flood={runDate:'2026-10-25',checkedAt:new Date(NOW-600000).toISOString(),provincial:167,reaches:reaches25,points:{},meta:{}};
  await ALERTS.put('hydro:flood',JSON.stringify(flood));
  const sent=[];
  const r=await runTask(env,{now:NOW,publish:async a=>{sent.push(a);return {ok:true,alertId:'d1'};},stage:'report'});
  assert.equal(r.published,true);assert.equal(r.kind,'diario');assert.equal(sent.length,1);
  assert.ok(validateIncident(sent[0],NOW+1000));
  const again=await runTask(env,{now:NOW+3600000,publish:async a=>{sent.push(a);return {ok:true};},stage:'report'});
  assert.equal(again.published,false);assert.equal(sent.length,1);   // un solo diario por día
});

test('recomendaciones: ciudadanía y personal de emergencia; canales oficiales, ECU-911, planes y mochila siempre presentes',()=>{
  for(const level of [0,1,2,3]){
    const r={...report25(),level,sectors:report25().sectors.map(s=>({...s,level:Math.min(s.level,level)}))};
    const t=hydroReportText(r);
    for(const must of ['🧭 RECOMENDACIONES PARA LA CIUDADANÍA','🚒 PERSONAL DE EMERGENCIA (BCB-SD · COE · SNGR)',
      '📻 Infórmese solo por canales oficiales (BCB-SD, SNGR, INAMHI)','📞 En caso de emergencia llame al ECU-911',
      '📡 Enlace permanente con ECU-911 y SNGR','mochila de emergencia','plan familiar'])assert.ok(t.includes(must),level+': '+must);
    assert.ok(t.length<=3900);
  }
  const alerta=hydroReportText(report25());
  assert.ok(alerta.includes('🚨 Si las autoridades ordenan evacuar'));
  assert.ok(alerta.includes('plan comunitario de emergencias'));
});

test('la página principal no usa scripts en línea (la CSP script-src self los bloquea) y permite la animación oficial INAMHI',()=>{
  const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
  const inline=[...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].filter(m=>m[1].trim());
  assert.equal(inline.length,0);
  assert.match(html,/<script type="module" src="\/hydro-panel\.js"><\/script>/);
  const headers=readFileSync(new URL('../public/_headers',import.meta.url),'utf8');
  assert.match(headers,/img-src 'self' data: https:\/\/www\.inamhi\.gob\.ec;/);
  assert.match(readFileSync(new URL('../public/hydro-panel.js',import.meta.url),'utf8'),/\/api\/inamhi\/hydro-report/);
});

test('PERSIANN por WCS: GeoTIFF en mosaicos (big-endian, float32) leído en el punto de cada sector',async()=>{
  const {parseGeoTiff,fetchPersiann}=await import('../src/hydroviewer-source.js');
  // 3×2 celdas de 0,04° desde (-79,68; 0,08), un mosaico 4×2, sin dato -99.
  const W=3,H=2,TW=4,TH=2,vals=[10,20,30,40,50,-99];
  const entries=[[256,3,1,W],[257,3,1,H],[258,3,1,32],[259,3,1,1],[322,3,1,TW],[323,3,1,TH],[324,4,1,0],[325,4,1,TW*TH*4],[339,3,1,3],[34264,12,16,0],[42113,2,4,0]];
  const ifdSize=2+entries.length*12+4,extra=16*8+4,data=TW*TH*4;
  const buf=new ArrayBuffer(8+ifdSize+extra+data),dv=new DataView(buf),u8=new Uint8Array(buf);
  u8.set([0x4d,0x4d]);dv.setUint16(2,42);dv.setUint32(4,8);dv.setUint16(8,entries.length);
  const mtOff=8+ifdSize,ndOff=mtOff+128,tileOff=ndOff+4;
  entries.forEach(([id,type,count,val],i)=>{const e=10+i*12;dv.setUint16(e,id);dv.setUint16(e+2,type);dv.setUint32(e+4,id===34264?16:count);
    if(id===324)dv.setUint32(e+8,tileOff);else if(id===34264)dv.setUint32(e+8,mtOff);else if(id===42113){dv.setUint32(e+4,4);u8.set([45,57,57,0],e+8);}
    else if(type===3)dv.setUint16(e+8,val);else dv.setUint32(e+8,val);});
  [0.04,0,0,-79.68,0,-0.04,0,0.08,0,0,0,0,0,0,0,1].forEach((v,i)=>dv.setFloat64(mtOff+i*8,v));
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)dv.setFloat32(tileOff+4*(y*TW+x),vals[y*W+x]);
  const t=parseGeoTiff(new Uint8Array(buf));
  assert.equal(t.value(-79.67,0.07),10);
  assert.equal(t.value(-79.59,0.07),30);
  assert.equal(t.value(-79.63,0.03),50);
  assert.equal(t.value(-79.59,0.03),null);   // sin dato
  assert.equal(t.value(-78.0,0.0),null);     // fuera de la cuadrícula
  const asked=[];
  const r=await fetchPersiann({read:async url=>{asked.push(url);return new Response(buf);},now:Date.parse('2026-10-25T16:00:00Z'),
    points:{a:[-79.67,0.07],b:[-79.63,0.03]},hours:24});
  assert.deepEqual(r,{date:'2026-10-25',values:{a:10,b:50},method:'wcs'});
  assert.equal(asked.length,1);              // una sola solicitud para todos los sectores
});

test('sin prioridad fija: los sectores se ordenan por el pronóstico del día',()=>{
  assert.ok(HYDRO_SECTORS.every(s=>!('priority' in s)));
  const r=report25();
  assert.ok(r.sectors.every(s=>!('priority' in s)));
  for(let i=1;i<r.sectors.length;i++)assert.ok(r.sectors[i-1].level>=r.sectors[i].level);
  assert.equal(r.sectors[0].level,3);
});

test('orden por pronóstico hidrometeorológico Hydroviewer además de la lluvia',async()=>{
  const {byForecast}=await import('../public/hydro-report.js');
  const base={level:1,flashFlood:false,trend:'estable',firstDay:'2026-10-27',rain24:40,rain72:80};
  const lluvia={...base,key:'a',hydro:{peak:2,exposed:1,ffr:0.1}};
  const crecida={...base,key:'b',rain24:5,rain72:10,hydro:{peak:10,exposed:3,ffr:0.2}};
  assert.deepEqual([lluvia,crecida].sort(byForecast).map(s=>s.key),['b','a']);
  const ffr={...base,key:'c',rain24:0,hydro:{peak:2,exposed:1,ffr:0.6}};
  assert.deepEqual([lluvia,ffr].sort(byForecast).map(s=>s.key),['c','a']);
  const r=report25();
  assert.ok(r.sectors.every(s=>Number.isFinite(s.hydro.peak)&&Number.isInteger(s.hydro.exposed)));
  assert.ok(!/R\d|período de retorno|periodo de retorno/i.test(hydroReportText(r)));
});

test('mensaje acortado: sin títulos vacíos y plural correcto',()=>{
  const r=report25(),t=hydroReportText(r);
  assert.ok(!/OTROS PUNTOS DE LA PROVINCIA<\/b>\n\n|OTROS PUNTOS DE LA PROVINCIA\n\n/.test(t));
  assert.ok(!t.includes('sector(es)'));
  assert.ok(t.includes('Hay riesgo de crecidas repentinas en 3 sectores.'));
});

test('justificación: cuenta solo los tramos que el Hydroviewer asigna a la provincia',()=>{
  const reaches={...reaches25,900001:[5,5,5,5,5,5,5,5,5,5,5,5,5,5],900002:[0,0,0,0,0,0,0,0,0,0,0,0,0,0]};
  const meta={...Object.fromEntries(Object.keys(reaches25).map(id=>[id,{province:'SANTO DOMINGO DE LOS TSACHILAS'}])),
    900001:{province:'PICHINCHA'},900002:{province:'MANABI'}};
  const r=report25({flood:{runDate:'2026-10-25',reaches,meta}});
  assert.equal(r.province.reaches,167);
  assert.equal(r.province.exposed,report25().province.exposed);
});

test('reporte: lecturas horarias INAMHI desde 0,1 mm y umbral de aviso de 20 mm/h, sin crear avisos',async()=>{
  const {inamhiReadings,INAMHI_ALERT_MM_H}=await import('../public/hydro-report.js');
  const {MIN_RAIN_NOTIFICATION_MM_H}=await import('../src/rain-group.js');
  assert.equal(INAMHI_ALERT_MM_H,MIN_RAIN_NOTIFICATION_MM_H);
  const hour='2026-10-25T13:00:00.000Z',st=(name,location,hourlyRain,extra={})=>({name,location,hourlyRain,observedAt:hour,status:'activo',stale:false,...extra});
  const status={checkedAt:'2026-10-25T13:01:00.000Z',stations:[
    st('La Palma · M1262 · INAMHI','Parte alta de Alluriquín',22.4),st('MET Baba · M5282 · CELEC-EP','Los Cristales, al este de Julio Moreno',0.1),
    st('San Miguel · M5291 · CELEC-EP','Referencia Puerto Limón',0.09),st('MET Toachi · M5283 · CELEC-EP','Santa María del Toachi',5,{status:'sin_datos_recientes',stale:true}),
    st('San Bernabé · M1190 · PROYECTO ADAPTACLIMA','Parte alta de Valle Hermoso',0)]};
  const s=inamhiReadings(status,NOW);
  assert.equal(s.transmitting,4);assert.deepEqual(s.readings.map(x=>x.name),['La Palma','MET Baba']);
  assert.equal(inamhiReadings({...status,checkedAt:'2026-10-25T12:00:00.000Z'},NOW),null); // consulta vieja: no se muestra
  const r=report25({stations:s}),t=hydroReportText(r);
  assert.ok(t.includes('🌧️ Estaciones INAMHI (lluvia de la última hora): La Palma (Parte alta de Alluriquín) 22,4 mm · MET Baba (Los Cristales, al este de Julio Moreno) 0,1 mm.'));
  assert.ok(t.includes('⚠️ Sobre el umbral de aviso de lluvia (20 mm/h): La Palma.'));
  assert.ok(validateHydroReport(r,r.checkedAt));
  assert.deepEqual(r.changes,report25().changes);                          // las lecturas no generan cambios ni avisos
  const dry=hydroReportText(report25({stations:inamhiReadings({...status,stations:status.stations.map(x=>({...x,hourlyRain:0}))},NOW)}));
  assert.ok(dry.includes('🌧️ Estaciones INAMHI: sin lluvia en la última hora (4 de 5 transmitiendo).'));
});
