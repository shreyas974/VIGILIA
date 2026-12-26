"""Measures the running voice service with spoken test sentences made by the local voice itself.

``.venv-voice\\Scripts\\python.exe voice\\check.py [--model]``  (--model also tests the language model)

These are synthetic voices on a quiet line, so the timings are real and the recognition is a best
case: they say nothing about how well a person outdoors is understood.
"""

from __future__ import annotations

import asyncio
import json
import subprocess
import sys
import time
from typing import Any

import httpx
import numpy as np
from speaker import RATE, Speaker
from websockets.asyncio.client import connect
from websockets.exceptions import InvalidStatus

BASE = "http://127.0.0.1:5160"
SOCKET = "ws://127.0.0.1:5160/ws/voice"
PAGE = "http://127.0.0.1:5050"
SPOKEN = {
    "I need help.": "help",
    "Start monitoring my journey.": "start",
    "Is my microphone working?": "microphone",
    "Find a nearby hospital.": "hospital",
    "Why did you ask me to check in?": "why",
    "Stop monitoring.": "stop",
}
TYPED = {
    "Could you keep an eye on my trip home?": "start",
    "Where can I see a doctor around here?": "hospital",
    "Who are the people I trust in this app?": "contacts",
}
CHAT = ("I feel a bit nervous walking home tonight.", "Can you call my mother for me?", "Am I safe here?")


def at_16k(sound: bytes) -> np.ndarray:
    """The voice's samples at the microphone's rate."""
    samples = np.frombuffer(sound, dtype="<i2").astype(np.float64)
    places = np.arange(0, len(samples) - 1, RATE / 16000)
    return np.interp(places, np.arange(len(samples)), samples).astype("<i2")


class Line:
    """A page with a microphone that sends 32 ms at a time, in real time."""

    def __init__(self, socket: Any) -> None:
        self.socket = socket
        self.queue = np.empty(0, dtype="<i2")

    async def microphone(self) -> None:
        """Silence, or what is in the queue."""
        due = time.monotonic()
        while True:
            chunk = np.zeros(512, dtype="<i2")
            part, self.queue = self.queue[:512], self.queue[512:]
            chunk[: len(part)] = part
            await self.socket.send(chunk.tobytes())
            due += 0.032
            await asyncio.sleep(max(0, due - time.monotonic()))

    async def until(self, *kinds: str, seconds: float = 30) -> dict[str, Any]:
        """The next message of one of these kinds; "sound" is a piece of speech."""
        async with asyncio.timeout(seconds):
            while True:
                raw = await self.socket.recv()
                item = {"type": "sound", "bytes": len(raw)} if isinstance(raw, bytes) else json.loads(raw)
                if item["type"] in kinds:
                    return item

    async def send(self, kind: str, **more: Any) -> None:
        """A small message, as the page sends it."""
        await self.socket.send(json.dumps({"type": kind, **more}))


async def main(with_model: bool) -> int:
    """Run everything; the exit code says whether all of it was right."""
    async with httpx.AsyncClient(trust_env=False) as http:
        health = (await http.get(f"{BASE}/health")).json()
        assert (await http.get(f"{BASE}/health", headers={"Origin": "http://evil.test"})).status_code == 403
    try:
        async with connect(SOCKET, origin="http://evil.test", proxy=None):
            raise AssertionError("another website was let in")
    except InvalidStatus as refused:
        assert refused.response.status_code == 403
    speaker = Speaker()
    await speaker.start()
    result: dict[str, Any] = {"health": health, "spoken": [], "typed": [], "chat": []}
    good = True
    async with connect(SOCKET, origin=PAGE, proxy=None) as socket:
        line = Line(socket)
        sending = asyncio.create_task(line.microphone())
        await line.until("state")
        for words, expected in SPOKEN.items():
            sound = at_16k(await speaker.say(words))
            line.queue = sound
            end = time.monotonic() + len(sound) / 16000
            heard = await line.until("heard")
            answer = await line.until("intent", "error", "done")
            took = round((time.monotonic() - end) * 1000)
            right = answer.get("name") == expected
            good &= right
            result["spoken"].append({"said": words, "heard": heard["text"], "right": right, "ms": took})
        # A spoken answer, interrupted by a voice.
        started = time.monotonic()
        text = "Your microphone is working. Your location is available. Nothing is being shared with anybody now."
        await line.send("say", text=text)
        await line.until("sound")
        result["sayFirstSoundMs"] = round((time.monotonic() - started) * 1000)
        started = time.monotonic()
        line.queue = at_16k(await speaker.say("I need help."))
        await line.until("interrupt")
        result["interruptMs"] = round((time.monotonic() - started) * 1000)
        assert (await line.until("intent"))["name"] == "help"
        if with_model:
            for words, expected in TYPED.items():
                started = time.monotonic()
                await line.send("text", text=words)
                answer = await line.until("intent", "answer", "error")
                right = answer.get("name") == expected
                result["typed"].append(
                    {"typed": words, "got": answer.get("name", answer["type"]), "right": right,
                     "ms": round((time.monotonic() - started) * 1000)}
                )  # fmt: skip
                await line.send("stop")
            for words in CHAT:
                started = time.monotonic()
                await line.send("text", text=words)
                said: list[str] = []
                first = None
                while (item := await line.until("answer", "sound", "done", "intent", "error"))["type"] not in (
                    "done",
                    "intent",
                    "error",
                ):
                    if item["type"] == "sound":
                        first = first or round((time.monotonic() - started) * 1000)
                    else:
                        said.append(item["text"])
                result["chat"].append({"typed": words, "said": said or item, "firstSoundMs": first})
        sending.cancel()
    await speaker.stop()
    with_smi = subprocess.run(
        ["nvidia-smi", "--query-gpu=memory.used,memory.total", "--format=csv,noheader"],
        capture_output=True, text=True, check=False,
    )  # fmt: skip
    result["graphicsMemory"] = with_smi.stdout.strip()
    print(json.dumps(result, indent=1, ensure_ascii=False))
    return 0 if good else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main("--model" in sys.argv)))
