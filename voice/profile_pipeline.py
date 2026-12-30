"""Each part of the voice pipeline timed on its own, with its memory, before anything is changed (30 Dec 2026).

    LD_LIBRARY_PATH=/usr/lib/ollama/cuda_v12 .venv-voice/bin/python voice/profile_pipeline.py \
        --out results/evidence/2026-12-30/voice_profile.json

Speech is made by Kokoro (English) and espeak-ng (Kannada), so recognition accuracy is not measured here, only time.
Qwen is asked through Ollama on 127.0.0.1 exactly as the service asks it; Ollama's own timings (load, prompt, tokens)
are kept. Nothing is stored except the numbers.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import resource
import statistics
import subprocess
import time
from pathlib import Path

import httpx
import numpy as np
from faster_whisper import WhisperModel

os.environ.setdefault("VIGILIA_VOICE", "kokoro")  # the voice the service uses; without it Flite speaks

import hearing
import intents
import planning
from server import EXAMPLES, FORM, MODEL, SAY, SYSTEM
from speaker import RATE, Speaker

OLLAMA = "http://127.0.0.1:11434"
ASK = "I feel a bit nervous walking home tonight."


def vram() -> int:
    out = subprocess.run(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"], capture_output=True, text=True, check=False)
    return int(out.stdout.strip() or 0)


def rss_mb() -> float:
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024


def spread(ms: list[float]) -> dict[str, float]:
    return {"n": len(ms), "p50": round(statistics.median(ms)), "p95": round(float(np.percentile(ms, 95))), "min": round(min(ms))}


def to16k(sound: bytes) -> np.ndarray:
    s = np.frombuffer(sound, dtype="<i2").astype(np.float32) / 32768
    places = np.arange(0, len(s) - 1, RATE / 16000)
    return np.interp(places, np.arange(len(s)), s).astype(np.float32)


def stt(model: WhisperModel, audio: np.ndarray, language: str, runs: int) -> list[float]:
    times = []
    for _ in range(runs + 1):
        t = time.perf_counter()
        parts, _ = model.transcribe(audio, language=language, beam_size=1, temperature=0, condition_on_previous_text=False, without_timestamps=True)
        list(parts)
        times.append((time.perf_counter() - t) * 1000)
    return times[1:]  # the first is a warm-up


async def qwen(http: httpx.AsyncClient, messages, *, stream: bool, schema=None, num_ctx=8192, num_predict=160, keep="30m"):
    body = {"model": MODEL, "think": False, "keep_alive": keep, "messages": messages, "stream": stream,
            "options": {"temperature": 0.4, "num_ctx": num_ctx, "num_predict": num_predict}}
    if schema:
        body["format"] = schema
    t = time.perf_counter()
    first = None
    info = {}
    if not stream:
        r = (await http.post("/api/chat", json=body)).json()
        info = r
    else:
        async with http.stream("POST", "/api/chat", json=body) as r:
            async for line in r.aiter_lines():
                if not line:
                    continue
                part = json.loads(line)
                if first is None and part.get("message", {}).get("content"):
                    first = (time.perf_counter() - t) * 1000
                if part.get("done"):
                    info = part
    total = (time.perf_counter() - t) * 1000
    ns = lambda k: round(info.get(k, 0) / 1e6)  # noqa: E731
    return {"total_ms": round(total), "first_token_ms": round(first) if first else None, "load_ms": ns("load_duration"),
            "prompt_ms": ns("prompt_eval_duration"), "prompt_tokens": info.get("prompt_eval_count"), "tokens": info.get("eval_count"), "gen_ms": ns("eval_duration")}


def talk_messages() -> list[dict[str, str]]:
    system = SYSTEM.format(language="English", facts="")
    shown = [{"role": role, "content": text} for pair in EXAMPLES for role, text in pair]
    return [{"role": "system", "content": system + FORM}, *shown, {"role": "user", "content": ASK}]


async def main(out: Path, runs: int) -> None:
    result: dict = {"hardware": {"gpu_mb_used_at_start": vram()}, "stt": {}, "qwen": {}, "tts": {}}
    speaker = Speaker()
    await speaker.start()
    english = {n: to16k(await speaker.say(t)) for n, t in (("short", "I need help."), ("medium", "Please remind me to call my sister when I reach the metro station."))}
    english["long"] = np.concatenate([english["medium"], english["medium"]])
    # --- speech to text ---
    base_rss = rss_mb()
    cpu = WhisperModel("small.en", device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True)
    result["stt"]["small.en cpu int8 4 threads"] = {"rss_added_mb": round(rss_mb() - base_rss), **{
        f"{k} ({len(a) / 16000:.1f} s)": spread(stt(cpu, a, "en", runs)) for k, a in english.items()}}
    cpu8 = WhisperModel("small.en", device="cpu", compute_type="int8", cpu_threads=8, local_files_only=True)
    result["stt"]["small.en cpu int8 8 threads"] = {f"{k} ({len(a) / 16000:.1f} s)": spread(stt(cpu8, a, "en", runs)) for k, a in english.items()}
    del cpu8
    tiny = WhisperModel("tiny.en", device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True) if Path(os.path.expanduser("~/.cache/huggingface/hub/models--Systran--faster-whisper-tiny.en")).exists() else None
    if tiny:
        result["stt"]["tiny.en cpu int8 4 threads"] = {f"{k} ({len(a) / 16000:.1f} s)": spread(stt(tiny, a, "en", runs)) for k, a in english.items()}
    before = vram()
    try:
        gpu = WhisperModel("small.en", device="cuda", compute_type="int8_float16", local_files_only=True)
        result["stt"]["small.en gpu int8_float16"] = {"vram_added_mb": vram() - before, **{
            f"{k} ({len(a) / 16000:.1f} s)": spread(stt(gpu, a, "en", runs)) for k, a in english.items()}}
        del gpu
    except Exception as error:  # noqa: BLE001
        result["stt"]["small.en gpu int8_float16"] = {"error": repr(error)[:200]}
    kn_model = hearing.kannada()
    if kn_model is not None:
        kn = to16k(await speaker.say_kannada("ನನಗೆ ಸಹಾಯ ಬೇಕು, ಯಾರೋ ನನ್ನನ್ನು ಹಿಂಬಾಲಿಸುತ್ತಿದ್ದಾರೆ"))
        result["stt"]["kannada small cpu int8 4 threads"] = {f"sentence ({len(kn) / 16000:.1f} s)": spread(stt(kn_model, kn, "kn", runs))}
    # --- Qwen ---
    async with httpx.AsyncClient(base_url=OLLAMA, timeout=120, trust_env=False) as http:
        await http.post("/api/generate", json={"model": MODEL, "keep_alive": 0})
        await asyncio.sleep(2)
        before = vram()
        cold = await qwen(http, talk_messages(), stream=True, schema=SAY)
        result["qwen"]["cold, talk, streamed"] = cold
        result["hardware"]["qwen_vram_mb"] = vram() - before
        pick = [{"role": "system", "content": intents.CLASSIFY}, {"role": "user", "content": ASK}]
        danger = planning.danger_in(ASK)
        for name, call in (
            ("pick (which request), not streamed", lambda: qwen(http, pick, stream=False, schema=intents.SCHEMA, num_predict=16)),
            ("danger check, not streamed", lambda: qwen(http, danger, stream=False, schema=planning.DANGER, num_predict=12)),
            ("talk, not streamed (as now)", lambda: qwen(http, talk_messages(), stream=False, schema=SAY)),
            ("talk, streamed", lambda: qwen(http, talk_messages(), stream=True, schema=SAY)),
            ("talk, streamed, context 2048", lambda: qwen(http, talk_messages(), stream=True, schema=SAY, num_ctx=2048)),
        ):
            rows = [await call() for _ in range(runs)]
            result["qwen"][name] = {"total": spread([r["total_ms"] for r in rows]),
                                    "first_token": spread([r["first_token_ms"] for r in rows if r["first_token_ms"]]) if rows[0]["first_token_ms"] else None,
                                    "prompt_tokens": rows[0]["prompt_tokens"], "prompt_ms_p50": statistics.median(r["prompt_ms"] for r in rows),
                                    "tokens_p50": statistics.median(r["tokens"] or 0 for r in rows)}
    # --- text to speech ---
    for name, text in (("4 words", "Take a deep breath."), ("12 words", "You can share your location with a trusted contact from the help page."),
                       ("first part of a long sentence", "If you feel unsafe at any point,")):
        times = []
        for _ in range(runs + 1):
            t = time.perf_counter()
            await speaker.say(text)
            times.append((time.perf_counter() - t) * 1000)
        result["tts"][f"kokoro: {name}"] = spread(times[1:])
    times = []
    for _ in range(runs + 1):
        t = time.perf_counter()
        await speaker.say_kannada("ನೀವು ಸಹಾಯ ಬಟನ್ ಒತ್ತಬಹುದು.")
        times.append((time.perf_counter() - t) * 1000)
    result["tts"]["espeak-ng kannada: 4 words"] = spread(times[1:])
    await speaker.stop()
    result["hardware"]["process_peak_rss_mb"] = round(rss_mb())
    out.write_text(json.dumps(result, indent=1, ensure_ascii=False) + "\n")
    print(json.dumps(result, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--runs", type=int, default=8)
    args = parser.parse_args()
    asyncio.run(main(args.out, args.runs))
