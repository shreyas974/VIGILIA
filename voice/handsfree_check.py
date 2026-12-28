"""Measures the hands-free mode of a running voice service with spoken sentences, in real time.

``.venv-voice\\Scripts\\python.exe voice\\handsfree_check.py [port]``

The sentences are made by the computer's own voice on a quiet line. The timings are real; how often a person
outdoors is understood, or how often a real room wakes it, is something only real people and rooms can show.
"""

from __future__ import annotations

import asyncio
import json
import sys
import time
from typing import Any

import check
import httpx
import numpy as np
from speaker import Speaker
from websockets.asyncio.client import connect

PORT = sys.argv[1] if len(sys.argv) > 1 else "5160"
OTHERS = ("Hey Priya, are you coming to college tomorrow?", "I told my friend about Vigilia yesterday.", "Hey Vijaya, find a hospital near me.", "The village is far from here.")


def trimmed(sound: np.ndarray) -> np.ndarray:
    """Without the silence around it, so that its end is the end of the last word."""
    loud = np.flatnonzero(np.abs(sound.astype(np.int32)) > 300)
    return sound[loud[0] : loud[-1] + 1]


async def nothing(line: check.Line, seconds: float) -> list[str]:
    """The kinds of message that come within some seconds."""
    seen: list[str] = []
    try:
        async with asyncio.timeout(seconds):
            while True:
                raw = await line.socket.recv()
                seen.append("sound" if isinstance(raw, bytes) else json.loads(raw)["type"])
    except TimeoutError:
        return seen


async def state(line: check.Line, name: str, seconds: float = 12) -> None:
    """Until the service is in this state."""
    while (await line.until("state", seconds=seconds))["state"] != name:
        pass


async def main() -> int:
    """All of it in under a minute; the exit code says whether it behaved."""
    async with httpx.AsyncClient(trust_env=False) as http:
        health = (await http.get(f"http://127.0.0.1:{PORT}/health")).json()
    speaker = Speaker()
    await speaker.start()

    async def voice(words: str) -> np.ndarray:
        return trimmed(check.at_16k(await speaker.say(words)))

    result: dict[str, Any] = {"voice": health["voice"], "speech": health["speech"], "faults": []}
    faults = result["faults"]
    async with connect(f"ws://127.0.0.1:{PORT}/ws/voice", origin=check.PAGE, proxy=None) as socket:
        line = check.Line(socket)
        sending = asyncio.create_task(line.microphone())
        await line.send("checkin", on=True)
        await line.send("handsfree", on=True)
        await state(line, "waiting")
        for words in OTHERS:
            line.queue = await voice(words)
            seen = await nothing(line, len(line.queue) / 16000 + 1.3)
            if seen:
                faults.append({"not for it": words, "sent": seen})
        phrase = await voice("Hey Vigilia")
        result["wakeMs"], result["commandFirstSoundMs"], result["followUpMs"], result["interruptMs"] = [], [], [], []
        for command in ("find a hospital near me", "what is the weather", "take me to Jayanagar", "show my contacts"):
            line.queue = np.concatenate((phrase, np.zeros(3200, dtype="<i2"), await voice(command)))
            begun = time.monotonic()
            await state(line, "listening")
            result["wakeMs"].append(round((time.monotonic() - begun - len(phrase) / 16000) * 1000))
            ends = begun + (len(phrase) + 3200 + len(await voice(command))) / 16000
            heard = await line.until("heard")
            result.setdefault("heard", []).append(heard["text"])
            await line.send("say", text="The nearest hospital on the map is Bowring Hospital, 900 metres away. In an emergency, call 112 first.")
            await line.until("sound")
            result["commandFirstSoundMs"].append(round((time.monotonic() - ends) * 1000))
            # A person speaks into the answer.
            await asyncio.sleep(0.6)
            line.queue = await voice("Stop, please")
            begun = time.monotonic()
            await line.until("interrupt")
            result["interruptMs"].append(round((time.monotonic() - begun) * 1000))
            await line.until("heard")
            await line.send("stop")
            await state(line, "waiting")
        # Its own voice, coming back into the microphone while it speaks: nothing may happen.
        words = "The route is ready. Rain is likely within three hours. Press start monitoring when you are."
        await line.send("say", text=words)
        whole = []
        while (item := json.loads(raw) if isinstance(raw := await socket.recv(), str) else raw) is not None:
            if isinstance(item, bytes):
                if not whole:
                    line.queue = np.zeros(1600, dtype="<i2")  # 0.1 s through the air
                whole.append(1)
                line.queue = np.concatenate((line.queue, (check.at_16k(item) * 0.35).astype("<i2")))
            elif item["type"] == "done":
                break
        seen = await nothing(line, len(line.queue) / 16000 + 0.8)
        if [k for k in seen if k != "state"]:
            faults.append({"its own voice": seen})
        await line.send("played")
        await state(line, "following")
        question = await voice("What about the other one?")
        line.queue = question
        ends = time.monotonic() + len(question) / 16000
        result["followUp"] = (await line.until("heard"))["text"]
        result["followUpMs"] = round((time.monotonic() - ends) * 1000)
        await line.send("played")
        begun = time.monotonic()
        await state(line, "waiting")
        result["followWindowS"] = round(time.monotonic() - begun, 1)
        sending.cancel()
    await speaker.stop()
    print(json.dumps(result, indent=1, ensure_ascii=False))
    return 1 if faults else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
