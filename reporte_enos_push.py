"""Reporte ENOS por aviso: contexto comprobado sin inventar ausencia de incidentes ni pronóstico."""
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

EC = ZoneInfo("America/Guayaquil")
RAIN_NAMES = {1:"leve", 2:"moderada", 3:"fuerte", 4:"muy fuerte", 5:"extrema"}
STATIONS = {"ambient-1", "ambient-2", "ambient-3", "ambient-5", "ambient-6"}
INCIDENT_TYPES = {"otro_incidente", "cierre_vial", "colapso_vial", "colapso_estructural",
                  "accidente_grave", "inundacion", "deslizamiento", "aluvion", "socavamiento",
                  "socavon"}


def rain_rank(mm):
    return 0 if mm <= 0 else 5 if mm >= 70 else 4 if mm >= 42 else 3 if mm >= 20 else 2 if mm >= 11 else 1


def safe(text, limit=550):
    """Cortar texto al límite de la notificación sin dejar palabras a medias."""
    value = " ".join(str(text or "").split())
    if len(value) <= limit:
        return value
    cut = value[:max(0, limit - 1)]
    last_space = cut.rfind(" ")
    if last_space >= max(0, limit - 75):
        cut = cut[:last_space]
    return cut.rstrip(" ,;:.") + "…"


def event_text(alert, limit=250):
    return safe(alert.get("title", ""), 80) + " · " + safe(alert.get("body", ""), limit - 85)


def build_report(alert, events, state_before, state_after, status, official_status, now):
    """Devuelve 7 secciones. 'Sin novedad nueva' jamás significa 'sin amenaza'.

    Los datos del estado actual se usan solo si la validación ya confirmó las lecturas.
    'Tendencia' describe cambio de acumulados horarios; no un pronóstico futuro.
    """
    if now.tzinfo is None:
        raise ValueError("reporte sin zona horaria")

    rain = []
    trends = []
    for sid in sorted(STATIONS):
        if status.get(sid) != "lectura verificada":
            continue
        current = state_after.get("rain", {}).get(sid, {})
        mm = current.get("last_mm_h")
        stamp = current.get("last_observed")
        if not isinstance(mm, (float, int)) or not isinstance(stamp, str):
            continue
        try:
            observed = datetime.fromisoformat(stamp)
            if observed.tzinfo is None or now - observed > timedelta(minutes=30):
                continue
        except ValueError:
            continue
        station_name = safe(current.get("station_name") or sid, 85)
        rain.append(f"{station_name}: {mm:.1f} mm " +
                    (f"({RAIN_NAMES[rain_rank(mm)]})" if mm > 0 else "(sin precipitación registrada)"))
        old = state_before.get("rain", {}).get(sid, {})
        prior = old.get("last_mm_h")
        prior_stamp = old.get("last_observed")
        if not isinstance(prior, (int, float)) or not isinstance(prior_stamp, str):
            continue
        try:
            earlier = datetime.fromisoformat(prior_stamp)
            gap = observed - earlier
        except ValueError:
            continue
        if timedelta(0) < gap <= timedelta(hours=2):
            word = "aumentó" if mm > prior else "disminuyó" if mm < prior else "no varió"
            trends.append(f"{station_name}: {word} de {prior:.1f} a {mm:.1f} mm acumulados en la última hora")

    sat = []
    for locid, label in (("101", "SAT 2"), ("102", "SAT 3")):
        if status.get(label) == "lectura verificada":
            lvl = state_after.get("sat", {}).get(locid, {}).get("last_level")
            if isinstance(lvl, (float, int)):
                sat.append(f"{label}: {lvl:.2f} m (lectura, no desbordamiento confirmado)")

    now_events = [e[3] for e in events if len(e) >= 4 and isinstance(e[3], dict)]
    official = [e for e in now_events if e.get("category") == "alerta_oficial"]
    snrg = [e for e in now_events if "SNGR" in str(e.get("title", "") + " " + e.get("source", "")).upper()]
    incidents = [e for e in now_events if e.get("category") in INCIDENT_TYPES]

    active_official = [e for e in official if e.get("level") != "finalizado"]
    finished = [e for e in official if e.get("level") == "finalizado"]
    advert = (" | ".join(event_text(e) for e in active_official[:2]) if active_official else
              "Fin/cancelación oficial comunicado: " + " | ".join(event_text(e) for e in finished[:1]) if finished else
              "Sin nueva advertencia vigente confirmada en este corte. Comprobar el portal INAMHI/SNGR; no implica ausencia de riesgo.")

    valid_stations = sum(status.get(sid) == "lectura verificada" for sid in STATIONS)
    situacion = ("Lluvia acumulada en la última hora (estaciones BCB-SD): " + "; ".join(rain[:5]) if rain else
                 "No se pudo verificar ninguna estación meteorológica en este corte." if not valid_stations else
                 "Las estaciones verificadas no muestran acumulado horario positivo; pueden existir lluvias en otros sectores.")
    if sat:
        situacion += ". Niveles: " + "; ".join(sat)
    situacion += ". No extrapolar estas estaciones a todo Santo Domingo."

    tendencia = ("Variación de acumulados horarios observados: " + "; ".join(trends[:3]) +
                 ". No constituye pronóstico." if trends else
                 "Sin dos mediciones distintas y cercanas suficientes para establecer variación. Consultar pronóstico oficial INAMHI.")

    snrg_verified = any(isinstance(official_status.get(k), dict) and
                        official_status[k].get("status") == "consultada"
                        for k in ("SNGR_incidentes", "SNGR_publicaciones"))
    snrg_text = (" | ".join(event_text(e) for e in snrg[:2]) if snrg else
                 "Sin aviso SNGR nuevo verificado en este corte; consultar el portal oficial para novedades vigentes."
                 if snrg_verified else "Fuentes SNGR no verificadas en este corte; confirmar por canales oficiales.")
    incidents_text = (" | ".join(event_text(e) + " · Lugar: " + safe(e.get("location"), 75) +
                               " · Fuente: " + safe(e.get("source"), 65)
                               for e in incidents[:3]) if incidents else
                      "Sin incidentes nuevos verificados en las fuentes consultadas; esto NO confirma ausencia de emergencias.")
    if alert.get("category") in INCIDENT_TYPES and alert not in incidents:
        incidents_text = event_text(alert) + " · " + incidents_text

    num_stations = sum(status.get(s) == "lectura verificada" for s in STATIONS)
    checked = [f"Estaciones BCB-SD {num_stations}/5", "SAT 2 y SAT 3: " +
               ("/".join("OK" if status.get(s) == "lectura verificada" else "sin validar"
                         for s in ("SAT 2", "SAT 3")))]
    sources = {
        "INAMHI_CAP": "INAMHI CAP",
        "INAMHI_SNGR_PDF": "Boletín INAMHI/SNGR",
        "SNGR_incidentes": "Incidentes SNGR",
        "SNGR_publicaciones": "Noticias SNGR"
    }
    for k, label in sources.items():
        h = official_status.get(k)
        checked.append(label + ": " + ("consultado" if isinstance(h, dict) and h.get("status") == "consultada"
                                        else "no verificado"))
    checked.append("ECU 911 vial: no conectado a esta consulta")
    fuentes = "; ".join(checked)
    recomendacion = (safe(alert.get("recommendation"), 300) +
                     " Contrastar información territorial con ECU 911, autoridades y equipos operativos.")

    return {
        "generatedAt": now.isoformat(),
        "advertencia": safe(advert),
        "situacion": safe(situacion),
        "tendencia": safe(tendencia),
        "sngr": safe(snrg_text),
        "novedades": safe(incidents_text),
        "fuentes": safe(fuentes),
        "operativa": safe(recomendacion)
    }
