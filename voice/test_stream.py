"""The streamed answer is cut into sentences only where a sentence has really ended."""

import unittest

from server import said_so_far, sentences


class Streamed(unittest.TestCase):
    def test_words_so_far(self) -> None:
        self.assertEqual(said_so_far('{"say": "It is okay. Stay'), ("It is okay. Stay", False))
        self.assertEqual(said_so_far('{"say": "Done."}'), ("Done.", True))
        self.assertEqual(said_so_far('{"sa'), ("", False))

    def test_an_unfinished_escape_waits(self) -> None:
        self.assertEqual(said_so_far('{"say": "Hi \\u0c9'), ("Hi ", False))
        self.assertEqual(said_so_far('{"say": "Hi \\u0c95'), ("Hi \u0c95", False))

    def test_the_emergency_number_is_whole(self) -> None:
        text, _ = said_so_far('{"say": "Call 1.1.2 now. Then')
        self.assertEqual(sentences(text)[0], "Call 112 now.")
        # a number still being written is never a finished sentence
        self.assertEqual(sentences(said_so_far('{"say": "Call 1.')[0]), ["Call 1."])


if __name__ == "__main__":
    unittest.main()
