"""What is parked in the street: an auto-rickshaw, a scooter, and a car and a scooter under covers.

Bodies are distance fields evaluated on a grid with numpy and turned into meshes by OpenVDB (part of
Blender). The covers are real cloth: Blender drops a sheet on the shape below and lets it settle.
Each result is written to ``assets/textures/props/<name>.npz`` for ``street.py``. No maker's marks.

    blender --background --factory-startup --python scripts/street/vehicles.py -- [names]
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import bpy
import numpy as np
import openvdb

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from kit import INDEX, Part, lin  # noqa: E402

OUT = HERE.parents[1] / "assets" / "textures" / "props"


# ------------------------------------------------------------------------------- distance fields


def length(*v):
    return np.sqrt(sum(a * a for a in v))


def ball(p, c, r):
    r = np.broadcast_to(np.asarray(r, float), (3,))
    q = [(p[i] - c[i]) / r[i] for i in range(3)]
    k0 = length(*q)
    k1 = length(*[q[i] / r[i] for i in range(3)])
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)


def rbox(p, c, half, r=0.02, turn=0.0):
    """A box with rounded edges, turned about x by ``turn``."""
    x, y, z = p[0] - c[0], p[1] - c[1], p[2] - c[2]
    if turn:
        co, si = math.cos(turn), math.sin(turn)
        y, z = y * co + z * si, z * co - y * si
    q = [np.abs(v) - (h - r) for v, h in zip((x, y, z), half, strict=True)]
    return (
        length(*[np.maximum(v, 0) for v in q])
        + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0)
        - r
    )


def rod(p, a, b, r0, r1=None):
    r1 = r0 if r1 is None else r1
    a, b = np.asarray(a, float), np.asarray(b, float)
    ab = b - a
    t = np.clip(sum((p[i] - a[i]) * ab[i] for i in range(3)) / (ab @ ab), 0, 1)
    return length(*[p[i] - a[i] - ab[i] * t for i in range(3)]) - (r0 + (r1 - r0) * t)


def wheel(p, c, radius, tyre):
    """A tyre standing in the y-z plane."""
    q = length(p[1] - c[1], p[2] - c[2]) - (radius - tyre)
    return length(q, (p[0] - c[0]) * 0.92) - tyre


def disc(p, c, radius, half, r=0.008):
    q = [length(p[1] - c[1], p[2] - c[2]) - (radius - r), np.abs(p[0] - c[0]) - (half - r)]
    return (
        length(np.maximum(q[0], 0), np.maximum(q[1], 0)) + np.minimum(np.maximum(q[0], q[1]), 0) - r
    )


def curve(y, knots):
    """A smooth line through (y, value) knots."""
    ks, vs = np.array(knots, float).T
    i = np.clip(np.searchsorted(ks, y) - 1, 0, len(ks) - 2)
    t = np.clip((y - ks[i]) / (ks[i + 1] - ks[i]), 0, 1)
    return vs[i] + (vs[i + 1] - vs[i]) * t * t * (3 - 2 * t)


def loft(p, y0, y1, wide, low, high, n=3.2):
    """A body with a rounded section whose width, floor and roof change along y."""
    y = p[1]
    w, lo, hi = curve(y, wide), curve(y, low), curve(y, high)
    zc, h = (lo + hi) / 2, np.maximum((hi - lo) / 2, 1e-3)
    k = (np.abs(p[0] / w) ** n + np.abs((p[2] - zc) / h) ** n) ** (1 / n)
    d = (k - 1) * np.minimum(w, h)
    return np.maximum(d, np.maximum(y0 - y, y - y1))


def melt(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)


def cut(a, b, k=0.0):
    if k <= 0:
        return np.maximum(a, -b)
    return -melt(-a, b, k)


def mesh(field, low, high, step, target):
    """The surface of a field as (points, triangles), thinned to about ``target`` triangles."""
    low, high = np.asarray(low, float) - 3 * step, np.asarray(high, float) + 3 * step
    n = np.ceil((high - low) / step).astype(int) + 1
    axes = [low[i] + np.arange(n[i]) * step for i in range(3)]
    grid = np.meshgrid(*axes, indexing="ij")
    v = np.clip(field(grid), -3 * step, 3 * step).astype(np.float32)
    g = openvdb.FloatGrid(3 * step)
    g.copyFromArray(v)
    pts, tris, quads = g.convertToPolygons(isovalue=0.0, adaptivity=0.0)
    pts = pts * step + low
    faces = [tuple(int(i) for i in f[::-1]) for f in [*quads, *tris]]
    me = bpy.data.meshes.new("body")
    me.from_pydata(pts.tolist(), [], faces)
    me.validate()
    ob = bpy.data.objects.new("body", me)
    bpy.context.scene.collection.objects.link(ob)
    count = sum(len(f) - 2 for f in faces)
    if count > target:
        m = ob.modifiers.new("thin", "DECIMATE")
        m.ratio = target / count
    return finished(ob)


def finished(ob):
    graph = bpy.context.evaluated_depsgraph_get()
    done = bpy.data.meshes.new_from_object(ob.evaluated_get(graph))
    done.calc_loop_triangles()
    pts = np.empty(len(done.vertices) * 3, np.float32)
    done.vertices.foreach_get("co", pts)
    tri = np.empty(len(done.loop_triangles) * 3, np.int32)
    done.loop_triangles.foreach_get("vertices", tri)
    pts, tri = pts.reshape(-1, 3).astype(float), tri.reshape(-1, 3)
    m = np.array(ob.matrix_world)
    pts = pts @ m[:3, :3].T + m[:3, 3]
    a, b, c = pts[tri[:, 0]], pts[tri[:, 1]], pts[tri[:, 2]]
    if np.einsum("ij,ij->i", a, np.cross(b, c)).sum() < 0 and ob.get("closed", True):
        tri = tri[:, ::-1]
    bpy.data.objects.remove(ob)
    return pts, tri


def put(part: Part, shape, colour_of, uv_scale=1.0):
    """Adds a mesh to a part; ``colour_of(centres, normals)`` gives (surface numbers, tints)."""
    pts, tri = shape
    a, b, c = pts[tri[:, 0]], pts[tri[:, 1]], pts[tri[:, 2]]
    n = np.cross(b - a, c - a)
    n /= np.linalg.norm(n, axis=1)[:, None] + 1e-12
    surface, tint = colour_of((a + b + c) / 3, n)
    first = part.points(pts)
    axis = np.abs(n).argmax(1)
    pick = np.array([[1, 2], [0, 2], [0, 1]])
    for k, t in enumerate(tri):
        uv = pts[t][:, pick[axis[k]]] * uv_scale
        part.faces.append(
            (
                tuple(int(first + i) for i in t),
                int(surface[k]),
                tuple(tint[k]),
                tuple(map(tuple, uv)),
                -1,
                None,
                True,
            )
        )


def paint_by(field_list, names, tints):
    """Colours a face by the nearest of several fields."""

    def colour_of(c, n):
        p = [c[:, 0], c[:, 1], c[:, 2]]
        d = np.stack([f(p) for f in field_list], 1)
        who = d.argmin(1)
        s = np.array([INDEX[x] for x in names])[who]
        return s, np.array([lin(t) for t in tints])[who]

    return colour_of


# ------------------------------------------------------------------------------- the auto-rickshaw


def auto() -> Part:
    part = Part()
    green, yellow, black = "#1f5a3a", "#d9a514", "#191a1a"

    def shell(p):
        q = [np.abs(p[0]), p[1], p[2]]
        d = loft(
            q,
            -1.22,
            1.38,
            [
                (-1.22, 0.13),
                (-1.05, 0.33),
                (-0.75, 0.52),
                (-0.4, 0.60),
                (0.2, 0.645),
                (1.2, 0.65),
                (1.38, 0.60),
            ],
            [(-1.22, 0.52), (-0.95, 0.40), (-0.6, 0.31), (0.4, 0.30), (1.38, 0.36)],
            [(-1.22, 0.80), (-1.0, 0.99), (-0.72, 1.07), (0.3, 1.07), (1.38, 1.02)],
            3.6,
        )
        d = cut(d, rbox(q, (0, 0.36, 1.02), (0.585, 0.90, 0.58), 0.05), 0.03)  # the room inside
        d = cut(d, rbox(q, (0.62, -0.14, 0.92), (0.20, 0.42, 0.50), 0.06), 0.03)  # the way in
        d = cut(d, wheel(q, (0.0, -0.98, 0.21), 0.265, 0.12), 0.02)  # room for the front wheel
        return cut(d, wheel(q, (0.56, 0.98, 0.21), 0.27, 0.13), 0.02)

    def roof(p):
        q = [np.abs(p[0]), p[1], p[2]]
        wide = [(-0.80, 0.50), (-0.6, 0.565), (0.0, 0.62), (1.0, 0.63), (1.34, 0.585)]
        high = [(-0.80, 1.60), (-0.5, 1.68), (0.2, 1.735), (1.0, 1.72), (1.34, 1.60)]
        d = loft(q, -0.80, 1.36, wide, [(-0.8, 0.9), (1.36, 0.9)], high, 5.0)
        inner = loft(
            q,
            -0.9,
            1.335,
            [(a, w - 0.022) for a, w in wide],
            [(-0.8, 0.8), (1.36, 0.8)],
            [(a, h - 0.022) for a, h in high],
            5.0,
        )
        d = np.maximum(d, -inner)
        d = np.maximum(d, 1.00 - p[2])
        d = cut(
            d, rbox(q, (0.62, -0.10, 1.18), (0.25, 0.66, 0.335), 0.05)
        )  # open at the driver's side
        d = cut(d, rbox(q, (0.62, 0.82, 1.24), (0.25, 0.20, 0.24), 0.06))  # and beside the seat
        d = cut(d, rbox(q, (0.0, -0.80, 1.30), (0.50, 0.10, 0.27), 0.03))
        return cut(
            d, rbox(q, (0.0, 1.36, 1.30), (0.27, 0.10, 0.105), 0.03)
        )  # the little window at the back

    lines = lambda p: 0.0035 * np.sin(p[1] * 2 * math.pi / 0.43)
    put(
        part,
        mesh(shell, (-0.72, -1.26, 0.2), (0.72, 1.42, 1.14), 0.014, 5200),
        lambda c, n: (
            np.full(len(c), INDEX["paint"]),
            np.where(
                (c[:, 2] > 0.90)[:, None] | (c[:, 2] < 0.36)[:, None],
                np.array(lin(black)),
                np.array(lin(green)),
            ),
        ),
    )
    put(
        part,
        mesh(lambda p: roof(p) + lines(p), (-0.7, -0.9, 0.95), (0.7, 1.42, 1.78), 0.011, 5200),
        lambda c, n: (
            np.full(len(c), INDEX["cloth"]),
            np.where(
                (c[:, 2] > 1.50)[:, None], np.array(lin(yellow)) * 2.6, np.array(lin(black)) * 2.6
            ),
        ),
    )
    seats = [
        lambda p: rbox(p, (0, 0.10, 0.70), (0.27, 0.15, 0.075), 0.05),
        lambda p: rbox(p, (0, 0.85, 0.70), (0.545, 0.24, 0.085), 0.05),
        lambda p: rbox(p, (0, 1.12, 0.98), (0.545, 0.075, 0.25), 0.05, -0.16),
    ]
    put(
        part,
        mesh(
            lambda p: np.minimum(np.minimum(seats[0](p), seats[1](p)), seats[2](p)),
            (-0.6, -0.1, 0.55),
            (0.6, 1.3, 1.3),
            0.018,
            1100,
        ),
        lambda c, n: (np.full(len(c), INDEX["paint"]), np.tile(lin("#4a1a18"), (len(c), 1))),
    )
    under = lambda p: np.minimum(
        rbox(p, (0, 0.35, 0.345), (0.57, 0.88, 0.03), 0.01),
        rbox(p, (0, 0.10, 0.50), (0.24, 0.13, 0.16), 0.03),
    )
    put(
        part,
        mesh(under, (-0.6, -0.6, 0.3), (0.6, 1.3, 0.7), 0.02, 500),
        lambda c, n: (np.full(len(c), INDEX["paint"]), np.tile(lin("#141414"), (len(c), 1))),
    )
    for x, y in ((0, -0.98), (-0.56, 0.98), (0.56, 0.98)):
        tyre(part, (x, y, 0.205), 0.205, 0.052)
    # front: glass, wiper, lamps, mudguard, handlebar, mirrors, plate
    glass = [
        (-0.49, -0.815, 1.05),
        (0.49, -0.815, 1.05),
        (0.47, -0.785, 1.56),
        (-0.47, -0.785, 1.56),
    ]
    part.quad(*glass, surface="glass", tint="#0e1416", light=False)
    part.quad(
        *[(x, y + 0.004, z) for x, y, z in (glass[1], glass[0], glass[3], glass[2])],
        surface="glass",
        tint="#0e1416",
        light=False,
    )
    for a, b in zip(glass, glass[1:] + glass[:1], strict=True):
        part.bar(
            np.add(a, (0, -0.004, 0)), np.add(b, (0, -0.004, 0)), 0.03, surface="paint", tint=black
        )
    part.bar((0.02, -0.83, 1.06), (0.26, -0.815, 1.36), 0.012, surface="paint", tint=black)
    guard = lambda p: np.maximum(
        np.abs(wheel(p, (0, -0.98, 0.21), 0.30, 0.095)) - 0.008,
        np.maximum(0.27 - p[2], np.abs(p[0]) - 0.10),
    )
    put(
        part,
        mesh(guard, (-0.12, -1.35, 0.2), (0.12, -0.6, 0.56), 0.0095, 700),
        lambda c, n: (np.full(len(c), INDEX["paint"]), np.tile(lin(black), (len(c), 1))),
    )
    light_face(part, (0, -1.205, 0.70), 0.085, black)
    for s in (-1, 1):
        part.rounded_box(
            (s * 0.40 - 0.045, -1.005, 0.80),
            (s * 0.40 + 0.045, -0.95, 0.865),
            0.015,
            "paint",
            "#b0561a",
            1,
        )
        part.rounded_box(
            (s * 0.50 - 0.05, 1.355, 0.66),
            (s * 0.50 + 0.05, 1.395, 0.82),
            0.012,
            "paint",
            "#7d1512",
            1,
        )
        part.tube([(s * 0.50, -0.80, 1.18), (s * 0.66, -0.88, 1.24)], 0.008, 5, "paint", black)
        part.rounded_box(
            (s * 0.70 - 0.06, -0.905, 1.19),
            (s * 0.70 + 0.06, -0.875, 1.33),
            0.014,
            "paint",
            black,
            1,
        )
        part.tube([(s * 0.60, -0.62, 1.03), (s * 0.585, -0.70, 1.56)], 0.014, 6, "paint", black)
    part.tube(
        [(-0.33, -0.44, 1.10), (-0.10, -0.55, 1.06), (0.10, -0.55, 1.06), (0.33, -0.44, 1.10)],
        0.014,
        7,
        "paint",
        black,
    )
    part.tube([(0, -0.55, 1.06), (0, -0.70, 0.60)], 0.02, 7, "paint", black)
    for y0, y1, z, s in (
        (-1.13, -1.125, 0.50, 1),
        (1.40, 1.405, 0.50, -1),
    ):  # an empty yellow plate
        part.box((-0.15, y0, z), (0.15, y1, z + 0.10), "paint", "#d8b02c", light=False)
    return part


def tyre(part: Part, c, radius, thick, rim="#8b8f91"):
    prof = [
        (radius * 0.58, -thick * 0.75),
        (radius * 0.86, -thick),
        (radius * 0.97, -thick * 0.62),
        (radius, -thick * 0.2),
        (radius, thick * 0.2),
        (radius * 0.97, thick * 0.62),
        (radius * 0.86, thick),
        (radius * 0.58, thick * 0.75),
    ]
    m = np.eye(4)
    m[:3, :3] = np.array([[0, 0, 1], [1, 0, 0], [0, 1, 0]], float)
    m[:3, 3] = c
    part.lathe(prof, sides=26, surface="paint", tint="#101011", matrix=m)
    part.lathe(
        [
            (radius * 0.60, thick * 0.6),
            (radius * 0.55, thick * 0.35),
            (radius * 0.24, thick * 0.55),
            (radius * 0.2, thick * 0.8),
            (0.001, thick * 0.8),
        ],
        sides=20,
        surface="paint",
        tint=rim,
        matrix=m,
    )
    part.lathe(
        [
            (0.001, -thick * 0.8),
            (radius * 0.2, -thick * 0.8),
            (radius * 0.24, -thick * 0.55),
            (radius * 0.55, -thick * 0.35),
            (radius * 0.60, -thick * 0.6),
        ],
        sides=20,
        surface="paint",
        tint=rim,
        matrix=m,
    )


def light_face(part: Part, c, r, ring):
    """A round lamp looking towards -y (switched off)."""
    m = np.eye(4)
    m[:3, :3] = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)
    m[:3, 3] = c
    part.lathe(
        [(r * 1.16, -0.05), (r * 1.16, 0.0), (r * 1.02, 0.018)],
        sides=20,
        surface="paint",
        tint=ring,
        matrix=m,
    )
    part.lathe(
        [(r * 1.02, 0.012), (r * 0.75, 0.03), (r * 0.4, 0.04), (0.001, 0.043)],
        sides=20,
        surface="glass",
        tint="#aab2b4",
        matrix=m,
    )


# ------------------------------------------------------------------------------- the scooter


def scooter(colour="#7c1f24") -> Part:
    part = Part()
    dark = "#17181a"

    def body(p):
        q = [np.abs(p[0]), p[1], p[2]]
        rear = loft(
            q,
            0.02,
            0.98,
            [(0.02, 0.10), (0.25, 0.165), (0.6, 0.175), (0.98, 0.07)],
            [(0.02, 0.30), (0.3, 0.33), (0.65, 0.50), (0.98, 0.66)],
            [(0.02, 0.62), (0.3, 0.72), (0.7, 0.76), (0.98, 0.76)],
            2.6,
        )
        apron = loft(
            [q[0], p[2], p[1]],
            0.26,
            0.98,
            [(0.26, 0.17), (0.5, 0.205), (0.8, 0.185), (0.98, 0.10)],
            [(0.26, -0.40), (0.5, -0.475), (0.8, -0.56), (0.98, -0.60)],
            [(0.26, -0.27), (0.5, -0.36), (0.8, -0.475), (0.98, -0.52)],
            2.6,
        )
        floor = rbox(q, (0, -0.13, 0.285), (0.165, 0.28, 0.035), 0.03)
        head = ball(q, (0, -0.545, 1.03), (0.125, 0.105, 0.085))
        d = melt(rear, floor, 0.05)
        d = melt(d, apron, 0.05)
        return melt(d, head, 0.03)

    put(
        part,
        mesh(body, (-0.24, -0.72, 0.2), (0.24, 1.02, 1.14), 0.010, 4200),
        lambda c, n: (
            np.full(len(c), INDEX["paint"]),
            np.where(
                ((c[:, 2] < 0.33) | ((c[:, 1] > -0.45) & (c[:, 1] < 0.0) & (c[:, 2] < 0.5)))[
                    :, None
                ],
                np.array(lin(dark)),
                np.array(lin(colour)),
            ),
        ),
    )
    seat = lambda p: rbox(p, (0, 0.42, 0.785), (0.145, 0.38, 0.05), 0.045, 0.05)
    put(
        part,
        mesh(seat, (-0.17, 0.0, 0.70), (0.17, 0.85, 0.87), 0.012, 600),
        lambda c, n: (np.full(len(c), INDEX["paint"]), np.tile(lin("#121212"), (len(c), 1))),
    )
    guard = lambda p: np.maximum(
        np.abs(wheel(p, (0, -0.66, 0.225), 0.275, 0.085)) - 0.008,
        np.maximum(0.25 - p[2], np.abs(p[0]) - 0.085),
    )
    put(
        part,
        mesh(guard, (-0.11, -1.0, 0.2), (0.11, -0.3, 0.53), 0.009, 600),
        lambda c, n: (np.full(len(c), INDEX["paint"]), np.tile(lin(colour), (len(c), 1))),
    )
    for y in (-0.66, 0.60):
        tyre(part, (0, y, 0.225), 0.225, 0.045)
    for s in (-1, 1):
        part.tube(
            [(s * 0.055, -0.66, 0.225), (s * 0.055, -0.60, 0.46), (s * 0.03, -0.575, 0.6)],
            0.017,
            7,
            "steel_grey",
        )
        part.tube(
            [(s * 0.10, -0.52, 1.03), (s * 0.24, -0.47, 1.05), (s * 0.35, -0.41, 1.04)],
            0.014,
            7,
            "paint",
            dark,
        )
        part.tube([(s * 0.25, -0.465, 1.05), (s * 0.36, -0.40, 1.04)], 0.018, 8, "paint", dark)
        part.tube([(s * 0.22, -0.48, 1.06), (s * 0.27, -0.52, 1.22)], 0.006, 5, "paint", dark)
        part.rounded_box(
            (s * 0.29 - 0.055, -0.545, 1.21),
            (s * 0.29 + 0.055, -0.52, 1.30),
            0.012,
            "paint",
            dark,
            1,
        )
        part.rounded_box(
            (s * 0.12 - 0.03, -0.625, 0.86),
            (s * 0.12 + 0.03, -0.585, 0.91),
            0.01,
            "paint",
            "#b0561a",
            1,
        )
    light_face(part, (0, -0.645, 1.03), 0.06, dark)
    part.rounded_box((-0.06, 0.965, 0.66), (0.06, 1.0, 0.72), 0.012, "paint", "#7d1512", 1)
    part.box((-0.10, 0.985, 0.50), (0.10, 0.99, 0.57), "paint", "#d9d6cc", light=False)
    part.tube([(0.11, 0.35, 0.24), (0.13, 0.75, 0.33)], 0.035, 9, "steel_grey", "#6e7173")
    part.tube([(-0.08, 0.10, 0.27), (-0.20, 0.13, 0.02)], 0.010, 6, "steel_grey")  # the side stand
    return part


# ------------------------------------------------------------------------------- covers


def covered(shape, size, height, colour, target=5200, frames=70, turn=0.0) -> Part:
    """Drops a sheet on a shape (given as meshes) and keeps what the cloth has become."""
    scene = bpy.context.scene
    for pts, tri in shape:
        me = bpy.data.meshes.new("under")
        me.from_pydata(pts.tolist(), [], [tuple(int(i) for i in t) for t in tri])
        ob = bpy.data.objects.new("under", me)
        scene.collection.objects.link(ob)
        ob.modifiers.new("Collision", "COLLISION")
        ob.collision.thickness_outer = 0.012
        ob.collision.cloth_friction = 12
    bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0))
    floor = bpy.context.object
    floor.modifiers.new("Collision", "COLLISION")
    floor.collision.thickness_outer = 0.01
    floor.collision.cloth_friction = 40
    w, l = size
    step = 0.042
    nx, ny = int(w / step), int(l / step)
    xs, ys = np.linspace(-w / 2, w / 2, nx + 1), np.linspace(-l / 2, l / 2, ny + 1)
    gx, gy = np.meshgrid(xs, ys)
    c, s = math.cos(turn), math.sin(turn)
    rng = np.random.default_rng(4)
    pts = np.stack(
        [
            gx * c - gy * s,
            gx * s + gy * c,
            np.full_like(gx, height) + rng.normal(0, 0.004, gx.shape),
        ],
        -1,
    ).reshape(-1, 3)
    m = nx + 1
    faces = [
        (j * m + i, j * m + i + 1, (j + 1) * m + i + 1, (j + 1) * m + i)
        for j in range(ny)
        for i in range(nx)
    ]
    inside = (
        (np.abs(gx) / (w / 2)) ** 3.2 + (np.abs(gy) / (l / 2)) ** 3.2 < 1
    ).ravel()  # round corners
    faces = [f for f in faces if all(inside[i] for i in f)]
    keep = np.unique(np.array(faces))
    new = np.full(len(pts), -1)
    new[keep] = np.arange(len(keep))
    faces = [tuple(int(new[i]) for i in f) for f in faces]
    pts, gx, gy = pts[keep], gx.ravel()[keep], gy.ravel()[keep]
    me = bpy.data.meshes.new("cover")
    me.from_pydata(pts.tolist(), [], faces)
    uv = me.uv_layers.new(name="uv")
    flat = np.stack([gx, gy], -1).reshape(-1, 2)
    uv.data.foreach_set("uv", flat[np.array(faces).ravel()].astype(np.float32).ravel())
    me.shade_smooth()
    ob = bpy.data.objects.new("cover", me)
    ob["closed"] = False
    scene.collection.objects.link(ob)
    mod = ob.modifiers.new("Cloth", "CLOTH")
    st = mod.settings
    st.quality, st.mass, st.air_damping = 7, 0.35, 2.0
    st.tension_stiffness = st.compression_stiffness = 28
    st.shear_stiffness, st.bending_stiffness = 8, 0.9
    st.use_internal_springs = False
    mod.collision_settings.collision_quality = 4
    mod.collision_settings.distance_min = 0.012
    mod.collision_settings.use_self_collision = True
    mod.collision_settings.self_distance_min = 0.012
    mod.point_cache.frame_end = frames
    scene.frame_start, scene.frame_end = 1, frames
    for f in range(1, frames + 1):
        scene.frame_set(f)
    count = len(faces) * 2
    thin = ob.modifiers.new("thin", "DECIMATE")
    thin.ratio = min(1, target / count)
    pts, tri = finished(ob)
    a, b, c3 = pts[tri[:, 0]], pts[tri[:, 1]], pts[tri[:, 2]]
    n = np.cross(b - a, c3 - a)
    if n[:, 2].sum() < 0:
        tri = tri[:, ::-1]
    part = Part()
    put(
        part,
        (pts, tri),
        lambda c, n: (np.full(len(c), INDEX["cloth"]), np.tile(np.array(lin(colour)), (len(c), 1))),
    )
    for o in list(scene.objects):
        bpy.data.objects.remove(o)
    return part


def car_shape():
    def body(p):
        q = [np.abs(p[0]), p[1], p[2]]
        low = loft(
            q,
            -1.95,
            1.95,
            [(-1.95, 0.66), (-1.5, 0.80), (1.4, 0.82), (1.95, 0.70)],
            [(-1.95, 0.25), (1.95, 0.27)],
            [(-1.95, 0.68), (-0.95, 0.92), (1.2, 0.98), (1.95, 0.88)],
            4,
        )
        top = loft(
            q,
            -0.95,
            1.75,
            [(-0.95, 0.60), (0.0, 0.64), (1.75, 0.58)],
            [(-0.95, 0.6), (1.75, 0.6)],
            [(-0.95, 0.92), (-0.25, 1.42), (0.9, 1.45), (1.75, 1.05)],
            3.4,
        )
        d = melt(low, top, 0.08)
        return melt(d, rbox(q, (0.90, -0.72, 0.98), (0.085, 0.05, 0.06), 0.03), 0.02)

    return [mesh(body, (-1.02, -2.0, 0.2), (1.02, 2.0, 1.5), 0.04, 3000)]


def scooter_shape():
    s = scooter()
    pts = np.concatenate(s.verts)
    tri = np.array(
        [
            t
            for f in s.faces
            for t in (
                [f[0][:3]]
                if len(f[0]) == 3
                else [(f[0][0], f[0][1], f[0][2]), (f[0][0], f[0][2], f[0][3])]
            )
        ]
    )
    blob = lambda p: np.minimum(
        np.minimum(
            rbox(p, (0, 0.42, 0.5), (0.16, 0.5, 0.33), 0.08),
            rbox(p, (0, -0.55, 0.6), (0.17, 0.10, 0.50), 0.08),
        ),
        np.minimum(
            rod(p, (-0.36, -0.42, 1.04), (0.36, -0.42, 1.04), 0.035),
            rod(p, (-0.29, -0.53, 1.27), (0.29, -0.53, 1.27), 0.03),
        ),
    )
    del pts, tri
    return [mesh(blob, (-0.45, -0.8, 0.0), (0.45, 1.1, 1.35), 0.03, 1500)]


# ------------------------------------------------------------------------------- writing


def write(name, part: Part):
    OUT.mkdir(parents=True, exist_ok=True)
    sizes = np.array([len(f[0]) for f in part.faces])
    np.savez_compressed(
        OUT / f"{name}.npz",
        points=np.concatenate(part.verts).astype(np.float32),
        sizes=sizes.astype(np.int8),
        ids=np.concatenate([f[0] for f in part.faces]).astype(np.int32),
        surface=np.array([f[1] for f in part.faces], np.int8),
        tint=np.array([f[2][:3] for f in part.faces], np.float32),
        uv=np.concatenate([np.asarray(f[3]) for f in part.faces]).astype(np.float32),
        smooth=np.array([f[6] for f in part.faces]),
    )
    print(f"{name}: {part.triangles:,} triangles", flush=True)


MAKE = {
    "auto": auto,
    "scooter_red": lambda: scooter("#7c1f24"),
    "scooter_grey": lambda: scooter("#8d9396"),
    "scooter_blue": lambda: scooter("#24466e"),
    "covered_car": lambda: covered(car_shape(), (4.35, 5.75), 1.62, "#9fa3a8", 6400, 80),
    "covered_scooter": lambda: covered(scooter_shape(), (2.75, 3.6), 1.42, "#5c7288", 3400, 70),
}


if __name__ == "__main__":
    wanted = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    for key in wanted or MAKE:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        write(key, MAKE[key]())
