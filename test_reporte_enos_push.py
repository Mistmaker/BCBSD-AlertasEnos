import unittest
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from reporte_enos_push import build_report
import vigilancia_bcb as source


class ReporteEnosTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 10, 11, 18, 0, tzinfo=ZoneInfo("America/Guayaquil"))
        self.alert = {
            "category": "lluvia", "title": "Lluvia fuerte en Alluriquín",
            "body": "20.0 mm en la última hora", "location": "Alluriquín",
            "recommendation": "Vigilar drenajes y riberas."
        }
        old = (self.now-timedelta(hours=1)).isoformat()
        current = (self.now-timedelta(minutes=5)).isoformat()
        self.prev = {"rain": {"ambient-1":{"last_mm_h":3.0,"last_observed":old}}}
        self.state = {
            "rain":{"ambient-1":{"last_mm_h":22.0,"last_observed":current}},
            "sat":{"101":{"last_level":1.5},"102":{"last_level":1.7}}
        }
        self.status = {"ambient-1":"lectura verificada",
                       "SAT 2":"lectura verificada","SAT 3":"lectura verificada"}
        self.official = {"INAMHI_CAP":{"status":"consultada","candidates":0},
                         "SNGR_incidentes":{"status":"consultada","candidates":0}}

    def report(self, events=None, alert=None):
        a = alert or self.alert
        return build_report(a, events or [("rain","ambient-1",3,a)],
                            self.prev,self.state,self.status,self.official,self.now)

    def test_all_required_sections_exist(self):
        result=self.report()
        self.assertEqual(set(result), {"generatedAt","advertencia","situacion",
                          "tendencia","sngr","novedades","fuentes","operativa"})
        self.assertIn("22.0 mm",result["situacion"])
        self.assertIn("1.50 m",result["situacion"])
        self.assertIn("aumentó de 3.0 a 22.0",result["tendencia"])
        self.assertIn("No constituye pronóstico",result["tendencia"])
        self.assertIn("NO confirma ausencia",result["novedades"])
        self.assertIn("ECU 911 vial: no conectado",result["fuentes"])
        self.assertTrue(all(len(x)<=550 for x in result.values()))

    def test_five_stations_are_listed_including_zero_rain_and_named_stations(self):
        station_ids=(1,2,3,5,6)  # La estación 4 es móvil y no forma parte de las cinco fijas.
        for n in station_ids:
            sid=f"ambient-{n}"
            mm=0.0 if n == 6 else float(n*5)
            self.state["rain"][sid]={
                "last_mm_h":mm,
                "last_observed":(self.now-timedelta(minutes=5)).isoformat(),
                "station_name":f"Estación de prueba {n} BCB-SD"
            }
            self.status[sid]="lectura verificada"
        report=self.report()
        for n in station_ids:
            self.assertIn(f"Estación de prueba {n} BCB-SD",report["situacion"])
        self.assertIn("0.0 mm (sin precipitación registrada)",report["situacion"])
        self.assertIn("SAT 2",report["situacion"])
        self.assertIn("SAT 3",report["situacion"])
        self.assertLessEqual(len(report["situacion"]),550)

    def test_incidents_include_flooding_landslide_collapses_accidents_sinkholes(self):
        labels=["Inundación", "Deslizamiento", "Aluvión", "Colapso estructural",
                "Accidente de tránsito", "Socavón", "Socavamiento"]
        for label in labels:
            with self.subTest(label=label):
                inc={"category":"otro_incidente","title":"SNGR · "+label,
                     "body":label+" confirmado en reporte",
                     "location":"Santo Domingo, Alluriquín"}
                result=self.report([("official",label,1,inc)])
                self.assertIn(label,result["novedades"])

    def test_official_and_sngr_sources_are_not_invented(self):
        result=self.report()
        self.assertIn("Sin nueva advertencia",result["advertencia"])
        self.assertIn("Sin aviso SNGR nuevo",result["sngr"])
        bulletin={"category":"alerta_oficial","level":"nuevo",
                  "title":"INAMHI · Advertencia de lluvia","body":"Cubre Santo Domingo",
                  "source":"INAMHI","location":"Santo Domingo"}
        changed=self.report([("official","cap-123",1,bulletin)])
        self.assertIn("Advertencia de lluvia",changed["advertencia"])

    def test_missing_or_repeated_data_does_not_claim_trend(self):
        self.prev["rain"]["ambient-1"]["last_observed"]=self.state["rain"]["ambient-1"]["last_observed"]
        result=self.report()
        self.assertIn("Sin dos mediciones distintas",result["tendencia"])

    def test_sngr_recognizes_socavon_without_inventing_road_closure(self):
        r={"objectid":100,"canton":"Santo Domingo","parroquia":"Valle Hermoso","sector":"Sector A",
           "fechadelevento":"11/10/2026","horadelevento":"15:00",
           "fechaultimaactualizacion":"11/10/2026","horaultimaactualizacion":"17:30",
           "evento":"Socavón","descripciongeneraldeevento":"Hundimiento de suelo reportado"}
        events=source.sngr_incident_events({"features":[{"attributes":r}]},self.now)
        self.assertEqual(len(events),1)
        self.assertIn("Socavón",events[0]["message"])
        self.assertIn("Estado vial publicado: No consta",events[0]["message"])


if __name__ == "__main__":
    unittest.main()
