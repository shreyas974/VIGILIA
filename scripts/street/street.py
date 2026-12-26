"""One street of south Bengaluru, from the corner to the door: what stands where.

The street runs along +Y. The road is 6.4 m wide (x from -3.2 to 3.2), footpaths of 2 m on both
sides, then the compound walls. People walk home from y = 0 to y = 62. Lamps stand on the right.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import parts as pt
import trees
from kit import Part, lin

ROOT = Path(__file__).resolve().parents[2]
ROAD, KERB, WALL = 3.2, 3.35, 5.35
STEP = 0.16  # the footpath is this much higher than the road
START, END = -14.0, 80.0
LAMPS = [5.0, 18.5, 32.0, 45.5, 59.0]  # y of the five lamps: steps 0 to 4
LAMP_X = 3.75
HOME = (57.0, 68.0)

PLACES = json.loads((ROOT / "assets/textures/picture_places.json").read_text(encoding="utf-8"))


def left(x, y, z=0.0):
    """Puts a facade on the left side, looking right; its x runs along +Y."""
    return np.array([[0, -1, 0, x], [1, 0, 0, y], [0, 0, 1, z], [0, 0, 0, 1]], float)


def right(x, y, z=0.0):
    """Puts a facade on the right side, looking left; its x runs along -Y (start at the far end)."""
    return np.array([[0, 1, 0, x], [-1, 0, 0, y], [0, 0, 1, z], [0, 0, 0, 1]], float)


def rooms(*names, level=1.0):
    return [(*PLACES[n], level) for n in names]


WARM = rooms("room0", "room2", "room6", "room4", level=2.6)
COOL = rooms("room1", "room3", level=2.2)
MIXED = [*WARM, *COOL, *rooms("room5", "room7", level=2.0)]


# ------------------------------------------------------------------------------- road and footpath


def crown(x):
    """The road is a little higher in the middle, so that the rain runs to the kerbs."""
    return 0.075 * (1 - (np.abs(x) / ROAD) ** 1.8)


def hump(y, at=25.5, half=0.9):
    return (
        0.085 * np.clip(np.cos((y - at) / half * math.pi / 2), 0, None) ** 1.2
        if abs(y - at) < half
        else 0.0
    )


def ground(rng) -> Part:
    p = Part()
    xs = np.array([-3.2, -2.9, -2.2, -1.2, 0, 1.2, 2.2, 2.9, 3.2])
    ys = np.concatenate(
        [
            np.arange(START, 24.6, 2.4),
            np.linspace(24.6, 26.4, 9),
            np.arange(28.2, END + 0.1, 2.4),
            [END + 12],
        ]
    )
    pieces = [0, len(ys) // 3, 2 * len(ys) // 3, len(ys) - 1]  # three pieces of the light picture
    charts = [p.chart(6.4, ys[b] - ys[a], 1.0) for a, b in zip(pieces, pieces[1:], strict=False)]
    grid = np.array([[(x, y, crown(x) + hump(y)) for x in xs] for y in ys])
    first = p.points(grid)
    m = len(xs)
    for i in range(len(ys) - 1):
        k = max(n for n in range(3) if pieces[n] <= i)
        for j in range(m - 1):
            ids = [
                first + i * m + j,
                first + i * m + j + 1,
                first + (i + 1) * m + j + 1,
                first + (i + 1) * m + j,
            ]
            corners = [
                (xs[j], ys[i]),
                (xs[j + 1], ys[i]),
                (xs[j + 1], ys[i + 1]),
                (xs[j], ys[i + 1]),
            ]
            stripe = 24.6 <= ys[i] < 26.4
            light = np.array(corners) - (xs[0], ys[pieces[k]])
            p.face(
                ids,
                "asphalt",
                (1, 1, 1) if not stripe else (1.15, 1.1, 1.0),
                corners,
                charts[k],
                light,
                smooth=True,
            )
    # yellow and white marks on the speed breaker
    for k in range(-5, 6):
        for y0, y1 in ((24.72, 25.42), (25.58, 26.28)):
            x0 = k * 0.56 - 0.13
            zs = [(x0, y0), (x0 + 0.26, y0), (x0 + 0.26, y1), (x0, y1)]
            p.quad(
                *[(x, y, crown(x) + hump(y) + 0.006) for x, y in zs],
                surface="plaster",
                tint="#c9a43a",
                light=False,
            )
    # patches where the road was opened and closed again
    for x0, y0, w, h, k in (
        (-2.4, 9.5, 1.3, 5.2, 0.72),
        (0.5, 15.2, 0.9, 7.4, 1.35),
        (-1.0, 38.0, 2.1, 3.0, 0.7),
        (1.4, 47.0, 1.1, 9.0, 1.3),
        (-2.8, 52.0, 1.6, 2.4, 0.75),
    ):
        nx = 3
        for i in range(nx):
            a, b = x0 + w * i / nx, x0 + w * (i + 1) / nx
            q = [(a, y0), (b, y0), (b, y0 + h), (a, y0 + h)]
            p.quad(
                *[(x, y, crown(x) + 0.004) for x, y in q],
                surface="asphalt",
                tint=(k, k, k),
                shift=(0.7, 0.3),
            )
    for x, y in ((-0.7, 6.8), (0.9, 21.6), (-0.4, 35.0), (0.6, 50.4)):
        cover = Part()
        pt.manhole(cover)
        p.add(cover, _at(x, y, crown(x)))
    for side in (-1, 1):
        footpath(p, rng, side)
    # beyond the walls: yards, and the ground of the cross road at the end
    for x0, x1 in ((-16, -WALL), (WALL, 16)):
        p.quad(
            (x0, START, STEP - 0.02),
            (x1, START, STEP - 0.02),
            (x1, END, STEP - 0.02),
            (x0, END, STEP - 0.02),
            surface="concrete",
            tint=(0.8, 0.78, 0.74),
            density=0.35,
        )
    for x0, x1 in ((-60, -3.2), (3.2, 60)):
        p.quad(
            (x0, END, 0),
            (x1, END, 0),
            (x1, END + 12, 0),
            (x0, END + 12, 0),
            surface="asphalt",
            density=0.2,
        )
    return p


def _at(x, y, z=0.0, yaw=0.0, scale=1.0):
    c, s = math.cos(yaw) * scale, math.sin(yaw) * scale
    return np.array([[c, -s, 0, x], [s, c, 0, y], [0, 0, scale, z], [0, 0, 0, 1]], float)


GATES = {
    -1: [(5.4, 3.2), (17.4, 3.0), (41.2, 3.0), (52.0, 3.0), (62.6, 3.2), (73, 3)],
    1: [(4.4, 3.0), (38.2, 4.0), (50.0, 3.0), (63.0, 3.0), (73, 3)],
}


def footpath(p: Part, rng, side):
    """Kerb stones, concrete blocks and, in front of every gate, a granite ramp."""
    gates = GATES[side]
    y = START
    k = 0
    while y < END:
        ln = 0.75
        y1 = min(y + ln, END)
        low = any(abs((y + y1) / 2 - g) < w / 2 for g, w in gates)
        h = 0.05 if low else STEP
        paint = "#d9d2bd" if k % 2 else "#23221f"
        a, b = side * ROAD, side * KERB
        lo, hi = min(a, b), max(a, b)
        p.box(
            (lo, y + 0.006, -0.02),
            (hi, y1 - 0.006, h + rng.uniform(-0.004, 0.006)),
            "granite" if low else "concrete",
            (0.8, 0.8, 0.8) if low else lin(paint) if k % 2 else tuple(1.2 * c for c in lin(paint)),
            skip="z",
            density=0.9,
        )
        y, k = y1, k + 1
    edges = sorted([START, END, *(g + s * w / 2 for g, w in gates for s in (-1, 1))])
    x0, x1 = side * KERB, side * WALL
    for a, b in zip(edges, edges[1:], strict=False):
        mid = (a + b) / 2
        ramp = any(abs(mid - g) < w / 2 for g, w in gates)
        q = (
            [(x0, a), (x1, a), (x1, b), (x0, b)]
            if side > 0
            else [(x1, a), (x0, a), (x0, b), (x1, b)]
        )
        z = lambda x, ramp=ramp: 0.05 + (abs(x) - KERB) / (WALL - KERB) * 0.13 if ramp else STEP
        p.quad(
            *[(x, y, z(x)) for x, y in q],
            surface="granite" if ramp else "pavers",
            tint=(0.82, 0.82, 0.82) if ramp else (1, 1, 1),
        )
        if ramp:
            for e, turn in ((a, 1), (b, -1)):
                tri = [(x0, e, 0.05), (x1, e, 0.18), (x1, e, STEP), (x0, e, STEP)]
                p.quad(*(tri if turn * side > 0 else tri[::-1]), surface="concrete", light=False)
    # slabs over the rain drain along the wall
    y = START
    while y < END:
        ln = rng.uniform(0.85, 1.0)
        if not any(abs(y + ln / 2 - g) < w / 2 + 0.5 for g, w in gates):
            lift, tilt = rng.uniform(0.002, 0.022), rng.uniform(-0.01, 0.01)
            a, b = side * (WALL - 0.62), side * (WALL - 0.02)
            lo, hi = min(a, b), max(a, b)
            top = STEP + 0.012 + lift
            q = [
                (lo, y + 0.01, top),
                (hi, y + 0.01, top),
                (hi, y + ln - 0.01, top + tilt),
                (lo, y + ln - 0.01, top + tilt),
            ]
            k = rng.uniform(0.75, 1.1)
            p.quad(
                *q, surface="concrete", tint=(k, k, k), shift=(rng.uniform(0, 2), rng.uniform(0, 2))
            )
            inner = side * (WALL - 0.62)
            f = [
                (inner, y + ln - 0.01, STEP),
                (inner, y + 0.01, STEP),
                (inner, y + 0.01, top),
                (inner, y + ln - 0.01, top + tilt),
            ]
            p.quad(
                *(f if side > 0 else f[::-1]), surface="concrete", tint=(k * 0.8,) * 3, light=False
            )
        y += ln


# ------------------------------------------------------------------------------- the two rows of houses


def houses(rng) -> Part:
    p = Part()

    def plot(side, y0, y1, setback=1.9, wall=None, depth=8.5, **kw):
        w = y1 - y0
        h = Part()
        pt.house(h, rng, w - 0.7, depth=depth, **kw)
        x = WALL + 0.2 + setback
        p.add(h, left(-x, y0 + 0.35, STEP) if side < 0 else right(x, y1 - 0.35, STEP))
        if wall is not None:
            c = Part()
            gate = next(g for g in GATES[side] if y0 <= g[0] <= y1)
            at = (gate[0] - y0) / w if side < 0 else (y1 - gate[0]) / w
            pt.compound(c, rng, w, gate_at=at, gate_w=gate[1] - 0.2, **wall)
            p.add(c, left(-WALL, y0, STEP - 0.02) if side < 0 else right(WALL, y1, STEP - 0.02))

    # left, from the corner to the far end
    plot(
        -1,
        -14,
        0,
        colour="#c9b48a",
        trim="#e2ddd0",
        rooms=WARM,
        floors=2,
        lit_share=0.3,
        setback=1.5,
    )
    plot(
        -1,
        0,
        11,
        colour="#dcc9a0",
        trim="#efe9dc",
        rooms=MIXED,
        floors=2,
        lit_share=0.65,
        wall=dict(
            colour="#d5c096", gate_surface="steel_black", lamp=(5.0, 3.3, 1.8), plate=PLACES["n12"]
        ),
    )
    plot(
        -1,
        11,
        22.5,
        colour="#c98f72",
        second="#d9ab8f",
        trim="#ecdfd0",
        rooms=MIXED,
        floors=3,
        lit_share=0.55,
        rail="wall",
        wall=dict(colour="#b9805f", gate_surface="steel_green", coping=False),
    )
    plot(
        -1,
        28,
        35.5,
        colour="#a9b7a2",
        trim="#e6e6da",
        rooms=WARM,
        floors=2,
        lit_share=0.5,
        setback=0.3,
        style="plain",
    )
    plot(
        -1,
        35.5,
        46.5,
        colour="#b8c9b6",
        second="#c9d6c4",
        trim="#f0eee2",
        rooms=MIXED,
        floors=2,
        lit_share=0.6,
        wall=dict(colour="#aebfa9", gate_surface="steel_grey", plate=PLACES["n14"]),
    )
    plot(
        -1,
        46.5,
        57,
        colour="#93abbd",
        second="#a7bccb",
        trim="#edece6",
        rooms=COOL + WARM,
        floors=3,
        lit_share=0.5,
        wall=dict(colour="#8aa0b0", gate_surface="steel_black", coping=False),
    )
    plot(
        -1,
        68,
        80,
        colour="#c2a5a0",
        trim="#e8e2d6",
        rooms=WARM,
        floors=2,
        lit_share=0.4,
        wall=dict(colour="#b4958f"),
    )
    # right
    plot(
        1,
        -14,
        -1,
        colour="#a8a294",
        trim="#dedacd",
        rooms=WARM,
        floors=3,
        lit_share=0.3,
        setback=1.4,
    )
    plot(
        1,
        -1,
        9.5,
        colour="#d8b25e",
        second="#e2c27c",
        trim="#f0e8d4",
        rooms=MIXED,
        floors=2,
        lit_share=0.6,
        wall=dict(colour="#c99f4d", gate_surface="steel_green", lamp=(4.4, 4.6, 4.8)),
    )
    plot(
        1,
        33,
        44.5,
        colour="#cfc7b4",
        second="#b9ad96",
        trim="#ebe7db",
        rooms=MIXED,
        floors=4,
        lit_share=0.55,
        rail="wall",
        setback=2.6,
        wall=dict(colour="#b9b09c", gate_surface="steel_grey"),
    )
    plot(
        1,
        44.5,
        56,
        colour="#d6a486",
        trim="#f0e6da",
        rooms=WARM,
        floors=2,
        lit_share=0.55,
        wall=dict(colour="#c08c6d", gate_surface="steel_black", plate=PLACES["n16"]),
    )
    plot(
        1,
        56,
        68,
        colour="#b2bfa0",
        trim="#eceadb",
        rooms=MIXED,
        floors=3,
        lit_share=0.5,
        wall=dict(colour="#a3b091", gate_surface="steel_green", plate=PLACES["n18"]),
    )
    plot(
        1,
        68,
        80,
        colour="#c7b7c4",
        trim="#e9e5e4",
        rooms=COOL,
        floors=2,
        lit_share=0.4,
        wall=dict(colour="#b6a5b3"),
    )
    home(p, rng)
    shops(p, rng)
    park(p, rng)
    return p


def home(p: Part, rng):
    """The house at the end of the walk: warm porch, open gate, a kolam and a brass lamp."""
    y0, y1 = HOME
    w = y1 - y0
    h = Part()
    # a deep porch on two pillars, the door behind it
    pt.house(
        h,
        rng,
        w - 1.0,
        floors=2,
        depth=8.5,
        colour="#e0c9a4",
        second="#e8d6b8",
        trim="#f3ead8",
        rooms=WARM,
        lit_share=1.0,
        porch=False,
        style="balcony",
        rail="bars",
        bars="diamond",
        base=0.45,
    )
    p.add(h, left(-(WALL + 2.8), y0 + 0.5, STEP))
    porch = Part()
    d = 2.1
    porch.box((0.4, -d, 0), (w - 1.4, 0, 0.45), "granite", (0.62, 0.56, 0.52), skip="zY")
    for i in range(2):
        porch.box(
            (w * 0.55 - 0.9, -d - 0.32 * (2 - i), 0),
            (w * 0.55 + 0.9, -d - 0.32 * (1 - i), 0.15 * (i + 1)),
            "granite",
            (0.7, 0.64, 0.6),
            skip="zY",
        )
    for x in (0.62, w - 1.62):
        porch.lathe(
            [
                (0.19, 0),
                (0.19, 0.12),
                (0.13, 0.18),
                (0.115, 1.2),
                (0.105, 2.45),
                (0.15, 2.52),
                (0.17, 2.6),
                (0.17, 2.68),
            ],
            (x, -d + 0.2, 0.45),
            16,
            "plaster",
            "#f3ead8",
        )
    porch.box((0.25, -d - 0.15, 3.13), (w - 1.25, 0, 3.27), "plaster", "#f3ead8", skip="Y")
    pt.bulb(porch, w * 0.42, -1.1, 2.86, (26.0, 15.0, 7.2), 0.06)
    pt.pot(porch, rng, 1.0, -d + 0.35, 0.45, 0.17, 0.3, "broad", "#8f4c30", 0.8)
    pt.pot(porch, rng, w - 2.0, -d + 0.4, 0.45, 0.17, 0.3, "blade", "#8f4c30", 0.85)
    # a brass oil lamp on the floor beside the door: the "deepa" of the companion's name
    porch.lathe(
        [
            (0.10, 0),
            (0.105, 0.015),
            (0.03, 0.04),
            (0.018, 0.09),
            (0.03, 0.13),
            (0.016, 0.17),
            (0.016, 0.44),
            (0.035, 0.47),
            (0.085, 0.50),
            (0.09, 0.53),
            (0.02, 0.52),
            (0.012, 0.6),
            (0.001, 0.62),
        ],
        (w * 0.55 + 0.95, -0.35, 0.45),
        16,
        "steel_grey",
        "#c08a35",
    )
    for a in range(5):
        c, s = math.cos(a * 1.2566), math.sin(a * 1.2566)
        porch.lathe(
            [(0.004, 0), (0.0085, 0.012), (0.005, 0.03), (0.0005, 0.045)],
            (w * 0.55 + 0.95 + 0.078 * c, -0.35 + 0.078 * s, 0.982),
            6,
            "glow",
            (30.0, 15.0, 4.5),
        )
    p.add(porch, left(-(WALL + 2.8), y0 + 0.5, STEP))
    c = Part()
    gate = GATES[-1][4]
    pt.compound(
        c,
        rng,
        w,
        colour="#d9c096",
        gate_at=(gate[0] - y0) / w,
        gate_w=gate[1] - 0.2,
        gate_surface="steel_black",
        lamp=(7.5, 4.9, 2.6),
        open_by=1.25,
        plate=PLACES["home"],
    )
    p.add(c, left(-WALL, y0, STEP - 0.02))
    kolam(p, (-WALL + 0.95, gate[0]), 0.62)


def kolam(p: Part, at, size, z=0.125):
    """A white line drawing of rice flour in front of the gate: one loop around a grid of dots."""
    x, y = at
    t = np.linspace(0, 2 * math.pi, 361)
    lines = [
        (np.cos(t) * (0.62 + 0.30 * np.cos(4 * t)), np.sin(t) * (0.62 + 0.30 * np.cos(4 * t))),
        (np.cos(t) * (0.62 - 0.30 * np.cos(4 * t)), np.sin(t) * (0.62 - 0.30 * np.cos(4 * t))),
        (np.cos(t) * (0.34 + 0.09 * np.cos(8 * t)), np.sin(t) * (0.34 + 0.09 * np.cos(8 * t))),
        (np.cos(t) * 0.985, np.sin(t) * 0.985),
    ]
    tilt = 0.13 / (WALL - KERB)
    for lx, ly in lines:
        q = np.stack([lx, ly], 1) * size
        d = np.gradient(q, axis=0)
        n = np.stack([-d[:, 1], d[:, 0]], 1) / (np.linalg.norm(d, axis=1)[:, None] + 1e-9)
        w = 0.008 + 0.0025 * np.sin(np.arange(361) * 0.9)
        a, b = q + n * w[:, None], q - n * w[:, None]
        put = lambda v: [(x + u[0], y + u[1], z - (u[0]) * tilt + 0.004) for u in v]
        p.rings(
            [put(a), put(b)], "plaster", (1.1, 1.08, 1.02), closed=False, smooth=False, flip=False
        )
    for i in range(-2, 3):
        for j in range(-2, 3):
            if abs(i) + abs(j) <= 2:
                cx, cy = x + i * size * 0.31, y + j * size * 0.31
                p.lathe(
                    [(0.016, 0.0), (0.001, 0.003)],
                    (cx, cy, z - (cx - x) * tilt + 0.004),
                    8,
                    "plaster",
                    (1.1, 1.08, 1.02),
                )


def shop_front(p: Part, x0, x1, shut=True, height=2.75, colour=(1, 1, 1)):
    """A shop's opening: a rolling shutter, or its box above an open shop."""
    pt.reveal(p, x0, 0.12, x1, height, 0.25, tint="#b9b2a2", sill=False)
    p.box(
        (x0, 0.02, height - 0.32),
        (x1, 0.25, height),
        "steel_grey",
        (0.8, 0.8, 0.8),
        skip="Yz",
        light=False,
    )
    if shut:
        p.panel(lambda x, z: (x0 + x, 0.2, 0.12 + z), x1 - x0, height - 0.44, (), "shutter", colour)
        p.box(
            (x0, 0.15, 0.12), (x1, 0.2, 0.2), "steel_grey", (0.6, 0.6, 0.6), skip="Yz", light=False
        )


def sign(p: Part, name, x0, z0, x1, z1, y, surface="sign", level=1.0, depth=0.12, body="#2a2c2e"):
    u0, v0, u1, v1 = PLACES[name]
    p.quad(
        (x0, y, z0),
        (x1, y, z0),
        (x1, y, z1),
        (x0, y, z1),
        surface=surface,
        tint=(level,) * 3,
        uv=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
        light=False,
    )
    if depth:
        p.box(
            (x0 - 0.02, y + 0.002, z0 - 0.02),
            (x1 + 0.02, y + depth, z1 + 0.02),
            "paint",
            body,
            light=False,
        )


def shops(p: Part, rng):
    """The chemist and its neighbours on the right, the tea stall on the left."""
    # right: a two-storey row at the wall line, y from 9.5 to 20.5
    w = 11.0
    q = Part()
    fronts = [(0.5, 3.1, True), (3.6, 7.6, False), (8.1, 10.5, True)]
    holes = [(a, 0.12, b, 2.75) for a, b, _ in fronts]
    q.panel(lambda x, z: (x, 0, z), w, 3.6, holes, "plaster", "#a9a08c")
    for i, (a, b, shut) in enumerate(fronts):
        shop_front(q, a, b, shut, colour=[(1.0, 1.0, 1.0), (1, 1, 1), (1.5, 0.95, 0.65)][i])
    q.panel(lambda x, z: (x, -0.03, z), w, 0.12, (), "granite", (0.7, 0.7, 0.7))
    # inside the chemist
    a, b, d = 3.6, 7.6, 2.4
    q.quad(
        (a, 0.25, 0.14),
        (b, 0.25, 0.14),
        (b, d, 0.14),
        (a, d, 0.14),
        surface="granite",
        tint=(1.15, 1.15, 1.15),
        density=0.5,
    )
    q.quad(
        (a, d, 2.72), (b, d, 2.72), (b, 0.25, 2.72), (a, 0.25, 2.72), surface="plaster", density=0.5
    )
    q.quad(
        (a, 0.25, 0.14), (a, d, 0.14), (a, d, 2.72), (a, 0.25, 2.72), surface="plaster", density=0.5
    )
    q.quad(
        (b, d, 0.14), (b, 0.25, 0.14), (b, 0.25, 2.72), (b, d, 2.72), surface="plaster", density=0.5
    )
    q.quad((a, d, 0.14), (b, d, 0.14), (b, d, 2.72), (a, d, 2.72), surface="plaster", density=0.5)
    u0, v0, u1, v1 = PLACES["chemist"]
    for x0, x1 in ((a, (a + b) / 2), ((a + b) / 2, b)):
        q.quad(
            (x0, d - 0.02, 0.35),
            (x1, d - 0.02, 0.35),
            (x1, d - 0.02, 2.5),
            (x0, d - 0.02, 2.5),
            surface="glow",
            tint=(2.6, 2.7, 2.7),
            uv=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
            light=False,
        )
    q.box((a + 0.1, 0.95, 0.14), (b - 1.1, 1.4, 1.12), "plaster", "#e8ebe8", skip="z")
    q.box((a + 0.1, 0.9, 1.12), (b - 1.05, 1.45, 1.16), "glass", "#26302f", light=False)
    for y in (0.9, 1.8):
        pt.lit(
            q,
            (a + 0.4, y, 2.70),
            (a + 0.4, y + 0.1, 2.70),
            (b - 0.4, y + 0.1, 2.70),
            (b - 0.4, y, 2.70),
            (22.0, 24.5, 26.0),
        )
    sign(q, "pharmacy", 3.45, 2.85, 7.75, 3.55, -0.14, "glow", 2.6)
    for s, x in ((1, 8.02), (-1, 8.14)):  # the green cross, standing out from the wall
        u = PLACES["cross"]
        c = [(x, -0.75, 2.75), (x, -0.13, 2.75), (x, -0.13, 3.37), (x, -0.75, 3.37)]
        uv = [(u[0], u[1]), (u[2], u[1]), (u[2], u[3]), (u[0], u[3])]
        q.quad(
            *(c if s < 0 else [c[1], c[0], c[3], c[2]]),
            surface="glow",
            tint=(3.4, 3.4, 3.4),
            uv=uv,
            light=False,
        )
    q.box((8.02, -0.78, 2.72), (8.14, -0.1, 3.40), "paint", "#1a1c1c", skip="xX", light=False)
    # the flat above the shops
    up = Part()
    pt.house(
        up,
        rng,
        w,
        floors=1,
        depth=8,
        colour="#b7ab93",
        trim="#dfd8c8",
        rooms=MIXED,
        lit_share=0.8,
        base=0.0,
        front_door=False,
        style="plain",
        rail="wall",
    )
    q.add(up, _at(0, 0, 3.6))
    q.box((-0.1, -0.75, 3.6), (w + 0.1, 0, 3.7), "concrete", (0.8, 0.8, 0.8), skip="Y", density=0.8)
    q.panel(lambda y, z: (0, 8 - y, z), 8, 3.6, (), "plaster", "#a39a86", density=0.4)
    q.panel(lambda y, z: (w, y, z), 8, 3.6, (), "plaster", "#a39a86", density=0.4)
    p.add(q, right(WALL + 0.02, 20.5, STEP))
    tea_stall(p, rng)


def tea_stall(p: Part, rng):
    """A tin shop with a lit counter, y from 22.8 to 27.6 on the left."""
    q = Part()
    w, d, h = 3.4, 1.7, 2.35
    u = PLACES["stall"]
    q.box((0, 0, 0), (w, 0.06, 0.95), "steel_green", (1.3, 1.9, 1.75), skip="z")
    q.box((-0.05, -0.32, 0.95), (w + 0.05, 0.1, 1.0), "steel_grey", light=False)
    for x in (0.0, w - 0.05):
        q.box((x, 0, 0.95), (x + 0.05, 0.05, h), "steel_grey", light=False)
    q.box((0, 0.05, 0), (0.04, d, h), "steel_green", (1.3, 1.9, 1.75), skip="z")
    q.box((w - 0.04, 0.05, 0), (w, d, h), "steel_green", (1.3, 1.9, 1.75), skip="z")
    q.quad(
        (0, d - 0.03, 0.5),
        (w, d - 0.03, 0.5),
        (w, d - 0.03, h),
        (0, d - 0.03, h),
        surface="glow",
        tint=(2.3, 2.2, 2.0),
        uv=[(u[0], u[1] + 0.06), (u[2], u[1] + 0.06), (u[2], u[3]), (u[0], u[3])],
        light=False,
    )
    q.quad(
        (0.04, d, h - 0.02),
        (w - 0.04, d, h - 0.02),
        (w - 0.04, 0, h - 0.02),
        (0.04, 0, h - 0.02),
        surface="steel_grey",
        light=False,
    )
    # corrugated awning towards the road
    n = 46
    xs = np.linspace(-0.25, w + 0.25, n)
    wave = 0.018 * np.cos(xs * 2 * math.pi / 0.15)
    a = np.stack([xs, np.full(n, d), h + 0.22 + wave], 1)
    b = np.stack([xs, np.full(n, -1.05), h - 0.10 + wave], 1)
    q.rings([b, a], "steel_grey", (0.75, 0.78, 0.8), closed=False)
    q.rings(
        [b - (0, 0, 0.004), a - (0, 0, 0.004)],
        "steel_grey",
        (0.55, 0.57, 0.6),
        closed=False,
        flip=True,
    )
    for x in (-0.1, w + 0.1):
        q.tube([(x, -0.95, -0.02), (x, -0.95, h - 0.1)], 0.02, 6, "steel_grey")
    sign(q, "tea", 0.05, h + 0.12, w - 0.05, h + 0.68, -0.30, "sign", 1.0, 0.03)
    for x in (0.9, 2.5):
        pt.bulb(q, x, -0.25, h - 0.42, (30.0, 18.5, 8.6), 0.045)
        q.tube([(x, -0.25, h - 0.3), (x, -0.25, h + 0.0)], 0.004, 4, "paint", "#111111")
    # what stands on the counter: jars, the milk pan, glasses
    x = 0.12
    for i in range(6):
        r = 0.075
        q.lathe(
            [(r, 0), (r, 0.17), (r * 0.8, 0.2)],
            (x + r, -0.12, 1.0),
            12,
            "glass",
            pt.pick(rng, ["#7a4a20", "#a06a2c", "#8a2f1f", "#b08a4a"]),
        )
        q.lathe(
            [(r * 0.86, 0.2), (r * 0.86, 0.235), (0.001, 0.236)],
            (x + r, -0.12, 1.0),
            12,
            "paint",
            pt.pick(rng, ["#b3261e", "#24558c", "#caa23a"]),
        )
        x += 0.17
    q.lathe(
        [(0.12, 0), (0.17, 0.03), (0.185, 0.15), (0.19, 0.155), (0.175, 0.14), (0.001, 0.12)],
        (1.75, -0.08, 1.09),
        18,
        "steel_grey",
        "#c9c9c4",
    )
    q.box((1.52, -0.28, 1.0), (1.98, 0.08, 1.08), "steel_black", light=False)
    for i in range(7):
        q.lathe(
            [(0.021, 0), (0.028, 0.075)],
            (2.35 + (i % 4) * 0.075, -0.2 + (i // 4) * 0.08, 1.0),
            9,
            "glass",
            "#8a5a30",
        )
    for k in range(9):  # packets hanging from the roof edge
        x = 0.2 + k * 0.36
        for j in range(3):
            z = h - 0.32 - j * 0.17
            q.box(
                (x, -0.02, z),
                (x + 0.11, 0.0, z + 0.15),
                "paint",
                pt.pick(rng, ["#b3261e", "#e0b13a", "#2f6f4a", "#24558c", "#d86f2a"]),
                light=False,
            )
    p.add(q, left(-WALL + 0.35, 23.4, STEP))
    for x, y in ((-4.0, 22.7), (-3.75, 27.4)):  # two plastic stools
        s = Part()
        s.lathe(
            [(0.17, 0), (0.135, 0.42), (0.15, 0.44), (0.001, 0.445)],
            sides=14,
            surface="paint",
            tint=pt.pick(rng, ["#9d2f24", "#24558c"]),
        )
        p.add(s, _at(x, y, STEP))
    # the wall behind the stall
    c = Part()
    c.panel(lambda x, z: (x, 0, z), 5.5, 2.1, (), "plaster", "#9aa39a", shift=(1.2, 0.3))
    c.box((0, 0, 2.1), (5.5, 0.22, 2.16), "concrete", light=False)
    p.add(c, left(-WALL - 1.45, 22.5, STEP))


def park(p: Part, rng):
    """A low wall with a grille; behind it the dark of a small park, y from 20.5 to 33 on the right."""
    w = 12.5
    q = Part()
    q.panel(lambda x, z: (x, 0, z), w, 0.75, (), "granite", (0.85, 0.83, 0.8), density=1.2)
    q.box((0, -0.05, 0.75), (w, 0.27, 0.83), "granite", (0.95, 0.95, 0.95), density=0.7)
    n = 5
    for i in range(n + 1):
        x = w * i / n
        q.box(
            (x - 0.17, -0.03, 0), (x + 0.17, 0.25, 1.95), "granite", (0.9, 0.88, 0.85), light=False
        )
    for i in range(n):
        pt.railing(
            q,
            (w * i / n + 0.2, 0.11),
            (w * (i + 1) / n - 0.2, 0.11),
            0.83,
            0.98,
            gap=0.13,
            surface="steel_green",
        )
    p.add(q, right(WALL, 33, STEP - 0.02))
    p.quad(
        (WALL, 20.5, STEP + 0.02),
        (WALL + 14, 20.5, STEP + 0.02),
        (WALL + 14, 33, STEP + 0.02),
        (WALL, 33, STEP + 0.02),
        surface="soil",
        tint=(0.9, 1.05, 0.8),
        density=0.5,
    )
    for _ in range(70):  # low planting behind the wall
        x, y = WALL + rng.uniform(0.4, 5.5), rng.uniform(20.9, 32.6)
        pt.bush(
            p,
            rng,
            (x, y, STEP),
            rng.uniform(0.6, 1.2),
            pt.pick(rng, ["broad", "blade", "broad"]),
            7,
        )
    # the notice board on the footpath side
    b = Part()
    for x in (0.05, 1.75):
        b.tube([(x, 0.06, 0), (x, 0.06, 2.25)], 0.03, 8, "steel_grey")
    b.box((0, 0, 1.0), (1.8, 0.1, 2.15), "steel_grey", light=False)
    u0, v0, u1, v1 = PLACES["notice"]
    b.quad(
        (0.08, -0.004, 1.07),
        (1.72, -0.004, 1.07),
        (1.72, -0.004, 2.08),
        (0.08, -0.004, 2.08),
        surface="sign",
        uv=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
        light=False,
    )
    b.box((-0.1, -0.35, 2.2), (1.9, 0.2, 2.25), "steel_grey", light=False)
    pt.lit(
        b,
        (0.3, -0.28, 2.19),
        (0.3, -0.22, 2.19),
        (1.5, -0.22, 2.19),
        (1.5, -0.28, 2.19),
        (9.0, 10.0, 10.5),
    )
    p.add(b, right(WALL - 0.75, 30.6, STEP))


# ------------------------------------------------------------------------------- what stands on the footpath


def furniture(rng) -> tuple[Part, list]:
    p = Part()
    lamps = []
    for y in LAMPS:
        q = Part()
        head = pt.street_lamp(q)
        m = right(LAMP_X, y, STEP)
        p.add(q, m)
        lamps.append(tuple(m[:3, :3] @ np.array(head) + m[:3, 3]))
    # power line on the left
    poles = [-9.0, 11.5, 34.0, 56.6, 79.0]
    ends = []
    for y in poles:
        q = Part()
        tops = pt.power_pole(q)
        m = _at(-3.72, y, STEP)
        p.add(q, m)
        ends.append([m[:3, :3] @ np.array(e) + m[:3, 3] for e in tops])
    for a, b in zip(ends, ends[1:], strict=False):
        for i in range(8):
            pt.wire(p, a[i], b[i], rng.uniform(0.3, 0.62), 0.006 if i % 3 else 0.011)
        for k in range(4):  # the tangle of cable television below it
            pt.wire(
                p,
                a[0] - (0, 0, 2.2 + 0.18 * k),
                b[0] - (0, 0, 2.3 + 0.15 * k),
                rng.uniform(0.5, 0.95),
                0.009,
            )
    for i, (x, y, z) in enumerate(
        (
            (-7.6, 4.0, 6.2),
            (7.4, 3.0, 6.1),
            (-7.5, 16.0, 9.0),
            (5.5, 13.0, 6.6),
            (7.9, 38.5, 11.5),
            (-7.4, 41.0, 6.2),
            (7.4, 50.0, 6.1),
            (-7.6, 50.5, 9.2),
            (7.4, 61.0, 9.2),
        )
    ):
        near = min(ends, key=lambda e: abs(e[0][1] - y))
        pt.wire(p, near[i % 8], (x, y, z), 0.35, 0.007)
    q = Part()
    pt.feeder_box(q)
    p.add(q, _at(-4.75, 34.4, STEP, math.pi / 2))
    q = Part()
    pt.bench(q)
    p.add(q, _at(4.65, 23.8, STEP, math.pi / 2))
    bus_stop(p)
    parked(p)
    # the name of the street
    q = Part()
    for x in (0.0, 0.94):
        q.tube([(x, 0, 0), (x, 0, 1.95)], 0.025, 8, "steel_grey")
    sign(q, "street", -0.03, 1.6, 0.97, 1.9, -0.03, "sign", 1.0, 0.02)
    p.add(q, _at(-4.75, 1.2, STEP, 0.22))
    for name, y in (("noparking", 8.2), ("tolet", 45.0)):
        q = Part()
        sign(q, name, 0, 0.55, 0.62, 0.94, -0.012, "sign", 1.0, 0.01)
        p.add(q, left(-WALL, y, STEP))
    for x, y, n in ((-4.95, 9.6, 3), (4.95, 45.2, 2), (-4.95, 58.2, 2), (4.95, 57.0, 3)):
        for k in range(n):
            pt.pot(
                p,
                rng,
                x,
                y + k * 0.52,
                STEP + 0.02,
                0.17,
                0.3,
                pt.pick(rng, ["broad", "blade", "flower"]),
                pt.pick(rng, ["#8f4c30", "#8c8880", "#a5583a"]),
                rng.uniform(0.6, 0.85),
            )
    return p, lamps


def parked(p: Part):
    """An auto-rickshaw, scooters, and two vehicles under covers."""
    for name, x, y, yaw in (
        ("auto", 2.35, 23.4, 0.03),
        ("scooter_red", 2.62, 10.9, -2.05),
        ("scooter_grey", 2.60, 12.0, -1.90),
        ("scooter_blue", -2.68, 28.9, 2.0),
        ("covered_car", -2.28, 50.6, math.pi),
        ("covered_scooter", 4.35, 47.4, 0.12),
    ):
        z = STEP if abs(x) > KERB else 0.03
        p.add(Part.load(ROOT / f"assets/textures/props/{name}.npz"), _at(x, y, z, yaw))


def bus_stop(p: Part):
    """A steel shelter with a lit panel, y about 38 on the right, beside the gate of the flats."""
    q = Part()
    w, d, h = 3.6, 1.25, 2.45
    for x in (0.1, w - 0.1):
        q.box((x - 0.05, d - 0.1, 0), (x + 0.05, d, h), "steel_grey", light=False)
        q.bar((x, d - 0.05, h - 0.05), (x, 0.0, h + 0.12), 0.07, surface="steel_grey")
    q.quad(
        (-0.1, -0.12, h + 0.16),
        (w + 0.1, -0.12, h + 0.16),
        (w + 0.1, d + 0.1, h + 0.02),
        (-0.1, d + 0.1, h + 0.02),
        surface="steel_grey",
        light=False,
    )
    q.quad(
        (-0.1, d + 0.1, h - 0.02),
        (w + 0.1, d + 0.1, h - 0.02),
        (w + 0.1, -0.12, h + 0.12),
        (-0.1, -0.12, h + 0.12),
        surface="steel_grey",
        light=False,
    )
    sign(q, "busname", 0.9, h + 0.14, w - 0.9, h + 0.55, -0.12, "glow", 1.8, 0.05)
    q.box((0.35, d - 0.55, 0.42), (2.3, d - 0.12, 0.46), "steel_grey", light=False)
    for x in (0.5, 2.15):
        q.box((x, d - 0.36, 0), (x + 0.05, d - 0.3, 0.42), "steel_grey", light=False)
    q.box((2.52, d - 0.24, 0.35), (3.48, d - 0.06, 1.98), "paint", "#2c2f31", light=False)
    u0, v0, u1, v1 = PLACES["poster"]
    q.quad(
        (2.57, d - 0.245, 0.62),
        (3.43, d - 0.245, 0.62),
        (3.43, d - 0.245, 1.78),
        (2.57, d - 0.245, 1.78),
        surface="glow",
        tint=(3.0, 2.9, 2.7),
        uv=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
        light=False,
    )
    pt.lit(
        q,
        (0.5, 0.42, h + 0.06),
        (0.5, 0.5, h + 0.055),
        (2.3, 0.5, h + 0.055),
        (2.3, 0.42, h + 0.06),
        (13.0, 14.0, 14.8),
    )
    p.add(q, right(WALL - 1.42, 36.0, STEP))


def greenery(rng) -> Part:
    """Trees over the footpath, flowers over the walls, old leaves and petals on the ground."""
    p = Part()
    for x, y, h, spread, over, points, leaf, plant, tint in (
        (-4.35, 46.4, 8.6, 5.0, (1.0, 0.4), 900, 0.66, "feather", (1.0, 1.0, 1.0)),
        (6.9, 27.2, 9.6, 5.8, (-1.6, -0.3), 1000, 0.68, "feather", (0.92, 1.0, 0.95)),
        (-4.35, 13.0, 7.0, 3.0, (0.5, 0.0), 620, 0.40, "broad", (1.0, 1.0, 1.0)),
        (4.55, 53.4, 6.6, 2.8, (-0.5, 0.3), 580, 0.40, "broad", (1.1, 1.05, 0.9)),
        (10.8, 22.5, 8.8, 4.4, (0, 0), 520, 0.62, "broad", (0.85, 0.95, 0.9)),
    ):
        p.add(
            trees.rain_tree(
                rng,
                h,
                spread,
                over,
                2.9 if h > 8 else 2.3,
                points,
                leaf,
                4.2 if plant == "broad" else 3.4,
                plant=plant,
                tint=tint,
            ),
            _at(x, y, STEP - 0.05),
        )
        if abs(x) < WALL:
            pit = [(x - 0.6, y - 0.6), (x + 0.6, y - 0.6), (x + 0.6, y + 0.6), (x - 0.6, y + 0.6)]
            p.quad(*[(a, b, STEP + 0.006) for a, b in pit], surface="soil")
    for x, y, h, yaw in ((-9.6, 34.8, 9.5, 0.4), (9.2, 9.8, 10.5, 2.6), (-10.2, 57.2, 9.8, 0.0)):
        p.add(trees.palm(rng, h), _at(x, y, STEP, yaw))
    q = Part()
    pt.cascade(q, rng, 0.2, 2.9, 0.1, 1.38, 0.8, 1.05, 85)
    p.add(q, left(-WALL, 0.2, STEP))
    q = Part()
    pt.cascade(q, rng, 7.4, 10.4, 0.1, 1.40, 0.8, 0.95, 85, tint=(1.0, 0.8, 0.8))
    p.add(q, left(-WALL, HOME[0], STEP))
    q = Part()
    pt.cascade(q, rng, 0.3, 3.4, 0.1, 1.38, 0.6, 0.6, 60, plant="broad")
    p.add(q, right(WALL, 56.0, STEP))
    for plant, n, spots in (
        ("ground", 90, ((-4.3, 46.4, 3.6), (4.4, 27.0, 4.2), (-4.2, 13.0, 2.4), (3.9, 53.4, 2.6))),
        ("petal", 26, ((-4.4, 2.4, 1.9), (-4.3, 65.8, 2.2))),
    ):
        for _ in range(n):
            cx, cy, r = pt.pick(rng, spots)
            x, y = rng.normal(cx, r * 0.42), rng.normal(cy, r * 0.75)
            if not -5.2 < x < 5.2:
                continue
            z = (
                (STEP if abs(x) > KERB else crown(x) if abs(x) < ROAD else STEP)
                + 0.006
                + rng.uniform(0, 0.004)
            )
            a, s = (
                rng.uniform(0, 6.28),
                rng.uniform(0.16, 0.34) * (0.72 if plant == "petal" else 1.0),
            )
            r1 = np.array([math.cos(a), math.sin(a), 0]) * s
            u1 = np.array([-math.sin(a), math.cos(a), 0]) * s
            p.card((x, y, z), r1, u1, pt.LEAVES[plant])
    return p


def far(rng) -> Part:
    """The end of the street: the cross road, the metro on its pillars, the lit city behind."""
    p = Part()
    y = 104.0
    for x in np.arange(-70, 71, 28.0):
        p.lathe(
            [(1.15, 0), (1.05, 0.4), (0.95, 0.8), (0.95, 9.2)],
            (x, y, 0),
            14,
            "concrete",
            smooth=True,
        )
        p.rings(
            [
                [
                    (x - 1.2, y - 1.0, 8.4),
                    (x + 1.2, y - 1.0, 8.4),
                    (x + 1.2, y + 1.0, 8.4),
                    (x - 1.2, y + 1.0, 8.4),
                ],
                [
                    (x - 1.4, y - 3.3, 10.2),
                    (x + 1.4, y - 3.3, 10.2),
                    (x + 1.4, y + 3.3, 10.2),
                    (x - 1.4, y + 3.3, 10.2),
                ],
            ],
            "concrete",
            smooth=False,
        )
    ring = [
        (-4.6, 0),
        (-4.6, 0.25),
        (-4.7, 1.35),
        (-4.45, 1.35),
        (-4.4, 0.3),
        (4.4, 0.3),
        (4.45, 1.35),
        (4.7, 1.35),
        (4.6, 0.25),
        (4.6, 0),
        (2.2, -1.75),
        (-2.2, -1.75),
    ]
    p.rings(
        [[(x, y + b, 12.0 + z) for b, z in ring] for x in (-90, 90)],
        "concrete",
        smooth=False,
        flip=True,
    )
    # a train
    for c in range(3):
        x0 = -34 + c * 21.6
        p.rounded_box((x0, y - 2.9, 12.6), (x0 + 21.0, y - 0.1, 16.3), 0.35, "paint", "#b9bfc4", 2)
        for k in range(12):
            a = x0 + 0.9 + k * 1.65
            pt.lit(
                p,
                (a, y - 2.92, 14.1),
                (a + 1.25, y - 2.92, 14.1),
                (a + 1.25, y - 2.92, 15.3),
                (a, y - 2.92, 15.3),
                (3.4, 3.5, 3.2),
            )
        p.quad(
            (x0 + 0.3, y - 2.91, 13.3),
            (x0 + 20.7, y - 2.91, 13.3),
            (x0 + 20.7, y - 2.91, 13.75),
            (x0 + 0.3, y - 2.91, 13.75),
            surface="paint",
            tint="#5b2f86",
            light=False,
        )

    # houses across the cross road, then taller blocks: plain walls with lit windows
    def block(x0, y0, w, h, colour, share, pitch=(2.6, 3.0)):
        p.quad(
            (x0, y0, 0),
            (x0 + w, y0, 0),
            (x0 + w, y0, h),
            (x0, y0, h),
            surface="plaster",
            tint=colour,
            light=False,
        )
        p.quad(
            (x0, y0 + 9, 0),
            (x0, y0, 0),
            (x0, y0, h),
            (x0, y0 + 9, h),
            surface="plaster",
            tint=colour,
            light=False,
        )
        p.quad(
            (x0 + w, y0, 0),
            (x0 + w, y0 + 9, 0),
            (x0 + w, y0 + 9, h),
            (x0 + w, y0, h),
            surface="plaster",
            tint=colour,
            light=False,
        )
        for i in range(int(w // pitch[0])):
            for j in range(int(h // pitch[1])):
                a = x0 + (i + 0.28) * pitch[0]
                z = (j + 0.32) * pitch[1]
                q = [
                    (a, y0 - 0.02, z),
                    (a + 1.25, y0 - 0.02, z),
                    (a + 1.25, y0 - 0.02, z + 1.3),
                    (a, y0 - 0.02, z + 1.3),
                ]
                if rng.random() < share:
                    u0, v0, u1, v1, lv = pt.pick(rng, MIXED)
                    k = lv * rng.uniform(0.35, 1.0)
                    p.quad(
                        *q,
                        surface="glow",
                        tint=(k, k, k),
                        uv=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
                        light=False,
                    )
                else:
                    p.quad(*q, surface="glass", tint="#0d1215", light=False)

    for x0, w, h, c in (
        (-34, 11, 9.5, "#8d8370"),
        (-22, 12, 6.8, "#a58a6b"),
        (-9, 10, 10.5, "#8b8f8a"),
        (2, 11, 7.0, "#a08d77"),
        (14, 12, 9.8, "#7f8a94"),
        (27, 12, 7, "#9a8b74"),
    ):
        block(x0, 92.5, w, h, c, 0.35)
    for _ in range(26):
        x0, y0 = rng.uniform(-120, 105), rng.uniform(130, 260)
        block(
            x0,
            y0,
            rng.uniform(12, 24),
            rng.uniform(16, 52),
            pt.pick(rng, ["#6d6f73", "#7a746c", "#5f666e", "#77706a"]),
            0.32,
        )
    return p


def build(seed=17):
    """Everything, as named parts, and the places of the lamps."""
    rng = np.random.default_rng(seed)
    out = {"ground": ground(rng), "houses": houses(rng)}
    out["furniture"], lamps = furniture(rng)
    out["green"] = greenery(rng)
    out["far"] = far(rng)
    return out, lamps


if __name__ == "__main__":
    import time

    t = time.time()
    made, _ = build()
    for k, v in made.items():
        print(f"{k:10} {v.triangles:8,} triangles {len(v.charts):6,} charts")
    print("all", f"{sum(v.triangles for v in made.values()):,}", round(time.time() - t, 1), "s")
