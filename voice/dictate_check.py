"""Dictation through the running voice service, with sentences made by the local computer voice.

``.venv-voice/bin/python voice/dictate_check.py [--out result.json]``

Checks software behaviour only: a held sentence keeps its pause, a cancelled one returns nothing, dictation never
answers or plans, and a tidy copy is checked. A computer voice on a clean line says nothing about recognition quality
for real people, accents, Kannada or street noise.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import time
from typing import Any

import numpy as np
from check import PAGE, SOCKET, Line, at_16k
from speaker import Speaker
from websockets.asyncio.client import connect

CLEAN = [
    ("Um meet me at Indiranagar, sorry, Jayanagar at six", "Meet me at Jayanagar at six."),
    ("uh I am not okay", None),
    ("don't call anyone I need help but don't call", None),
]


async def held(line: Line, speaker: Speaker, first: str, second: str, pause_s: float) -> tuple[dict[str, Any], list[str], float]:
    """Press, say two parts with a pause, release: the dictated text, every message kind seen, release-to-text seconds."""
    a, b = at_16k(await speaker.say(first)), at_16k(await speaker.say(second))
    await line.send("mode", dictate=True)
    line.queue = np.concatenate((a, np.zeros(int(16000 * pause_s), dtype="<i2"), b))
    await asyncio.sleep(len(line.queue) / 16000 + 0.5)
    seen: list[str] = []
    await line.send("release", dictate=True)
    released = time.monotonic()
    while True:
        item = await line.until("dictated", "plan", "answer", "intent", "partial", "state", seconds=30)
        seen.append(item["type"])
        if item["type"] == "dictated":
            return item, seen, time.monotonic() - released


async def main(out: str | None) -> int:
    speaker = Speaker()
    await speaker.start()
    result: dict[str, Any] = {"about": "computer voice, quiet line: software behaviour only, not recognition quality"}
    async with connect(SOCKET, origin=PAGE, proxy=None) as socket:
        line = Line(socket)
        mic = asyncio.create_task(line.microphone())
        await line.send("vocabulary", names=["Jayanagar", "Banashankari"])
        item, seen, wait = await held(line, speaker, "Meet me at Jayanagar", "at six in the evening", 1.5)
        partials = seen.count("partial")
        result["held_pause"] = {"text": item["raw"], "kept_both_parts": "jayanagar" in item["raw"].lower() and any(w in item["raw"].lower() for w in ("six", "6")),
                                "provisional_texts": partials, "answered_or_planned": any(k in seen for k in ("plan", "answer", "intent")),
                                "release_to_text_s": round(wait, 2)}
        line.queue = at_16k(await speaker.say("Take me to Banashankari"))
        await asyncio.sleep(0.8)
        await line.send("stop")
        line.queue = np.empty(0, dtype="<i2")
        await line.send("release", dictate=True)
        try:
            late = await line.until("dictated", seconds=6)
        except TimeoutError:
            late = None
        result["cancelled_returns_nothing"] = late is None
        result["clean"] = []
        for i, (raw, want) in enumerate(CLEAN):
            await line.send("clean", text=raw, id=item["id"] if i == 0 else item["id"])
            got = await line.until("cleaned", seconds=60)
            result["clean"].append({"raw": raw, "clean": got["clean"], "kept_raw": got["kept_raw"], "reason": got["reason"],
                                    "as_expected": got["clean"] == want if want else None})
        mic.cancel()
    await speaker.stop()
    print(json.dumps(result, indent=1, ensure_ascii=False))
    if out:
        with open(out, "w", encoding="utf-8") as f:
            json.dump(result, f, indent=1, ensure_ascii=False)
    good = result["held_pause"]["kept_both_parts"] and not result["held_pause"]["answered_or_planned"] and result["cancelled_returns_nothing"]
    return 0 if good else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--out")
    raise SystemExit(asyncio.run(main(parser.parse_args().out)))
