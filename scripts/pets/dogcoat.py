"""Paints the dog's coat from its shape: hair by hair along the direction it grows, markings, nose, lips.

    python scripts/pets/dogcoat.py [size] [coat ...]

Reads assets/textures/pets/dog/mesh.npz (dog.py -- make) and writes next to it <coat>-color.png,
detail.png (normal x, normal y, shade) and skin.npz (what the mesh stores for each point).
"""

from __future__ import annotations

import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import dogform as form  # noqa: E402
import dogrig  # noqa: E402

CACHE = HERE.parents[1] / "assets" / "textures" / "pets" / "dog"
smooth = dogrig.smooth
MM = 0.001


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


# ------------------------------------------------------------------ noise

_RNG = np.random.default_rng(41)
_PERM = _RNG.permutation(4096).astype(np.int32)
_VALUE = _RNG.random(4096).astype(np.float32)


def noise(p, cell, seed=0):
    """Smooth random numbers (0 to 1) in space, one per `cell` metres."""
    q = p / cell + 1000.0 + seed * 17.31
    i = np.floor(q).astype(np.int32)
    f = (q - i).astype(np.float32)
    f = f * f * (3 - 2 * f)
    out = np.zeros(len(p), np.float32)
    for c in range(8):
        o = ((c >> 0) & 1, (c >> 1) & 1, (c >> 2) & 1)
        h = _PERM[(i[:, 0] + o[0] + seed) & 4095]
        h = _PERM[(h + i[:, 1] + o[1]) & 4095]
        h = _PERM[(h + i[:, 2] + o[2]) & 4095]
        w = np.ones(len(p), np.float32)
        for k in range(3):
            w *= f[:, k] if o[k] else 1 - f[:, k]
        out += w * _VALUE[h]
    return out


def hair(p, flow, cell, long, seed=0):
    """Noise drawn out along the hair: streaks as wide as `cell` and as long as `long` (mean 0, spread 1)."""
    out = np.zeros(len(p), np.float32)
    total = 0.0
    for s in np.linspace(-1, 1, int(np.ceil(long / cell * 1.15)) + 1):
        w = np.exp(-1.4 * s * s)
        out += w * noise(p + flow * (s * long / 2), cell, seed)
        total += w
    out = out / total - 0.5
    return out / max(float(out.std()), 1e-5)


# ------------------------------------------------------------------ what grows where (for points of the body)


def growth(p, names, w):
    """The direction the hair lies in, from the bones and, on the face, away from the nose."""
    out = np.zeros_like(p)
    along = {n: unit(np.array(b[2]) - np.array(b[1])) for n, b in dogrig.BONES.items()}
    for k, n in enumerate(names):
        d = along[n]
        if n.startswith(("neck", "chest", "spine", "hips")):
            d = -d
            d = unit(d + np.array([0, 0.05, -0.30 if n.startswith("neck") else -0.22]))
        if n.startswith("shoulder"):
            d = unit(np.array([0, 0.55, -0.85]))
        if n.startswith("thigh"):
            d = unit(np.array([0, 0.45, -0.9]))
        out += w[:, k : k + 1] * d
    q = np.stack(form.to_head(form.to_model([p[:, i] for i in range(3)])), -1)
    face = 1 - smooth(np.linalg.norm(q * (1, 0.8, 1), axis=1), 70, 110)
    ears = np.zeros(len(p))
    for side in "LR":
        ears += w[:, names.index(f"ear{side}")] + w[:, names.index(f"earTip{side}")]
    away = unit(p - form.head_at(np.array([0.0, -150.0, 2.0])))
    away = unit(away + np.array([0, 0.15, -0.12]))
    f = (face * (1 - np.clip(ears, 0, 1)))[:, None]
    return unit(out * (1 - f) + away * f)


def skin(p, normal, w, names):
    """{what: 0 to 1} for points of the open mouth pose: hairless places and markings."""
    model = form.to_model([p[:, i] for i in range(3)])
    q = form.to_head(model)
    m = [np.abs(q[0]), q[1], q[2]]
    near = form.length(*q) < 190
    far = np.where(near, 0, 100.0)
    jaw = w[:, names.index("jaw")]
    out = {}
    pad = form.ball(m, (0, -143.0, -6), (14.6, 12.0, 10.6))
    pad = form.melt(pad, form.ball(m, (9.0, -143.0, -9.5), (7.2, 9.4, 7.0)), 3)
    out["nose"] = 1 - smooth(pad + far, 0.5, 1.6)
    _, hole, _ = form.lids(m)
    from_eye = form.length(*[m[i] - form.EYE_AT[i] for i in range(3)])
    ring = np.where(from_eye < form.EYE_R + 9, hole, 100) + far
    corner = form.rod(m, (15.6, -55.0, 6.0), (12.2, -59.5, 1.0), 1.4, 0.4) + far
    out["rim"] = np.maximum(1 - smooth(ring, 1.4, 3.2), 1 - smooth(corner, 0.4, 1.8))
    out["ring"] = 1 - smooth(ring, 2.0, 8.0)
    r = form.spin(q, form.JAW_AT, form.GAPE)
    lower, _ = form.jaw(q, 0.0)
    rm = [np.abs(r[0]), r[1], r[2]]
    upper = form.loft(rm, form.UPPER, form.UPPER_LOW, form.UPPER_HIGH, 2.4, 9, 0.30)
    for flew, soft in zip(form.FLEWS, (6, 9, 12)):
        upper = form.melt(upper, form.rod(rm, *flew), soft)
    meet = np.where(jaw > 0.5, upper, lower) + far + np.where(q[1] > -30, 50, 0)
    at = [q[i] + (r[i] - q[i]) * jaw for i in range(3)]
    depth = np.where(near, form.skull([np.where(near, x, 500.0) for x in at], gape=0.0, solid=True), 0)
    front = 1 - smooth(q[1], -58, -50)  # behind the corner of the mouth there is only cheek
    front = front * (1 - smooth(np.abs(at[2] - np.interp(at[1], *form.LIPS.T)), 7, 11))
    out["mouth"] = np.where(q[2] < 5, smooth(-depth, 5.0, 8.0), 0) * near * front
    out["lip"] = np.maximum(1 - smooth(meet, 0.8, 2.6), np.where(q[2] < 5, smooth(-depth, 0.7, 1.8), 0) * near) * front
    ridge = form.curve(at[1], form.LOWER_HIGH)  # on the lower jaw only its rim is black
    out["lip"] = np.where(jaw > 0.5, out["lip"] * smooth(at[2], ridge - 6.5, ridge - 3.0), out["lip"])
    out["off"] = smooth(np.where(near, meet, 50.0), 2.0, 11.0)  # away from the lips
    z = p[:, 2]
    out["pad"] = smooth(-normal[:, 2], 0.45, 0.8) * (1 - smooth(z, 0.006, 0.012))
    # the inside of the ears
    inner = np.zeros(len(p))
    for side, s in (("L", 1), ("R", -1)):
        ear = w[:, names.index(f"ear{side}")] + w[:, names.index(f"earTip{side}")]
        _, cup = form.ear([q[0] * s, q[1], q[2]])
        inner = np.maximum(inner, ear * (1 - smooth(np.abs(cup), 0.6, 2.4)) * smooth(normal @ np.array([0.42 * s, -0.9, 0]), 0.0, 0.4))
    out["inner"] = inner
    out["head"] = near & ((form.length(q[0], q[1] * 0.8, q[2]) < 100) | ((form.length(*q) < 178) & (q[1] < -30)))
    out["q"], out["model"] = np.stack(q, -1), np.stack(model, -1)
    out["jaw"] = jaw
    return out


def markings(p, normal, s, w, names, flow):
    """White and dark patches with edges that run into each other hair by hair."""
    q, model = s["q"], s["model"]
    of = lambda *b: sum(w[:, names.index(n)] for n in b)
    wander = (noise(p, 0.022, 3) - 0.5) * 2 + (noise(p, 0.009, 5) - 0.5)
    x, y, z = np.abs(q[:, 0]), q[:, 1], q[:, 2]
    # face: a blaze that widens to a white muzzle, white chin and throat
    wide = np.interp(y, [-150, -112, -84, -62, -44, -18, 6], [60, 52, 36, 12.5, 7.0, 4.5, -8])
    blaze = smooth(wide + 3.5 * wander - x - np.maximum(0, -z - 20) * 0.0, -3.0, 3.0)
    under = smooth(-z - 24 + 0.22 * (y + 60) + 4 * wander, -5, 5) * (1 - smooth(y, 20, 60))
    face = np.maximum(blaze * smooth(z + 0.35 * np.maximum(-y - 60, 0), -36, -28), under) * (np.linalg.norm(q, axis=1) < 200)
    lower = (q[:, 1] < -20) & (s["jaw"] > 0.5)
    face = np.where(lower, 1.0, face)
    # throat, breast, belly
    front = normal[:, 1] * -1
    neck = of("neck1", "neck2", "chest", "shoulderL", "shoulderR", "spine", "hips")
    ax = np.abs(p[:, 0])
    breast = smooth(0.050 + 0.012 * wander - ax + 0.05 * (front - 0.6), -0.010, 0.010) * smooth(np.maximum(front, 0.72 * (front - normal[:, 2])) + 0.3 * wander, 0.10, 0.5) * smooth(-0.13 - p[:, 1], 0.0, 0.04) * neck
    belly = smooth(-normal[:, 2] + 0.25 * wander, 0.35, 0.75) * smooth(0.40 - model[:, 2], 0.0, 0.05) * neck
    socks = 0
    for side, tall_f, tall_h in (("L", 0.150, 0.105), ("R", 0.115, 0.135)):
        socks = socks + of(f"fore{side}", f"hand{side}", f"toes{side}") * smooth(tall_f - p[:, 2] + 0.016 * wander, -0.008, 0.008)
        socks = socks + of(f"shank{side}", f"foot{side}", f"pads{side}") * smooth(tall_h - p[:, 2] + 0.016 * wander, -0.008, 0.008)
    tip = of("tail6") + of("tail5") * smooth(wander, -0.4, 0.8) * 0.8
    white = np.clip(np.maximum.reduce([face, breast, belly, socks, tip]), 0, 1)
    # darker along the back, on the ears and beside the blaze
    back = smooth(normal[:, 2] + 0.25 * wander, 0.25, 0.95) * of("chest", "spine", "hips", "neck1", "shoulderL", "shoulderR") * 0.75
    ears = of("earL", "earR") * 0.55 + of("earTipL", "earTipR") * 0.95
    mask = smooth(18 - np.abs(y + 76), -8, 8) * smooth(x - 8, 0, 14) * smooth(z + 22, 0, 12) * 0.30 * s["head"]
    dark = np.clip(np.maximum.reduce([back, ears, mask, 0.55 * s["ring"]]) + 0.10 * wander, 0, 1)
    spot = np.exp(-((form.length(x - 24, y + 47, z - 30) / 8.0) ** 2)) * s["head"]  # the light spots over the eyes
    return white, dark, spot


COATS = {  # light hair, main hair, dark hair, white hair, how deep the dark goes
    "fawn": ("#cbb190", "#a08058", "#57402c", "#eeebe4", 0.72),
    "black": ("#3b322c", "#241d1a", "#0f0c0b", "#efe9df", 0.8),
    "cream": ("#ead7b6", "#d3b487", "#a27a4b", "#f6f0e5", 0.5),
}


def lin(hexa):
    v = np.array([int(hexa[i : i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def mix(a, b, t):
    return a + (b - a) * t[:, None]


def colours(coat, s, white, dark, spot, fine, mid, wide, p):
    light, main, deep, pale, reach = COATS[coat]
    light, main, deep, pale = map(lin, (light, main, deep, pale))
    t = np.clip(0.5 + 0.17 * mid + 0.13 * wide, 0, 1)
    c = mix(np.broadcast_to(main, (len(p), 3)), np.broadcast_to(light, (len(p), 3)), t)
    c = mix(c, np.broadcast_to(deep, c.shape), np.clip(dark * reach + dark * 0.35 * fine, 0, 1))
    c = mix(c, np.broadcast_to(light * 1.05, c.shape), np.clip(spot * 0.8, 0, 1))
    edge = np.clip(white * 1.5 - 0.25 + 0.30 * fine * (1 - np.abs(2 * white - 1)), 0, 1)
    snow = pale * (1 + 0.05 * mid[:, None] + 0.04 * wide[:, None])
    c = mix(c, snow, edge)
    c = c * (1 + 0.15 * fine[:, None] + 0.07 * mid[:, None])  # each lock a little lighter or darker
    black = np.array([0.012, 0.0095, 0.009])
    grain = noise(p, 0.0011, 9)
    c = mix(c, black * (0.8 + 0.8 * grain[:, None]), s["nose"])
    c = mix(c, black * 1.4, np.clip(np.maximum(s["rim"], s["lip"]) * 1.1, 0, 1))
    flesh = lin("#a4605a") * (0.75 + 0.5 * noise(p, 0.004, 11)[:, None])
    c = mix(c, flesh, s["mouth"])
    c = mix(c, lin("#2d2421") * (0.7 + 0.6 * noise(p, 0.0016, 13)[:, None]), s["pad"])
    ear = lin("#c2a294") * (0.8 + 0.3 * noise(p, 0.006, 15)[:, None])
    c = mix(c, mix(np.broadcast_to(ear, c.shape), np.broadcast_to(pale * 0.8, c.shape), np.clip(0.30 + 0.35 * mid, 0, 1)), s["inner"] * 0.9)
    return np.clip(c, 0.004, 0.95)


# ------------------------------------------------------------------ the pictures


def rasterise(uv, tri, size):
    """For each texel the face it belongs to and where in it."""
    face = np.full((size, size), -1, np.int32)
    bary = np.zeros((size, size, 3), np.float32)
    t = uv * size - 0.5
    for f, (a, b, c) in enumerate(t):
        x0, y0 = np.floor(np.minimum(np.minimum(a, b), c) - 0.7).astype(int)
        x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c) + 0.7).astype(int)
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, size - 1), min(y1, size - 1)
        if x1 < x0 or y1 < y0:
            continue
        det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(det) < 1e-9:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        l0 = ((b[1] - c[1]) * (gx - c[0]) + (c[0] - b[0]) * (gy - c[1])) / det
        l1 = ((c[1] - a[1]) * (gx - c[0]) + (a[0] - c[0]) * (gy - c[1])) / det
        l2 = 1 - l0 - l1
        slack = 0.75 * (np.abs(b - c).max() + np.abs(a - c).max() + np.abs(a - b).max()) / abs(det)
        low = np.minimum(np.minimum(l0, l1), l2)
        inside = low >= -min(slack, 0.6)
        sure = low >= 0
        there = face[gy, gx]
        put = inside & ((there < 0) | sure)
        face[gy[put], gx[put]] = f
        bary[gy[put], gx[put]] = np.stack([l0[put], l1[put], l2[put]], -1)
    return face, bary


def field(p):
    return form.dog([p[:, 0], p[:, 1], p[:, 2]])


def gradient(p, h):
    g = np.zeros_like(p)
    for i in range(3):
        e = np.zeros(3)
        e[i] = h
        g[:, i] = field(p + e) - field(p - e)
    return g / (2 * h)


def piece(job):
    """One strip of texels: exact place, normal, shade and colours."""
    p, n0, w, names, flow, tangent, coats = job
    for _ in range(2):
        g = gradient(p, 0.0004)
        p = p - g * np.clip(field(p) / np.maximum((g * g).sum(1), 0.05), -0.003, 0.003)[:, None]
    n = unit(gradient(p, 0.00035))
    shade = np.zeros(len(p))
    for k, far in enumerate((0.004, 0.010, 0.022, 0.045)):
        shade += np.clip(1 - field(p + n * far) / far, 0, 1) * (0.42, 0.34, 0.26, 0.2)[k]
    shade = np.clip(1 - 0.95 * shade, 0.12, 1)
    flow = unit(flow - n * (flow * n).sum(1, keepdims=True))
    s = skin(p, n, w, names)
    bare = np.clip(np.maximum.reduce([s["nose"], s["rim"], s["lip"], s["mouth"], s["pad"], s["inner"] * 0.7]), 0, 1)
    fine, mid, wide = hair(p, flow, 0.00062, 0.007, 1), hair(p, flow, 0.0016, 0.016, 2), hair(p, flow, 0.0042, 0.028, 4)
    white, dark, spot = markings(p, n, s, w, names, flow)
    out = {c: colours(c, s, white, dark, spot, fine, mid, wide, p) for c in coats}
    # hair and wrinkles tilt the surface
    side = np.cross(n, flow)
    d = 0.0005
    tilt = (hair(p + side * d, flow, 0.0011, 0.010, 6) - hair(p - side * d, flow, 0.0011, 0.010, 6)) * 0.5
    lift = hair(p, flow, 0.003, 0.012, 7)
    furry = (1 - bare)[:, None]
    pebble = gradient_noise(p, 0.0016) * (s["nose"] + 0.5 * s["pad"])[:, None]
    m = unit(n + side * (0.34 * tilt)[:, None] * furry + flow * (0.10 * lift)[:, None] * furry + pebble * 0.5)
    t = unit(tangent - n0 * (tangent * n0).sum(1, keepdims=True))
    b = np.cross(n0, t)
    normal = np.stack([(m * t).sum(1), (m * b).sum(1), (m * n0).sum(1)], -1)
    hairs = 1 - 0.16 * np.clip(-fine, 0, 1.5) * (1 - bare)
    return out, normal, shade * hairs


def gradient_noise(p, cell):
    e = cell * 0.3
    return np.stack([noise(p + np.eye(3)[k] * e, cell, 21) - noise(p - np.eye(3)[k] * e, cell, 21) for k in range(3)], -1)


def grow(a, mask, steps=10):
    """Carries the edge colours outwards so that small copies of the picture do not bleed."""
    a, mask = a.copy(), mask.copy()
    for _ in range(steps):
        total, count = np.zeros_like(a), np.zeros(mask.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            m = np.roll(mask, (dy, dx), (0, 1))
            total += np.roll(a, (dy, dx), (0, 1)) * m[..., None]
            count += m
        new = ~mask & (count > 0)
        a[new] = total[new] / count[new][:, None]
        mask |= new
    a[~mask] = a[mask].mean(0)
    return a


def to_srgb(c):
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-6) ** (1 / 2.4) - 0.055)


def main():
    t0 = time.time()
    size = int(next((a for a in sys.argv[1:] if a.isdigit()), 2048))
    coats = [a for a in sys.argv[1:] if a in COATS] or list(COATS)
    d = np.load(CACHE / "mesh.npz", allow_pickle=False)
    names, w, p, n, tri, uv = list(d["names"]), d["weights"], d["open"], d["normal"], d["tri"], d["uv"].astype(float)
    flow = growth(p, names, w)
    face, bary = rasterise(uv, tri, size)
    on = face >= 0
    f, l = face[on], bary[on][:, :, None]
    e1, e2 = p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]]
    u1, u2 = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]
    det = u1[:, 0] * u2[:, 1] - u1[:, 1] * u2[:, 0]
    det = np.where(np.abs(det) < 1e-14, 1e-14, det)
    tangent = (e1 * u2[:, 1:2] - e2 * u1[:, 1:2]) / det[:, None]
    turned = det < 0
    print("texels", int(on.sum()), "mirrored faces", int(turned.sum()), round(time.time() - t0, 1), "s", flush=True)
    jobs, parts = [], 40
    cuts = np.array_split(np.arange(len(f)), parts)
    for c in cuts:
        ff = f[c]
        lc = l[c]
        g = lambda a: (a[tri[ff]] * lc).sum(1)
        jobs.append((g(p), unit(g(n)), g(w), names, unit(g(flow)), tangent[ff], coats))
    with ProcessPoolExecutor(10) as pool:
        done = list(pool.map(piece, jobs))
    print("painted", round(time.time() - t0, 1), "s", flush=True)
    for c in coats:
        a = np.zeros((size, size, 3), np.float32)
        a[on] = np.concatenate([r[0][c] for r in done])
        Image.fromarray((np.clip(to_srgb(grow(a, on)), 0, 1) * 255 + 0.5).astype(np.uint8)[::-1]).save(CACHE / f"{c}-color.png")
    a = np.zeros((size, size, 3), np.float32)
    nm = np.concatenate([r[1] for r in done])
    a[on] = np.stack([nm[:, 0] * 0.5 + 0.5, nm[:, 1] * 0.5 + 0.5, np.concatenate([r[2] for r in done])], -1)
    a[~on] = (0.5, 0.5, 1)
    Image.fromarray((np.clip(grow(a, on), 0, 1) * 255 + 0.5).astype(np.uint8)[::-1]).save(CACHE / "detail.png")
    # what each point of the mesh carries
    s = skin(p, n, w, names)
    of = lambda *b: sum(w[:, names.index(x)] for x in b)
    long = 9.0 * of("chest", "spine", "hips", "shoulderL", "shoulderR", "thighL", "thighR") + 12.5 * of("neck1", "neck2") + 6 * of("armL", "armR", "shankL", "shankR") + 3.6 * of("foreL", "foreR", "footL", "footR") + 3 * of("handL", "handR", "toesL", "toesR", "padsL", "padsR")
    long = long + 5.0 * of("head") + 2.6 * of("jaw", "browL", "browR") + 1.2 * of("lidUL", "lidUR", "lidDL", "lidDR") + 3.0 * of("earL", "earR", "earTipL", "earTipR") + sum(v * of(f"tail{i + 1}") for i, v in enumerate((11, 15, 18, 19, 18, 15)))
    q = s["q"]
    long = np.where(s["head"], np.minimum(long, np.interp(q[:, 1], [-150, -100, -60, -30, 20, 60], [0.9, 1.7, 2.9, 4.6, 7.0, 10])), long)
    # short around the eyes, pressed flat under the collar
    eye = np.minimum.reduce([np.linalg.norm(q - form.EYE_AT * (k, 1, 1), axis=1) for k in (1, -1)])
    long = np.where(s["head"], long * (0.10 + 0.90 * smooth(eye, form.EYE_R + 1.0, form.EYE_R + 17.0)), long)
    long = np.where(s["head"] | (s["jaw"] > 0.5), long * (0.12 + 0.88 * s["off"]), long)
    band = np.abs((s["model"] - form.COLLAR_AT) @ (form.COLLAR_WAY / np.linalg.norm(form.COLLAR_WAY)))
    around = np.linalg.norm(s["model"] - form.COLLAR_AT, axis=1) < 0.1
    long = np.where(around, long * (0.06 + 0.94 * smooth(band, 0.009, 0.034)), long)
    bare = np.clip(np.maximum.reduce([s["nose"], s["rim"], s["lip"], s["mouth"], s["pad"], s["inner"] * 1.3]), 0, 1)
    wet = np.clip(np.maximum.reduce([s["nose"], s["rim"] * 0.8, s["lip"] * 0.8, s["mouth"]]), 0, 1)
    thin = np.clip(of("earL", "earR", "earTipL", "earTipR"), 0, 1)
    np.savez_compressed(CACHE / "skin.npz", fur=np.clip(long / 20 * (1 - bare), 0, 1), wet=wet, thin=thin, flow=unit(flow - n * (flow * n).sum(1, keepdims=True)))
    print("done", round(time.time() - t0, 1), "s", flush=True)


if __name__ == "__main__":
    main()
