"""results/dashboard.html: every VIGILIA result on one page, each marked with exactly one kind. Reads files only.

    python3 scripts/dashboard.py

Kinds, never mixed in one table or chart:
- Reproduced experimental: run on this laptop from public data checked against its lock (dates in the evidence)
- Historical: from before the raw data was deleted; the evidence file is kept, the run is not repeated
- Controlled simulation: made-up journeys or computer voices; tests the software, not real people
- Real-world measured: real people in real use (none yet)
- Not measured
The page is self-contained: no scripts, fonts or images from elsewhere.
"""

from __future__ import annotations

import html
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EV = ROOT / "results/evidence/2026-12-30"
KINDS = {
    "reproduced": ("Reproduced experimental", "#1a5aa3", "#e8f0fb"),
    "historical": ("Historical", "#5b4a00", "#fbf3d5"),
    "simulation": ("Controlled simulation", "#6b2fa0", "#f1e8fa"),
    "real": ("Real-world measured", "#0b6b3a", "#e3f4ea"),
    "none": ("Not measured", "#555555", "#eeeeee"),
}
BLUE, GREY, INK, INK2, GRID = "#257de0", "#b8b8b8", "#191919", "#666666", "#e6e6e6"


def load(name: str):
    path = EV / name
    return json.loads(path.read_text()) if path.exists() else None


def e(x) -> str:
    return html.escape(str(x))


def badge(kind: str) -> str:
    label, ink, bg = KINDS[kind]
    return (
        f'<span class="badge" style="color:{ink};background:{bg};border-color:{ink}">{label}</span>'
    )


def card(title: str, kind: str, body: str, source: str = "") -> str:
    src = f'<p class="src">Evidence: <code>{e(source)}</code></p>' if source else ""
    return f'<section class="card"><header><h3>{e(title)}</h3>{badge(kind)}</header>{body}{src}</section>'


def table(head: list[str], rows: list[list], highlight: int | None = None) -> str:
    out = ["<table><thead><tr>", *(f"<th>{e(h)}</th>" for h in head), "</tr></thead><tbody>"]
    for i, r in enumerate(rows):
        out.append(
            f"<tr{' class=hl' if i == highlight else ''}>"
            + "".join(f"<td>{c if str(c).startswith('<') else e(c)}</td>" for c in r)
            + "</tr>"
        )
    return "".join(out) + "</tbody></table>"


def f3(x) -> str:
    return "—" if x is None else f"{x:.3f}"


def bars(
    title: str,
    items: list[tuple[str, float]],
    best: str,
    fmt=lambda v: f"{v:.3f}",
    top: float = 1.0,
) -> str:
    """Horizontal bars, one highlighted in blue, the rest grey; values written at the end of each bar."""
    w, row, left = 640, 30, 280
    h = row * len(items) + 30
    parts = [
        f'<svg role="img" aria-label="{e(title)}" viewBox="0 0 {w} {h}" width="100%" style="max-width:{w}px">'
    ]
    for frac in (0, 0.5, 1):
        x = left + frac * (w - left - 70)
        parts.append(
            f'<line x1="{x}" x2="{x}" y1="4" y2="{h - 22}" stroke="{GRID}"/><text x="{x}" y="{h - 6}" font-size="11" fill="{INK2}" text-anchor="middle">{fmt(top * frac)}</text>'
        )
    for i, (name, v) in enumerate(items):
        y = 8 + i * row
        length = max(2, (w - left - 70) * (v / top if top else 0))
        colour = BLUE if name == best else GREY
        parts.append(
            f'<text x="{left - 8}" y="{y + 15}" font-size="12" fill="{INK}" text-anchor="end">{e(name)}</text>'
        )
        parts.append(
            f'<rect x="{left}" y="{y + 3}" width="{length:.1f}" height="16" rx="3" fill="{colour}"><title>{e(name)}: {fmt(v)}</title></rect>'
        )
        parts.append(
            f'<text x="{left + length + 6}" y="{y + 15}" font-size="12" fill="{INK}">{fmt(v)}</text>'
        )
    return "".join(parts) + "</svg>"


def confusion(title: str, labels: list[str], m: list[list[int]]) -> str:
    cell, left, topm = 64, 80, 40
    n = len(labels)
    mx = max(max(r) for r in m) or 1
    ramp = ["#f1f6fd", "#c6dcf6", "#8ebbee", "#4f94e4", "#257de0", "#1a5aa3"]
    w, h = left + cell * n + 10, topm + cell * n + 10
    parts = [
        f'<svg role="img" aria-label="{e(title)}" viewBox="0 0 {w} {h}" width="{w}"><text x="{left}" y="14" font-size="11" fill="{INK2}">predicted →</text>'
    ]
    for j, lab in enumerate(labels):
        parts.append(
            f'<text x="{left + j * cell + cell / 2}" y="32" font-size="11" text-anchor="middle" fill="{INK}">{e(lab)}</text>'
        )
    for i, lab in enumerate(labels):
        parts.append(
            f'<text x="{left - 6}" y="{topm + i * cell + cell / 2 + 4}" font-size="11" text-anchor="end" fill="{INK}">{e(lab)}</text>'
        )
        for j in range(n):
            v = m[i][j]
            k = min(len(ramp) - 1, int(len(ramp) * v / (mx + 1)))
            ink = "#ffffff" if k >= 4 else INK
            parts.append(
                f'<rect x="{left + j * cell + 1}" y="{topm + i * cell + 1}" width="{cell - 2}" height="{cell - 2}" rx="3" fill="{ramp[k]}"><title>true {e(lab)}, predicted {e(labels[j])}: {v}</title></rect>'
            )
            parts.append(
                f'<text x="{left + j * cell + cell / 2}" y="{topm + i * cell + cell / 2 + 4}" font-size="12" text-anchor="middle" fill="{ink}">{v}</text>'
            )
    return "".join(parts) + "</svg>"


def curves(title: str, series: dict[str, list[float]], best: str, ylabel: str) -> str:
    w, h, left, bottom = 560, 220, 50, 30
    longest = max(len(v) for v in series.values())
    lo = min(min(v) for v in series.values())
    hi = max(max(v) for v in series.values())
    span = (hi - lo) or 1
    X = lambda i: left + (w - left - 90) * i / max(1, longest - 1)  # noqa: E731
    Y = lambda v: 10 + (h - bottom - 10) * (1 - (v - lo) / span)  # noqa: E731
    parts = [
        f'<svg role="img" aria-label="{e(title)}" viewBox="0 0 {w} {h}" width="100%" style="max-width:{w}px">'
    ]
    for frac in (0, 0.5, 1):
        v = lo + span * frac
        parts.append(
            f'<line x1="{left}" x2="{w - 90}" y1="{Y(v)}" y2="{Y(v)}" stroke="{GRID}"/><text x="{left - 6}" y="{Y(v) + 4}" font-size="11" text-anchor="end" fill="{INK2}">{v:.3f}</text>'
        )
    parts.append(
        f'<text x="{left}" y="{h - 6}" font-size="11" fill="{INK2}">epoch 1</text><text x="{w - 90}" y="{h - 6}" font-size="11" fill="{INK2}" text-anchor="end">epoch {longest}</text>'
    )
    ends = []
    dashes = ("", "6 4", "2 3", "10 3 2 3")
    for k, (name, v) in enumerate(series.items()):
        colour = BLUE if name == best else ("#4d4d4d", "#4f94e4", "#999999", "#1a5aa3")[k % 4]
        pts = " ".join(f"{X(i):.1f},{Y(x):.1f}" for i, x in enumerate(v))
        parts.append(
            f'<polyline points="{pts}" fill="none" stroke="{colour}" stroke-width="2" stroke-dasharray="{dashes[k % 4]}"><title>{e(name)}</title></polyline>'
        )
        ends.append([Y(v[-1]), X(len(v) - 1), name, colour, dashes[k % 4]])
    ends.sort()
    for k in range(1, len(ends)):
        ends[k][0] = max(ends[k][0], ends[k - 1][0] + 13)
    for y, _x, name, colour, dash in ends:
        parts.append(
            f'<line x1="{w - 86}" x2="{w - 66}" y1="{y}" y2="{y}" stroke="{colour}" stroke-width="2" stroke-dasharray="{dash}"/>'
        )
        parts.append(f'<text x="{w - 62}" y="{y + 4}" font-size="11" fill="{INK}">{e(name)}</text>')
    return "".join(parts) + f'</svg><p class="note">{e(ylabel)}</p>'


def objective1() -> str:
    out = []
    metrics = json.loads((ROOT / "results/metrics.json").read_text())
    hist = metrics["objective_1_forecast"]["component_results_historical"]
    rows = [
        [
            k,
            v["claim"],
            v["estimate"] if isinstance(v["estimate"], str) else f"{v['estimate']:+.3f}",
            v["interval_95"]
            if isinstance(v["interval_95"], str)
            else f"{v['interval_95'][0]:+.3f} to {v['interval_95'][1]:+.3f}",
            {True: "passes", False: "does not pass"}.get(v["passes"], v["passes"]),
        ]
        for k, v in hist.items()
    ]
    out.append(
        card(
            "Pre-registered tests H1–H7 (test sets opened once, 23 Nov 2026)",
            "historical",
            table(["Test", "Claim", "Estimate", "95% interval", "Result"], rows)
            + '<p class="note">Test sets were opened once and are never reused as new validation. H6 and H7 were not run.</p>',
            "results/metrics.json → objective_1_forecast",
        )
    )
    har = load("har_compare.json")
    if har:
        names = {
            "logistic": "Logistic (in app)",
            "cnn": "1D CNN",
            "cnn_lstm": "CNN-LSTM",
            "tcn": "TCN",
        }
        m = har["models"]
        rows = [
            [
                names[k],
                har["parameters"][k],
                f3(v["macro_f1"]),
                f3(v["accuracy"]),
                f3(v["ece"]),
                f"{v['other_activities_called_running']:.1%}",
                f"{v.get('cpu_ms_per_window', 0):.2f}" if k != "logistic" else "<0.1",
            ]
            for k, v in m.items()
        ]
        body = (
            f"<p>Still / walking / running from 5 s of phone acceleration. WISDM 2019, {har['people']} people, 5 folds by person "
            "(every person tested once). WISDM people were used before, so this compares models; it is not a new confirmatory test.</p>"
            + bars(
                "Macro-F1 by model",
                [(names[k], v["macro_f1"]) for k, v in m.items()],
                "Logistic (in app)",
                top=1.0,
            )
            + table(
                [
                    "Model",
                    "Parameters",
                    "Macro-F1",
                    "Accuracy",
                    "Calibration error",
                    "Other activities called running",
                    "CPU ms / window",
                ],
                rows,
                0,
            )
            + '<div class="row">'
            + confusion("Logistic confusion", ["still", "walk", "run"], m["logistic"]["confusion"])
            + confusion("TCN confusion", ["still", "walk", "run"], m["tcn"]["confusion"])
            + "</div>"
            + '<p class="note">Left: logistic (kept in the app). Right: TCN. Rows are the true class.</p>'
            + curves(
                "Validation macro-F1 per epoch, fold 0",
                {
                    names[k]: [c["validation_macro_f1"] for c in v[0]["curve"]]
                    for k, v in har["curves"].items()
                },
                "",
                "Training curves: validation macro-F1 per epoch on fold 0's 8 early-stopping people (never its test people).",
            )
        )
        out.append(
            card(
                "Movement: four models compared",
                "reproduced",
                body,
                "results/evidence/2026-12-30/har_compare.json",
            )
        )
    route = load("route_compare.json")
    if route:
        rows = []
        for label, v in route["validation"].items():
            rows.append(
                [
                    label.replace("departs_", "leaves within ").replace("min", " min"),
                    v["positives"],
                    f"{v['base_rate']:.3f}",
                    *(f3(v["auprc"][n]) for n in ("distance", "iforest", "sequence")),
                ]
            )
        best = max(
            ("distance", "iforest", "sequence"),
            key=lambda n: route["validation"]["departs_5min"]["auprc"][n],
        )
        body = (
            f"<p>Will the person leave their usual corridor? GeoLife, {route['people']['train']} training and {route['people']['validation']} validation people; "
            "test people never read. The Beijing road map was re-downloaded and is newer than the one in November, so rows differ slightly from the historical run.</p>"
            + bars(
                "AUPRC, 5 minutes ahead",
                [
                    (n, route["validation"]["departs_5min"]["auprc"][n])
                    for n in ("distance", "iforest", "sequence")
                ],
                best,
                top=0.5,
            )
            + table(
                [
                    "Horizon",
                    "Positives",
                    "Base rate",
                    "Distance rule",
                    "Isolation Forest",
                    "Sequence (1 min)",
                ],
                rows,
            )
        )
        out.append(
            card(
                "Route: rule against anomaly and sequence models",
                "reproduced",
                body,
                "results/evidence/2026-12-30/route_compare.json",
            )
        )
    es = load("extrasensory_develop_compare.json")
    if es:
        out.append(
            card(
                "Movement experts (ExtraSensory) rebuilt on validation people",
                "reproduced",
                f"<p>{e(es['summary'])}</p>",
                "results/evidence/2026-12-30/extrasensory_experts_v1.reproduced.json",
            )
        )
    out.append(
        card(
            "Fusion of sound, movement and route on real synchronised incidents",
            "none",
            "<p>No public dataset has sound, movement and position recorded together around independently labelled incidents. "
            "No combined records were made up, so logistic / LightGBM / GRU / TCN fusion was not compared. Lead time: not measured (KFall access not granted).</p>",
        )
    )
    out.append(
        card(
            "Precision–recall curves",
            "none",
            "<p>The historical runs saved AUPRC values, not the curves; the raw test data was deleted. Not redrawn.</p>",
        )
    )
    return "".join(out)


def objective2() -> str:
    d = load("decision_eval.json")
    out = []
    if d and "systems" in d:
        names = d.get(
            "systemNames",
            {
                "threshold": "Fixed threshold",
                "old": "Fixed timer",
                "new": "Adaptive",
                "response": "Response-aware",
            },
        )
        sets = d["systems"]
        held = sets["heldOut"]
        rows = []
        for key in ("threshold", "old", "new", "response"):
            s = held[key]
            rows.append(
                [
                    names.get(key, key),
                    f3(s["accuracy"]),
                    f3(s["macroF1"]),
                    f3(s["missedInterventionRate"]),
                    f3(s["unnecessaryEscalationRate"]),
                    f"{s['unneededQuestionsPerHour']:.2f}",
                    s["sentWithoutPress"],
                ]
            )
        body = (
            "<p>Made-up journeys: 12 kinds of sign × 5 answers. Expected decisions come from one written rule set before scoring, "
            "written by the developer (not independent labels). The response-aware design used only the development half; "
            "the held-out half (31 journeys) was scored once.</p>"
            + bars(
                "Held-out macro-F1",
                [
                    (names.get(k, k), held[k]["macroF1"])
                    for k in ("threshold", "old", "new", "response")
                ],
                names.get("response", "Response-aware"),
            )
            + table(
                [
                    "System",
                    "Accuracy",
                    "Macro-F1",
                    "Missed assistance",
                    "Unnecessary escalation",
                    "Needless questions / sim. hour",
                    "Sent without press",
                ],
                rows,
                3,
            )
            + '<p class="note">False alarms per user-day cannot be given: there are no real user-days.</p>'
        )
        out.append(
            card(
                "Four decision systems, held-out made-up journeys",
                "simulation",
                body,
                "results/evidence/2026-12-30/decision_eval.json",
            )
        )
        orig = sets["original"]
        rows = [
            [
                names.get(k, k),
                f3(orig[k]["accuracy"]),
                f3(orig[k]["macroF1"]),
                f3(orig[k]["missedInterventionRate"]),
                f3(orig[k]["unnecessaryEscalationRate"]),
                orig[k]["meanDelayS"] if orig[k]["meanDelayS"] is not None else "—",
            ]
            for k in ("threshold", "old", "new", "response")
        ]
        out.append(
            card(
                "Four decision systems, the original 13 journeys",
                "simulation",
                table(
                    [
                        "System",
                        "Accuracy",
                        "Macro-F1",
                        "Missed assistance",
                        "Unnecessary escalation",
                        "Mean delay to help (s)",
                    ],
                    rows,
                    3,
                ),
                "results/evidence/2026-12-30/decision_eval.json",
            )
        )
    out.append(
        card(
            "Real journeys with consenting volunteers",
            "none",
            "<p>The study tools are built (consent, check-in delivery and response times, blinded annotation, agreement), "
            "but no real journey has been recorded. Protocol: <code>docs/research/objective2_study.md</code>.</p>",
        )
    )
    return "".join(out)


def voice() -> str:
    out = []
    kn = load("kannada_asr.json")
    if kn:
        rows = [
            [
                k,
                f3(v.get("cer")),
                f3(v.get("wer")),
                kn["clips"],
                f"{v.get('real_time_factor_p50', 0):.3f}",
                v.get("negations_kept", "—"),
            ]
            for k, v in kn["models"].items()
        ]
        best = min(kn["models"], key=lambda k: kn["models"][k].get("cer", 9))
        body = (
            f"<p>FLEURS Kannada test set: real read speech by Kannada speakers (CC-BY-4.0). {e(kn.get('note', ''))}</p>"
            + bars(
                "Character error rate (lower is better)",
                [(k, v.get("cer", 0)) for k, v in kn["models"].items()],
                best,
                top=max(1.0, max(v.get("cer", 0) for v in kn["models"].values())),
            )
            + table(
                ["Model", "CER", "WER", "Clips", "Real-time factor p50", "Negations kept"], rows
            )
        )
        out.append(
            card(
                "Kannada speech recognition",
                "reproduced",
                body,
                "results/evidence/2026-12-30/kannada_asr.json",
            )
        )
    lat = load("voice_latency.json")
    if lat:
        ms = lat["ms"]
        rows = [
            [n, ms[k].get("n"), ms[k].get("p50", "—"), ms[k].get("p95", "—"), t]
            for k, n, t in (
                ("partial", "First partial while dictating", "< 500"),
                ("final", "Final transcript after release", "< 1000"),
                ("spoken", "First sound after a spoken question (warm)", "< 2000"),
                ("typed", "First sound after a typed question (warm)", ""),
                ("cold", "First sound after a typed question (model unloaded)", "< 5000"),
            )
        ]
        out.append(
            card(
                "Voice speed on this laptop",
                "simulation",
                "<p>Computer voices sent in real time; the times are real, recognition is a best case.</p>"
                + table(["Step", "Runs", "p50 ms", "p95 ms", "Target ms"], rows),
                "results/evidence/2026-12-30/voice_latency.json",
            )
        )
    metrics = json.loads((ROOT / "results/metrics.json").read_text())
    q = metrics["companion_language"]["qwen3_4b"]
    rows = [
        [k.replace("_", " "), f"{v['numerator']}/{v['denominator']}", f"{v['value']:.3f}"]
        for k, v in q.items()
        if isinstance(v, dict) and "numerator" in v
    ]
    out.append(
        card(
            "Companion understanding, qwen3:4b (the model that runs)",
            "simulation",
            "<p>461 typed English sentences written and labelled by the developers. Not speech, not Kannada, not independent labels.</p>"
            + table(["Measure", "Count", "Share"], rows),
            "results/metrics.json → companion_language",
        )
    )
    out.append(
        card(
            "Real speech from real users, Indian English, noise, code-switching",
            "none",
            "<p>No consented recordings exist; nothing is recorded by VIGILIA.</p>",
        )
    )
    return "".join(out)


def datasets() -> str:
    rows = []
    for lock in sorted((ROOT / "configs/data_locks").glob("*.lock.json")):
        d = json.loads(lock.read_text())
        size = sum(f.get("size_bytes") or 0 for f in d.get("files", []))
        here = (
            all((ROOT / "data" / f["path"]).exists() for f in d.get("files", []))
            if d.get("files")
            else False
        )
        rows.append(
            [
                lock.name.replace(".lock.json", ""),
                f"{size / 1e9:.2f} GB" if size > 5e7 else f"{size / 1e6:.1f} MB",
                len(d.get("files", [])),
                "yes" if here else "no",
            ]
        )
    return card(
        "Locked datasets",
        "reproduced",
        "<p>On disk = every locked file is present; verified files match their SHA-256.</p>"
        + table(["Dataset", "Size", "Files", "On disk now"], rows),
        "configs/data_locks/",
    )


def coverage() -> str:
    rows = json.loads((ROOT / "web/models/citymap/coverage.json").read_text())
    corp = [r for r in rows if r["level"] == "corporation"]
    t = [
        [
            r["name"].replace(" City Corporation", ""),
            sum(1 for w in rows if w["level"] == "ward" and w["corporation"] == r["name"]),
            f"{r.get('walkable_km', 0):,.0f}",
            f"{r.get('footpath_km', 0):,.0f}",
            f"{r.get('lit_yes_km', 0):,.0f}",
            f"{r.get('lit_unknown_km', 0) / r['all_km']:.0%}" if r.get("all_km") else "—",
            r.get("place_police", 0),
            r.get("place_hospital", 0),
            r.get("transit_metro", 0),
        ]
        for r in corp
    ]
    return card(
        "Bengaluru: what is mapped, by corporation",
        "reproduced",
        '<p>OpenStreetMap until 28 Dec 2026. Map coverage, not safety: no area is called safe or dangerous, and "lit unknown" does not mean dark. '
        "Ward by ward: <code>BENGALURU_WARDS.md</code>.</p>"
        + table(
            [
                "Corporation",
                "Wards",
                "Walkable km",
                "Footpath km",
                "Lit: yes km",
                "Lit unknown",
                "Police",
                "Hospitals",
                "Metro",
            ],
            t,
        ),
        "web/models/citymap/coverage.json",
    ) + card(
        "Street-level incidents and working streetlights in Bengaluru",
        "none",
        "<p>No open street- or ward-level incident data exists; city crime totals are never spread over streets. "
        "BBMP streetlight lists on OpenCity were found but not downloaded: the site asks for a human check.</p>",
    )


STYLE = """
body{font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#191919;background:#fafafa;margin:0}
main{max-width:1100px;margin:0 auto;padding:24px}
h1{font-size:26px;margin:0 0 4px}h2{font-size:20px;margin:36px 0 12px;border-bottom:1px solid #e6e6e6;padding-bottom:6px}
h3{font-size:16px;margin:0}
.card{background:#fff;border:1px solid #e6e6e6;border-radius:10px;padding:16px 18px;margin:12px 0}
.card header{display:flex;gap:12px;align-items:center;justify-content:space-between;margin-bottom:8px;flex-wrap:wrap}
.badge{font-size:12px;font-weight:600;border:1px solid;border-radius:999px;padding:2px 10px;white-space:nowrap}
table{border-collapse:collapse;width:100%;font-size:13px;margin:10px 0;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #eee;vertical-align:top}th{color:#666;font-weight:600}
tr.hl td{background:#f1f6fd}
.note,.src{color:#666;font-size:12.5px;margin:6px 0}.row{display:flex;gap:24px;flex-wrap:wrap}
.legend{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}
nav a{margin-right:14px;color:#1a5aa3}
code{font-size:12px;background:#f4f4f4;padding:1px 4px;border-radius:4px}
@media (prefers-color-scheme: dark){body{background:#121212;color:#eee}.card{background:#1c1c1c;border-color:#333}th{color:#aaa}
th,td{border-color:#2c2c2c}tr.hl td{background:#16263a}code{background:#2a2a2a}svg text{fill:#ddd}.note,.src{color:#aaa}}
"""


def main() -> None:
    legend = "".join(badge(k) for k in KINDS)
    page = f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>VIGILIA results</title><style>{STYLE}</style></head><body><main>
<h1>VIGILIA results</h1><p class="note">Generated by <code>scripts/dashboard.py</code> from the evidence files. Every result carries one kind; kinds are never mixed in one table or chart.</p>
<div class="legend">{legend}</div>
<nav><a href="#o1">Objective 1</a><a href="#o2">Objective 2</a><a href="#voice">Voice</a><a href="#data">Datasets</a><a href="#map">Bengaluru</a></nav>
<h2 id="o1">Objective 1: forecasting</h2>{objective1()}
<h2 id="o2">Objective 2: adaptive intervention</h2>{objective2()}
<h2 id="voice">Voice</h2>{voice()}
<h2 id="data">Datasets</h2>{datasets()}
<h2 id="map">Bengaluru coverage</h2>{coverage()}
</main></body></html>
"""
    (ROOT / "results/dashboard.html").write_text(page, encoding="utf-8")
    print("results/dashboard.html written")


if __name__ == "__main__":
    main()
