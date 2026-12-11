import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

PYTHON = Path(__file__).resolve().parents[1] / "python"
with patch.object(sys, "path", [str(PYTHON), *sys.path]):
    from yaku_knowledge import chunks, team_answer
    from yaku_volume import condition, volume_command


class SpecializationTest(unittest.TestCase):
    def test_audio_cap_and_mute(self):
        pcm = np.tile(np.array([-32768, 32767, 1000], dtype="<i2"), 100).tobytes()
        output = np.frombuffer(condition(pcm, 1, 2), dtype="<i2")
        self.assertLessEqual(int(np.max(np.abs(output))), round(32767 * .70))
        self.assertEqual(condition(pcm, 0), bytes(len(pcm)))

    def test_numeric_and_spoken_volume_commands(self):
        self.assertEqual(volume_command("Establece el volumen al 70 %.", 1), (.7, True))
        self.assertEqual(volume_command("Establece el volumen al setenta por ciento.", 1), (.7, True))
        self.assertEqual(volume_command("Volumen máximo", .5), (1, True))
        self.assertEqual(volume_command("Volumen al 101", .5)[1], False)

    def test_redacts_secrets_and_emails(self):
        rows = list(chunks("API_KEY=very-secret\nContacto de consulta: info@example.net. "
                           "El equipo describe su medición de referencia con sonda Hach."))
        self.assertTrue(rows)
        self.assertNotIn("very-secret", str(rows))
        self.assertNotIn("info@example.net", str(rows))

    def test_documented_team_role_not_guessed(self):
        self.assertIn("Ambiental, Informática e Industrial", team_answer("¿Qué carrera estudian?"))
        self.assertIn("Benedict Mattew Quispe Paniagua", team_answer("¿Quiénes participaron en el hardware?"))
