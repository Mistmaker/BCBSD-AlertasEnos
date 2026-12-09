"""Adaptadores oficiales Push. No consulta ECU 911 ni envía por WhatsApp."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import timedelta
import re
import vigilancia_bcb as source
import recomendaciones_push as recomendaciones


def alert(key, title, body, origin, now, level="nuevo", location="Cantón Santo Domingo"):
    return dict(verified=True, category="alerta_oficial", importance="alta",
                level=level, eventKey=key, title=title[:150], body=body[:350],
                location=location[:150], source=origin[:150], observedAt=now.isoformat(),
                recommendation=recomendaciones.amenaza(title + " " + body, level == "finalizado"))


def cap_candidates(payload, state, now):
    records = payload["records"]
    tracked = state.setdefault("official_cap", {})
    sent = state.setdefault("official_sent", {})
    events, replaced = [], set()
    for r in records:
        if r.get("status") == "Actual" and r.get("msgType") in ("Cancel", "Update"):
            try:
                if source.date(r["issued"]) > now + timedelta(minutes=5):
                    continue
            except (ValueError, KeyError):
                continue
            replaced.update(x.split(",")[1] for x in r.get("references", "").split() if len(x.split(",")) >= 2)
    for r in sorted(records, key=lambda x: x.get("issued", "")):
        if r.get("status") != "Actual" or r.get("id") in replaced:
            continue
        refs = [x.split(",")[1] for x in r.get("references", "").split() if len(x.split(",")) >= 2]
        previous = next((tracked[x] for x in refs if x in tracked), None)
        regional = not r.get("relevant") and "santo domingo" in source.norm(r.get("instruction", ""))
        if not r.get("relevant") and not regional and not (r.get("msgType") == "Cancel" and previous):
            continue
        try:
            issued = source.date(r["issued"])
            expiry = source.date(r["expires"]) if r.get("expires") else issued
        except (ValueError, KeyError):
            continue
        if issued > now + timedelta(minutes=5):
            continue
        cancelled = r.get("msgType") == "Cancel"
        if cancelled:
            if now - issued > timedelta(hours=24):
                continue
            level = "finalizado"
        else:
            if expiry <= now:
                continue
            level = "nuevo"
            if r.get("msgType") == "Update":
                level = "prorrogado" if previous and expiry > source.date(previous["expires"]) else "actualizado"
        identity = [r.get("headline"), r.get("description"), r.get("expires"), level] if regional else [r["id"], r.get("headline"), r.get("expires"), r.get("severity"), level]
        key = "cap-" + source.digest(identity)
        tracked[r["id"]] = dict(expires=expiry.isoformat(), title=r.get("headline", "Aviso INAMHI"),
                                url=r.get("url", source.CAP_FEED), key=key, cancelled=cancelled)
        if key in sent or any(e[1] == key for e in events):
            continue
        label = {"nuevo":"NUEVO AVISO", "actualizado":"ACTUALIZACIÓN", "prorrogado":"PRÓRROGA", "finalizado":"CANCELACIÓN OFICIAL"}[level]
        severity = {"Extreme":"extrema", "Severe":"severa", "Moderate":"moderada", "Minor":"menor"}.get(r.get("severity"), "no indicada")
        scope = "Texto regional incluye Santo Domingo; severidad local no verificada." if regional else f"Severidad CAP local: {severity}."
        body = (f"{r.get('headline', 'Aviso meteorológico')[:70]}. {scope} "
                f"Emisión: {issued.astimezone(source.EC):%d/%m %H:%M}. "
                f"{'Cancelado' if cancelled else 'Vigente hasta'}: {expiry.astimezone(source.EC):%d/%m %H:%M} (Ecuador). "
                f"{source.plain(r.get('description', ''))[:110]}")
        events.append(("official", key, 1, alert(key, "INAMHI · " + label, body, r.get("url") or source.CAP_FEED, now, level)))
    # Solo finalizar un aviso que sí fue notificado. Una sustitución no es fin de amenaza.
    for identity, r in tracked.items():
        if identity in replaced:
            r["superseded"] = True
        expiry = source.date(r["expires"])
        key = "fin-" + source.digest(r["key"])
        if (r.get("cancelled") or r.get("superseded") or r["key"] not in sent or key in sent or any(e[1] == key for e in events)
                or not timedelta(0) <= now - expiry <= timedelta(hours=24)):
            continue
        body = (f"Terminó la vigencia publicada de {r['title'][:100]} a las {expiry.astimezone(source.EC):%d/%m %H:%M} (Ecuador). "
                "No significa fin del riesgo; revisar nuevas advertencias.")
        events.append(("official", key, 1, alert(key, "INAMHI · FIN DE VIGENCIA", body, r["url"], now, "finalizado")))
    return events


def bulletin_candidates(payload, state, now):
    events = []
    for item in source.weather_pdf_events(payload, now):
        key = "pdf-" + item["key"]
        if key in state.setdefault("official_sent", {}):
            continue
        lines = item["message"].splitlines()
        body = " ".join(x for x in lines if x and not x.startswith(("Fuente:", "https:", "⚠")))[:350]
        events.append(("official", key, 1, alert(key, "INAMHI/SNGR · BOLETÍN VIGENTE", body, payload["url"], now)))
    return events


def sngr_candidates(payload, state, now):
    if payload.get("exceededTransferLimit"):
        raise ValueError("SNGR: respuesta incompleta; revisar paginación")
    events = []
    for item in source.sngr_incident_events(payload, now):
        key = item["key"]
        if key in state.setdefault("official_sent", {}):
            continue
        # Conservar categoría territorial: el registro no siempre permite verificar
        # un tramo vial y su impacto; no inventar cierre, gravedad ni reapertura.
        message = item["message"]
        location = re.search(r"Lugar: (.*)", message)
        lines = [x for x in message.splitlines() if x and not x.startswith(("⚠", "Fuente:", "https:"))]
        a = alert(key, "SNGR · NOVEDAD TERRITORIAL", " ".join(lines)[:350],
                  "SNGR · https://alertasecuador.gob.ec/", source.date(item["observed"]),
                  "incidente", location[1] if location else "Santo Domingo")
        a["category"] = "otro_incidente"
        a["recommendation"] = recomendaciones.amenaza(message)
        events.append(("official", key, 1, a))
    return events


def publication_candidates(payload, state, now):
    events = []
    for item in source.rss_events(payload, "SNGR", now):
        if now - source.date(item["observed"]) > timedelta(hours=24):
            continue
        key = item["key"]
        if key in state.setdefault("official_sent", {}):
            continue
        lines = [x for x in item["message"].splitlines() if x]
        url = next((x for x in lines if x.startswith("https://")), source.SNGR_FEED)
        body = " ".join(x for x in lines[1:] if not x.startswith(("https://", "Fuente:")))[:350]
        events.append(("official", key, 1, alert(key, "SNGR · PUBLICACIÓN OFICIAL", body, url, source.date(item["observed"]))))
    return events


def collect(state, now):
    jobs = {"INAMHI_CAP": (source.collect_cap, cap_candidates),
            "INAMHI_SNGR_PDF": (source.collect_weather_pdf, bulletin_candidates),
            "SNGR_incidentes": (source.collect_sngr_events, sngr_candidates),
            "SNGR_publicaciones": (lambda: source.fetch(source.SNGR_FEED), publication_candidates)}
    payloads, health, events = {}, {}, []
    with ThreadPoolExecutor(max_workers=4) as pool:
        def retried(fn):
            # Un reintento ante cortes momentáneos de los portales oficiales.
            try:
                return fn()
            except Exception:
                import time
                time.sleep(4)
                return fn()
        futures = {pool.submit(retried, fn): name for name, (fn, _) in jobs.items()}
        for f in as_completed(futures):
            name = futures[f]
            try:
                payloads[name] = f.result()
            except Exception as exc:
                health[name] = "no disponible: " + type(exc).__name__
    for name, payload in payloads.items():
        try:
            batch = jobs[name][1](payload, state, now)
            events.extend(batch)
            health[name] = {"status": "consultada", "candidates": len(batch)}
            if name == "INAMHI_CAP":
                health[name]["failedDocuments"] = payload.get("failed_documents", 0)
        except Exception as exc:
            health[name] = "no verificable: " + type(exc).__name__
    # CAP es preferente si identifica expresamente cobertura del cantón.
    if any(e[3]["level"] != "finalizado" for e in events if e[1].startswith("cap-")):
        events = [e for e in events if not e[1].startswith("pdf-")]
    return events, health
