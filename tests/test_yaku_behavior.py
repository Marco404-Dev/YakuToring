import random
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

with patch.object(sys, "path", [str(Path(__file__).resolve().parents[1] / "python"), *sys.path]):
    from yaku_behavior import Behavior, intent, reaction


class BehaviorTest(unittest.TestCase):
    def test_timing_interrupt_and_explicit_sleep(self):
        model = Behavior(0, rng=random.Random(42))
        self.assertEqual(model.tick(19), "IDLE")
        model.tick(21)
        previous = model.activity
        self.assertIsNotNone(previous)
        model.interrupt()
        self.assertEqual(model.interrupted, previous)
        self.assertIsNone(model.activity)
        self.assertEqual(model.tick(300), "SLEEP")
        model.reset(350, sleep=True)
        self.assertEqual(model.tick(351), "SLEEP")
        model.reset(400)
        self.assertEqual(model.tick(401), "IDLE")

    def test_repeatable_long_run_and_no_consecutive_repeat(self):
        for personality in ("juguetona", "tranquila", "curiosa", "profesional", "equilibrada"):
            model = Behavior(0, {"personality": personality, "autonomous_sleep_seconds": 3600},
                             random.Random(145))
            last = None
            count = 0
            history = 0
            for now in range(3600):
                model.tick(now)
                if model.activity is not None and model.until != history:
                    self.assertNotEqual(model.activity, last)
                    if personality == "profesional":
                        self.assertNotEqual(model.activity, "alegria")
                    last, history = model.activity, model.until
                    count += 1
            self.assertGreater(count, 50)

    def test_intents_and_allowlist(self):
        self.assertEqual(intent("Yaku, buenas noches"), ("sleep", None))
        self.assertEqual(intent("Yaku, activa el modo presentación"), ("mode", "presentacion"))
        self.assertEqual(intent("Yaku cambia a personalidad curiosa"), ("personality", "curiosa"))
        self.assertEqual(intent("Juega con burbujas"), ("animation", "burbujas"))
        self.assertIsNone(intent("Yaku, STATE ERROR"))
        self.assertIsNone(intent("Dime qué significa duérmete"))
        self.assertEqual(reaction("Tengo una pregunta difícil"), "THINKING")

    def test_configuration_validation_and_recovery(self):
        model = Behavior(0, {"mode": "descanso"})
        self.assertEqual(model.tick(1), "SLEEP")
        model.configure({"mode": "incorrecto", "drowsy_seconds": 9999})
        self.assertEqual(model.config["mode"], "descanso")
        model.configure({"mode": "presentacion", "attention_seconds": 5})
        restarted = Behavior(100, model.config)
        self.assertEqual(restarted.config["mode"], "presentacion")
        self.assertEqual(restarted.tick(102), "IDLE")

    def test_advanced_activities_are_explicit_and_interruptible(self):
        model = Behavior(0, rng=random.Random(11))
        self.assertFalse(model.schedule("pelota", 0))
        model.panel = True
        self.assertTrue(model.schedule("pelota", 0))
        self.assertEqual(model.tick(0), "PELOTA")
        self.assertEqual(model.tick(1), "PELOTA")
        model.interrupt()
        self.assertEqual(model.interrupted, "pelota")
        self.assertEqual(model.tick(2), "IDLE")
