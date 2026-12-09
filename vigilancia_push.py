#!/usr/bin/env python3
"""Vigilancia Push BCB-SD: solo lecturas verificadas; nunca simulaciones en producción."""
import json
import re
import math
import copy
import os
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
import recomendaciones_push as recomendaciones

EC = ZoneInfo("America/Guayaquil")
WORKER_URL = "https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev"
WEATHER_URL = "https://monitor.cbsd.gob.ec/api/weather.php"
SAT_URL = "https://monitor.cbsd.gob.ec/api/proxi_monitor_rio_damas.php?locid="
SENSORS = {"101": "SAT 2", "102": "SAT 3"}
STATIONS = {"ambient-1", "ambient-2", "ambient-3", "ambient-5", "ambient-6"}
STATE_PATH = Path(os.getenv("ESTADO_PUSH", "historial_push.json"))
SAT_FRESH_MIN = 20

# Parámetros de niveles compartidos con Cloudflare.
SAT_RULES = json.loads((Path(__file__).parent / "piloto-push" / "src" /
                        "sat-damas-reglas.json").read_text(encoding="utf-8"))
# Escala aprobada (21/10/2026): ⚪ hasta 1,99 · 🟡 2,00–2,48 · 🟠 2,49–2,99 · 🔴 3,00–3,99 · 🔴🚨 ≥4,00 m.
SAT_LABELS = (
    ("⚪🌊", "SIN ALERTA – Nivel habitual", "rio_normal", "informativa",
     "Nivel dentro de lo habitual; continuar el monitoreo."),
    ("🟡🌊", "ALERTA AMARILLA – Vigilancia del río", "rio_aviso", "informativa",
     "Vigilar la evolución del río Damas y evitar las riberas."),
    ("🟠🌊", "ALERTA NARANJA – Ascenso significativo", "rio_advertencia", "alta",
     "Alejarse de las riberas; alertar a sectores bajos de Alluriquín; verificar en campo."),
    ("🔴🌊", "ALERTA ROJA – Alistamiento comunitario", "rio_roja", "critica",
     "Alistamiento comunitario: preparar la evacuación de zonas ribereñas y bajas, verificar en campo y coordinar con ECU 911."),
    ("🔴🚨🌊", "CRECIENTE EXTREMA – Evacuación inminente", "rio_alerta", "critica",
     "Evacuación inminente: abandonar zonas ribereñas y bajas, seguir las instrucciones de los organismos de respuesta y llamar al ECU 911.")
)


def sat_rank(level):
    return (4 if level >= SAT_RULES["alertMeters"] else
            3 if level >= SAT_RULES["redMeters"] else
            2 if level >= SAT_RULES["warningMeters"] else
            1 if level >= SAT_RULES["noticeMeters"] else 0)


def sat_cm(current, old):
    return round((current - old) * 100)


def sat_alert(locid, change):
    sensor = SENSORS[locid]
    rank = change["rank"]
    icon, label, level_name, importance, recommendation = SAT_LABELS[rank]
    kind = change["kind"]
    arrow = "⬆️" if kind == "continuous" else "⬇️" if kind == "down" else ""
    continuous = (f" – Ascenso continuo (+{sat_cm(change['level'], change['notified_level'])} cm)"
                  if kind == "continuous" else "")
    short_label = {1: "ALERTA AMARILLA", 2: "ALERTA NARANJA", 3: "ALERTA ROJA", 4: "CRECIENTE EXTREMA"}.get(rank, "SIN ALERTA")
    title = f"{icon}{arrow} RÍO DAMAS · {sensor} · {short_label if continuous else label}{continuous}"
    diff = (f" ({sat_cm(change['level'], change['previous_level']):+d} cm respecto a la lectura anterior)"
            if change["comparable"] else " (sin comparación válida con la lectura anterior)")
    since = (f" Ascenso acumulado desde el último aviso: +{sat_cm(change['level'], change['notified_level'])} cm."
             if kind == "continuous" else "")
    warning = (" El sensor mide el nivel; el desbordamiento debe constatarse en campo."
               if rank >= 3 else "")
    measured = datetime.fromisoformat(change["observed"])
    stamp = int(measured.timestamp() * 1000)
    display_level = f"{change['level']:.2f}".replace(".", ",")
    body = (f"Nivel del agua: {display_level} m{diff}. Lectura "
            f"{measured:%H:%M} (hora de Ecuador).{since}{warning}")
    return {"verified": True, "category": "ascenso_sat",
            "importance": importance, "level": level_name,
            "eventKey": f"sat-{locid}-ascenso-{stamp}",
            "title": title[:150], "body": body[:350],
            "location": f"Río Damas – sector de {sensor}",
            "source": f"SAT BCB-SD, locid={locid} – monitor.cbsd.gob.ec",
            "observedAt": measured.isoformat(), "satCrossing": change.get("crossing"), "recommendation": recommendation}


RAIN_FRESH_MIN = 30


def initial_state():
    return {"version": 1, "sat": {}, "rain": {}, "uv": {}}


def load_state(path=STATE_PATH):
    if not path.exists():
        return initial_state()
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or data.get("version") != 1 or not isinstance(data.get("sat"), dict) or not isinstance(data.get("rain"), dict):
        raise ValueError("Historial Push incompatible o corrupto; NO se sobrescribirá")
    if "uv" not in data:
        data["uv"] = {}
    if not isinstance(data["uv"], dict):
        raise ValueError("Historial UV inválido; no se sobrescribirá")
    return data


def save_state(state, path=STATE_PATH):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary.replace(path)


def number(value, max_value):
    return (isinstance(value, (int, float)) and not isinstance(value, bool)
            and math.isfinite(value) and 0 <= value <= max_value)


def timestamp_sat(stamp):
    if not isinstance(stamp, str):
        raise ValueError("SAT: falta hora")
    return datetime.strptime(stamp, "%d-%b-%Y %H:%M:%S").replace(tzinfo=EC)


def timestamp_weather(stamp):
    if not isinstance(stamp, str):
        raise ValueError("estación: falta hora")
    parsed = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("estación: hora sin zona")
    return parsed


def fresh(dt, now, minutes):
    return -5 <= (now - dt).total_seconds() / 60 <= minutes


def validate_sat(payload, locid, now):
    if not isinstance(payload, dict) or payload.get("status") != "success" or str(payload.get("locid")) != locid:
        raise ValueError("SAT: fuente o identificador inválido")
    value = payload.get("variables", {}).get("NIVEL DE AGUA", {}).get("value")
    if not number(value, 30):
        raise ValueError("SAT: nivel no válido")
    measured = timestamp_sat(payload.get("timestamp"))
    if not fresh(measured, now, SAT_FRESH_MIN):
        raise ValueError("SAT: lectura desactualizada")
    return float(value), measured


def validate_rain(device, now):
    if not isinstance(device, dict) or device.get("id") not in STATIONS or device.get("stale") is not False:
        raise ValueError("estación ausente o marcada como desactualizada")
    mm = device.get("hourlyRain")
    if not number(mm, 1000):
        raise ValueError("intensidad de lluvia ausente o inválida")
    measured = timestamp_weather(device.get("observedAt"))
    if not fresh(measured, now, RAIN_FRESH_MIN):
        raise ValueError("hora de estación desactualizada")
    if not isinstance(device.get("name"), str) or not device["name"].strip():
        raise ValueError("estación sin nombre")
    return float(mm), measured


def rain_rank(mm):
    """Categorías operativas de precipitación horaria; no alerta oficial."""
    if mm <= 0:
        return 0
    # Rangos expresados en mm enteros: leve >0 y <11; moderada 11 y <20.
    # Las lecturas decimales mantienen la categoría inferior hasta el siguiente umbral.
    return 5 if mm >= 70 else 4 if mm >= 42 else 3 if mm >= 20 else 2 if mm >= 11 else 1


def uv_rank(index):
    """Notificar UV desde 7; >=11 se considera extremo."""
    if index < 7:
        return 0
    return 5 if index >= 11 else 4 if index >= 8 else 3


def validate_uv(device, now):
    if not isinstance(device, dict) or device.get("id") not in STATIONS or device.get("stale") is not False:
        raise ValueError("UV: estación no vigente")
    # Solo se acepta un índice medido; nunca inferirlo por la temperatura o el sol.
    index = next((device[k] for k in ("uv", "uvIndex", "uvi", "UV")
                  if k in device and device[k] is not None), None)
    if index is None:
        raise ValueError("UV: índice no publicado por la estación")
    if not number(index, 25):
        raise ValueError("UV: índice inválido")
    measured = timestamp_weather(device.get("observedAt"))
    if not fresh(measured, now, RAIN_FRESH_MIN):
        raise ValueError("UV: lectura desactualizada")
    if not isinstance(device.get("name"), str) or not device["name"].strip():
        raise ValueError("UV: falta nombre de estación")
    return float(index), measured


def sat_candidate(locid, payload, state, now):
    level, measured = validate_sat(payload, locid, now)
    record = state["sat"].setdefault(locid, {})
    previous = None
    if record.get("last_observed"):
        try:
            previous = timestamp_weather(record["last_observed"])
        except (ValueError, TypeError):
            pass
    if previous and measured < previous:
        raise ValueError("SAT: lectura anterior al historial")
    if record.get("mode") != "sat-249-rise10-v3":
        record["mode"] = "sat-249-rise10-v3"
        old_level = record.get("last_level")
        old_notice = record.get("notified_level")
        record["rise_reference"] = (old_notice if number(old_notice,30) and old_notice >= SAT_RULES["warningMeters"] else old_level) if number(old_level,30) and old_level >= SAT_RULES["warningMeters"] else None
        record.pop("pending_ascent", None)
        record.pop("pending_level_notice", None)
    pending = record.get("pending_level_notice")
    if previous and measured == previous:
        if pending and fresh(timestamp_weather(pending["observed"]), now, SAT_FRESH_MIN):
            return ("sat", locid, pending, sat_alert(locid, pending))
        record.pop("pending_level_notice", None)
        return None
    baseline = record.get("last_level")
    comparable = (previous is not None and fresh(previous, now, SAT_FRESH_MIN)
                  and 0 < (measured - previous).total_seconds() <= SAT_FRESH_MIN * 60
                  and number(baseline, 30))
    record["last_observed"] = measured.isoformat()
    record["last_level"] = level
    rank = sat_rank(level)
    if level < SAT_RULES["warningMeters"]:
        record["rise_reference"] = None
        record["notified_level"] = None
        record.pop("pending_level_notice", None)
        return None
    if not comparable:
        record["rise_reference"] = level
        record["notified_level"] = None
        record.pop("pending_level_notice", None)
        return None
    if (pending and comparable and level > baseline and level >= pending["level"]
            and fresh(timestamp_weather(pending["observed"]), now, SAT_FRESH_MIN)):
        return ("sat", locid, pending, sat_alert(locid, pending))
    record.pop("pending_level_notice", None)
    # Desde 2,49 m: ingreso en ascenso y luego cada 10 cm desde el último aviso.
    if level <= baseline:
        return None
    entry = baseline < SAT_RULES["warningMeters"]
    reference = record.get("rise_reference")
    notified = record.get("notified_level")
    if number(notified,30) and notified >= SAT_RULES["warningMeters"]:
        reference = max(reference,notified) if number(reference,30) else notified
    if not number(reference,30):
        reference = baseline
    if not entry and level-reference < SAT_RULES["repeatRiseMeters"]-0.000001:
        return None
    change = {"kind": "up" if entry else "continuous", "rank": rank, "level": level,
              "previous_level": baseline, "comparable": True,
              "notified_level": reference, "observed": measured.isoformat(),
              "crossing": {"version": 3, "kind": "threshold" if entry else "rise10", "sensor": locid,
                           "fromLevel": baseline, "toLevel": level, "fromBand": sat_rank(baseline),
                           "toBand": rank, "referenceLevel": None if entry else reference,
                           "fromObservedAt": previous.isoformat()}}
    record["pending_level_notice"] = change
    return ("sat", locid, change, sat_alert(locid, change))


def rain_candidate(device, state, now):
    mm, measured = validate_rain(device, now)
    sid = device["id"]
    record = state["rain"].setdefault(sid, {"cycle": 0, "active": False, "notified_rank": 0})
    last = record.get("last_observed")
    if last and measured < timestamp_weather(last):
        raise ValueError("estación: lectura anterior al historial")
    record["last_observed"] = measured.isoformat()
    record["last_mm_h"] = mm
    record["station_name"] = re.sub(r"\bSanta\s+del\s+Toachi\b", "Santa María del Toachi", device["name"].strip(), flags=re.I)[:85]  # Mostrar el nombre real, no ambient-1/2/3.
    # Umbral exclusivo de avisos Push del respaldo: 20 mm/h inclusive.
    # Las categorías inferiores permanecen disponibles para observación e informes.
    rank = rain_rank(mm) if mm >= 20 else 0
    if rank == 0:
        # Un dato repetido no crea un episodio nuevo.
        if not last or measured > timestamp_weather(last):
            record["active"] = False
            record["notified_rank"] = 0
        return None
    if not record.get("active"):
        record["active"] = True
        record["cycle"] = int(record.get("cycle", 0)) + 1
        record["notified_rank"] = 0
    if rank <= int(record.get("notified_rank", 0)):
        return None
    level = {1: "LEVE", 2: "MODERADA", 3: "FUERTE", 4: "MUY FUERTE", 5: "EXTREMA"}[rank]
    alert = {
        "verified": True, "category": "lluvia", "importance": "critica" if rank == 5 else "alta" if rank >= 3 else "informativa",
        "level": {1: "leve", 2: "moderada", 3: "fuerte", 4: "muy_fuerte", 5: "extrema"}[rank],
        "eventKey": f"lluvia-{sid}-ciclo-{record['cycle']}-categoria-{rank}",
        "title": f"🌧️ LLUVIA {level} – {device['name'][:45]}",
        "body": (f"Estación {device['name']}: " + f"{mm:.1f}".replace(".", ",") + f" mm en la última hora ({level.lower()}). "
                 f"Lectura: {measured.astimezone(EC):%d/%m/%Y %H:%M} (Ecuador). "
                 "No implica que haya comenzado a llover en ese instante."),
        "location": str(device.get("location") or device["name"])[:140],
        "source": "Cinco estaciones BCB-SD – monitor.cbsd.gob.ec",
        "observedAt": measured.isoformat(),
        "recommendation": recomendaciones.lluvia(rank)
    }
    return ("rain", sid, rank, alert)


def uv_candidate(device, state, now):
    index, measured = validate_uv(device, now)
    sid = device["id"]
    record = state["uv"].setdefault(sid, {"cycle": 0, "active": False, "notified_rank": 0})
    last = record.get("last_observed")
    if last and measured < timestamp_weather(last):
        raise ValueError("UV: lectura anterior al historial")
    record["last_observed"] = measured.isoformat()
    record["last_index"] = index
    rank = uv_rank(index)
    if rank == 0:
        if not last or measured > timestamp_weather(last):
            record["active"] = False
            record["notified_rank"] = 0
        return None
    if not record.get("active"):
        record["active"] = True
        record["cycle"] = int(record.get("cycle", 0)) + 1
        record["notified_rank"] = 0
    if rank <= int(record.get("notified_rank", 0)):
        return None
    level = {3: "ALTO", 4: "MUY ALTO", 5: "EXTREMO"}[rank]
    alert = {
        "verified": True, "category": "radiacion_uv",
        "importance": "critica" if rank == 5 else "alta" if rank == 4 else "informativa",
        "level": {3: "alto", 4: "muy_alto", 5: "extremo"}[rank],
        "eventKey": f"uv-{sid}-ciclo-{record['cycle']}-categoria-{rank}",
        "title": f"☀️ RADIACIÓN UV {level} – {device['name'][:40]}",
        "body": (f"Estación {device['name']}: índice UV {index:g} ({level.lower()}). "
                 f"Lectura: {measured.astimezone(EC):%d/%m/%Y %H:%M} (Ecuador). "
                 "Dato local medido, no pronóstico."),
        "location": str(device.get("location") or device["name"])[:140],
        "source": "Estaciones meteorológicas BCB-SD – monitor.cbsd.gob.ec",
        "observedAt": measured.isoformat(),
        "recommendation": recomendaciones.uv()
    }
    return ("uv", sid, rank, alert)


def _transient(exc):
    """Cortes momentáneos de red o del servidor (no errores de datos)."""
    if isinstance(exc, urllib.error.HTTPError):
        return exc.code >= 500 or exc.code == 429
    return isinstance(exc, (urllib.error.URLError, TimeoutError, ConnectionError, OSError))


def fetch_json(url, attempts=3, pause=3.0):
    request = urllib.request.Request(url, headers={"User-Agent": "BCBSD-Vigilancia-Push/1.0", "Accept": "application/json"})
    for attempt in range(1, attempts + 1):
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                raw = response.read(2_000_001)
                if len(raw) > 2_000_000:
                    raise ValueError("Respuesta demasiado grande")
                return json.loads(raw.decode("utf-8-sig"))
        except Exception as exc:
            if attempt == attempts or not _transient(exc):
                raise
            time.sleep(pause * attempt)


def cloudflare_active(url=WORKER_URL, max_age_minutes=15):
    """True si la vigilancia minuto a minuto de Cloudflare está al día.

    Cuando lo está, este respaldo NO reenvía avisos de SAT, lluvia, UV ni
    INAMHI (Cloudflare ya los emitió con su propio historial; reenviarlos
    desde aquí generaba notificaciones duplicadas con otra hora de lectura)
    ni sobrescribe el informe cantonal. Las novedades SNGR, que solo se leen
    aquí, se siguen enviando. Ante cualquier duda se asume inactivo.
    """
    try:
        data = fetch_json(url + "/api/vigilancia/status", attempts=2, pause=2.0)
        checked = datetime.fromisoformat(str(data.get("lastCheckedAt")).replace("Z", "+00:00"))
        age = (datetime.now(EC) - checked).total_seconds() / 60
        return bool(data.get("ok")) and not data.get("stale") and 0 <= age <= max_age_minutes
    except Exception:
        return False


def covered_by_cloudflare(kind, identity):
    """Avisos que Cloudflare emite por su cuenta (SAT, lluvia, UV e INAMHI)."""
    if kind in ("sat", "rain", "uv"):
        return True
    return kind == "official" and str(identity).startswith(("cap-", "fin-", "pdf-"))


def publish(alert, token, url=WORKER_URL):
    if not token:
        raise RuntimeError("ADMIN_TOKEN no configurado")
    request = urllib.request.Request(
        url + "/api/publish", data=json.dumps(alert, ensure_ascii=False).encode("utf-8"),
        method="POST", headers={"Content-Type": "application/json", "x-admin-token": token,
                                "User-Agent": "BCBSD-Vigilancia-Push/1.0"})
    try:
        with urllib.request.urlopen(request, timeout=22) as response:
            payload = json.load(response)
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"Worker Push rechazó alerta: HTTP {exc.code}") from None
    if payload.get("delivery", {}).get("failed", 0) > 0:
        raise RuntimeError("Entrega parcial: conservar aviso para reintentar destinatarios pendientes")
    if not payload.get("ok") or not (payload.get("duplicate") or
                                     payload.get("delivery", {}).get("acceptedByPushService", 0) > 0):
        raise RuntimeError("Worker Push no confirmó aceptación de al menos un servicio Push")
    return payload


def publish_cantonal(report, token, url=WORKER_URL):
    """Actualiza el panorama cantonal sin enviar notificaciones a los teléfonos."""
    if not token:
        raise RuntimeError("ADMIN_TOKEN no configurado")
    request = urllib.request.Request(
        url + "/api/cantonal",
        data=json.dumps({"report": report}, ensure_ascii=False).encode("utf-8"),
        method="POST",
        headers={"Content-Type": "application/json", "x-admin-token": token,
                 "User-Agent": "BCBSD-Vigilancia-Push/1.0"})
    try:
        with urllib.request.urlopen(request, timeout=22) as response:
            payload = json.load(response)
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"Worker rechazó informe cantonal: HTTP {exc.code}") from None
    if not payload.get("ok"):
        raise RuntimeError("Worker no confirmó actualización del informe cantonal")
    return payload


def evaluate(payloads, state, now):
    events, status = [], {}
    for locid, name in SENSORS.items():
        payload = payloads.get(locid)
        if payload is None:
            status[name] = "fuente no disponible"
            continue
        try:
            event = sat_candidate(locid, payload, state, now)
            if event:
                events.append(event)
            status[name] = "lectura verificada"
        except (ValueError, KeyError, TypeError) as exc:
            status[name] = str(exc)
    weather = payloads.get("weather")
    uv_status = {}
    if weather is None:
        status["estaciones"] = "fuente no disponible"
    elif not isinstance(weather, dict) or not isinstance(weather.get("devices"), list):
        status["estaciones"] = "formato inesperado"
    else:
        seen = set()
        for device in weather["devices"]:
            if not isinstance(device, dict) or device.get("id") not in STATIONS:
                continue
            sid = device["id"]
            seen.add(sid)
            try:
                event = rain_candidate(device, state, now)
                if event:
                    events.append(event)
                status[sid] = "lectura verificada"
            except (ValueError, KeyError, TypeError) as exc:
                status[sid] = str(exc)
            try:
                uv_event = uv_candidate(device, state, now)
                if uv_event:
                    events.append(uv_event)
                uv_status[sid] = "lectura UV verificada"
            except (ValueError, KeyError, TypeError) as exc:
                uv_status[sid] = str(exc)
        for sid in STATIONS - seen:
            status[sid] = "estación ausente"
    state["_uv_status"] = uv_status
    return events, status


def run():
    now = datetime.now(EC)
    state = load_state()
    urls = {"weather": WEATHER_URL, "101": SAT_URL + "101", "102": SAT_URL + "102"}
    payloads, source_errors = {}, {}
    with ThreadPoolExecutor(max_workers=3) as pool:
        future_map = {pool.submit(fetch_json, url): name for name, url in urls.items()}
        for future in as_completed(future_map):
            name = future_map[future]
            try:
                payloads[name] = future.result()
            except Exception as exc:
                source_errors[name] = type(exc).__name__
    previous_state = copy.deepcopy(state)
    events, status = evaluate(payloads, state, now)
    from vigilancia_oficial_push import collect
    official_events, official_status = collect(state, now)
    events.extend(official_events)
    from reporte_enos_push import build_report
    # El informe se calcula en cada corte, incluso si no nace una alerta nueva.
    context = {"category": "informe_cantonal",
               "recommendation": ("Mantener vigilancia del cantón, contrastar los avisos oficiales y "
                                  "comunicar novedades a responsables territoriales.")}
    cantonal_report = build_report(context, events, previous_state, state,
                                   status, official_status, now)
    for _kind, _identity, _threshold, alert in events:
        alert["report"] = build_report(alert, events, previous_state, state, status, official_status, now)
    enabled = os.getenv("ENVIAR_PUSH") == "true"
    token = os.getenv("ADMIN_TOKEN", "")
    accepted, failures = [], []
    cantonal_error = None
    cantonal_result = "vista previa; no publicado"
    primary_active = cloudflare_active() if enabled else False
    delegated = []
    if primary_active:
        cantonal_result = "no publicado: Cloudflare activo mantiene el informe"
    if enabled and not primary_active:
        try:
            response = publish_cantonal(cantonal_report, token)
            cantonal_result = "actualizado" if response.get("updated") else "ya actualizado"
        except Exception as exc:
            cantonal_error = str(exc)
            cantonal_result = "error al actualizar"
            print("ERROR_INFORME_CANTONAL:", cantonal_error)

    for kind, identity, threshold, alert in events:
        if not enabled:
            print(f"VISTA_PREVIA: {alert['eventKey']} {alert['title']}")
            continue
        try:
            if primary_active and covered_by_cloudflare(kind, identity):
                # Registrar como atendido para que el respaldo no lo envíe más
                # tarde si Cloudflare se detiene; no se notifica de nuevo.
                receipt = {"ok": True, "duplicate": True, "delegatedToCloudflare": True,
                           "delivery": {"acceptedByPushService": 0}}
                delegated.append(alert["eventKey"])
            else:
                receipt = publish(alert, token)
            if kind == "sat":
                state["sat"][identity]["notified_rank"] = threshold["rank"]
                state["sat"][identity]["notified_level"] = threshold["level"]
                state["sat"][identity].pop("pending_level_notice", None)
            elif kind == "rain":
                state["rain"][identity]["notified_rank"] = threshold
            elif kind == "uv":
                state["uv"][identity]["notified_rank"] = threshold
            elif kind == "official":
                state.setdefault("official_sent", {})[identity] = now.isoformat()
            save_state(state)
            accepted.append({"eventKey": alert["eventKey"], "acceptedByPushService": receipt.get("delivery", {}).get("acceptedByPushService", 0),
                             "duplicate": receipt.get("duplicate", False)})
        except Exception as exc:
            failures.append({"eventKey": alert["eventKey"], "error": str(exc)})
    uv_status = state.pop("_uv_status", {})
    save_state(state)
    report = {"consultedAt": now.isoformat(), "sentEnabled": enabled,
              "cloudflareActive": primary_active, "delegatedToCloudflare": delegated,
              "cantonalStatus": cantonal_result, "cantonalError": cantonal_error,
              "sources": status,
              "uvSources": uv_status, "officialSources": official_status,
              "networkErrors": source_errors, "candidates": len(events),
              "accepted": accepted, "deliveryErrors": failures,
              "note": "Aceptación Push no acredita entrega física ni sirena personalizada en iOS"}
    Path("verificacion_push.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False))
    return exit_code(source_errors, failures, cantonal_error, status, official_status)


def exit_code(source_errors, failures, cantonal_error, status, official_status):
    """2 = fallo real; 0 = vigilancia operativa.

    Una estación individual sin lectura (mantenimiento, energía, conexión) se
    informa en verificacion_push.json pero no marca fallo: solo cuentan como
    fallo los SAT del río Damas, la fuente de estaciones completa, que ninguna
    estación tenga lectura, errores de red, envíos o fuentes oficiales.

    Las fuentes oficiales externas (INAMHI/SNGR) momentáneamente caídas
    ("no disponible") se informan en verificacion_push.json sin marcar fallo:
    Cloudflare las vigila minuto a minuto. Un documento que no se puede
    interpretar ("no verificable") sí es fallo.
    """
    verified = "lectura verificada"
    critical = [status.get(name) for name in SENSORS.values()] + (
        [status["estaciones"]] if "estaciones" in status else [])
    stations = [status[sid] for sid in STATIONS if sid in status]
    if (source_errors or failures or cantonal_error
            or any(v != verified for v in critical)
            or (stations and not any(v == verified for v in stations))
            or any(isinstance(v, str) and not v.startswith("no disponible") for v in official_status.values())):
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(run())

