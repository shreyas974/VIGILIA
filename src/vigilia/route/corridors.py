"""Routine corridors, departures and departure-forecast rows (label file, ``route``).

- Each person's trips are split by time: the earlier half builds corridors and the transition
  model, the later half is scored (protocol v1, section 3).
- Corridor: for one person and one origin-destination pair, the map-matched road edges used on at
  least two earlier trips between them.
- Departure: the position moves more than d metres from the corridor and stays beyond it for at
  least 60 seconds; it starts at the first fix beyond d.
- Forecasts every 30 s while on a later trip with a corridor and inside it (current fix within d),
  from 60 s after the trip starts, and only when the newest fix is at most 60 s old (otherwise
  there is no current position). The label is whether a departure starts within the horizon.

Features use only fixes up to the forecast time. The road-segment transition model (the
established comparator) counts each person's earlier-trip transitions between matched edges.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, field
from itertools import pairwise

import numpy as np
import numpy.typing as npt
import polars as pl

from vigilia.route.roads import RoadGraph

FORECAST_EVERY_S = 30
WARM_UP_S = 60
DEPARTURE_HOLD_S = 60
STALE_S = 60  # a fix older than this is no current position
HORIZONS_S = (300, 600)
LOCAL_OFFSET_S = 8 * 3600  # Beijing time, no daylight saving
FEATURES = (
    "dist_now",
    "dist_mean_60",
    "dist_max_60",
    "dist_change_60",
    "dist_change_120",
    "speed_30",
    "speed_120",
    "heading_deviation",
    "elapsed",
    "elapsed_ratio",
    "hour_local",
    "weekday_local",
    "support",
    "corridor_edges",
    "markov_off",
)
Array = npt.NDArray[np.float64]


def halves(trips: pl.DataFrame) -> pl.DataFrame:
    """Add ``later``: false for each person's earlier half of trips by start time."""
    ranked = trips.sort("user", "start").with_columns(
        pl.int_range(pl.len()).over("user").alias("rank"), pl.len().over("user").alias("n")
    )
    return ranked.with_columns((pl.col("rank") >= pl.col("n") // 2).alias("later")).drop(
        "rank", "n"
    )


@dataclass
class Corridor:
    """One person's routine corridor between two places."""

    edges: frozenset[int]
    support: int
    median_duration: float


@dataclass
class Transitions:
    """One person's counts of moves from one matched edge to the next."""

    counts: dict[int, Counter[int]] = field(default_factory=lambda: defaultdict(Counter))

    def add(self, sequence: list[int]) -> None:
        """Count a trip's consecutive edges."""
        for a, b in pairwise(sequence):
            self.counts[a][b] += 1

    def off_probability(self, edge: int, corridor: frozenset[int]) -> float:
        """Share of moves out of ``edge`` that left the corridor (NaN if never seen)."""
        moves = self.counts.get(edge)
        if not moves:
            return float("nan")
        total = sum(moves.values())
        return sum(n for e, n in moves.items() if e not in corridor) / total


def build(
    trips: pl.DataFrame, sequences: dict[str, list[int]]
) -> tuple[dict[tuple[str, int, int], Corridor], dict[str, Transitions]]:
    """Corridors and transition counts from each person's earlier trips."""
    earlier = trips.filter(~pl.col("later"))
    transitions: dict[str, Transitions] = defaultdict(Transitions)
    for trip, user in earlier.select("trip", "user").iter_rows():
        transitions[user].add(sequences.get(trip, []))
    corridors = {}
    for (user, origin, destination), group in earlier.group_by("user", "origin", "destination"):
        if group.height < 2:
            continue
        used: Counter[int] = Counter()
        for trip in group["trip"].to_list():
            used.update(set(sequences.get(trip, [])))
        edges = frozenset(e for e, n in used.items() if n >= 2)
        if edges:
            durations = (group["end"] - group["start"]).to_numpy()
            corridors[(str(user), int(origin), int(destination))] = Corridor(
                edges=edges, support=group.height, median_duration=float(np.median(durations))
            )
    return corridors, transitions


def corridor_distance(graph: RoadGraph, x: Array, y: Array, corridor: Corridor) -> Array:
    """Distance of each fix to the nearest corridor edge (computed in blocks)."""
    edges = np.fromiter(corridor.edges, dtype=np.int64)
    out = np.empty(x.size)
    block = max(1, 2_000_000 // max(edges.size, 1))
    for start in range(0, x.size, block):
        sl = slice(start, start + block)
        d, _ = graph.distance_to_edges(x[sl, np.newaxis], y[sl, np.newaxis], edges[np.newaxis, :])
        out[sl] = d.min(axis=1)
    return out


def departures(t: npt.NDArray[np.int64], distance: Array, d: float) -> list[int]:
    """Start times of departures: runs beyond ``d`` lasting at least 60 s."""
    beyond = distance > d
    starts = []
    i = 0
    n = t.size
    while i < n:
        if not beyond[i]:
            i += 1
            continue
        j = i
        while j + 1 < n and beyond[j + 1]:
            j += 1
        if t[j] - t[i] >= DEPARTURE_HOLD_S:
            starts.append(int(t[i]))
        i = j + 1
    return starts


def follows_corridor(sequence: list[int], corridor: Corridor, share: float = 0.9) -> bool:
    """At least ``share`` of the trip's matched edges are on the corridor (label file, d rule)."""
    if not sequence:
        return False
    return sum(e in corridor.edges for e in sequence) / len(sequence) >= share


def _path_speed(t: npt.NDArray[np.int64], x: Array, y: Array, first: int, last: int) -> float:
    """Path length over elapsed time between two fixes (NaN without elapsed time)."""
    span = t[last] - t[first]
    if span <= 0:
        return float("nan")
    steps = np.hypot(np.diff(x[first : last + 1]), np.diff(y[first : last + 1]))
    return float(steps.sum() / span)


def _angle_deviation(dx: float, dy: float, ex: float, ey: float) -> float:
    """Angle between a movement and an undirected edge, 0-90 degrees."""
    if dx == 0 and dy == 0:
        return float("nan")
    cos = abs(dx * ex + dy * ey) / (np.hypot(dx, dy) * max(np.hypot(ex, ey), 1e-9))
    return float(np.degrees(np.arccos(min(cos, 1.0))))


def forecast_rows(
    *,
    graph: RoadGraph,
    trip: str,
    user: str,
    t: npt.NDArray[np.int64],
    x: Array,
    y: Array,
    corridor: Corridor,
    transitions: Transitions,
    d: float,
) -> list[dict[str, object]]:
    """Forecast rows of one later trip: features from past fixes, labels for both horizons."""
    distance = corridor_distance(graph, x, y, corridor)
    starts = np.asarray(departures(t, distance, d), dtype=np.int64)
    edges = np.fromiter(corridor.edges, dtype=np.int64)
    nearest = graph.candidates(x, y, 50.0, 1)
    rows: list[dict[str, object]] = []
    begin = int(t[0])
    for tau in range(begin + WARM_UP_S, int(t[-1]) + 1, FORECAST_EVERY_S):
        now = int(np.searchsorted(t, tau, side="right")) - 1
        if tau - t[now] > STALE_S:
            continue  # no recent fix: no current position, so the expert is unavailable
        if distance[now] > d:
            continue  # not inside the corridor: no forecast
        past = slice(min(int(np.searchsorted(t, tau - 120, side="left")), now), now + 1)
        last60 = slice(min(int(np.searchsorted(t, tau - 60, side="left")), now), now + 1)
        last30 = min(int(np.searchsorted(t, tau - 30, side="left")), now)

        dists = distance[last60]
        seg_d, _ = graph.distance_to_edges(x[now], y[now], edges)
        e = int(edges[int(np.argmin(seg_d))])
        heading = _angle_deviation(
            float(x[now] - x[last30]),
            float(y[now] - y[last30]),
            float(graph.x[graph.edge_b[e]] - graph.x[graph.edge_a[e]]),
            float(graph.y[graph.edge_b[e]] - graph.y[graph.edge_a[e]]),
        )
        current = nearest[now]
        markov = (
            transitions.off_probability(int(current.edges[0]), corridor.edges)
            if current.edges.size
            else float("nan")
        )
        local = tau + LOCAL_OFFSET_S
        row: dict[str, object] = {
            "trip": trip,
            "user": user,
            "t": tau,
            "dist_now": float(distance[now]),
            "dist_mean_60": float(dists.mean()),
            "dist_max_60": float(np.max(dists)),
            "dist_change_60": float(distance[now] - distance[last60.start]),
            "dist_change_120": float(distance[now] - distance[past.start]),
            "speed_30": _path_speed(t, x, y, last30, now),
            "speed_120": _path_speed(t, x, y, past.start, now),
            "heading_deviation": heading,
            "elapsed": float(tau - begin),
            "elapsed_ratio": float(tau - begin) / max(corridor.median_duration, 1.0),
            "hour_local": float((local // 3600) % 24),
            "weekday_local": float(((local // 86400) + 3) % 7),  # 1 Jan 1970 was a Thursday
            "support": float(corridor.support),
            "corridor_edges": float(len(corridor.edges)),
            "markov_off": markov,
        }
        for horizon in HORIZONS_S:
            row[f"departs_{horizon // 60}min"] = int(
                np.any((starts > tau) & (starts <= tau + horizon))
            )
        rows.append(row)
    return rows
