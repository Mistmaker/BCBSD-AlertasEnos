import contextlib
import io
import json
import os
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch

import monitorear_rio_damas as sat


class MonitoreoTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / 'historial.json'
        self.now = datetime(2026, 10, 11, 2, 0, tzinfo=sat.ZONA)
        self.addCleanup(patch.stopall)
        patch.object(sat, 'HISTORIAL', self.path).start()
        patch.dict(os.environ, {'ENVIAR_WHATSAPP': 'true'}).start()
        self.sent = []

    def run_reading(self, minute, level, sender=None):
        stamp = self.now + timedelta(minutes=minute)
        def consult(name, locid):
            return {'sensor': name, 'locid': locid, 'timestamp': stamp.strftime('%d-%b-%Y %H:%M:%S'),
                    'fecha': stamp, 'nivel_m': level}
        with contextlib.redirect_stdout(io.StringIO()):
            sat.ejecutar(consult, sender or self.sent.append, self.now + timedelta(minutes=max(0, minute)))

    def test_ascenso_y_no_duplicar(self):
        self.run_reading(0, 1.0)
        self.assertEqual(self.sent, [])
        self.run_reading(5, 1.02)
        self.assertEqual(len(self.sent), 2)
        self.assertIn('+2.0 cm', self.sent[0])
        self.run_reading(5, 1.02)
        self.assertEqual(len(self.sent), 2)

    def test_descenso_y_estabilidad(self):
        self.run_reading(0, 1.0)
        self.run_reading(5, 1.0)
        self.run_reading(10, 0.9)
        self.assertEqual(self.sent, [])

    def test_lectura_vieja(self):
        self.run_reading(-30, 1.0)
        self.assertEqual(self.sent, [])
        self.assertEqual(json.loads(self.path.read_text())['sensores'], {})

    def test_intervalo_largo(self):
        self.run_reading(0, 1.0)
        self.run_reading(65, 2.0)
        self.assertEqual(self.sent, [])

    def test_simulacion_no_envia(self):
        with patch.dict(os.environ, {'ENVIAR_WHATSAPP': 'false'}):
            self.run_reading(0, 1.0)
            self.run_reading(5, 1.02)
        self.assertEqual(self.sent, [])

    def test_error_envio_visible(self):
        self.run_reading(0, 1.0)
        def fail(message):
            raise RuntimeError('rechazado')
        with self.assertRaisesRegex(RuntimeError, 'WhatsApp no aceptó'):
            self.run_reading(5, 1.02, fail)


if __name__ == '__main__':
    unittest.main()
