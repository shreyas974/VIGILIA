"""Everything on the dog that is not skin: eyes, tongue, teeth, claws, the collar and its lamp (numpy only).

Each part is a dict: points, triangles, normals or None, uv or None, colours or None, weights {bone: values}.
"""

from __future__ import annotations

import math

import numpy as np

import dogform as form
import dogrig

MM = 0.001


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def grid(nu, nv, wrap=True):
    """Triangles of a tube: nv rings of nu points."""
    out = []
    for j in range(nv - 1):
        for i in range(nu if wrap else nu - 1):
            a, b = j * nu + i, j * nu + (i + 1) % nu
            out += [(a, b, b + nu), (a, b + nu, a + nu)]
    return out


def eye(side):
    """A ball whose front carries the iris: uv is the place on it seen from straight ahead, 0.5 in the middle."""
    s = 1 if side == "L" else -1
    f, out, up = form.eye_axes()
    mirror = np.array([s, 1, 1])
    f, out, up = f * mirror, out * mirror, up * mirror
    centre, r = form.head_at(form.EYE_AT * mirror), form.EYE_R * form.MM
    nu, rings = 28, [0, 5, 10, 16, 23, 31, 40, 50, 62, 76, 92, 110, 135, 180]
    pts, uv = [], []
    for t in rings:
        a = math.radians(t)
        bulge = 1 + 0.035 * math.exp(-((t / 24) ** 2) * 1.6)  # the clear front stands out a little
        for i in range(nu):
            b = 2 * math.pi * i / nu
            d = f * math.cos(a) + (out * math.cos(b) + up * math.sin(b)) * math.sin(a)
            pts.append(centre + d * r * bulge)
            k = t / 180
            uv.append((0.5 + k * math.cos(b), 0.5 + k * math.sin(b)))
    tri = grid(nu, len(rings))
    if s < 0:
        tri = [t[::-1] for t in tri]
    p = np.array(pts)
    return {"points": p, "triangles": tri, "normals": unit(p - centre), "uv": np.array(uv), "weights": {f"eye{side}": np.ones(len(p))}}


def cone(at, way, r, tall, sides=7, bend=None, rows=3, flat=1.0, across=None, blunt=0.75):
    way = unit(np.array(way, float))
    a = np.cross(way, [0.3, 0.9, 0.2]) if across is None else np.array(across, float)
    a = unit(a - way * (a @ way))
    b = np.cross(way, a)
    bend = np.zeros(3) if bend is None else np.array(bend, float)
    pts, uv = [], []
    for j in range(rows + 1):
        t = j / rows
        c = np.array(at) + way * tall * t + bend * t * t
        rr = r * (1 - t) ** blunt if j < rows else r * (0.06 if blunt > 0.6 else 0.22)
        for i in range(sides):
            g = 2 * math.pi * i / sides
            pts.append(c + (a * math.cos(g) + b * flat * math.sin(g)) * rr)
            uv.append((i / sides, t))
    tri = grid(sides, rows + 1)
    last = rows * sides
    tri += [(last, last + i, last + i + 1) for i in range(1, sides - 1)]
    return np.array(pts), tri, np.array(uv)


def teeth():
    """The teeth of a young dog, small and blunt, placed in the head's own millimetres (mouth shut)."""
    parts = []
    ivory, worn = (0.78, 0.73, 0.63), (0.60, 0.46, 0.38)
    row = lambda t: (9.5 * math.sin(t), -128 - 8.0 * math.cos(t))
    for s in (1, -1):
        parts.append(("head", (s * 11.6, -124, -22), (0.08 * s, 0.05, -1), 2.1, 3.9, (0, 0.5, 0)))
        parts.append(("jaw", (s * 8.8, -124, -28), (0.14 * s, -0.08, 1), 2.1, 3.2, (0, 0.5, 0)))
        for k, t in enumerate((0.16, 0.48, 0.82)):
            x, y = row(t)
            parts.append(("head", (s * x, y, -21), (0, -0.1, -1), 1.7, 2.4 + k * 0.3, (0, 0, 0)))
            parts.append(("jaw", (s * x * 0.80, y + 3.5, -27), (0, -0.12, 1), 1.5, 1.6 + k * 0.1, (0, 0, 0)))
        for k, y in enumerate((-107, -95, -81, -67)):
            parts.append(("head", (s * (13.5 + k * 1.9), y, -23), (0.05 * s, 0, -1), 3.0 + 0.6 * k, 1.6 + k * 0.35, (0, 0, 0)))
            parts.append(("jaw", (s * (11.0 + k * 1.9), y + 4, -31), (0.05 * s, 0, 1), 2.8 + 0.6 * k, 1.0 + k * 0.35, (0, 0, 0)))
    pts, tri, col, weights = [], [], [], {"head": [], "jaw": []}
    for bone, at, way, r, tall, bend in parts:
        p, t, uv = cone(at, way, r, tall, 7, bend, 4, 0.7, (0, 1, 0) if r > 2.7 else None, blunt=0.5)
        n = sum(len(q) for q in pts)
        pts.append(p)
        tri += [(a + n, b + n, c + n) for a, b, c in t]
        col.append(np.array(worn) + (np.array(ivory) - worn) * np.clip(uv[:, 1:] * 3.0, 0, 1))
        for k in weights:
            weights[k].append(np.full(len(p), float(k == bone)))
    p = form.head_at(np.concatenate(pts))
    return {"points": p, "triangles": tri, "colours": np.concatenate(col), "weights": {k: np.concatenate(v) for k, v in weights.items()}}


def claws():
    pts, tri, col, weights = [], [], [], {}
    for leg, at, bone in (("front", form.LEG_F[5], "toes"), ("hind", form.LEG_H[4], "pads")):
        for side, s in (("L", 1), ("R", -1)):
            x, y, _ = at
            for dx, reach in ((-0.0190, 0.011), (-0.0069, 0.0005), (0.0069, 0.0), (0.0190, 0.011)):
                e = np.array([s * (x + dx * 1.12), y - 0.0165 + reach - 0.0078, 0.0150])
                p, t, uv = cone(e, (0.0, -1, -0.45), 0.0031, 0.0105, 6, (0, 0, -0.0042), 3, 0.75)
                n = sum(len(q) for q in pts)
                pts.append(form.from_model(p))
                tri += [(a + n, b + n, c + n) for a, b, c in t]
                col.append(np.array([0.05, 0.038, 0.032]) + np.array([0.20, 0.15, 0.11]) * uv[:, 1:] ** 2)
                weights.setdefault(f"{bone}{side}", []).append((n, len(p)))
    p = np.concatenate(pts)
    out = {}
    for k, spans in weights.items():
        w = np.zeros(len(p))
        for a, b in spans:
            w[a : a + b] = 1
        out[k] = w
    return {"points": p, "triangles": tri, "colours": np.concatenate(col), "weights": out}


def neck_line(steps=56, lift=0.0046):
    """Where the collar lies: points around the neck on its skin, their outward direction and the axis."""
    way = unit(form.COLLAR_WAY.astype(float))
    side = np.array([1.0, 0, 0])
    front = unit(np.cross(way, side))
    if front[1] > 0:
        front = -front  # towards the throat
    c = form.COLLAR_AT.astype(float)
    lo, hi = np.full(steps, 0.01), np.full(steps, 0.12)
    g = 2 * np.pi * np.arange(steps) / steps
    d = side[None] * np.sin(g)[:, None] + front[None] * np.cos(g)[:, None]
    for _ in range(24):
        m = (lo + hi) / 2
        p = c + d * m[:, None]
        inside = form.body([p[:, 0], p[:, 1], p[:, 2]]) < 0
        lo, hi = np.where(inside, m, lo), np.where(inside, hi, m)
    return c + d * (lo + lift)[:, None], d, way, front


def follow(p, body, weights, names):
    """The collar follows the skin under it."""
    near = np.argsort(((p[:, None] - body[None]) ** 2).sum(-1), 1)[:, :6]
    w = weights[near].mean(1)
    w /= w.sum(1, keepdims=True)
    return {n: w[:, k] for k, n in enumerate(names) if w[:, k].max() > 0.01}


def collar():
    """The band (uv.x runs once around, uv.y across), its brass buckle and ring, and the round lamp."""
    line, out, way, front = neck_line()
    n = len(line)
    half, thick = 0.0085, 0.0026
    ring = [(-half, 0), (-half * 0.94, thick), (half * 0.94, thick), (half, 0), (half * 0.9, -0.001), (-half * 0.9, -0.001)]
    pts = np.concatenate([line + way * a + out * b for a, b in ring])
    m = len(ring)
    tri = []
    for j in range(m):
        k = (j + 1) % m
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            c, d = k * n + i, k * n + (i + 1) % n
            tri += [(a, c, b), (b, c, d)]
    uv = np.array([(i / n, (ring[j][0] / half + 1) / 2) for j in range(m) for i in range(n)])
    band = {"points": pts, "triangles": tri, "uv": uv}
    # the lamp hangs at the throat
    at = line[0] + out[0] * 0.0085 - way * 0.0185
    face = unit(out[0] * 1.0 - way * 0.22)
    a = np.array([1.0, 0, 0])
    b = np.cross(face, a)
    steps = 26

    def dish(profile):
        q = [at + face * h + (a * math.cos(2 * math.pi * i / steps) + b * math.sin(2 * math.pi * i / steps)) * r for r, h in profile for i in range(steps)]
        t = grid(steps, len(profile))
        return np.array(q), t

    glass, tg = dish([(0.0005, 0.0068), (0.0040, 0.0064), (0.0075, 0.0052), (0.0102, 0.0030), (0.0112, 0.0008)])
    rim, tr = dish([(0.0110, 0.0012), (0.0122, 0.0030), (0.0136, 0.0028), (0.0140, 0.0004), (0.0134, -0.0030), (0.0095, -0.0044), (0.0005, -0.0046)])
    # a small ring joins it to the band
    loop_c = line[0] + out[0] * 0.0052 - way * 0.0088
    hoop, th = [], []
    for i in range(12):
        g = 2 * math.pi * i / 12
        c = loop_c + (a * math.cos(g) + way * math.sin(g)) * 0.0048
        o = a * math.cos(g) + way * math.sin(g)
        for j in range(6):
            h = 2 * math.pi * j / 6
            hoop.append(c + (o * math.cos(h) + out[0] * math.sin(h)) * 0.0011)
    for i in range(12):
        for j in range(6):
            p0, p1 = i * 6 + j, i * 6 + (j + 1) % 6
            q0, q1 = ((i + 1) % 12) * 6 + j, ((i + 1) % 12) * 6 + (j + 1) % 6
            th += [(p0, q0, p1), (p1, q0, q1)]
    # the buckle, on its left side
    k = int(n * 0.17)
    c, o = line[k] + out[k] * 0.0036, out[k]
    along = unit(line[k + 1] - line[k - 1])
    box, tb = [], []
    w, h, r = 0.0085, 0.0112, 0.0014
    path = [(-w, -h), (w, -h), (w, h), (-w, h)]
    for i, (u, v) in enumerate(path):
        for j in range(5):
            g = 2 * math.pi * j / 5
            corner = unit(along * np.sign(u) + way * np.sign(v))
            box.append(c + along * u + way * v + corner * r * math.cos(g) + o * r * math.sin(g))
        for j in range(5):
            p0, p1, q0, q1 = i * 5 + j, i * 5 + (j + 1) % 5, ((i + 1) % 4) * 5 + j, ((i + 1) % 4) * 5 + (j + 1) % 5
            tb += [(p0, q0, p1), (p1, q0, q1)]
    brass_p, brass_t = [rim], list(tr)
    for q, t in ((np.array(hoop), th), (np.array(box), tb)):
        s = sum(len(x) for x in brass_p)
        brass_p.append(q)
        brass_t += [(x + s, y + s, z + s) for x, y, z in t]
    move = form.from_model
    band["points"] = move(band["points"])
    return band, {"points": move(np.concatenate(brass_p)), "triangles": brass_t}, {"points": move(glass), "triangles": tg}


__all__ = ["claws", "collar", "dogrig", "eye", "follow", "teeth"]
