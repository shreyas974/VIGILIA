"""Building with real sizes: a small mesh kit for the street.

Everything is made of ``Part``: faces with a surface (a texture made by ``textures.py``), a tint, and
two sets of coordinates in metres: one for the repeating texture and one, a flat *chart*, for the
baked light. Walls and ground get their own piece of the light picture; small or round things keep
their light in the corners of the mesh instead (chart -1).

Units are metres, Z is up. No Blender here: ``scene.py`` turns parts into Blender objects.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np

SURFACES = (
    "asphalt", "granite", "pavers", "plaster", "concrete", "bark", "shutter", "steel_green",
    "steel_black", "steel_grey", "teak", "cloth", "soil", "paint", "glass", "leaf", "glow", "sign", "wire",
)  # fmt: skip
INDEX = {name: i for i, name in enumerate(SURFACES)}


def lin(value) -> tuple[float, float, float]:
    """ "#rrggbb" as linear light; a tuple is returned as it is."""
    if not isinstance(value, str):
        return tuple(value)
    c = [int(value[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


def frame(origin, yaw=0.0, scale=1.0) -> np.ndarray:
    """A 4x4 matrix: turn by ``yaw`` (radians, about Z), then move to ``origin``."""
    c, s = math.cos(yaw), math.sin(yaw)
    m = np.eye(4)
    m[:3, :3] = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]) * scale
    m[:3, 3] = origin
    return m


@dataclass
class Part:
    verts: list = field(default_factory=list)  # arrays (n, 3)
    faces: list = field(
        default_factory=list
    )  # (indices, surface, tint, uv, chart, chart uv, smooth)
    count: int = 0
    charts: list = field(default_factory=list)  # (width, height, density) in metres

    # -------------------------------------------------------------- plain pieces

    def points(self, pts) -> int:
        pts = np.asarray(pts, float).reshape(-1, 3)
        first = self.count
        self.verts.append(pts)
        self.count += len(pts)
        return first

    def chart(self, w: float, h: float, density: float = 1.0) -> int:
        self.charts.append((max(w, 0.02), max(h, 0.02), density))
        return len(self.charts) - 1

    def face(self, ids, surface, tint, uv, chart=-1, light=None, smooth=False) -> None:
        self.faces.append(
            (tuple(ids), INDEX[surface], tint, tuple(map(tuple, uv)), chart, light, smooth)
        )

    def quad(
        self,
        a,
        b,
        c,
        d,
        surface="plaster",
        tint=(1, 1, 1),
        uv=None,
        light=True,
        density=1.0,
        shift=None,
    ):
        """A flat four-cornered face, counter-clockwise seen from its front."""
        p = np.array([a, b, c, d], float)
        first = self.points(p)
        flat = _flat(p)
        w, h = np.ptp(flat, 0)
        flat = flat - flat.min(0)
        if uv is None:
            uv = _world_uv(p, _normal(p)) + (np.zeros(2) if shift is None else np.asarray(shift))
        chart = self.chart(w, h, density) if light else -1
        self.face(range(first, first + 4), surface, lin(tint), uv, chart, flat if light else None)

    def box(
        self,
        lo,
        hi,
        surface="plaster",
        tint=(1, 1, 1),
        skip="",
        light=True,
        density=1.0,
        matrix=None,
        shift=None,
    ):
        """A box from ``lo`` to ``hi``; ``skip`` names faces to leave out: x X y Y z Z (small = low side)."""
        x0, y0, z0 = lo
        x1, y1, z1 = hi
        sides = {
            "x": [(x0, y1, z0), (x0, y0, z0), (x0, y0, z1), (x0, y1, z1)],
            "X": [(x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)],
            "y": [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)],
            "Y": [(x1, y1, z0), (x0, y1, z0), (x0, y1, z1), (x1, y1, z1)],
            "z": [(x0, y1, z0), (x1, y1, z0), (x1, y0, z0), (x0, y0, z0)],
            "Z": [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)],
        }
        for key, corners in sides.items():
            if key in skip:
                continue
            p = np.array(corners, float)
            uv = _world_uv(p, _normal(p)) + (np.zeros(2) if shift is None else np.asarray(shift))
            if matrix is not None:
                p = _move(p, matrix)
            self.quad(*p, surface=surface, tint=tint, uv=uv, light=light, density=density)

    def rounded_box(self, lo, hi, r, surface="paint", tint=(1, 1, 1), steps=2, matrix=None):
        """A box with rounded edges and corners, lit at its corners."""
        lo, hi = np.asarray(lo, float), np.asarray(hi, float)
        r = min(r, *(0.499 * (hi - lo)))
        angles = np.linspace(-math.pi / 2, math.pi / 2, 2 * (steps + 1))
        half = len(angles) // 2
        rings = []
        for i, a in enumerate(angles):
            z = (lo[2] + r if i < half else hi[2] - r) + r * math.sin(a)
            c = r * math.cos(a)
            ring = []
            for qx, qy, start in ((1, 1, 0), (0, 1, 1), (0, 0, 2), (1, 0, 3)):
                cx = hi[0] - r if qx else lo[0] + r
                cy = hi[1] - r if qy else lo[1] + r
                for k in range(steps + 1):
                    t = (start + k / steps) * math.pi / 2
                    ring.append((cx + c * math.cos(t), cy + c * math.sin(t), z))
            rings.append(ring)
        self.rings(rings, surface, tint, closed=True, caps=True, matrix=matrix)

    def rings(
        self,
        rings,
        surface,
        tint=(1, 1, 1),
        closed=True,
        caps=False,
        smooth=True,
        matrix=None,
        uv_scale=1.0,
        flip=False,
    ):
        """A skin over rings of points, each counter-clockwise seen from above (from the next ring)."""
        rings = np.asarray(rings, float)
        n, m = rings.shape[:2]
        flat = rings.reshape(-1, 3)
        if matrix is not None:
            flat = _move(flat, matrix)
        first = self.points(flat)
        world = flat.reshape(n, m, 3)
        around = np.linalg.norm(
            np.diff(np.concatenate([world, world[:, :1]], 1), axis=1), axis=2
        ).mean(0)
        u = np.concatenate([[0], np.cumsum(around)]) * uv_scale
        along = np.linalg.norm(np.diff(world, axis=0), axis=2).mean(1)
        v = np.concatenate([[0], np.cumsum(along)]) * uv_scale
        colour = lin(tint)
        for i in range(n - 1):
            for j in range(m if closed else m - 1):
                k = (j + 1) % m
                ids = [
                    first + i * m + j,
                    first + i * m + k,
                    first + (i + 1) * m + k,
                    first + (i + 1) * m + j,
                ]
                uv = [(u[j], v[i]), (u[j + 1], v[i]), (u[j + 1], v[i + 1]), (u[j], v[i + 1])]
                if flip:
                    ids, uv = ids[::-1], uv[::-1]
                self.face(ids, surface, colour, uv, smooth=smooth)
        if caps:
            for ring, turn in ((0, not flip), (n - 1, flip)):
                ids = [first + ring * m + j for j in range(m)]
                centre = world[ring].mean(0)
                c = self.points([centre])
                for j in range(m):
                    a, b = ids[j], ids[(j + 1) % m]
                    tri = (c, b, a) if turn else (c, a, b)
                    self.face(tri, surface, colour, [(0, 0), (0.05, 0), (0, 0.05)], smooth=False)

    def tube(
        self, path, radius, sides=8, surface="steel_grey", tint=(1, 1, 1), caps=True, matrix=None
    ):
        """A round bar along ``path``; ``radius`` is one number or one for every point."""
        path = np.asarray(path, float)
        radius = np.broadcast_to(np.asarray(radius, float), (len(path),))
        ahead = np.gradient(path, axis=0)
        ahead /= np.linalg.norm(ahead, axis=1)[:, None]
        side = across(ahead[0])
        rings = []
        for p, f, r in zip(path, ahead, radius, strict=True):
            side = side - f * (side @ f)
            if np.linalg.norm(side) < 0.2:  # a sharp corner: start afresh
                side = across(f)
            side /= np.linalg.norm(side)
            up = np.cross(f, side)
            t = np.arange(sides) * 2 * math.pi / sides
            rings.append(p + r * (np.cos(t)[:, None] * side + np.sin(t)[:, None] * up))
        self.rings(rings, surface, tint, caps=caps, matrix=matrix)

    def bar(self, a, b, w, h=None, surface="steel_black", tint=(1, 1, 1), matrix=None):
        """A square bar from ``a`` to ``b`` (window grilles, railings)."""
        a, b = np.asarray(a, float), np.asarray(b, float)
        f = (b - a) / np.linalg.norm(b - a)
        side = np.cross(f, (0, 0, 1) if abs(f[2]) < 0.9 else (0, 1, 0))
        side /= np.linalg.norm(side)
        up = np.cross(side, f)
        w, h = w / 2, (h or w) / 2
        ring = [side * w + up * h, side * w - up * h, -side * w - up * h, -side * w + up * h]
        self.rings(
            [[a + r for r in ring], [b + r for r in ring]],
            surface,
            tint,
            caps=False,
            smooth=False,
            matrix=matrix,
        )

    def lathe(
        self,
        profile,
        centre=(0, 0, 0),
        sides=16,
        surface="paint",
        tint=(1, 1, 1),
        matrix=None,
        smooth=True,
        squash=1.0,
    ):
        """A turned shape from (radius, height) pairs, bottom to top."""
        t = np.arange(sides) * 2 * math.pi / sides
        rings = [
            np.stack(
                [
                    centre[0] + r * np.cos(t),
                    centre[1] + r * squash * np.sin(t),
                    np.full(sides, centre[2] + z),
                ],
                1,
            )
            for r, z in profile
        ]
        self.rings(rings, surface, tint, caps=False, matrix=matrix, smooth=smooth)

    def card(self, centre, right, up, uv, surface="leaf", tint=(1, 1, 1), normal=None):
        """A flat picture with a cut-out shape: a spray of leaves. ``uv`` = (u0, v0, u1, v1)."""
        c, r, u = (np.asarray(v, float) for v in (centre, right, up))
        first = self.points([c - r - u, c + r - u, c + r + u, c - r + u])
        u0, v0, u1, v1 = uv
        self.face(
            range(first, first + 4), surface, lin(tint), [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
        )

    # -------------------------------------------------------------- walls with holes

    def panel(
        self,
        to_world,
        w,
        h,
        holes=(),
        surface="plaster",
        tint=(1, 1, 1),
        density=1.0,
        grid=None,
        shift=(0.0, 0.0),
    ):
        """A flat wall ``w`` by ``h`` with rectangular holes (x0, y0, x1, y1), all on one chart.

        ``to_world(x, y)`` gives the place of a point of the wall; it must keep the front face forward.
        ``grid`` cuts large walls so that light kept in corners has corners to live in.
        """
        xs = sorted({0.0, w, *(x for o in holes for x in (o[0], o[2]))})
        ys = sorted({0.0, h, *(y for o in holes for y in (o[1], o[3]))})
        chart = self.chart(w, h, density)
        colour = lin(tint)
        for y0, y1 in zip(ys, ys[1:], strict=False):
            run = None
            for x0, x1 in [*zip(xs, xs[1:], strict=False), (None, None)]:
                solid = x0 is not None and not any(
                    o[0] - 1e-9 <= x0
                    and x1 <= o[2] + 1e-9
                    and o[1] - 1e-9 <= y0
                    and y1 <= o[3] + 1e-9
                    for o in holes
                )
                if solid:
                    run = (run[0], x1) if run else (x0, x1)
                elif run:
                    self._cell(to_world, run[0], y0, run[1], y1, surface, colour, chart, shift)
                    run = None

    def _cell(self, to_world, x0, y0, x1, y1, surface, colour, chart, shift):
        corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        first = self.points([to_world(*c) for c in corners])
        uv = [(x + shift[0], y + shift[1]) for x, y in corners]
        self.face(range(first, first + 4), surface, colour, uv, chart, np.array(corners))

    # -------------------------------------------------------------- joining

    def add(self, other: Part, matrix=None, tint=None) -> None:
        """Puts another part here, moved by a 4x4 matrix."""
        if not other.count:
            return
        pts = np.concatenate(other.verts)
        first = self.points(pts if matrix is None else _move(pts, matrix))
        base = len(self.charts)
        self.charts.extend(other.charts)
        flip = matrix is not None and np.linalg.det(np.asarray(matrix)[:3, :3]) < 0
        for ids, surface, colour, uv, chart, light, smooth in other.faces:
            ids = tuple(i + first for i in ids)
            if tint is not None:
                colour = tuple(a * b for a, b in zip(colour, lin(tint), strict=True))
            if flip:
                ids, uv = ids[::-1], uv[::-1]
                light = None if light is None else light[::-1]
            self.faces.append(
                (ids, surface, colour, uv, chart + base if chart >= 0 else -1, light, smooth)
            )

    @classmethod
    def load(cls, path) -> Part:
        """A part written by ``vehicles.py`` or ``companion.py``."""
        with np.load(path) as f:
            d = {k: f[k] for k in f.files}
        p = cls()
        p.points(d["points"])
        end = np.cumsum(d["sizes"].astype(int))
        ids, uv = d["ids"].tolist(), d["uv"].tolist()
        for a, b, s, t, m in zip(
            end - d["sizes"], end, d["surface"], d["tint"].tolist(), d["smooth"], strict=True
        ):
            p.faces.append(
                (tuple(ids[a:b]), int(s), tuple(t), tuple(map(tuple, uv[a:b])), -1, None, bool(m))
            )
        return p

    @property
    def triangles(self) -> int:
        return sum(len(f[0]) - 2 for f in self.faces)


def across(f):
    """Some direction at right angles to ``f``."""
    side = np.cross(f, (0, 0, 1) if abs(f[2]) < 0.9 else (0, 1, 0))
    return side / np.linalg.norm(side)


def _move(points, matrix):
    m = np.asarray(matrix, float)
    return points @ m[:3, :3].T + m[:3, 3]


def _normal(p):
    n = (
        np.cross(p[2] - p[0], p[3 if len(p) > 3 else 1] - p[1])
        if len(p) > 3
        else np.cross(p[1] - p[0], p[2] - p[0])
    )
    return n / (np.linalg.norm(n) + 1e-12)


def _flat(p):
    """The corners of a flat face in its own plane, in metres."""
    x = p[1] - p[0]
    x = x / (np.linalg.norm(x) + 1e-12)
    y = np.cross(_normal(p), x)
    d = p - p[0]
    return np.stack([d @ x, d @ y], 1)


def _world_uv(p, n):
    """Texture coordinates from the place in the world, so that neighbours fit together."""
    axis = int(np.argmax(np.abs(n)))
    if axis == 2:
        return np.stack([p[:, 0], p[:, 1] * (1 if n[2] >= 0 else -1)], 1)
    if axis == 0:
        return np.stack([p[:, 1] * (1 if n[0] >= 0 else -1), p[:, 2]], 1)
    return np.stack([p[:, 0] * (-1 if n[1] >= 0 else 1), p[:, 2]], 1)


def pack(charts, size=2048, pad=3, most=60.0):
    """Places every chart on one square picture, as large as they fit.

    Returns pixel boxes (x, y, w, h, turned) and the points for one metre at density 1. A plain shelf
    packing, tallest first; the size is found by halving.
    """
    low, high, best = 0.5, most, None
    for _ in range(11):
        texels = (low + high) / 2
        placed = _place(charts, size, texels, pad)
        if placed:
            low, best = texels, (placed, texels)
        else:
            high = texels
    return best


def _place(charts, size, texels, pad):
    boxes = []
    for i, (w, h, density) in enumerate(charts):
        pw = max(2, math.ceil(w * texels * density)) + 2 * pad
        ph = max(2, math.ceil(h * texels * density)) + 2 * pad
        turned = ph > pw
        boxes.append((i, max(pw, ph), min(pw, ph), turned))
    if max(b[1] for b in boxes) > size:
        return None
    boxes.sort(key=lambda b: (-b[2], -b[1]))
    placed = [None] * len(charts)
    shelves: list[list[int]] = []  # [y, height, next free x]
    top = 0
    for i, bw, bh, turned in boxes:
        best = None
        for s in shelves:
            if bh <= s[1] and s[2] + bw <= size and (best is None or s[1] < best[1]):
                best = s
        if best is None or best[1] > bh * 1.6 + 6:
            if top + bh <= size:
                best = [top, bh, 0]
                shelves.append(best)
                top += bh
            elif best is None:
                return None
        placed[i] = (best[2] + pad, best[0] + pad, bw - 2 * pad, bh - 2 * pad, turned)
        best[2] += bw
    return placed
