// Fuentes públicas complementarias. No forman parte de las cinco estaciones BCB-SD.
export const PUBLIC_WEATHER_RULES=Object.freeze({intervalMinutes:5,freshMinutes:30,futureToleranceMinutes:5});
export const PUBLIC_WEATHER_STATIONS=Object.freeze([
 Object.freeze({id:'public-garita5',slug:'e3f4a221119721b37768c367c2b77173',name:'Portón del Consejo Provincial',location:'Portón del Consejo Provincial · estación pública complementaria'}),
 Object.freeze({id:'public-santaclara4',slug:'a2101406ac61cca78648f169c0d90408',name:'Plan Piloto',location:'Plan Piloto · estación pública complementaria'}),
 Object.freeze({id:'public-concordia',slug:'161647364ac7ca07861b08f890eea265',name:'Concordia',location:'La Concordia · estación pública complementaria'}),
]);
export const publicStationSource=s=>'https://ambientweather.net/dashboard/'+s.slug+'/tiles';
export const publicStationEndpoint=s=>'https://lightning.ambientweather.net/devices?public.slug='+s.slug;
const number=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max?v:null;
const converted=(v,min,max,f)=>{const n=number(v,min,max);return n===null?null:f(n);};
export function normalizePublicStation(payload,station,now=new Date()){
 if(!PUBLIC_WEATHER_STATIONS.some(s=>s.id===station?.id&&s.slug===station.slug)||!Array.isArray(payload?.data)||payload.data.length!==1)return null;
 const row=payload.data[0],d=row?.lastData;
 if(row?.info?.slug!==station.slug||!d||typeof d!=='object'||Array.isArray(d))return null;
 const stamp=number(d.dateutc,1,8640000000000000);if(stamp===null)return null;
 const time=new Date(stamp),age=now.getTime()-stamp;
 if(!Number.isFinite(age)||age< -PUBLIC_WEATHER_RULES.futureToleranceMinutes*60000)return null;
 const c=row.info?.coords?.coords;
 const lat=number(c?.lat,-90,90),lon=number(c?.lon,-180,180);
 return {id:station.id,name:station.name,location:station.location,source:publicStationSource(station),public:true,
  observedAt:time.toISOString(),stale:age>PUBLIC_WEATHER_RULES.freshMinutes*60000,
  coordinates:lat!==null&&lon!==null?{lat,lon}:null,
  temperature:converted(d.tempf,-76,149,v=>(v-32)*5/9),humidity:number(d.humidity,0,100),
  hourlyRain:converted(d.hourlyrainin,0,1000/25.4,v=>v*25.4),
  dailyRain:converted(d.dailyrainin,0,5000/25.4,v=>v*25.4),
  dailyRainTimezone:typeof d.tz==='string'&&d.tz.length<=60?d.tz:null,
  rainRate:converted(d.rainratein,0,1000/25.4,v=>v*25.4),
  windSpeed:converted(d.windspeedmph,0,400/1.609344,v=>v*1.609344),
  windGust:converted(d.windgustmph,0,400/1.609344,v=>v*1.609344),
  uv:number(d.uv,0,25),solarRadiation:number(d.solarradiation,0,2000),
  pressure:converted(d.baromrelin,200/33.8639,1100/33.8639,v=>v*33.8639)};
}

