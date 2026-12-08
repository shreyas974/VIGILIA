"""The frozen route expert for the browser (software plan W4): trees, calibration, reference cases.

The browser scores the 5-minute departure model itself, from distances to the person's own
corridor kept in that browser, so no position leaves the page. This module writes:

- ``route_web.json`` (under ``processed/web_models``): the frozen LightGBM model's trees as JSON
  (``Booster.dump_model``), its feature order, the Platt calibration and the base rate the
  replays used (validation positives over rows), and the forecast timing (every 30 s after a 60 s
  warm-up, only within d of the corridor, only with a fix at most 60 s old).
- ``tests/reference_cases/route_web.json``: feature rows (cast to float32, as the model saw them)
  with the frozen model's raw margins and log-likelihood ratios, for the browser conformance test.

Usage::

    python -m vigilia.route.web_export
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any

import numpy as np

from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.evaluation.binary import Platt, logit
from vigilia.route import corridors
from vigilia.route.run import CARD, MODEL_FEATURES, RouteBooster
from vigilia.sound.web_export import FOLDER

MODEL = "route_web.json"
REFERENCE = Path("tests") / "reference_cases" / "route_web.json"
HORIZON = "departs_5min"  # the engine's route evidence (vigilia.replay.validation.route_streams)
SEED = 20_261_113


def export(root: Path, repo: Path) -> Path:
    """Write the browser model and the reference cases; return the model path."""
    card = json.loads((repo / CARD).read_text(encoding="utf-8"))
    entry = card["models"][HORIZON]
    valid = card["validation"][HORIZON]
    path = dataset_dir("processed", "geolife", root=root) / entry["file"]
    if hashlib.sha256(path.read_bytes()).hexdigest() != entry["sha256"]:
        raise RuntimeError(f"{path} changed since it was frozen")
    booster = RouteBooster.load(path)
    dump = booster.model.dump_model()
    if list(dump["feature_names"]) != list(MODEL_FEATURES):
        raise RuntimeError("the frozen model's features are not in the expected order")
    prior = valid["positives"] / valid["rows"]
    model: dict[str, Any] = {
        "version": 1,
        "note": "Frozen route departure model (5 minutes) for the browser; written by "
        "vigilia.route.web_export",
        "horizon": HORIZON,
        "model_sha256": entry["sha256"],
        "features": list(MODEL_FEATURES),
        "trees": [tree["tree_structure"] for tree in dump["tree_info"]],
        "platt": entry["platt"],
        "prior": prior,
        "d_metres": card["d_metres"],
        "forecast_every_s": corridors.FORECAST_EVERY_S,
        "warm_up_s": corridors.WARM_UP_S,
        "stale_s": corridors.STALE_S,
    }
    folder = dataset_dir("processed", FOLDER, root=root)
    folder.mkdir(parents=True, exist_ok=True)
    out = folder / MODEL
    out.write_text(json.dumps(model) + "\n", encoding="utf-8")

    rng = np.random.default_rng(SEED)
    n = 400
    now = rng.uniform(0, card["d_metres"], n)
    rows = np.column_stack(
        [
            now,
            now + rng.normal(0, 15, n),
            now + np.abs(rng.normal(0, 25, n)),
            rng.normal(0, 30, n),
            rng.normal(0, 45, n),
        ]
    ).astype(np.float32)
    margin = booster.margin(rows)
    llr = logit(Platt(**entry["platt"])(margin)) - logit(np.array([prior]))[0]
    reference = {
        "note": "Feature rows (float32) with the frozen route model's margins and LLRs; see "
        "vigilia.route.web_export.",
        "model_sha256": entry["sha256"],
        "rows": rows.astype(np.float64).tolist(),
        "margin": margin.tolist(),
        "llr": llr.tolist(),
    }
    (repo / REFERENCE).write_text(json.dumps(reference) + "\n", encoding="utf-8")
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.parse_args(argv)
    path = export(data_root(), repo_root())
    print(f"wrote {path} ({path.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
