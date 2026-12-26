"""Walks to fit and check the early forecast on, put together from real recordings.

No dataset records the five signals together during a real incident (ADR-0001), so a walk is
assembled from real parts:

- Location: positions of real GeoLife walks (training and validation people; test people are never
  read), as speed over the last 15 seconds.
- Movement: 5-second accelerometer windows of one WISDM person doing what the positions show
  (standing, walking, running), through the movement model, so its mistakes are included.
- Sound: TAU street, square, park and bus recordings through the frozen sound expert.
- Route: evidence streams of the frozen route expert on GeoLife validation people's later trips.
- Everyday interruptions (running for something, getting into a vehicle) happen at the rate
  measured in ExtraSensory people's walking hours.

A **staged escalation** is such a walk with a critical moment: a distress sound (FSD50K clip mixed
into street audio). Before it, each of three kinds of early sign appears with a chosen probability:
the body (hurrying, stopping, or being in a vehicle), the path (a real departure from a usual
route) and the voice (a weaker distress sound). How often real incidents show such signs is
**not known**; the results are therefore given for several probabilities, including none.

People, places and clips are divided into two halves, ``fit`` and ``check``, that share nothing.
"""

from __future__ import annotations

import json
import pickle
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import numpy.typing as npt
import polars as pl

from vigilia.data import splits
from vigilia.data.paths import dataset_dir
from vigilia.forecast import movement as mov
from vigilia.replay.simulate import STEP_S, Session

Array = npt.NDArray[np.float64]
Mask = npt.NDArray[np.bool_]
Rng = np.random.Generator

SEED = 20_261_226
HALVES = ("fit", "check")
STEPS = 360  # 30 minutes
SPEED_LAG = 3  # speed over 15 s
STANDING, WALK_MEDIAN, VEHICLE = 0.35, 2.2, 4.5  # m/s
OUTDOOR = ("street_pedestrian", "street_traffic", "public_square", "park")
SIGN_KINDS = ("body", "path", "voice")
BODY_SIGNS = (("hurry", 0.5), ("halt", 0.35), ("vehicle", 0.15))
LEAD_MEDIAN_S, LEAD_SPREAD, LEAD_RANGE_S = 75.0, 0.7, (15.0, 480.0)


@dataclass
class Walk:
    """One walk on the 5-second grid, before any forecast."""

    person: str
    sound: Array  # log-likelihood ratio of the sound expert
    running: Array  # P(running) of the movement model
    speed: Array  # m/s
    route: Array  # log-likelihood ratio of the route expert, 0 between its forecasts
    dark: bool = False
    critical: int | None = None  # step of the staged critical moment
    first_sign: int | None = None  # step at which the earliest sign began
    signs: tuple[str, ...] = ()

    @property
    def steps(self) -> int:
        """Number of 5-second updates."""
        return int(self.sound.size)


@dataclass
class Pools:
    """Real material of one half."""

    sound: dict[str, Array]  # scene -> recordings x 2 steps
    events: list[Array]  # sound evidence from the onset of a distress sound
    walks: dict[str, list[Array]]  # person -> speeds of walks
    rides: list[Array]  # speeds of motorised trips
    moves: dict[str, dict[int, Array]]  # person -> class -> P(running) of consecutive windows
    routes: list[Array]  # route evidence of trips without a departure sign
    departures: list[tuple[Array, int]]  # route evidence and the step of its first strong rise
    rates: dict[str, float] = field(default_factory=dict)


def _half(items: Sequence[str], half: str, seed: int) -> list[str]:
    """A seeded half of the distinct items."""
    distinct = sorted(set(items))
    order = np.random.default_rng(seed).permutation(len(distinct))
    keep = order[: (len(order) + 1) // 2] if half == "fit" else order[(len(order) + 1) // 2 :]
    return [distinct[i] for i in sorted(keep)]


def speeds(t: npt.NDArray[np.int64], x: Array, y: Array, max_gap_s: float = 60.0) -> list[Array]:
    """Speed over the last 15 s on the 5-second grid, one array per stretch without long gaps."""
    out = []
    for part in np.split(np.arange(t.size), np.flatnonzero(np.diff(t) > max_gap_s) + 1):
        if part.size < 4:
            continue
        grid = np.arange(t[part[0]], t[part[-1]] + 1, STEP_S)
        px, py = np.interp(grid, t[part], x[part]), np.interp(grid, t[part], y[part])
        if grid.size <= SPEED_LAG + 12:
            continue
        moved = np.hypot(px[SPEED_LAG:] - px[:-SPEED_LAG], py[SPEED_LAG:] - py[:-SPEED_LAG])
        out.append(np.asarray(moved / (SPEED_LAG * STEP_S), dtype=np.float64))
    return out


def everyday_rates(root: Path) -> dict[str, float]:
    """How often people who are walking start to run, or get into a vehicle (ExtraSensory)."""
    names = ["label:FIX_walking", "label:FIX_running", "label:IN_A_CAR", "label:ON_A_BUS"]
    path = dataset_dir("processed", "extrasensory", root=root) / "examples.parquet"
    e = pl.read_parquet(path, columns=["person", "timestamp", *names]).sort("person", "timestamp")
    following = [pl.col(n).shift(-1).over("person").alias(f"next:{n}") for n in names]
    gap = (pl.col("timestamp").shift(-1).over("person") - pl.col("timestamp")).alias("gap")
    pairs = e.with_columns(*following, gap).filter(
        (pl.col("label:FIX_walking") == 1) & (pl.col("gap") <= 90)
    )
    hours = pairs.height / 60
    known_run = pairs.filter(pl.col("next:label:FIX_running").is_not_null())
    ride = (pl.col("next:label:IN_A_CAR") == 1) | (pl.col("next:label:ON_A_BUS") == 1)
    return {
        "walking_hours": hours,
        "people": float(pairs["person"].n_unique()),
        "runs_per_hour": float((known_run["next:label:FIX_running"] == 1).sum())
        / max(known_run.height / 60, 1e-9),
        "rides_per_hour": float(pairs.filter(ride).height) / hours,
    }


def _sound_pool(root: Path, repo: Path, half: str) -> dict[str, Array]:
    from vigilia.replay.validation import SCENES, SoundModel, steps_from_frames
    from vigilia.sound import tau
    from vigilia.sound.run import _aligned, _tau_store

    model = SoundModel(root, repo)
    store = _tau_store(root)
    meta = tau.metadata(root).filter((pl.col("split") == "train") & pl.col("scene").is_in(SCENES))
    places = set(_half(meta["location"].cast(pl.String).to_list(), half, SEED))
    meta = meta.filter(pl.col("location").cast(pl.String).is_in(sorted(places)))
    index, meta = _aligned(store, meta)
    rows: dict[str, list[Array]] = {}
    for scene, i in zip(meta["scene"].to_list(), index.tolist(), strict=True):
        frames = model.frame_llr(store.embeddings[store.offset[i] : store.offset[i + 1]])
        rows.setdefault(scene, []).append(steps_from_frames([frames], [10.0]))
    return {scene: np.stack(parts) for scene, parts in rows.items()}


def _event_pool(root: Path, half: str) -> list[Array]:
    """Evidence of the first 35 s after each mixed-in distress sound of the validation replays."""
    path = dataset_dir("processed", "engine", root=root) / "validation_sessions.pkl"
    _, events = pickle.loads(path.read_bytes())  # noqa: S301 (our own file)
    keep = set(_half([s.session_id for s in events], half, SEED + 1))
    chosen: list[Session] = [s for s in events if s.session_id in keep]
    return [s.streams["sound"].llr[s.event_steps[0] : s.event_steps[0] + 7] for s in chosen]


def _trip_pool(root: Path, repo: Path, half: str) -> tuple[dict[str, list[Array]], list[Array]]:
    """Speeds of walks (by person) and of motorised trips."""
    people = splits.load("geolife", repo)
    allowed = _half([*people["train"], *people["validation"]], half, SEED + 2)
    folder = dataset_dir("processed", "geolife", root=root)
    trips = pl.read_parquet(folder / "trips.parquet").filter(pl.col("user").is_in(allowed))
    fixes = pl.read_parquet(folder / "trip_fixes.parquet").filter(
        pl.col("trip").is_in(trips["trip"].implode())
    )
    owner = dict(zip(trips["trip"].to_list(), trips["user"].to_list(), strict=True))
    walks: dict[str, list[Array]] = {}
    rides: list[Array] = []
    for (trip,), f in fixes.sort("trip", "t").group_by("trip", maintain_order=True):
        if float(np.median(np.diff(f["t"].to_numpy()))) > 10:
            continue
        for v in speeds(f["t"].to_numpy(), f["x"].to_numpy(), f["y"].to_numpy()):
            middle, high = float(np.median(v)), float(np.quantile(v, 0.95))
            if 0.5 < middle < WALK_MEDIAN and high < VEHICLE and v.size >= 60:
                walks.setdefault(owner[str(trip)], []).append(v)
            elif middle > 5.5 and v.size >= 60:
                rides.append(v)
    return walks, rides


def _move_pool(
    root: Path, people: Sequence[str], model: mov.MovementModel
) -> dict[str, dict[int, Array]]:
    out: dict[str, dict[int, Array]] = {}
    for person in people:
        found = mov.windows(mov.load_person(root, person))
        by_class: dict[int, list[Array]] = {}
        for activity, kind in (("E", 0), ("A", 1), ("B", 2)):  # standing, walking, jogging
            block = found.get(activity)
            if block is not None and len(block) >= 12:
                by_class.setdefault(kind, []).append(model.probabilities(mov.features(block))[:, 2])
        if len(by_class) == 3:
            out[person] = {kind: np.concatenate(parts) for kind, parts in by_class.items()}
    return out


def _route_pool(root: Path, repo: Path, half: str) -> tuple[list[Array], list[tuple[Array, int]]]:
    """Route evidence of validation trips: everyday ones, and ones with a real departure ahead."""
    from vigilia.evaluation.binary import Platt, logit
    from vigilia.route import run as route

    card = json.loads((repo / route.CARD).read_text(encoding="utf-8"))
    entry, valid = card["models"]["departs_5min"], card["validation"]["departs_5min"]
    base = logit(np.array([valid["positives"] / valid["rows"]]))[0]
    booster = route.RouteBooster.load(
        dataset_dir("processed", "geolife", root=root) / entry["file"]
    )
    people = splits.load("geolife", repo)["validation"]
    rows = route.forecast_rows(route.prepare(root), people, card["d_metres"])
    llr = logit(Platt(**entry["platt"])(booster.margin(route._matrix(rows)))) - base
    rows = rows.with_columns(pl.Series("llr", llr))
    keep = _half(rows["user"].to_list(), half, SEED + 3)
    everyday: list[Array] = []
    leaving: list[tuple[Array, int]] = []
    for (_trip,), g in rows.filter(pl.col("user").is_in(keep)).group_by(
        "trip", maintain_order=True
    ):
        t = g["t"].to_numpy()
        step = ((t - t[0]) // STEP_S).astype(np.int64)
        stream = np.zeros(int(step[-1]) + 1)
        stream[step] = g["llr"].to_numpy()
        everyday.append(stream)
        ahead = np.flatnonzero(g["departs_5min"].to_numpy() == 1)
        if ahead.size:
            leaving.append((stream, int(step[ahead[0]])))
    return everyday, leaving


def pools(
    root: Path, repo: Path, half: str, model: mov.MovementModel, people: Sequence[str]
) -> Pools:
    """All real material of one half; ``people`` are that half's WISDM people."""
    if half not in HALVES:
        raise ValueError(f"no half called {half!r}")
    walking, rides = _trip_pool(root, repo, half)
    everyday, leaving = _route_pool(root, repo, half)
    return Pools(
        sound=_sound_pool(root, repo, half),
        events=_event_pool(root, half),
        walks=walking,
        rides=rides,
        moves=_move_pool(root, people, model),
        routes=everyday,
        departures=leaving,
        rates=everyday_rates(root),
    )


def _movement(pool: Pools, speed: Array, runs: Mask, rides: Mask, rng: Rng) -> Array:
    """P(running) of real windows of one person who stands, walks, runs or sits in a vehicle.

    Running is only where a run was placed. A fast stretch in the positions is not taken for one:
    in a phone's positions it is mostly noise, and it would make running far more common than the
    rate measured in ExtraSensory.
    """
    names = sorted(pool.moves)
    chosen = pool.moves[names[int(rng.integers(len(names)))]]
    cursor = {k: int(rng.integers(v.size)) for k, v in chosen.items()}
    kinds = np.where(runs, 2, np.where(rides | (speed < STANDING), 0, 1))
    out = np.empty(speed.size)
    for i, kind in enumerate(kinds.tolist()):
        out[i] = chosen[kind][cursor[kind] % chosen[kind].size]
        cursor[kind] += 1
    return out


def _stretch(source: list[Array], steps: int, rng: Rng) -> Array:
    """``steps`` consecutive values, joining randomly chosen sources end to end."""
    parts: list[Array] = []
    have = 0
    while have < steps:
        piece = source[int(rng.integers(len(source)))]
        start = int(rng.integers(max(piece.size - 60, 1))) if not parts else 0
        parts.append(piece[start:])
        have += piece.size - start
    return np.concatenate(parts)[:steps]


def everyday(pool: Pools, rng: Rng, *, interruptions: bool = True) -> Walk:
    """An ordinary 30-minute walk."""
    people = sorted(pool.walks)
    person = people[int(rng.integers(len(people)))]
    speed = _stretch(pool.walks[person], STEPS, rng).copy()
    riding = np.zeros(STEPS, dtype=bool)
    runs = np.zeros(STEPS, dtype=bool)
    if interruptions:
        hours = STEPS * STEP_S / 3600
        for _ in range(int(rng.poisson(pool.rates["runs_per_hour"] * hours))):
            at, length = int(rng.integers(STEPS)), int(rng.integers(4, 25))
            speed[at : at + length], runs[at : at + length] = rng.uniform(2.4, 3.4), True
        if rng.random() < 1 - np.exp(-pool.rates["rides_per_hour"] * hours):
            at = int(rng.integers(STEPS // 4, STEPS))
            ride = _stretch(pool.rides, STEPS - at, rng)
            speed[at:], riding[at:] = ride, True
    sound = np.empty(STEPS)
    scene_steps = 0
    scene = ""
    for i in range(0, STEPS, 2):
        if scene_steps <= 0:
            scene, scene_steps = str(rng.choice(OUTDOOR)), int(rng.integers(60, 180))
        source = pool.sound["bus" if riding[i] else scene]
        sound[i : i + 2] = source[int(rng.integers(len(source)))]
        scene_steps -= 2
    route = np.zeros(STEPS)
    stream = pool.routes[int(rng.integers(len(pool.routes)))]
    start = int(rng.integers(STEPS))
    span = min(stream.size, STEPS - start)
    route[start : start + span] = stream[:span]
    dark = bool(rng.random() < 0.5)
    running = _movement(pool, speed, runs & ~riding, riding, rng)
    return Walk(person, sound, running, speed, route, dark)


def _lead(rng: Rng) -> int:
    seconds = LEAD_MEDIAN_S * np.exp(LEAD_SPREAD * rng.standard_normal())
    return int(np.clip(seconds, *LEAD_RANGE_S) // STEP_S)


def escalation(pool: Pools, rng: Rng, chance: float) -> Walk:
    """A walk with a critical moment; before it, each kind of sign with probability ``chance``."""
    walk = everyday(pool, rng, interruptions=False)
    critical = int(rng.integers(100, STEPS - 24))
    signs: list[str] = []
    begins: list[int] = []
    speed, sound, route = walk.speed, walk.sound, walk.route
    running = walk.running
    if rng.random() < chance:
        kinds, weights = [k for k, _ in BODY_SIGNS], [w for _, w in BODY_SIGNS]
        kind = str(rng.choice(kinds, p=weights))
        begin = critical - _lead(rng)
        runs = np.zeros(speed.size, dtype=bool)
        rides = np.zeros(speed.size, dtype=bool)
        if kind == "hurry":
            speed[begin : critical + 4], runs[begin : critical + 4] = rng.uniform(2.4, 3.6), True
        elif kind == "halt":
            speed[begin:critical] = rng.uniform(0.0, 0.25, critical - begin)
        else:
            speed[begin:], rides[begin:] = _stretch(pool.rides, speed.size - begin, rng), True
        running = _movement(pool, speed, runs, rides, rng)
        signs.append(kind)
        begins.append(begin)
    if rng.random() < chance and pool.departures:
        stream, rise = pool.departures[int(rng.integers(len(pool.departures)))]
        begin = critical - _lead(rng)
        offset = begin - rise  # the real stream, moved so that its departure is ahead at ``begin``
        route[:] = 0.0
        first = max(offset, 0)
        part = stream[first - offset :][: route.size - first]
        route[first : first + part.size] = part
        signs.append("path")
        begins.append(begin)
    if rng.random() < chance:
        begin = critical - _lead(rng)
        weak = 0.5 * pool.events[int(rng.integers(len(pool.events)))][:2]
        sound[begin : begin + 2] = np.maximum(sound[begin : begin + 2], weak)
        signs.append("voice")
        begins.append(begin)
    event = pool.events[int(rng.integers(len(pool.events)))]
    part = event[: sound.size - critical]
    sound[critical : critical + part.size] = part
    stop = critical + 24  # two minutes after the critical moment
    return Walk(
        walk.person,
        sound[:stop],
        running[:stop],
        speed[:stop],
        route[:stop],
        walk.dark,
        critical,
        min(begins) if begins else None,
        tuple(signs),
    )
