"""BCB-SD: comprobación segura de fuentes meteorológicas e hidrológicas.
No emite alertas, no interpreta umbrales y no envía mensajes.
"""
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

FUENTES = {
    'estaciones_bcb_sd': 'https://monitor.cbsd.gob.ec/api/weather.php',
    'rio_damas': 'https://monitor.cbsd.gob.ec/api/proxi_monitor_rio_damas.php?locid=102',
}


def consultar(nombre, url):
    resultado = {'fuente': nombre, 'url': url, 'estado': 'sin_verificar'}
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'BCBSD-Monitor/0.2', 'Accept': 'application/json'})
        with urllib.request.urlopen(req, timeout=18) as resp:
            contenido = resp.read(2_000_001)
            resultado['http'] = resp.status
            if len(contenido) > 2_000_000:
                resultado['estado'] = 'respuesta_demasiado_grande'
                return resultado
            try:
                datos = json.loads(contenido.decode('utf-8-sig'))
            except (ValueError, UnicodeError):
                resultado['estado'] = 'formato_no_json'
                resultado['tipo_contenido'] = resp.headers.get('Content-Type', '')
                return resultado
            resultado['estado'] = 'json_recibido'
            resultado['tipo_raiz'] = type(datos).__name__
            resultado['claves_raiz'] = list(datos.keys())[:40] if isinstance(datos, dict) else []
            resultado['elementos_raiz'] = len(datos) if isinstance(datos, (dict, list)) else None
            # Muestra limitada para identificar el esquema. Evitar publicar si contiene datos sensibles.
            if os.getenv('MOSTRAR_MUESTRA', 'false').lower() == 'true':
                resultado['muestra'] = datos[:1] if isinstance(datos, list) else datos
            return resultado
    except urllib.error.HTTPError as e:
        resultado.update(estado='error_http', http=e.code)
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        resultado.update(estado='error_conexion', detalle=type(e).__name__)
    return resultado


def main():
    ahora = datetime.now(ZoneInfo('America/Guayaquil')).isoformat(timespec='seconds')
    reporte = {'fecha_ecuador': ahora, 'tipo': 'diagnostico_tecnico_no_alerta',
               'fuentes': [consultar(n, u) for n, u in FUENTES.items()]}
    salida = Path('diagnostico_fuentes.json')
    salida.write_text(json.dumps(reporte, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(reporte, ensure_ascii=False, indent=2))
    print(f'Archivo generado: {salida}')
    # Los errores de fuente se muestran, pero no provocan alertas meteorológicas.
    return 0


if __name__ == '__main__':
    sys.exit(main())
