"""Comprueba configuración y registros sin enviar avisos ni exponer credenciales."""
import json
import os
import urllib.request
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

URL = "https://vigilancia-santo-domingo-piloto.rerikloco.workers.dev"


def get(path, admin=False):
    headers = {"Accept": "application/json", "User-Agent": "BCBSD-Revision/1.0"}
    if admin:
        token = os.environ.get("ADMIN_TOKEN", "")
        if not token:
            raise RuntimeError("Falta ADMIN_TOKEN")
        headers["x-admin-token"] = token
    with urllib.request.urlopen(urllib.request.Request(URL+path, headers=headers), timeout=25) as response:
        return json.load(response)


def main():
    health = get("/api/health")
    people = get("/api/admin/people", True)
    config = get("/api/config")
    result = {"checkedAt": datetime.now(ZoneInfo("America/Guayaquil")).isoformat(),
              "configured": health.get("configured") is True,
              "adminAccess": people.get("ok") is True,
              "devices": people.get("deviceCount"), "maxDevices": health.get("maxDevices"),
              "publicPushKeyAvailable": bool(config.get("vapidPublicKey")),
              "notificationSent": False}
    Path("preparacion_push.json").write_text(json.dumps(result, ensure_ascii=False, indent=2))
    print(json.dumps(result, ensure_ascii=False))
    if not all([result["configured"], result["adminAccess"], result["publicPushKeyAvailable"]]):
        raise RuntimeError("Servicio Push incompleto")
    if not isinstance(result["devices"], int) or result["devices"] < 1:
        raise RuntimeError("No existen dispositivos registrados")


if __name__ == "__main__":
    main()
