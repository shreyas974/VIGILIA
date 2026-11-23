"""Engine tuning on validation people (protocol v1, section 7; amendment v1.2, section 5).

Builds replay sessions from validation data only and chooses the cost table and persistence
threshold so the burden budget (SC6: at most 0.67 discreet checks and 0.011 contact alerts per
session-hour) is met while missing as few timed events as possible.

Session streams:

- Sound: TAU development-fold training recordings (real devices A-C) of outdoor and bus scenes,
  joined in random order without reuse within a session, scored by the frozen sound expert. The
  sound evidence at an update is the highest smoothed frame log-likelihood ratio of the frames that
  start in that update's 5 seconds.
- Timed events: FSD50K development "val" clips containing a target sound, spliced into the
  session audio as waveforms with 50 ms cross-fades and processed by the full sound pipeline. The
  onset is the start of the clip (FSD50K gives no event times), so delays are overestimated.
- Route: forecasts for the GeoLife validation people's later trips, every 30 s, as calibrated
  log-likelihood ratios; trips are paired with sessions at random (the mode pairing of v1.2 needs
  ExtraSensory contexts, which validation sound sessions do not have).
- Place: the 2024 tuning-year forecast for a hexagon and hour drawn at random, as relative risk.
- Movement: available, with no concern evidence: no fall data (KFall) is available.

Replies come from the engine's assumed reply curve (no reply data is available). All results are
*estimated* and carry assumption A1.

Usage::

    python -m vigilia.replay.validation
"""

from __future__ import annotations

import datetime as dt
import json
import pickle
import zipfile
from dataclasses import asdict, replace
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
import polars as pl

from vigilia.data import splits
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.engine.policy import thresholds
from vigilia.engine.types import Config, Costs, ReplyModel
from vigilia.evaluation.binary import Platt, logit
from vigilia.replay.simulate import STEP_S, Outcome, Session, Stream, burden, run, timeliness
from vigilia.sound import fsd50k, tau
from vigilia.sound.audio import TARGET_RATE, load
from vigilia.sound.head import HeadWeights, SoundCalibration, smooth
from vigilia.sound.run import CARD as SOUND_CARD
from vigilia.sound.run import _aligned, _tau_store

SEED = 20_261_113
SCENES = ("street_pedestrian", "street_traffic", "public_square", "park", "bus")
RECORDING_S = 10.0
HOP_S = 0.48
EVERYDAY_SESSIONS = 120
EVERYDAY_RECORDINGS = 180  # 30 minutes
EVENT_SESSIONS = 150
EVENT_RECORDINGS = 60  # 10 minutes
FADE_S = 0.05
BUDGET = {"checks_per_hour": 0.67, "alerts_per_hour": 0.011}
CARD = Path("docs") / "models" / "engine_v1.json"
Array = npt.NDArray[np.float64]


class SoundModel:
    """The frozen sound head with its calibration."""

    def __init__(self, root: Path, repo: Path) -> None:
        card = json.loads((repo / SOUND_CARD).read_text(encoding="utf-8"))
        folder = dataset_dir("processed", fsd50k.DATASET_ID, root=root)
        self.weights = HeadWeights.load(folder / card["head"]["file"], card["head"]["sha256"])
        self.calibration = SoundCalibration(
            platt=Platt(**card["calibration"]["platt"]), prior=card["calibration"]["prior"]
        )

    def frame_llr(self, embeddings: npt.NDArray[np.float16]) -> Array:
        """Smoothed, calibrated frame log-likelihood ratios of one stretch of audio."""
        offset = np.array([0, embeddings.shape[0]])
        smoothed = smooth(self.weights.frame_logits(embeddings), offset)
        return self.calibration.frame_llr(smoothed)


def steps_from_frames(frames: list[Array], seconds: list[float]) -> Array:
    """Per-update evidence: the highest frame value starting in each 5-second update."""
    total = sum(seconds)
    out = np.full(int(np.ceil(total / STEP_S)), -np.inf)
    start = 0.0
    for values, length in zip(frames, seconds, strict=True):
        times = start + HOP_S * np.arange(values.size)
        keep = times < start + length
        index = (times[keep] // STEP_S).astype(np.int64)
        np.maximum.at(out, index, values[keep])
        start += length
    return np.where(np.isfinite(out), out, 0.0)


def splice(
    base: npt.NDArray[np.float32], event: npt.NDArray[np.float32], at: int
) -> npt.NDArray[np.float32]:
    """Replace ``base`` from sample ``at`` with ``event``, with 50 ms linear cross-fades."""
    out = base.copy()
    n = min(event.size, base.size - at)
    fade = min(int(FADE_S * TARGET_RATE), n // 2)
    w = np.ones(n, dtype=np.float32)
    if fade > 0:
        ramp = np.linspace(0.0, 1.0, fade, dtype=np.float32)
        w[:fade], w[-fade:] = ramp, ramp[::-1]
    out[at : at + n] = base[at : at + n] * (1 - w) + event[:n] * w
    return out


def place_relative_risks(root: Path, repo: Path, samples: int, rng: np.random.Generator) -> Array:
    """Relative risk of a random hexagon at a random 2024 hour, from the frozen 1-hour model."""
    from vigilia.data.periods import Month
    from vigilia.place.cells import StudyArea
    from vigilia.place.models import PoissonGBM
    from vigilia.place.run import CARD as PLACE_CARD
    from vigilia.place.run import TEST_FIRST, TUNE_FIRST, prepare

    card = json.loads((repo / PLACE_CARD).read_text(encoding="utf-8"))
    area = StudyArea(card["resolution"], tuple(card["cells"]), tuple(card["neighbourhood"]))
    prepared = prepare(
        root,
        repo,
        resolution=area.resolution,
        through=Month(2024, 12),
        purpose="develop",
        area=area,
    )
    model = PoissonGBM.load(root / card["models"]["primary_1h"]["gbm_file"])
    grid = prepared.tables.grid
    first, end = grid.hour_of(TUNE_FIRST), grid.hour_of(TEST_FIRST)
    n = len(area.cells)
    out = np.empty(samples)
    for i, hour in enumerate(rng.integers(first, end, samples)):
        mu = model.predict(prepared.features(np.full(n, hour), np.arange(n), 1))
        out[i] = mu[rng.integers(0, n)] / max(float(mu.mean()), 1e-9)
    return out


def route_streams(root: Path, repo: Path) -> list[Array]:
    """Route evidence of each validation trip, one value per 5-second update."""
    from vigilia.route import run as route

    card = json.loads((repo / route.CARD).read_text(encoding="utf-8"))
    entry = card["models"]["departs_5min"]
    valid = card["validation"]["departs_5min"]
    prior = valid["positives"] / valid["rows"]
    booster = route.RouteBooster.load(
        dataset_dir("processed", "geolife", root=root) / entry["file"]
    )
    prepared = route.prepare(root)
    rows = route.forecast_rows(
        prepared, splits.load("geolife", repo)["validation"], card["d_metres"]
    )
    margin = booster.margin(route._matrix(rows))
    llr = logit(Platt(**entry["platt"])(margin)) - logit(np.array([prior]))[0]
    rows = rows.with_columns(pl.Series("llr", llr))
    streams = []
    for (_trip,), group in rows.group_by("trip", maintain_order=True):
        t = group["t"].to_numpy()
        step = ((t - t[0]) // STEP_S).astype(np.int64)
        stream = np.zeros(int(step[-1]) + 1)
        stream[step] = group["llr"].to_numpy()
        streams.append(stream)
    return streams


def _recording_audio(root: Path) -> dict[str, tuple[Path, str]]:
    raw = dataset_dir("raw", tau.DATASET_ID, root=root)
    index = {}
    for archive in sorted(raw.glob("*.audio.*.zip")):
        with zipfile.ZipFile(archive) as zf:
            for name in zf.namelist():
                if name.endswith(".wav"):
                    index[Path(name).stem] = (archive, name)
    return index


def build_sessions(root: Path, repo: Path) -> tuple[list[Session], list[Session]]:
    """Everyday and timed-event sessions from validation data."""
    from vigilia.sound.embed import Yamnet

    rng = np.random.default_rng(SEED)
    sound = SoundModel(root, repo)
    store = _tau_store(root)
    meta = tau.metadata(root).filter((pl.col("split") == "train") & pl.col("scene").is_in(SCENES))
    index, meta = _aligned(store, meta)
    frames = {
        clip: sound.frame_llr(store.embeddings[store.offset[i] : store.offset[i + 1]])
        for clip, i in zip(meta["clip"].to_list(), index.tolist(), strict=True)
    }
    by_scene = {s: meta.filter(pl.col("scene") == s)["clip"].to_list() for s in SCENES}
    routes = route_streams(root, repo)
    risks = place_relative_risks(root, repo, EVERYDAY_SESSIONS + EVENT_SESSIONS, rng)

    def session(
        name: str, recordings: list[str], sound_steps: Array, k: int, events: list[int]
    ) -> Session:
        steps = sound_steps.size
        route = np.zeros(steps)
        trip = routes[int(rng.integers(0, len(routes)))]
        start = int(rng.integers(0, steps))
        span = min(trip.size, steps - start)
        route[start : start + span] = trip[:span]
        on = np.ones(steps, dtype=bool)
        return Session(
            session_id=name,
            person=recordings[0].split("-")[1],  # city of the first recording
            streams={
                "sound": Stream(sound_steps, on),
                "movement": Stream(np.zeros(steps), on),
                "route": Stream(route, on),
            },
            place_relative_risk=np.full(steps, risks[k]),
            event_steps=events,
        )

    everyday = []
    for k in range(EVERYDAY_SESSIONS):
        scene = SCENES[k % len(SCENES)]
        recs = list(rng.choice(by_scene[scene], EVERYDAY_RECORDINGS, replace=False))
        steps = steps_from_frames([frames[r] for r in recs], [RECORDING_S] * len(recs))
        everyday.append(session(f"everyday-{k}", recs, steps, k, []))

    labels = fsd50k.development_labels(root)
    targets = labels.filter((pl.col("split") == "val") & pl.col("target"))["clip"].to_list()
    audio = _recording_audio(root)
    yamnet = Yamnet(root)
    merged = dataset_dir("interim", fsd50k.DATASET_ID, root=root) / "FSD50K.dev_audio.merged.zip"
    events = []
    with zipfile.ZipFile(merged) as fsd:
        for k, clip in enumerate(rng.choice(targets, EVENT_SESSIONS, replace=False)):
            scene = SCENES[k % len(SCENES)]
            recs = list(rng.choice(by_scene[scene], EVENT_RECORDINGS, replace=False))
            event = load(fsd.read(f"FSD50K.dev_audio/{clip}.wav"))[: int(30 * TARGET_RATE)]
            block = int(np.ceil((event.size / TARGET_RATE + 1) / RECORDING_S))
            first = int(rng.integers(5, EVENT_RECORDINGS - block))
            pieces = []
            for r in recs[first : first + block]:
                archive, name = audio[r]
                with zipfile.ZipFile(archive) as zf:
                    pieces.append(load(zf.read(name))[: int(RECORDING_S * TARGET_RATE)])
            base = np.concatenate(pieces)
            at = int(rng.integers(0, max(base.size - event.size, 1)))
            spliced = splice(base, event, at)
            embedded = yamnet.frames([spliced])[0].embeddings
            parts = [frames[r] for r in recs[:first]] + [sound.frame_llr(embedded)]
            parts += [frames[r] for r in recs[first + block :]]
            seconds = [RECORDING_S] * first + [base.size / TARGET_RATE]
            seconds += [RECORDING_S] * (EVENT_RECORDINGS - first - block)
            steps = steps_from_frames(parts, seconds)
            onset = int((first * RECORDING_S + at / TARGET_RATE) // STEP_S)
            events.append(session(f"event-{k}-{clip}", recs, steps, EVERYDAY_SESSIONS + k, [onset]))
    return everyday, events


MISS_COST_SCALES = (1.0, 10.0, 100.0, 200.0, 300.0, 500.0, 1e3, 1e4, 1e5)


def grid() -> list[Config]:
    """Candidate settings: cost of a missed concern (scaling the concern column), false-alert
    cost, check burden and persistence threshold."""
    base = Costs()
    out = []
    for scale in MISS_COST_SCALES:
        for alert in (60.0, 600.0):
            for check in (1.0, 10.0):
                for cusum in (4.0, 8.0, 16.0):
                    concern = tuple(c * scale for c in base.concern)
                    costs = Costs(
                        concern=(concern[0], concern[1], concern[2], concern[3]),
                        no_concern=(0.0, check, alert, alert * 4 / 3),
                        delay_per_s=base.delay_per_s * scale,
                    )
                    out.append(replace(Config(), costs=costs, cusum_threshold=cusum))
    return out


def evaluate(
    config: Config, everyday: list[Session], events: list[Session], seed: int
) -> dict[str, Any]:
    """Burden on everyday sessions and timeliness on timed events, for one setting."""
    rng = np.random.default_rng(seed)
    model = ReplyModel()
    daily: list[Outcome] = [
        run(s, config, scenario="everyday", reply_model=model, rng=rng) for s in everyday
    ]
    timed = [run(s, config, scenario="R2", reply_model=model, rng=rng) for s in events]
    load_ = burden(daily)
    return {
        **load_,
        "within_budget": all(load_[k] <= v for k, v in BUDGET.items()),
        **{f"W{int(w)}": timeliness(timed, w) for w in (30.0, 60.0, 120.0)},
    }


def tune(root: Path, repo: Path) -> dict[str, Any]:
    """Choose the setting and write the engine card."""
    cache = dataset_dir("processed", "engine", root=root) / "validation_sessions.pkl"
    if cache.exists():
        everyday, events = pickle.loads(cache.read_bytes())  # noqa: S301 (our own file)
    else:
        everyday, events = build_sessions(root, repo)
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_bytes(pickle.dumps((everyday, events)))
    results = []
    configs = grid()
    for config in configs:
        result = evaluate(config, everyday, events, SEED)
        results.append(
            {
                "miss_cost": config.costs.concern[0],
                "false_alert_cost": config.costs.no_concern[2],
                "check_cost": config.costs.no_concern[1],
                "cusum_threshold": config.cusum_threshold,
                **result,
            }
        )
        print(json.dumps(results[-1]), flush=True)
    passing = [r for r in results if r["within_budget"]]
    pool_ = passing or results
    # Ties go to the higher persistence threshold: the more cautious setting for contact alerts.
    best = min(
        pool_,
        key=lambda r: (
            r["W60"]["missed_rate"],
            r["alerts_per_hour"],
            r["checks_per_hour"],
            -r["cusum_threshold"],
        ),
    )
    card = {
        "version": 1,
        "tuned_at": dt.datetime.now(dt.UTC).replace(microsecond=0).isoformat(),
        "evidence_label": "estimated (validation replays; assumed reply curve; assumption A1)",
        "budget": BUDGET,
        "budget_met": bool(passing),
        "chosen": best,
        "config": {
            **asdict(chosen_config := configs[results.index(best)]),
            "thresholds": asdict(thresholds(chosen_config)),
        },
        "sessions": {
            "everyday": len(everyday),
            "everyday_hours": sum(s.hours for s in everyday),
            "timed_events": len(events),
        },
        "movement_evidence": "none (no fall data); channel available with zero evidence",
        "grid": results,
        "default_config": asdict(Config()),
    }
    path = repo / CARD
    path.write_text(json.dumps(card, indent=2) + "\n", encoding="utf-8")
    return card


def main() -> int:
    """Command-line entry point."""
    card = tune(data_root(), repo_root())
    print(json.dumps(card["chosen"], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
