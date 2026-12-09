import unittest
from datetime import datetime, timedelta
from unittest.mock import patch
import vigilancia_oficial_push as v
import vigilancia_bcb as source


class OfficialTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 10, 11, 17, tzinfo=source.EC)
        self.state = {}

    def record(self, **kw):
        r = dict(id="one", status="Actual", msgType="Alert", references="", relevant=True,
                 issued=(self.now-timedelta(hours=1)).isoformat(),
                 expires=(self.now+timedelta(hours=3)).isoformat(), headline="Lluvias",
                 description="Santo Domingo", severity="Moderate", url=source.INAMHI_PDF)
        r.update(kw)
        return r

    def test_current_local_only_and_no_repeat(self):
        p = {"records":[self.record(), self.record(id="other", relevant=False),
                        self.record(id="test", status="Test"),
                        self.record(id="old", expires=(self.now-timedelta(hours=1)).isoformat())]}
        events = v.cap_candidates(p, self.state, self.now)
        self.assertEqual(len(events), 1)
        self.state["official_sent"][events[0][1]] = self.now.isoformat()
        self.assertEqual(v.cap_candidates(p, self.state, self.now), [])

    def test_update_extension_and_cancel(self):
        first = v.cap_candidates({"records":[self.record()]}, self.state, self.now)[0]
        self.state["official_sent"][first[1]] = self.now.isoformat()
        update = self.record(id="two", msgType="Update", references="sender,one,date",
                             expires=(self.now+timedelta(hours=6)).isoformat())
        result = v.cap_candidates({"records":[self.record(),update]}, self.state,self.now)
        self.assertEqual([x[3]["level"] for x in result], ["prorrogado"])
        cancel = self.record(id="three", msgType="Cancel", relevant=False, references="sender,two,date")
        result = v.cap_candidates({"records":[cancel]}, self.state,self.now)
        self.assertEqual(result[0][3]["level"], "finalizado")

    def test_expiration_only_for_notified_and_not_superseded(self):
        event = v.cap_candidates({"records":[self.record()]}, self.state,self.now)[0]
        future = self.now+timedelta(hours=4)
        self.assertEqual(v.cap_candidates({"records":[]},self.state,future), [])
        self.state["official_sent"][event[1]] = self.now.isoformat()
        self.assertEqual(v.cap_candidates({"records":[]},self.state,future)[0][3]["level"],"finalizado")
        self.state["official_cap"]["one"]["superseded"] = True
        self.assertEqual(v.cap_candidates({"records":[]},self.state,future), [])

    def test_sngr_no_false_closure_and_deduplication(self):
        row = dict(objectid=1,canton="Santo Domingo",parroquia="Alluriquín",sector="Sector A",
                   fechadelevento="11/10/2026",horadelevento="15:00",
                   fechaultimaactualizacion="11/10/2026",horaultimaactualizacion="16:30",
                   evento="Deslizamiento",descripciongeneraldeevento="Material en ladera")
        p = {"features":[{"attributes":row}]}
        result = v.sngr_candidates(p,self.state,self.now)
        self.assertEqual(len(result),1)
        self.assertEqual(result[0][3]["category"], "otro_incidente")
        self.assertNotIn("cierre",result[0][3]["body"].lower())
        self.state["official_sent"][result[0][1]] = self.now.isoformat()
        self.assertEqual(v.sngr_candidates(p,self.state,self.now),[])

    def test_sngr_pagination_and_text_date_filter(self):
        with patch.object(source,"get_json",side_effect=[{"features":[1],"exceededTransferLimit":True},
                                                          {"features":[2]}]) as fetch:
            self.assertEqual(source.collect_sngr_events()["features"],[1,2])
            self.assertNotIn("fechaultimaactualizacion+%3E", fetch.call_args_list[0].args[0])
            self.assertIn("resultOffset=200",fetch.call_args_list[1].args[0])

    def test_future_cap_does_not_cancel_current(self):
        future=self.record(id="two",msgType="Cancel",references="sender,one,date",
                           issued=(self.now+timedelta(days=1)).isoformat())
        self.assertEqual(len(v.cap_candidates({"records":[self.record(),future]},self.state,self.now)),1)

    def test_regional_text_does_not_transfer_severity_and_groups_duplicates(self):
        records=[self.record(id=k,relevant=False,severity="Extreme",instruction="Zonas afectadas: Santo Domingo") for k in ("a","b")]
        events=v.cap_candidates({"records":records},self.state,self.now)
        self.assertEqual(len(events),1)
        self.assertIn("severidad local no verificada",events[0][3]["body"])
        self.assertNotIn("extrema",events[0][3]["body"])



if __name__ == "__main__":
    unittest.main()
