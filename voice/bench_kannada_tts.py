"""Kannada voices compared on this laptop (30 Dec 2026): espeak-ng (in use) and MMS-TTS Kannada (facebook/mms-tts-kan).

    LD_LIBRARY_PATH=/usr/lib/ollama/cuda_v12 .venv-train/bin/python voice/bench_kannada_tts.py \
        --out results/evidence/2026-12-30/kannada_tts.json [--wav-dir /some/scratch/folder]

Speed: CPU time to make each sentence, and seconds of sound. Clarity proxy: the Kannada recogniser in use
(vasista22, int8) writes down what each voice said; the character error against the text is reported. That is a
machine's judgement, not a listener's: a person must still listen. The sentences are short app sentences written for
this test (no FLEURS text). The emergency number is spelt in words, as the app does.
Nothing is stored except the numbers, and sound files only when --wav-dir is given (for the person to listen).
"""

from __future__ import annotations

import argparse
import json
import shutil
import statistics
import subprocess
import time
import wave
from pathlib import Path

import numpy as np
import torch
from faster_whisper import WhisperModel
from transformers import AutoTokenizer, VitsModel

REPO = Path(__file__).parents[1]
MMS, MMS_REVISION = "facebook/mms-tts-kan", "30e3c5d533e8c559c10bf0d25637fea51b95bd7c"
SENTENCES = [
    "ನಿಮಗೆ ಸಹಾಯ ಬೇಕೇ?",
    "ಸಹಾಯ ಬೇಕಿದ್ದರೆ ಸಹಾಯ ಬಟನ್ ಒತ್ತಿರಿ.",
    "ತುರ್ತು ಸಂಖ್ಯೆ ಒಂದು ಒಂದು ಎರಡು.",
    "ನಾನು ಕರೆ ಮಾಡುವುದಿಲ್ಲ. ಕರೆ ಮಾಡಲು ನೀವೇ ಒತ್ತಬೇಕು.",
    "ನಿಮ್ಮ ಪ್ರಯಾಣ ಶುರುವಾಗಿದೆ.",
    "ನೀವು ಚೆನ್ನಾಗಿದ್ದೀರಾ? ಉತ್ತರಿಸಲು ಬಟನ್ ಒತ್ತಿರಿ.",
    "ಹತ್ತಿರದ ಪೊಲೀಸ್ ಠಾಣೆ ಎರಡು ಕಿಲೋಮೀಟರ್ ದೂರದಲ್ಲಿದೆ.",
    "ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಯಾರಿಗೂ ಕಳುಹಿಸಲಾಗಿಲ್ಲ.",
    "ಮೆಜೆಸ್ಟಿಕ್ ಬಸ್ ನಿಲ್ದಾಣಕ್ಕೆ ಹೋಗುವ ದಾರಿ ಇದು.",
    "ನಾನು ಸರಿಯಾಗಿ ಕೇಳಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಹೇಳಿ.",
    "ಜಯನಗರ ಮೆಟ್ರೋ ನಿಲ್ದಾಣ ತಲುಪಿದ್ದೀರಿ.",
    "ಸಹಾಯ ಬೇಡ ಎಂದು ಕೇಳಿಸಿತು. ಸರಿಯೇ?",
]


def edits(a: str, b: str) -> int:
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        prev, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (x != y))
    return row[-1]


def plain(text: str) -> str:
    return "".join(c for c in text if c.isalnum() or "\u0c80" <= c <= "\u0cff")


def to16k(sound: np.ndarray, rate: int) -> np.ndarray:
    places = np.arange(0, len(sound) - 1, rate / 16000)
    return np.interp(places, np.arange(len(sound)), sound).astype(np.float32)


def espeak(text: str) -> tuple[np.ndarray, int]:
    made = subprocess.run([shutil.which("espeak-ng") or "espeak-ng", "-v", "kn", "-s", "150", "--stdin", "--stdout"], input=text.encode(), capture_output=True, check=True).stdout
    return np.frombuffer(made[44:], dtype="<i2").astype(np.float32) / 32768, 22050


def main(out: Path, wav_dir: Path | None, threads: int) -> None:
    torch.set_num_threads(threads)
    words = AutoTokenizer.from_pretrained(MMS, revision=MMS_REVISION, local_files_only=True)
    model = VitsModel.from_pretrained(MMS, revision=MMS_REVISION, local_files_only=True).eval()
    torch.manual_seed(0)  # VITS draws noise: the same seed gives the same sound

    def mms(text: str) -> tuple[np.ndarray, int]:
        with torch.inference_mode():
            sound = model(**words(text, return_tensors="pt")).waveform[0].numpy()
        return sound, model.config.sampling_rate

    judge = WhisperModel(str(REPO / "data/models/whisper-kannada-small-ct2"), device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True)
    result: dict = {"sentences": len(SENTENCES), "threads": threads, "judge": "vasista22/whisper-kannada-small int8 (a machine, not a listener)", "voices": {}}
    for name, voice in (("espeak-ng 1.50 (in use)", espeak), ("MMS-TTS Kannada (facebook/mms-tts-kan, CC-BY-NC-4.0)", mms)):
        voice(SENTENCES[0])  # warm-up
        ms, audio_s, wrong, total, rows = [], [], 0, 0, []
        for number, text in enumerate(SENTENCES):
            start = time.perf_counter()
            sound, rate = voice(text)
            ms.append((time.perf_counter() - start) * 1000)
            audio_s.append(len(sound) / rate)
            heard = " ".join(p.text for p in judge.transcribe(to16k(sound, rate), language="kn", beam_size=1, temperature=0, without_timestamps=True)[0]).strip()
            e = edits(plain(text), plain(heard))
            wrong, total = wrong + e, total + len(plain(text))
            rows.append({"text": text, "heard": heard, "cer": round(e / len(plain(text)), 3)})
            if wav_dir:
                wav_dir.mkdir(parents=True, exist_ok=True)
                with wave.open(str(wav_dir / f"{'mms' if 'MMS' in name else 'espeak'}_{number:02d}.wav"), "wb") as f:
                    f.setnchannels(1), f.setsampwidth(2), f.setframerate(rate)
                    f.writeframes((np.clip(sound, -1, 1) * 32767).astype("<i2").tobytes())
        result["voices"][name] = {
            "make_ms": {"p50": round(statistics.median(ms)), "p95": round(float(np.percentile(ms, 95)))},
            "audio_s_p50": round(statistics.median(audio_s), 2),
            "real_time_factor_p50": round(statistics.median(m / 1000 / a for m, a in zip(ms, audio_s, strict=True)), 3),
            "judge_cer": round(wrong / total, 3),
            "sentences": rows,
        }
        print(name, result["voices"][name]["make_ms"], "CER", result["voices"][name]["judge_cer"], flush=True)
    out.write_text(json.dumps(result, indent=1, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--wav-dir", type=Path)
    parser.add_argument("--threads", type=int, default=4)
    args = parser.parse_args()
    main(args.out, args.wav_dir, args.threads)
