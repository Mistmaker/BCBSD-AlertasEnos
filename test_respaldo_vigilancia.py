import unittest
from datetime import datetime, timedelta, timezone
from respaldo_vigilancia import decision

NOW = datetime(2026, 10, 11, 23, 47, tzinfo=timezone.utc)

def run(minutes_ago, status="completed", conclusion="success"):
    return {"createdAt": (NOW - timedelta(minutes=minutes_ago)).isoformat(),
            "status": status, "conclusion": conclusion}


class RespaldoVigilanciaTests(unittest.TestCase):
    def test_skips_when_recent_schedule_succeeded(self):
        self.assertFalse(decision([run(30)], NOW)[0])

    def test_skips_when_recent_schedule_is_running(self):
        self.assertFalse(decision([run(29, "in_progress", None)], NOW)[0])

    def test_triggers_when_no_recent_schedule(self):
        self.assertTrue(decision([run(230)], NOW)[0])
        # Corte programado de hace 2 h 50 min: dentro del ciclo de 3 h, no se duplica.
        self.assertFalse(decision([run(170)], NOW)[0])
        self.assertTrue(decision([], NOW)[0])

    def test_triggers_when_recent_schedule_failed(self):
        self.assertTrue(decision([run(20, "completed", "failure")], NOW)[0])
        self.assertTrue(decision([run(20, "completed", "cancelled")], NOW)[0])

    def test_does_not_dispatch_when_one_recent_run_succeeded(self):
        self.assertFalse(decision([
            run(40, "completed", "failure"),
            run(11, "completed", "success")
        ], NOW)[0])

    def test_rejects_invalid_results(self):
        with self.assertRaises(ValueError):
            decision({}, NOW)

    def test_skips_future_timestamp_outside_clock_tolerance(self):
        self.assertTrue(decision([run(-10)], NOW)[0])


if __name__ == "__main__":
    unittest.main()
