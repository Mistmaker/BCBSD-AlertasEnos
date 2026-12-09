#!/usr/bin/env python3
"""Vigilancia BCB-SD: observaciones, avisos oficiales y novedades verificables.

El estado y la cola se conservan antes de enviar. Una aceptación de Meta no
equivale a entrega al teléfono. No se crean alertas a partir de páginas genéricas.
"""
import hashlib
import html
import io
import json
import math
import os
import re
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta
from email.utils import parsedate_to_datetime
from pathlib import Path
from zoneinfo import ZoneInfo

EC = ZoneInfo('America/Guayaquil')
STATE = Path(os.getenv('ESTADO_VIGILANCIA', 'historial_vigilancia.json'))
WEATHER = 'https://monitor.cbsd.gob.ec/api/weather.php'
RIVER = 'https://monitor.cbsd.gob.ec/api/proxi_monitor_rio_damas.php?locid='
CAP_FEED = 'https://cap-sources.s3.amazonaws.com/ec-inamhi-es/rss.xml'
SNGR_FEED = 'https://www.gestionderiesgos.gob.ec/feed/'
ECU_FEED = 'https://ecu911.gob.ec/feed/'
ROAD_PAGE = 'https://www.ecu911.gob.ec/consulta-de-vias/'
ROAD_API = 'https://ecu911.gob.ec/Services/WSVias/ViasWeb.php?estado=A&and:%3C%3E:EstadoActual-id=593&order=Provincia-descripcion&limit=200&start=0'
SNGR_RIVERS = 'https://alertasecuador.gob.ec/infografias/lluvias/reporte_estado_rios.pdf'
SNGR_EVENTS = 'https://sgrportal.gestionderiesgos.gob.ec/server/rest/services/Hosted/EVENT_ADV_HOST/FeatureServer/0/query'
INAMHI_PDF = 'https://www.inamhi.gob.ec/pronostico/advertencia.pdf'
SNGR_WEATHER_PDF = 'https://alertasecuador.gob.ec/infografias/pronostico/pronostico.pdf'
STATIONS = {'ambient-1', 'ambient-2', 'ambient-3', 'ambient-5', 'ambient-6'}
CANTON_POINTS = [(-.25, -79.17), (-.31, -78.99), (-.56, -79.23),
                 (.06, -79.31), (.07, -79.04), (-.36, -79.3)]
TERRITORY = ['santo domingo', 'alluriquin', 'santa maria del toachi',
             'valle hermoso', 'san jacinto del bua', 'san vicente del nila',
             'luz de america', 'puerto limon', 'el esfuerzo', 'las mercedes',
             'aloag', 'los bancos']
NS = {'c': 'urn:oasis:names:tc:emergency:cap:1.2'}


def norm(s):
    return ''.join(c for c in unicodedata.normalize('NFD', str(s).lower())
                   if unicodedata.category(c) != 'Mn')


def plain(s):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]*>', ' ', str(s or '')))).strip()


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:24]


def date(s):
    if not isinstance(s, str):
        raise ValueError('fecha ausente')
    try:
        result = datetime.fromisoformat(s.replace('Z', '+00:00'))
    except ValueError:
        result = datetime.strptime(s, '%d-%b-%Y %H:%M:%S').replace(tzinfo=EC)
    if result.tzinfo is None:
        raise ValueError('fecha sin zona horaria')
    return result


def fresh(stamp, now, minutes=30):
    try:
        return -5 <= (now - date(stamp)).total_seconds() / 60 <= minutes
    except (ValueError, TypeError):
        return False


def numeric(value, low=0, high=1000):
    return (isinstance(value, (float, int)) and not isinstance(value, bool)
            and math.isfinite(value) and low <= value <= high)


def rain_category(mm):
    if not numeric(mm):
        raise ValueError('lluvia inválida')
    if mm == 0:
        return 0, 'Sin lluvia'
    if mm < 10:
        return 1, 'Débil'
    if mm < 20:
        return 2, 'Moderada'
    if mm < 42:
        return 3, 'Fuerte'
    if mm < 70:
        return 4, 'Muy fuerte'
    return 5, 'Extrema'


def fetch(url, limit=6_000_000):
    if urllib.parse.urlsplit(url).scheme != 'https':
        raise ValueError('fuente debe usar HTTPS')
    error = None
    for attempt in range(2):
        try:
            request = urllib.request.Request(url, headers={'User-Agent': 'BCBSD-Vigilancia/1.0',
                                                          'Accept': '*/*'})
            with urllib.request.urlopen(request, timeout=18) as response:
                body = response.read(limit + 1)
            if len(body) > limit:
                raise ValueError('respuesta demasiado grande')
            return body
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            error = exc
    reason = getattr(error, 'reason', None)
    detail = type(reason).__name__ + ': ' + str(reason) if reason is not None else str(error)
    raise RuntimeError(type(error).__name__ + ': ' + detail[:250])


def get_json(url):
    return json.loads(fetch(url).decode('utf-8-sig'))


def load_state(path=STATE):
    if path.exists():
        state = json.loads(path.read_text(encoding='utf-8'))
        if not isinstance(state, dict) or state.get('version') != 1:
            raise ValueError('estado de vigilancia inválido; se conserva el archivo')
        for key in ['stations', 'rivers', 'sent', 'outbox', 'rain_notified', 'roads']:
            if not isinstance(state.get(key), dict):
                raise ValueError('estructura de estado inválida: ' + key)
        return state
    state = dict(version=1, stations={}, rivers={}, sent={}, outbox={}, rain_notified={}, roads={})
    old = Path('historial_rio_damas.json')
    if old.exists():
        data = json.loads(old.read_text(encoding='utf-8'))
        for key, records in data.get('sensores', data).items():
            if str(key) in ['101', '102'] and isinstance(records, list) and records:
                last = records[-1]
                if numeric(last.get('nivel_m'), 0, 30):
                    date(last['timestamp'])
                    state['rivers'][str(key)] = last
    return state


def save_state(state, path=STATE):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding='utf-8')
    temp.replace(path)


def event(kind, identity, message, expires, observed, **meta):
    return dict(key=kind + ':' + digest(identity), kind=kind, message=message,
                expires=expires.isoformat(), observed=observed.isoformat(), **meta)


def observed_events(weather, rivers, state, now):
    events, health, active_rain, rises = [], {}, {}, []
    devices = weather.get('devices', []) if isinstance(weather, dict) else []
    if not isinstance(devices, list):
        devices = []
    found = set()
    for d in devices:
        sid = d.get('id')
        if sid not in STATIONS:
            continue
        found.add(sid)
        if d.get('stale') is not False or not fresh(d.get('observedAt'), now):
            health[sid] = 'lectura desactualizada'
            continue
        if not numeric(d.get('hourlyRain')):
            health[sid] = 'lluvia ausente o inválida'
            continue
        health[sid] = 'vigente'
        old = state['stations'].get(sid)
        if old and date(d['observedAt']) < date(old['observedAt']):
            health[sid] = 'lectura anterior al historial'
            continue
        rank, label = rain_category(d['hourlyRain'])
        current = dict(id=sid, name=d['name'], location=d.get('location', ''),
                       observedAt=d['observedAt'], hourlyRain=d['hourlyRain'],
                       dailyRain=d.get('dailyRain'), rank=rank)
        state['stations'][sid] = current
        if rank < 3:
            state['rain_notified'].pop(sid, None)
        else:
            active_rain[sid] = current
    for sid in sorted(STATIONS - found):
        health[sid] = 'estación ausente'
    for locid, data in rivers.items():
        name = 'SAT 2' if str(locid) == '101' else 'SAT 3'
        try:
            level = data['variables']['NIVEL DE AGUA']['value']
            stamp = data['timestamp']
            if data.get('status') != 'success' or str(data.get('locid')) != str(locid):
                raise ValueError('sensor no coincide')
            if not numeric(level, 0, 30) or not fresh(stamp, now, 20):
                raise ValueError('lectura inválida o antigua')
            health[name] = 'vigente'
            previous = state['rivers'].get(str(locid))
            current = dict(timestamp=stamp, nivel_m=level)
            if previous:
                interval = (date(stamp) - date(previous['timestamp'])).total_seconds() / 60
                if interval <= 0:
                    continue
                # Una consulta horaria puede retrasarse. No extrapolar a través de vacíos largos.
                if interval <= 90 and level >= 1.50 and level > previous['nivel_m']:
                    rises.append(dict(name=name, locid=locid, previous=previous, current=current))
            state['rivers'][str(locid)] = current
        except (KeyError, ValueError, TypeError):
            health[name] = 'lectura inválida o antigua'
    combined_station = active_rain.get('ambient-6')
    for rise in rises:
        stamp = date(rise['current']['timestamp'])
        previous = rise['previous']
        cm = (rise['current']['nivel_m'] - previous['nivel_m']) * 100
        title = '🚨 AVISO PREVENTIVO – ASCENSO DEL RÍO DAMAS'
        extra = ''
        kind = 'ascenso'
        if combined_station and abs((date(combined_station['observedAt']) - stamp).total_seconds()) <= 1200:
            kind = 'combinado'
            title = '🚨 VIGILANCIA COMBINADA – ALLURIQUÍN'
            extra = (f"Lluvia observada: {combined_station['hourlyRain']:.1f} mm/h "
                     f"({rain_category(combined_station['hourlyRain'])[1]})\n"
                     f"Hora estación: {date(combined_station['observedAt']).astimezone(EC):%d/%m/%Y %H:%M}\n")
        msg = (f"{title}\n\nSensor: {rise['name']}\n"
               f"Nivel anterior: {previous['nivel_m']:.2f} m ({previous['timestamp']})\n"
               f"Nivel observado: {rise['current']['nivel_m']:.2f} m\nVariación: +{cm:.1f} cm\n"
               f"Lectura: {stamp.astimezone(EC):%d/%m/%Y %H:%M} (Ecuador)\n{extra}"
               "Fuente: SAT y estaciones BCB-SD – https://monitor.cbsd.gob.ec/\n\n"
               "Mantener vigilancia del cauce y alejarse de las riberas. "
               "Un ascenso observado no confirma inundación.")
        meta = dict(river_id=str(rise['locid']))
        if kind == 'combinado':
            meta.update(rain_id='ambient-6', rain_rank=combined_station['rank'])
        events.append(event(kind, [rise['locid'], rise['current']['timestamp']], msg,
                            stamp + timedelta(minutes=40), stamp, **meta))
    for sid, d in active_rain.items():
        if sid == 'ambient-6' and any(e['kind'] == 'combinado' for e in events):
            continue
        notified = state['rain_notified'].get(sid, {})
        if d['rank'] <= notified.get('rank', 0):
            continue
        stamp = date(d['observedAt'])
        daily = f"Acumulado diario: {d['dailyRain']:.1f} mm\n" if numeric(d['dailyRain']) else ''
        msg = (f"🌧️ AVISO DE LLUVIA – {rain_category(d['hourlyRain'])[1].upper()}\n\n"
               f"Estación: {d['name']}\nSector: {d['location']}\n"
               f"Lluvia observada: {d['hourlyRain']:.1f} mm/h\n{daily}"
               f"Lectura: {stamp.astimezone(EC):%d/%m/%Y %H:%M} (Ecuador)\n"
               "Fuente: estaciones BCB-SD – https://monitor.cbsd.gob.ec/\n\n"
               "Evitar ríos y zonas inundables; vigilar drenajes y laderas. "
               "Clasificación operativa de lluvia; no es una declaratoria oficial de alerta.")
        events.append(event('lluvia', [sid, stamp.isoformat(), d['rank']], msg,
                            stamp + timedelta(minutes=65), stamp, rain_id=sid, rain_rank=d['rank']))
    return events, health


def point_in_polygon(lat, lon, polygon):
    points = [tuple(map(float, token.split(','))) for token in polygon.split()]
    inside = False
    for (ay, ax), (by, bx) in zip(points, points[1:] + points[:1]):
        if (ay > lat) != (by > lat) and lon < (bx - ax) * (lat - ay) / (by - ay) + ax:
            inside = not inside
    return inside


def cap_records(body, url):
    root = ET.fromstring(body)
    def read(key, node=root):
        return node.findtext('c:' + key, '', NS).strip()
    records = []
    for info in root.findall('c:info', NS):
        if not read('language', info).lower().startswith('es'):
            continue
        areas = info.findall('c:area', NS)
        area_desc = '; '.join(read('areaDesc', area) for area in areas)
        relevant = 'santo domingo' in norm(area_desc)
        # Una etiqueta explícita de otra provincia no se anula con un polígono
        # contradictorio. Usar el boletín PDF como respaldo, sin trasladar severidad.
        if not area_desc or norm(area_desc) in ['ecuador', 'region litoral', 'litoral']:
            for area in areas:
                for poly in area.findall('c:polygon', NS):
                    try:
                        relevant |= any(point_in_polygon(*point, poly.text or '') for point in CANTON_POINTS)
                    except ValueError:
                        pass
        records.append(dict(id=read('identifier'), status=read('status'), msgType=read('msgType'),
                            references=read('references'), issued=read('sent'),
                            onset=read('onset', info) or read('effective', info),
                            expires=read('expires', info), event=read('event', info),
                            headline=read('headline', info), description=read('description', info),
                            instruction=read('instruction', info), severity=read('severity', info),
                            area=area_desc, relevant=relevant, url=read('web', info) or url))
    return records


def collect_cap():
    root = ET.fromstring(fetch(CAP_FEED))
    links = [i.findtext('link', '').strip() for i in root.findall('.//item')[:30]]
    links = [u for u in links if u.startswith('https://cap-sources.s3.amazonaws.com/ec-inamhi-es/')]
    records, errors = [], []
    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = {pool.submit(fetch, url): url for url in links}
        for future in as_completed(futures):
            try:
                records.extend(cap_records(future.result(), futures[future]))
            except Exception:
                errors.append(futures[future])
    if links and not records:
        raise RuntimeError('CAP no pudo leer los documentos')
    return {'records': records, 'failed_documents': len(errors)}


def cap_events(payload, now):
    records = payload['records']
    replaced = set()
    for r in records:
        if r['msgType'] in ['Cancel', 'Update']:
            for ref in r['references'].split():
                parts = ref.split(',')
                if len(parts) >= 2:
                    replaced.add(parts[1])
    events, seen = [], set()
    for r in sorted(records, key=lambda r: r['issued'], reverse=True):
        if r['status'] != 'Actual' or r['msgType'] == 'Cancel' or r['id'] in replaced or not r['relevant']:
            continue
        try:
            expiry = date(r['expires'])
            issued = date(r['issued'])
            if expiry <= now or issued > now + timedelta(minutes=5):
                continue
        except ValueError:
            continue
        identity = [norm(r['headline']), r['expires'], r['severity']]
        if digest(identity) in seen:
            continue
        seen.add(digest(identity))
        severity = {'Extreme': 'Extrema', 'Severe': 'Severa', 'Moderate': 'Moderada', 'Minor': 'Menor'}.get(r['severity'], r['severity'])
        msg = (f"⚠️ AVISO OFICIAL INAMHI – SANTO DOMINGO\n\n{r['headline']}\n"
               f"Severidad publicada: {severity}\nZona CAP: {r['area'] or 'polígono que incluye el cantón'}\n"
               f"Emitido: {issued.astimezone(EC):%d/%m/%Y %H:%M}\n"
               f"Vigente hasta: {expiry.astimezone(EC):%d/%m/%Y %H:%M} (Ecuador)\n"
               f"{plain(r['description'])[:650]}\n"
               f"Fuente: INAMHI / CAP oficial\n{r['url']}\n\n"
               "Vigilar cauces y laderas; seguir las indicaciones de las autoridades. "
               "Aviso provincial con cobertura del cantón; no confirma un evento en cada sector.")
        events.append(event('inamhi', identity, msg, expiry, issued))
    return events


def relevant_text(text):
    value = norm(text)
    return any(term in value for term in TERRITORY)


def rss_events(body, source, now):
    root = ET.fromstring(body)
    events = []
    keywords = ['alerta', 'advertencia', 'cierre', 'cerrada', 'cerrado', 'derrumbe',
                'deslizamiento', 'socavamiento', 'inundacion', 'desbord', 'crecida',
                'accidente', 'colapso', 'lluvia', 'riada']
    for item in root.findall('.//item')[:30]:
        title = plain(item.findtext('title', ''))
        description = plain(item.findtext('description', ''))
        content = plain(' '.join((node.text or '') for node in item if node.tag.endswith('encoded')))
        text = ' '.join([title, description, content])
        if not relevant_text(text) or not any(k in norm(text) for k in keywords):
            continue
        try:
            issued = parsedate_to_datetime(item.findtext('pubDate', ''))
        except (ValueError, TypeError):
            continue
        if issued.tzinfo is None or not timedelta(minutes=-5) <= now - issued <= timedelta(hours=48):
            continue
        link = item.findtext('link', '').strip()
        expected = 'gestionderiesgos.gob.ec' if source == 'SNGR' else 'ecu911.gob.ec'
        host = urllib.parse.urlsplit(link).hostname or ''
        if host != expected and host != 'www.' + expected:
            continue
        local_sentences = [s.strip() for s in re.split(r'(?<=[.!?])\s+', text) if relevant_text(s)]
        excerpt = (local_sentences[0] if local_sentences else description)[:550]
        msg = (f"⚠️ PUBLICACIÓN OFICIAL – {source}\n\n{title}\n{excerpt}\n"
               f"Publicado: {issued.astimezone(EC):%d/%m/%Y %H:%M} (Ecuador)\n"
               f"Fuente: {source}\n{link}\n\n"
               "Verificar la situación local y seguir instrucciones oficiales; "
               "la hora de publicación no garantiza que una vía continúe cerrada.")
        events.append(event('publicacion', [source, link, digest(text)], msg,
                            issued + timedelta(hours=48), issued))
    return events


def road_events(payload, state, now):
    rows = payload.get('data')
    if not isinstance(rows, list):
        raise ValueError('ECU 911: estructura vial inválida')
    events = []
    for row in rows:
        province = plain(row.get('Provincia', {}).get('descripcion', ''))
        name = plain(row.get('descripcion', ''))
        if not relevant_text(province + ' ' + name):
            continue
        status = plain(row.get('EstadoActual', {}).get('nombre', ''))
        notes = plain(row.get('observaciones', ''))
        if not status:
            continue
        alternate = ', '.join(plain(r.get('Via', {}).get('descripcion', '')) for r in row.get('DetalleViaAlterna', []) or [])
        identity = [name, status, notes, alternate]
        fingerprint = digest(identity)
        old = state['roads'].get(name)
        old_fingerprint = old.get('fingerprint') if isinstance(old, dict) else old
        cycle = (old.get('cycle', 0) if isinstance(old, dict) else 0) + int(old_fingerprint != fingerprint)
        state['roads'][name] = {'fingerprint': fingerprint, 'cycle': cycle}
        text = norm(status + ' ' + notes)
        serious = any(w in text for w in ['cerrad', 'cierre', 'inhabilitad', 'restring', 'desliz', 'derrum', 'colapso', 'socava', 'accidente', 'parcial'])
        reopened = old is not None and old_fingerprint != fingerprint and any(w in norm(status) for w in ['habilitad', 'abiert'])
        if not serious and not reopened:
            continue
        msg = (f"🚧 NOVEDAD VIAL OFICIAL – SANTO DOMINGO Y ACCESOS\n\nVía: {name}\n"
               f"Provincia: {province}\nEstado publicado: {status}\nObservaciones: {notes or 'No publicadas'}\n"
               f"Ruta alterna publicada: {alternate or 'No publicada'}\n"
               f"Consulta: {now.astimezone(EC):%d/%m/%Y %H:%M} (Ecuador)\n"
               f"Fuente: ECU 911\n{ROAD_PAGE}\n\n"
               "No ingresar a tramos restringidos. Confirmar el estado antes de desplazarse. "
               "Hora de consulta; el servicio no garantiza hora de actualización del incidente.")
        events.append(event('via', identity + [cycle], msg, now + timedelta(hours=2), now, road_name=name))
    return events


def pdf_text(body):
    from pypdf import PdfReader
    if not body.startswith(b'%PDF'):
        raise ValueError('el documento no es PDF')
    return '\n'.join(page.extract_text(extraction_mode='layout') for page in PdfReader(io.BytesIO(body)).pages)


def collect_weather_pdf():
    errors = []
    for url in [INAMHI_PDF, SNGR_WEATHER_PDF]:
        try:
            return {'text': pdf_text(fetch(url)), 'url': url}
        except Exception as exc:
            errors.append(str(exc))
    raise RuntimeError('INAMHI y Alertas Ecuador: boletín PDF no disponible')


def weather_pdf_events(payload, now):
    text = payload['text']
    flat = norm(plain(text))
    if 'santo domingo' not in flat:
        return []
    months = {m: i for i, m in enumerate(['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
                                        'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'], 1)}
    issued_match = re.search(r'fecha y hora de emision:.{0,45}?(\d{1,2}) de (\w+) de (\d{4}),?\s*(\d{1,2}):(\d{2})', flat)
    validity = re.search(r'vigencia:\s*desde\s*(\d{1,2})[h:](\d{2})\s*del?\s*(\d{1,2})(?:\s*de\s*(\w+))?\s*hasta\s*(?:las\s*)?(\d{1,2})[h:](\d{2})\s*del?\s*(\d{1,2})\s*de\s*(\w+)\s*de\s*(\d{4})', flat)
    if not issued_match or not validity:
        raise ValueError('INAMHI PDF: emisión o vigencia no verificable')
    issued = datetime(int(issued_match[3]), months[issued_match[2]], int(issued_match[1]),
                      int(issued_match[4]), int(issued_match[5]), tzinfo=EC)
    expiry = datetime(int(validity[9]), months[validity[8]], int(validity[7]),
                      int(validity[5]), int(validity[6]), tzinfo=EC)
    if expiry <= now or issued > now + timedelta(minutes=5):
        return []
    number = re.search(r'boletin meteorologico nro\.?\s*(\d+)', flat)
    level = re.search(r'nivel amenaza(?: meteorologica)?:\s*(.{1,70}?)\s+fenomeno:', flat)
    phenomenon = re.search(r'fenomeno:\s*(.{1,160}?)\s+descripcion', flat)
    # La escala del boletín es pronóstico/amenaza, distinta de mm/h de las estaciones.
    header = phenomenon[1].upper() if phenomenon else 'ADVERTENCIA METEOROLÓGICA'
    threat = level[1].upper() if level else 'Consultar el boletín'
    title = 'Boletín ' + number[1] if number else 'Boletín meteorológico'
    msg = (f"⚠️ AVISO OFICIAL INAMHI – SANTO DOMINGO\n\n{title}: {header}\n"
           f"Nivel de amenaza publicado: {threat}\n"
           "El boletín incluye Santo Domingo entre las zonas afectadas.\n"
           f"Emisión: {issued:%d/%m/%Y %H:%M}\nVigente hasta: {expiry:%d/%m/%Y %H:%M} (Ecuador)\n"
           f"Fuente: INAMHI / Alertas Ecuador (SNGR)\n{payload['url']}\n\n"
           "Vigilar cauces y laderas; evitar riberas y atender las indicaciones oficiales. "
           "Es un pronóstico provincial; no confirma lluvia ni inundación en todos los sectores.")
    return [event('inamhi_boletin', [title, expiry.isoformat(), digest(flat)], msg, expiry, issued)]


def collect_sngr_events():
    fields = ('objectid,canton,provincia,parroquia,sector,evento,fechadelevento,horadelevento,'
              'fechaultimaactualizacion,horaultimaactualizacion,estadoactualdelaviaodelinf,'
              'viaalterna,descripciongeneraldeevento,estadodelevento')
    # FechaUltimaActualizacion es texto, no fecha SQL: filtrar después de parsear.
    rows = []
    for offset in range(0, 10000, 200):
        query = dict(f='json', where="UPPER(canton) LIKE '%SANTO DOMINGO%'", outFields=fields,
                     returnGeometry='false', orderByFields='objectid DESC', resultRecordCount=200,
                     resultOffset=offset)
        payload = get_json(SNGR_EVENTS + '?' + urllib.parse.urlencode(query))
        if 'error' in payload or not isinstance(payload.get('features'), list):
            raise RuntimeError('SNGR: consulta de eventos no disponible')
        rows.extend(payload['features'])
        if not payload.get('exceededTransferLimit'):
            return {'features': rows, 'exceededTransferLimit': False}
    raise RuntimeError('SNGR: consulta incompleta; se alcanzó límite de paginación')


def sngr_event_date(value, hour=''):
    if numeric(value, 0, 10**15):
        return datetime.fromtimestamp(value / 1000, EC)
    value = str(value or '').strip()
    for fmt in ['%d/%m/%Y', '%Y-%m-%d', '%d-%m-%Y']:
        try:
            dt = datetime.strptime(value[:10], fmt).replace(tzinfo=EC)
            match = re.match(r'(\d{1,2})[:hH](\d{2})', str(hour))
            if not match:
                raise ValueError('hora de evento ausente')
            return dt.replace(hour=int(match[1]), minute=int(match[2]))
        except ValueError:
            continue
    return date(value)


def sngr_incident_events(payload, now):
    events = []
    for feature in payload.get('features', []):
        r = feature.get('attributes', {})
        if 'santo domingo' not in norm(r.get('canton', '')):
            continue
        try:
            occurred = sngr_event_date(r.get('fechadelevento'), r.get('horadelevento'))
            updated = sngr_event_date(r.get('fechaultimaactualizacion'), r.get('horaultimaactualizacion'))
        except (ValueError, OverflowError, OSError):
            # Sin fecha de actualización verificable no afirmar una novedad actual.
            continue
        if not timedelta(minutes=-5) <= now - updated <= timedelta(hours=24):
            continue
        kind = plain(r.get('evento', ''))
        description = plain(r.get('descripciongeneraldeevento', ''))
        road = plain(r.get('estadoactualdelaviaodelinf', ''))
        text = norm(kind + ' ' + description + ' ' + road)
        if not any(k in text for k in ['desliz', 'inund', 'socava', 'socavon', 'hundimiento', 'derrum', 'colapso',
                                       'aluvion', 'crecida', 'accidente', 'siniestro de transito', 'cerrad', 'cierre', 'restring']):
            continue
        location = ' / '.join(plain(r.get(k, '')) for k in ['canton', 'parroquia', 'sector'])
        alternate = plain(r.get('viaalterna', ''))
        msg = (f"⚠️ NOVEDAD TERRITORIAL VERIFICADA – SNGR\n\nEvento: {kind}\nLugar: {location}\n"
               f"Situación publicada: {description[:600]}\n"
               f"Estado vial publicado: {road or 'No consta'}\nRuta alterna: {alternate or 'No consta'}\n"
               f"Evento: {occurred:%d/%m/%Y %H:%M}\nActualización: {updated:%d/%m/%Y %H:%M} (Ecuador)\n"
               "Fuente: registro oficial SNGR\nhttps://alertasecuador.gob.ec/\n\n"
               "Evitar sectores afectados y confirmar restricciones antes de desplazarse.")
        identity = [r.get('objectid'), kind, location, description, road, alternate]
        events.append(event('sngr_incidente', identity, msg, updated + timedelta(hours=24), updated))
    return events


def sngr_river_events(body, now):
    text = pdf_text(body)
    cut = re.search(r'Fecha y hora de corte:\s*(\d{2}/\d{2}/\d{4})\s+(\d{1,2})[hH:](\d{2})', text)
    if not cut:
        raise ValueError('SNGR: fecha de corte no verificable')
    stamp = datetime.strptime(f'{cut[1]} {cut[2]}:{cut[3]}', '%d/%m/%Y %H:%M').replace(tzinfo=EC)
    if not timedelta(minutes=-5) <= now - stamp <= timedelta(hours=24):
        raise ValueError('SNGR: reporte de ríos desactualizado')
    # No trasladar un desbordamiento del Blanco en Quinindé a Valle Hermoso.
    local = [plain(line) for line in text.splitlines()
             if any(w in norm(line) for w in ['santo domingo', 'alluriquin', 'valle hermoso'])]
    local = [line for line in local if any(w in norm(line) for w in ['desbord', 'aument', 'increment', 'blanco', 'damas'])]
    if not local:
        return []
    message = ("🌊 REPORTE OFICIAL SNGR – CUERPOS HÍDRICOS\n\n" + '\n'.join(local)[:1000] +
               f"\nCorte: {stamp:%d/%m/%Y %H:%M} (Ecuador)\nFuente: SNGR\n{SNGR_RIVERS}\n\n"
               "Mantener vigilancia territorial y alejarse de las riberas. "
               "La información corresponde al lugar y hora publicados.")
    return [event('sngr_rios', local, message, stamp + timedelta(hours=24), stamp)]


def send_whatsapp(message):
    phone = os.getenv('WHATSAPP_PHONE_NUMBER_ID', '')
    token = os.getenv('WHATSAPP_TOKEN', '')
    recipient = os.getenv('WHATSAPP_DESTINATARIO', '')
    if not all([phone, token, recipient]) or not recipient.isdigit():
        raise RuntimeError('configuración WhatsApp incompleta o destinatario inválido')
    payload = {'messaging_product': 'whatsapp', 'recipient_type': 'individual', 'to': recipient,
               'type': 'text', 'text': {'preview_url': False, 'body': message[:4000]}}
    req = urllib.request.Request(f'https://graph.facebook.com/v26.0/{phone}/messages',
                                 data=json.dumps(payload).encode(), method='POST',
                                 headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=20) as res:
            result = json.load(res)
    except urllib.error.HTTPError as exc:
        try:
            detail = json.loads(exc.read(5000)).get('error', {})
            code = detail.get('code', 'desconocido')
        except (ValueError, AttributeError):
            code = 'desconocido'
        raise RuntimeError(f'Meta rechazó la solicitud: HTTP {exc.code}, código {code}') from None
    messages = result.get('messages', [])
    if not messages or not messages[0].get('id'):
        raise RuntimeError('Meta no devolvió identificador de mensaje')
    return messages[0]['id']


def deliver(events, state, now, enabled=False, sender=send_whatsapp, path=STATE):
    # Fusionar antes de guardar: las lecturas nunca se pierden si el envío falla.
    latest_rain = {e['rain_id']: e['key'] for e in events if e.get('rain_id')}
    latest_roads = {e['road_name']: e['key'] for e in events if e.get('road_name')}
    latest_rivers = {e['river_id']: e['key'] for e in events if e.get('river_id')}
    for key, pending in list(state['outbox'].items()):
        river_id = pending.get('river_id')
        if river_id in latest_rivers and latest_rivers[river_id] != key:
            del state['outbox'][key]
            continue
        road_name = pending.get('road_name')
        if road_name in latest_roads and latest_roads[road_name] != key:
            del state['outbox'][key]
            continue
        sid = pending.get('rain_id')
        if not sid:
            continue
        current = state['stations'].get(sid, {})
        if (sid in latest_rain and latest_rain[sid] != key) or (
                current.get('rank', 0) < 3 and fresh(current.get('observedAt'), now)):
            del state['outbox'][key]
    for e in events:
        if e['key'] not in state['sent']:
            state['outbox'].setdefault(e['key'], e)
    state['outbox'] = {key: e for key, e in state['outbox'].items()
                       if date(e['expires']) > now and key not in state['sent']}
    state['sent'] = {key: value for key, value in state['sent'].items()
                     if fresh(value['at'], now, 60 * 24 * 60)}
    save_state(state, path)
    accepted, errors = [], []
    for key, e in list(state['outbox'].items()):
        if not enabled:
            print('VISTA_PREVIA:', e['message'])
            continue
        try:
            message_id = sender(e['message'])
            if not message_id:
                raise RuntimeError('envío sin comprobante de aceptación')
            state['sent'][key] = {'at': now.isoformat(), 'message_id': message_id}
            if e.get('rain_id'):
                state['rain_notified'][e['rain_id']] = {'rank': e['rain_rank'], 'at': now.isoformat()}
            del state['outbox'][key]
            save_state(state, path)
            accepted.append(key)
        except Exception as exc:
            errors.append({'key': key, 'error': str(exc)})
    return accepted, errors


def main():
    now = datetime.now(EC)
    state = load_state()
    state['outbox'] = {k: e for k, e in state['outbox'].items()
                       if e.get('kind') != 'via' and 'ECU 911' not in e.get('message', '')}
    jobs = {'estaciones': lambda: get_json(WEATHER),
            'SAT 2': lambda: get_json(RIVER + '101'),
            'SAT 3': lambda: get_json(RIVER + '102'),
            'INAMHI_CAP': collect_cap,
            'INAMHI_boletin': collect_weather_pdf,
            'SNGR_publicaciones': lambda: fetch(SNGR_FEED),
            'SNGR_rios': lambda: fetch(SNGR_RIVERS),
            'SNGR_eventos': collect_sngr_events}
    payloads, sources = {}, {}
    with ThreadPoolExecutor(max_workers=10) as pool:
        tasks = {pool.submit(fn): name for name, fn in jobs.items()}
        for future in as_completed(tasks):
            name = tasks[future]
            try:
                payloads[name] = future.result()
                sources[name] = {'estado': 'recibido'}
            except Exception as exc:
                sources[name] = {'estado': 'no_disponible', 'detalle': str(exc)}
    rivers = {locid: payloads.get(name, {}) for locid, name in [('101', 'SAT 2'), ('102', 'SAT 3')]}
    events, readings = observed_events(payloads.get('estaciones', {}), rivers, state, now)
    handlers = {'INAMHI_CAP': lambda x: cap_events(x, now),
                'INAMHI_boletin': lambda x: weather_pdf_events(x, now),
                'SNGR_publicaciones': lambda x: rss_events(x, 'SNGR', now),
                'SNGR_rios': lambda x: sngr_river_events(x, now),
                'SNGR_eventos': lambda x: sngr_incident_events(x, now)}
    for name, handler in handlers.items():
        if name not in payloads:
            continue
        try:
            detected = handler(payloads[name])
            # Un aviso cancelado/reemplazado no debe sobrevivir en la cola de reintentos.
            queued_kind = {'INAMHI_CAP': 'inamhi', 'INAMHI_boletin': 'inamhi_boletin'}.get(name)
            if queued_kind and not payloads[name].get('failed_documents', 0):
                active_keys = {e['key'] for e in detected}
                state['outbox'] = {k: e for k, e in state['outbox'].items()
                                   if e['kind'] != queued_kind or k in active_keys}
            events.extend(detected)
            sources[name]['eventos_verificados'] = len(detected)
        except Exception as exc:
            sources[name] = {'estado': 'formato_no_verificado', 'detalle': str(exc)}
    enabled = os.getenv('ENVIAR_WHATSAPP') == 'true'
    accepted, errors = deliver(events, state, now, enabled)
    report = dict(consulta=now.isoformat(), fuentes=sources, lecturas=readings,
                  eventos_detectados=len(events), aceptados_por_meta=len(accepted),
                  entrega_al_telefono='no_verificable_sin_webhook', errores_envio=errors,
                  pendientes=len(state['outbox']), envio_habilitado=enabled)
    Path('verificacion_vigilancia.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))
    # Una fuente caída no se convierte en «sin novedad» ni en éxito completo.
    partial_readings = [name for name, status in readings.items() if status != 'vigente']
    partial_sources = [name for name, status in sources.items() if status['estado'] != 'recibido']
    if partial_readings or partial_sources:
        print('VIGILANCIA_PARCIAL:', json.dumps({
            'lecturas': partial_readings, 'fuentes': partial_sources}, ensure_ascii=False))
    # Mantener el detalle parcial y fallar solamente si no queda vigilancia útil.
    if errors or not any(v == 'vigente' for v in readings.values()) or not any(
            v['estado'] == 'recibido' for v in sources.values()):
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main())


