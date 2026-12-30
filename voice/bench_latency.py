"""Voice speed, p50 and p95, measured against the running voice service on 127.0.0.1 (nothing is stored).

    .venv-voice/bin/python voice/bench_latency.py --runs 10 --cold 3 --out results/evidence/2026-12-30/voice_latency.json

Test sentences are spoken by the local voice (Kokoro) and sent in real time, 32 ms at a time, as a page would.
They are clean computer voices: the times are real, but recognition is a best case.

- first partial: from the start of speech to the first provisional text while dictating (the button is held)
- final transcript: from the release of the button to the final dictated text
- first spoken response: from the end of a spoken question to the first sound of the answer ("heard" -> model -> voice)
- typed first sound: from a typed question to the first sound of the answer
- cold: the same typed question after the language model was unloaded from the graphics card (as after a long pause)
"""

from __future__ import annotations

import argparse
import asyncio
import json
import time
from pathlib import Path
from typing import Any

import httpx
import numpy as np
from check import PAGE, SOCKET, Line, at_16k
from speaker import Speaker
from websockets.asyncio.client import connect

OLLAMA = "http://127.0.0.1:11434"
DICTATED = (
    "I am walking home from the metro station and I will reach in ten minutes.",
    "Please remind me to call my sister when I get to Jayanagar.",
    "The street near the bus stop is quiet tonight but I am fine.",
)
ASKED = (
    "I feel a bit nervous walking home tonight.",
    "What does the check-in do?",
    "Is my microphone working?",
)


def spread(values: list[float]) -> dict[str, Any]:
    ms = [v for v in values if v is not None]
    if not ms:
        return {"n": 0}
    return {
        "n": len(ms),
        "p50": round(float(np.percentile(ms, 50))),
        "p95": round(float(np.percentile(ms, 95))),
        "max": round(max(ms)),
    }


async def unload(model: str) -> None:
    async with httpx.AsyncClient(trust_env=False, timeout=30) as http:
        await http.post(f"{OLLAMA}/api/generate", json={"model": model, "keep_alive": 0})
        for _ in range(30):
            if not (await http.get(f"{OLLAMA}/api/ps")).json().get("models"):
                return
            await asyncio.sleep(0.5)


async def dictation(line: Line, sound: np.ndarray) -> tuple[float | None, float]:
    await line.send("mode", dictate=True)
    line.queue = sound
    started = time.monotonic()
    first = None
    end = started + len(sound) / 16000 + 0.4
    while time.monotonic() < end:
        try:
            item = await line.until("partial", seconds=max(0.05, end - time.monotonic()))
            first = first or (time.monotonic() - started) * 1000
        except TimeoutError:
            break
    released = time.monotonic()
    await line.send("release", dictate=True)
    await line.until("dictated", seconds=30)
    return first, (time.monotonic() - released) * 1000


async def spoken(line: Line, sound: np.ndarray) -> float | None:
    await line.send("mode", dictate=False)
    line.queue = sound
    end = time.monotonic() + len(sound) / 16000
    await asyncio.sleep(len(sound) / 16000 + 0.2)
    await line.send("release")
    try:
        while (item := await line.until("sound", "intent", "error", "done", seconds=30))[
            "type"
        ] != "sound":
            if item["type"] in ("error", "done", "intent"):
                return None
    except TimeoutError:
        return None
    first = (time.monotonic() - end) * 1000
    await line.send("stop")
    await asyncio.sleep(0.3)
    return first


async def typed(line: Line, words: str) -> float | None:
    started = time.monotonic()
    await line.send("text", text=words)
    try:
        while (item := await line.until("sound", "intent", "error", "done", seconds=60))[
            "type"
        ] != "sound":
            if item["type"] in ("error", "done", "intent"):
                return None
    except TimeoutError:
        return None
    first = (time.monotonic() - started) * 1000
    await line.send("stop")
    await asyncio.sleep(0.3)
    return first


async def main(runs: int, cold: int, out: Path) -> None:
    async with httpx.AsyncClient(trust_env=False) as http:
        health = (await http.get("http://127.0.0.1:5160/health")).json()
    speaker = Speaker()
    await speaker.start()
    voices = {w: at_16k(await speaker.say(w)) for w in (*DICTATED, *ASKED)}
    result: dict[str, Any] = {
        "health": health,
        "runs": runs,
        "raw": {k: [] for k in ("partial", "final", "spoken", "typed", "cold")},
    }
    async with connect(SOCKET, origin=PAGE, proxy=None, max_size=None) as socket:
        line = Line(socket)
        sending = asyncio.create_task(line.microphone())
        await line.until("state")
        await line.send("handsfree", on=False)
        await typed(line, "Hello")  # warm
        for i in range(runs):
            first, final = await dictation(line, voices[DICTATED[i % len(DICTATED)]])
            result["raw"]["partial"].append(first)
            result["raw"]["final"].append(final)
            result["raw"]["typed"].append(await typed(line, ASKED[i % len(ASKED)]))
            result["raw"]["spoken"].append(await spoken(line, voices[ASKED[i % len(ASKED)]]))
            print(
                "run",
                i + 1,
                {k: round(v[-1]) if v and v[-1] else None for k, v in result["raw"].items()},
                flush=True,
            )
        for i in range(cold):
            await unload(health["model"])
            result["raw"]["cold"].append(await typed(line, ASKED[i % len(ASKED)]))
            print("cold", i + 1, result["raw"]["cold"][-1], flush=True)
        sending.cancel()
    await speaker.stop()
    result["ms"] = {k: spread(v) for k, v in result["raw"].items()}
    result["targets"] = {
        "first partial < 500 ms (p95)": result["ms"]["partial"].get("p95", 1e9) < 500,
        "final transcript < 1000 ms (p95)": result["ms"]["final"].get("p95", 1e9) < 1000,
        "first spoken response < 2000 ms warm (p95)": result["ms"]["spoken"].get("p95", 1e9) < 2000,
        "first spoken response < 5000 ms cold (p95)": result["ms"]["cold"].get("p95", 1e9) < 5000,
    }
    out.write_text(json.dumps(result, indent=1) + "\n")
    print(json.dumps({"ms": result["ms"], "targets": result["targets"]}, indent=1))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--runs", type=int, default=10)
    parser.add_argument("--cold", type=int, default=3)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    asyncio.run(main(args.runs, args.cold, args.out))
