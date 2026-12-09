// Decodificador mínimo de Mapbox Vector Tiles (protobuf), sin dependencias.
// Se usa para las capas Martin del Hydroviewer INAMHI (alertas por tramo y FFGS).
class Reader{
 constructor(buf,pos=0,end=buf.length){this.buf=buf;this.pos=pos;this.end=end;}
 varint(){
  let result=0,shift=0,byte;
  do{
   if(this.pos>=this.end)throw Error('MVT truncado');
   byte=this.buf[this.pos++];
   result+=(byte&0x7f)*2**shift;shift+=7;
  }while(byte&0x80);
  return result;
 }
 bytes(){const n=this.varint(),start=this.pos;this.pos+=n;if(this.pos>this.end)throw Error('MVT truncado');return [start,this.pos];}
 skip(wire){
  if(wire===0)this.varint();
  else if(wire===1)this.pos+=8;
  else if(wire===2)this.bytes();
  else if(wire===5)this.pos+=4;
  else throw Error('Tipo protobuf no admitido');
 }
}
const zigzag=n=>n%2?-(n+1)/2:n/2;
const decoder=new TextDecoder();
function value(buf,[a,b]){
 const r=new Reader(buf,a,b);let out=null;
 while(r.pos<r.end){
  const tag=r.varint(),field=tag>>3,wire=tag&7;
  if(field===1&&wire===2){const [s,e]=r.bytes();out=decoder.decode(buf.subarray(s,e));}
  else if(field===2&&wire===5){out=new DataView(buf.buffer,buf.byteOffset+r.pos,4).getFloat32(0,true);r.pos+=4;}
  else if(field===3&&wire===1){out=new DataView(buf.buffer,buf.byteOffset+r.pos,8).getFloat64(0,true);r.pos+=8;}
  else if((field===4||field===5)&&wire===0)out=r.varint();
  else if(field===6&&wire===0)out=zigzag(r.varint());
  else if(field===7&&wire===0)out=r.varint()!==0;
  else r.skip(wire);
 }
 return out;
}
function packed(buf,[a,b]){const r=new Reader(buf,a,b),out=[];while(r.pos<r.end)out.push(r.varint());return out;}
// Geometría en coordenadas de mosaico: lista de anillos/líneas/puntos.
export function geometry(commands){
 const parts=[];let x=0,y=0,i=0,current=null;
 while(i<commands.length){
  const c=commands[i++],id=c&7,count=c>>3;
  if(id===1||id===2){
   for(let k=0;k<count;k++){
    x+=zigzag(commands[i++]);y+=zigzag(commands[i++]);
    if(id===1){current=[[x,y]];parts.push(current);}else current?.push([x,y]);
   }
  }else if(id===7){if(current?.length)current.push(current[0]);}
  else throw Error('Comando de geometría inválido');
 }
 return parts;
}
export function decodeTile(input,{withGeometry=true}={}){
 const buf=input instanceof Uint8Array?input:new Uint8Array(input);
 const top=new Reader(buf),layers=[];
 while(top.pos<top.end){
  const tag=top.varint();
  if(tag>>3!==3||(tag&7)!==2){top.skip(tag&7);continue;}
  const [a,b]=top.bytes(),r=new Reader(buf,a,b);
  const layer={name:'',extent:4096,keys:[],values:[],raw:[]};
  while(r.pos<r.end){
   const t=r.varint(),f=t>>3,w=t&7;
   if(f===1&&w===2){const [s,e]=r.bytes();layer.name=decoder.decode(buf.subarray(s,e));}
   else if(f===2&&w===2)layer.raw.push(r.bytes());
   else if(f===3&&w===2){const [s,e]=r.bytes();layer.keys.push(decoder.decode(buf.subarray(s,e)));}
   else if(f===4&&w===2)layer.values.push(value(buf,r.bytes()));
   else if(f===5&&w===0)layer.extent=r.varint();
   else r.skip(w);
  }
  layer.features=layer.raw.map(span=>{
   const fr=new Reader(buf,span[0],span[1]);let tags=[],geom=[],type=0;
   while(fr.pos<fr.end){
    const t=fr.varint(),f=t>>3,w=t&7;
    if(f===2&&w===2)tags=packed(buf,fr.bytes());
    else if(f===3&&w===0)type=fr.varint();
    else if(f===4&&w===2)geom=packed(buf,fr.bytes());
    else fr.skip(w);
   }
   const properties={};
   for(let k=0;k+1<tags.length;k+=2)properties[layer.keys[tags[k]]]=layer.values[tags[k+1]];
   return {type,properties,...(withGeometry?{geometry:geometry(geom)}:{})};
  });
  delete layer.raw;delete layer.keys;delete layer.values;
  layers.push(layer);
 }
 return layers;
}
export function lonLatToTile(lon,lat,z){
 const n=2**z,rad=lat*Math.PI/180;
 return [Math.floor((lon+180)/360*n),Math.floor((1-Math.asinh(Math.tan(rad))/Math.PI)/2*n)];
}
export function tilesForBox([south,west,north,east],z){
 const [x0,y0]=lonLatToTile(west,north,z),[x1,y1]=lonLatToTile(east,south,z),out=[];
 for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)out.push([x,y]);
 return out;
}
export function tilePointToLonLat(x,y,px,py,z,extent=4096){
 const n=2**z,lon=(x+px/extent)/n*360-180;
 const lat=Math.atan(Math.sinh(Math.PI*(1-2*(y+py/extent)/n)))*180/Math.PI;
 return [lon,lat];
}
export function lonLatToTilePoint(lon,lat,x,y,z,extent=4096){
 const n=2**z,rad=lat*Math.PI/180;
 return [((lon+180)/360*n-x)*extent,((1-Math.asinh(Math.tan(rad))/Math.PI)/2*n-y)*extent];
}
// Regla par-impar sobre todos los anillos (exterior + huecos) del polígono.
export function containsPoint(rings,[px,py]){
 let inside=false;
 for(const ring of rings)for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [xi,yi]=ring[i],[xj,yj]=ring[j];
  if((yi>py)!==(yj>py)&&px<(xj-xi)*(py-yi)/(yj-yi)+xi)inside=!inside;
 }
 return inside;
}
