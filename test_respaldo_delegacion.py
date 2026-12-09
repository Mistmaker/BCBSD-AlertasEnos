import unittest
from datetime import datetime, timedelta
from unittest import mock
import vigilancia_push as vp


class DelegacionCloudflareTests(unittest.TestCase):
    def status(self, minutes_ago, stale=False, ok=True):
        stamp = (datetime.now(vp.EC) - timedelta(minutes=minutes_ago)).isoformat()
        return {"ok": ok, "stale": stale, "lastCheckedAt": stamp}

    def test_cloudflare_al_dia_se_considera_activo(self):
        with mock.patch.object(vp, "fetch_json", return_value=self.status(3)):
            self.assertTrue(vp.cloudflare_active())

    def test_cloudflare_atrasado_o_caido_activa_el_respaldo(self):
        for data in (self.status(40), self.status(2, stale=True), self.status(2, ok=False)):
            with mock.patch.object(vp, "fetch_json", return_value=data):
                self.assertFalse(vp.cloudflare_active())
        with mock.patch.object(vp, "fetch_json", side_effect=OSError("sin red")):
            self.assertFalse(vp.cloudflare_active())

    def test_solo_sngr_se_envia_desde_github_con_cloudflare_activo(self):
        for kind, identity in (("sat", "101"), ("rain", "ambient-6"), ("uv", "ambient-1"),
                               ("official", "cap-abc"), ("official", "fin-abc"), ("official", "pdf-81")):
            self.assertTrue(vp.covered_by_cloudflare(kind, identity), (kind, identity))
        self.assertFalse(vp.covered_by_cloudflare("official", "sngr-evento-123"))


if __name__ == "__main__":
    unittest.main()
