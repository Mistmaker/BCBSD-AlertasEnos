#!/usr/bin/env python3
"""Auditoria HTTP de solo lectura del Worker BCB-SD. No genera alertas."""
import concurrent.futures
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

BASE = "https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev"
TARGETS = [
    ("Cloudflare salud", BASE + "/api/health"),
    ("Vigilancia general", BASE + "/api/vigilancia/status"),
    ("Tres complementarias", BASE + "/api/public-weather/status"),
    ("Cinco BCB-SD visual", BASE + "/api/weather-visual"),
    ("Río Damas SAT", BASE + "/api/river-visual"),
    ("Coordinador lluvia", BASE + "/api/rain/status"),
    ("Diagnóstico lluvia", BASE + "/api/diagnostico-lluvia"),
    ("Viento", BASE + "/api/wind/status"),
    ("Disponibilidad sensores", BASE + "/api/monitor-availability/status"),
    ("Advertencia INAMHI", BASE + "/api/official/status"),
    ("Pronóstico INAMHI", BASE + "/api/forecast"),
    ("Boletines INAMHI", BASE + "/api/forecast-updates/status"),
    ("Pronóstico diario", BASE + "/api/forecast-daily/status"),
    ("Pronóstico UV", BASE + "/api/uv-forecast/status"),
    ("Vías", BASE + "/api/road/status"),
    ("Telegram estado", BASE + "/api/telegram/status"),
    ("Situación cantonal", BASE + "/api/cantonal"),
    ("Historial de alertas", BASE + "/api/alerts/recent"),
    ("Fuente BCB-SD", "https://monitor.cbsd.gob.ec/api/weather.php"),
    ("Fuente SAT 2", "https://monitor.cbsd.gob.ec/api/proxi_monitor_rio_damas.php?locid=101"),
    ("Fuente SAT 3", "https://monitor.cbsd.gob.ec/api/proxi_monitor_rio_damas.php?locid=102"),
]
if os.getenv("ADMIN_TOKEN"):
    TARGETS.append(("Waze (solo lectura)", BASE + "/api/admin/waze/status"))

def request(target):
    label, url = target
    headers = {"Accept":"application/json","User-Agent":"BCBSD-QA-Lectura/1.0","Cache-Control":"no-cache"}
    if label.startswith("Waze ("):
        headers["x-admin-token"] = os.environ["ADMIN_TOKEN"]
    t0 = time.monotonic()
    result = {"nombre":label, "ruta": url.replace(BASE,""),"http":None,
              "ms":None,"json":False,"error":None}
    data = None
    try:
        with urllib.request.urlopen(urllib.request.Request(url,headers=headers,method="GET"),timeout=15) as resp:
            result["http"] = resp.status
            raw = resp.read(2_000_001)
            if len(raw)>2_000_000:
                raise ValueError("Respuesta demasiado extensa")
            data = json.loads(raw.decode("utf-8-sig"))
            result["json"] = isinstance(data,(dict,list))
    except urllib.error.HTTPError as exc:
        result["http"] = exc.code
        result["error"] = "HTTP "+str(exc.code)
    except Exception as exc:
        result["error"] = type(exc).__name__+": "+str(exc)[:120]
    result["ms"] = round((time.monotonic()-t0)*1000)
    return result, data

def summarize(row, data):
    if not isinstance(data,dict):
        return [],{}
    label=row["nombre"]
    warnings=[]
    details={}
    def get(*fields):
        return {k:data.get(k) for k in fields}
    if label=="Cloudflare salud":
        details=get("ok","configured","version")
        if not data.get("configured"):warnings.append("notificaciones/no configuración")
    elif label=="Vigilancia general":
        details=get("monitor","lastCheckedAt","minutesSinceCheck","stale","operational",
                    "stationsMonitored","stationsBcbTotal","stationsComplementaryTotal",
                    "stationsChecked","complementaryStationsChecked","sat2Verified","sat3Verified",
                    "failedPush","unacceptedAlerts")
        if data.get("stale"):warnings.append("último corte desactualizado")
        if data.get("stationsMonitored")!=8: warnings.append("conteo anunciado diferente de 8")
        if data.get("stationsChecked")!=5: warnings.append("menos de 5 estaciones BCB-SD verificadas")
        if data.get("complementaryStationsChecked")!=3: warnings.append("menos de 3 complementarias verificadas")
        if not data.get("sat2Verified") or not data.get("sat3Verified"):warnings.append("SAT 2 o SAT 3 sin verificar")
        if data.get("errors"):warnings.append("errores del monitor: "+str(len(data["errors"])))
    elif label=="Tres complementarias":
        stations=data.get("stations") or []
        details={"estaciones":len(stations),"vigentes":sum(s.get("stale") is False for s in stations),
                 "resumen":[{"id":s.get("id"),"nombre":s.get("name"),"stale":s.get("stale"),
                             "observedAt":s.get("observedAt")} for s in stations]}
        if len(stations)!=3 or details["vigentes"]!=3:warnings.append("complementarias incompletas o antiguas")
    elif label=="Cinco BCB-SD visual":
        report=data.get("report") or {}
        st=report.get("stations") or []
        details={"estaciones":len(st),"ageMinutes":data.get("ageMinutes"),"stale":data.get("stale"),
                 "resumen":[{"id":s.get("id"),"nombre":s.get("name"),"observedAt":s.get("observedAt")} for s in st]}
        if len(st)!=5 or data.get("stale"):warnings.append("visual BCB-SD incompleto o antiguo")
    elif label=="Río Damas SAT":
        st=data.get("stations") or []
        details={"checkedAt":data.get("checkedAt"),"readOnly":data.get("readOnly"),
                 "sensores":[{"id":s.get("id"),"levelMeters":s.get("levelMeters"),
                            "observedAt":s.get("observedAt"),"stale":s.get("stale")} for s in st]}
        if len(st)!=2 or any(s.get("stale") for s in st):warnings.append("SAT desactualizado")
    elif label=="Coordinador lluvia":
        coordinator=data.get("coordinator") or {}
        status=data.get("status") or {}
        rules=status.get("rules") or {}
        details={"enabled":data.get("enabled"),"coordinator_ok":coordinator.get("ok"),
                 "initialized":coordinator.get("initialized"),
                 "configuredStations":status.get("configuredStations"),
                 "stationsListed":len(status.get("stations") or []),
                 "lastProcessedAt":coordinator.get("lastProcessedAt"),
                 "reminderIntervals":(rules.get("remindersMinutes") or [])[3:6],
                 "pendingApplication":status.get("pendingApplication"),
                 "pendingTelegram":status.get("pendingTelegram")}
        if not data.get("enabled"):warnings.append("coordinador de 8 estaciones no habilitado")
        if coordinator.get("ok") is not True:warnings.append("coordinador interno no responde")
        if status and (status.get("configuredStations")!=8 or len(status.get("stations") or [])!=8):
            warnings.append("coordinador no registra las 8 estaciones")
        if rules and (rules.get("remindersMinutes") or [])[3:6]!=[30,15,10]:
            warnings.append("intervalos de lluvia difieren de 30, 15 y 10 min")
    elif label=="Viento":
        status=data.get("status") or {}
        details={"ageMinutes":data.get("ageMinutes"),"stale":data.get("stale"),
                 "numEstaciones":len(status.get("stations") or [])}
        if data.get("stale"):warnings.append("diagnóstico viento antiguo")
    elif label=="Advertencia INAMHI":
        details=get("lastCheckedAt","ageMinutes","stale","channel")
        details["errorCount"]=len(data.get("errors") or [])
        if data.get("stale"):warnings.append("consulta CAP desactualizada")
    elif label=="Pronóstico INAMHI":
        details=get("lastCheckedAt","pending")
        details["errorCount"]=len(data.get("errors") or [])
        if data.get("pending"):warnings.append("API estructurada del pronóstico pendiente (no implica que el aviso diario o PDF estén pendientes)")
    elif label=="Pronóstico diario":
        status=data.get("status") or {}
        details={"enabled":data.get("enabled"),"schedule":data.get("schedule"),
                 "date":status.get("date"),"checkedAt":status.get("checkedAt"),
                 "state":status.get("state"),"publishedAt":status.get("publishedAt"),
                 "alertIdPresente":bool(status.get("alertId")),
                 "delivery":status.get("delivery"),"pdfError":status.get("pdfError")}
        if not data.get("enabled"):warnings.append("aviso diario desactivado")
        if not status.get("checkedAt"):warnings.append("sin registro de ejecución diaria")
        elif status.get("state") in ("pendiente_fuente","reintento_pendiente"):
            warnings.append("aviso diario pendiente/reintentando; revisar disponibilidad de fuente y entrega")
    elif label=="Vías":
        details={"lastCheckedAt":data.get("lastCheckedAt"),"stale":data.get("stale"),
                 "reportes":len(data.get("reports") or [])}
        if data.get("stale"):warnings.append("consulta vías desactualizada")
    elif label=="Telegram estado":
        details={"configured":data.get("configured"),
                 "estadoGuardado":bool(data.get("status")),
                 "ultimaPruebaGuardada":bool(data.get("lastTest"))}
        if not data.get("configured"):warnings.append("Telegram no configurado")
    elif label=="Situación cantonal":
        details={"ageMinutes":data.get("ageMinutes"),"stale":data.get("stale"),
                 "hasDetailedReport":bool(data.get("detailedReport")),
                 "hasReport":bool(data.get("report"))}
        if data.get("stale"):warnings.append("situación cantonal desactualizada")
    elif label=="Fuente BCB-SD":
        stations=data.get("devices") or []
        details={"estacionesEnRespuesta":len(stations),
                 "ids":[{"id":s.get("id"),"stale":s.get("stale"),"observedAt":s.get("observedAt")} for s in stations
                        if str(s.get("id","")).startswith("ambient-")]}
        valid={"ambient-1","ambient-2","ambient-3","ambient-5","ambient-6"}
        found={s.get("id") for s in stations if isinstance(s,dict)}
        if not valid.issubset(found):warnings.append("faltan estaciones instrumentales BCB-SD")
    elif label.startswith("Fuente SAT"):
        details=get("status","locid","timestamp")
        details["nivel_metros"]= (data.get("variables") or {}).get("NIVEL DE AGUA",{}).get("value")
        if data.get("status")!="success" or details["nivel_metros"] is None:
            warnings.append("lectura SAT no válida")
    elif label.startswith("Waze ("):
        details=get("configured","notificationsEnabled","checkedAt","lastSuccessAt","stale","ageMinutes")
        if not data.get("configured"):warnings.append("feed Waze no configurado")
        elif data.get("stale"):warnings.append("Waze desactualizado")
    else:
        details={"ok":data.get("ok"),"hasStatus":bool(data.get("status"))}
    return warnings,details

def main():
    print("Cloudflare BCB-SD: auditoría de SOLO LECTURA (sin POST, sin disparar push/Telegram)")
    print("Corte UTC:",datetime.now(timezone.utc).isoformat())
    print("URLs consultadas:",len(TARGETS))
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        results=list(pool.map(request,TARGETS))
    report=[]
    hard_fail=0
    warn_count=0
    for row,data in results:
        warn,details=summarize(row,data)
        row["advertencias"]=warn
        row["resumen"]=details
        if row["http"]!=200 or not row["json"] or (isinstance(data,dict) and data.get("ok") is False):
            row["estado"]="ERROR";hard_fail+=1
        elif warn:
            row["estado"]="PARCIAL";warn_count+=1
        else:
            row["estado"]="OK"
        print(f'[{row["estado"]}] {row["nombre"]}: HTTP {row["http"]}, {row["ms"]} ms'+
              (f', {row["error"]}' if row["error"] else '')+
              (f', {", ".join(warn)}' if warn else ''))
        if details:print("  RESUMEN:",json.dumps(details,ensure_ascii=False))
        report.append(row)
    with open("cloudflare_auditoria_solo_lectura.json","w",encoding="utf-8") as f:
        json.dump({"corteUTC":datetime.now(timezone.utc).isoformat(),
                   "consultas":report,"errores":hard_fail,"parciales":warn_count},
                  f,ensure_ascii=False,indent=2)
    print(f"TOTAL: {len(report)} consultas, {hard_fail} errores HTTP/formato, {warn_count} parciales.")
    return 1 if hard_fail else 0

if __name__=="__main__":
    sys.exit(main())
