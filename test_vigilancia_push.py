import json
import io
from unittest.mock import patch
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path

import vigilancia_push as v


class VigilanciaPushTests(unittest.TestCase):
    def test_partial_push_acceptance_is_not_final_success(self):
        response = {"ok": True, "delivery": {"acceptedByPushService": 1, "failed": 1}}
        with patch("vigilancia_push.urllib.request.urlopen", return_value=io.StringIO(json.dumps(response))):
            with self.assertRaisesRegex(RuntimeError, "Entrega parcial"):
                v.publish({"eventKey": "test"}, "test-token")
    def setUp(self):
        self.now = datetime(2026, 10, 11, 15, 0, tzinfo=v.EC)
        self.state = v.initial_state()

    def sat(self, locid, level, minutes=0):
        return {"status": "success", "locid": int(locid),
                "timestamp": (self.now + timedelta(minutes=minutes)).strftime("%d-%b-%Y %H:%M:%S"),
                "variables": {"NIVEL DE AGUA": {"value": level}}}

    def station(self, mm, sid="ambient-6", minutes=0):
        return {"id": sid, "name": "Alluriquín", "location": "Alluriquín", "stale": False,
                "observedAt": (self.now + timedelta(minutes=minutes)).isoformat(),
                "hourlyRain": mm}

    def test_both_sats_need_comparable_readings(self):
        events, _ = v.evaluate({"101": self.sat("101", 1.99, -1),
                                "102": self.sat("102", 1.99, -1)}, self.state, self.now)
        self.assertEqual(events, [])
        events, _ = v.evaluate({"101": self.sat("101", 1.99),
                                "102": self.sat("102", 2.49)}, self.state, self.now)
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0][1], "102")
        self.assertEqual(events[0][3]["category"], "ascenso_sat")
        self.assertIn("2,49 m", events[0][3]["body"])

    def test_first_valid_high_reading_only_updates_monitoring(self):
        alert = v.sat_candidate("101", self.sat("101", 4.05), self.state, self.now)
        self.assertIsNone(alert)
        self.assertEqual(self.state["sat"]["101"]["last_level"], 4.05)

    def test_no_repeated_sat_after_success(self):
        v.sat_candidate("101", self.sat("101", 1.99, -2), self.state, self.now)
        first = v.sat_candidate("101", self.sat("101", 2.49, -1), self.state, self.now)
        self.state["sat"]["101"]["notified_rank"] = first[2]["rank"]
        self.state["sat"]["101"]["notified_level"] = first[2]["level"]
        self.state["sat"]["101"].pop("pending_level_notice", None)
        self.assertIsNone(v.sat_candidate("101", self.sat("101", 2.50), self.state, self.now))
        self.assertIsNone(v.sat_candidate("101", self.sat("101", 2.50), self.state, self.now))

    def test_sat_only_new_upward_category_not_10_cm(self):
        v.sat_candidate("101", self.sat("101", 2.3, -12), self.state, self.now)
        for level, minute in ((2.35,-10),(2.40,-8),(2.45,-4)):
            self.assertIsNone(v.sat_candidate("101", self.sat("101",level,minute), self.state,self.now))
        orange = v.sat_candidate("101", self.sat("101", 2.5), self.state, self.now)
        self.assertIn("ALERTA NARANJA", orange[3]["title"])

    def test_failed_delivery_remains_eligible_for_retry(self):
        v.sat_candidate("102", self.sat("102", 2.4, -1), self.state, self.now)
        first = v.sat_candidate("102", self.sat("102", 2.5), self.state, self.now)
        second = v.sat_candidate("102", self.sat("102", 2.5), self.state, self.now)
        self.assertEqual(first[3]["eventKey"], second[3]["eventKey"])

    def test_stale_sat_does_not_trigger_or_clear_state(self):
        v.sat_candidate("102", self.sat("102", 2.4, -1), self.state, self.now)
        v.sat_candidate("102", self.sat("102", 2.5), self.state, self.now)
        original = json.loads(json.dumps(self.state["sat"]["102"]))
        with self.assertRaises(ValueError):
            v.sat_candidate("102", self.sat("102", 0.5, -25), self.state, self.now)
        self.assertEqual(self.state["sat"]["102"], original)

    def test_invalid_sat_readings(self):
        for value in [True, None, "2.8", float("nan"), -1, 35]:
            with self.assertRaises(ValueError):
                v.validate_sat(self.sat("101", value), "101", self.now)

    def test_weather_classes_and_escalation(self):
        self.assertEqual([v.rain_rank(mm) for mm in
                          [0, 0.1, 9.99, 10, 10.5, 10.99, 11, 19, 19.99, 20, 41, 41.99, 42, 69, 69.99, 70]],
                         [0, 1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5])
        first = v.rain_candidate(self.station(25), self.state, self.now)
        self.assertEqual(first[3]["importance"], "alta")
        self.state["rain"]["ambient-6"]["notified_rank"] = first[2]
        self.assertIsNone(v.rain_candidate(self.station(29), self.state, self.now))
        stronger = v.rain_candidate(self.station(42), self.state, self.now)
        self.assertEqual(stronger[2], 4)
        self.state["rain"]["ambient-6"]["notified_rank"] = 4
        critical = v.rain_candidate(self.station(70), self.state, self.now)
        self.assertEqual(critical[3]["importance"], "critica")

    def test_rain_alerts_only_from_20_mm_h_and_escalates(self):
        for mm in (0, 0.2, 3.0, 11.5, 19.99):
            self.assertIsNone(v.rain_candidate(self.station(mm), self.state, self.now))
        first = v.rain_candidate(self.station(20), self.state, self.now)
        self.assertEqual(first[2], 3)
        self.assertEqual(first[3]["importance"], "alta")
        self.assertIn("FUERTE", first[3]["title"])
        self.state["rain"]["ambient-6"]["notified_rank"] = first[2]
        self.assertIsNone(v.rain_candidate(self.station(29), self.state, self.now))
        stronger = v.rain_candidate(self.station(42), self.state, self.now)
        self.assertEqual(stronger[2], 4)

    def test_rain_does_not_rearm_on_repeated_zero_timestamp(self):
        start = v.rain_candidate(self.station(25.0, minutes=-8), self.state, self.now)
        self.state["rain"]["ambient-6"]["notified_rank"] = start[2]
        v.rain_candidate(self.station(0, minutes=-4), self.state, self.now)
        self.assertIsNone(v.rain_candidate(self.station(0, minutes=-4), self.state, self.now))
        restarted = v.rain_candidate(self.station(25.0), self.state, self.now)
        self.assertEqual(restarted[2], 3)
        self.assertNotEqual(start[3]["eventKey"], restarted[3]["eventKey"])

    def test_uv_alerts_from_index_7_and_escalates(self):
        station = self.station(0)
        station["uv"] = 7
        self.assertEqual([v.uv_rank(x) for x in [0, 6.99, 7, 7.99, 8, 10, 11]],
                         [0, 0, 3, 3, 4, 4, 5])
        first = v.uv_candidate(station, self.state, self.now)
        self.assertEqual(first[3]["importance"], "informativa")
        self.assertEqual(first[3]["category"], "radiacion_uv")
        self.state["uv"]["ambient-6"]["notified_rank"] = first[2]
        self.assertIsNone(v.uv_candidate(station, self.state, self.now))
        station["uv"] = 8
        updated = v.uv_candidate(station, self.state, self.now)
        self.assertEqual(updated[3]["importance"], "alta")
        station["uv"] = 11
        critical = v.uv_candidate(station, self.state, self.now)
        self.assertEqual(critical[3]["importance"], "critica")

    def test_uv_missing_or_invalid_does_not_invent_an_alert(self):
        missing = self.station(0)
        with self.assertRaises(ValueError):
            v.validate_uv(missing, self.now)
        invalid = self.station(0)
        invalid["uv"] = "7"
        with self.assertRaises(ValueError):
            v.validate_uv(invalid, self.now)

    def test_rain_reset_after_drop(self):
        first = v.rain_candidate(self.station(43, minutes=-10), self.state, self.now)
        self.state["rain"]["ambient-6"]["notified_rank"] = first[2]
        self.assertIsNone(v.rain_candidate(self.station(0, minutes=-5), self.state, self.now))
        self.assertIsNotNone(v.rain_candidate(self.station(44), self.state, self.now))

    def test_stale_weather_does_not_trigger(self):
        with self.assertRaises(ValueError):
            v.validate_rain(self.station(75, minutes=-45), self.now)
        invalid = self.station(75)
        invalid["stale"] = True
        with self.assertRaises(ValueError):
            v.validate_rain(invalid, self.now)

    def test_state_persistence_and_corruption(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "state.json"
            v.save_state(self.state, path)
            self.assertEqual(v.load_state(path), self.state)
            path.write_text("invalid json")
            with self.assertRaises(ValueError):
                v.load_state(path)
            self.assertEqual(path.read_text(), "invalid json")

    def test_no_event_for_missing_source(self):
        events, health = v.evaluate({}, self.state, self.now)
        self.assertEqual(events, [])
        self.assertEqual(health["SAT 2"], "fuente no disponible")
        self.assertEqual(health["estaciones"], "fuente no disponible")


class ExitCodeEstacionesTest(unittest.TestCase):
    def setUp(self):
        import vigilancia_push as vp
        self.vp = vp
        self.ok = {name: "lectura verificada" for name in vp.SENSORS.values()}
        self.ok.update({sid: "lectura verificada" for sid in vp.STATIONS})

    def code(self, status):
        return self.vp.exit_code({}, [], None, status, {})

    def test_todo_verificado(self):
        self.assertEqual(self.code(dict(self.ok)), 0)

    def test_una_estacion_en_mantenimiento_no_es_fallo(self):
        status = dict(self.ok)
        status[sorted(self.vp.STATIONS)[0]] = "estación ausente"
        self.assertEqual(self.code(status), 0)

    def test_ninguna_estacion_con_lectura_es_fallo(self):
        status = dict(self.ok)
        for sid in self.vp.STATIONS:
            status[sid] = "lectura antigua"
        self.assertEqual(self.code(status), 2)

    def test_sat_sin_lectura_es_fallo(self):
        status = dict(self.ok)
        status[next(iter(self.vp.SENSORS.values()))] = "fuente no disponible"
        self.assertEqual(self.code(status), 2)

    def test_fuente_de_estaciones_caida_es_fallo(self):
        status = {name: "lectura verificada" for name in self.vp.SENSORS.values()}
        status["estaciones"] = "fuente no disponible"
        self.assertEqual(self.code(status), 2)

    def test_portal_oficial_caido_no_es_fallo_pero_ilegible_si(self):
        self.assertEqual(self.vp.exit_code({}, [], None, dict(self.ok), {"SNGR_incidentes": "no disponible: URLError"}), 0)
        self.assertEqual(self.vp.exit_code({}, [], None, dict(self.ok), {"INAMHI_CAP": {"status": "consultada", "failedDocuments": 1}}), 0)
        self.assertEqual(self.vp.exit_code({}, [], None, dict(self.ok), {"INAMHI_CAP": "no verificable: KeyError"}), 2)

    def test_reintenta_cortes_momentaneos(self):
        import urllib.error
        calls = []
        class Resp:
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read(self, n): return b'{"ok": true}'
        def fake(req, timeout):
            calls.append(1)
            if len(calls) < 3:
                raise urllib.error.URLError("timeout")
            return Resp()
        original = self.vp.urllib.request.urlopen
        self.vp.urllib.request.urlopen = fake
        try:
            self.assertEqual(self.vp.fetch_json("https://example.org", pause=0), {"ok": True})
        finally:
            self.vp.urllib.request.urlopen = original
        self.assertEqual(len(calls), 3)

    def test_error_de_red_es_fallo(self):
        self.assertEqual(self.vp.exit_code({"weather": "URLError"}, [], None, dict(self.ok), {}), 2)



if __name__ == "__main__":
    unittest.main()

