"""The demo soundtrack: real sound-model evidence for the app's demo sessions.

Builds a 10-minute street soundtrack from public-domain (CC0) FSD50K development "val" clips
(street, traffic, footsteps, weather and birds; no speech), with one clip labelled Screaming
inserted at 2:00 and one labelled Shatter at 7:00. The clips are chosen by a fixed rule (CC0, the
right labels, long enough, lowest clip id), not by whether the model detects them. The soundtrack
is scored by YAMNet and sound model v2 (``vigilia.sound.v2``), and the app gets the model's
evidence per 5-second update plus the credits; the audio itself is not shipped.

"val" clips calibrated v2 but did not train it. This is a demonstration, not an evaluation.

Usage::

    python -m vigilia.sound.demo_track
"""

from __future__ import annotations

import argparse
import csv
import json
import zipfile
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt

from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.evaluation.binary import Platt
from vigilia.sound import fsd50k
from vigilia.sound.audio import TARGET_RATE, load
from vigilia.sound.head import SoundCalibration
from vigilia.sound.v2 import CARD as V2_CARD
from vigilia.sound.v2 import Ensemble, score

OUTPUT = "demo_soundtrack.json"
LENGTH_S = 600
STEP_S = 5
HOP_S = 0.48
FADE_S = 0.05
CC0 = "http://creativecommons.org/publicdomain/zero/1.0/"
BACKGROUND = {
    "Traffic_noise_and_roadway_noise",
    "Car_passing_by",
    "Walk_and_footsteps",
    "Wind",
    "Rain",
    "Bird",
    "Motor_vehicle_(road)",
    "Vehicle",
}
AVOID = {
    "Speech",
    "Male_speech_and_man_speaking",
    "Female_speech_and_woman_speaking",
    "Child_speech_and_kid_speaking",
    "Conversation",
    "Music",
    "Screaming",
    "Shatter",
    "Crying_and_sobbing",
    "Gunshot_and_gunfire",
    "Explosion",
    "Yell",
    "Shout",
}
EVENTS = [("Screaming", 118.0, "A person screaming"), ("Shatter", 418.0, "Glass shattering")]
SEED = 20_261_209


def _meta(root: Path) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    base = dataset_dir("interim", fsd50k.DATASET_ID, root=root)
    with (base / "FSD50K.ground_truth" / "FSD50K.ground_truth" / "dev.csv").open(
        newline=""
    ) as handle:
        rows = list(csv.DictReader(handle))
    info = json.loads(
        (base / "FSD50K.metadata" / "FSD50K.metadata" / "dev_clips_info_FSD50K.json").read_text(
            "utf-8"
        )
    )
    return rows, info


def _credit(clip: str, info: dict[str, Any], labels: str) -> dict[str, str]:
    entry = info[clip]
    return {
        "clip": clip,
        "title": entry.get("title", "")[:120],
        "author": entry.get("uploader", ""),
        "licence": "CC0 1.0",
        "source": f"https://freesound.org/s/{clip}/",
        "labels": labels.replace("_", " "),
    }


def build(root: Path, repo: Path) -> dict[str, Any]:
    rows, info = _meta(root)
    merged = dataset_dir("interim", fsd50k.DATASET_ID, root=root) / "FSD50K.dev_audio.merged.zip"
    val_cc0 = [
        r for r in rows if r["split"] == "val" and info.get(r["fname"], {}).get("license") == CC0
    ]
    rng = np.random.default_rng(SEED)

    with zipfile.ZipFile(merged) as audio:

        def wave(clip: str) -> npt.NDArray[np.float64]:
            return np.asarray(load(audio.read(f"FSD50K.dev_audio/{clip}.wav")), dtype=np.float64)

        backgrounds = [
            r
            for r in val_cc0
            if set(r["labels"].split(",")) & BACKGROUND and not set(r["labels"].split(",")) & AVOID
        ]
        backgrounds.sort(key=lambda r: int(r["fname"]))
        order = rng.permutation(len(backgrounds))
        track: list[npt.NDArray[np.float64]] = []
        used: list[dict[str, str]] = []
        total = 0
        for i in order:
            r = backgrounds[i]
            w = wave(r["fname"])
            if w.size < 3 * TARGET_RATE:
                continue
            w = w[: 30 * TARGET_RATE]
            peak = float(np.max(np.abs(w))) or 1.0
            track.append(0.35 * w / peak)
            used.append(_credit(r["fname"], info, r["labels"]))
            total += w.size
            if total >= LENGTH_S * TARGET_RATE:
                break
        mix = np.concatenate(track)[: LENGTH_S * TARGET_RATE]

        events: list[dict[str, Any]] = []
        for label, at, description in EVENTS:
            candidates = sorted(
                (r for r in val_cc0 if label in r["labels"].split(",")),
                key=lambda r: int(r["fname"]),
            )
            chosen = next(
                (
                    r
                    for r in candidates
                    if 2 * TARGET_RATE <= len(wave(r["fname"])) <= 20 * TARGET_RATE
                ),
                None,
            )
            if chosen is None:
                raise RuntimeError(f"no CC0 validation clip labelled {label}")
            w = wave(chosen["fname"])
            peak = float(np.max(np.abs(w))) or 1.0
            w = 0.8 * w / peak
            start = int(at * TARGET_RATE)
            fade = int(FADE_S * TARGET_RATE)
            ramp = np.ones(w.size)
            ramp[:fade] = np.linspace(0, 1, fade)
            ramp[-fade:] = np.linspace(1, 0, fade)
            segment = slice(start, start + w.size)
            mix[segment] = mix[segment] * (1 - 0.7 * ramp) + w * ramp
            events.append(
                {
                    "label": description,
                    "start_s": at,
                    "end_s": round(at + w.size / TARGET_RATE, 2),
                    "credit": _credit(chosen["fname"], info, chosen["labels"]),
                }
            )

    from vigilia.sound.embed import Yamnet

    card = json.loads((repo / V2_CARD).read_text("utf-8"))
    model = Ensemble.load(
        dataset_dir("processed", fsd50k.DATASET_ID, root=root) / card["heads"]["file"],
        card["heads"]["sha256"],
    )
    calibration = SoundCalibration(
        platt=Platt(**card["calibration"]["platt"]), prior=card["calibration"]["prior"]
    )
    frames = Yamnet(root).frames([mix.astype(np.float32)])[0]
    smoothed, _ = score(model, frames.embeddings, np.array([0, frames.embeddings.shape[0]]))
    llr = calibration.frame_llr(smoothed)
    steps = int(LENGTH_S / STEP_S)
    per_update = np.full(steps, -np.inf)
    starts = HOP_S * np.arange(llr.size)
    for t, v in zip(starts, llr, strict=True):
        k = int(t // STEP_S)
        if k < steps:
            per_update[k] = max(per_update[k], v)
    per_update = np.where(np.isfinite(per_update), per_update, 0.0)
    threshold = card["operating_point"]["frame_llr_threshold"]
    for event in events:
        inside = (starts >= event["start_s"]) & (starts <= event["end_s"])
        event["peak_llr"] = round(float(llr[inside].max()), 3)
        event["detected"] = bool(event["peak_llr"] >= threshold)
    outside = np.ones(llr.size, dtype=bool)
    for event in events:
        outside &= ~((starts >= event["start_s"] - 1) & (starts <= event["end_s"] + 1))
    result = {
        "version": 1,
        "model": "VIGILIA sound model v2 (exploratory) on YAMNet embeddings",
        "model_sha256": card["heads"]["sha256"],
        "frame_llr_threshold": threshold,
        "update_s": STEP_S,
        "length_s": LENGTH_S,
        "updates": [round(float(v), 3) for v in per_update],
        "events": events,
        "background_frames_over_threshold": int((llr[outside] >= threshold).sum()),
        "background": used,
        "note": (
            "Evidence computed by sound model v2 on a soundtrack of public-domain FSD50K clips "
            "(validation clips, not used to train v2). A demonstration, not an evaluation."
        ),
    }
    out = dataset_dir("processed", "web_models", root=root) / OUTPUT
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, separators=(",", ":")) + "\n", encoding="utf-8")
    return result


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.parse_args(argv)
    result = build(data_root(), repo_root())
    print(
        json.dumps(
            {
                "events": [
                    {k: e[k] for k in ("label", "start_s", "end_s", "peak_llr", "detected")}
                    for e in result["events"]
                ],
                "background_clips": len(result["background"]),
                "background_frames_over_threshold": result["background_frames_over_threshold"],
            },
            indent=1,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
