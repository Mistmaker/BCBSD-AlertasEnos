import unittest
from datetime import datetime, timedelta
import vigilancia_push as v


class SatLevelTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 10, 12, 4, 0, tzinfo=v.EC)
        self.state = v.initial_state()

    def reading(self, level, minutes=0, sensor="101"):
        return {"status": "success", "locid": sensor,
                "timestamp": (self.now + timedelta(minutes=minutes)).strftime("%d-%b-%Y %H:%M:%S"),
                "variables": {"NIVEL DE AGUA": {"value": level}}}

    def candidate(self, level, minutes=0, sensor="101"):
        return v.sat_candidate(sensor, self.reading(level, minutes, sensor), self.state,
                               self.now + timedelta(minutes=max(0, minutes)))

    def ack(self, candidate):
        assert candidate is not None
        record = self.state["sat"][candidate[1]]
        record["notified_rank"] = candidate[2]["rank"]
        record["notified_level"] = candidate[2]["level"]
        record.pop("pending_level_notice", None)

    def test_scale_unchanged_but_no_notification_below_249(self):
        self.assertEqual([v.sat_rank(x) for x in (1.99,2,2.48,2.49,2.99,3,3.99,4)], [0,1,1,2,2,3,3,4])
        self.assertIsNone(self.candidate(2))
        self.assertIsNone(self.candidate(2.40,1))
        self.assertIsNone(self.candidate(2.48,2))
        notice=self.candidate(2.49,3)
        self.assertIn("ALERTA NARANJA",notice[3]["title"])

    def test_first_high_is_silent_then_10_cm_rise(self):
        self.assertIsNone(self.candidate(3.00))
        self.assertIsNone(self.candidate(3.09,1))
        self.assertIsNotNone(self.candidate(3.10,2))

    def test_both_sensors_ingress_and_every_10_cm(self):
        for sensor in ("101","102"):
            self.candidate(2.48,sensor=sensor)
            self.ack(self.candidate(2.49,1,sensor))
            self.assertIsNone(self.candidate(2.58,2,sensor))
            event=self.candidate(2.59,3,sensor)
            self.assertIn("+10 cm",event[3]["title"])
            self.ack(event)
            self.assertIsNone(self.candidate(2.68,4,sensor))
            self.assertIsNotNone(self.candidate(2.69,5,sensor))

    def test_decreases_and_partial_recovery_do_not_notify(self):
        self.candidate(2.48)
        self.ack(self.candidate(2.79,1))
        for level,minute in ((2.6,2),(2.7,3),(2.8,4),(2.88,5)):
            self.assertIsNone(self.candidate(level,minute))
        self.assertIsNotNone(self.candidate(2.89,6))
        self.assertIsNone(self.candidate(2.4,7))
        self.assertIsNotNone(self.candidate(2.49,8))

    def test_same_timestamp_retries_same_pending_notice(self):
        self.candidate(2.48)
        first=self.candidate(2.49,1)
        self.assertEqual(first,self.candidate(2.49,1))
        self.ack(first)
        self.assertIsNone(self.candidate(2.49,1))

    def test_stale_or_older_reading_preserves_history(self):
        self.candidate(1.45)
        with self.assertRaises(ValueError):self.candidate(1.7,-1)
        with self.assertRaises(ValueError):v.sat_candidate("101",self.reading(1.7,-21),self.state,self.now)
        self.assertEqual(self.state["sat"]["101"]["last_level"],1.45)

    def test_migration_discards_yellow_pending(self):
        self.state["sat"]["101"]={"last_observed":self.now.isoformat(),"last_level":2.3,"pending_ascent":{"level":2.4}}
        self.assertIsNone(self.candidate(2.4,1))
        self.assertNotIn("pending_ascent",self.state["sat"]["101"])
        self.assertIsNotNone(self.candidate(2.49,2))

    def test_bad_baseline_does_not_invent_ascent(self):
        self.state["sat"]["101"]={"last_observed":"bad","last_level":1}
        self.assertIsNone(self.candidate(2.49))

if __name__ == "__main__":
    unittest.main()
