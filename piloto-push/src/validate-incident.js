import {validSatCrossing} from './river-notices.js';
import {dailyForecastSnapshot} from "./forecast-daily.js";
import {ecuadorDate} from "./inamhi-forecast.js";
import {weatherSnapshot} from "./weather-snapshot.js";
import {validateRainGroup} from './rain-group-validation.js';
import {validateHydroReport,hydroReportTitle,hydroReportSummary} from '../public/hydro-report.js';
// Valida estructura y prioridad de un evento entregado por un monitor que YA verificó la fuente.
// Importante: verified=true no demuestra por sí solo que el evento ocurrió.
export const CATEGORIES = Object.freeze([
  "monitoreo_inactivo", "monitoreo_recuperado", "viento", "lluvia", "radiacion_uv", "pronostico_uv", "pronostico_diario", "ascenso_sat", "alerta_oficial", "cierre_vial",
  "colapso_vial", "colapso_estructural", "accidente_grave", "otro_incidente", "actualizacion_pronostico",
  "reporte_hidrologico"
]);
export const ROAD_CATEGORIES = Object.freeze([
  "cierre_vial", "colapso_vial", "accidente_grave"
]);
export const IMPACTS = Object.freeze([
  "cierre_total", "cierre_parcial", "paso_controlado",
  "interrupcion", "riesgo_estructural", "otro_impacto"
]);
export const STATUS = Object.freeze(["activo", "restablecido"]);
export const REPORT_SECTIONS = Object.freeze([
  "advertencia", "situacion", "tendencia", "sngr", "novedades", "fuentes", "operativa"
]);
export function validateReport(report, now) {
  if (report == null) return null;
  if (!report || typeof report !== "object" || Array.isArray(report) ||
      Object.keys(report).some(key => key !== "generatedAt" && !REPORT_SECTIONS.includes(key)))
    return false;
  if (typeof report.generatedAt !== "string") return false;
  const generated = Date.parse(report.generatedAt);
  if (!Number.isFinite(generated) || generated - now > 10*60*1000 || now-generated > 24*3600*1000)
    return false;
  if (REPORT_SECTIONS.some(section => typeof report[section] !== "string" ||
      !report[section].trim() || report[section].length > 550)) return false;
  return {generatedAt: new Date(generated).toISOString(),
          ...Object.fromEntries(REPORT_SECTIONS.map(k => [k, report[k].trim()]))};
}

export const LEVELS = Object.freeze([
  "leve", "moderada", "fuerte", "muy_fuerte", "extrema",
  "alto", "muy_alto", "extremo", "umbral_superado", "ascenso_confirmado",
  "viento_aviso", "viento_precaucion", "viento_peligro", "viento_extremo",
  "rio_normal", "rio_aviso", "rio_advertencia", "rio_roja", "rio_alerta",
  "inactivo", "recuperado", "nuevo", "actualizado", "prorrogado", "finalizado", "incidente"
]);

// Nombre oficial completo de la estación en todo aviso publicado.
function fixStationNames(v){
  if(typeof v==="string")return v.replace(/\bSanta\s+del\s+Toachi\b/gi,"Santa María del Toachi");
  if(Array.isArray(v))return v.map(fixStationNames);
  if(v&&typeof v==="object"){const o={};for(const k of Object.keys(v))o[k]=fixStationNames(v[k]);return o;}
  return v;
}
export function validateIncident(data, now = Date.now()) {
  const result=validateIncidentRaw(data,now);
  return result?fixStationNames(result):result;
}
function validateIncidentRaw(data, now = Date.now()) {
  if (!data || data.verified !== true ||
      !["informativa", "alta", "critica"].includes(data.importance) ||
      !CATEGORIES.includes(data.category)) return null;

  if (data.level != null && !LEVELS.includes(data.level)) return null;
  const dailyForecast=data.category==="pronostico_diario"&&data.dailyForecast?.date===ecuadorDate(new Date(now))
    && Date.parse(data.dailyForecast.checkedAt)<=now ? dailyForecastSnapshot(data.dailyForecast,new Date(data.dailyForecast.checkedAt)):null;
  if(data.category==="pronostico_diario"&&!dailyForecast)return null;
  const report = validateReport(data.report, now);
  if (report === false) return null;
  const rainReport=data.category==='lluvia'&&data.rainReport?validateRainGroup(data.rainReport,data.observedAt):null;
  if(data.rainReport&&!rainReport)return null;
  if(data.hydroForecast)return null;
  // Reporte hidrológico provincial (Hydroviewer INAMHI): exige su estructura validada.
  const hydroReport=data.category==='reporte_hidrologico'?validateHydroReport(data.hydroReport,data.observedAt):null;
  if(data.category==='reporte_hidrologico'&&(!hydroReport||data.level!=null))return null;
  if(data.hydroReport&&data.category!=='reporte_hidrologico')return null;
  const fields = ["eventKey", "title", "body", "location", "source", "observedAt", "recommendation"];
  if (fields.some(k => typeof data[k] !== "string" || !data[k].trim() ||
      data[k].length > (k === "source" ? 800 : k === "body" || k === "recommendation" ? 350 : 150))) return null;

  const date = new Date(data.observedAt);
  if (Number.isNaN(date.getTime()) || !Number.isFinite(now)) return null;
  // Bloquear eventos viejos (>24 h) o registros más de 10 min en el futuro.
  if (now - date.getTime() > 24 * 3600 * 1000 || date.getTime() - now > 10 * 60 * 1000) return null;

  const isRoad = ROAD_CATEGORIES.includes(data.category);
  const isCollapse = data.category === "colapso_estructural";
  const needsImpact = isRoad || isCollapse;

  if (needsImpact) {
    if (typeof data.roadSection !== "string" || !data.roadSection.trim() ||
        data.roadSection.length > 180 ||
        !IMPACTS.includes(data.impact) ||
        !STATUS.includes(data.status) ||
        typeof data.verificationReference !== "string" ||
        !data.verificationReference.trim() || data.verificationReference.length > 250) return null;
  }

  const clean = value => value.trim();
  return {
    id: crypto.randomUUID(),
    category: data.category,
    importance: data.importance,
    level: data.level ?? null,
    report,
    ...(rainReport?{rainReport}:{}),
    ...(hydroReport?{hydroReport}:{}),
    ...(dailyForecast?{dailyForecast}:{}),
    ...(data.category==="lluvia"&&data.weatherSnapshot&&
       Date.parse(data.weatherSnapshot.observedAt)===date.getTime()&&weatherSnapshot(data.weatherSnapshot,data.observedAt)
       ?{weatherSnapshot:weatherSnapshot(data.weatherSnapshot,data.observedAt)}:{}),
    title: hydroReport?hydroReportTitle(hydroReport):clean(data.title),
    body: hydroReport?hydroReportSummary(hydroReport).slice(0,350):clean(data.body),
    location: clean(data.location),
    source: clean(data.source),
    observedAt: date.toISOString(),
    recommendation: clean(data.recommendation),
    roadSection: needsImpact ? clean(data.roadSection) : null,
    impact: needsImpact ? data.impact : null,
    status: needsImpact ? data.status : null,
    verificationReference: needsImpact ? clean(data.verificationReference) : null,
    ...(data.category==='ascenso_sat'&&validSatCrossing(data.satCrossing,data.observedAt)?{satCrossing:data.satCrossing}:{}),
    test: false
  };
}

// Una actualización de habilitación de vía se notifica aun si el cierre era reciente.
// Reenviar el mismo evento y estado/impacto no provoca una segunda alerta en seis horas.
export function dedupeIdentity(data) {
  const extra = ROAD_CATEGORIES.includes(data.category) || data.category === "colapso_estructural"
    ? "|" + data.status + "|" + data.impact
    : "";
  return data.eventKey + "|" + data.category + extra;
}










