"""The voices: a failed start is tried again, and the reserve is named honestly."""

import os
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent))
import speaker


class Starting(unittest.IsolatedAsyncioTestCase):
    """What is opened when the Windows voice stumbles."""

    async def started(self, *answers):
        one = speaker.Speaker()
        with (
            mock.patch.dict(os.environ, {"VIGILIA_VOICE": "windows"}),
            mock.patch.object(speaker.sys, "platform", "win32"),
            mock.patch.object(speaker.shutil, "which", return_value="found"),
            mock.patch.object(one, "_open", side_effect=answers) as opened,
            self.assertLogs("vigilia.voice") if answers[0] else mock.MagicMock(),
        ):
            await one.start()
        return one.name, opened.call_count

    async def test_first_try(self):
        self.assertEqual(await self.started(None), ("windows", 1))

    async def test_one_stumble(self):
        self.assertEqual(await self.started("it said nothing", None), ("windows", 2))

    async def test_three_failures_use_the_reserve(self):
        self.assertEqual(await self.started("no", "no", "no"), ("flite", 3))

    async def test_the_plain_voice_takes_over(self):
        """When Kokoro cannot start, and when it fails in the middle of a talk."""
        class Broken:
            def say(self, words):
                raise RuntimeError("no")

        for made in (mock.Mock(side_effect=OSError("missing")), mock.Mock(return_value=Broken())):
            one = speaker.Speaker()
            with (
                mock.patch.dict(os.environ, {"VIGILIA_VOICE": "kokoro"}),
                mock.patch.object(speaker.sys, "platform", "win32"),
                mock.patch.object(speaker.shutil, "which", return_value="found"),
                mock.patch.object(speaker.Speaker, "_made", made),
                mock.patch.object(one, "_open", return_value=None),
                mock.patch.object(one, "_windows", return_value=b"12"),
                self.assertLogs("vigilia.voice"),
            ):
                await one.start()
                self.assertEqual(await one.say("Hello"), b"12")
            self.assertEqual(one.name, "windows")



class Kannada(unittest.IsolatedAsyncioTestCase):
    """Kannada is spoken by espeak-ng when it is installed, and only then."""

    async def test_spoken_when_espeak_is_there(self):
        one = speaker.Speaker()
        if not one.kannada:
            self.skipTest("espeak-ng is not installed here")
        sound = await one.say_kannada("ನನಗೆ ಸಹಾಯ ಬೇಕು.")
        self.assertGreater(len(sound) // 2, speaker.RATE // 2)  # more than half a second of sound at the voice's rate

    async def test_112_is_read_in_kannada(self):
        one = speaker.Speaker()
        one.espeak = "espeak-ng"
        sent = []

        class Done:
            returncode = 0

            async def communicate(self, data):
                sent.append(data.decode())
                return b"", b""

        with mock.patch.object(speaker.asyncio, "create_subprocess_exec", return_value=Done()) as started, mock.patch.object(speaker, "at_rate", return_value=b""):
            await one.say_kannada("112 ಗೆ ಕರೆ ಮಾಡಿ")
        self.assertEqual(sent, ["ಒಂದು ಒಂದು ಎರಡು ಗೆ ಕರೆ ಮಾಡಿ"])
        self.assertNotIn("ಕರೆ", " ".join(map(str, started.call_args.args)))  # the words go through the pipe only

    def test_without_espeak_nothing_is_spoken(self):
        one = speaker.Speaker()
        one.espeak = None
        self.assertFalse(one.kannada)


if __name__ == "__main__":
    unittest.main()
