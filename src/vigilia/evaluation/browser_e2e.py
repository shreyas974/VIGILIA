"""End-to-end check of the browser session in a real browser (software plan W6).

For each run, a session soundtrack is built from development data only: TAU recordings of
outdoor and bus scenes (the development fold's training recordings, as in the engine replays) with
one FSD50K development "val" clip containing a target sound spliced in at a seeded random place
(50 ms cross-fades, as in ``vigilia.replay.validation``). Clips are drawn by seed and every draw is
reported; nothing is selected by its outcome, and no test split is read.

Headless Chrome plays the soundtrack through its fake microphone into the session page
(``/app``), with an emulated position walking along a remembered route, driven by
``web/e2e/session.e2e.mjs``. The same soundtrack also goes through the Python pipeline, so the
browser's frame log-likelihood ratios can be compared with Python's. Recorded per run: frames
scored, compute per frame, monitoring share, levels and actions, and whether the inserted sound
led to a discreet check.

Firefox is not installed on the reference laptop, so the second browser engine of SC8 is not
covered by this run.

Usage::

    python -m vigilia.evaluation.browser_e2e [--runs 3] [--out docs/results/browser_e2e.json]
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import platform
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import wave
import zipfile
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
import polars as pl

from vigilia.data.paths import data_root, dataset_dir, repo_root

SEED = 20_261_208
LEAD_S = 40.0  # everyday audio before the earliest possible insertion
TAIL_S = 30.0
DRIVER = Path("web") / "e2e" / "session.e2e.mjs"
RATE = 16_000


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def write_wav(path: Path, samples: npt.NDArray[np.float64]) -> None:
    """16-bit mono WAV at 16 kHz (Chrome's fake microphone reads PCM WAV files)."""
    pcm = np.clip(np.round(samples * 32767), -32768, 32767).astype("<i2")
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(RATE)
        handle.writeframes(pcm.tobytes())


def build_soundtrack(root: Path, rng: np.random.Generator) -> dict[str, Any]:
    """Everyday TAU audio with one target-sound clip spliced in."""
    from vigilia.replay.validation import FADE_S, SCENES, _recording_audio
    from vigilia.sound import fsd50k, tau
    from vigilia.sound.audio import TARGET_RATE, load

    meta = tau.metadata(root).filter((pl.col("split") == "train") & pl.col("scene").is_in(SCENES))
    audio = _recording_audio(root)
    scene = SCENES[int(rng.integers(0, len(SCENES)))]
    recordings = meta.filter(pl.col("scene") == scene)["clip"].to_list()
    labels = fsd50k.development_labels(root)
    targets = labels.filter((pl.col("split") == "val") & pl.col("target"))
    row = targets.row(int(rng.integers(0, targets.height)), named=True)
    merged = dataset_dir("interim", fsd50k.DATASET_ID, root=root) / "FSD50K.dev_audio.merged.zip"
    with zipfile.ZipFile(merged) as fsd:
        event = load(fsd.read(f"FSD50K.dev_audio/{row['clip']}.wav"))[: int(30 * TARGET_RATE)]
    length = int((LEAD_S + event.size / TARGET_RATE + TAIL_S) * TARGET_RATE)
    pieces, total = [], 0
    for name in rng.choice(recordings, size=len(recordings), replace=False):
        archive, member = audio[str(name)]
        with zipfile.ZipFile(archive) as zf:
            piece = load(zf.read(member))
        pieces.append(piece)
        total += piece.size
        if total >= length:
            break
    base = np.concatenate(pieces)[:length].astype(np.float64)
    at = int(rng.integers(int(20 * TARGET_RATE), int(LEAD_S * TARGET_RATE)))
    fade = int(FADE_S * TARGET_RATE)
    ramp = np.ones(event.size)
    ramp[:fade] = np.linspace(0, 1, fade)
    ramp[-fade:] = np.linspace(1, 0, fade)
    mixed = base.copy()
    mixed[at : at + event.size] = base[at : at + event.size] * (1 - ramp) + event * ramp
    groups = [k.removeprefix("group_") for k, v in row.items() if k.startswith("group_") and v]
    return {
        "samples": mixed,
        "scene": scene,
        "clip": row["clip"],
        "groups": groups,
        "event_start_s": at / TARGET_RATE,
        "event_end_s": (at + event.size) / TARGET_RATE,
        "seconds": mixed.size / TARGET_RATE,
    }


ALIGN_STEP_S = 0.04


def python_frame_llr(
    root: Path, repo: Path, samples: npt.NDArray[np.float64]
) -> dict[float, list[float]]:
    """Frame LLRs of the soundtrack through the frozen Python pipeline, starting the frames at
    each offset within one hop (every 40 ms): where the browser's first patch falls relative to the
    file is not known, and patches shifted by part of a hop see different audio."""
    from vigilia.replay.validation import SoundModel
    from vigilia.sound.embed import Yamnet

    yamnet, model = Yamnet(root), SoundModel(root, repo)
    offsets = np.arange(0.0, 0.48, ALIGN_STEP_S)
    waves = [samples[round(float(o) * RATE) :].astype(np.float32) for o in offsets]
    frames = yamnet.frames(waves)
    return {
        round(float(o), 2): [float(v) for v in model.frame_llr(f.embeddings)]
        for o, f in zip(offsets, frames, strict=True)
    }


def _serve(root: Path, repo: Path, port: int) -> threading.Thread:
    import uvicorn

    from vigilia.server.app import create_app

    app = create_app(
        root=root, database=":memory:", api_key="e2e-key", repo=repo, public_dashboard=True
    )
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    for _ in range(100):
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                return thread
        except OSError:
            time.sleep(0.1)
    raise RuntimeError("the server did not start")


def drive(
    repo: Path,
    base: str,
    wav: Path,
    seconds: float,
    out: Path,
    extra: list[str] | None = None,
) -> dict[str, Any]:
    """Run the Node driver once and return its record."""
    node = shutil.which("node")
    if node is None:
        raise RuntimeError("Node.js is not installed")
    command = [node, str(repo / DRIVER), "--base", base, "--wav", str(wav)]
    command += ["--seconds", f"{seconds:.0f}", "--out", str(out), *(extra or [])]
    result = subprocess.run(  # noqa: S603 - the repository's own driver
        command, capture_output=True, text=True, timeout=seconds + 120, check=False
    )
    if result.returncode != 0:
        raise RuntimeError(f"the browser run failed: {result.stderr[-2000:]}")
    record: dict[str, Any] = json.loads(out.read_text(encoding="utf-8"))
    return record


def compare(browser: list[float], python: dict[float, list[float]]) -> dict[str, Any]:
    """Agreement of the browser's frames with Python's at the best alignment: a whole number of
    hops (lag) plus a part of one (offset into the file). Chrome's fake microphone also resamples
    the file to the device rate and back, so exact equality is not expected here; exactness of
    the port itself is tested on fixed signals (``web/test/sound.conformance.test.js``)."""
    b = np.asarray(browser)
    best: dict[str, Any] = {}
    for offset, values in python.items():
        p = np.asarray(values)
        for lag in range(-4, 5):
            x = b[max(lag, 0) :]
            y = p[max(-lag, 0) :]
            n = min(x.size, y.size)
            if n < 20:
                continue
            diff = np.abs(x[:n] - y[:n])
            corr = float(np.corrcoef(x[:n], y[:n])[0, 1])
            if not best or corr > best["correlation"]:
                best = {
                    "lag_frames": lag,
                    "offset_s": offset,
                    "frames": n,
                    "correlation": round(corr, 4),
                    "median_abs_difference": round(float(np.median(diff)), 4),
                    "p95_abs_difference": round(float(np.percentile(diff, 95)), 4),
                }
    return best


def run(runs: int, out: Path) -> dict[str, Any]:
    root, repo = data_root(), repo_root()
    rng = np.random.default_rng(SEED)
    port = _free_port()
    _serve(root, repo, port)
    base = f"http://127.0.0.1:{port}"
    records = []
    with tempfile.TemporaryDirectory() as tmp:
        for k in range(runs):
            track = build_soundtrack(root, rng)
            wav = Path(tmp) / f"run{k}.wav"
            write_wav(wav, track["samples"])
            record = drive(repo, base, wav, track["seconds"] + 5, Path(tmp) / f"run{k}.json")
            python = python_frame_llr(root, repo, track["samples"])
            browser = [f["llr"] for f in record["frames"]]
            threshold = record["threshold"]
            hop = 0.48
            window = (track["event_start_s"] - 1.0, track["event_end_s"] + 1.0)
            in_event = [v for i, v in enumerate(browser) if window[0] <= i * hop <= window[1]]
            outside = [v for i, v in enumerate(browser) if not window[0] <= i * hop <= window[1]]
            checks = [d for d in record["decisions"] if "send_check" in d["actions"]]
            after = [d["timeS"] for d in checks if d["timeS"] >= track["event_start_s"]]
            compute = np.asarray(record["computeMs"])
            records.append(
                {
                    "scene": track["scene"],
                    "fsd50k_val_clip": track["clip"],
                    "target_groups": track["groups"],
                    "event_s": [round(track["event_start_s"], 2), round(track["event_end_s"], 2)],
                    "session_s": round(track["seconds"], 1),
                    "browser_sample_rate": record["sampleRate"],
                    "frames_scored": len(browser),
                    "compute_ms_per_frame": {
                        "p50": round(float(np.percentile(compute, 50)), 1),
                        "p95": round(float(np.percentile(compute, 95)), 1),
                        "max": round(float(compute.max()), 1),
                    },
                    "per_update_compute_ms_estimate_p95": round(
                        float(np.percentile(compute, 95)) * 5 / hop, 0
                    ),
                    "engine_update_ms": {
                        "p95": round(float(np.percentile(record["stepMs"], 95)), 3),
                        "max": round(float(np.max(record["stepMs"])), 3),
                    },
                    "monitoring_share": record["monitoringShare"],
                    "frame_llr_threshold": threshold,
                    "max_llr_during_event": round(max(in_event), 3) if in_event else None,
                    "max_llr_outside_event": round(max(outside), 3) if outside else None,
                    "frames_over_threshold_outside_event": sum(v >= threshold for v in outside),
                    "checks": [d["timeS"] for d in checks],
                    "first_check_after_event_start_s": (
                        round(after[0] - track["event_start_s"], 1) if after else None
                    ),
                    "highest_level": max(d["level"] for d in record["decisions"]),
                    "route_available_updates": sum(
                        d["experts"]["route"] is not None for d in record["decisions"]
                    ),
                    "updates": len(record["decisions"]),
                    "python_agreement": compare(browser, python),
                    "page_log": record["log"],
                }
            )
            print(json.dumps({k: v for k, v in records[-1].items() if k != "page_log"}), flush=True)
            partial = out.with_suffix(".partial.json")
            partial.write_text(json.dumps(records, indent=1) + "\n", encoding="utf-8")
    result = {
        "run_at": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
        "browser": record["browser"],
        "user_agent": record["userAgent"],
        "machine": {
            "platform": platform.platform(),
            "processor": platform.processor() or platform.machine(),
            "cpus": os.cpu_count(),
        },
        "seed": SEED,
        "data": "development only: TAU development-fold training recordings and FSD50K dev 'val' "
        "clips; no test split read",
        "not_covered": "Firefox (not installed); real phones; screen-off and background-tab "
        "behaviour; delivery (not built)",
        "runs": records,
    }
    out.write_text(json.dumps(result, indent=1) + "\n", encoding="utf-8")
    out.with_suffix(".partial.json").unlink(missing_ok=True)
    return result


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--runs", type=int, default=3)
    parser.add_argument(
        "--out", type=Path, default=Path("docs") / "results" / "browser_e2e_2026_12_08.json"
    )
    args = parser.parse_args(argv)
    run(args.runs, repo_root() / args.out if not args.out.is_absolute() else args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
