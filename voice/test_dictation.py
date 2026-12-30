"""Dictation: a tidy copy may only remove or order what was said; a held button keeps a sentence through its pauses.

``.venv-voice/bin/python -m unittest voice/test_dictation.py``
"""

import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import dictation  # noqa: E402


class Faithful(unittest.TestCase):
    def test_a_self_correction_and_fillers_may_go(self):
        self.assertEqual(dictation.faithful("Um meet me at Indiranagar, sorry, Jayanagar at six", "Meet me at Jayanagar at six."), (True, ""))

    def test_nothing_may_be_added(self):
        good, reason = dictation.faithful("meet me at six", "Meet me at Jayanagar at six.")
        self.assertFalse(good)
        self.assertIn("jayanagar", reason)

    def test_a_negation_stays(self):
        self.assertFalse(dictation.faithful("don't call anyone", "Call anyone.")[0])
        self.assertFalse(dictation.faithful("I am not okay", "I am okay.")[0])
        self.assertTrue(dictation.faithful("um I am not okay", "I am not okay.")[0])

    def test_no_wait_is_a_correction_but_a_real_no_stays(self):
        self.assertTrue(dictation.faithful("pick me up at Hebbal, no wait, at Yelahanka", "Pick me up at Yelahanka.")[0])
        self.assertFalse(dictation.faithful("no, I don't need help", "I need help.")[0])
        self.assertFalse(dictation.faithful("no wait, no, don't send it", "Send it.")[0])

    def test_every_shown_example_passes_the_check(self):
        for said, tidy in dictation.EXAMPLES:
            self.assertEqual(dictation.faithful(said, tidy), (True, ""), said)

    def test_numbers_stay_as_they_were_said(self):
        self.assertFalse(dictation.faithful("bus 335E at 7:40", "Bus 335E at 7:45.")[0])
        self.assertFalse(dictation.faithful("at six", "At 6.")[0])  # a word made a digit is a change, kept raw

    def test_kannada_is_kept_and_never_translated(self):
        self.assertTrue(dictation.faithful("ನನಗೆ ಸಹಾಯ ಬೇಕು", "ನನಗೆ ಸಹಾಯ ಬೇಕು.")[0])
        self.assertFalse(dictation.faithful("ನನಗೆ ಸಹಾಯ ಬೇಕು", "I need help.")[0])
        self.assertFalse(dictation.faithful("ನಾನು ಸುರಕ್ಷಿತವಾಗಿಲ್ಲ", "ನಾನು ಸುರಕ್ಷಿತವಾಗಿದ್ದೇನೆ")[0])

    def test_an_empty_copy_is_refused(self):
        self.assertEqual(dictation.faithful("hello", " "), (False, "empty"))

    def test_the_vocabulary_is_cut_to_names(self):
        self.assertEqual(dictation.vocabulary(["KR Puram", "kr puram", "<b>Majestic</b>", 4, "ಯಲಹಂಕ"]), ["KR Puram", "bMajesticb", "ಯಲಹಂಕ"])
        self.assertEqual(len(dictation.vocabulary(["x%d" % i for i in range(100)])), dictation.VOCABULARY_MOST)
        self.assertEqual(dictation.vocabulary("Majestic"), [])


class Held(unittest.TestCase):
    """The voice gate with a fake detector: 1 is speech, 0 is silence, one value per 32 ms."""

    class Engine:
        def __init__(self, scores):
            self.scores = iter(scores)

        def run(self, _, inputs):
            return np.array([[next(self.scores)]], dtype=np.float32), inputs["h"], inputs["c"]

    def gate(self, scores, hold):
        import server  # noqa: PLC0415 (loads the service module, not its models)

        gate = server.Gate(self.Engine(scores))
        gate.hold = hold
        ended = []
        for _ in scores:
            _, sentence = gate.feed(np.zeros(512, dtype=np.float32))
            if sentence is not None:
                ended.append(len(sentence))
        return gate, ended

    def test_a_pause_ends_a_sentence_without_a_button(self):
        _, ended = self.gate([1] * 20 + [0] * 25 + [1] * 20, hold=False)
        self.assertEqual(len(ended), 1)  # it ended at the pause; the rest began a new sentence

    def test_a_held_button_keeps_the_sentence_through_a_pause(self):
        gate, ended = self.gate([1] * 20 + [0] * 25 + [1] * 20, hold=True)
        self.assertEqual(ended, [])
        self.assertTrue(gate.active)
        self.assertGreater(len(gate.finish()), 60 * 512)  # both halves, given at the release

    def test_a_held_turn_stops_at_the_limit(self):
        import server  # noqa: PLC0415

        gate, ended = self.gate([1] * (server.HELD_WINDOWS + 10), hold=True)
        self.assertEqual(len(ended), 1)
        self.assertTrue(gate.limited)


if __name__ == "__main__":
    unittest.main()


class VoicedInParts(unittest.TestCase):
    """A long sentence is voiced in parts at commas, so the first sound comes sooner; no word is lost."""

    def test_parts(self):
        from server import parts

        self.assertEqual(parts("I need help."), ["I need help."])
        self.assertEqual(parts(""), [])
        long = "You can use the app to check your surroundings safely, stay in a lit place near other people, and tell someone you trust where you are."
        cut = parts(long)
        self.assertGreater(len(cut), 1)
        self.assertEqual(" ".join(cut), long)
        self.assertTrue(all(len(p) <= 70 for p in cut))
        self.assertEqual(parts("Call 1,234 people, or 112, now; then wait.", most=10), ["Call 1,234 people,", "or 112,", "now;", "then wait."])
