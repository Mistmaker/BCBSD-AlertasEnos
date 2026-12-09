// Añade la ubicación al nombre original sin cambiar la identidad del sensor.
// Correcciones de nombres registrados de forma incompleta en la fuente.
export function fixStationName(name){
  return String(name||"").replace(/\bSanta\s+del\s+Toachi\b/gi,"Santa María del Toachi");
}
export function stationDisplayName(id,name){
  const original=fixStationName(String(name||"").trim()).slice(0,85);
  return id==="ambient-1"&&!/ex\s+aeropuerto/i.test(original)?original+" · Ex Aeropuerto":original;
}

// Alcance territorial: estaciones FUERA del cantón Santo Domingo. Se muestran
// siempre identificadas para no confundirlas con lluvia dentro del cantón.
// Concordia (Monterrey, La Concordia) se usa como referencia de San Jacinto del Búa.
// Los Bancos y Mindo (Pichincha) se retiraron del monitoreo el 18/10/2026.
export const EXTERNAL_STATIONS=Object.freeze({'public-concordia':'ref. San Jacinto del Búa'});
export function isCantonalStation(id){return !EXTERNAL_STATIONS[id];}
export function scopedStationName(id,name){
  const base=stationDisplayName(id,name),tag=EXTERNAL_STATIONS[id];
  return tag&&!base.includes('('+tag+')')?base+' ('+tag+')':base;
}
