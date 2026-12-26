"""Things with a job on the dashboard, the weather models and the VIGILIA mark.

Every object stands on z = 0 with its front towards the viewer (-Y). Parts that move on the website are
separate meshes named after what they do (`Vane_Arrow`, `Vane_Cups`, `Compass_Needle`).
"""

from __future__ import annotations

import math

import bmesh
import numpy as np
from coast import arch, materials, vary
from common import (
    bake_shade,
    box,
    from_bmesh,
    join,
    lathe,
    link,
    mesh_object,
    mix,
    paint,
    sharpen,
    tube,
)
from mathutils import Vector
from sculpt import Shape, build


def outline(name, points, depth, mat, bevel=0.0, segments=2):
    """A flat shape in the XZ plane pushed back to `depth`, with soft edges."""
    bm = bmesh.new()
    front = [bm.verts.new((x, -depth / 2, z)) for x, z in points]
    face = bm.faces.new(front)
    out = bmesh.ops.extrude_face_region(bm, geom=[face])
    bmesh.ops.translate(
        bm, vec=(0, depth, 0), verts=[v for v in out["geom"] if isinstance(v, bmesh.types.BMVert)]
    )
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        edges = [e for e in bm.edges if e.calc_face_angle(0) > 0.6]
        bmesh.ops.bevel(
            bm,
            geom=edges,
            offset=bevel,
            segments=segments,
            profile=0.6,
            affect="EDGES",
            clamp_overlap=True,
        )
    obj = from_bmesh(name, bm, mat)
    sharpen(obj, 40)
    return obj


def move(objects, by):
    for o in objects:
        o.location += Vector(by)
    return objects


def signpost(m):
    """Nearby help: three boards pointing different ways."""
    post = tube("Post", [(0, 0, -0.1), (0, 0, 2.25)], [0.085, 0.07], 10, m["wood"])
    paint(post, vary("teak", 0.3, 1, 3))
    parts, metal = [post], []
    cap = lathe("Cap", [(0.09, 2.24), (0.1, 2.28), (0.05, 2.36), (0, 2.38)], 12, m["metal"])
    paint(cap, "brass")
    metal.append(cap)
    boards = ((1.92, 1, "evergreen", 0.16), (1.5, -1, "limewash", -0.2), (1.1, 1, "tile", 0.05))
    for z, way, colour, yaw in boards:
        w = 0.98
        b = outline(
            "Board",
            [
                (-0.22 * way, -0.15),
                (w * way, -0.15),
                ((w + 0.2) * way, 0),
                (w * way, 0.15),
                (-0.22 * way, 0.15),
            ][::way],
            0.055,
            m["paint"],
            0.012,
        )
        b.location, b.rotation_euler = (0, -0.1, z), (0, 0, yaw)
        paint(b, vary(colour, 0.22, z, 4))
        parts.append(b)
        for x in (0.32, 0.5, 0.68):
            line = box(
                "Line",
                (0.11, 0.02, 0.035),
                (x * way, -0.135 - math.sin(yaw) * -x * way, z),
                m["paint"],
                bevel=0.0,
                rotation=(0, 0, yaw),
            )
            line.location = Vector((0, -0.1, z)) + Vector(
                (
                    math.cos(yaw) * x * way + math.sin(yaw) * 0.03,
                    math.sin(yaw) * x * way - math.cos(yaw) * 0.03,
                    0,
                )
            )
            paint(line, "cream" if colour != "limewash" else "evergreen")
            parts.append(line)
    stones = [
        box(
            "Stone",
            (0.3, 0.26, 0.18),
            (math.cos(a) * 0.2, math.sin(a) * 0.2, 0.05),
            m["matte"],
            bevel=0.05,
            rotation=(0, 0, a),
        )
        for a in (0.4, 1.7, 3.0, 4.3, 5.5)
    ]
    for i, s in enumerate(stones):
        paint(s, vary("#b9ab92", 0.35, i))
    bake_shade([*parts, *stones], strength=0.7, distance=0.6)
    return [join("Signpost", [*parts, *stones]), join("Signpost_Metal", metal)]


def logbook(m):
    """Activity: the keeper's open book on a slanted stand."""
    parts = []
    for x in (-0.36, 0.36):
        leg = box("Leg", (0.08, 0.4, 0.95), (x, 0, 0.47), m["wood"], bevel=0.02)
        paint(leg, vary("teak_dark", 0.3, x, 3))
        parts.append(leg)
    foot = box("Foot", (0.98, 0.56, 0.08), (0, 0, 0.04), m["wood"], bevel=0.02)
    tilt = math.radians(26)
    top = box("Top", (1.02, 0.72, 0.06), (0, 0, 1.0), m["wood"], bevel=0.02, rotation=(tilt, 0, 0))
    lip = box(
        "Lip", (1.02, 0.05, 0.1), (0, -0.33, 0.87), m["wood"], bevel=0.015, rotation=(tilt, 0, 0)
    )
    for o in (foot, top, lip):
        paint(o, vary("teak", 0.3, 2, 3))
        parts.append(o)
    cover = box(
        "Cover",
        (0.84, 0.56, 0.035),
        (0, 0.0, 1.055),
        m["paint"],
        bevel=0.012,
        rotation=(tilt, 0, 0),
    )
    paint(cover, "evergreen")
    parts.append(cover)
    verts, faces = [], []
    nx, ny = 16, 2
    for j in range(ny + 1):
        for i in range(nx + 1):
            u = -1 + 2 * i / nx
            lift = 0.075 * (1 - abs(abs(u) - 0.42) * 1.6) * (abs(u) > 0.02) + 0.012
            y, z = -0.26 + 0.52 * j / ny, lift
            verts.append(
                (
                    u * 0.39,
                    y * math.cos(tilt) - z * math.sin(tilt),
                    1.075 + y * math.sin(tilt) + z * math.cos(tilt),
                )
            )
    n = nx + 1
    faces = [
        (j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i)
        for j in range(ny)
        for i in range(nx)
    ]
    pages = mesh_object("Pages", verts, faces, m["matte"])
    paint(pages, lambda p: mix("cream", "#d9cbae", 0.8 if abs(p.x) < 0.05 else 0.1))
    parts.append(pages)
    for side in (-1, 1):
        for k in range(5):
            y = 0.17 - k * 0.075
            line = box(
                "Ink",
                (0.24 if k % 2 else 0.27, 0.012, 0.004),
                (
                    side * 0.2,
                    y * math.cos(tilt) - 0.082 * math.sin(tilt),
                    1.084 + y * math.sin(tilt) + 0.078 * math.cos(tilt),
                ),
                m["matte"],
                bevel=0.0,
                rotation=(tilt, 0, 0),
            )
            paint(line, "#4a5a55")
            parts.append(line)
    ribbon = box(
        "Ribbon",
        (0.035, 0.34, 0.006),
        (0.02, -0.26, 0.985),
        m["paint"],
        bevel=0.0,
        rotation=(tilt + 0.1, 0, 0.05),
    )
    paint(ribbon, "gold")
    parts.append(ribbon)
    bake_shade(parts, strength=0.7, distance=0.5)
    return [join("Logbook", parts)]


def compass(m):
    """Settings: a brass compass on a turned stand; the needle moves on its own."""
    stand = lathe(
        "Stand",
        [
            (0.36, 0),
            (0.36, 0.07),
            (0.27, 0.13),
            (0.13, 0.22),
            (0.1, 0.5),
            (0.13, 0.72),
            (0.24, 0.83),
            (0.36, 0.88),
            (0.36, 0.93),
            (0, 0.93),
        ],
        28,
        m["wood"],
    )
    paint(stand, vary("teak", 0.3, 5, 3))
    bowl = lathe(
        "Bowl",
        [(0.33, 0.92), (0.4, 0.97), (0.42, 1.06), (0.42, 1.12), (0.37, 1.13), (0.36, 1.07)],
        32,
        m["metal"],
    )
    paint(bowl, "brass")
    face = lathe("Face", [(0.365, 1.07), (0, 1.075)], 32, m["matte"])
    paint(face, "cream")
    marks = []
    for k in range(8):
        a = math.pi * k / 4
        t = box(
            "Mark",
            (0.022 if k % 2 else 0.04, 0.1 if k % 2 else 0.14, 0.006),
            (math.sin(a) * 0.27, math.cos(a) * 0.27, 1.08),
            m["paint"],
            bevel=0.0,
            rotation=(0, 0, -a),
        )
        paint(t, "tile" if k == 0 else "evergreen")
        marks.append(t)
    needle = outline(
        "Needle", [(0, 0.24), (0.05, 0), (0, -0.24), (-0.05, 0)], 0.016, m["paint"], 0.004, 1
    )
    paint(needle, lambda p: "tile" if p.z > 0.0 else "#3b474a")
    needle.rotation_euler = (-math.pi / 2, 0, 0)
    needle.location = (0, 0, 1.1)
    bake_shade([stand, face, *marks], strength=0.6, distance=0.5)
    needle_obj = join("Compass_Needle", [needle])
    needle_obj.data.transform(__import__("mathutils").Matrix.Translation((0, 0, -1.1)))
    needle_obj.location = (0, 0, 1.1)
    return [join("Compass", [stand, face, *marks]), join("Compass_Metal", [bowl]), needle_obj]


def lantern_parts(m, s=1.0):
    """The signature: a brass storm lantern with an evergreen cap."""
    base = lathe(
        "Base",
        [(0, 0), (0.2, 0), (0.21, 0.03), (0.19, 0.07), (0.15, 0.1), (0.15, 0.14), (0, 0.14)],
        24,
        m["metal"],
    )
    top = lathe(
        "Top",
        [
            (0.15, 0.52),
            (0.19, 0.53),
            (0.19, 0.56),
            (0.12, 0.62),
            (0.1, 0.68),
            (0.12, 0.7),
            (0.04, 0.77),
            (0, 0.78),
        ],
        24,
        m["paint"],
    )
    glass = lathe(
        "Pane",
        [(0.11, 0.14), (0.155, 0.24), (0.16, 0.36), (0.13, 0.48), (0.12, 0.52)],
        24,
        m["glass"],
    )
    flame = lathe(
        "Flame",
        [(0, 0.17), (0.045, 0.2), (0.062, 0.26), (0.045, 0.34), (0.018, 0.41), (0, 0.45)],
        12,
        m["glow"],
    )
    metal = [base]
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        metal.append(
            tube(
                "Bar",
                [
                    (0.17 * math.cos(a), 0.17 * math.sin(a), 0.1),
                    (0.2 * math.cos(a), 0.2 * math.sin(a), 0.32),
                    (0.165 * math.cos(a), 0.165 * math.sin(a), 0.54),
                ],
                0.011,
                5,
                m["metal"],
            )
        )
    handle = tube(
        "Handle",
        [(0.2 * math.cos(a), 0, 0.5 + 0.42 * math.sin(a)) for a in np.linspace(0, math.pi, 15)],
        0.012,
        6,
        m["metal"],
    )
    metal.append(handle)
    for o in metal:
        paint(o, "brass")
    paint(top, "evergreen")
    paint(glass, (1, 1, 1))
    paint(flame, (1, 1, 1))
    parts = {"metal": metal, "paint": [top], "glass": [glass], "glow": [flame]}
    for group in parts.values():
        for o in group:
            o.data.transform(__import__("mathutils").Matrix.Scale(s, 4))
    return parts


def lantern(m):
    """Start a walk: the lantern on a stone."""
    stone = build(
        "Stone",
        Shape()
        .ball((0, 0, 0.18), (0.42, 0.36, 0.3), "limewash_shade")
        .ball((0, 0, 31.4), 31, cut=True, melt=0.06),
        detail=0.05,
        target=420,
        mat=m["matte"],
    )
    paint(stone, vary("#b9ab92", 0.4, 3, 3))
    parts = lantern_parts(m, 1.35)
    for group in parts.values():
        move(group, (0, 0, 0.39))
    bake_shade([stone], strength=0.6, distance=0.4)
    return [
        join("Lantern_Stone", [stone]),
        join("Lantern_Metal", parts["metal"]),
        join("Lantern_Cap", parts["paint"]),
        join("Lantern_Glass", parts["glass"]),
        join("Lantern_Glow", parts["glow"]),
    ]


def vane(m):
    """Weather: an arrow that turns into the wind and cups that spin with its speed."""
    mast = tube("Mast", [(0, 0, 0), (0, 0, 2.3)], [0.055, 0.03], 8, m["wood"])
    paint(mast, "limewash")
    collar = lathe("Collar", [(0.05, 1.5), (0.08, 1.53), (0.05, 1.57)], 12, m["metal"])
    paint(collar, "brass")
    arrow = [
        tube("Shaft", [(0, -0.5, 0), (0, 0.42, 0)], 0.016, 6, m["metal"]),
        outline("Tip", [(0, 0.16), (-0.09, 0), (0.09, 0)], 0.02, m["metal"], 0.004, 1),
        outline(
            "Tail", [(0, 0), (0.26, 0.12), (0.3, 0), (0.26, -0.12)], 0.016, m["paint"], 0.004, 1
        ),
    ]
    arrow[1].rotation_euler, arrow[1].location = (math.pi / 2, 0, 0), (0, -0.5, 0)
    arrow[2].rotation_euler, arrow[2].location = (0, 0, math.pi / 2), (0, 0.2, 0)
    paint(arrow[0], "brass")
    paint(arrow[1], "brass")
    paint(arrow[2], "evergreen")
    cups = [
        tube("Arm", [(0, 0, 0), (0.3 * math.cos(a), 0.3 * math.sin(a), 0)], 0.01, 5, m["metal"])
        for a in (0, 2.094, 4.189)
    ]
    for a in (0, 2.094, 4.189):
        c = lathe("Cup", [(0.085, 0), (0.075, 0.045), (0.045, 0.075), (0, 0.086)], 12, m["metal"])
        c.rotation_euler, c.location = (
            (math.pi / 2, 0, a),
            (0.3 * math.cos(a), 0.3 * math.sin(a), 0),
        )
        cups.append(c)
    for o in cups:
        paint(o, "brass")
    a, c = join("Vane_Arrow", arrow), join("Vane_Cups", cups)
    a.location, c.location = (0, 0, 1.9), (0, 0, 2.3)
    return [join("Vane", [mast]), join("Vane_Metal", [collar]), a, c]


def signal(m):
    """Is now a good time to walk: three lamps on a mast. Each has its own shape as well as its colour."""

    def plate(name, w, h, z, depth, y, mat, r=0.09):
        ring = []
        for cx, cz, start in (
            (w / 2 - r, h / 2 - r, 0),
            (r - w / 2, h / 2 - r, 90),
            (r - w / 2, r - h / 2, 180),
            (w / 2 - r, r - h / 2, 270),
        ):
            for step in range(5):
                a = math.radians(start + step * 22.5)
                ring.append((cx + r * math.cos(a), cz + r * math.sin(a)))
        o = outline(name, ring[::-1], depth, mat, 0.012)
        o.location = (0, y, z)
        return o

    def regular(sides, radius, turn=0.0):
        return [
            (
                radius * math.sin(turn + k * 2 * math.pi / sides),
                radius * math.cos(turn + k * 2 * math.pi / sides),
            )
            for k in range(sides)
        ]

    mast = tube("Mast", [(0, 0.1, -0.15), (0, 0.1, 3.3)], [0.085, 0.07], 10, m["wood"])
    paint(mast, vary("teak", 0.3, 4, 3))
    back = plate("Back", 0.66, 2.02, 2.32, 0.06, 0.03, m["paint"])
    front = plate("Front", 0.56, 1.92, 2.32, 0.05, -0.02, m["paint"])
    paint(back, vary("evergreen", 0.18, 2, 3))
    paint(front, vary("limewash", 0.12, 3, 3))
    parts, metal = [mast, back, front], []
    for side in (-1, 1):
        roof = box(
            "Roof",
            (0.5, 0.36, 0.045),
            (side * 0.2, -0.02, 3.42),
            m["paint"],
            bevel=0.014,
            rotation=(0, side * math.radians(30), 0),
        )
        paint(roof, vary("tile", 0.25, side, 4))
        stay = tube("Stay", [(0, 0.1, 1.25), (side * 0.52, 0.34, -0.1)], 0.022, 6, m["wood"])
        paint(stay, "teak_dark")
        parts += [roof, stay]
    for k in range(6):
        a = k * math.pi / 3
        stone = box(
            "Stone",
            (0.26, 0.22, 0.16),
            (math.cos(a) * 0.2, 0.1 + math.sin(a) * 0.2, 0.04),
            m["matte"],
            bevel=0.05,
            rotation=(0, 0, a),
        )
        paint(stone, vary("#b9ab92", 0.35, k))
        parts.append(stone)
    lamps = []
    for name, z, shape in (
        ("Signal_Wait", 2.92, regular(8, 0.19, math.pi / 8)),  # an octagon, as on a stop sign
        ("Signal_Care", 2.29, regular(3, 0.21)),  # a triangle, as on a warning sign
        ("Signal_Fine", 1.72, regular(20, 0.17)),  # a circle
    ):
        bezel = outline("Bezel", [(x * 1.22, y * 1.22) for x, y in shape], 0.05, m["metal"], 0.01)
        bezel.location = (0, -0.055, z)
        paint(bezel, "brass")
        metal.append(bezel)
        lamp = outline(name, shape, 0.1, m["glow"], 0.03, 3)
        lamp.location = (0, -0.1, z)
        paint(lamp, (1, 1, 1))
        lamps.append(join(name, [lamp]))
    bake_shade(parts, strength=0.7, distance=0.6)
    return [join("Signal", parts), join("Signal_Metal", metal), *lamps]


def weather(m):
    """Weather, in the same soft shapes: sun, moon, cloud, drop, bolt and mist."""
    out = []
    sun = [
        lathe(
            "Disc", [(0, -0.16), (0.24, -0.12), (0.34, 0), (0.24, 0.12), (0, 0.16)], 28, m["glow"]
        )
    ]
    for k in range(10):
        a = 2 * math.pi * k / 10
        ray = box(
            "Ray",
            (0.075, 0.08, 0.17),
            (0.5 * math.cos(a), 0, 0.5 * math.sin(a)),
            m["glow"],
            bevel=0.03,
            rotation=(0, -a + math.pi / 2, 0),
        )
        sun.append(ray)
    sun[0].rotation_euler = (math.pi / 2, 0, 0)
    for o in sun:
        paint(o, "gold")
    out.append(join("Wx_Sun", sun))
    r, d = 0.46, 0.2
    a0 = math.radians(52)
    big = [(r * math.cos(a), r * math.sin(a)) for a in np.linspace(a0, 2 * math.pi - a0, 26)]
    cx = d + 0.1
    r2 = math.hypot(r * math.cos(a0) - cx, r * math.sin(a0))
    b0 = math.atan2(r * math.sin(a0), r * math.cos(a0) - cx)
    small = [
        (cx + r2 * math.cos(a), r2 * math.sin(a))
        for a in np.linspace(-b0 + 2 * math.pi, b0, 18)[1:-1]
    ]
    moon = outline("Wx_Moon", [*big, *small][::-1], 0.18, m["glow"], 0.05, 3)
    paint(moon, "#f3e6c0")
    out.append(moon)
    puff = (
        Shape()
        .ball((0, 0, 0), (0.42, 0.24, 0.2), "cloud")
        .ball((-0.3, 0, -0.03), 0.2, "cloud", melt=0.05)
        .ball((0.32, 0, -0.03), 0.19, "cloud", melt=0.05)
        .ball((-0.1, 0, 0.16), 0.24, "cloud", melt=0.05)
        .ball((0.17, 0, 0.12), 0.18, "cloud", melt=0.05)
        .ball((0, 0, -10.18), 10, cut=True, melt=0.03)
    )
    c = build("Wx_Cloud", puff, detail=0.035, target=900, mat=m["matte"])
    paint(c, lambda p: mix("#c3ccd0", "cloud", max(0, min(1, 0.45 + p.z * 1.6))))
    out.append(c)
    drop = lathe(
        "Wx_Drop",
        [(0, -0.12), (0.06, -0.1), (0.085, -0.04), (0.06, 0.04), (0.02, 0.12), (0, 0.16)],
        14,
        m["paint"],
    )
    paint(drop, "#5b93ab")
    out.append(drop)
    bolt = outline(
        "Wx_Bolt",
        [
            (0.06, 0.3),
            (-0.14, -0.04),
            (-0.01, -0.04),
            (-0.07, -0.32),
            (0.15, 0.06),
            (0.02, 0.06),
            (0.13, 0.3),
        ][::-1],
        0.08,
        m["glow"],
        0.012,
        1,
    )
    paint(bolt, "gold")
    out.append(bolt)
    bars = []
    for i, (w, x) in enumerate(((0.8, 0.04), (0.95, -0.03), (0.7, 0.06))):
        b = tube(
            "Bar",
            [(x - w / 2, 0, 0.16 - i * 0.16), (x + w / 2, 0, 0.16 - i * 0.16)],
            0.05,
            10,
            m["matte"],
        )
        paint(b, "#cfd6d6")
        bars.append(b)
    out.append(join("Wx_Mist", bars))
    return out


def mark(m):
    """The VIGILIA mark in the round: the V as a harbour lamp, with its light where the arms meet."""
    s = 0.05
    pts = [(3, 3), (12, 3), (20, 21), (28, 3), (37, 3), (24, 31), (16, 31)]
    shape = [((x - 20) * s, (17 - y) * s) for x, y in pts]
    letter = outline("Letter", shape[::-1], 0.3, m["paint"], 0.045, 3)
    paint(letter, lambda p: mix("evergreen", "evergreen_dark", 0.35 - p.z * 0.4))
    glow = lathe(
        "Glow",
        [(0, -0.15), (0.1, -0.13), (0.15, -0.03), (0.12, 0.09), (0.05, 0.2), (0, 0.26)],
        18,
        m["glow"],
        location=(0, 0, 0.42),
    )
    paint(glow, (1, 1, 1))
    cup = lathe(
        "Cup",
        [(0, -0.2), (0.12, -0.19), (0.17, -0.12), (0.16, -0.09), (0, -0.1)],
        20,
        m["metal"],
        location=(0, 0, 0.4),
    )
    cap = lathe(
        "Cap",
        [(0.12, 0.24), (0.19, 0.24), (0.15, 0.31), (0.05, 0.38), (0, 0.39)],
        20,
        m["metal"],
        location=(0, 0, 0.42),
    )
    bars = [
        tube(
            "Bar",
            [
                (0.15 * math.cos(a), 0.15 * math.sin(a), 0.28),
                (0.17 * math.cos(a), 0.17 * math.sin(a), 0.67),
            ],
            0.012,
            5,
            m["metal"],
        )
        for a in (0.785, 2.356, 3.927, 5.498)
    ]
    for o in [cup, cap, *bars]:
        paint(o, "brass")
    float_ring = lathe(
        "Float",
        [(0.44, -0.9), (0.62, -0.88), (0.68, -0.76), (0.62, -0.64), (0.44, -0.62), (0.3, -0.76)],
        32,
        m["paint"],
        closed=True,
    )
    paint(
        float_ring,
        lambda p: "tile" if (math.degrees(math.atan2(p.y, p.x)) + 22) % 90 < 45 else "cream",
    )
    bake_shade([letter, float_ring], strength=0.5, distance=0.5, ground=False)
    return [
        join("Mark", [letter]),
        join("Mark_Metal", [cup, cap, *bars]),
        join("Mark_Glow", [glow]),
        join("Mark_Float", [float_ring]),
    ]


def build_dashboard():
    m = materials()
    return {
        "Signpost": signpost(m),
        "Logbook": logbook(m),
        "Compass": compass(m),
        "Lantern": lantern(m),
        "Vane": vane(m),
        "Signal": signal(m),
        "Weather": weather(m),
    }


def build_brand():
    m = materials()
    return {"Mark": mark(m)}


__all__ = ["arch", "build_brand", "build_dashboard", "lantern_parts", "link"]
