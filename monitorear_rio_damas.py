#!/usr/bin/env python3
"""SAT Damas: avisa sobre ascensos observados; NO diagnostica inundaciones."""
import json
import os
import urllib.request
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

ZONA = ZoneInfo('America/Guayaquil')
BASE = 'https://monitor.cbsd.gob.ec/api/proxi_monitor_rio_damas.php?locid='
SENSORES = {'SAT 3': 102, 'SAT 2': 101}
HISTORIAL = Path(os.getenv('HISTORIAL_DAMAS', 'historial_rio_damas.json'))
MAX_ANTIGUEDAD_MIN = 20
MAX_INTERVALO_MIN = 60


def fecha(texto):
    return datetime.strptime(texto, '%d-%b-%Y %H:%M:%S').replace(tzinfo=ZONA)


def consultar(nombre, locid):
    req = urllib.request.Request(BASE + str(locid), headers={'User-Agent': 'BCBSD-SAT/3.0'})
    with urllib.request.urlopen(req, timeout=20) as response:
        dato = json.load(response)
    if dato.get('status') != 'success' or str(dato.get('locid')) != str(locid):
        raise ValueError('Respuesta SAT inválida')
    valor = dato.get('variables', {}).get('NIVEL DE AGUA', {}).get('value')
    if isinstance(valor, bool) or not isinstance(valor, (int, float)) or not 0 <= valor <= 30:
        raise ValueError('Nivel SAT inválido')
    marca = dato['timestamp']
    return {'sensor': nombre, 'locid': locid, 'timestamp': marca,
            'nivel_m': round(float(valor), 3), 'fecha': fecha(marca)}


def cargar():
    if not HISTORIAL.exists():
        return {'version': 3, 'sensores': {}, 'eventos': {}}
    data = json.loads(HISTORIAL.read_text(encoding='utf-8'))
    if 'sensores' not in data:
        data = {'version': 3, 'sensores': {k: v for k, v in data.items() if k in ('101', '102')}, 'eventos': {}}
    if not isinstance(data['sensores'], dict):
        raise ValueError('Historial inválido')
    data.setdefault('eventos', {})
    return data


def mensaje(r, previo):
    return (f"🚨 AVISO PREVENTIVO – ASCENSO DEL RÍO DAMAS\n\n"
            f"Sensor: {r['sensor']}\n"
            f"Nivel anterior: {float(previo['nivel_m']):.2f} m\n"
            f"Nivel observado: {r['nivel_m']:.2f} m\n"
            f"Variación: +{(r['nivel_m'] - float(previo['nivel_m'])) * 100:.1f} cm\n"
            f"Lectura: {r['timestamp']} (Ecuador)\n"
            "Fuente: SAT BCB-SD – monitor.cbsd.gob.ec\n\n"
            "Ascenso observado; no implica por sí solo inundación. Mantener vigilancia del cauce.")


def enviar(m):
    from reporte_meteorologico import enviar_whatsapp
    enviar_whatsapp(m)


def ejecutar(consultar_fn=consultar, enviar_fn=enviar, ahora=None):
    ahora = ahora or datetime.now(ZONA)
    data = cargar()
    resultados = []
    pendientes = []
    for nombre, locid in SENSORES.items():
        key = str(locid)
        try:
            r = consultar_fn(nombre, locid)
            edad = (ahora - r['fecha']).total_seconds() / 60
            if not -5 <= edad <= MAX_ANTIGUEDAD_MIN:
                resultados.append({'sensor': nombre, 'estado': 'lectura_desactualizada'})
                continue
            registros = data['sensores'].get(key, [])
            if registros:
                anterior = registros[-1]
                intervalo = (r['fecha'] - fecha(anterior['timestamp'])).total_seconds() / 60
                if intervalo <= 0:
                    resultados.append({'sensor': nombre, 'estado': 'lectura_repetida'})
                    continue
                if intervalo <= MAX_INTERVALO_MIN and r['nivel_m'] > float(anterior['nivel_m']):
                    # No se repite un aviso para el mismo timestamp.
                    if data['eventos'].get(key, {}).get('ultimo_aviso') != r['timestamp']:
                        pendientes.append((key, r, anterior))
            registros.append({'timestamp': r['timestamp'], 'nivel_m': r['nivel_m']})
            data['sensores'][key] = registros[-288:]
            resultados.append({'sensor': nombre, 'estado': 'actualizado', 'nivel_m': r['nivel_m']})
        except Exception as exc:
            resultados.append({'sensor': nombre, 'estado': 'error', 'detalle': str(exc)})

    # Guardar el historial de lecturas antes de notificar. El aviso queda marcado
    # solamente después de una respuesta aceptada por Meta.
    def guardar():
        HISTORIAL.parent.mkdir(parents=True, exist_ok=True)
        tmp = HISTORIAL.with_suffix('.tmp')
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
        tmp.replace(HISTORIAL)

    guardar()
    for key, r, previo in pendientes:
        if os.getenv('ENVIAR_WHATSAPP') != 'true':
            print('SIMULACION:', mensaje(r, previo))
            continue
        try:
            enviar_fn(mensaje(r, previo))
            data['eventos'][key] = {'ultimo_aviso': r['timestamp'], 'nivel_m': r['nivel_m']}
            guardar()
        except Exception as exc:
            # Si falla el envío, la ejecución falla para que el error sea visible.
            raise RuntimeError(f'WhatsApp no aceptó el aviso de {r["sensor"]}: {exc}') from exc
    print(json.dumps({'resultados': resultados, 'avisos_detectados': len(pendientes)}, ensure_ascii=False))


if __name__ == '__main__':
    ejecutar()
