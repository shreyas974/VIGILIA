"""Surface textures of the street, computed from scratch with numpy (no photographs, no downloads).

Every texture tiles without a seam and has a size in metres, so a stone in the asphalt is as big as
a stone. Each one is written as three pictures into ``assets/textures`` (git-ignored; rerun to make
them again):

- ``<name>_color.png``: base colour, sRGB;
- ``<name>_normal.png``: OpenGL normal map from the computed height;
- ``<name>_orm.png``: occlusion, roughness, metalness.

Usage: ``.venv/Scripts/python.exe scripts/street/textures.py [names …]``
"""

from __future__ import annotations

import struct
import sys
import zlib
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "assets" / "textures"
N = 2048


def rng_of(name: str) -> np.random.Generator:
    return np.random.default_rng(sum(ord(c) * (i + 7) for i, c in enumerate(name)))


def smooth(a, lo, hi):
    t = np.clip((a - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    if np.ndim(t) == 2 and max(np.ndim(a), np.ndim(b)) in (1, 3):  # colours, not heights
        t = t[..., None]
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


def noise(rng, cells, n=N, stretch=(1.0, 1.0), octaves=1, gain=0.5):
    """Smooth periodic noise, mean 0 and spread 1; ``cells`` waves across the tile.

    ``stretch`` makes the marks longer along x and y: (1, 10) gives upright streaks.
    """
    fy = np.fft.fftfreq(n, 1 / n)[:, None] * stretch[1]
    fx = np.fft.rfftfreq(n, 1 / n)[None, :] * stretch[0]
    f = np.hypot(fx, fy)
    total = np.zeros((n, n))
    for o in range(octaves):
        c = cells * 2**o
        band = np.exp(-(((np.log2(np.maximum(f, 1e-6)) - np.log2(c)) / 0.55) ** 2))
        layer = np.fft.irfft2(np.fft.rfft2(rng.normal(size=(n, n))) * band, s=(n, n))
        total += gain**o * layer / layer.std()
    return total / total.std()


def cloud(rng, cells, n=N, slope=1.8):
    """Periodic noise with every size below the tile: stains, dust, wear."""
    fy, fx = np.fft.fftfreq(n, 1 / n)[:, None], np.fft.rfftfreq(n, 1 / n)[None, :]
    f = np.hypot(fx, fy)
    band = np.where(f < cells * 0.5, 0, 1 / np.maximum(f, 1) ** slope)
    layer = np.fft.irfft2(np.fft.rfft2(rng.normal(size=(n, n))) * band, s=(n, n))
    return layer / layer.std()


def cells(rng, count, n=N, jitter=1.0, aspect=1.0):
    """Periodic Voronoi: distance to the nearest and second nearest point (in tiles) and its number."""
    side = int(np.sqrt(count))
    gx, gy = np.meshgrid(np.arange(side), np.arange(side))
    p = np.stack([gx.ravel(), gy.ravel()], 1) + 0.5 + jitter * (rng.random((side * side, 2)) - 0.5)
    p /= side
    ids = np.arange(len(p))
    shifts = [(-1, 0, 1)] * 2
    wrapped, owner = [], []
    for sx in shifts[0]:
        for sy in shifts[1]:
            q = p + (sx, sy)
            near = (q > -0.1).all(1) & (q < 1.1).all(1)
            wrapped.append(q[near])
            owner.append(ids[near])
    q, owner = np.concatenate(wrapped), np.concatenate(owner)
    scale = np.array([1.0, aspect])
    axis = (np.arange(n) + 0.5) / n
    x, y = np.meshgrid(axis, axis)
    d, i = cKDTree(q * scale).query(np.stack([x.ravel(), y.ravel()], 1) * scale, k=2, workers=3)
    return d[:, 0].reshape(n, n), d[:, 1].reshape(n, n), owner[i[:, 0]].reshape(n, n), len(p)


def blur(a, px):
    return ndi.gaussian_filter(a, px, mode="wrap")


def normal_map(height_m, size_m, strength=1.0):
    """Normals of a height in metres on a tile of ``size_m``."""
    step = size_m / height_m.shape[0]
    dx = (np.roll(height_m, -1, 1) - np.roll(height_m, 1, 1)) / (2 * step) * strength
    dy = (np.roll(height_m, -1, 0) - np.roll(height_m, 1, 0)) / (2 * step) * strength
    nz = 1 / np.sqrt(1 + dx * dx + dy * dy)
    return np.stack([-dx * nz, dy * nz, nz], -1)


def occlusion(height_m, radius_px, depth_m):
    """Dark in the hollows: how far a point lies below its surroundings."""
    below = blur(height_m, radius_px) - height_m
    return np.clip(1 - np.clip(below / depth_m, 0, 1) * 0.75, 0, 1)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, 12.92 * c, 1.055 * c ** (1 / 2.4) - 0.055)


def lin(hexa: str):
    c = np.array([int(hexa[i : i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def write_png(path, a):
    """An 8-bit PNG of an array with values 0 to 1 (3 or 4 channels)."""
    a = (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
    h, w, c = a.shape
    up = a.copy()
    up[1:] -= a[:-1]  # the "up" filter: photographs of stone pack better as differences
    rows = np.concatenate([np.full((h, 1), 2, np.uint8), up.reshape(h, w * c)], 1)

    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    head = struct.pack(">IIBBBBB", w, h, 8, {3: 2, 4: 6}[c], 0, 0, 0)
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", head)
        + chunk(b"IDAT", zlib.compress(rows.tobytes(), 1))
        + chunk(b"IEND", b"")
    )


def save(name, color, height_m, size_m, rough, ao=None, metal=0.0, strength=1.0):
    OUT.mkdir(parents=True, exist_ok=True)
    n = height_m.shape[0]
    ao = np.ones((n, n)) if ao is None else ao
    write_png(OUT / f"{name}_color.png", to_srgb(color))
    write_png(OUT / f"{name}_normal.png", normal_map(height_m, size_m, strength) * 0.5 + 0.5)
    orm = np.stack([ao, np.broadcast_to(rough, (n, n)), np.broadcast_to(metal, (n, n))], -1)
    write_png(OUT / f"{name}_orm.png", orm)
    print(
        name,
        "colour",
        np.round(color.reshape(-1, 3).mean(0), 3),
        "rough",
        round(float(np.mean(rough)), 2),
        flush=True,
    )


# ---------------------------------------------------------------------------------------- surfaces


def asphalt():
    """Two metres of old, dry bitumen road: worn stones of 4 to 12 mm in grey binder, pale dust, fine cracks."""
    r = rng_of("asphalt")
    f1, f2, who, count = cells(r, 42_000)
    f1b, _, whob, countb = cells(r, 160_000)
    size = r.uniform(0.7, 1.25, count)[who]
    rise = r.beta(2.2, 1.6, count)[who]
    edge = (f2 - f1) * np.sqrt(count) * size
    stone = smooth(edge, 0.10, 0.62) * rise
    grit = smooth(1 - f1b * np.sqrt(countb), 0.3, 0.9) * r.random(countb)[whob]
    wear = 0.5 + 0.5 * np.tanh(cloud(r, 2) * 0.9)
    height = np.minimum(stone * 2.6e-3, 1.7e-3) + grit * 0.45e-3 + noise(r, 9) * 0.5e-3
    tone = r.normal(0, 1, count)[who]
    warm = r.random(count)[who]
    rock = np.exp(np.log(0.168) + 0.30 * tone)[..., None] * mix(
        np.array([0.98, 1.0, 1.03]), np.array([1.12, 1.0, 0.84]), warm
    )
    binder = 0.066 * np.exp(0.25 * noise(r, 60, octaves=3))[..., None] * np.array([1.0, 0.99, 0.97])
    shown = smooth(stone, 0.18, 0.55) * (0.45 + 0.55 * wear)
    color = mix(binder, rock, shown)
    dust = (0.14 + 0.62 * smooth(cloud(r, 1.2), -0.5, 3.0)) * (1 - 0.6 * shown)
    color = mix(color, np.array([0.205, 0.180, 0.150]), dust)
    line = np.abs(noise(r, 3.2, octaves=4, gain=0.55))
    crack = (1 - smooth(line, 0.006, 0.022)) * smooth(noise(r, 1.6), 0.55, 1.25)
    height -= crack * 3e-3
    color = mix(color, np.array([0.022, 0.021, 0.020]), crack * 0.85)
    rough = np.clip(0.97 - 0.14 * shown * wear + 0.03 * noise(r, 90), 0.55, 1)
    save("asphalt", color, height, 2.0, rough, occlusion(height, 9, 1.6e-3) * (1 - 0.5 * crack))


def granite():
    """One metre of grey Bengaluru granite, sawn and flamed: crystals of 2 to 4 mm."""
    r = rng_of("granite")
    f1, f2, who, count = cells(r, 120_000)
    kind = r.random(count)[who]
    tone = r.normal(0, 1, count)[who]
    big = noise(r, 26, octaves=3)
    white = np.array([0.42, 0.405, 0.38]) * np.exp(0.16 * tone)[..., None]
    grey = np.array([0.225, 0.225, 0.225]) * np.exp(0.2 * tone)[..., None]
    pink = np.array([0.30, 0.24, 0.205]) * np.exp(0.15 * tone)[..., None]
    black = np.array([0.026, 0.027, 0.03]) * np.exp(0.3 * tone)[..., None]
    k = kind + 0.07 * big
    color = np.where(
        (k < 0.16)[..., None],
        black,
        np.where((k < 0.50)[..., None], grey, np.where((k < 0.62)[..., None], pink, white)),
    )
    height = r.normal(0, 1, count)[who] * 0.16e-3 + noise(r, 45, octaves=4, gain=0.6) * 0.32e-3
    height = blur(height, 0.8) + noise(r, 5) * 0.4e-3
    stain = smooth(cloud(r, 1.1), 0.0, 2.6)
    color = color * mix(1.0, np.array([0.62, 0.57, 0.50]), stain * 0.8)
    pores = smooth(noise(r, 150, octaves=2), 1.9, 2.9)
    color = color * (1 - 0.6 * pores)[..., None]
    height -= pores * 0.8e-3
    rough = np.clip(0.80 + 0.06 * noise(r, 70) - 0.08 * (kind > 0.62), 0.45, 1)
    save("granite", color, height, 1.0, rough, occlusion(height, 6, 0.9e-3))


def _herringbone(n, unit):
    """Number and distance to the edge (in units) of 2:1 blocks laid at right angles."""
    axis = (np.arange(n) + 0.5) / n * unit
    x, y = np.meshgrid(axis, axis)
    cx, cy = np.floor(x).astype(int), np.floor(y).astype(int)
    k = (cx - cy) % 4
    flat = k < 2  # lies along x: covers k = 0 and 1
    x0 = np.where(flat, cx - k, cx)
    y0 = cy
    y0 = np.where(~flat, np.where(k == 2, cy - 1, cy), y0)
    w = np.where(flat, 2.0, 1.0)
    h = np.where(flat, 1.0, 2.0)
    u, v = x - x0, y - y0
    edge = np.minimum(np.minimum(u, w - u), np.minimum(v, h - v))
    who = ((x0 % unit).astype(int) * 131 + (y0 % unit).astype(int) * 977 + flat) % 4093
    return who, edge


def pavers():
    """Two metres of pressed concrete blocks, 10 by 20 cm, grey with some brick red, sand in the joints."""
    r = rng_of("pavers")
    who, edge = _herringbone(N, 20)
    edge_m = edge * 0.1
    per = r.normal(0, 1, 4093)[who]
    red = (r.random(4093) < 0.16)[who]
    lift = r.normal(0, 1, 4093)[who] * 0.7e-3
    top = smooth(edge_m, 0.0012, 0.0075)
    grains = noise(r, 260, octaves=2) * 0.16e-3
    height = top * (5.2e-3 + lift) + grains * top + noise(r, 7) * 0.5e-3
    grey = np.array([0.245, 0.235, 0.215]) * np.exp(0.13 * per)[..., None]
    brick = np.array([0.215, 0.092, 0.058]) * np.exp(0.14 * per)[..., None]
    face = (
        np.where(red[..., None], brick, grey)
        * np.exp(0.10 * noise(r, 240, octaves=2) + 0.10 * noise(r, 22, octaves=3))[..., None]
    )
    joint = np.array([0.105, 0.088, 0.066]) * np.exp(0.2 * noise(r, 120))[..., None]
    moss = smooth(cloud(r, 1.4), 0.9, 2.4)
    joint = mix(joint, np.array([0.035, 0.048, 0.017]), moss)
    color = mix(joint, face, smooth(edge_m, 0.0015, 0.0040))
    grime = smooth(cloud(r, 1.0), -0.2, 2.4)
    color = color * mix(1.0, np.array([0.52, 0.48, 0.42]), grime * 0.75)
    rough = np.clip(0.86 + 0.05 * noise(r, 160) + 0.06 * (1 - top), 0.5, 1)
    save("pavers", color, height, 2.0, rough, occlusion(height, 10, 3.4e-3))


def plaster():
    """Three metres of painted wall: roller stipple over uneven plaster, hairline cracks, small chips.

    Nearly white; every wall gives it its own colour.
    """
    r = rng_of("plaster")
    wave = noise(r, 4, octaves=3, gain=0.55)
    stipple = noise(r, 330, octaves=2, gain=0.7)
    drag = noise(r, 60, stretch=(0.35, 2.2), octaves=2)
    height = wave * 1.1e-3 + stipple * 0.10e-3 + drag * 0.12e-3
    line = np.abs(noise(r, 2.6, octaves=5, gain=0.6))
    crack = (1 - smooth(line, 0.003, 0.012)) * smooth(noise(r, 1.7), 0.7, 1.5)
    chips = smooth(noise(r, 26, octaves=4, gain=0.62) + 0.7 * noise(r, 2.0), 3.35, 3.5)
    height -= crack * 0.7e-3 + chips * 0.8e-3
    tone = 0.80 * np.exp(0.030 * noise(r, 3.0, octaves=5, gain=0.7) + 0.02 * drag)
    color = tone[..., None] * np.ones(3)
    color = mix(color, np.array([0.44, 0.42, 0.385]), chips * 0.9)
    color = mix(color, np.array([0.26, 0.245, 0.22]), crack * 0.6)
    rough = np.clip(0.82 + 0.05 * noise(r, 12) + 0.10 * chips, 0.5, 1)
    save("plaster", color, height, 3.0, rough, occlusion(height, 8, 1.2e-3))


def concrete():
    """Two metres of bare cement: pores, trowel marks, water stains."""
    r = rng_of("concrete")
    fine = noise(r, 300, octaves=2)
    height = noise(r, 6, octaves=4) * 0.8e-3 + fine * 0.10e-3
    f1, _, who, count = cells(r, 9_000)
    hole = smooth(1 - f1 * np.sqrt(count) * r.uniform(4.5, 14, count)[who], 0.0, 0.55) * (
        r.random(count)[who] < 0.25
    )
    height -= hole * 1.5e-3
    tone = np.exp(0.10 * cloud(r, 1.2) + 0.04 * fine + 0.07 * noise(r, 14, octaves=3))
    color = np.array([0.255, 0.245, 0.225]) * tone[..., None]
    streak = smooth(noise(r, 12, stretch=(1.0, 12.0), octaves=2), 0.4, 2.0)
    color = color * mix(1.0, np.array([0.42, 0.40, 0.37]), streak * 0.65)
    color = color * (1 - 0.6 * hole)[..., None]
    rough = np.clip(0.88 + 0.04 * fine, 0.6, 1)
    save("concrete", color, height, 2.0, rough, occlusion(height, 7, 1.2e-3))


def bark():
    """Eighty centimetres of rain tree bark: long furrowed plates, grey with brown in the cracks."""
    r = rng_of("bark")
    bend = noise(r, 3, stretch=(1.0, 1.5), octaves=3)
    ridge = 1 - np.abs(noise(r, 11, stretch=(1.0, 5.0), octaves=3, gain=0.5) + 0.25 * bend)
    ridge += 0.35 * (1 - np.abs(noise(r, 24, stretch=(1.0, 3.5), octaves=2)))
    broken = np.abs(noise(r, 12, stretch=(1.6, 0.8), octaves=2))
    plate = smooth(ridge, -0.4, 1.15) * mix(0.55, 1.0, smooth(broken, 0.02, 0.28))
    fine = noise(r, 150, stretch=(1.0, 2.0), octaves=2)
    height = plate * 8e-3 + fine * 0.35e-3 + noise(r, 40, stretch=(1, 2), octaves=2) * 0.6e-3
    top = (
        np.array([0.175, 0.152, 0.126])
        * np.exp(0.20 * noise(r, 22, stretch=(1, 3), octaves=3))[..., None]
    )
    deep = np.array([0.040, 0.027, 0.018])
    color = mix(deep, top, smooth(plate, 0.15, 0.85))
    lichen = (
        smooth(cloud(r, 1.6), 0.6, 1.9)
        * smooth(plate, 0.5, 0.9)
        * smooth(noise(r, 42, octaves=3), -0.4, 0.8)
    )
    color = mix(color, np.array([0.27, 0.285, 0.225]), lichen * 0.6)
    save(
        "bark", color, height, 0.8, np.clip(0.92 + 0.03 * fine, 0.7, 1), occlusion(height, 14, 6e-3)
    )


def _paint(name, paint, rust_share, gloss=0.42, corrugated=False):
    """One and a half metres of painted steel with rust where the paint has gone."""
    r = rng_of(name)
    spots = noise(r, 10, octaves=5, gain=0.68) + 0.7 * cloud(r, 1.2)
    limit = np.quantile(spots, 1 - rust_share)
    rust = smooth(spots, limit, limit + 0.35)
    halo = smooth(spots, limit - 0.5, limit)
    runs = np.zeros_like(rust)
    gone = rust.copy()
    for _ in range(7):  # water carries the rust down the wall
        gone = np.maximum(blur(np.roll(gone, 28, 0), 5) * 0.86, 0)
        runs = np.maximum(runs, gone)
    height = noise(r, 260) * 0.03e-3 - rust * 0.18e-3 + rust * noise(r, 150, octaves=2) * 0.12e-3
    if corrugated:
        y = (np.arange(N) + 0.5) / N * 1.5
        slat = (y % 0.075) / 0.075
        profile = np.sin(np.pi * np.clip(slat / 0.82, 0, 1)) ** 0.6 * 11e-3 - (slat > 0.82) * 1.5e-3
        height = height + blur(np.repeat(profile[:, None], N, 1), (1.2, 0)) + noise(r, 5) * 0.9e-3
    tone = np.exp(0.05 * noise(r, 4, octaves=4))
    color = lin(paint) * tone[..., None]
    color = mix(
        color, color * np.array([0.72, 0.56, 0.42]), np.clip(runs * 0.8 + halo * 0.35, 0, 1)
    )
    brown = np.array([0.135, 0.052, 0.022]) * np.exp(0.45 * noise(r, 90, octaves=3))[..., None]
    color = mix(color, brown, rust)
    dust = smooth(cloud(r, 1.4), -0.3, 2.4) * 0.35
    color = mix(color, np.array([0.20, 0.175, 0.14]), dust)
    rough = np.clip(mix(gloss + 0.30 * dust, 0.92, rust) + 0.03 * noise(r, 70), 0.2, 1)
    save(name, color, height, 1.5, rough, occlusion(height, 16, 9e-3) if corrugated else None)


def shutter():
    _paint("shutter", "#5b7f94", 0.05, 0.45, corrugated=True)


def steel_green():
    _paint("steel_green", "#2f4a3c", 0.045)


def steel_black():
    _paint("steel_black", "#26282a", 0.06, 0.4)


def steel_grey():
    _paint("steel_grey", "#8d9295", 0.02, 0.38)


def teak():
    """One metre of oiled teak door, the grain upright."""
    r = rng_of("teak")
    axis = (np.arange(N) + 0.5) / N
    x, _ = np.meshgrid(axis, axis)
    bend = noise(r, 3, stretch=(1.0, 3.0), octaves=3) * 0.012
    rings = np.sin(2 * np.pi * (x * 26 + bend * 26)) * 0.5 + 0.5
    fibre = noise(r, 300, stretch=(1.0, 30.0), octaves=2)
    tone = rings**1.7 * 0.7 + 0.3 * smooth(noise(r, 7, stretch=(1, 5)), -1.5, 1.5)
    color = (
        mix(np.array([0.165, 0.076, 0.030]), np.array([0.062, 0.024, 0.010]), tone)
        * np.exp(0.12 * fibre)[..., None]
    )
    height = fibre * 0.05e-3 - rings * 0.08e-3
    save("teak", color, height, 1.0, np.clip(0.42 + 0.06 * fibre + 0.08 * tone, 0.2, 0.9))


def cloth():
    """Forty centimetres of silver-grey car cover: a fine weave."""
    r = rng_of("cloth")
    axis = (np.arange(N) + 0.5) / N
    x, y = np.meshgrid(axis, axis)
    threads = 256
    over = ((np.floor(x * threads) + np.floor(y * threads)) % 2) * 2 - 1
    weave = np.abs(np.sin(np.pi * x * threads)) * (over > 0) + np.abs(
        np.sin(np.pi * y * threads)
    ) * (over < 0)
    height = weave * 0.10e-3 + noise(r, 14, octaves=3) * 0.05e-3
    color = (
        np.array([0.30, 0.305, 0.315])
        * np.exp(0.05 * noise(r, 40, octaves=3) - 0.10 * (1 - weave))[..., None]
    )
    save("cloth", color, height, 0.4, np.clip(0.62 + 0.10 * (1 - weave), 0, 1))


def soil():
    """One metre of wet red earth with bits of leaf, for tree pits and pots."""
    r = rng_of("soil")
    f1, f2, who, count = cells(r, 14_000)
    lump = smooth((f2 - f1) * np.sqrt(count), 0.05, 0.8) * r.random(count)[who]
    height = lump * 5e-3 + noise(r, 12, octaves=5, gain=0.62) * 3.2e-3
    color = (
        np.array([0.105, 0.048, 0.026])
        * np.exp(0.28 * noise(r, 20, octaves=4) + 0.35 * (lump - 0.4))[..., None]
    )
    litter = smooth(noise(r, 60, stretch=(1, 0.4), octaves=2), 1.6, 1.9)
    color = mix(color, np.array([0.17, 0.12, 0.055]), litter * 0.8)
    save("soil", color, height, 1.0, np.full((N, N), 0.93), occlusion(height, 10, 5e-3))


SURFACES = {
    f.__name__: f
    for f in (
        asphalt,
        granite,
        pavers,
        plaster,
        concrete,
        bark,
        shutter,
        steel_green,
        steel_black,
        steel_grey,
        teak,
        cloth,
        soil,
    )
}


def make(name: str) -> None:
    SURFACES[name]()


if __name__ == "__main__":
    names = sys.argv[1:] or list(SURFACES)
    with ProcessPoolExecutor(6) as pool:
        list(pool.map(make, names))
