"""The leaf sheet: sprays of leaves with a cut-out shape, drawn leaf by leaf with numpy.

One square picture with alpha (``leaf_color.png``). Places are listed in ``parts.LEAVES``: the feathery
leaves of a rain tree, broad leaves of a pongamia, bougainvillea, long blades for pots, and two
squares of what lies on the ground: old leaves and the pink petals of a tabebuia.

Usage: ``.venv/Scripts/python.exe scripts/street/leaves.py``
"""

from __future__ import annotations

import math
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from scipy import ndimage as ndi
from textures import OUT, to_srgb, write_png

SS = 2  # drawn at twice the size


class Sheet:
    def __init__(self, w, h, seed):
        self.w, self.h = w * SS, h * SS
        self.rgb = np.zeros((self.h, self.w, 3), np.float32)
        self.a = np.zeros((self.h, self.w), np.float32)
        self.rng = np.random.default_rng(seed)
        fine = self.rng.normal(size=(self.h, self.w)).astype(np.float32)
        self.grain = ndi.gaussian_filter(fine, 2.2 * SS)
        self.grain /= self.grain.std()

    def _box(self, x, y, r):
        x0, x1 = max(0, int(x - r)), min(self.w, int(x + r) + 1)
        y0, y1 = max(0, int(y - r)), min(self.h, int(y + r) + 1)
        return x0, x1, y0, y1

    def shadow(self, x, y, r, dark=0.62):
        """What lies below a new leaf gets darker."""
        x0, x1, y0, y1 = self._box(x, y, r)
        if x1 <= x0 or y1 <= y0:
            return
        yy, xx = np.mgrid[y0:y1, x0:x1]
        d = np.hypot(xx - x, yy - y) / r
        self.rgb[y0:y1, x0:x1] *= (1 - (1 - dark) * np.clip(1 - d, 0, 1) ** 0.7)[..., None]

    def leaf(
        self,
        x,
        y,
        angle,
        length,
        width,
        colour,
        tip=0.65,
        base=0.45,
        rib=1.35,
        veins=9,
        fold=0.13,
        bend=0.0,
        shade=True,
    ):
        """One leaf from its stalk at (x, y), in units of the sheet's height; angle 0 points up."""
        s = self.h
        x, y, length, width = x * s, y * s, length * s, width * s
        dx, dy = math.sin(angle), -math.cos(angle)
        cx, cy = x + dx * length / 2, y + dy * length / 2
        r = length * 0.62 + width
        if shade:
            self.shadow(cx + 0.06 * length, cy + 0.10 * length, r * 0.95)
        x0, x1, y0, y1 = self._box(cx, cy, r)
        if x1 <= x0 or y1 <= y0:
            return
        yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
        u = ((xx - x) * dx + (yy - y) * dy) / length
        v = ((xx - x) * -dy + (yy - y) * dx) / (width / 2)
        v = v - bend * (u * u) * length / width * 2
        inside = (u > 0) & (u < 1)
        uc = np.clip(u, 1e-4, 1 - 1e-4)
        peak = base / (base + tip)
        outline = (uc**base) * ((1 - uc) ** tip) / (peak**base * (1 - peak) ** tip)
        m = inside & (np.abs(v) < outline)
        if not m.any():
            return
        side = np.sign(v)
        k = 1 + fold * side + 0.10 * self.grain[y0:y1, x0:x1]
        k = k * (0.78 + 0.34 * uc) * (1 - 0.16 * (np.abs(v) / np.maximum(outline, 1e-3)) ** 3)
        if veins:
            line = np.abs(((uc * veins - np.abs(v) * 0.9) % 1) - 0.5)
            k = k * (1 + 0.10 * (line < 0.07))
        c = np.asarray(colour, np.float32) * k[..., None]
        mid = np.abs(v) * width / 2 < max(0.7 * SS, width * 0.022)
        c = np.where(mid[..., None], c * rib, c)
        self.rgb[y0:y1, x0:x1][m] = c[m]
        self.a[y0:y1, x0:x1][m] = 1

    def stem(self, pts, width, colour):
        """A thin twig through points (units of the height)."""
        pts = np.asarray(pts) * self.h
        for a, b in zip(pts, pts[1:], strict=False):
            n = max(2, int(np.hypot(*(b - a)) / 2))
            for t in np.linspace(0, 1, n):
                q = a + (b - a) * t
                r = max(0.8, width * self.h / 2)
                x0, x1, y0, y1 = self._box(*q, r + 1)
                if x1 <= x0 or y1 <= y0:
                    continue
                yy, xx = np.mgrid[y0:y1, x0:x1]
                m = np.hypot(xx - q[0], yy - q[1]) < r
                self.rgb[y0:y1, x0:x1][m] = colour
                self.a[y0:y1, x0:x1][m] = 1

    def done(self):
        """Half size, with the colour carried on outside the leaves (no dark or white edges)."""
        h, w = self.h // SS, self.w // SS
        a = self.a.reshape(h, SS, w, SS).mean((1, 3))
        rgb = (self.rgb * self.a[..., None]).reshape(h, SS, w, SS, 3).mean((1, 3))
        for r in (1, 3, 9, 27, 81):
            if r == 1:
                fill, weight = rgb.copy(), a.copy()
            else:
                g = ndi.gaussian_filter(a, r)
                c = np.stack([ndi.gaussian_filter(rgb[..., i], r) for i in range(3)], -1)
                take = weight < 1e-3
                fill[take], weight[take] = c[take], g[take]
        colour = fill / np.maximum(weight, 1e-5)[..., None]
        return np.concatenate([to_srgb(colour), a[..., None]], -1)


GREEN = np.array([0.060, 0.115, 0.022])


def shade_of(rng, base, spread=0.18, warm=0.10):
    k = np.exp(rng.normal(0, spread))
    w = rng.normal(0, warm)
    return np.clip(np.asarray(base) * k * np.array([1 + 1.6 * w, 1 + 0.4 * w, 1 - w]), 0.001, 1)


def feather():
    """Three compound leaves of a rain tree, with the sky between their leaflets."""
    s = Sheet(1024, 1024, 3)
    r = s.rng
    for x, y, a, size in (
        (0.50, 0.98, -0.66, 0.70),
        (0.50, 0.98, 0.70, 0.68),
        (0.50, 0.99, 0.03, 0.86),
    ):
        d = np.array([math.sin(a), -math.cos(a)])
        n = np.array([-d[1], d[0]])
        curve = r.uniform(-0.12, 0.12)
        axis = lambda t, d=d, n=n, x=x, y=y, size=size, curve=curve: (
            np.array([x, y]) + d * size * t + n * curve * t * t
        )
        s.stem([axis(t) for t in np.linspace(0, 0.97, 14)], 0.006, (0.075, 0.075, 0.028))
        for i in range(6):
            t = 0.24 + 0.75 * i / 5
            for side in (-1, 1):
                pa = a + side * r.uniform(0.85, 1.05) * (1 - 0.35 * t)
                plen = size * 0.40 * math.sin(math.pi * (0.22 + 0.62 * t)) * r.uniform(0.9, 1.05)
                pd = np.array([math.sin(pa), -math.cos(pa)])
                p0 = axis(t)
                s.stem([p0, p0 + pd * plen], 0.0032, (0.075, 0.085, 0.025))
                tint = shade_of(r, GREEN, 0.12, 0.08)
                for j in range(9):
                    u = 0.10 + 0.88 * j / 8
                    q = p0 + pd * plen * u
                    ll = 0.066 * size * (0.72 + 0.5 * u) * r.uniform(0.9, 1.1)
                    for ls in (-1, 1):
                        s.leaf(
                            *q,
                            pa + ls * r.uniform(0.95, 1.25),
                            ll,
                            ll * 0.44,
                            shade_of(r, tint, 0.13, 0.05),
                            tip=0.42,
                            base=0.42,
                            veins=0,
                            rib=1.25,
                            shade=j % 2 == 0,
                        )
    return s.done()


def broad():
    """A twig of pongamia: glossy pointed leaves in rows."""
    s = Sheet(1024, 1024, 5)
    r = s.rng
    for x, y, a, size, count in (
        (0.5, 0.98, -0.72, 0.50, 5),
        (0.5, 0.98, 0.74, 0.50, 5),
        (0.5, 0.88, -0.34, 0.62, 6),
        (0.5, 0.90, 0.38, 0.62, 6),
        (0.5, 0.99, 0.02, 0.76, 7),
    ):
        d = np.array([math.sin(a), -math.cos(a)])
        tip = np.array([x, y]) + d * size
        s.stem([(x, y), tip], 0.008, (0.09, 0.075, 0.035))
        for i in range(count):
            t = 0.22 + 0.74 * i / (count - 1)
            q = np.array([x, y]) + d * size * t
            for side in (-1, 1):
                ll = 0.19 * r.uniform(0.82, 1.1) * (1.0 - 0.18 * t)
                s.leaf(
                    *q,
                    a + side * r.uniform(0.7, 1.15) * (1 - 0.3 * t),
                    ll,
                    ll * r.uniform(0.44, 0.54),
                    shade_of(r, GREEN * 0.95, 0.2, 0.12),
                    tip=0.85,
                    base=0.5,
                    bend=r.uniform(-0.25, 0.25),
                )
        s.leaf(
            *tip,
            a + r.uniform(-0.2, 0.2),
            0.2,
            0.1,
            shade_of(r, GREEN * 1.2, 0.2, 0.1),
            tip=0.85,
            base=0.5,
        )
    return s.done()


def flower():
    """Bougainvillea: papery magenta bracts over small leaves."""
    s = Sheet(1024, 1024, 7)
    r = s.rng
    for k in range(5):
        a = (k - 2) * 0.42 + r.uniform(-0.1, 0.1)
        s.stem(
            [(0.5, 0.98), (0.5 + 0.45 * math.sin(a), 0.98 - 0.85 * math.cos(a))],
            0.006,
            (0.07, 0.05, 0.03),
        )
    for _ in range(46):
        x, y = np.clip([0.5 + r.normal(0, 0.19), 0.5 + r.normal(0, 0.20)], 0.17, 0.83)
        ll = r.uniform(0.09, 0.15)
        s.leaf(
            x,
            y,
            r.uniform(-3.1, 3.1),
            ll,
            ll * 0.6,
            shade_of(r, GREEN * 1.05, 0.2, 0.1),
            tip=0.75,
            base=0.4,
        )
    for _ in range(78):
        x, y = np.clip([0.5 + r.normal(0, 0.20), 0.48 + r.normal(0, 0.20)], 0.11, 0.89)
        turn = r.uniform(0, 6.28)
        pink = shade_of(r, (0.47, 0.020, 0.170), 0.22, 0.10)
        for i in range(3):
            ll = r.uniform(0.070, 0.092)
            s.leaf(
                x,
                y,
                turn + i * 2.09,
                ll,
                ll * 0.86,
                shade_of(r, pink, 0.08, 0.02),
                tip=0.42,
                base=0.5,
                veins=6,
                rib=0.78,
                fold=0.08,
            )
        s.leaf(x, y, turn + 0.6, 0.012, 0.009, (0.62, 0.55, 0.30), veins=0, shade=False)
    return s.done()


def blade():
    """Long arching leaves of a pot palm."""
    s = Sheet(1024, 512, 9)
    r = s.rng
    order = np.linspace(-1.35, 1.35, 21)
    r.shuffle(order)
    for a in order:
        ll = r.uniform(0.80, 0.98) * (1 - 0.10 * abs(a))
        s.leaf(
            1.0 + r.normal(0, 0.012),
            0.99,
            a,
            ll,
            0.085,
            shade_of(r, GREEN * 1.25, 0.2, 0.12),
            tip=0.95,
            base=0.28,
            veins=0,
            rib=1.3,
            bend=0.10 * a,
        )
    return s.done()


def ground(petals=False):
    """What the rain left on the footpath."""
    s = Sheet(512, 512, 13 if petals else 11)
    r = s.rng
    if petals:
        for _ in range(34):
            x, y = r.uniform(0.12, 0.88, 2)
            ll = r.uniform(0.065, 0.10)
            c = shade_of(r, (0.62, 0.27, 0.40), 0.14, 0.05)
            for i in range(int(r.integers(1, 5))):
                s.leaf(
                    x,
                    y,
                    r.uniform(0, 6.28) + i * 1.3,
                    ll,
                    ll * 0.8,
                    c,
                    tip=0.30,
                    base=0.6,
                    veins=4,
                    rib=0.9,
                )
    else:
        for _ in range(26):
            x, y = r.uniform(0.21, 0.79, 2)
            ll = r.uniform(0.10, 0.2)
            c = [
                (0.15, 0.085, 0.030),
                (0.20, 0.135, 0.030),
                (0.085, 0.050, 0.024),
                (0.085, 0.10, 0.025),
            ][int(r.integers(4))]
            s.leaf(
                x,
                y,
                r.uniform(0, 6.28),
                ll,
                ll * r.uniform(0.35, 0.55),
                shade_of(r, c, 0.25, 0.1),
                tip=0.8,
                base=0.5,
                bend=r.uniform(-0.4, 0.4),
            )
    return s.done()


TILES = {  # function: row, column
    "feather": (0, 0),
    "broad": (0, 1024),
    "flower": (1024, 0),
    "blade": (1024, 1024),
    "old_leaves": (1536, 1024),
    "petals": (1536, 1536),
}


def draw(name):
    tiles = {"feather": feather, "broad": broad, "flower": flower, "blade": blade}
    return name, tiles[name]() if name in tiles else ground(petals=name == "petals")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    out = np.zeros((2048, 2048, 4))
    with ProcessPoolExecutor(6) as pool:
        for name, tile in pool.map(draw, TILES):
            y, x = TILES[name]
            out[y : y + tile.shape[0], x : x + tile.shape[1]] = tile
    write_png(OUT / "leaf_color.png", out)
    print("leaf sheet written")
