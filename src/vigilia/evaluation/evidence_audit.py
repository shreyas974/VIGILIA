"""Check recorded-result arithmetic without reopening held-out data or changing models."""

from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
from typing import Any

from vigilia.data.paths import repo_root


def audit(repo: Path) -> dict[str, Any]:
    folder = repo / "docs" / "results"
    names = [
        "summary.json",
        "place_time_test_2025.json",
        "sound_test_fsd50k.json",
        "extrasensory_test.json",
        "sound_test_tau.json",
    ]
    records = {name: json.loads((folder / name).read_text()) for name in names}
    summary = records["summary.json"]
    place = records["place_time_test_2025.json"]["primary_1h"]
    sound = records["sound_test_fsd50k.json"]["H2"]["auprc"]
    movement = records["extrasensory_test.json"]["H3"]["macro_f1"]
    tau = records["sound_test_tau.json"]
    checks = {
        "H1_arithmetic": math.isclose(
            place["seasonal"]["deviance"] - place["gbm"]["deviance"], summary["H1"]["estimate"]
        ),
        "H2_arithmetic": math.isclose(sound["expert"] - sound["yamnet"], summary["H2"]["estimate"]),
        "H3_arithmetic": math.isclose(
            movement["expert"] - movement["rule"], summary["H3"]["estimate"]
        ),
        "TAU_exposure": math.isclose(
            tau["detections"] / tau["hours"], tau["false_alarms_per_hour"]
        ),
        "negative_results_preserved": not any(
            summary[k]["passes"] for k in ("H3", "H4a", "H4b", "H6", "H7")
        ),
    }
    return {
        "checks": checks,
        "passes": all(checks.values()),
        "result_sha256": {
            name: hashlib.sha256((folder / name).read_bytes()).hexdigest() for name in names
        },
        "scope": (
            "Arithmetic and record consistency only; "
            "not independent retraining or incident validation."
        ),
    }


def main() -> None:
    result = audit(repo_root())
    print(json.dumps(result, indent=2))
    if not result["passes"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
