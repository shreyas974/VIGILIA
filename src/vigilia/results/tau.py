"""Sound false alarms on held-out everyday audio: TAU fold 1 evaluation list, devices A-C.

Scores the frozen sound expert at its frozen threshold (1.0 false alarm per hour on validation
audio) on the recordings the development fold holds out. Detections follow protocol v1, section
6.2. Recording locations are the resampling unit (protocol v1, section 3). Needs the opening to be
logged first.

Usage::

    python -m vigilia.results.tau
"""

from __future__ import annotations

import json
from dataclasses import asdict
from pathlib import Path
from typing import Any

import numpy as np
import polars as pl

from vigilia.data.paths import data_root, repo_root
from vigilia.evaluation.bootstrap import unit_bootstrap
from vigilia.replay.validation import SoundModel
from vigilia.sound import tau
from vigilia.sound.run import _aligned, _tau_store

OUT = Path("docs") / "results" / "sound_test_tau.json"


def run(root: Path, repo: Path) -> dict[str, Any]:
    """False alarms per hour on the held-out recordings, overall and by device."""
    card = json.loads((repo / "docs/models/sound_v1.json").read_text(encoding="utf-8"))
    threshold = float(card["operating_point"]["frame_llr_threshold"])
    sound = SoundModel(root, repo)
    meta = tau.metadata(root, include_test=True, repo=repo).filter(pl.col("split") == "evaluate")
    store = _tau_store(root)
    index, meta = _aligned(store, meta)
    counts = []
    for i in index.tolist():
        frames = sound.frame_llr(store.embeddings[store.offset[i] : store.offset[i + 1]])
        counts.append(tau.runs(frames, threshold))
    detections = np.array(counts, dtype=np.float64)
    hours_each = tau.CLIP_SECONDS / 3600
    locations = meta["location"].to_numpy()

    def rate(w: np.ndarray) -> float:
        return float((w * detections).sum() / (w.sum() * hours_each))

    report: dict[str, Any] = {
        "recordings": int(detections.size),
        "hours": detections.size * hours_each,
        "detections": int(detections.sum()),
        "frame_llr_threshold": threshold,
        "false_alarms_per_hour": rate(np.ones(detections.size)),
        "interval_by_location": asdict(unit_bootstrap(locations, rate)),
        "by_device": {},
        "by_scene": {},
    }
    for column, key in (("device", "by_device"), ("scene", "by_scene")):
        for value in sorted(set(meta[column].to_list())):
            mask = (meta[column] == value).to_numpy()
            report[key][value] = {
                "recordings": int(mask.sum()),
                "false_alarms_per_hour": float(detections[mask].sum() / (mask.sum() * hours_each)),
            }
    path = repo / OUT
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def main() -> int:
    """Command-line entry point."""
    report = run(data_root(), repo_root())
    print(json.dumps({k: v for k, v in report.items() if k not in ("by_scene",)}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
