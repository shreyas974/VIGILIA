"""The things a Bengaluru street is made of, at their real sizes.

Facade pieces stand on the plane y = 0: x goes to the right along the wall, the front looks towards
-y, the house lies behind (+y), z is up. ``street.py`` puts them in their places.
"""

from __future__ import annotations

import math

import numpy as np
from kit import Part, lin

WHITE, CREAM = "#e9e6de", "#e8dcc0"


def tone(colour, k):
    """The same colour, darker (k < 1) or lighter."""
    return tuple(min(1.0, c * k) for c in lin(colour))


def pick(rng, items):
    return items[int(rng.integers(len(items)))]


# ------------------------------------------------------------------------------- windows and doors


def reveal(p: Part, x0, z0, x1, z1, depth, surface="plaster", tint=(1, 1, 1), sill=True):
    """The four sides of a hole in a wall."""
    q = dict(surface=surface, tint=tint, light=False)
    p.quad((x0, 0, z0), (x0, depth, z0), (x0, depth, z1), (x0, 0, z1), **q)
    p.quad((x1, depth, z0), (x1, 0, z0), (x1, 0, z1), (x1, depth, z1), **q)
    p.quad((x0, 0, z1), (x0, depth, z1), (x1, depth, z1), (x1, 0, z1), **q)
    if sill:
        p.quad((x0, 0, z0), (x1, 0, z0), (x1, depth, z0), (x0, depth, z0), **q)


def frame_box(p: Part, x0, z0, x1, z1, y, thick, deep, surface, tint):
    """A rectangular frame of square section."""
    for lo, hi in (
        ((x0, y, z0), (x1, y + deep, z0 + thick)),
        ((x0, y, z1 - thick), (x1, y + deep, z1)),
        ((x0, y, z0 + thick), (x0 + thick, y + deep, z1 - thick)),
        ((x1 - thick, y, z0 + thick), (x1, y + deep, z1 - thick)),
    ):
        p.box(lo, hi, surface, tint, skip="Y", light=False)


def grille(p: Part, x0, z0, x1, z1, y, style, tint="#2b2d2e", surface="steel_black"):
    """The iron bars in front of every ground-floor window."""
    w, h = x1 - x0, z1 - z0
    bar = 0.012
    n = max(3, round(w / 0.115))
    for i in range(n + 1):
        x = x0 + w * i / n
        p.bar((x, y, z0), (x, y, z1), bar, surface=surface, tint=tint)
    for k in (0.02, 0.33, 0.67, 0.98) if style != "plain" else (0.02, 0.5, 0.98):
        p.bar(
            (x0, y - 0.004, z0 + h * k),
            (x1, y - 0.004, z0 + h * k),
            bar * 1.1,
            0.022,
            surface=surface,
            tint=tint,
        )
    if style == "rings":  # a row of rings between the middle bars
        for i in range(n):
            c = np.array([x0 + w * (i + 0.5) / n, y - 0.002, z0 + h * 0.5])
            r = 0.45 * w / n
            t = np.linspace(0, 2 * math.pi, 9)
            ring = c + np.stack([np.cos(t) * r, np.zeros(9), np.sin(t) * r], 1)
            for a, b in zip(ring, ring[1:], strict=False):
                p.bar(a, b, 0.008, surface=surface, tint=tint)
    if style == "diamond":
        for i in range(n):
            a, b = x0 + w * i / n, x0 + w * (i + 1) / n
            m, z, d = (a + b) / 2, z0 + h * 0.5, w / n
            for s, e in (
                ((a, z), (m, z + d)),
                ((m, z + d), (b, z)),
                ((b, z), (m, z - d)),
                ((m, z - d), (a, z)),
            ):
                p.bar(
                    (s[0], y - 0.002, s[1]),
                    (e[0], y - 0.002, e[1]),
                    0.008,
                    surface=surface,
                    tint=tint,
                )


def window(
    p: Part,
    rng,
    x0,
    z0,
    w,
    h,
    room=None,
    bars="rings",
    trim=WHITE,
    frame="#d9d6cf",
    chajja=0.5,
    grille_tint="#2b2d2e",
    depth=0.13,
):
    """A window in its hole: reveal, frame, panes, iron bars, sill and the concrete shade above it.

    ``room`` is a place on the picture sheet (lit from inside) or None for a dark room.
    """
    x1, z1 = x0 + w, z0 + h
    reveal(p, x0, z0, x1, z1, depth, tint=trim)
    f = 0.045
    frame_box(p, x0, z0, x1, z1, depth - 0.05, f, 0.05, "paint", frame)
    panes = max(2, round(w / 0.6))
    for i in range(1, panes):
        x = x0 + w * i / panes
        p.box(
            (x - 0.022, depth - 0.045, z0 + f),
            (x + 0.022, depth - 0.005, z1 - f),
            "paint",
            frame,
            skip="YzZ",
            light=False,
        )
    pane = [
        (x0 + f, depth, z0 + f),
        (x1 - f, depth, z0 + f),
        (x1 - f, depth, z1 - f),
        (x0 + f, depth, z1 - f),
    ]
    if room is None:
        p.quad(*pane, surface="glass", tint="#10161a", light=False)
    else:
        u0, v0, u1, v1 = room[:4]
        level = room[4] if len(room) > 4 else 1.0
        p.quad(
            *pane,
            surface="glow",
            tint=(level, level, level),
            uv=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
            light=False,
        )
    if bars:
        grille(p, x0 + 0.015, z0 + 0.015, x1 - 0.015, z1 - 0.015, 0.035, bars, grille_tint)
    p.box(
        (x0 - 0.06, -0.05, z0 - 0.05),
        (x1 + 0.06, 0.02, z0),
        "granite",
        tone(WHITE, 0.95),
        skip="Y",
        light=False,
    )
    if chajja:
        shade(p, x0 - 0.18, x1 + 0.18, z1 + 0.12, chajja, trim)


def shade(p: Part, x0, x1, z, out, tint=WHITE):
    """The thin concrete slab that keeps sun and rain off a window."""
    t = 0.07
    top = [
        (x0, -out, z + t - 0.02),
        (x1, -out, z + t - 0.02),
        (x1, 0, z + t + 0.03),
        (x0, 0, z + t + 0.03),
    ]
    p.quad(*top, surface="concrete", tint=(0.85, 0.85, 0.85), density=0.6)
    p.quad(
        (x0, 0, z),
        (x1, 0, z),
        (x1, -out, z),
        (x0, -out, z),
        surface="plaster",
        tint=tint,
        density=0.7,
    )
    p.quad(
        (x0, -out, z),
        (x1, -out, z),
        (x1, -out, z + t - 0.02),
        (x0, -out, z + t - 0.02),
        surface="plaster",
        tint=tint,
        light=False,
    )
    p.quad(
        (x0, 0, z),
        (x0, -out, z),
        (x0, -out, z + t - 0.02),
        (x0, 0, z + t + 0.03),
        surface="plaster",
        tint=tint,
        light=False,
    )
    p.quad(
        (x1, -out, z),
        (x1, 0, z),
        (x1, 0, z + t + 0.03),
        (x1, -out, z + t - 0.02),
        surface="plaster",
        tint=tint,
        light=False,
    )


def door(p: Part, x0, z0, w=1.0, h=2.1, tint=(1, 1, 1), depth=0.12, trim=WHITE, surface="teak"):
    """A panelled wooden door."""
    x1, z1 = x0 + w, z0 + h
    reveal(p, x0, z0, x1, z1, depth, tint=trim)
    frame_box(p, x0, z0, x1, z1, depth - 0.07, 0.07, 0.07, "teak", tone((1, 1, 1), 0.55))
    a, b, c, d = x0 + 0.07, z0 + 0.01, x1 - 0.07, z1 - 0.07
    y = depth - 0.01
    holes = []
    pw = (c - a - 0.30) / 2
    for z, ph in ((0.16, 0.55), (0.80, 0.42), (1.32, 0.58)):
        holes += [(0.10 + i * (pw + 0.10), z, 0.10 + i * (pw + 0.10) + pw, z + ph) for i in (0, 1)]
    p.panel(lambda x, z: (a + x, y, b + z), c - a, d - b, holes, surface, tint, density=1.2)
    for x, z, x2, z2 in holes:
        q = Part()
        reveal(q, x, z, x2, z2, 0.018, surface, tint)
        q.quad(
            (x, 0.018, z),
            (x2, 0.018, z),
            (x2, 0.018, z2),
            (x, 0.018, z2),
            surface=surface,
            tint=tone(tint, 0.92),
            light=False,
        )
        m = np.eye(4)
        m[:3, 3] = (a, y, b)
        p.add(q, m)
    p.tube(
        [(c - 0.09, y - 0.05, b + 0.95), (c - 0.09, y - 0.05, b + 1.12)],
        0.011,
        6,
        "steel_grey",
        "#c9a45c",
    )


# ------------------------------------------------------------------------------- railings and gates


def railing(
    p: Part, a, b, z, height=0.95, tint="#2b2d2e", gap=0.115, surface="steel_black", rail=0.035
):
    """Upright bars with a top and a bottom rail from ``a`` to ``b`` (x, y)."""
    a, b = np.array([*a, z], float), np.array([*b, z], float)
    length = np.linalg.norm(b - a)
    up = np.array([0, 0, 1.0])
    n = max(2, round(length / gap))
    for i in range(1, n):
        q = a + (b - a) * i / n
        p.bar(q + up * 0.08, q + up * height, 0.012, surface=surface, tint=tint)
    p.bar(a + up * 0.08, b + up * 0.08, rail * 0.7, surface=surface, tint=tint)
    p.bar(a + up * height, b + up * height, rail, surface=surface, tint=tint)
    p.bar(
        a + up * (height - 0.16), b + up * (height - 0.16), rail * 0.6, surface=surface, tint=tint
    )
    for q in (a, b):
        p.bar(q, q + up * height, rail, surface=surface, tint=tint)


def gate(
    p: Part, x0, x1, height=1.55, surface="steel_green", tint=(1, 1, 1), open_by=0.0, sheet=0.62
):
    """A two-leaved steel gate: sheet below, bars above, spikes on top."""
    mid = (x0 + x1) / 2
    for hinge, far, turn in ((x0, mid - 0.01, -open_by), (x1, mid + 0.01, open_by)):
        leaf = Part()
        w = far - hinge
        s = np.sign(w)
        w = abs(w)
        t = 0.04
        for z in (0.06, sheet, height - 0.14):
            leaf.bar((0, 0, z), (w, 0, z), t, surface=surface, tint=tint)
        for x in (0.02, w - 0.02):
            leaf.bar((x, 0, 0.04), (x, 0, height), t, surface=surface, tint=tint)
        leaf.box(
            (0.03, -0.004, 0.08),
            (w - 0.03, 0.004, sheet - 0.02),
            surface,
            tint,
            skip="xXzZ",
            light=False,
        )
        for k in (0.33, 0.66):
            leaf.bar(
                (w * k, -0.012, 0.08), (w * k, -0.012, sheet), 0.02, surface=surface, tint=tint
            )
        n = round(w / 0.12)
        for i in range(1, n):
            x = w * i / n
            leaf.bar((x, 0, sheet), (x, 0, height - 0.02), 0.014, surface=surface, tint=tint)
            leaf.lathe(
                [(0.013, 0), (0.017, 0.025), (0.001, 0.085)],
                (x, 0, height - 0.02),
                5,
                surface,
                tint,
            )
        m = np.eye(4)
        c, sn = math.cos(turn), math.sin(turn)
        m[:3, :3] = np.array([[c * s, -sn, 0], [sn * s, c, 0], [0, 0, 1]])
        m[:3, 3] = (hinge, 0, 0)
        p.add(leaf, m)


def pillar(p: Part, x, y, size=0.36, height=1.75, tint=CREAM, lamp=False):
    s = size / 2
    p.box((x - s, y - s, 0), (x + s, y + s, height), "plaster", tint, skip="zZ")
    p.box(
        (x - s - 0.05, y - s - 0.05, height),
        (x + s + 0.05, y + s + 0.05, height + 0.06),
        "granite",
        (0.9, 0.9, 0.9),
        light=False,
    )
    if lamp:
        p.lathe(
            [(0.05, 0), (0.05, 0.05), (0.02, 0.08), (0.02, 0.12)],
            (x, y, height + 0.06),
            8,
            "steel_black",
        )
        ball(p, (x, y, height + 0.27), 0.1, lamp if isinstance(lamp, tuple) else (1.0, 0.72, 0.42))


def ball(p: Part, centre, r, tint, surface="glow", sides=12):
    """A round glass lamp."""
    a = np.linspace(-math.pi / 2 + 0.12, math.pi / 2 - 0.12, 7)
    first = len(p.faces)
    p.lathe([(r * math.cos(t), r * math.sin(t)) for t in a], centre, sides, surface, tint)
    if surface == "glow":  # one plain white spot of the picture sheet
        p.faces[first:] = [
            (f[0], f[1], f[2], tuple(WHITE_SPOT for _ in f[3]), *f[4:]) for f in p.faces[first:]
        ]


WHITE_SPOT = (0.998, 0.002)  # the lower right corner of the picture sheet is plain white


def lit(p: Part, a, b, c, d, tint):
    """A plain shining face."""
    p.quad(a, b, c, d, surface="glow", tint=tint, uv=[WHITE_SPOT] * 4, light=False)


# ------------------------------------------------------------------------------- small things on houses


def tank(p: Part, x, y, z, r=0.55, h=1.25, tint="#17181a"):
    """A black plastic water tank on its stand."""
    p.box(
        (x - r * 1.1, y - r * 1.1, z),
        (x + r * 1.1, y + r * 1.1, z + 0.35),
        "concrete",
        skip="z",
        light=False,
    )
    z += 0.35
    prof = [(r, 0)]
    for i in range(7):
        a = h * 0.80 * (i + 0.25) / 7
        prof += [(r, a), (r * 1.03, a + 0.025), (r * 1.03, a + 0.06), (r, a + 0.085)]
    prof += [
        (r, h * 0.82),
        (r * 0.8, h * 0.93),
        (r * 0.42, h),
        (r * 0.42, h + 0.07),
        (0.01, h + 0.09),
    ]
    p.lathe(prof, (x, y, z), 18, "paint", tint)


def cooler(p: Part, x, z, y=-0.02):
    """The outdoor unit of an air conditioner on two brackets."""
    p.rounded_box((x, y - 0.32, z), (x + 0.82, y - 0.04, z + 0.56), 0.03, "paint", "#d8d6cf", 1)
    c = np.array([x + 0.31, y - 0.325, z + 0.28])
    for r in (0.23, 0.18, 0.13, 0.08):
        t = np.linspace(0, 2 * math.pi, 17)
        ring = c + np.stack([np.cos(t) * r, np.zeros(17), np.sin(t) * r], 1)
        p.tube(ring, 0.004, 4, "steel_grey", caps=False)
    p.lathe(
        [(0.001, 0), (0.235, 0)],
        sides=16,
        surface="paint",
        tint="#1b1d1f",
        matrix=_face_out(c + (0, 0.003, 0)),
    )
    for dx in (0.1, 0.72):
        p.bar((x + dx, y - 0.34, z - 0.015), (x + dx, 0, z - 0.015), 0.03, surface="steel_grey")
        p.bar((x + dx, y - 0.30, z - 0.02), (x + dx, 0, z - 0.26), 0.02, surface="steel_grey")
    p.tube(
        [(x + 0.8, y - 0.1, z + 0.12), (x + 0.92, y - 0.06, z + 0.05), (x + 0.94, -0.03, z - 0.9)],
        0.014,
        5,
        "paint",
        "#cfccc2",
    )


def _face_out(c):
    """Turns a thing made around Z so that it looks towards -y, at ``c``."""
    m = np.eye(4)
    m[:3, :3] = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]])
    m[:3, 3] = c
    return m


def pipe(p: Part, x, z0, z1, r=0.05, tint="#c9c5b8", y=-0.07):
    p.tube([(x, y, z0), (x, y, z1)], r, 8, "paint", tint)
    for z in np.arange(z0 + 0.6, z1, 1.5):
        p.tube([(x, y, z), (x, y, z + 0.07)], r * 1.22, 8, "paint", tint)
        p.box(
            (x - r * 1.5, y, z + 0.02),
            (x + r * 1.5, 0, z + 0.05),
            "steel_grey",
            light=False,
            skip="Y",
        )


def meter(p: Part, x, z):
    p.box((x, -0.16, z), (x + 0.32, 0, z + 0.42), "steel_grey", skip="Y", light=False)
    p.quad(
        (x + 0.07, -0.162, z + 0.2),
        (x + 0.25, -0.162, z + 0.2),
        (x + 0.25, -0.162, z + 0.34),
        (x + 0.07, -0.162, z + 0.34),
        surface="glass",
        tint="#1a2023",
        light=False,
    )
    p.tube([(x + 0.16, -0.05, z + 0.42), (x + 0.16, -0.03, z + 3.2)], 0.012, 5, "paint", "#b9b6ad")


def tube_light(p: Part, x, z, y=-0.05, w=1.2, tint=(5.5, 6.3, 7.0)):
    """The white tube over every porch."""
    p.box((x, y, z), (x + w, 0, z + 0.05), "paint", "#dcdad4", skip="Y", light=False)
    ring = [(0, -0.018), (0.018, 0), (0, 0.018), (-0.018, 0)]
    for (a, b), (c, d) in zip(ring, ring[1:] + ring[:1], strict=True):
        lit(
            p,
            (x + 0.03, y - 0.03 + a, z + 0.02 + b),
            (x + w - 0.03, y - 0.03 + a, z + 0.02 + b),
            (x + w - 0.03, y - 0.03 + c, z + 0.02 + d),
            (x + 0.03, y - 0.03 + c, z + 0.02 + d),
            tint,
        )


def bulb(p: Part, x, y, z, tint=(9.0, 5.6, 2.9), r=0.035):
    p.tube([(x, y, z + 0.05), (x, y, z + 0.14)], 0.016, 6, "paint", "#2a2a2a")
    ball(p, (x, y, z), r, tint, sides=8)


def pot(p: Part, rng, x, y, z, r=0.16, h=0.26, plant="broad", tint="#8f4c30", size=0.5):
    """A plant in a clay or cement pot."""
    p.lathe(
        [
            (r * 0.66, 0),
            (r * 0.98, h * 0.86),
            (r * 1.12, h * 0.86),
            (r * 1.12, h),
            (r * 0.94, h),
            (r * 0.9, h * 0.88),
            (0.001, h * 0.88),
        ],
        (x, y, z),
        12,
        "plaster",
        tint,
    )
    bush(p, rng, (x, y, z + h * 0.9), size, plant)


LEAVES = {  # places on the leaf sheet (u0, v0, u1, v1)
    "feather": (0.0, 0.5, 0.5, 1.0),
    "broad": (0.5, 0.5, 1.0, 1.0),
    "flower": (0.0, 0.0, 0.5, 0.5),
    "blade": (0.5, 0.25, 1.0, 0.5),
    "ground": (0.5, 0.0, 0.75, 0.25),
    "petal": (0.75, 0.0, 1.0, 0.25),
}


def bush(p: Part, rng, base, size, plant="broad", cards=9, tint=(1, 1, 1)):
    """Leaves standing out of a pot or hanging over a wall."""
    uv = LEAVES[plant]
    for i in range(cards):
        a = i * 2.4 + rng.uniform(-0.3, 0.3)
        lean = rng.uniform(0.25, 0.75)
        out = np.array([math.cos(a), math.sin(a), 0])
        up = out * math.sin(lean) + np.array([0, 0, math.cos(lean)])
        s = size * rng.uniform(0.7, 1.1) / 2
        side = np.cross(up, out + (0, 0, 0.2))
        side /= np.linalg.norm(side)
        k = rng.uniform(0.75, 1.1)
        p.card(
            np.asarray(base) + up * s * 0.95,
            side * s * (0.62 if plant == "blade" else 0.95),
            up * s,
            uv,
            tint=tuple(t * k for t in tint),
        )


def cascade(
    p: Part,
    rng,
    x0,
    x1,
    y,
    z,
    depth=0.5,
    drop=0.9,
    cards=60,
    plant="flower",
    size=0.55,
    tint=(1, 1, 1),
):
    """Bougainvillea spilling over a wall top towards the street (-y)."""
    uv = LEAVES[plant]
    for _ in range(cards):
        x = rng.uniform(x0, x1)
        t = rng.beta(1.3, 1.6)
        q = np.array(
            [
                x,
                y + depth * 0.5 - depth * 1.3 * t,
                z + 0.35 * math.sin(math.pi * min(1, t * 1.3)) - drop * t**2.2,
            ]
        )
        n = np.array(
            [rng.normal(0, 0.5), -0.5 - t + rng.normal(0, 0.35), 0.9 - t + rng.normal(0, 0.35)]
        )
        n /= np.linalg.norm(n)
        side = np.cross((0.1, 0.2, 1), n)
        side /= np.linalg.norm(side)
        up = np.cross(n, side)
        a = rng.uniform(-1.2, 1.2)
        side, up = side * math.cos(a) + up * math.sin(a), up * math.cos(a) - side * math.sin(a)
        s = size * rng.uniform(0.6, 1.15) / 2
        k = rng.uniform(0.7, 1.1)
        p.card(q, side * s, up * s, uv, tint=tuple(c * k for c in tint))


# ------------------------------------------------------------------------------- houses


def balcony(p: Part, rng, x0, x1, z, out=1.1, trim=WHITE, rail="bars", tint="#2b2d2e", things=True):
    """A slab with its railing, a drying line and pots."""
    t = 0.13
    p.box((x0, -out, z - t), (x1, 0, z), "plaster", trim, skip="YZ", density=0.8)
    p.quad(
        (x0, -out, z),
        (x1, -out, z),
        (x1, 0, z),
        (x0, 0, z),
        surface="granite",
        tint=(0.8, 0.8, 0.8),
        density=0.6,
    )
    if rail == "bars":
        for a, b in (
            ((x0 + 0.03, -0.02), (x0 + 0.03, -out + 0.03)),
            ((x0 + 0.03, -out + 0.03), (x1 - 0.03, -out + 0.03)),
            ((x1 - 0.03, -out + 0.03), (x1 - 0.03, -0.02)),
        ):
            railing(p, a, b, z, tint=tint)
    else:  # a low wall with a steel rail
        for lo, hi in (
            ((x0, -out, z), (x1, -out + 0.1, z + 0.62)),
            ((x0, -out + 0.1, z), (x0 + 0.1, 0, z + 0.62)),
            ((x1 - 0.1, -out + 0.1, z), (x1, 0, z + 0.62)),
        ):
            p.box(lo, hi, "plaster", trim, skip="z", density=0.8)
        for h in (0.78, 0.95):
            p.tube(
                [
                    (x0 + 0.05, -0.02, z + h),
                    (x0 + 0.05, -out + 0.05, z + h),
                    (x1 - 0.05, -out + 0.05, z + h),
                    (x1 - 0.05, -0.02, z + h),
                ],
                0.019,
                6,
                "steel_grey",
                "#cfd2d4",
            )
        for x in np.linspace(x0 + 0.05, x1 - 0.05, max(2, round((x1 - x0) / 0.9))):
            p.tube(
                [(x, -out + 0.05, z + 0.6), (x, -out + 0.05, z + 0.95)],
                0.015,
                6,
                "steel_grey",
                "#cfd2d4",
            )
    if things:
        for _ in range(int(rng.integers(1, 4))):
            pot(
                p,
                rng,
                rng.uniform(x0 + 0.3, x1 - 0.3),
                -out + 0.28,
                z,
                0.13,
                0.22,
                pick(rng, ["broad", "blade", "flower"]),
                pick(rng, ["#8f4c30", "#7d7a73", "#a65b39"]),
                0.55,
            )
        if x1 - x0 > 2 and rng.random() < 0.65:
            washing(p, rng, x0 + 0.25, x1 - 0.25, -out + 0.35, z + 1.95)


CLOTHES = ["#7c2f3f", "#d7cfbd", "#2f4e6e", "#c98f2e", "#4f6b4d", "#b9b4aa", "#93512f", "#5f4a72"]


def washing(p: Part, rng, x0, x1, y, z):
    """Clothes on a line, with folds."""
    p.tube([(x0, y, z), ((x0 + x1) / 2, y, z - 0.05), (x1, y, z)], 0.004, 4, "paint", "#7fa0a8")
    x = x0 + 0.1
    while x < x1 - 0.45:
        w, h = rng.uniform(0.35, 0.8), rng.uniform(0.55, 1.05)
        w = min(w, x1 - x - 0.05)
        n = 9
        s = np.linspace(0, 1, n)
        phase = rng.uniform(0, 6)
        rows = []
        for v in np.linspace(0, 1, 5):
            fold = 0.035 * (0.3 + v) * np.sin(s * 9 + phase) + 0.02 * v * np.sin(s * 21 + phase * 2)
            sag = z - 0.05 * np.sin(np.pi * (x + s * w - x0) / (x1 - x0)) - v * h
            rows.append(np.stack([x + s * w * (1 - 0.05 * v), y + fold, sag], 1))
        colour = pick(rng, CLOTHES)
        p.rings(rows, "cloth", tone(colour, 2.6), closed=False, flip=False)
        p.rings(
            [r + (0, 0.004, 0) for r in rows], "cloth", tone(colour, 2.6), closed=False, flip=True
        )
        x += w + rng.uniform(0.03, 0.25)


def house(
    p: Part,
    rng,
    w,
    floors=2,
    depth=8.0,
    colour=CREAM,
    trim=WHITE,
    rooms=(),
    style="balcony",
    rail="bars",
    base=0.35,
    storey=3.0,
    second=None,
    bars="rings",
    lit_share=0.5,
    porch=True,
    roof_things=True,
    front_door=True,
):
    """A house of the kind that lines the crosses of south Bengaluru: painted plaster, flat roof."""
    second = second or colour
    top = base + floors * storey

    def room():
        return pick(rng, rooms) if rooms and rng.random() < lit_share else None

    # plinth
    p.panel(lambda x, z: (x, -0.04, z), w, base, (), "granite", (0.75, 0.75, 0.75))
    p.quad(
        (0, -0.04, base),
        (w, -0.04, base),
        (w, 0, base),
        (0, 0, base),
        surface="granite",
        tint=(0.75, 0.75, 0.75),
        light=False,
    )
    bays = (
        [(0.0, w * 0.52), (w * 0.52, w)] if rng.random() < 0.5 else [(0.0, w * 0.45), (w * 0.45, w)]
    )
    out_bay = int(rng.integers(2)) if style == "balcony" else -1
    for f in range(floors):
        z0 = base + f * storey
        holes, todo = [], []
        for b, (a, e) in enumerate(bays):
            bw = e - a
            if f == 0 and b == 1 and front_door:
                x = a + bw * 0.18
                holes.append((x, 0.02, x + 1.05, 2.15))
                todo.append(("door", x, 0.02, 1.05, 2.13))
                if bw > 3.2:
                    x2 = x + 1.6
                    ww = min(1.3, a + bw - x2 - 0.35)
                    holes.append((x2, 0.95, x2 + ww, 2.15))
                    todo.append(("window", x2, 0.95, ww, 1.2))
            elif f > 0 and b == out_bay:
                x = a + bw * 0.5 - 0.95
                holes.append((x, 0.04, x + 0.9, 2.15))
                holes.append((x + 1.05, 0.95, x + 2.05, 2.15))
                todo += [
                    ("glassdoor", x, 0.04, 0.9, 2.11),
                    ("window0", x + 1.05, 0.95, 1.0, 1.2),
                    ("balcony", a + 0.2, 0, bw - 0.4, 0),
                ]
            else:
                ww = pick(rng, [1.2, 1.5, 1.8])
                if bw > 4.4:
                    for k in (0.27, 0.73):
                        x = a + bw * k - 0.6
                        holes.append((x, 0.9, x + 1.2, 2.15))
                        todo.append(("window", x, 0.9, 1.2, 1.25))
                else:
                    x = a + bw * 0.5 - ww / 2
                    holes.append((x, 0.9, x + ww, 2.15))
                    todo.append(("window", x, 0.9, ww, 1.25))
        paint = colour if f % 2 == 0 else second
        p.panel(
            lambda x, z, z0=z0: (x, 0, z0 + z),
            w,
            storey,
            holes,
            "plaster",
            paint,
            shift=(rng.uniform(0, 3), rng.uniform(0, 3)),
        )
        for kind, x, z, ow, oh in todo:
            sub = Part()
            if kind.startswith("window"):
                window(
                    sub,
                    rng,
                    x,
                    z,
                    ow,
                    oh,
                    room(),
                    bars,
                    trim,
                    chajja=0 if kind == "window0" else 0.5,
                )
            elif kind == "door":
                door(
                    sub,
                    x,
                    z,
                    ow,
                    oh,
                    tint=pick(rng, [(1, 1, 1), (0.7, 0.62, 0.55), (1.2, 1.05, 0.9)]),
                    trim=trim,
                )
                shade(sub, x - 0.4, x + ow + 0.4, z + oh + 0.12, 0.9, trim)
                tube_light(sub, x - 0.1, z + oh + 0.02) if porch else None
            elif kind == "glassdoor":
                window(sub, rng, x, z, ow, oh, room(), None, trim, chajja=0)
            elif kind == "balcony":
                balcony(sub, rng, x, x + ow, 0, 1.05, trim, rail)
                sub.box(
                    (x - 0.05, -1.1, storey - 0.13),
                    (x + ow + 0.05, 0, storey - 0.02),
                    "plaster",
                    trim,
                    skip="Y",
                    density=0.7,
                )
            m = np.eye(4)
            m[2, 3] = z0
            p.add(sub, m)
        # a band at every floor
        p.box(
            (0, -0.05, z0 + storey - 0.16),
            (w, 0, z0 + storey),
            "plaster",
            trim,
            skip="YxX",
            density=0.7,
        )
    # side walls, back and roof
    height = top - base + 0.95
    p.panel(
        lambda y, z: (0, depth - y, z),
        depth,
        top + 0.95,
        (),
        "plaster",
        tone(colour, 0.93),
        density=0.45,
    )
    p.panel(
        lambda y, z: (w, y, z), depth, top + 0.95, (), "plaster", tone(colour, 0.93), density=0.45
    )
    p.panel(lambda x, z: (x, 0, top + z), w, 0.95, (), "plaster", colour)
    p.box((-0.04, -0.07, top + 0.95), (w + 0.04, 0.14, top + 1.02), "concrete", light=False)
    p.quad(
        (0, 0.12, top + 0.95),
        (0, 0.12, top),
        (w, 0.12, top),
        (w, 0.12, top + 0.95),
        surface="plaster",
        tint=trim,
        density=0.3,
    )
    p.quad(
        (0, 0, top), (w, 0, top), (w, depth, top), (0, depth, top), surface="concrete", density=0.25
    )
    if roof_things:
        rx = rng.uniform(0.15, 0.55) * w
        p.box((rx, 3.2, top), (rx + 2.6, 6.4, top + 2.4), "plaster", colour, skip="z", density=0.35)
        tank(p, rx + 1.3, 4.6, top + 2.4)
    pipe(p, 0.16, 0.1, top + 0.4)
    if rng.random() < 0.8:
        cooler(p, w - 1.25, base + storey + 0.35)
    if rng.random() < 0.7:
        meter(p, w * 0.52 - 0.5, base + 1.2)
    return height


def compound(
    p: Part,
    rng,
    w,
    height=1.35,
    colour=CREAM,
    gate_at=0.55,
    gate_w=2.9,
    gate_surface="steel_green",
    lamp=False,
    coping=True,
    open_by=0.0,
    plate=None,
    tint=(1, 1, 1),
):
    """The wall and gate between a house and the footpath, along x at y = 0 (0.2 m thick)."""
    g0 = w * gate_at - gate_w / 2
    g1 = g0 + gate_w
    for x0, x1 in ((0.0, g0 - 0.36), (g1 + 0.36, w)):
        if x1 - x0 < 0.2:
            continue
        shift = (rng.uniform(0, 3), rng.uniform(0, 3))
        p.panel(
            lambda x, z, x0=x0: (x0 + x, 0, z),
            x1 - x0,
            height,
            (),
            "plaster",
            colour,
            density=1.3,
            shift=shift,
        )
        p.panel(
            lambda x, z, x1=x1: (x1 - x, 0.2, z),
            x1 - x0,
            height,
            (),
            "plaster",
            colour,
            density=0.5,
            shift=shift,
        )
        if coping:
            p.box((x0, -0.04, height), (x1, 0.24, height + 0.05), "concrete", density=0.8)
        else:
            p.quad(
                (x0, 0, height),
                (x1, 0, height),
                (x1, 0.2, height),
                (x0, 0.2, height),
                surface="plaster",
                tint=colour,
            )
    pillar(p, g0 - 0.18, 0.1, 0.36, height + 0.32, colour, lamp)
    pillar(p, g1 + 0.18, 0.1, 0.36, height + 0.32, colour, lamp)
    m = np.eye(4)
    m[1, 3] = 0.1
    leaf = Part()
    gate(leaf, g0, g1, height + 0.15, gate_surface, tint, open_by)
    p.add(leaf, m)
    if plate:
        x = g1 + 0.05
        p.box(
            (x, -0.105, height - 0.32),
            (x + 0.26, -0.08, height - 0.14),
            "granite",
            (0.35, 0.35, 0.35),
            skip="Y",
            light=False,
        )
        u0, v0, u1, v1 = plate
        p.quad(
            (x, -0.107, height - 0.32),
            (x + 0.26, -0.107, height - 0.32),
            (x + 0.26, -0.107, height - 0.14),
            (x, -0.107, height - 0.14),
            surface="sign",
            uv=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
            light=False,
        )
    return g0, g1


# ------------------------------------------------------------------------------- street furniture


def street_lamp(p: Part, height=7.4, arm=1.7, tint="#9aa0a3"):
    """A tapered steel pole with one arm towards -y and a flat LED head. Returns the lamp's place."""
    p.box((-0.24, -0.24, 0), (0.24, 0.24, 0.12), "concrete", light=False, skip="z")
    t = np.array(
        [0.0, 0.02, 0.06, 0.13, 0.25, 0.4, 0.6, 0.8, 1.0]
    )  # closer at the foot, where the light changes
    p.tube(
        [(0, 0, 0.245 + k * (height - 0.745)) for k in t],
        0.085 - 0.04 * t,
        10,
        "steel_grey",
        tint,
        caps=False,
    )
    p.lathe([(0.12, 0.125), (0.12, 0.2), (0.084, 0.24)], sides=10, surface="steel_grey", tint=tint)
    a = np.linspace(0, math.pi / 2, 7)
    bend = [(0, -0.5 * (1 - math.cos(k)), height - 0.55 + 0.5 * math.sin(k)) for k in a]
    p.tube([(0, 0, height - 0.6), *bend, (0, -arm, height + 0.02)], 0.03, 8, "steel_grey", tint)
    head = (0, -arm - 0.22, height + 0.02)
    p.rounded_box(
        (-0.13, -arm - 0.52, height - 0.02),
        (0.13, -arm + 0.08, height + 0.07),
        0.03,
        "paint",
        "#7d8285",
        2,
    )
    lit(
        p,
        (-0.10, -arm - 0.05, height - 0.026),
        (0.10, -arm - 0.05, height - 0.026),
        (0.10, -arm - 0.48, height - 0.026),
        (-0.10, -arm - 0.48, height - 0.026),
        (60.0, 47.0, 31.0),
    )
    p.box(
        (-0.07, -0.13, 1.0), (0.07, -0.07, 1.35), "steel_grey", tint, light=False
    )  # the switch box
    for z in (2.35, 2.45):
        p.tube(
            [(0.075, 0, z), (0, 0.075, z), (-0.075, 0, z), (0, -0.075, z), (0.075, 0, z)],
            0.006,
            4,
            "steel_black",
        )
    return head


def power_pole(p: Part, height=8.6):
    """A square concrete pole with cross-arms, insulators and a junction box."""
    levels = [
        0.0,
        0.12,
        0.4,
        1.1,
        1.9,
        2.45,
        3.3,
        3.75,
        4.9,
        6.6,
        height,
    ]  # none behind the junction box
    n = len(levels) - 1
    for i, (z0, z1) in enumerate(zip(levels, levels[1:], strict=False)):
        s0, s1 = 0.15 - 0.06 * z0 / height, 0.15 - 0.06 * z1 / height
        ring = lambda s, z: [(s, s * 0.8, z), (-s, s * 0.8, z), (-s, -s * 0.8, z), (s, -s * 0.8, z)]
        p.rings(
            [ring(s0, z0), ring(s1, z1)], "concrete", closed=True, smooth=False, caps=i == n - 1
        )
    ends = []
    for z, w in ((height - 0.35, 0.85), (height - 1.05, 0.65)):
        p.box((-w, -0.12, z), (w, -0.06, z + 0.07), "steel_grey", light=False)
        for x in (-w + 0.08, -w * 0.4, w * 0.4, w - 0.08):
            p.lathe(
                [
                    (0.012, 0),
                    (0.035, 0.03),
                    (0.02, 0.05),
                    (0.04, 0.08),
                    (0.02, 0.1),
                    (0.03, 0.13),
                    (0.001, 0.15),
                ],
                (x, -0.09, z + 0.07),
                8,
                "paint",
                "#5e3a2a",
            )
            ends.append((x, -0.09, z + 0.2))
    p.box((-0.2, -0.34, 2.6), (0.2, -0.1, 3.15), "steel_grey", light=False)
    p.tube([(0.1, -0.12, 3.1), (0.13, -0.1, height - 1.1)], 0.02, 5, "paint", "#17181a")
    return ends


def wire(p: Part, a, b, sag=0.35, r=0.007, steps=9):
    """A hanging cable."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = np.linspace(0, 1, steps)
    path = a + (b - a) * t[:, None]
    path[:, 2] -= sag * 4 * t * (1 - t)
    p.tube(path, r, 3, "wire", "#0d0d0e", caps=False)


def feeder_box(p: Part):
    """The electricity cabinet on the footpath."""
    p.box((-0.55, -0.22, 0), (0.55, 0.22, 0.28), "concrete", skip="z")
    p.box((-0.5, -0.18, 0.28), (0.5, 0.18, 1.35), "steel_green", (1.5, 1.45, 1.3), skip="z")
    p.box((-0.54, -0.22, 1.35), (0.54, 0.22, 1.40), "steel_green", (1.5, 1.45, 1.3), light=False)
    p.box((-0.004, -0.186, 0.32), (0.004, -0.18, 1.32), "steel_black", light=False, skip="Y")
    for x in (-0.06, 0.06):
        p.box(
            (x - 0.012, -0.21, 0.78), (x + 0.012, -0.18, 0.92), "steel_grey", light=False, skip="Y"
        )
    for x in (-0.38, 0.18):
        for i in range(5):
            p.box(
                (x, -0.187, 1.08 + i * 0.035),
                (x + 0.2, -0.18, 1.095 + i * 0.035),
                "steel_black",
                light=False,
                skip="Y",
            )


def bench(p: Part, w=1.6):
    """Granite bench."""
    p.box((-w / 2, -0.2, 0.42), (w / 2, 0.2, 0.5), "granite", light=False)
    for x in (-w / 2 + 0.15, w / 2 - 0.35):
        p.box(
            (x, -0.17, 0), (x + 0.2, 0.17, 0.42), "granite", (0.8, 0.8, 0.8), light=False, skip="zZ"
        )


def manhole(p: Part, r=0.31):
    """A cast-iron cover, level with the road."""
    p.lathe(
        [(r + 0.07, 0.002), (r + 0.06, 0.012), (r + 0.005, 0.012), (r, 0.004)],
        sides=28,
        surface="concrete",
        tint=(0.8, 0.8, 0.8),
    )
    p.lathe(
        [(r, 0.004), (r - 0.012, 0.012), (0.001, 0.012)],
        sides=28,
        surface="steel_black",
        tint=(1.3, 1.25, 1.2),
    )
    for i in range(-4, 5):
        for j in range(-4, 5):
            x, y = i * 0.062, j * 0.062
            if math.hypot(x, y) < r - 0.05:
                p.box(
                    (x - 0.018, y - 0.018, 0.012),
                    (x + 0.018, y + 0.018, 0.017),
                    "steel_black",
                    (1.6, 1.5, 1.4),
                    skip="z",
                    light=False,
                )
