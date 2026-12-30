"""Figures for the mini-project report and slides: 10 original diagrams and 6 charts from the evidence files.

    python3 scripts/report_figures.py deliverables/figures

Each figure is written as SVG (editable, e.g. in Inkscape) and PNG. The charts read the evidence files only; nothing
is typed in by hand. Needs matplotlib (the system Python has it); not part of the app.
"""

from __future__ import annotations

import json
import sys
import textwrap
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch

ROOT = Path(__file__).resolve().parents[1]
EV = ROOT / "results" / "evidence" / "2026-12-30"
INK, INK2, LINE = "#1f2328", "#57606a", "#8c959f"
FILL = {"blue": "#dbe9fb", "green": "#dcefe2", "amber": "#fbefd5", "grey": "#eef0f2", "red": "#f9dedc", "violet": "#ece3f7"}
EDGE = {"blue": "#2f6fc0", "green": "#2f7d4a", "amber": "#a86b00", "grey": "#6e7781", "red": "#b3261e", "violet": "#6b3fa0"}
BLUE, GREY = "#2f6fc0", "#b8bec6"
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 10, "svg.fonttype": "none"})


class Diagram:
    def __init__(self, w: float, h: float, title: str) -> None:
        self.fig, self.ax = plt.subplots(figsize=(w, h))
        self.ax.set_xlim(0, w * 10)
        self.ax.set_ylim(0, h * 10)
        self.ax.axis("off")
        self.title = title
        self.boxes: dict[str, tuple[float, float, float, float]] = {}

    def box(self, key: str, x: float, y: float, w: float, h: float, text: str, tone: str = "grey", bold: bool = False, wrap: int | None = None, size: float = 9.5) -> None:
        self.ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.25,rounding_size=1.2", fc=FILL[tone], ec=EDGE[tone], lw=1.2))
        lines = [textwrap.fill(p, wrap or max(8, int(w * 1.22 * 9.5 / size)), break_long_words=False) for p in text.split("\n")]
        self.ax.text(x + w / 2, y + h / 2, "\n".join(lines), ha="center", va="center", fontsize=size, color=INK, fontweight="bold" if bold else "normal", linespacing=1.25)
        self.boxes[key] = (x, y, w, h)

    def group(self, x: float, y: float, w: float, h: float, label: str) -> None:
        self.ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.3,rounding_size=1.5", fc="none", ec=LINE, lw=1, ls=(0, (4, 3))))
        self.ax.text(x + 1, y + h - 1.2, label, ha="left", va="top", fontsize=9, color=INK2, fontweight="bold")

    def _port(self, key: str, side: str) -> tuple[float, float]:
        x, y, w, h = self.boxes[key]
        return {"r": (x + w + 0.3, y + h / 2), "l": (x - 0.3, y + h / 2), "t": (x + w / 2, y + h + 0.3), "b": (x + w / 2, y - 0.3)}[side]

    def arrow(self, a: str, b: str, sa: str = "r", sb: str = "l", label: str = "", rad: float = 0.0, dashed: bool = False) -> None:
        p, q = self._port(a, sa), self._port(b, sb)
        self.ax.add_patch(FancyArrowPatch(p, q, arrowstyle="-|>", mutation_scale=12, color=INK2, lw=1.2, connectionstyle=f"arc3,rad={rad}", ls="--" if dashed else "-"))
        if label:
            self.ax.text((p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + 0.9, label, ha="center", va="bottom", fontsize=8, color=INK2, bbox={"fc": "white", "ec": "none", "pad": 0.5})

    def actor(self, key: str, x: float, y: float, name: str) -> None:
        a = self.ax
        a.add_patch(plt.Circle((x, y + 5.2), 1.1, fc="white", ec=INK, lw=1.2))
        a.plot([x, x], [y + 4.1, y + 1.8], color=INK, lw=1.2)
        a.plot([x - 1.6, x + 1.6], [y + 3.4, y + 3.4], color=INK, lw=1.2)
        a.plot([x, x - 1.3], [y + 1.8, y], color=INK, lw=1.2)
        a.plot([x, x + 1.3], [y + 1.8, y], color=INK, lw=1.2)
        a.text(x, y - 1.2, name, ha="center", va="top", fontsize=9, color=INK)
        self.boxes[key] = (x - 1.6, y, 3.2, 6.4)

    def save(self, out: Path, name: str) -> None:
        self.fig.tight_layout(pad=0.3)
        for ext in ("svg", "png"):
            self.fig.savefig(out / f"{name}.{ext}", dpi=200, bbox_inches="tight", facecolor="white")
        plt.close(self.fig)


def architecture(out: Path) -> None:
    d = Diagram(11, 6.4, "System architecture")
    d.group(1, 30, 37, 32, "Phone browser (all on the device)")
    d.box("mic", 3, 50, 9, 6, "Microphone", "grey")
    d.box("imu", 3, 41, 9, 6, "Motion sensors", "grey")
    d.box("gps", 3, 32, 9, 6, "GPS", "grey")
    d.box("snd", 15, 50, 10, 6, "Sound expert\n(YAMNet + head)", "blue")
    d.box("mov", 15, 41, 10, 6, "Movement expert", "blue")
    d.box("rte", 15, 32, 10, 6, "Route expert", "blue")
    d.box("fuse", 28, 38, 9, 18, "Temporal fusion: concern level with persistence", "blue", size=9)
    for a, b in (("mic", "snd"), ("imu", "mov"), ("gps", "rte")):
        d.arrow(a, b)
    for a in ("snd", "mov", "rte"):
        d.arrow(a, "fuse")
    d.group(41, 30, 26, 32, "Decision (fixed rules)")
    d.box("dec", 43, 45, 21, 9, "Response-aware decision engine:\nlevel 0 to 4 from evidence, persistence and the person's answers", "green")
    d.box("hum", 43, 33, 21, 8, "Human confirmation before anything is sent; 112 and \"I need help\" always available", "red")
    d.arrow("fuse", "dec")
    d.arrow("dec", "hum", "b", "t")
    d.group(70, 30, 38, 32, "Supporting services")
    d.box("voice", 72, 47, 16, 11, "Local voice service (127.0.0.1): Whisper, vasista22, Qwen3-4B, Kokoro", "violet")
    d.box("map", 90, 47, 16, 11, "Bengaluru 3D map: OpenStreetMap, 369 GBA wards", "amber")
    d.box("fb", 72, 33, 16, 10, "Firebase: accounts, trusted contacts, help requests", "grey")
    d.box("ctx", 90, 33, 16, 10, "Weather and time of day (context)", "amber")
    d.arrow("dec", "voice", "r", "l", "talks only")
    d.arrow("hum", "fb", "r", "l")
    d.ax.text(67.5, 26.5, "after a press", ha="center", fontsize=8, color=INK2)
    d.box("user", 30, 12, 22, 9, "The person walking: answers check-ins, presses for help", "green", bold=True)
    d.box("contact", 62, 12, 22, 9, "Trusted contacts (accepted invitations only)", "grey")
    d.arrow("user", "hum", "t", "b", rad=-0.15)
    d.arrow("fb", "contact", "b", "t")
    d.save(out, "fig01_system_architecture")


def dataflow(out: Path) -> None:
    d = Diagram(11, 4.6, "Data flow")
    d.box("u", 1, 18, 11, 9, "Person (external)", "green", bold=True)
    d.box("p1", 17, 30, 15, 9, "1. Read sensors (sound, motion, GPS)", "blue")
    d.box("p2", 37, 30, 15, 9, "2. Extract features per window", "blue")
    d.box("p3", 57, 30, 15, 9, "3. Forecast concern with uncertainty", "blue")
    d.box("p4", 77, 30, 15, 9, "4. Choose an intervention level", "green")
    d.box("p5", 77, 6, 15, 9, "5. Check in; wait for the answer", "green")
    d.box("p6", 97, 18, 12, 9, "6. Send help request", "red")
    d.box("s1", 37, 6, 15, 7, "D1 Journey log (on the device)", "grey")
    d.box("s2", 97, 4, 12, 7, "D2 Contacts (Firestore)", "grey")
    d.arrow("u", "p1", "t", "l", "signals")
    for a, b in (("p1", "p2"), ("p2", "p3"), ("p3", "p4")):
        d.arrow(a, b)
    d.arrow("p4", "p5", "b", "t")
    d.arrow("p5", "u", "l", "r", "question")
    d.arrow("u", "p5", "b", "l", "answer", rad=0.25)
    d.arrow("p5", "p6", "r", "b", "press + confirm")
    d.arrow("p3", "s1", "b", "r", dashed=True)
    d.arrow("s2", "p6", "t", "b")
    d.save(out, "fig02_data_flow")


def usecase(out: Path) -> None:
    d = Diagram(10, 6, "Use cases")
    d.actor("walker", 6, 30, "Person walking")
    d.actor("contact", 92, 40, "Trusted contact")
    d.actor("research", 92, 14, "Researcher")
    d.actor("annot", 6, 6, "Annotator")
    d.group(18, 2, 64, 56, "VIGILIA")
    cases = [
        ("u1", 22, 47, "Start and end a journey"), ("u2", 22, 39, "Answer a check-in (English / Kannada)"), ("u3", 22, 31, "Ask for help or call 112"),
        ("u4", 22, 23, "Talk to the voice assistant"), ("u5", 52, 47, "Receive a help request"), ("u6", 52, 39, "Invite and accept contacts"),
        ("u7", 52, 23, "Run a Research Mode session"), ("u8", 52, 15, "Review, export, withdraw data"), ("u9", 22, 7, "Mark onsets blind"),
    ]
    for k, x, y, t in cases:
        d.box(k, x, y, 26, 5.5, t, "blue" if k in ("u1", "u2", "u3", "u4") else "grey", size=9)
    for k in ("u1", "u2", "u3", "u4"):
        d.arrow("walker", k, "r", "l")
    for k in ("u5", "u6"):
        d.arrow("contact", k, "l", "r")
    for k in ("u7", "u8"):
        d.arrow("research", k, "l", "r")
    d.arrow("annot", "u9", "r", "l")
    d.save(out, "fig03_use_case")


def activity(out: Path) -> None:
    d = Diagram(8.5, 8.5, "Activity")
    d.box("s", 30, 78, 25, 5, "Press Start journey", "green", bold=True)
    d.box("m", 30, 68, 25, 6, "Monitor sound, movement and route", "blue")
    d.box("q", 30, 57, 25, 7, "Signs persist and evidence is strong enough?", "amber")
    d.box("c", 30, 46, 25, 6, "Discreet check-in (level 2)", "green")
    d.box("a", 30, 35, 25, 7, "Answer within the time?", "amber")
    d.box("fine", 2, 35, 20, 7, "\"I am fine\": back to monitoring", "grey")
    d.box("o", 30, 24, 25, 6, "Offer trusted-contact help (level 3)", "green")
    d.box("conf", 30, 13, 25, 7, "Person confirms? (level 4 needs a press)", "amber")
    d.box("send", 30, 2, 25, 6, "Send help request to accepted contacts", "red")
    d.box("none", 62, 13, 22, 7, "Nothing is sent; stay available", "grey")
    d.box("end", 62, 68, 22, 6, "Press End journey", "green")
    for a, b in (("s", "m"), ("m", "q"), ("q", "c"), ("c", "a"), ("o", "conf"), ("conf", "send")):
        d.arrow(a, b, "b", "t")
    d.arrow("q", "m", "r", "r", "no", rad=0.6)
    d.arrow("a", "fine", "l", "r", "fine")
    d.arrow("fine", "m", "t", "l", rad=-0.3)
    d.arrow("a", "o", "b", "t", "help / unsure / no answer")
    d.arrow("conf", "none", "r", "l", "no / cancel")
    d.arrow("m", "end", "r", "l", "any time")
    d.save(out, "fig04_activity")


def sequence(out: Path) -> None:
    fig, ax = plt.subplots(figsize=(10, 5.6))
    ax.set_xlim(0, 100)
    ax.set_ylim(0, 56)
    ax.axis("off")
    lanes = [("Person", 8), ("Phone app", 30), ("Decision engine", 52), ("Voice service", 72), ("Contact", 92)]
    for name, x in lanes:
        ax.add_patch(FancyBboxPatch((x - 8, 50), 16, 4.5, boxstyle="round,pad=0.2", fc=FILL["blue"], ec=EDGE["blue"]))
        ax.text(x, 52.2, name, ha="center", va="center", fontsize=9.5, color=INK, fontweight="bold")
        ax.plot([x, x], [2, 49.5], color=LINE, lw=1, ls=(0, (4, 3)))
    msgs = [
        (8, 30, 46, "Start journey (press)"), (30, 52, 42, "concern level every 5 s"), (52, 30, 38, "level 2: check in"),
        (30, 72, 34, "say the question (optional)"), (30, 8, 30, "\"Are you all right?\""), (8, 30, 26, "\"I need help\" (speech or press)"),
        (30, 52, 22, "answer: help"), (52, 30, 18, "level 3: offer contacts"), (8, 30, 14, "Confirm (press)"), (30, 92, 10, "help request (only after the press)"),
        (92, 30, 6, "\"I am coming\" status"),
    ]
    for a, b, y, text in msgs:
        ax.add_patch(FancyArrowPatch((a, y), (b, y), arrowstyle="-|>", mutation_scale=11, color=INK2, lw=1.1))
        ax.text((a + b) / 2, y + 0.6, text, ha="center", va="bottom", fontsize=8.3, color=INK)
    fig.tight_layout(pad=0.3)
    for ext in ("svg", "png"):
        fig.savefig(out / f"fig05_sequence.{ext}", dpi=200, bbox_inches="tight", facecolor="white")
    plt.close(fig)


def fusion(out: Path) -> None:
    d = Diagram(11, 4.6, "Fusion pipeline")
    rows = [("snd", "Sound: level, background, sudden change, sound-model score", "blue"), ("mov", "Movement: acceleration size and spread, turning, cadence", "blue"),
            ("rte", "Route: speed, distance from usual route, stops, turns, GPS accuracy", "blue"), ("env", "Context: time of day, weekday, ward-level map facts", "amber")]
    for i, (k, t, tone) in enumerate(rows):
        d.box(k, 1, 35 - i * 10, 22, 7.5, t, tone, size=8.5)
    d.box("grid", 28, 12, 15, 26, "1-second grid with a mask per sensor (missing is not zero)", "grey")
    d.box("win", 48, 12, 15, 26, "Past-only windows: 10 / 20 / 30 / 60 s, stride 1 s", "grey")
    d.box("mdl", 68, 22, 16, 16, "Model: logistic, LightGBM, GRU or TCN (trained only on real synchronised journeys)", "green", size=8.5)
    d.box("cal", 68, 6, 16, 12, "Calibrated probability of an onset within 5 / 10 / 15 / 30 s", "green", size=8.5)
    d.box("out", 89, 12, 20, 20, "Concern + uncertainty + persistence to the decision engine", "violet")
    for k in ("snd", "mov", "rte", "env"):
        d.arrow(k, "grid")
    d.arrow("grid", "win")
    d.arrow("win", "mdl")
    d.arrow("mdl", "cal", "b", "t")
    d.arrow("cal", "out")
    d.save(out, "fig06_fusion_pipeline")


def intervention(out: Path) -> None:
    d = Diagram(10, 6.2, "Intervention levels")
    levels = [("l0", "Level 0: passive observation", "grey"), ("l1", "Level 1: preventive guidance", "blue"), ("l2", "Level 2: discreet check-in", "green"),
              ("l3", "Level 3: offer trusted-contact help", "amber"), ("l4", "Level 4: emergency options, explicit confirmation needed", "red")]
    for i, (k, t, tone) in enumerate(levels):
        d.box(k, 4, 52 - i * 12, 34, 7, t, tone, bold=True, size=9.5)
    for i in range(4):
        d.arrow(levels[i][0], levels[i + 1][0], "b", "t")
    notes = [("n0", "No signs, or weak evidence"), ("n1", "Mild signs that persist: a hint, no question"), ("n2", "Signs persist with enough evidence; one question, then wait"),
             ("n3", "The person asks, is unsure, or does not answer while signs persist"), ("n4", "Shown only on the person's own request; sending needs a press and a confirmation")]
    for i, (k, t) in enumerate(notes):
        d.box(k, 46, 52 - i * 12, 46, 7, t, "grey", size=9)
        d.arrow(levels[i][0], k)
    d.ax.text(50, 0.5, "Silence is recorded as silence: never as consent, never as proof of danger. A model never skips the confirmation.", ha="center", fontsize=8.5, color=INK2)
    d.save(out, "fig07_intervention_flow")


def voice(out: Path) -> None:
    d = Diagram(11, 4.8, "Voice")
    d.box("mic", 1, 20, 10, 8, "Microphone (push to talk)", "grey")
    d.box("tiny", 16, 34, 18, 7, "tiny.en: live partial words", "blue")
    d.box("small", 16, 22, 18, 7, "small.en: final English text", "blue")
    d.box("kn", 16, 10, 18, 7, "vasista22 Whisper: Kannada (experimental)", "blue")
    d.box("rules", 40, 22, 20, 12, "Fixed rules: intent, negation and cancel checks; a press for Kannada answers", "green", size=8.5)
    d.box("qwen", 66, 22, 18, 12, "Qwen3-4B (Ollama): talks only, streamed sentences", "violet")
    d.box("tts", 90, 22, 19, 12, "Kokoro (English), espeak-ng / MMS (Kannada)", "amber")
    d.box("note", 40, 4, 44, 8, "Runs on 127.0.0.1; no sound stored; interruptible; the model never changes a level, sends or calls", "grey", size=8.5)
    for k in ("tiny", "small", "kn"):
        d.arrow("mic", k)
    d.arrow("small", "rules")
    d.arrow("kn", "rules", "r", "b", rad=0.2)
    d.arrow("rules", "qwen")
    d.arrow("qwen", "tts")
    d.save(out, "fig08_voice_architecture")


def collection(out: Path) -> None:
    d = Diagram(11, 4.6, "Collection")
    steps = [("a", "Information and consent"), ("b", "Anonymous code"), ("c", "Sensor checks and GPS quality"), ("d", "Plan: area, activities, scenario"),
             ("e", "Record with marks and study check-ins"), ("f", "Questionnaire")]
    for i, (k, t) in enumerate(steps):
        d.box(k, 1 + i * 18, 32, 15, 9, t, "green" if i < 2 else "blue", size=9)
        if i:
            d.arrow(steps[i - 1][0], k)
    later = [("g", "Researcher review: accept or exclude"), ("h", "Export by cable (no positions, no audio)"), ("i", "Importer: checks, withdrawals, duplicates"),
             ("j", "Parquet dataset, manifest, coverage"), ("k", "Blind onset and decision labels by two annotators"), ("l", "Participant-grouped splits")]
    for i, (k, t) in enumerate(later):
        d.box(k, 91 - i * 18, 8, 15, 9, t, "amber" if i < 2 else "grey", size=9)
        if i:
            d.arrow(later[i - 1][0], k, "l", "r")
    d.arrow("f", "g", "b", "t")
    d.save(out, "fig09_collection_workflow")


def training(out: Path) -> None:
    d = Diagram(11, 4.4, "Training")
    d.box("ds", 1, 16, 14, 12, "Dataset of real journeys (Parquet)", "grey")
    d.box("sp", 19, 16, 14, 12, "Split by participant: train 60 %, validation 15 %, calibration 10 %, test 15 %", "grey", size=8.5)
    d.box("cv", 37, 26, 16, 10, "Grouped cross-validation on train; preprocessing fitted on train only", "blue", size=8.5)
    d.box("hp", 37, 8, 16, 10, "Search: learning rate, dropout, depth; early stopping", "blue", size=8.5)
    d.box("val", 57, 16, 14, 12, "Validation: choose horizon and threshold", "green")
    d.box("cal", 75, 16, 14, 12, "Calibration group: probability calibration", "green")
    d.box("test", 93, 16, 16, 12, "Test group opened once: F1, AUPRC, lead time, false alarms/h, Brier, ECE, 95 % CI", "red", size=8.5)
    d.arrow("ds", "sp")
    d.arrow("sp", "cv")
    d.arrow("sp", "hp")
    d.arrow("cv", "val")
    d.arrow("hp", "val")
    d.arrow("val", "cal")
    d.arrow("cal", "test")
    d.save(out, "fig10_training_pipeline")


def bar_chart(out: Path, name: str, title: str, items: list[tuple[str, float]], best: str, xlabel: str, fmt: str = "{:.3f}", xmax: float | None = None, note: str = "") -> None:
    fig, ax = plt.subplots(figsize=(7.2, 0.55 * len(items) + 1.4))
    names = [n for n, _ in items][::-1]
    values = [v for _, v in items][::-1]
    bars = ax.barh(names, values, color=[BLUE if n == best else GREY for n in names], height=0.6)
    top = xmax or max(values) * 1.18
    ax.set_xlim(0, top)
    for b, v in zip(bars, values, strict=True):
        ax.text(b.get_width() + top * 0.01, b.get_y() + b.get_height() / 2, fmt.format(v), va="center", fontsize=9.5, color=INK)
    ax.set_xlabel(xlabel, color=INK2)
    ax.set_title(title, loc="left", fontsize=11, color=INK)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    ax.spines["left"].set_color(LINE)
    ax.spines["bottom"].set_color(LINE)
    ax.tick_params(colors=INK2)
    ax.grid(axis="x", color="#e6e6e6", lw=0.8)
    ax.set_axisbelow(True)
    if note:
        fig.text(0.01, 0.01, note, fontsize=8, color=INK2, ha="left", va="bottom")
    fig.tight_layout(rect=(0, 0.05 if note else 0, 1, 1))
    for ext in ("svg", "png"):
        fig.savefig(out / f"{name}.{ext}", dpi=200, facecolor="white")
    plt.close(fig)


def charts(out: Path) -> dict:
    data = {}
    d = json.loads((EV / "decision_eval.json").read_text())
    names = {"threshold": "Fixed threshold", "old": "Adaptive (old)", "new": "Adaptive (new)", "response": "Response-aware (in the app)"}
    held = [(names[k], d["systems"]["heldOut"][k]["macroF1"]) for k in ("threshold", "old", "new", "response")]
    bar_chart(out, "chart01_objective2_heldout", "Objective 2: macro-F1 on 31 held-out scripted journeys", held, names["response"], "macro-F1", xmax=1.0,
              note="Simulated: made-up journeys scored against the author's written expectations; not real people.")
    data["objective2"] = held
    h = json.loads((EV / "har_compare.json").read_text())
    hn = {"logistic": "Logistic (in the app)", "cnn": "1D CNN", "cnn_lstm": "CNN-LSTM", "tcn": "TCN"}
    har = [(hn[k], v["macro_f1"]) for k, v in h["models"].items()]
    bar_chart(out, "chart02_movement_wisdm", "Movement (still / walking / running), WISDM, 5 folds by person", har, hn["logistic"], "macro-F1", xmax=1.0,
              note="Reproduced on this laptop; 51 people, 8,921 windows; describes the current activity, not a forecast.")
    data["movement"] = har
    r = json.loads((EV / "route_compare.json").read_text())["validation"]["departs_5min"]
    rn = {"distance": "Distance rule (in the app)", "iforest": "Isolation Forest", "sequence": "Sequence model"}
    route = [(rn[k], v) for k, v in r["auprc"].items()]
    bar_chart(out, "chart03_route_geolife", "Route: leaving the usual corridor within 5 min (GeoLife validation people)", route, rn["distance"], "AUPRC",
              xmax=0.4, note=f"Reproduced; {r['rows']} rows, {r['positives']} positives (base rate {r['base_rate']:.2f}); Beijing data, not Bengaluru.")
    data["route"] = route
    before = json.loads((EV / "voice_latency.json").read_text())["ms"]
    after = json.loads((EV / "voice_latency_after.json").read_text())["ms"]
    steps = [("partial", "First partial words"), ("final", "Final text"), ("typed", "First sound, typed"), ("spoken", "First sound, spoken"), ("cold", "First sound, model unloaded")]
    fig, ax = plt.subplots(figsize=(7.2, 3.8))
    ys = list(range(len(steps)))[::-1]
    for y, (k, _name) in zip(ys, steps, strict=True):
        b, a = before[k]["p95"], after[k]["p95"]
        ax.barh(y + 0.18, b, height=0.34, color=GREY)
        ax.barh(y - 0.18, a, height=0.34, color=BLUE)
        ax.text(b + 150, y + 0.18, f"{b:.0f}", va="center", fontsize=8.5, color=INK)
        ax.text(a + 150, y - 0.18, f"{a:.0f}", va="center", fontsize=8.5, color=INK)
    ax.set_yticks(ys, [n for _, n in steps])
    ax.set_xlabel("p95 latency, ms (lower is better)", color=INK2)
    ax.set_title("Voice speed before and after the 30 Dec changes", loc="left", fontsize=11, color=INK)
    ax.barh([], [], color=GREY, label="before")
    ax.barh([], [], color=BLUE, label="after")
    ax.legend(frameon=False, loc="lower right")
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    ax.grid(axis="x", color="#e6e6e6", lw=0.8)
    ax.set_axisbelow(True)
    fig.text(0.01, 0.01, "Simulated speech (computer voices sent in real time); timings are real, on this laptop.", fontsize=8, color=INK2)
    fig.tight_layout(rect=(0, 0.05, 1, 1))
    for ext in ("svg", "png"):
        fig.savefig(out / f"chart04_voice_latency.{ext}", dpi=200, facecolor="white")
    plt.close(fig)
    data["latency"] = [(n, before[k]["p95"], after[k]["p95"]) for k, n in steps]
    k = json.loads((EV / "kannada_asr.json").read_text())
    kn = [(m.replace(" (multilingual)", "").replace("whisper-", ""), v["cer"]) for m, v in k["models"].items()]
    best = min(kn, key=lambda x: x[1])[0]
    bar_chart(out, "chart05_kannada_asr", f"Kannada speech recognition, FLEURS test ({k['clips']} clips)", kn, best, "character error rate (lower is better)", xmax=1.1,
              note="Reproduced; real read speech by Kannada speakers (CC-BY-4.0).")
    data["kannada_asr"] = kn
    t = json.loads((EV / "kannada_tts.json").read_text())
    tts = [(m.split(" (")[0], v["judge_cer"]) for m, v in t["voices"].items()]
    bar_chart(out, "chart06_kannada_tts", f"Kannada voices judged by the recogniser ({t['sentences']} app sentences)", tts, min(tts, key=lambda x: x[1])[0],
              "character error of the recogniser on each voice (lower is better)", xmax=1.0, note="Simulated listener: a machine judge, not people.")
    data["kannada_tts"] = tts
    return data


def main() -> None:
    out = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "deliverables" / "figures")
    out.mkdir(parents=True, exist_ok=True)
    for f in (architecture, dataflow, usecase, activity, sequence, fusion, intervention, voice, collection, training):
        f(out)
    data = charts(out)
    (out / "chart_data.json").write_text(json.dumps(data, indent=1))
    print("figures written to", out)


if __name__ == "__main__":
    main()
