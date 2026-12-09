
#!/usr/bin/env python3
"""Prueba local simulada. No consulta sensores ni envía WhatsApp."""

import json
import tempfile
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch

import monitorear_rio_damas as monitor


def ejecutar_prueba():
    ahora = datetime.now(monitor.ZONA)
    inicio = (ahora - timedelta(minutes=15)).replace(tzinfo=None, second=0, microsecond=0)

    escenarios = [
        ("Referencia inicial", 1.20, 0.90),
        ("Ascenso de ambos sensores", 1.35, 1.02),
        ("Lecturas sin cambios", 1.35, 1.02),
    ]

    with tempfile.TemporaryDirectory() as carpeta:
        historial = Path(carpeta) / "historial_prueba.json"

        with patch.object(monitor, "ARCHIVO", historial):
            for indice, (descripcion, sat3, sat2) in enumerate(escenarios):
                fecha = inicio + timedelta(minutes=5 * indice)
                fecha_texto = fecha.strftime("%d-%b-%Y %H:%M:%S")

                def sensor_simulado(nombre, locid):
                    nivel = sat3 if locid == 102 else sat2
                    return {
                        "sensor": nombre,
                        "locid": locid,
                        "timestamp": fecha_texto,
                        "nivel_m": nivel,
                        "fecha": fecha.replace(tzinfo=monitor.ZONA),
                    }

                print("\n" + "=" * 45)
                print("ESCENARIO:", descripcion)
                print("=" * 45)

                with patch.object(
                    monitor, "consultar", side_effect=sensor_simulado
                ):
                    monitor.main()

        print("\nPRUEBA FINALIZADA.")
        print("No se consultaron sensores reales.")
        print("No se enviaron mensajes de WhatsApp.")


if __name__ == "__main__":
    ejecutar_prueba()
