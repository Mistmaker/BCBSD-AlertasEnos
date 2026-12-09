import json
import urllib.request
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

EC = ZoneInfo('America/Guayaquil')
URL_EST = 'https://monitor.cbsd.gob.ec/api/weather.php'
URL_RIO = 'https://monitor.cbsd.gob.ec/api/proxi_monitor_rio_damas.php?locid=102'

def obtener(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'BCBSD-Diagnostico/4.0', 'Accept': 'application/json'})
    with urllib.request.urlopen(req, timeout=15) as res:
        if res.status != 200:
            raise ValueError('HTTP inesperado')
        return json.load(res)

def fecha(v):
    if not isinstance(v, str): return None
    try:
        d = datetime.fromisoformat(v.replace('Z', '+00:00'))
        return d if d.tzinfo else None
    except ValueError:
        return None

def numero(v):
    return isinstance(v, (float, int)) and not isinstance(v, bool)

def main():
    ahora = datetime.now(timezone.utc)
    salida = {'fecha_ecuador': ahora.astimezone(EC).isoformat(timespec='seconds'), 'tipo': 'reporte_real_sin_envio', 'fuentes': {}}
    try:
        data = obtener(URL_EST)
        dispositivos = data.get('devices', [])
        if not isinstance(dispositivos, list): raise ValueError('devices no es lista')
        estaciones = []
        for d in dispositivos:
            if not isinstance(d, dict): continue
            t = fecha(d.get('observedAt'))
            edad = round((ahora-t.astimezone(timezone.utc)).total_seconds()/60) if t else None
            vigente = bool(t and -5 <= edad <= 30 and d.get('stale') is False)
            valores = {k: d.get(k) if vigente and numero(d.get(k)) else None for k in ('temperature','humidity','dailyRain','hourlyRain','windSpeed','windGust','pressure')}
            estaciones.append({'id': d.get('id'), 'nombre': d.get('name'), 'ubicacion': d.get('location'), 'observedAt': d.get('observedAt'), 'edad_minutos': edad, 'vigente': vigente, 'valores_sin_unidades_verificadas': valores})
        salida['fuentes']['estaciones'] = {'estado': 'recibido', 'cantidad': len(estaciones), 'dispositivos': estaciones}
    except Exception as e:
        salida['fuentes']['estaciones'] = {'estado': 'no_disponible', 'motivo': type(e).__name__}
    try:
        data = obtener(URL_RIO)
        variables = data.get('variables', {})
        if not isinstance(variables, dict): raise ValueError('variables no es objeto')
        nivel = variables.get('NIVEL DE AGUA', {})
        t = fecha(data.get('timestamp'))
        edad = round((ahora-t.astimezone(timezone.utc)).total_seconds()/60) if t else None
        vigente = bool(t and -5 <= edad <= 30)
        valor = nivel.get('value') if isinstance(nivel, dict) else None
        salida['fuentes']['rio_damas'] = {'estado': 'recibido', 'status_origen': data.get('status'), 'timestamp': data.get('timestamp'), 'edad_minutos': edad, 'vigente': vigente, 'nivel_valor_sin_unidad_verificada': valor if vigente and numero(valor) else None, 'tendencia': 'no_determinable_sin_serie_historica', 'alerta': 'no_emitida'}
    except Exception as e:
        salida['fuentes']['rio_damas'] = {'estado': 'no_disponible', 'motivo': type(e).__name__, 'alerta': 'no_emitida'}
    print(json.dumps(salida, ensure_ascii=False, indent=2))
    with open('reporte_real_v4.json', 'w', encoding='utf-8') as f:
        json.dump(salida, f, ensure_ascii=False, indent=2)

if __name__ == '__main__':
    main()
