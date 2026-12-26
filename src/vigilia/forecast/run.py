"""Fit, check and freeze the early forecast (v2, exploratory).

``develop`` fits the movement model and the forecast on one half of the people, places and clips,
sets every threshold there, and reports on the other half. It writes

- ``docs/models/forecast_v2.json``: the card with every number and assumption,
- ``web/models/forecast_v2.json``: what the browser needs,
- ``tests/reference_cases/forecast.json.gz``: cases the browser port must reproduce.

Usage::

    python -m vigilia.forecast.run develop
"""

from __future__ import annotations

import argparse
import datetime as dt
import gzip
import json
import os
from collections.abc import Sequence
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict, replace
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt

from vigilia.data.paths import data_root, repo_root
from vigilia.engine.types import Config, Costs
from vigilia.forecast import asking, model, movement, surroundings, walks
from vigilia.replay.simulate import STEP_S

Array = npt.NDArray[np.float64]

CARD = Path("docs/models/forecast_v2.json")
WEB = Path("docs/models/forecast_v2_browser.json")  # web/scripts/build.mjs copies it
CASES = Path("tests/reference_cases/forecast.json.gz")
BUDGET_PER_HOUR = 0.67  # discreet questions per hour, protocol v1, section 7
CHANCES = (0.0, 0.25, 0.5, 0.75, 1.0)
FIT_CHANCE = 0.5
RIDGE = 1e-5
SIZES = {"fit": 600, "everyday": 1000, "staged": 500}
FULL = model.SENSOR_SETS[-1]


def engine_config(repo: Path) -> Config:
    """The frozen engine v1 settings."""
    card = json.loads((repo / "docs/models/engine_v1.json").read_text(encoding="utf-8"))["config"]
    costs = card["costs"]
    return replace(
        Config(),
        costs=Costs(tuple(costs["concern"]), tuple(costs["no_concern"]), costs["delay_per_s"]),
        cusum_threshold=card["cusum_threshold"],
    )


def fit_movement(
    root: Path, repo: Path
) -> tuple[movement.MovementModel, dict[str, Any], dict[str, list[str]]]:
    """Fit on three of the five WISDM person folds, check on the other two."""
    folds = json.loads((repo / "configs/splits/wisdm_2019.json").read_text(encoding="utf-8"))[
        "folds"
    ]
    people = {
        "fit": [p for fold in folds[:3] for p in fold["test"]],
        "check": [p for fold in folds[3:] for p in fold["test"]],
    }
    found = {
        p: movement.windows(movement.load_person(root, p)) for ps in people.values() for p in ps
    }

    def table(names: Sequence[str]) -> tuple[Array, npt.NDArray[np.int64]]:
        x, y = [], []
        for person in names:
            for activity, kind in movement.ACTIVITY_CLASS.items():
                block = found[person].get(activity)
                if block is not None and len(block):
                    x.append(movement.features(block))
                    y.append(np.full(len(block), kind))
        return np.concatenate(x), np.concatenate(y)

    fitted = movement.MovementModel.fit(*table(people["fit"]))
    x, y = table(people["check"])
    guess = fitted.probabilities(x).argmax(axis=1)
    confusion = np.zeros((3, 3), dtype=int)
    np.add.at(confusion, (y, guess), 1)
    hits = confusion.diagonal()
    f1 = 2 * hits / (confusion.sum(axis=0) + confusion.sum(axis=1))
    others = [
        movement.features(block)
        for person in people["check"]
        for activity, block in found[person].items()
        if activity not in movement.ACTIVITY_CLASS and len(block)
    ]
    wrong = fitted.probabilities(np.concatenate(others)).argmax(axis=1) == 2
    report = {
        "people": {k: len(v) for k, v in people.items()},
        "windows_checked": int(y.size),
        "confusion_rows_truth": confusion.tolist(),
        "recall": dict(zip(movement.CLASSES, (hits / confusion.sum(axis=1)).tolist(), strict=True)),
        "macro_f1": float(f1.mean()),
        "called_running_in_13_other_activities": float(wrong.mean()),
    }
    return fitted, report, people


def fit_forecast(
    pool: walks.Pools, dark_ratio: float, seed: int, *, fast_only: bool = False
) -> model.ForecastModel:
    """Weights and hidden spreads from staged walks of one half."""
    rng = np.random.default_rng(seed)
    chosen = [walks.everyday(pool, rng) for _ in range(SIZES["fit"])]
    chosen += [walks.escalation(pool, rng, FIT_CHANCE) for _ in range(SIZES["fit"])]
    x = np.concatenate([model.memories(model.inputs(w)) for w in chosen])
    if fast_only:  # the version without a longer memory
        x = x * np.tile([1.0, 0.0, 0.0], len(model.INPUTS))
    rows = []
    hidden: dict[str, list[float]] = {s: [] for s in model.SIGNALS}
    for horizon in model.HORIZONS_S:
        ys, uses = zip(*[model.labels(w, horizon) for w in chosen], strict=True)
        y, used = np.concatenate(ys), np.concatenate(uses)
        weights = model.fit_weights(x[used], y[used], np.ones(int(used.sum())), RIDGE)[:-1]
        weights = np.where(weights < 1e-6, 0.0, weights)
        rows.append(tuple(weights.tolist()))
        for signal in model.SIGNALS:
            share = x[used][y[used] == 1] @ (weights * (signal == model.OWNER))
            hidden[signal].append(float(np.sqrt(np.mean(share**2))))
    return model.ForecastModel(tuple(rows), {k: tuple(v) for k, v in hidden.items()}, dark_ratio)


def tune(days: Sequence[walks.Walk], rule: asking.Rule) -> asking.Rule:
    """The lowest threshold that keeps everyday questions within the budget."""
    low, high = 0.0, 8.0
    for _ in range(9):
        middle = (low + high) / 2
        if asking.questions_per_hour(days, replace(rule, threshold=middle), 1) > BUDGET_PER_HOUR:
            low = middle
        else:
            high = middle
    return replace(rule, threshold=round(high, 4))


def _wilson(hits: int, n: int) -> list[float]:
    p, z = hits / n, 1.96
    middle = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * np.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return [round(float(middle - half), 4), round(float(middle + half), 4)]


def timeliness(staged: Sequence[walks.Walk], rule: asking.Rule) -> dict[str, Any]:
    """Share asked between the first sign and the critical moment, soon after it, or not at all."""
    rng = np.random.default_rng(2)
    leads: list[float] = []
    soon = 0
    for w in staged:
        if w.critical is None:
            continue
        first = w.critical if w.first_sign is None else w.first_sign
        steps = asking.replay(w, rule, rng).steps
        ahead = [k for k in steps if first <= k < w.critical]
        if ahead:
            leads.append((w.critical - ahead[0]) * STEP_S)
        elif any(w.critical <= k <= w.critical + 12 for k in steps):
            soon += 1
    n = len(staged)
    return {
        "walks": n,
        "asked_before": round(len(leads) / n, 4),
        "asked_before_95": _wilson(len(leads), n),
        "asked_within_60_s_after": round(soon / n, 4),
        "not_asked": round(1 - (len(leads) + soon) / n, 4),
        "median_lead_s": float(np.median(leads)) if leads else None,
    }


def _staged(pool: walks.Pools, chance: float, count: int) -> list[walks.Walk]:
    rng = np.random.default_rng(78)
    return [walks.escalation(pool, rng, chance) for _ in range(count)]


def _days(pool: walks.Pools, seed: int, count: int) -> list[walks.Walk]:
    rng = np.random.default_rng(seed)
    return [walks.everyday(pool, rng) for _ in range(count)]


def _judge(
    job: tuple[str, walks.Pools, walks.Pools, asking.Rule, tuple[float, ...]],
) -> tuple[str, dict[str, Any], asking.Rule]:
    """Tune one rule on the first pool's walks and report it on the second's."""
    name, first, second, rule, chances = job
    if rule.model is not None:
        rule = tune(_days(first, 5, SIZES["fit"]), rule)
    report = {
        "signals": model.set_name(rule.available),
        "threshold": None if rule.model is None else rule.threshold,
        "questions_per_hour_fit": asking.questions_per_hour(_days(first, 5, SIZES["fit"]), rule, 1),
        "questions_per_hour_check": asking.questions_per_hour(
            _days(second, 77, SIZES["everyday"]), rule, 3
        ),
        "staged": {str(c): timeliness(_staged(second, c, SIZES["staged"]), rule) for c in chances},
    }
    return name, report, rule


def _by_sign(pool: walks.Pools, rule: asking.Rule) -> dict[str, dict[str, Any]]:
    """Walks that had exactly one sign: which signs the question comes in time for."""
    single: dict[str, list[walks.Walk]] = {}
    for w in _staged(pool, 0.4, 2500):
        if len(w.signs) == 1:
            single.setdefault(w.signs[0], []).append(w)
    return {sign: timeliness(ws, rule) for sign, ws in sorted(single.items())}


def _separation(pool: walks.Pools, fitted: model.ForecastModel) -> dict[str, float]:
    """Area under the ROC curve: the last five minutes before the critical moment against
    everyday minutes, at the assumed chance of each sign the model was fitted with."""
    from sklearn.metrics import roc_auc_score

    def score(w: walks.Walk, signals: tuple[str, ...]) -> Array:
        return fitted.scores(model.memories(model.inputs(w)), signals)[:, model.ASK_HORIZON]

    days, staged = _days(pool, 90, 400), _staged(pool, FIT_CHANCE, 400)
    out = {}
    for signals in (("sound",), FULL):
        before = [
            score(w, signals)[max(w.critical - 60, 0) : w.critical] for w in staged if w.critical
        ]
        calm = [score(w, signals) for w in days]
        y = np.r_[np.ones(sum(map(len, before))), np.zeros(sum(map(len, calm)))]
        out[model.set_name(signals)] = float(roc_auc_score(y, np.concatenate([*before, *calm])))
    return out


def reference_cases(fitted: model.ForecastModel, moves: movement.MovementModel) -> dict[str, Any]:
    """Made-up inputs and the answers the browser port must give (no recording is in the file)."""
    rng = np.random.default_rng(11)
    t = np.arange(movement.WINDOW) / movement.RATE_HZ
    windows = [np.ones(movement.WINDOW) + rng.normal(0, 0.002, movement.WINDOW)]
    for steps_hz, swing in (
        (1.6, 0.2),
        (1.9, 0.35),
        (2.2, 0.6),
        (2.6, 1.1),
        (2.9, 1.6),
        (4.5, 0.5),
    ):
        for _ in range(3):
            turn = 2 * np.pi * (steps_hz * t + rng.random())
            wave = swing * np.sin(turn) + 0.4 * swing * np.sin(2 * turn + rng.random())
            windows.append(np.abs(1 + wave + rng.normal(0, 0.05, movement.WINDOW)))
    g = np.round(np.array(windows), 6)
    x = movement.features(g)
    cases = []
    for i in range(8):
        n = walks.STEPS
        sound = np.where(rng.random(n) < 0.04, rng.uniform(0.5, 6, n), rng.normal(-1, 0.5, n))
        running = np.where(rng.random(n) < 0.06, rng.uniform(0.5, 1, n), rng.uniform(0, 0.1, n))
        speed = np.abs(rng.normal(1.2, 0.5, n))
        speed[60 + 10 * i : 90 + 10 * i], speed[200:230] = 0.1, 9.0
        route = np.where(np.arange(n) % 6 == 0, rng.normal(0, 1, n), 0.0)
        sound, running, speed, route = (np.round(v, 6) for v in (sound, running, speed, route))
        w = walks.Walk("made up", sound, running, speed, route, dark=bool(i % 2))
        signals = model.SENSOR_SETS[i % len(model.SENSOR_SETS)]
        cases.append(
            {
                "available": list(signals),
                "dark": w.dark,
                **{k: getattr(w, k).tolist() for k in ("sound", "running", "speed", "route")},
                "scores": fitted.scores(
                    model.memories(model.inputs(w)), signals, dark=w.dark
                ).tolist(),
                "half_width": fitted.half_width(signals).tolist(),
            }
        )
    return {
        "movement": {
            "windows": g.tolist(),
            "features": x.tolist(),
            "probabilities": moves.probabilities(x).tolist(),
        },
        "walks": cases,
    }


def write_cases(repo: Path, cases: dict[str, Any]) -> None:
    with gzip.GzipFile(repo / CASES, "wb", mtime=0) as handle:
        handle.write(json.dumps(cases, separators=(",", ":")).encode())


def develop(root: Path, repo: Path) -> dict[str, Any]:
    """Fit on one half, report on the other, write the card, the web model and the cases."""
    config = engine_config(repo)
    moves, movement_report, people = fit_movement(root, repo)
    print("movement", round(movement_report["macro_f1"], 3), flush=True)
    os.environ["OPENBLAS_NUM_THREADS"] = "2"  # the workers start with this; they share the cores
    with ProcessPoolExecutor(3) as pool_of_workers:
        around = pool_of_workers.submit(surroundings.measure, root, repo)
        halves = {
            half: pool_of_workers.submit(walks.pools, root, repo, half, moves, people[half])
            for half in walks.HALVES
        }
        fit, check = halves["fit"].result(), halves["check"].result()
        surrounding = around.result()
    dark_ratio = round(surrounding["street_robbery"]["dark"]["ratio"], 3)
    print("pools", flush=True)
    fitted = fit_forecast(fit, dark_ratio, 5)
    quick = fit_forecast(fit, dark_ratio, 5, fast_only=True)
    swapped = fit_forecast(check, dark_ratio, 5)
    rule = asking.Rule
    jobs = [
        ("engine v1, sound only", fit, check, rule(config, ("sound",)), CHANCES),
        (
            "engine v1, sound and route",
            fit,
            check,
            rule(config, ("sound", "location", "route")),
            CHANCES,
        ),
        *(
            (f"forecast, {model.set_name(s)}", fit, check, rule(config, s, fitted), CHANCES)
            for s in model.SENSOR_SETS
        ),
        ("forecast, all signals, 15 s memory only", fit, check, rule(config, FULL, quick), CHANCES),
        ("halves swapped: engine v1, sound only", check, fit, rule(config, ("sound",)), CHANCES),
        ("halves swapped: forecast, all signals", check, fit, rule(config, FULL, swapped), CHANCES),
    ]
    with ProcessPoolExecutor(5) as pool_of_workers:
        judged = list(pool_of_workers.map(_judge, jobs))
    results = {name: report for name, report, _ in judged}
    thresholds = {
        model.set_name(r.available): r.threshold
        for name, _, r in judged
        if name in {f"forecast, {model.set_name(s)}" for s in model.SENSOR_SETS}
    }
    fitted = replace(fitted, thresholds=thresholds)
    full_rule = rule(config, FULL, fitted, thresholds[model.set_name(FULL)])
    card = {
        "version": 2,
        "status": "exploratory: developed after the test splits were opened; training and "
        "validation data only; staged walks, not real incidents",
        "made_at": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
        "signals": list(model.SIGNALS),
        "horizons_s": list(model.HORIZONS_S),
        "memory_s": list(model.MEMORY_S),
        "inputs": [list(i) for i in model.INPUTS],
        "weights": [list(w) for w in fitted.weights],
        "hidden_spread": {k: list(v) for k, v in fitted.hidden.items()},
        "dark_ratio": dark_ratio,
        "thresholds": thresholds,
        "budget_questions_per_hour": BUDGET_PER_HOUR,
        "assumptions": {
            "chance_of_each_kind_of_sign_when_fitting": FIT_CHANCE,
            "kinds_of_sign": list(walks.SIGN_KINDS),
            "body_signs": [list(b) for b in walks.BODY_SIGNS],
            "lead_time": {
                "median_s": walks.LEAD_MEDIAN_S,
                "log_spread": walks.LEAD_SPREAD,
                "range_s": list(walks.LEAD_RANGE_S),
            },
            "replies": "the engine's assumed reply model",
        },
        "movement_model": {**asdict(moves), "check": movement_report},
        "everyday_rates_extrasensory": fit.rates,
        "surroundings": surrounding,
        "separation_auroc_last_5_min": _separation(check, fitted),
        "results": results,
        "one_sign_only": _by_sign(check, full_rule),
    }
    (repo / CARD).write_text(json.dumps(card, indent=2) + "\n", encoding="utf-8", newline="\n")
    web = {
        key: card[key]
        for key in (
            "version",
            "signals",
            "horizons_s",
            "memory_s",
            "inputs",
            "weights",
            "hidden_spread",
            "dark_ratio",
            "thresholds",
        )
    }
    web["movement"] = asdict(moves)
    (repo / WEB).write_text(json.dumps(web, indent=1) + "\n", encoding="utf-8", newline="\n")
    write_cases(repo, reference_cases(fitted, moves))
    return card


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("command", choices=("develop",))
    parser.parse_args(argv)
    card = develop(data_root(), repo_root())
    for name, r in card["results"].items():
        shares = " ".join(f"{c}:{v['asked_before']:.2f}" for c, v in r["staged"].items())
        print(f"{name:45s} {r['questions_per_hour_check']:.2f}/h  asked before {shares}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
