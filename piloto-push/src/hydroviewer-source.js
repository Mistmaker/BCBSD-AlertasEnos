// Lectores del portal oficial del INAMHI (https://inamhi.geoglows.org/apps/hydroviewer).
// Servicios públicos verificados el 25/10/2026:
//  · Martin  mvt_hydroviewer_warnings_points  alertas por tramo, 14 días (wd01…wd14 = R0…R100)
//  · Martin  mvt_ffgs                          FFGS: humedad del suelo (asm), lluvia crítica (ffg),
//                                              lluvia prevista 24 h (fmap), riesgo de crecida 24 h (ffr)
//  · Martin  mvt_meteo_warnings                polígonos de advertencias meteorológicas
//  · API     hydroviewer/get-meteo-warnings    listado de advertencias (inicio/fin)
//  · API     hydroviewer/get-forecast-csv      caudal medio de 51 escenarios (tendencia)
//  · GeoServer satellite_based_precipitation   PERSIANN PDIR acumulado 24/72 h (mm)
import {decodeTile,tilesForBox,lonLatToTile,lonLatToTilePoint,tilePointToLonLat,containsPoint} from './mvt.js';
import {ecuadorDay,addDays} from '../public/hydro-report.js';
export const MARTIN='https://services.geoglows.org/martin';
export const API='https://services.geoglows.org/api';
export const GEOSERVER='https://services.geoglows.org/geoserver';
// Provincia completa más cabeceras de cuenca (sur, oeste, norte, este).
export const PROVINCE_BOX=[-0.75,-79.65,0.05,-78.70];
export const SANTO_DOMINGO_POINT=[-79.1754,-0.2530];
const ZOOM=9;
const HEADERS={accept:'*/*','user-agent':'BCBSD-Hydroviewer/1.0 (+https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev)'};
const LEVEL=/^R(0|2|5|10|25|50|100)$/;
async function get(read,url,{binary=false,timeout=15000}={}){
 const r=await read(url,{headers:HEADERS,signal:AbortSignal.timeout(timeout)});
 if(r.status===204||r.status===404)return null;
 if(!r.ok)throw Error('INAMHI Hydroviewer HTTP '+r.status);
 return binary?new Uint8Array(await r.arrayBuffer()):r.text();
}
// Las fechas de INAMHI vienen sin zona: son hora de Ecuador (UTC-5).
export function ecuadorStamp(text){
 const t=String(text||'').replace(' ','T');
 return Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(t)?t:t+'-05:00');
}

export function parseWarningTiles(tiles){
 const reaches={},points={},meta={};
 for(const {x,y,data} of tiles){
  if(!data?.length)continue;
  for(const layer of decodeTile(data)){
   if(layer.name!=='hydroviewer_warnings_points')continue;
   for(const f of layer.features){
    const p=f.properties,id=Number(p.comid);
    if(!Number.isInteger(id)||reaches[id])continue;
    const levels=[];
    for(let i=1;i<=14;i++){const m=String(p['wd'+String(i).padStart(2,'0')]||'').match(LEVEL);levels.push(m?Number(m[1]):0);}
    reaches[id]=levels;
    const pt=f.geometry?.[0]?.[0];
    if(pt)points[id]=tilePointToLonLat(x,y,pt[0],pt[1],ZOOM,layer.extent).map(v=>Math.round(v*1e5)/1e5);
    meta[id]={province:String(p.province||''),canton:String(p.canton||''),order:Number(p.order)||null};
   }
  }
 }
 return {reaches,points,meta};
}
export async function fetchFloodWarnings({read=fetch,now=Date.now()}={}){
 const today=ecuadorDay(now),tiles=tilesForBox(PROVINCE_BOX,ZOOM);
 for(const date of [today,addDays(today,-1),addDays(today,-2)]){
  const data=await Promise.all(tiles.map(async([x,y])=>({x,y,
   data:await get(read,`${MARTIN}/mvt_hydroviewer_warnings_points/${ZOOM}/${x}/${y}?datetime=${date}`,{binary:true})})));
  const parsed=parseWarningTiles(data);
  const provincial=Object.values(parsed.meta).filter(m=>/SANTO DOMINGO/i.test(m.province)).length;
  if(provincial>0)return {runDate:date,checkedAt:new Date(now).toISOString(),provincial,...parsed};
 }
 throw Error('Hydroviewer sin alertas publicadas en los últimos 3 días');
}
export function vigentWarnings(list,now){
 return (Array.isArray(list)?list:[]).filter(w=>w&&ecuadorStamp(w.start)<=now&&now<=ecuadorStamp(w.end))
  .map(w=>({warning:String(w.warning),type:String(w.type||''),start:String(w.start),end:String(w.end)}));
}
export async function fetchMeteoWarnings({read=fetch,now=Date.now()}={}){
 const text=await get(read,`${API}/hydroviewer/get-meteo-warnings`);
 const active=vigentWarnings(JSON.parse(text||'{}').result,now);
 // Confirmar que el polígono de la advertencia cubre la ciudad de Santo Domingo.
 const [lon,lat]=SANTO_DOMINGO_POINT,[x,y]=lonLatToTile(lon,lat,ZOOM),out=[];
 for(const w of active.slice(0,3)){
  const data=await get(read,`${MARTIN}/mvt_meteo_warnings/${ZOOM}/${x}/${y}?warning=${encodeURIComponent(w.warning)}`,{binary:true}).catch(()=>null);
  if(!data?.length){out.push({...w,coverage:'sin_poligono'});continue;}
  const pt=lonLatToTilePoint(lon,lat,x,y,ZOOM);
  const covers=decodeTile(data).some(l=>l.features.some(f=>f.type===3&&containsPoint(f.geometry,pt)));
  if(covers)out.push({...w,coverage:'provincia'});
 }
 return out;
}
export function ffgsAt(tiles,points){
 const out={};
 for(const [key,[lon,lat]] of Object.entries(points)){
  const [x,y]=lonLatToTile(lon,lat,ZOOM),data=tiles.get(x+'/'+y);
  if(!data?.length)continue;
  const pt=lonLatToTilePoint(lon,lat,x,y,ZOOM);
  for(const layer of decodeTile(data)){
   const hit=layer.features.find(f=>f.type===3&&containsPoint(f.geometry,pt));
   if(hit){
    // FFGS publica números como texto y -999 como «sin dato».
    const p=hit.properties,n=v=>{const x=Number(v);return v!==null&&v!==''&&Number.isFinite(x)&&x>-900?x:null;};
    out[key]={asm:n(p.asm),ffg:n(p.ffg),fmap:n(p.fmap),ffr:n(p.ffr),basin:p.basin??null};break;
   }
  }
 }
 return out;
}
export async function fetchFfgs({read=fetch,now=Date.now(),points}){
 const today=ecuadorDay(now),hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Guayaquil',hour:'2-digit',hourCycle:'h23'}).format(new Date(now)));
 const runs=[...['19','13','07','01'].filter(h=>Number(h)<=hour).map(h=>[today,h]),...['19','13'].map(h=>[addDays(today,-1),h])];
 const needed=[...new Set(Object.values(points).map(([lon,lat])=>lonLatToTile(lon,lat,ZOOM).join('/')))];
 for(const [date,h] of runs){
  const tiles=new Map();
  for(const t of needed){
   const data=await get(read,`${MARTIN}/mvt_ffgs/${ZOOM}/${t}?datetime=${encodeURIComponent(date+' '+h+':00:00')}`,{binary:true,timeout:20000});
   if(data?.length)tiles.set(t,data);
  }
  if(!tiles.size)continue;
  const sectors=ffgsAt(tiles,points);
  if(Object.keys(sectors).length)return {run:date+'T'+h+':00:00-05:00',sectors};
 }
 return null;
}
export function persiannValue(text){
 const v=JSON.parse(text||'{}')?.features?.[0]?.properties?.GRAY_INDEX;
 return Number.isFinite(v)&&v>=0&&v<2000?v:null;
}
function persiannUrl(lon,lat,hours,date){
 const d=0.05,layer='satellite_based_precipitation:persiann_pdir_'+hours+'h';
 return `${GEOSERVER}/satellite_based_precipitation/wms?service=WMS&version=1.1.1&request=GetFeatureInfo&layers=${layer}&query_layers=${layer}`+
  `&styles=&srs=EPSG:4326&bbox=${lon-d},${lat-d},${lon+d},${lat+d}&width=11&height=11&x=5&y=5&info_format=application/json&time=${date}T00:00:00.000Z`;
}

// GeoTIFF mínimo (GeoServer WCS 2.0.1): float32, sin compresión, en mosaicos o franjas,
// con ModelTransformation (34264) o ModelPixelScale+Tiepoint (33550/33922).
export function parseGeoTiff(input){
 const b=input instanceof Uint8Array?input:new Uint8Array(input);
 const dv=new DataView(b.buffer,b.byteOffset,b.byteLength),le=b[0]===0x49;
 const u16=o=>dv.getUint16(o,le),u32=o=>dv.getUint32(o,le);
 if(u16(2)!==42)throw Error('TIFF inválido');
 const ifd=u32(4),n=u16(ifd),tag={};
 const size={1:1,2:1,3:2,4:4,5:8,11:4,12:8,16:8};
 for(let i=0;i<n;i++){
  const e=ifd+2+i*12,id=u16(e),type=u16(e+2),count=u32(e+4),bytes=(size[type]||1)*count;
  const at=bytes<=4?e+8:u32(e+8),vals=[];
  for(let k=0;k<Math.min(count,4096);k++){
   const o=at+k*(size[type]||1);
   vals.push(type===3?u16(o):type===4?u32(o):type===12?dv.getFloat64(o,le):type===11?dv.getFloat32(o,le):type===2?b[o]:u32(o));
  }
  tag[id]=type===2?String.fromCharCode(...vals).replace(/\0+$/,''):vals;
 }
 const W=tag[256][0],H=tag[257][0];
 if((tag[259]?.[0]??1)!==1||(tag[258]?.[0])!==32||(tag[339]?.[0])!==3)throw Error('TIFF no admitido');
 const grid=new Float32Array(W*H).fill(NaN);
 const put=(x0,y0,w,h,off)=>{for(let y=0;y<h;y++)for(let x=0;x<w;x++){const X=x0+x,Y=y0+y;if(X<W&&Y<H)grid[Y*W+X]=dv.getFloat32(off+4*(y*w+x),le);}};
 if(tag[322]){const tw=tag[322][0],th=tag[323][0],across=Math.ceil(W/tw);tag[324].forEach((off,i)=>put((i%across)*tw,Math.floor(i/across)*th,tw,th,off));}
 else{const rps=tag[278]?.[0]??H;tag[273].forEach((off,i)=>put(0,i*rps,W,rps,off));}
 let t;
 if(tag[34264])t=tag[34264];
 else{const [sx,sy]=tag[33550],tp=tag[33922];t=[sx,0,0,tp[3]-tp[0]*sx,0,-sy,0,tp[4]+tp[1]*sy];}
 const nodata=tag[42113]!==undefined?Number(tag[42113]):NaN;
 return {width:W,height:H,grid,nodata,
  value(lon,lat){
   const col=Math.floor((lon-t[3])/t[0]),row=Math.floor((lat-t[7])/t[5]);
   if(col<0||row<0||col>=W||row>=H)return null;
   const v=grid[row*W+col];
   return Number.isFinite(v)&&v!==nodata&&v>=0&&v<2000?v:null;
  }};
}
function persiannCoverageUrl(hours,date){
 return `${GEOSERVER}/satellite_based_precipitation/wcs?service=WCS&version=2.0.1&request=GetCoverage`+
  `&coverageId=satellite_based_precipitation__persiann_pdir_${hours}h&subset=Long(-79.70,-78.70)&subset=Lat(-0.75,0.10)`+
  `&subset=time(%22${date}T00:00:00.000Z%22)&format=image/tiff`;
}
// Una sola descarga de la cuadrícula provincial (WCS GeoTIFF) por período; respaldo punto a punto.
export async function fetchPersiann({read=fetch,now=Date.now(),points,hours}){
 const today=ecuadorDay(now);
 for(const date of [today,addDays(today,-1)]){
  try{
   const data=await get(read,persiannCoverageUrl(hours,date),{binary:true,timeout:20000});
   if(!data||data[0]===0x3c)continue;
   const tiff=parseGeoTiff(data),values={};
   for(const [key,[lon,lat]] of Object.entries(points))values[key]=tiff.value(lon,lat);
   if(Object.values(values).some(v=>v!==null))return {date,values,method:'wcs'};
  }catch{}
 }
 return fetchPersiannPoints({read,now,points,hours});
}
async function fetchPersiannPoints({read=fetch,now=Date.now(),points,hours}){
 const today=ecuadorDay(now),entries=Object.entries(points);
 if(!entries.length)return null;
 for(const date of [today,addDays(today,-1)]){
  const probe=await get(read,persiannUrl(...entries[0][1],hours,date)).then(persiannValue).catch(()=>null);
  if(probe===null)continue;
  const values={[entries[0][0]]:probe};
  for(const [key,[lon,lat]] of entries.slice(1))
   values[key]=await get(read,persiannUrl(lon,lat,hours,date)).then(persiannValue).catch(()=>null);
  return {date,values};
 }
 return null;
}
export function parseForecastCsv(text){
 const lines=String(text||'').trim().split(/\r?\n/);
 const head=lines.shift()?.split(',')||[],ti=head.indexOf('datetime'),ai=head.indexOf('flow_avg');
 if(ti<0||ai<0)return [];
 const rows=[];
 for(const line of lines){
  const c=line.split(','),v=c[ai]===''?NaN:Number(c[ai]);
  if(Number.isFinite(v))rows.push({time:c[ti],mean:v});
 }
 return rows;
}
export async function fetchFlows({read=fetch,comid,date}){
 const text=await get(read,`${API}/hydroviewer/get-forecast-csv?comid=${comid}&date=${date}`,{timeout:20000});
 return parseForecastCsv(text);
}
