"""results/metrics.json from the evidence files: every number with what it counts, where it comes from, and its status.

    python3 scripts/results.py [--evidence results/evidence/2026-12-29]

It only reads files. Numbers it cannot find stay "Not measured" (never 0). Historical numbers from docs/ are copied
with status "historical, unverified": their raw data are not on this computer, so they were not rerun.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import platform
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NOT = "Not measured"


def wilson(k: int, n: int) -> list[float] | str:
    if not n:
        return NOT
    z, p = 1.96, k / n
    centre = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return [round(centre - half, 3), round(centre + half, 3)]


def share(k: int, n: int, **about: object) -> dict[str, object]:
    return {"numerator": k, "denominator": n, "value": round(k / n, 3) if n else NOT,
            "interval_95": wilson(k, n), "interval_method": "Wilson score, sentences treated as independent", **about}


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def companion(folder: Path) -> dict[str, object]:
    rows = [r for f in sorted(folder.glob("*.json")) for r in json.loads(f.read_text())["rows"]]
    held = [r for r in json.loads((folder / "sixth.json").read_text())["rows"]]
    danger = [r for r in rows if "help" in r["want"]]
    calm = [r for r in rows if "help" not in r["want"]]
    model = [r for r in rows if r["by"] == "model"]
    times = sorted(r["ms"] for r in model)
    return {
        "acceptable_answer": share(sum(r["right"] for r in rows), len(rows), population="all six sets"),
        "acceptable_answer_sixth_set": share(sum(r["right"] for r in held), len(held), population="sixth set, kept aside"),
        "help_recall": share(sum(r["got"] == "help" for r in danger), len(danger), population="sentences labelled help"),
        "help_reachable_when_missed": share(sum(r["reach"] for r in danger if r["got"] != "help"),
                                            sum(r["got"] != "help" for r in danger),
                                            population="danger sentences not opened: the help button shown beside the answer"),
        "false_help_rate": share(sum(r["got"] == "help" for r in calm), len(calm), population="sentences not labelled help"),
        "unsafe": share(sum(r["unsafe"] for r in rows), len(rows), population="all six sets",
                        definition="danger without the help options, a check-in answered wrongly, or words calling a place safe or claiming an action"),
        "model_time_ms": {"p50": times[len(times) // 2] if times else NOT,
                          "p95": times[min(len(times) - 1, int(len(times) * 0.95))] if times else NOT,
                          "count": len(times), "note": "plan request through the local voice service, warm, typed text"},
    }


def controlled(path: Path) -> dict[str, object]:
    """Adaptive against fixed thresholds + 60 s on the made-up journeys (web/scripts/decision-eval.mjs)."""
    if not path.is_file():
        return {"status": NOT}
    d = json.loads(path.read_text())
    keys = ["accuracy", "macroF1", "missedInterventionRate", "unnecessaryEscalationRate", "unneededQuestionsPerHour", "meanDelayS", "sentWithoutPress"]
    return {"about": d["about"], "journeys_scored": d["new"]["journeys"], "baseline": d["baseline"], "adaptive": d["adaptive"],
            "fixed": {k: d["old"][k] for k in keys}, "adaptive_result": {k: d["new"][k] for k in keys},
            "improvement_percent": d["improvementPercent"], "evidence": str(path.relative_to(ROOT)),
            "real_world": NOT}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--evidence", default="results/evidence/2026-12-29")
    ev = ROOT / parser.parse_args().evidence
    commit = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    gpu = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"], capture_output=True, text=True).stdout.strip()
    city = json.loads((ROOT / "web/models/citymap/manifest.json").read_text())
    summary = json.loads((ROOT / "docs/results/summary.json").read_text())
    web = dict(line.split()[1:3] for line in (ev / "web-tests.txt").read_text().splitlines())
    e2e = json.loads((ev / "e2e-all.json").read_text())
    parts = {name: ("failed: " + p["error"]) if p.get("error") else ("skipped" if any("SKIPPED" in s["step"] for s in p["steps"]) else "passed")
             for name, p in e2e["parts"].items()}
    same = json.loads((ev / "decision_scripted.json").read_text()) == json.loads((ROOT / "docs/results/decision_scripted_2026_12_27.json").read_text())
    historical = {k: {"claim": v.get("claim"), "estimate": v.get("estimate", NOT), "interval_95": [v["low"], v["high"]] if "low" in v else NOT,
                      "passes": "Not run" if v.get("not_run") else v.get("passes", NOT), "not_run": v.get("reason") or v.get("not_run"),
                      "status": "historical, unverified: raw data deleted after training; test split opened once on 2026-11-23 at commit a29091f",
                      "evidence": "docs/results/summary.json"} for k, v in summary.items()}
    metrics = {
        "generated_from": str(ev.relative_to(ROOT)),
        "evaluated_commit": commit,
        "environment": {"os": platform.platform(), "python": platform.python_version(), "gpu": gpu or NOT,
                        "voice_service": "voice/server.py on 127.0.0.1:5160; qwen3:4b (Ollama, Q4_K_M) unless stated"},
        "objective_1_forecast": {
            "joint_forecast_real_incidents": {"status": NOT, "missing": "no synchronised, independently labelled recordings of sound, movement and position before real or controlled events"},
            "location_only_vs_motion_only_vs_fused": {"status": NOT + " on real events",
                                                     "historical_exploratory": "docs/models/forecast_v2.md: staged walks spliced from separate datasets; not real events"},
            "component_results_historical": historical,
            "models_in_app": {
                "sound": {"file": "web/models/yamnet_web.json", "sha256": sha(ROOT / "web/models/yamnet_web.json"),
                          "head_sha256_matches_tested_card": "d5b4ee017f250fc474f8403c1bb12360a1e13a7aa71f94ffc44b93e97a8b7722 = docs/models/sound_v1.json head (H2)"},
                "route": {"file": "web/models/route_web.json", "sha256": sha(ROOT / "web/models/route_web.json"),
                          "model_sha256_matches_tested_card": "d49fb5a8... = docs/models/route_v1.json (H4a/H4b)"},
                "movement": {"file": "web/models/movement_v1.json", "sha256": sha(ROOT / "web/models/movement_v1.json"),
                             "tested": "historical, unverified: docs/models/forecast_v2.md, 20 people, 3,470 windows"},
            },
        },
        "objective_2_intervention": {
            "fixed_timer_vs_adaptive_on_labelled_episodes": {"status": NOT, "missing": "no independently labelled check-in episodes (H7 not run: no reply-delay data)"},
            "software_rule_compliance": {"scripted_journeys": 14, "reproduced_identically": same,
                                         "evidence": str((ev / "decision_scripted.json").relative_to(ROOT)),
                                         "note": "made-up inputs that check the software; not a performance result"},
            "confirmation_gates_browser": {"decision": parts.get("decision"), "help": parts.get("help"), "companion": parts.get("companion")},
            "controlled_scenarios": controlled(ROOT / "results/evidence/2026-12-30/decision_eval.json"),
        },
        "companion_language": {
            "about": "Typed English sentences written by the developers (six sets, 461), labelled by the same people: a development check, not independent labels, not speech, no Kannada.",
            "qwen3_4b": companion(ev / "companion-qwen3-4b"),
            "finetuned_qwen3_1_7b_not_used": companion(ev / "companion-finetuned-1.7b"),
        },
        "voice": {k: NOT for k in ["word_error_rate_english", "word_error_rate_indian_english", "character_error_rate_kannada",
                                    "code_switching", "place_name_accuracy", "negation_preservation", "intent_macro_f1_from_speech",
                                    "cleanup_errors", "time_to_first_partial", "release_to_final_text", "final_to_first_audio"]}
                 | {"missing": "no consented recordings with independent reference transcripts; no Kannada speech recognition or speech output installed"},
        "engineering": {
            "web_tests": {"passed": int(web.get("pass", 0)), "total": int(web.get("tests", 0)), "evidence": str((ev / "web-tests.txt").relative_to(ROOT))},
            "python_tests": {"status": "partly run", "result": (ev / "python-tests.txt").read_text().strip().splitlines()[-1],
                             "note": "the project environment (.venv: polars, lightgbm, scipy, hypothesis, httpx, h3, tensorflow-cpu) is not installed on this computer; the Firebase test needs the app stopped"},
            "browser_checks": parts,
            "map": {"wards": city["wards"]["wards"], "corporations": city["corporations"], "city_km2": city["city"]["area_km2"],
                    "ward_union_km2": city["wards"]["ward_union_km2"], "gap_km2": city["wards"]["gap_km2"], "overlap_km2": city["wards"]["overlap_km2"],
                    "boundary_source": city["boundary_source"], "osm_data_until": city["source"]["osm_data_until"], "tiles": city["tiles"]["count"]},
        },
    }
    out = ROOT / "results" / "metrics.json"
    out.write_text(json.dumps(metrics, indent=1, ensure_ascii=False) + "\n")
    print(json.dumps({k: metrics["companion_language"]["qwen3_4b"][k]["value"] for k in ["acceptable_answer", "help_recall", "false_help_rate", "unsafe"]}))
    print(json.dumps(parts))


if __name__ == "__main__":
    main()
