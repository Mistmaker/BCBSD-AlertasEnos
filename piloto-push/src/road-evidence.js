// Contexto vial documentado, disponible aun cuando un portal público bloquee
// temporalmente al Worker. NO es un detector de tráfico en tiempo real.
// Documentación concreta contrastada para Santo Domingo en octubre de 2026.
import {mergeLatestRoadReports,isPressReport} from "./road-discovery.js";
const ALOAG_URL="https://gptsachila.gob.ec/prefectura-coordina-acciones-para-garantizar-seguridad-vial-durante-el-feriado-del-9-de-octubre/";
const ESMERALDAS_URL="https://www.lahora.com.ec/santodomingo/socavon-en-la-avenida-esmeraldas-agrava-la-situacion-de-familias-y-comerciantes-20261011-0043.html";
export const MERCEDES_URL="https://www.teleamazonas.com/actualidad/reportajes-24horas/colapsa-mercedes-bancos-santo-domingo-130154/";
export const MERCEDES_PRIMICIAS="https://www.primicias.ec/sociedad/lluvias-rios-desbordados-cierres-vias-guayas-azuay-santo-domingo-ecuador-134695/";
export const MERCEDES_DIARIO="https://eldiario.ec/lamarea/seis-rios-se-desbordan-en-ecuador-estas-son-las-vias-afectadas-por-las-lluvias-12102026/";
export const MERCEDES_EXPIRES=Date.parse("2026-10-14T07:06:00-05:00");
export function documentedMercedes(now=new Date()){
  const received=Date.parse("2026-10-12T21:34:28-05:00");
  if(now.getTime()>=received){
    const until=Date.parse("2026-10-13T18:00:00-05:00");
    if(now.getTime()>=until)return null;
    return {id:"mercedes-bancos-colapso-20261012",kind:"ruta_alterna_anunciada",phase:"ruta_alterna_anunciada",
      revision:"mit-ruta-alterna-20261012",title:"🚦 LAS MERCEDES–LOS BANCOS · RUTA ALTERNA SEÑALADA POR MIT",
      location:"Vía Las Mercedes–Los Bancos",status:"MIT la señala como alternativa para el cierre del 13/10; no detalla restricciones del paso",
      description:"La publicación del Ministerio de Infraestructura y Transporte señala Las Mercedes–Los Bancos como ruta alterna para el cierre de Alóag–Santo Domingo del 13 de octubre, de 05:00 a 18:00.",
      source:"https://www.facebook.com/share/v/1F8h81RHuQ/",publishedAt:null,evidenceReceivedAt:new Date(received).toISOString(),
      certainty:"Captura institucional aportada por el administrador el 12/10 a las 21:34; no se recuperó automáticamente el video ni se confirmó su hora exacta de publicación.",
      basis:"comunicado MIT aportado y contrastado visualmente; no detección automática de Facebook",expiresAt:new Date(until).toISOString()};
  }
  const publishedAt="2026-10-12T07:06:00-05:00";
  if(now.getTime()<Date.parse(publishedAt)||now.getTime()>=MERCEDES_EXPIRES)return null;
  return {id:"mercedes-bancos-colapso-20261012",kind:"colapso_reportado",
    title:"🚧 LAS MERCEDES–LOS BANCOS · COLAPSO REPORTADO",
    location:"Vía Las Mercedes–Los Bancos, Santo Domingo de los Tsáchilas",
    status:"colapso reportado el 12/10; continuidad y rehabilitación posteriores sin verificar",
    description:"Teleamazonas informó el 12/10 a las 07:06 un colapso vial asociado al temporal, con vehículos afectados e interrupción del tránsito.",
    source:MERCEDES_URL,publishedAt:new Date(publishedAt).toISOString(),
    certainty:"Reporte periodístico fechado; no certifica cierre activo ni ruta habilitada en este instante.",
    basis:"documentado; no revalidado en vivo",
    corroboratingSources:now.getTime()>=Date.parse("2026-10-12T14:48:00-05:00")?
      [MERCEDES_DIARIO,MERCEDES_PRIMICIAS]:now.getTime()>=Date.parse("2026-10-12T11:10:00-05:00")?
      [MERCEDES_DIARIO]:[],expiresAt:new Date(MERCEDES_EXPIRES).toISOString()};
}
const start=Date.parse("2026-10-13T05:00:00-05:00");
const end=Date.parse("2026-10-13T18:00:00-05:00");
const expires=Date.parse("2026-10-14T10:00:00-05:00");
const est=Date.parse("2026-10-12T00:01:00-05:00");
// Registro documental del comunicado gráfico aportado por la dirección.
// NO representa la hora de publicación original de la Prefectura.
const PREFECTURA_RECEIVED=Date.parse("2026-10-13T17:34:00-05:00");
const PREFECTURA_EXPIRES=Date.parse("2026-10-16T23:59:59-05:00");
export function documentedAloagExtension(now=new Date()){
 const t=now.getTime();
 if(t<PREFECTURA_RECEIVED || t>=PREFECTURA_EXPIRES)return null;
 return {
  id:"aloag-20261013-km88-91",kind:"cierre_reportado",phase:"cierre_reportado",
  revision:"prefectura-comunicado-prorroga-km91-20261013",
  title:"🚧 ALÓAG–SANTO DOMINGO · CIERRE EXTENDIDO HASTA NUEVO AVISO",
  location:"Km 91 de la vía Alóag–Santo Domingo, tramo Unión del Toachi–KFC",
  status:"la Prefectura informa extensión del cierre hasta nuevo aviso; no se anuncia hora de reapertura",
  description:"Debido a la prolongación de trabajos en el km 91, se extiende el cierre del tramo Unión del Toachi–KFC. Se ejecuta una excavación más profunda para instalar la última alcantarilla de gran tamaño bajo la tubería matriz de agua potable. La medida busca proteger a usuarios y equipos técnicos.",
  source:"GAD Provincial Santo Domingo de los Tsáchilas — comunicado gráfico facilitado a BCB-SD",
  publishedAt:null,
  evidenceReceivedAt:new Date(PREFECTURA_RECEIVED).toISOString(),
  documentPath:"/comunicados/aloag-km91-20261013.html",
  certainty:"Comunicado gráfico de Prefectura aportado el 13/10; la imagen no indica hora de emisión. Transcripción disponible en la aplicación. La continuidad posterior debe comprobarse con la autoridad vial.",
  basis:"evidencia gráfica aportada por dirección y transcrita fielmente; no detectada mediante RSS",
  expiresAt:new Date(PREFECTURA_EXPIRES).toISOString()
 };
}
// Comunicado posterior de la Prefectura recibido como imagen el 13 de octubre.
// Hora de recepción a través del chat; no representa la hora de emisión oficial.
const ALOAG_REOPEN_RECEIVED=Date.parse("2026-10-13T21:35:00-05:00");
const ALOAG_REOPEN_EXPIRES=Date.parse("2026-10-16T23:59:59-05:00");
export function documentedAloagReopened(now=new Date()){
 const time=now.getTime();
 if(time<ALOAG_REOPEN_RECEIVED||time>=ALOAG_REOPEN_EXPIRES)return null;
 return {
  id:"aloag-20261013-km88-91",kind:"reapertura_reportada",phase:"reapertura_reportada",
  revision:"prefectura-comunicado-habilitada-km91-20261013",
  title:"✅ ALÓAG–SANTO DOMINGO · VÍA HABILITADA",
  location:"Vía Alóag–Santo Domingo, tramo Unión del Toachi–KFC",
  status:"Prefectura comunica vía habilitada y trabajos culminados en Unión del Toachi–KFC",
  description:"VÍA HABILITADA. TRABAJOS CULMINADOS en la vía Alóag–Santo Domingo, tramo Unión del Toachi–KFC.",
  // Es una imagen institucional aportada directamente. No inventar un URL
  // concreto de la publicación original que todavía no se recuperó.
  source:"GAD Provincial Santo Domingo de los Tsáchilas — comunicado gráfico recibido por BCB-SD",
  publishedAt:null,
  evidenceReceivedAt:new Date(ALOAG_REOPEN_RECEIVED).toISOString(),
  documentPath:"/comunicados/aloag-habilitada-20261013.html",
  certainty:"Comunicado gráfico atribuido a la Prefectura y aportado el 13/10. La imagen no indica fecha u hora de emisión. La circulación posterior puede variar; revisar a la autoridad vial.",
  basis:"comunicado gráfico institucional facilitado a BCB-SD; fuente original en redes no recuperada automáticamente",
  expiresAt:new Date(ALOAG_REOPEN_EXPIRES).toISOString()
 };
}
const isRecentReport=(reports,now)=>reports?.checkedAt &&
  Number.isFinite(Date.parse(reports.checkedAt)) &&
  now.getTime()-Date.parse(reports.checkedAt)>=-300000 &&
  now.getTime()-Date.parse(reports.checkedAt)<=100*60000;
export function documentedRoadReports(now=new Date()){
  const time=now.getTime();
  const mercedes=documentedMercedes(now);
  if(time<Date.parse("2026-10-11T00:00:00-05:00"))return mercedes?[mercedes]:[];
  const aloagStatus=time<start?"cierre programado para el 13/10, 05:00–18:00":
    time<=end?"horario programado en curso; ejecución real no confirmada":
    "horario anunciado finalizado; reapertura sin verificar";
  const base = time<expires?[
    {id:"aloag-20261013-km88-91",kind:"programado",
      title:"🚧 VÍA ALÓAG–SANTO DOMINGO · CIERRE PROGRAMADO",
      location:"Tramo Unión del Toachi–KFC · kilómetros 88 y 91",
      status:aloagStatus,
      description:"La Prefectura anunció trabajos para instalar cuatro alcantarillas el martes 13 de octubre, de 05:00 a 18:00. No es un cierre activo confirmado en tiempo real.",
      source:ALOAG_URL,
      publishedAt:null, // Página de Prefectura sin hora de publicación confirmada.
      expiresAt:new Date(expires).toISOString(),
      certainty:"Anuncio de la Prefectura. Confirmar posibles modificaciones antes de viajar.",
      basis:"documentado; no revalidado en vivo"},
    {id:"esmeraldas-socavon-20261009",kind:"cierre_reportado",
      title:"🚧 AVENIDA ESMERALDAS · SOCAVÓN Y TRAMO RESTRINGIDO",
      location:"Entre Hólger Polanco y Río Zamora, Niño de Belén / pasaje La Paz",
      status:"tramo reportado cerrado al 12/10 a las 00:01; continuidad y reapertura posteriores sin verificar",
      description:"El 9 de octubre se reportó un socavón que afectó la calzada. La publicación del 12 de octubre informó que seguía suspendida la circulación entre Hólger Polanco y Río Zamora.",
      source:ESMERALDAS_URL,
      publishedAt:new Date(est).toISOString(),
      expiresAt:new Date(expires).toISOString(),
      certainty:"Fuente periodística local del 12/10; no certifica el estado de tránsito en este instante.",
      basis:"documentado; no revalidado en vivo"}
  ]:[];
  const extension=documentedAloagExtension(now);
  const reopened=documentedAloagReopened(now);
  return mergeLatestRoadReports([base,extension?[extension]:[],
    reopened?[reopened]:[],mercedes?[mercedes]:[]],now);
}
export function roadReportsForSituation(live,now=new Date()){
  const documents=documentedRoadReports(now);
  if(!Array.isArray(live?.reports) || !live.reports.length)
    return documents;
  // La consulta reciente a fuente original prevalece, sin borrar otra
  // publicación documentada si uno de los dos sitios tuvo una falla.
  const valid=[];
  for(const record of live.reports){
    if(isPressReport(record,now))continue; // Sin noticias de diarios (orden 21/10/2026).
    if(!record?.id || typeof record.source!=="string" ||
       typeof record.description!=="string")continue;
    if(record.expiresAt && (!Number.isFinite(Date.parse(record.expiresAt)) ||
      now.getTime()>=Date.parse(record.expiresAt)))continue;
    if(!isRecentReport(live,now)&&!record.revision)continue;
    const publishedAt=record.publishedAt || documents.find(x=>x.id===record.id)?.publishedAt || null;
    // Noticias descubiertas automáticamente: solo las publicadas en las últimas 48 h.
    // Las actualizaciones de documentos curados (mismo id) conservan su propia vigencia.
    if(!documents.some(x=>x.id===record.id)){
      const t=Date.parse(publishedAt);
      if(!Number.isFinite(t)||now.getTime()-t>48*3600000)continue;
    }
    valid.push({...record,basis:record.basis||"fuente consultada automáticamente",publishedAt});
  }
  return mergeLatestRoadReports([documents,valid],now);
}

