"""Kannada speech recognition on real read speech: the FLEURS Kannada test split (Google, CC-BY-4.0).

    .venv-voice/bin/python voice/bench_kannada.py --out results/evidence/2026-12-30/kannada_asr.json [--device cuda] [--limit N]

For each model: character error rate (CER) and word error rate (WER) on FLEURS's normalised transcripts,
language identification (Auto on the same clips), whether Kannada negations (ಇಲ್ಲ, ಬೇಡ, ಅಲ್ಲ, ಬೇಡಿ) survive,
and seconds per clip. Accuracy is measured with the weights the app would load; the CPU timing of the
app's set-up (int8, 4 threads) is measured on the first clips separately.

FLEURS is read news-style sentences by volunteers in a quiet room: not street noise, not Bengaluru
conversation, not code-switching. vasista22/whisper-kannada-small was trained on FLEURS's *train* split
(different sentences and speakers), so it has an in-domain advantage here; the result is stated with that.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import statistics
import tarfile
import time
import unicodedata
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

ROOT = Path(__file__).resolve().parents[1]
FLEURS = ROOT / "data/raw/fleurs_kn/data/kn_in"
MODELS = {
    "faster-whisper small (multilingual)": "small",
    "whisper-kannada-small (vasista22)": str(ROOT / "data/models/whisper-kannada-small-ct2"),
    "whisper-small-vaani-kannada (ARTPARK-IISc)": str(
        ROOT / "data/models/whisper-vaani-kannada-ct2"
    ),
}
NEGATIONS = ("ಇಲ್ಲ", "ಬೇಡ", "ಅಲ್ಲ")


def normal(text: str) -> str:
    """FLEURS-style normal form: NFC, no punctuation, single spaces, lower case for any Latin letters."""
    text = unicodedata.normalize("NFC", text).lower()
    text = re.sub(r"[^\w\s\u0c80-\u0cff]", " ", text)
    return " ".join(text.split())


def distance(a: list, b: list) -> int:
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        prev, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (x != y))
    return row[-1]


def read_wav(data: bytes) -> np.ndarray:
    """A mono 16 kHz WAV, 16-bit PCM or 32-bit float (FLEURS uses float), as float32 samples."""
    assert data[:4] == b"RIFF" and data[8:12] == b"WAVE"
    pos, fmt, rate = 12, None, None
    while pos + 8 <= len(data):
        kind, size = data[pos : pos + 4], int.from_bytes(data[pos + 4 : pos + 8], "little")
        body = data[pos + 8 : pos + 8 + size]
        if kind == b"fmt ":
            fmt, channels, rate = (
                int.from_bytes(body[0:2], "little"),
                int.from_bytes(body[2:4], "little"),
                int.from_bytes(body[4:8], "little"),
            )
            bits = int.from_bytes(body[14:16], "little")
            assert channels == 1 and rate == 16000, (channels, rate)
        elif kind == b"data":
            if fmt == 3 and bits == 32:
                return np.frombuffer(body, dtype="<f4").astype(np.float32)
            assert fmt == 1 and bits == 16, (fmt, bits)
            return np.frombuffer(body, dtype="<i2").astype(np.float32) / 32768
        pos += 8 + size + (size & 1)
    raise ValueError("no data chunk")


def clips(limit: int | None):
    """(id, transcription, 16 kHz float samples) from the test tar, in the TSV's order."""
    rows = list(
        csv.reader(
            open(FLEURS / "test.tsv", encoding="utf-8"), delimiter="\t", quoting=csv.QUOTE_NONE
        )
    )
    wanted = {r[1]: (r[0], r[3]) for r in rows}
    found = 0
    with tarfile.open(FLEURS / "audio/test.tar.gz") as tar:
        for member in tar:
            name = Path(member.name).name
            if not member.isfile() or name not in wanted:
                continue
            audio = read_wav(tar.extractfile(member).read())
            yield wanted[name][0], wanted[name][1], audio
            found += 1
            if limit and found >= limit:
                return


def run(model: WhisperModel, audio: np.ndarray, language: str | None):
    t = time.monotonic()
    parts, info = model.transcribe(
        audio,
        language=language,
        beam_size=1,
        temperature=0,
        condition_on_previous_text=False,
        without_timestamps=True,
        vad_filter=False,
    )
    text = " ".join(p.text.strip() for p in parts)
    return text, time.monotonic() - t, info.language, info.language_probability


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--device", default="cuda")
    ap.add_argument("--limit", type=int)
    ap.add_argument("--cpu-clips", type=int, default=30)
    args = ap.parse_args()
    data = list(clips(args.limit))
    print(len(data), "clips,", round(sum(len(a) for *_, a in data) / 16000 / 60, 1), "minutes")
    result = {
        "dataset": "FLEURS kn_in test (google/fleurs, CC-BY-4.0)",
        "clips": len(data),
        "minutes": round(sum(len(a) for *_, a in data) / 16000 / 60, 1),
        "device_for_accuracy": args.device,
        "decoding": "greedy (beam 1), temperature 0, no timestamps, language given as kn unless Auto",
        "models": {},
    }
    for label, name in MODELS.items():
        if name.startswith("/") and not Path(name).is_dir():
            result["models"][label] = {"status": "not available"}
            continue
        model = WhisperModel(
            name,
            device=args.device,
            compute_type="int8_float16" if args.device == "cuda" else "int8",
            local_files_only=True,
        )
        run(model, data[0][2], "kn")  # warm
        chars = cerr = words = werr = 0
        times, langs, neg_ref, neg_kept, samples = [], [], 0, 0, []
        for i, (cid, ref, audio) in enumerate(data):
            hyp, took, _, _ = run(model, audio, "kn")
            r, h = normal(ref), normal(hyp)
            chars += len(r)
            cerr += distance(list(r), list(h))
            words += len(r.split())
            werr += distance(r.split(), h.split())
            times.append(took / (len(audio) / 16000))
            for n in NEGATIONS:
                c = r.count(n)
                neg_ref += c
                neg_kept += min(c, h.count(n))
            if i < 5:
                samples.append({"id": cid, "reference": ref, "heard": hyp})
            if i < 100:
                try:
                    _, _, lang, prob = run(model, audio, None)
                except IndexError:  # faster-whisper found no language scores for this model and clip
                    lang = "failed"
                langs.append(lang)
        row = {
            "cer": round(cerr / chars, 4),
            "wer": round(werr / words, 4),
            "real_time_factor_p50": round(statistics.median(times), 3),
            "real_time_factor_p95": round(float(np.percentile(times, 95)), 3),
            "auto_language_kannada": f"{langs.count('kn')}/{len(langs)}",
            "auto_language_failed": langs.count("failed"),
            "negations_kept": f"{neg_kept}/{neg_ref}",
            "examples": samples,
        }
        del model
        cpu = WhisperModel(
            name, device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True
        )
        run(cpu, data[0][2], "kn")
        secs = [run(cpu, a, "kn")[1] for *_, a in data[: args.cpu_clips]]
        lens = [len(a) / 16000 for *_, a in data[: args.cpu_clips]]
        row["cpu_int8_4_threads"] = {
            "clips": len(secs),
            "seconds_p50": round(statistics.median(secs), 2),
            "seconds_p95": round(float(np.percentile(secs, 95)), 2),
            "clip_seconds_mean": round(statistics.mean(lens), 1),
        }
        del cpu
        result["models"][label] = row
        print(label, {k: v for k, v in row.items() if k != "examples"}, flush=True)
        Path(args.out).write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n")  # after each model
    Path(args.out).write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
