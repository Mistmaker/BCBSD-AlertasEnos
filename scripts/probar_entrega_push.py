#!/usr/bin/env python3
"""Prueba CONTROLADA del canal Web Push; jamás publica como emergencia real.

Requiere ADMIN_TOKEN de GitHub Actions; invoca /api/test del Worker ya desplegado.
No inyecta observaciones SAT ficticias en /api/publish ni cambia estado operativo.
"""
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path
from uuid import UUID
from zoneinfo import ZoneInfo

ENDPOINT = "https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev/api/test"


def prueba():
    token = os.environ.get("ADMIN_TOKEN", "").strip()
    if not token:
        raise RuntimeError("Falta ADMIN_TOKEN en GitHub Secrets; prueba cancelada")
    request = urllib.request.Request(
        ENDPOINT,
        data=b"{}",
        method="POST",
        headers={"Content-Type": "application/json",
                 "x-admin-token": token,
                 "User-Agent": "BCBSD-Prueba-Push-Controlada/1.0"},
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            result = json.load(response)
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"Worker rechazo la prueba con HTTP {exc.code}") from None
    except (urllib.error.URLError, TimeoutError) as exc:
        raise RuntimeError("No se pudo comunicar con Cloudflare: " + type(exc).__name__) from exc

    if result.get("ok") is not True or not result.get("alertId"):
        raise RuntimeError("Worker no confirmó la creación de la PRUEBA")
    try:
        UUID(str(result["alertId"]))
    except (ValueError, TypeError, AttributeError):
        raise RuntimeError("Worker generó un ID de prueba inválido") from None
    delivery = result.get("delivery") or {}
    sent = delivery.get("acceptedByPushService", 0)
    failed = delivery.get("failed", 0)
    devices = delivery.get("subscribed", 0)

    report = {
        "fecha_ecuador": datetime.now(ZoneInfo("America/Guayaquil")).isoformat(),
        "tipo": "PRUEBA TECNICA SIMULADA, NO EMERGENCIA",
        "origen": "POST /api/test, acceso administrativo",
        "dispositivos_inscritos": devices,
        "aceptadas_servicio_push": sent,
        "fallidas": failed,
        "suscripciones_eliminadas_por_expiracion": delivery.get("expiredRemoved", 0),
        "id_prueba": result["alertId"],
        "aviso": ("Aceptación por Web Push NO equivale a recepción en pantalla. "
                  "Verificar manualmente el iPhone o Android."),
    }
    Path("resultado_prueba_push.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False))
    if sent < 1:
        raise RuntimeError("Ningún servidor Push aceptó la notificación de prueba")
    if failed:
        raise RuntimeError("Al menos una suscripción no recibió aceptación del servicio Push")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(prueba())
    except Exception as exc:
        print("ERROR EN LA PRUEBA PUSH:", str(exc), file=sys.stderr)
        sys.exit(1)
