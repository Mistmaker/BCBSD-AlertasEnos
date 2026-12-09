
import os
import json
import urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo

# SISTEMA DE REPORTES METEOROLÓGICOS BCB-SD
# Primera versión: prueba de envío por WhatsApp.
# No contiene datos meteorológicos inventados.

ZONA = ZoneInfo("America/Guayaquil")
TELEFONO_ID = os.environ.get("WHATSAPP_PHONE_NUMBER_ID", "")
TOKEN = os.environ.get("WHATSAPP_TOKEN", "")
DESTINATARIO = os.environ.get("WHATSAPP_DESTINATARIO", "")


def preparar_reporte():
    fecha = datetime.now(ZONA).strftime("%d/%m/%Y %H:%M")

    return (
        "🚨 REPORTE METEOROLÓGICO – SANTO DOMINGO\n\n"
        "Sistema de monitoreo y alerta temprana BCB-SD\n\n"
        f"📅 Fecha: {fecha} (Ecuador)\n\n"
        "🌧️ Estaciones meteorológicas: integración pendiente.\n"
        "🌊 Río Damas: integración pendiente.\n"
        "⚠️ INAMHI y SNGR: integración pendiente.\n\n"
        "MENSAJE DE PRUEBA AUTOMATIZADA.\n"
        "No representa condiciones meteorológicas reales."
    )


def enviar_whatsapp(mensaje):
    if not all([TELEFONO_ID, TOKEN, DESTINATARIO]):
        raise RuntimeError(
            "Faltan credenciales configuradas como secretos."
        )

    url = (
        "https://graph.facebook.com/v26.0/"
        f"{TELEFONO_ID}/messages"
    )

    datos = {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": DESTINATARIO,
        "type": "text",
        "text": {
            "preview_url": False,
            "body": mensaje
        }
    }

    solicitud = urllib.request.Request(
        url,
        data=json.dumps(datos).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {TOKEN}",
            "Content-Type": "application/json"
        },
        method="POST"
    )

    with urllib.request.urlopen(
        solicitud, timeout=20
    ) as respuesta:
        print("Estado HTTP:", respuesta.status)
        print("Solicitud aceptada por Meta.")


if __name__ == "__main__":
    reporte = preparar_reporte()

    if os.environ.get("ENVIAR_WHATSAPP") == "true":
        enviar_whatsapp(reporte)
    else:
        print(reporte)
        print("\nModo seguro: envío desactivado.")
