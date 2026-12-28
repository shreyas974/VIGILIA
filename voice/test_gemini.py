"""Live talk, without Google: a server on this computer plays Gemini's part and answers in Gemini's form.

``.venv-voice\\Scripts\\python.exe voice\\test_gemini.py``

It proves what VIGILIA does with the messages. Whether Google accepts the setup and the key only a real talk can show.
"""

import asyncio
import base64
import json
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

from websockets.asyncio.server import serve
from websockets.datastructures import Headers
from websockets.exceptions import ConnectionClosedError, InvalidStatus
from websockets.frames import Close
from websockets.http11 import Response

sys.path.insert(0, str(Path(__file__).parent))
import gemini

SOUND = base64.b64encode(b"\1\0" * 480).decode()
KEY = "test-key-only-for-this-computer"


def content(**more):
    return {"serverContent": more}


class LiveTalk(unittest.IsolatedAsyncioTestCase):
    async def talk(self, *messages, context=None, person="Shreyas"):
        """What the page is sent when Gemini sends these messages, and what Gemini was sent."""
        got, told, played = [], [], []

        async def gemini_side(line):
            got.append(json.loads(await line.recv()))
            await line.send(json.dumps({"setupComplete": {}}))
            for message in messages:
                await line.send(json.dumps(message))
            with self.assertRaises(Exception):
                while True:
                    got.append(json.loads(await asyncio.wait_for(line.recv(), 0.2)))
            await line.close()

        async def emit(kind, **data):
            told.append((kind, data))

        async def play(sound):
            played.append(sound)

        async with serve(gemini_side, "127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]
            with mock.patch.dict(os.environ, {"VIGILIA_GEMINI_TEST_URL": f"ws://127.0.0.1:{port}", "GEMINI_API_KEY": KEY}):
                live = gemini.Live(emit, play)
                await live.open(context or {}, person)
                await live.listen()
                await live.close()
        return got, told, played

    async def test_private_things_stay_here(self):
        got, _, _ = await self.talk(context={"time": "19:40", "weather": {"now": "24 C"}, "trusted_contacts": {"names": ["Meera"]}, "journey": {"concern_level": "high"}, "route": {"to": "Jayanagar"}, "last_place_found": "Apollo"})
        sent = json.dumps(got[0])
        self.assertIn("24 C", sent)
        self.assertIn("Shreyas", sent)
        for private in ("Meera", "Jayanagar", "Apollo", "concern_level", KEY):
            self.assertNotIn(private, sent)

    async def test_sound_and_words(self):
        _, told, played = await self.talk(
            content(inputTranscription={"text": "Tell me "}), content(inputTranscription={"text": "a joke"}),
            content(modelTurn={"parts": [{"inlineData": {"data": SOUND}}]}), content(outputTranscription={"text": "Why did the dog sit in the shade?"}),
            content(modelTurn={"parts": [{"inlineData": {"data": SOUND}}]}), content(turnComplete=True),
        )
        self.assertEqual(len(played), 2)
        self.assertEqual([t for t in told if t[0].startswith("live")], [("live-heard", {"text": "Tell me a joke"}), ("live-said", {"text": "Why did the dog sit in the shade?"})])
        self.assertEqual(told[-1][0], "done")

    async def test_a_false_claim_is_cut_off(self):
        for claim in ("I have called the police for you.", "You are safe.", "Help is on the way."):
            _, told, played = await self.talk(content(outputTranscription={"text": claim}), content(modelTurn={"parts": [{"inlineData": {"data": SOUND}}]}), content(turnComplete=True))
            kinds = [t[0] for t in told]
            self.assertEqual((played, "claim" in kinds, "live-said" in kinds), ([], True, False), claim)

    async def test_interruption(self):
        _, told, _ = await self.talk(content(outputTranscription={"text": "Once upon"}), content(interrupted=True))
        self.assertEqual([t[0] for t in told], ["interrupt", "live-said"])

    async def test_only_steps_from_the_list(self):
        call = lambda tool, value="": {"toolCall": {"functionCalls": [{"id": "7", "name": "app_action", "args": {"tool": tool, "value": value}}]}}
        for tool, value in (("call_police", ""), ("share_location", ""), ("end_journey", ""), ("find_place", "bar")):
            got, told, _ = await self.talk(call(tool, value))
            self.assertEqual(told, [], tool)
            self.assertIn("not something the app can do", json.dumps(got[1]))
        _, told, _ = await self.talk(call("weather"), call("find_place", "hospital"))
        self.assertEqual([(d["tool"], d["open"]) for _, d in told], [("weather", True), ("find_place", False)])

    def test_problems_have_plain_names(self):
        refused = lambda code: InvalidStatus(Response(code, "", Headers()))
        closed = lambda code, why="": ConnectionClosedError(Close(code, why), None)
        for error, name in ((refused(401), "gemini-key"), (refused(429), "gemini-credit"), (closed(1008), "gemini-key"), (closed(1011, "quota"), "gemini-credit"), (closed(1007), "gemini-model"), (OSError(), "gemini-offline")):
            self.assertEqual(gemini.why(error), name)

    def test_the_key(self):
        with mock.patch.dict(os.environ, {"GEMINI_API_KEY": "paste your key here"}):
            self.assertEqual(gemini.key(), "")
        with mock.patch.dict(os.environ, {"GEMINI_API_KEY": KEY, "VIGILIA_GEMINI_TEST_URL": "ws://evil.example/"}):
            self.assertEqual((gemini.key(), gemini._address()), (KEY, gemini.ADDRESS))


if __name__ == "__main__":
    unittest.main()
