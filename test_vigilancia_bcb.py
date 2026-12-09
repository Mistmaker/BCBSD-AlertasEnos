import contextlib
import copy
import io
import json
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch

import vigilancia_bcb as v


class VigilanciaTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 10, 11, 2, 30, tzinfo=v.EC)
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / 'state.json'
        self.state = dict(version=1, stations={}, rivers={}, sent={}, outbox={}, rain_notified={}, roads={})

    def station(self, rate=0, sid='ambient-6'):
        return dict(id=sid, name='Alluriquín', location='Alluriquín', stale=False,
                    observedAt=self.now.isoformat(), hourlyRain=rate, dailyRain=50)

    def river(self, level=1, minute=0, locid=101):
        stamp = self.now + timedelta(minutes=minute)
        return dict(status='success', locid=locid, timestamp=stamp.strftime('%d-%b-%Y %H:%M:%S'),
                    variables={'NIVEL DE AGUA': {'value': level}})

    def process(self, rate=0, river=None):
        return v.observed_events({'devices': [self.station(rate)]}, river or {}, self.state, self.now)

    def test_rain_boundaries_with_decimals(self):
        for mm, rank in [(0, 0), (.1, 1), (9.99, 1), (10, 2), (19.99, 2), (20, 3),
                         (41.99, 3), (42, 4), (69.99, 4), (70, 5), (70.01, 5)]:
            self.assertEqual(v.rain_category(mm)[0], rank)

    def test_invalid_rain(self):
        for value in [True, -1, None, float('nan'), float('inf'), '20']:
            with self.assertRaises(ValueError):
                v.rain_category(value)

    def test_moderate_no_message(self):
        events, _ = self.process(19.5)
        self.assertEqual(events, [])

    def test_daily_accumulation_is_not_intensity(self):
        events, _ = self.process(0)
        self.assertEqual(events, [])

    def test_strong_message(self):
        events, _ = self.process(20)
        self.assertEqual(len(events), 1)
        self.assertIn('20.0 mm/h', events[0]['message'])

    def test_stale_and_mobile_excluded(self):
        stale = self.station(80)
        stale['stale'] = True
        events, health = v.observed_events({'devices': [stale, self.station(80, 'ambient-4')]}, {}, self.state, self.now)
        self.assertEqual(events, [])
        self.assertNotIn('ambient-4', self.state['stations'])
        self.assertNotEqual(health['ambient-6'], 'vigente')

    def test_river_baseline_repeat_and_descent(self):
        first, _ = self.process(river={'101': self.river()})
        repeat, _ = self.process(river={'101': self.river()})
        self.assertEqual(first + repeat, [])
        self.state['rivers']['101']['nivel_m'] = 2
        self.state['rivers']['101']['timestamp'] = (self.now - timedelta(minutes=60)).strftime('%d-%b-%Y %H:%M:%S')
        events, _ = self.process(river={'101': self.river(1)})
        self.assertEqual(events, [])

    def test_combined_rain_and_rise(self):
        self.state['rivers']['101'] = dict(timestamp=(self.now - timedelta(minutes=60)).strftime('%d-%b-%Y %H:%M:%S'), nivel_m=1.4)
        events, _ = self.process(25, {'101': self.river(1.5)})
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]['kind'], 'combinado')
        self.assertIn('+10.0 cm', events[0]['message'])

    def test_both_rivers_keep_low_reference_and_only_alert_at_1_50(self):
        for sensor in ('101', '102'):
            self.state['rivers'][sensor] = dict(timestamp=(self.now-timedelta(minutes=1)).strftime('%d-%b-%Y %H:%M:%S'), nivel_m=1.4)
            events, _ = self.process(river={sensor: self.river(1.49, locid=int(sensor))})
            self.assertEqual(events, [])
            self.assertEqual(self.state['rivers'][sensor]['nivel_m'], 1.49)
            self.state['rivers'][sensor]['timestamp'] = (self.now-timedelta(minutes=1)).strftime('%d-%b-%Y %H:%M:%S')
            events, _ = self.process(river={sensor: self.river(1.5, locid=int(sensor))})
            self.assertEqual(len(events), 1)
            self.assertEqual(events[0]['kind'], 'ascenso')

    def test_long_gap_is_new_baseline(self):
        self.state['rivers']['101'] = dict(timestamp=(self.now - timedelta(minutes=91)).strftime('%d-%b-%Y %H:%M:%S'), nivel_m=.9)
        events, _ = self.process(river={'101': self.river(1)})
        self.assertEqual(events, [])

    def sample_event(self):
        return v.event('inamhi', ['test'], 'mensaje de prueba local', self.now + timedelta(hours=1), self.now)

    def test_failed_delivery_keeps_queue(self):
        def fail(m):
            raise RuntimeError('rechazado')
        accepted, errors = v.deliver([self.sample_event()], self.state, self.now, True, fail, self.path)
        self.assertEqual(accepted, [])
        self.assertEqual(len(errors), 1)
        restored = v.load_state(self.path)
        self.assertEqual(len(restored['outbox']), 1)
        self.assertEqual(restored['sent'], {})
        accepted, errors = v.deliver([], restored, self.now, True, lambda m: 'wamid.mock', self.path)
        self.assertEqual(len(accepted), 1)
        self.assertEqual(errors, [])

    def test_success_no_duplicate(self):
        calls = []
        def send(m):
            calls.append(m)
            return 'wamid.mock'
        e = self.sample_event()
        v.deliver([e], self.state, self.now, True, send, self.path)
        v.deliver([e], self.state, self.now, True, send, self.path)
        self.assertEqual(len(calls), 1)

    def test_expired_queue_does_not_send(self):
        e = self.sample_event()
        e['expires'] = (self.now - timedelta(seconds=1)).isoformat()
        accepted, _ = v.deliver([e], self.state, self.now, True, lambda m: self.fail('envío antiguo'), self.path)
        self.assertEqual(accepted, [])
        self.assertEqual(self.state['outbox'], {})

    def test_dry_run_cannot_send(self):
        with contextlib.redirect_stdout(io.StringIO()):
            v.deliver([self.sample_event()], self.state, self.now, False,
                      lambda m: self.fail('envío de prueba'), self.path)
        self.assertEqual(self.state['sent'], {})

    def test_rain_escalation_and_reset(self):
        events, _ = self.process(25)
        v.deliver(events, self.state, self.now, True, lambda m: 'wamid.mock', self.path)
        self.assertEqual(self.process(26)[0], [])
        self.assertEqual(len(self.process(45)[0]), 1)
        self.process(0)
        self.assertEqual(len(self.process(25)[0]), 1)

    def cap(self, **changes):
        r = dict(id='old', status='Actual', msgType='Alert', references='', issued=self.now.isoformat(),
                 onset=self.now.isoformat(), expires=(self.now + timedelta(hours=2)).isoformat(),
                 event='lluvia', headline='Lluvias', description='Pronóstico', instruction='',
                 severity='Severe', area='Santo Domingo', relevant=True, url='https://www.inamhi.gob.ec/')
        r.update(changes)
        return r

    def test_cap_expiry_nonactual_and_cancel(self):
        expired = self.cap(expires=(self.now - timedelta(seconds=1)).isoformat())
        drill = self.cap(status='Exercise')
        old = self.cap()
        cancel = self.cap(id='cancel', msgType='Cancel', references='sender,old,' + self.now.isoformat())
        self.assertEqual(v.cap_events({'records': [expired, drill, old, cancel]}, self.now), [])

    def test_cap_unrelated_and_duplicate(self):
        self.assertEqual(v.cap_events({'records': [self.cap(relevant=False)]}, self.now), [])
        events = v.cap_events({'records': [self.cap(), self.cap(id='duplicate')]}, self.now)
        self.assertEqual(len(events), 1)

    def test_polygon_intersection(self):
        polygon = '-1,-80 -1,-78 1,-78 1,-80 -1,-80'
        self.assertTrue(v.point_in_polygon(-.25, -79.17, polygon))
        self.assertFalse(v.point_in_polygon(-4, -79.17, polygon))

    def test_blanco_in_quininde_is_not_valle_hermoso(self):
        with patch.object(v, 'pdf_text', return_value='Fecha y hora de corte: 11/10/2026 02h00\nEsmeraldas Quinindé La Unión Río Blanco Desbordado'):
            self.assertEqual(v.sngr_river_events(b'pdf', self.now), [])

    def test_road_closed_and_reopening(self):
        row = dict(Provincia={'descripcion': 'Santo Domingo de los Tsáchilas'}, descripcion='Alóag – Santo Domingo',
                   EstadoActual={'nombre': 'Cerrada'}, observaciones='Deslizamiento', DetalleViaAlterna=[])
        self.assertEqual(len(v.road_events({'data': [row]}, self.state, self.now)), 1)
        row.update(EstadoActual={'nombre': 'Habilitada'}, observaciones='')
        self.assertEqual(len(v.road_events({'data': [row]}, self.state, self.now)), 1)

    def test_unrelated_road(self):
        row = dict(Provincia={'descripcion': 'Loja'}, descripcion='Loja – Cuenca', EstadoActual={'nombre': 'Cerrada'})
        self.assertEqual(v.road_events({'data': [row]}, self.state, self.now), [])

    def test_old_sngr_incident_does_not_alert(self):
        r = dict(canton='SANTO DOMINGO', evento='Inundación', fechadelevento=1782345600000,
                 fechaultimaactualizacion='2026-08-25', horaultimaactualizacion='15:26', estadoactualdelaviaodelinf='Cerrada')
        self.assertEqual(v.sngr_incident_events({'features': [{'attributes': r}]}, self.now), [])

    def test_corrupt_history_is_not_overwritten(self):
        self.path.write_text('{broken')
        with self.assertRaises(ValueError):
            v.load_state(self.path)
        self.assertEqual(self.path.read_text(), '{broken')

    def test_old_pending_rain_is_superseded(self):
        old, _ = self.process(25)
        with contextlib.redirect_stdout(io.StringIO()):
            v.deliver(old, self.state, self.now, False, path=self.path)
        self.now += timedelta(minutes=10)
        new, _ = self.process(45)
        with contextlib.redirect_stdout(io.StringIO()):
            v.deliver(new, self.state, self.now, False, path=self.path)
        self.assertEqual(len(self.state['outbox']), 1)
        self.assertEqual(next(iter(self.state['outbox'].values()))['rain_rank'], 4)

    def test_pdf_expiry_and_different_threat_scale(self):
        text = ('Boletín Meteorológico Nro. 78 Fecha y hora de emisión: miércoles, 07 de octubre de 2026, 12:00 horas '
                'Vigencia: desde 15H00 del 07 hasta las 10H00 del 11 de octubre de 2026 '
                'NIVEL AMENAZA: MEDIO – MUY ALTO FENÓMENO: LLUVIAS Y TORMENTAS DESCRIPCIÓN Santo Domingo')
        records = v.weather_pdf_events({'text': text, 'url': v.INAMHI_PDF}, self.now)
        self.assertEqual(len(records), 1)
        self.assertIn('MEDIO – MUY ALTO', records[0]['message'])
        self.assertNotIn('mm/h', records[0]['message'])
        self.assertEqual(v.weather_pdf_events({'text': text, 'url': v.INAMHI_PDF},
                                              self.now.replace(hour=11)), [])

    def test_cap_conflicting_place_does_not_alert(self):
        body = '''<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2"><identifier>a</identifier>
        <status>Actual</status><msgType>Alert</msgType><info><language>es</language>
        <area><areaDesc>Azuay y El Oro</areaDesc><polygon>-1,-80 -1,-78 1,-78 1,-80 -1,-80</polygon></area>
        </info></alert>'''
        self.assertFalse(v.cap_records(body.encode(), v.CAP_FEED)[0]['relevant'])

if __name__ == '__main__':
    unittest.main()

