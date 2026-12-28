"""The closed list of requests. Run with ``.venv-voice\\Scripts\\python.exe voice\\test_intents.py``."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import intents  # noqa: E402

SAID = dict(intents.SHARED["examples"])


class Requests(unittest.TestCase):
    """Patterns, the model's pick, and what it may not claim."""

    def test_patterns(self):
        for said, name in SAID.items():
            with self.subTest(said):
                self.assertEqual(intents.recognise(said), name)

    def test_only_names_on_the_list_count(self):
        self.assertEqual(intents.validated('{"intent": "police"}'), "police")
        for raw in ('{"intent": "delete_contacts"}', "call 112", "[]", '{"intent": null}', "", '{"intent": "okay"}'):
            self.assertEqual(intents.validated(raw), "chat")

    def test_everything_with_an_effect_needs_a_press(self):
        for name in ("help", "start", "stop", "share"):
            self.assertTrue(intents.needs_touch(name))

    def test_claims_are_corrected(self):
        for claim in (
            "I've called the police.",
            "I\u2019ve called the police.",
            "I am sharing your location now.",
            "You are safe.",
            "Help is on the way.",
            "I will notify your contacts.",
            "I'm monitoring your walk.",
            "You're safe here in Bengaluru.",
            "Your trusted contacts will be notified immediately.",
            "Help will arrive soon.",
            "Pressing the button will help you.",
            "That area is generally safe.",
            "I can plan a safe route home.",
            "Take the safest road.",
            "The usual road sounds safe and familiar.",
            "I can help you find safe places.",
        ):
            self.assertEqual(intents.honest(claim), intents.INSTEAD, claim)
        for fine in ("I don't know if you're safe right now.", "That sounds like a long day.", "You can press I need help at any time."):
            self.assertEqual(intents.honest(fine), fine)


if __name__ == "__main__":
    unittest.main()
