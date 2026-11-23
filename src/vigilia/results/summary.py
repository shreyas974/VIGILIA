"""The confirmatory family (protocol v1, section 10): Holm's procedure across H1-H7, and targets.

Reads the test reports in ``docs/results/`` and writes ``docs/results/summary.md``. The family has
8 tests; a test that could not run (H6 without KFall, H7 without reply data) enters with p = 1,
which is never rejected and leaves the others' thresholds as for the full family. A hypothesis
passes when its improvement has the stated sign and Holm rejects its null.

Usage::

    python -m vigilia.results.summary
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from vigilia.data.paths import repo_root
from vigilia.place.metrics import holm

RESULTS = Path("docs") / "results"
FAMILY = ("H1", "H2", "H3", "H4a", "H4b", "H5", "H6", "H7")


def _load(repo: Path, name: str) -> dict[str, Any] | None:
    path = repo / RESULTS / name
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


def collect(repo: Path) -> dict[str, dict[str, Any]]:
    """Each hypothesis's estimate, interval, one-sided p-value and description."""
    out: dict[str, dict[str, Any]] = {}
    place = _load(repo, "place_time_test_2025.json")
    if place:
        out["H1"] = {
            "claim": "Place-and-time forecasts beat seasonal history (deviance gain)",
            **place["primary_1h"]["gbm_minus_seasonal_deviance_gain"],
        }
    sound = _load(repo, "sound_test_fsd50k.json")
    if sound:
        out["H2"] = {
            "claim": "Sound expert beats raw YAMNet (clip AUPRC difference, 8 classes)",
            **sound["H2"]["difference_expert_minus_yamnet"],
        }
    es = _load(repo, "extrasensory_test.json")
    if es:
        out["H3"] = {
            "claim": f"Movement expert beats the {es['H3']['stronger_baseline']} baseline",
            **es["H3"]["difference"],
        }
        out["H5"] = {
            "claim": "Fusion is non-inferior to the joint model (mean AUPRC, margin -0.05)",
            **es["H5"]["0.0"]["difference"],
        }
    route = _load(repo, "route_test_geolife.json")
    if route:
        for name, minutes in (("H4a", 5), ("H4b", 10)):
            r = route[name]
            out[name] = {
                "claim": f"Route expert beats the {r['stronger_baseline']} baseline "
                f"({minutes}-minute departures, AUPRC)",
                **r["difference"],
            }
    out["H6"] = {"claim": "Warnings come before falls", "not_run": "KFall access not granted"}
    out["H7"] = {
        "claim": "Engine beats fixed rules on false contact alerts",
        "not_run": "no reply-delay data (StudentLife unreachable, K-EmoPhone not granted)",
    }
    return out


def decide(results: dict[str, dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Add Holm's decision at family-wise 0.05 and the pass verdict."""
    p_values = {h: float(results.get(h, {}).get("p_value", 1.0)) for h in FAMILY}
    rejected = holm(p_values)
    for h in FAMILY:
        entry = results.setdefault(h, {})
        entry["holm_rejects"] = rejected[h]
        margin = float(entry.get("margin", 0.0))
        entry["passes"] = bool(rejected[h] and float(entry.get("estimate", margin)) > margin)
    return results


def targets(repo: Path) -> list[tuple[str, str, str]]:
    """Target checks that the test reports allow: (criterion, value, met)."""
    rows = []
    place = _load(repo, "place_time_test_2025.json")
    if place:
        gbm = place["primary_1h"]["gbm"]
        slope, ratio = gbm["calibration_slope"], gbm["observed_over_predicted"]
        rows.append(("O1.5 calibration slope 0.9-1.1", f"{slope:.3f}", str(0.9 <= slope <= 1.1)))
        rows.append(
            ("O1.5 total predicted within 10%", f"O/P {ratio:.3f}", str(abs(ratio - 1) <= 0.1))
        )
    sound = _load(repo, "sound_test_fsd50k.json")
    if sound:
        cllr = sound["O1.2"]["cllr"]
        rows.append(("O1.2 sound Cllr below 1.0", f"{cllr:.3f}", str(cllr < 1.0)))
    es = _load(repo, "extrasensory_test.json")
    if es:
        ece = es["H5"]["0.0"]["fused_calibration"]["mean_ece"]
        rows.append(("O1.6 fused ECE at most 0.05", f"{ece:.3f}", str(ece <= 0.05)))
        fall = {
            r: es["H5"]["0.0"]["fusion_mean_auprc"] - es["H5"][r]["fusion_mean_auprc"]
            for r in ("0.25", "0.5")
        }
        joint = {
            r: es["H5"]["0.0"]["joint_mean_auprc"] - es["H5"][r]["joint_mean_auprc"]
            for r in ("0.25", "0.5")
        }
        ok = all(fall[r] <= joint[r] for r in fall)
        rows.append(
            (
                "O1.6 fused AUPRC falls no more than joint when sensors drop",
                ", ".join(f"p={r}: {fall[r]:.3f} vs {joint[r]:.3f}" for r in fall),
                str(ok),
            )
        )
    tau_report = _load(repo, "sound_test_tau.json")
    if tau_report:
        rate = tau_report["false_alarms_per_hour"]
        rows.append(
            ("Sound false alarms per hour on held-out TAU (set at 1.0)", f"{rate:.2f}", "reported")
        )
    return rows


def render(results: dict[str, dict[str, Any]], checks: list[tuple[str, str, str]]) -> str:
    """The summary page."""
    lines = [
        "# Confirmatory results",
        "",
        "Each test split was opened once, after being logged in the "
        "[test opening log](../protocol/test_opening_log.md) against commit a29091f. Holm's "
        "procedure runs over the full family of 8 tests at family-wise alpha 0.05; tests that "
        "could not run enter with p = 1.",
        "",
        "| Test | Claim | Estimate | 95% interval | One-sided p | Holm | Result |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    for h in FAMILY:
        r = results[h]
        if "not_run" in r:
            lines.append(f"| {h} | {r['claim']} | - | - | - | - | Not run: {r['not_run']} |")
            continue
        verdict = "**Passes**" if r["passes"] else "Does not pass"
        lines.append(
            f"| {h} | {r['claim']} | {r['estimate']:.4f} | {r['low']:.4f} to {r['high']:.4f} | "
            f"{r['p_value']:.4f} | {'rejects' if r['holm_rejects'] else 'no'} | {verdict} |"
        )
    lines += ["", "## Targets", "", "| Criterion | Value | Met |", "| --- | --- | --- |"]
    lines += [f"| {a} | {b} | {c} |" for a, b, c in checks]
    lines += [
        "",
        "Sensitivity to real personal-safety incidents is **not measured**: no dataset of real "
        "incidents exists. Transfer to Indian cities is **untested**.",
        "",
    ]
    return "\n".join(lines)


def main() -> int:
    """Write the summary."""
    repo = repo_root()
    results = decide(collect(repo))
    (repo / RESULTS / "summary.json").write_text(
        json.dumps(results, indent=2) + "\n", encoding="utf-8"
    )
    (repo / RESULTS / "summary.md").write_text(render(results, targets(repo)), encoding="utf-8")
    for h in FAMILY:
        print(h, results[h].get("passes"), results[h].get("p_value"), results[h].get("not_run", ""))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
