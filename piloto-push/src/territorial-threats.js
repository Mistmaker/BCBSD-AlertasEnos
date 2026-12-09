// Taxonomía editorial de incidentes: NO es un detector instrumental ni un
// dictamen geológico/hidrológico. Conserva la procedencia del reporte.
const fold=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[–—]/g,"-");

export const TERRITORIAL_TYPES=Object.freeze([
 "inundacion","deslizamiento","hundimiento","vendaval","deficit_hidrico"
]);
const rules=[
 {type:"hundimiento",name:"HUNDIMIENTO / SOCAVAMIENTO",icon:"⚠️",
  regex:/\bhundimient[oa]s?\b|\bsocavon(?:es)?\b|\bsocavamiento(?:s)?\b|\bsubsidencia\b|\bcolapso (?:de |en )?(?:calzada|suelo|terreno|pavimento)\b/},
 {type:"deslizamiento",name:"DESLIZAMIENTO / MOVIMIENTO EN MASA",icon:"⛰️",
  regex:/\bdeslizamiento(?:s)?\b|\bderrumbe(?:s)?\b|\baluvion(?:es)?\b|\bmovimientos? en masa\b|\bcaida(?:s)? de rocas\b/},
 {type:"inundacion",name:"INUNDACIÓN / DESBORDAMIENTO",icon:"🌊",
  regex:/\binundac(?:ion|iones|iones)\b|\binundad[oa]s?\b|\banegad[oa]s?\b|\bdesbord(?:amiento|o|es|aron|a|ado|ada|ados|adas)\b|\briada(?:s)?\b/},
 {type:"vendaval",name:"VENDAVAL / VIENTO FUERTE",icon:"🌬️",
  regex:/\bvendaval(?:es)?\b|\bventarron(?:es)?\b|\bvientos? huracanad[oa]s?\b|\brafagas? (?:fuertes|intensas|violentas)\b|\bvientos? fuertes? (?:provocaron|causaron|derribaron|afectaron|destrozaron)\b/},
 {type:"deficit_hidrico",name:"DÉFICIT HÍDRICO / SEQUÍA",icon:"🚰",
  regex:/\bdeficit hidrico\b|\bsequia(?:s)?\b|\bestiaje\b|\bescasez de agua\b|\bdesabastecimiento de agua\b|\bracionamiento (?:de |del )?agua\b/}
];
export function classifyTerritorialThreat(value){
 const s=fold(value);
 const result=rules.find(r=>r.regex.test(s));
 return result?{type:result.type,label:result.name,icon:result.icon}:null;
}
// Rechazar titulares que únicamente anuncian amenaza potencial, boletines,
// simulacros, recomendaciones o que niegan la ocurrencia de un evento.
export function isSpeculativeTerritorialHeadline(value){
 const s=fold(value);
 return /\b(?:pronostico|pronostican|se preve|se preven|prevencion|susceptibilidad|mapa de riesgo|simulacro|simulacion|posibles?|probables?|podrian|podria|riesgo de|alerta preventiva|posibilidad de|amenaza de|advierten que|se esperan|se espera|no se registr(?:an|aron|a)|sin (?:afectaciones|inundaciones|deslizamientos)|descartan)\b/.test(s);
}
export function isSantoDomingoTerritory(value){
 return /\bsanto domingo\b|\balluriquin\b|\bvalle hermoso\b|\bsanta maria del toachi\b|\bsan jacinto del bua\b|\bluz de america\b|\bel esfuerzo\b|\bpuerto limon\b|\blas mercedes\b|\bunion del toachi\b/.test(fold(value));
}
export function territorialRecommendation(type){
 switch(type){
  case "inundacion":return "Evita ingresar a zonas inundadas, cauces y pasos anegados. Sigue las indicaciones de las autoridades y verifica la situación local.";
  case "deslizamiento":return "Aléjate de laderas inestables y taludes con grietas o caída de material. Evita circular por el sector hasta verificar su seguridad.";
  case "hundimiento":return "No te acerques a hundimientos, socavones o márgenes inestables. Mantén distancia de seguridad y comunica la novedad al ECU 911.";
  case "vendaval":return "Aléjate de árboles y postes inestables; asegura objetos sueltos y evita estructuras afectadas. Revisa avisos oficiales.";
  case "deficit_hidrico":return "Infórmate de restricciones oficiales de agua, prioriza el consumo esencial y evita difundir horarios de racionamiento sin respaldo.";
  default:return "Revisa la fuente y sigue instrucciones de organismos competentes. No consideres un titular como confirmación operativa.";
 }
}
