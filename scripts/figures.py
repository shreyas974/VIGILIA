"""The graphs in results/figures/, as plain SVG from the saved evidence (no plotting library).

    python3 scripts/figures.py

Reads: results/evidence/2026-12-30/decision_eval.json, docs/results/*.json (historical, opened 2026-11-23),
voice/train/out/log.txt (the fine-tune's log, when it is on this computer). Draws nothing it cannot read.
"""

from __future__ import annotations

import json
import re
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "results/figures"
BLUE, ORANGE = "#257de0", "#f47230"  # categorical slots 1 and 2 (validated default palette)
INK, INK2, GRID, SURFACE = "#191919", "#666666", "#e6e6e6", "#ffffff"
FONT = "font-family='Inter, system-ui, sans-serif'"


class Svg:
    def __init__(self, width: int, height: int, title: str, note: str = "") -> None:
        self.w, self.h, self.parts = width, height, []
        self.text(16, 26, title, size=15, weight=600)
        if note:
            self.text(16, 44, note, size=11, color=INK2)

    def text(self, x, y, words, *, size=12, color=INK, anchor="start", weight=400) -> None:
        self.parts.append(f"<text x='{x:.1f}' y='{y:.1f}' font-size='{size}' fill='{color}' text-anchor='{anchor}' font-weight='{weight}' {FONT}>{escape(str(words))}</text>")

    def line(self, x1, y1, x2, y2, color=GRID, width=1) -> None:
        self.parts.append(f"<line x1='{x1:.1f}' y1='{y1:.1f}' x2='{x2:.1f}' y2='{y2:.1f}' stroke='{color}' stroke-width='{width}'/>")

    def rect(self, x, y, w, h, color, radius=0) -> None:
        self.parts.append(f"<rect x='{x:.1f}' y='{y:.1f}' width='{max(w, 0):.1f}' height='{max(h, 0):.1f}' rx='{radius}' fill='{color}'/>")

    def dot(self, x, y, color, r=5) -> None:
        self.parts.append(f"<circle cx='{x:.1f}' cy='{y:.1f}' r='{r}' fill='{color}' stroke='{SURFACE}' stroke-width='2'/>")

    def path(self, points, color, width=2) -> None:
        d = " ".join(f"{'M' if i == 0 else 'L'}{x:.1f},{y:.1f}" for i, (x, y) in enumerate(points))
        self.parts.append(f"<path d='{d}' fill='none' stroke='{color}' stroke-width='{width}' stroke-linejoin='round'/>")

    def legend(self, x, y, items) -> None:
        for label, color in items:
            self.rect(x, y - 9, 10, 10, color, 2)
            self.text(x + 15, y, label, size=12, color=INK2)
            x += 30 + 7 * len(label)

    def save(self, name: str) -> None:
        OUT.mkdir(parents=True, exist_ok=True)
        body = "\n".join(self.parts)
        (OUT / name).write_text(f"<svg xmlns='http://www.w3.org/2000/svg' width='{self.w}' height='{self.h}' viewBox='0 0 {self.w} {self.h}'>"
                                f"<rect width='100%' height='100%' fill='{SURFACE}'/>\n{body}\n</svg>\n")
        print("wrote", OUT / name)


def bars(name, title, note, rows, series, *, top=1.0, fmt="{:.2f}") -> None:
    """Grouped horizontal bars: rows of (label, [value per series]); all on one 0..top axis."""
    left, width, band = 230, 380, 22 * len(series) + 18
    svg = Svg(left + width + 70, 78 + band * len(rows) + 30, title, note)
    svg.legend(16, 66, [(s, c) for s, c in series])
    y0 = 80
    for k in range(5):
        x = left + width * k / 4
        svg.line(x, y0, x, y0 + band * len(rows))
        svg.text(x, y0 + band * len(rows) + 16, fmt.format(top * k / 4), size=11, color=INK2, anchor="middle")
    for i, (label, values) in enumerate(rows):
        y = y0 + band * i + 9
        svg.text(left - 10, y + 11 * len(series) + 4, label, anchor="end")
        for j, (value, (_, color)) in enumerate(zip(values, series)):
            yy = y + j * 22
            if value is None:
                svg.text(left + 4, yy + 13, "not measured", size=11, color=INK2)
                continue
            svg.rect(left, yy, width * min(value, top) / top, 18, color, 4)
            svg.text(left + width * min(value, top) / top + 6, yy + 13, fmt.format(value), size=11, color=INK)
    svg.save(name)


def confusion(name, title, matrix, labels) -> None:
    cell, left, top = 78, 150, 96
    svg = Svg(left + cell * len(labels) + 30, top + cell * len(labels) + 40, title, "rows: expected · columns: what the system did")
    most = max(max(r) for r in matrix) or 1
    ramp = ["#f1f6fd", "#c6dcf6", "#8ebbee", "#4f94e4", "#257de0", "#1a5aa3"]
    for j, lab in enumerate(labels):
        svg.text(left + cell * j + cell / 2, top - 10, lab, anchor="middle", color=INK2)
    for i, row in enumerate(matrix):
        svg.text(left - 10, top + cell * i + cell / 2 + 4, labels[i], anchor="end", color=INK2)
        for j, n in enumerate(row):
            shade = ramp[round((len(ramp) - 1) * n / most)]
            svg.rect(left + cell * j + 1, top + cell * i + 1, cell - 2, cell - 2, shade, 4)
            svg.text(left + cell * j + cell / 2, top + cell * i + cell / 2 + 6, n, size=18, anchor="middle", color=SURFACE if n / most > 0.5 else INK, weight=600)
    svg.save(name)


def training(name) -> bool:
    log = ROOT / "voice/train/out/log.txt"
    if not log.is_file():
        return False
    text = log.read_text()
    train = [(int(a), float(b)) for a, b in re.findall(r"step (\d+)/\d+ loss ([\d.]+)", text)]
    held = [(int(a), float(b)) for a, b in re.findall(r"saved at step (\d+); held-out loss ([\d.]+)", text)]
    left, width, height, y0 = 60, 520, 260, 70
    svg = Svg(left + width + 40, y0 + height + 50, "Qwen3-1.7B LoRA fine-tune: loss by step (29 Dec 2026)",
              "answer tokens only; y axis from 0 to 0.4, the first point (2.10 at step 10) is off the top")
    svg.legend(16, 62, [("training batch loss", BLUE), ("held-out loss", ORANGE)])
    last, top = max(s for s, _ in train), 0.4
    x = lambda s: left + width * s / last  # noqa: E731
    y = lambda v: y0 + 10 + height * (1 - min(v, top) / top)  # noqa: E731
    for k in range(5):
        svg.line(left, y(top * k / 4), left + width, y(top * k / 4))
        svg.text(left - 8, y(top * k / 4) + 4, f"{top * k / 4:.1f}", size=11, color=INK2, anchor="end")
    for s in (0, 100, 200, 300, 400, last):
        svg.text(x(s), y0 + height + 30, s, size=11, color=INK2, anchor="middle")
    svg.path([(x(s), y(v)) for s, v in train], BLUE)
    for s, v in held:
        svg.dot(x(s), y(v), ORANGE)
    svg.text(x(held[-1][0]) - 6, y(held[-1][1]) - 12, f"held-out {held[-1][1]:.3f}", size=11, anchor="end")
    svg.save(name)
    return True


def main() -> None:
    d = json.loads((ROOT / "results/evidence/2026-12-30/decision_eval.json").read_text())
    old, new = d["old"], d["new"]
    series = [("adaptive (decision.js)", BLUE), ("fixed thresholds + 60 s timer", ORANGE)]
    bars("decision_baseline.svg", "Objective 2: adaptive decision against the fixed baseline",
         f"{new['journeys']} made-up journeys, author-written expectations; controlled scenarios, not real people",
         [("Accuracy", [new["accuracy"], old["accuracy"]]), ("Macro-F1", [new["macroF1"], old["macroF1"]]),
          ("Missed help, rate (lower better)", [new["missedInterventionRate"], old["missedInterventionRate"]]),
          ("Needless help offers (lower better)", [new["unnecessaryEscalationRate"], old["unnecessaryEscalationRate"]])], series)
    bars("false_alarms.svg", "False alarms on the made-up journeys",
         f"{old['simulatedHours']:.1f} simulated hours; lower is better",
         [("Needless questions per hour", [new["unneededQuestionsPerHour"], old["unneededQuestionsPerHour"]]),
          ("Requests sent without a press", [new["sentWithoutPress"], old["sentWithoutPress"]])], series, top=1.0)
    for which, data in (("adaptive", new), ("fixed", old)):
        confusion(f"decision_confusion_{which}.svg", f"Decisions, {which} system", data["confusion"], ["none", "check", "offer"])

    r = ROOT / "docs/results"
    fsd = json.loads((r / "sound_test_fsd50k.json").read_text())["H2"]["auprc"]
    ext = json.loads((r / "extrasensory_test.json").read_text())
    geo = json.loads((r / "route_test_geolife.json").read_text())
    bars("historical_baselines.svg", "Historical confirmatory tests (opened 23 Nov 2026): model against its stronger baseline",
         "not reproducible here: the raw data was deleted; each row names its measure (0 to 1)",
         [("H2 sound, AUPRC", [fsd["expert"], fsd["yamnet"]]),
          ("H3 movement, macro-F1", [ext["H3"]["macro_f1"]["expert"], ext["H3"]["macro_f1"]["rule"]]),
          ("H4a route, AUPRC", [geo["H4a"]["auprc"]["model"], geo["H4a"]["auprc"]["distance"]]),
          ("H4b route, AUPRC", [geo["H4b"]["auprc"]["model"], geo["H4b"]["auprc"]["distance"]]),
          ("H5 fusion vs joint, mean AUPRC", [ext["H5"]["0.0"]["fusion_mean_auprc"], ext["H5"]["0.0"]["joint_mean_auprc"]])],
         [("VIGILIA model", BLUE), ("stronger baseline", ORANGE)])
    if not training("training_loss.svg"):
        print("the fine-tune log is not on this computer: no training graph")


if __name__ == "__main__":
    main()
