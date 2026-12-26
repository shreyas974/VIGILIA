"""The voice: a failed start is tried again, and the reserve is named honestly."""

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


if __name__ == "__main__":
    unittest.main()
