"""Hidden-Markov map matching (Newson and Krumm, 2009).

Hidden states are road edges near each fix. A fix is likely on an edge in proportion to a normal
density of its distance to the edge (sigma 15 m, a phone GPS). Moving between two consecutive
fixes is likely in proportion to exp(-|network distance - straight distance| / beta) with beta
20 m, so detours the fixes do not support are penalised. The most likely edge sequence comes from
the Viterbi algorithm.

Fixes are thinned so consecutive kept fixes are at least 20 m apart. The chain is broken, and
matching restarts, where no edge lies within 50 m, where two consecutive fixes are more than 400 m
apart (sparse sampling: the path between them is unknown), or where no route of plausible length
links two fixes (network distance limited to twice the straight distance plus 100 m).
"""

from __future__ import annotations

import math

import numpy as np
import numpy.typing as npt

from vigilia.route.roads import Candidates, RoadGraph

SIGMA_M = 15.0
BETA_M = 20.0
RADIUS_M = 50.0
CANDIDATES = 4
MIN_STEP_M = 20.0
MAX_GAP_M = 400.0
NO_EDGE = -1


def thin(
    x: npt.NDArray[np.float64], y: npt.NDArray[np.float64], step: float = MIN_STEP_M
) -> npt.NDArray[np.int64]:
    """Indices of fixes kept so that each is at least ``step`` metres from the previous kept one."""
    keep = [0]
    lx, ly = float(x[0]), float(y[0])
    for i in range(1, x.size):
        if (x[i] - lx) ** 2 + (y[i] - ly) ** 2 >= step * step:
            keep.append(i)
            lx, ly = float(x[i]), float(y[i])
    return np.asarray(keep, dtype=np.int64)


def _emission(c: Candidates) -> npt.NDArray[np.float64]:
    return np.asarray(-0.5 * (c.distance / SIGMA_M) ** 2, dtype=np.float64)


def match(
    graph: RoadGraph, x: npt.NDArray[np.float64], y: npt.NDArray[np.float64]
) -> npt.NDArray[np.int64]:
    """Matched edge of every given fix (``NO_EDGE`` where unmatched)."""
    out = np.full(x.size, NO_EDGE, dtype=np.int64)
    if x.size == 0:
        return out
    candidates = graph.candidates(x, y, RADIUS_M, CANDIDATES)
    chain: list[int] = []
    scores: list[npt.NDArray[np.float64]] = []
    back: list[npt.NDArray[np.int64]] = []

    def finish() -> None:
        if not chain:
            return
        state = int(np.argmax(scores[-1]))
        for k in range(len(chain) - 1, -1, -1):
            out[chain[k]] = int(candidates[chain[k]].edges[state])
            if k > 0:
                state = int(back[k][state])
        chain.clear()
        scores.clear()
        back.clear()

    for i, c in enumerate(candidates):
        if c.edges.size == 0:
            finish()
            continue
        if not chain:
            chain.append(i)
            scores.append(_emission(c))
            back.append(np.zeros(c.edges.size, dtype=np.int64))
            continue
        j = chain[-1]
        p = candidates[j]
        straight = math.hypot(float(x[i] - x[j]), float(y[i] - y[j]))
        if straight > MAX_GAP_M:
            finish()
            chain.append(i)
            scores.append(_emission(c))
            back.append(np.zeros(c.edges.size, dtype=np.int64))
            continue
        limit = 2 * straight + 100.0
        transition = np.full((p.edges.size, c.edges.size), -np.inf)
        for a in range(p.edges.size):
            for b in range(c.edges.size):
                route = graph.route_distance(
                    int(p.edges[a]),
                    float(p.fraction[a]),
                    int(c.edges[b]),
                    float(c.fraction[b]),
                    limit,
                )
                if math.isfinite(route):
                    transition[a, b] = -abs(route - straight) / BETA_M
        total = scores[-1][:, np.newaxis] + transition
        best = np.max(total, axis=0)
        if not np.isfinite(best).any():
            finish()
            chain.append(i)
            scores.append(_emission(c))
            back.append(np.zeros(c.edges.size, dtype=np.int64))
            continue
        chain.append(i)
        scores.append(best + _emission(c))
        back.append(np.argmax(total, axis=0))
    finish()
    return out


def edge_sequence(edges: npt.NDArray[np.int64]) -> list[int]:
    """Matched edges in order, without repeats of the same edge in a row or unmatched fixes."""
    sequence: list[int] = []
    for e in edges.tolist():
        if e != NO_EDGE and (not sequence or sequence[-1] != e):
            sequence.append(e)
    return sequence
