"""Inspección estructural de APIs BCB-SD; sin alertas ni publicación de valores."""
import json
import urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo

FUENTES = {
    'estaciones_bcb_sd': 'https://monitor.cbsd.gob.ec/api/weather.php',
    'rio_damas': 'https://monitor.cbsd.gob.ec/api/proxi_monitor_rio_damas.php?locid=102',
}
MAX_DEPTH = 5
MAX_KEYS = 45

def estructura(valor, profundidad=0):
    if profundidad >= MAX_DEPTH:
        return {'tipo': type(valor).__name__, 'nota': 'profundidad_limite'}
    if isinstance(valor, dict):
        claves = list(valor.keys())[:MAX_KEYS]
        return {'tipo': 'objeto', 'numero_claves': len(valor),
                'campos': {str(k): estructura(valor[k], profundidad + 1) for k in claves}}
    if isinstance(valor, list):
        return {'tipo': 'lista', 'cantidad': len(valor),
                'estructura_primer_elemento': estructura(valor[0], profundidad + 1) if valor else None}
    return {'tipo': type(valor).__name__}  # Nunca imprime valores reales

def main():
    salida = {'fecha_ecuador': datetime.now(ZoneInfo('America/Guayaquil')).isoformat(timespec='seconds'),
              'tipo': 'inspeccion_de_campos_sin_valores', 'fuentes': []}
    for nombre, url in FUENTES.items():
        resultado = {'fuente': nombre}
        try:
            peticion = urllib.request.Request(url, headers={'User-Agent': 'BCBSD-Diagnostico/0.3', 'Accept': 'application/json'})
            with urllib.request.urlopen(peticion, timeout=20) as respuesta:
                cuerpo = respuesta.read(2_000_001)
                if len(cuerpo) > 2_000_000:
                    raise ValueError('respuesta_muy_grande')
                datos = json.loads(cuerpo.decode('utf-8-sig'))
                resultado['http'] = respuesta.status
                resultado['estructura'] = estructura(datos)
        except Exception as error:
            resultado['error_tipo'] = type(error).__name__
            resultado['detalle'] = 'No se pudo inspeccionar la fuente; no se emitio alerta.'
        salida['fuentes'].append(resultado)
    print(json.dumps(salida, ensure_ascii=False, indent=2))

if __name__ == '__main__':
    main()
