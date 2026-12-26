"""Turns the street and its calculated light into the small files the website loads.

    python scripts/street/pack.py [mesh] [light] [textures]

Reads ``assets/exports/street/street.npz`` (from ``bake.py``) and ``assets/textures``; writes
``assets/exports/street/{mesh.json,mesh.bin}`` and ``assets/exports/street/web/*.webp``.
``web/scripts/optimize-assets.mjs`` makes the GLB from the mesh and gives every file its final name.
Needs numpy and Pillow (the system Python has both).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))

from kit import INDEX, SURFACES  # noqa: E402

BAKE = ROOT / "assets" / "exports" / "street"
WEB = BAKE / "web"
TEXTURES = ROOT / "assets" / "textures"
REPEAT = {  # metres covered by one repeat of the texture (the same as in scene.py)
    "asphalt": 2.0, "granite": 1.0, "pavers": 2.0, "plaster": 3.0, "concrete": 2.0, "bark": 0.8, "shutter": 1.5,
    "steel_green": 1.5, "steel_black": 1.5, "steel_grey": 1.5, "teak": 1.0, "cloth": 0.4, "soil": 1.0,
}  # fmt: skip
GROUND = ("asphalt", "pavers", "granite", "concrete", "soil")
SCALE = {
    "sky": 1.25,
    "lamps0": 3.0,
    "lamps1": 3.0,
    "sun": 1.25,
    "house": 2.0,
}  # what 255 stands for
NEAR = np.array([[-17.5, -15.0, -0.2], [17.5, 93.0, 24.0]])


def smooth(x, lo, hi):
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------------------- the mesh


def normals(d, first):
    """One normal for every corner: of the face, or of the round shape it belongs to."""
    p, ids, sizes = d["points"], d["ids"], d["sizes"]
    a, b, c = p[ids[first]], p[ids[first + 1]], p[ids[first + 2]]
    n = np.cross(b - a, c - a)
    four = sizes == 4
    e = p[ids[first[four] + 3]]
    n[four] = np.cross(c[four] - a[four], e - b[four])
    face = np.repeat(n, sizes, 0)
    corner = face / (np.linalg.norm(face, axis=1)[:, None] + 1e-15)
    round_ = np.repeat(d["smooth"], sizes)
    total = np.zeros_like(p)
    np.add.at(total, ids[round_], face[round_])
    shared = total[ids[round_]]
    length = np.linalg.norm(shared, axis=1)[:, None]
    corner[round_] = np.where(length > 1e-12, shared / (length + 1e-15), corner[round_])
    return corner, n / (np.linalg.norm(n, axis=1)[:, None] + 1e-15)


def corner_light(d, first, corner_normal):
    """The light kept in corners, evened out over corners that are the same point of the same side."""
    sizes, ids = d["sizes"], d["ids"]
    out = np.zeros((len(ids), 7), np.float32)  # sky, lamps0, lamps1, sun, house r g b
    have = np.zeros(len(ids), bool)

    def fill(faces, values):
        at = (
            np.concatenate([np.arange(first[f], first[f] + sizes[f]) for f in faces])
            if len(faces)
            else np.array([], int)
        )
        out[at] = values
        have[at] = True

    def seven(key):
        one = [
            d[f"{key}_{k}"].astype(np.float32) for k in ("sky", "lamps0", "lamps1", "sun", "house")
        ]
        return np.concatenate([np.stack([v.mean(1) for v in one[:4]], 1), one[4]], 1)

    fill(d["corner_ids"], np.minimum(seven("corner"), 4))
    leaf = (
        np.minimum(seven("leaf"), 4).reshape(len(d["leaf_ids"]), 8, 7).mean(1)
    )  # both sides together
    fill(d["leaf_ids"], np.repeat(leaf, 4, 0))
    at = np.flatnonzero(have & (np.repeat(d["surface"], sizes) != INDEX["leaf"]))
    p = np.round(d["points"][ids[at]] / 5e-4).astype(np.int64)
    n = np.round(corner_normal[at] * 5).astype(np.int64)
    _, group = np.unique(np.concatenate([p, n], 1), axis=0, return_inverse=True)
    group = group.ravel()
    count = np.bincount(group)
    for k in range(7):
        out[at, k] = (np.bincount(group, out[at, k]) / count)[group]
    return out


def mesh(d):
    sizes, ids, surface = d["sizes"], d["ids"], d["surface"]
    first = np.concatenate([[0], np.cumsum(sizes)[:-1]])
    corner, face_normal = normals(d, first)
    light = corner_light(d, first, corner)
    world = d["points"][ids]
    top = d["tint"].max(1)
    low = np.minimum.reduceat(world, first)
    high = np.maximum.reduceat(world, first)
    near = (low >= NEAR[0]).all(1) & (high <= NEAR[1]).all(1)
    centre = (low + high) / 2
    train = (
        ~near
        & (centre[:, 1] > 100.9)
        & (centre[:, 1] < 104.05)
        & (centre[:, 2] > 12.5)
        & (centre[:, 2] < 16.6)
        & (np.abs(centre[:, 0]) < 36)
        & (surface != INDEX["concrete"])
    )
    kind = np.where(d["chart"] >= 0, 0, 1)  # 0: light on the picture, 1: in the corners
    kind[(surface == INDEX["glow"]) & (top < 50)] = 2
    kind[(surface == INDEX["glow"]) & (top >= 50)] = 3  # the heads of the street lamps
    kind[surface == INDEX["leaf"]] = 4
    place = np.where(near, 0, np.where(train, 2, 1))
    grids = {0: NEAR}
    for g in (1, 2):
        m = d["visible"] & (place == g)
        grids[g] = np.array([low[m].min(0) - 0.01, high[m].max(0) + 0.01])

    blob, primitives = bytearray(), []

    def store(array):
        while len(blob) % 4:
            blob.append(0)
        at = len(blob)
        blob.extend(np.ascontiguousarray(array).tobytes())
        return [at, array.size]

    total = 0
    for g in range(3):
        for k in range(5):
            for s in np.unique(surface):
                faces = np.flatnonzero(d["visible"] & (place == g) & (kind == k) & (surface == s))
                if not len(faces):
                    continue
                name = SURFACES[s]
                n = sizes[faces]
                at = np.repeat(first[faces], n) + _within(n)
                p = world[at]
                lo, hi = grids[g]
                q = np.round((p - lo) / (hi - lo) * 65534 - 32767).astype(np.int16)
                pos = np.stack([q[:, 0], q[:, 2], -q[:, 1]], 1)  # to the axes of glTF: y up
                nn = np.round(corner[at] * 127).astype(np.int8)
                nn = np.stack([nn[:, 0], nn[:, 2], -nn[:, 1], np.zeros(len(nn), np.int8)], 1)
                uv = d["uv"][at].astype(np.float64)
                if (
                    name in REPEAT
                ):  # in repeats of the texture, from a small number up; pictures start at the top
                    uv = uv * (1, -1) / REPEAT[name]
                    base = np.floor(
                        np.minimum.reduceat(uv, np.concatenate([[0], np.cumsum(n)[:-1]]))
                    )
                    uv -= np.repeat(base, n, 0)
                else:
                    uv[:, 1] = 1 - uv[:, 1]
                reach = max(1.0, float(np.ceil(uv.max())))
                if name in ("paint", "glass", "wire"):
                    uv[:] = 0
                    reach = 1.0
                uv = np.round(np.clip(uv, 0, None) / reach * 65535).astype(np.uint16)
                c = d["tint"][faces]
                t = np.maximum(c.max(1), 1e-4)
                c = np.concatenate([np.sqrt(c / t[:, None]), np.sqrt(t / 64)[:, None]], 1)
                c = np.repeat(np.round(np.clip(c, 0, 1) * 255).astype(np.uint8), n, 0)
                columns = {"POSITION": pos, "NORMAL": nn, "TEXCOORD_0": uv, "COLOR_0": c}
                if k == 0:
                    columns["TEXCOORD_1"] = np.round(
                        (d["light_uv"][at] * (1, -1) + (0, 1)) * 65535
                    ).astype(np.uint16)
                elif k in (1, 4):
                    v = light[at]
                    s4 = np.array([SCALE[x] for x in ("sky", "lamps0", "lamps1", "sun")])
                    a4 = np.sqrt(np.clip(v[:, :4] / s4, 0, 1))
                    b3 = np.sqrt(np.clip(v[:, 4:] / SCALE["house"], 0, 1))
                    columns["_LIGHT_A"] = np.round(a4 * 255).astype(np.uint8)
                    columns["_LIGHT_B"] = np.concatenate(
                        [np.round(b3 * 255), np.zeros((len(b3), 1))], 1
                    ).astype(np.uint8)
                if name in ("paint", "glass", "wire"):
                    del columns["TEXCOORD_0"]
                if k in (2, 3):
                    del columns["NORMAL"]
                row = np.concatenate(
                    [
                        np.ascontiguousarray(v).view(np.uint8).reshape(len(at), -1)
                        for v in columns.values()
                    ],
                    1,
                )
                _, one, back = np.unique(row, axis=0, return_index=True, return_inverse=True)
                back = back.ravel()
                start = np.concatenate([[0], np.cumsum(n)[:-1]])
                tri = [np.stack([start, start + 1, start + 2], 1)]
                four = n == 4
                tri.append(np.stack([start[four], start[four] + 2, start[four] + 3], 1))
                index = back[np.concatenate(tri)].astype(np.uint32)
                index = index[
                    (index[:, 0] != index[:, 1])
                    & (index[:, 1] != index[:, 2])
                    & (index[:, 0] != index[:, 2])
                ]
                total += len(index)
                primitives.append({
                    "name": name, "kind": ["wall", "small", "glow", "head", "leaf"][k], "group": ["near", "far", "train"][g],
                    "repeat": reach, "vertices": len(one),
                    "attributes": {key: {"type": v.dtype.name, "size": v.shape[1], "at": store(v[one])} for key, v in columns.items()},
                    "index": store(index.ravel()),
                })  # fmt: skip
    del face_normal
    grid = {
        n: {"low": grids[i][0].tolist(), "high": grids[i][1].tolist()}
        for i, n in enumerate(("near", "far", "train"))
    }
    (BAKE / "mesh.bin").write_bytes(bytes(blob))
    (BAKE / "mesh.json").write_text(
        json.dumps({"grids": grid, "primitives": primitives}, indent=1), encoding="utf-8"
    )
    print(
        f"mesh: {total:,} triangles, {sum(p['vertices'] for p in primitives):,} vertices, {len(primitives)} pieces, {len(blob) / 1e6:.1f} MB raw"
    )


def _within(n):
    """0 1 2 3 0 1 2 …: the place of every corner within its face."""
    return np.arange(n.sum()) - np.repeat(np.concatenate([[0], np.cumsum(n)[:-1]]), n)


# ------------------------------------------------------------------------------- the light pictures


def value_noise(p, seed):
    """Smooth random numbers from 0 to 1 at points in space."""
    rng = np.random.default_rng(seed)
    table = rng.random(4096).astype(np.float32)
    i = np.floor(p).astype(np.int64)
    f = (p - i).astype(np.float32)
    f = f * f * (3 - 2 * f)
    out = 0
    for x in (0, 1):
        for y in (0, 1):
            for z in (0, 1):
                w = (
                    (f[..., 0] if x else 1 - f[..., 0])
                    * (f[..., 1] if y else 1 - f[..., 1])
                    * (f[..., 2] if z else 1 - f[..., 2])
                )
                h = (
                    ((i[..., 0] + x) * 73856093)
                    ^ ((i[..., 1] + y) * 19349663)
                    ^ ((i[..., 2] + z) * 83492791)
                )
                out = out + w * table[(h & 0x7FFFFFFF) % 4096]
    return out


def fbm(p, octaves, seed, rough=0.55):
    total, weight, sum_ = 1.0, 1.0, 0
    norm = 0.0
    for k in range(octaves):
        sum_ = sum_ + weight * value_noise(p * total + 17.3 * k, seed + k)
        norm += weight
        total, weight = total * 2.03, weight * rough
    return sum_ / norm


# Where rain gathers besides the kerbs: x, y, how wide, how long, how much deeper. They lie where the
# signs and the lit windows are mirrored for somebody who walks here.
HOLLOWS = [
    (0.7, 2.1, 1.25, 1.6, 0.10),
    (1.8, 11.4, 1.0, 1.5, 0.09),
    (-0.8, 19.6, 1.3, 1.4, 0.09),
    (0.9, 31.0, 1.2, 1.7, 0.09),
    (-0.4, 42.0, 0.9, 1.4, 0.07),
    (-1.7, 58.4, 1.3, 1.8, 0.10),
]


def grime(d, size):
    """Dirt on the walls, and on the ground how high the water stands: one grey picture."""
    first = np.concatenate([[0], np.cumsum(d["sizes"])[:-1]])
    corner_chart = np.repeat(np.where(d["visible"], d["chart"], -1), d["sizes"])
    uv = d["light_uv"] * size
    world = d["points"][d["ids"]]
    name = np.repeat(d["surface"], d["sizes"])
    out = np.zeros((size, size), np.float32)
    order = np.argsort(corner_chart, kind="stable")
    order = order[corner_chart[order] >= 0]
    starts = np.flatnonzero(np.diff(corner_chart[order], prepend=-9))
    ends = np.append(starts[1:], len(order))
    pad = 3
    pts, boxes = [], []
    for a, b in zip(starts, ends, strict=True):
        m = order[a:b]
        u, w = uv[m], world[m]
        lo = np.floor(u.min(0) + 1e-3).astype(int) - pad
        hi = np.ceil(u.max(0) - 1e-3).astype(int) + pad
        lo, hi = np.maximum(lo, 0), np.minimum(hi, size)
        # the flat map from the picture to the world
        basis = np.concatenate([u, np.ones((len(u), 1))], 1)
        fit = np.linalg.lstsq(basis, w, rcond=None)[0]
        gx, gy = np.meshgrid(np.arange(lo[0], hi[0]) + 0.5, np.arange(lo[1], hi[1]) + 0.5)
        pts.append(
            (np.stack([gx.ravel(), gy.ravel(), np.ones(gx.size)], 1) @ fit).astype(np.float32)
        )
        up = np.linalg.norm(np.cross(fit[0], fit[1]))
        boxes.append(
            (lo, hi, abs(np.cross(fit[0], fit[1])[2]) / (up + 1e-12), SURFACES[name[m[0]]])
        )
    p = np.concatenate(pts)
    blot = fbm(p * 0.62, 5, 3, 0.6)
    streak = fbm(p * np.array([2.3, 2.3, 0.20], np.float32), 5, 11, 0.62)
    big = fbm(p * 0.40, 3, 21, 0.5)
    fine = fbm(p * 2.1, 4, 31, 0.6)
    z = p[:, 2]
    dirt = smooth(streak, 0.46, 0.70) * smooth(blot, 0.38, 0.64) * 0.75
    foot = smooth(-z, -0.98, -0.20) * smooth(blot, 0.34, 0.60) * 0.95
    wall = np.maximum(dirt, foot)
    level = big * 0.72 + fine * 0.28
    edge = smooth(np.abs(p[:, 0]), 1.3, 3.15) * 0.115 - 0.045
    for x, y, wide, long, deep in HOLLOWS:
        edge = np.maximum(
            edge,
            deep * np.exp(-(((p[:, 0] - x) / wide) ** 2) - ((p[:, 1] - y) / long) ** 2) - 0.045,
        )
    at = 0
    for (lo, hi, up, surface), q in zip(boxes, pts, strict=True):
        n = len(q)
        if surface in GROUND and up > 0.8:
            v = level[at : at + n] + (edge[at : at + n] if surface == "asphalt" else -0.045)
            v = np.clip((v - 0.30) / 0.45, 0, 1)
        else:
            v = wall[at : at + n]
        out[lo[1] : hi[1], lo[0] : hi[0]] = v.reshape(hi[1] - lo[1], hi[0] - lo[0])
        at += n
    del first
    return out


def fill(picture):
    """Empty places take the light of their neighbours, so that nothing dark shines in at the edges."""
    p = picture.astype(np.float32).copy()
    empty = p.max(-1) <= 0 if p.ndim == 3 else p <= 0
    for _ in range(4):
        total, count = np.zeros_like(p), np.zeros(p.shape[:2], np.float32)
        solid = ~empty
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            q, s = np.roll(p, (dy, dx), (0, 1)), np.roll(solid, (dy, dx), (0, 1))
            total += q * (s[..., None] if p.ndim == 3 else s)
            count += s
        take = empty & (count > 0)
        p[take] = (total[take].T / count[take]).T
        empty = empty & ~take
    return p


def save(name, array, quality, **kw):
    WEB.mkdir(parents=True, exist_ok=True)
    a = np.round(np.clip(array, 0, 1) * 255).astype(np.uint8)
    im = Image.fromarray(a)
    im.save(WEB / f"{name}.webp", quality=quality, method=6, **kw)
    return (WEB / f"{name}.webp").stat().st_size


def half(a):
    h, w = a.shape[0] // 2 * 2, a.shape[1] // 2 * 2
    a = a[:h, :w]
    return (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4


def light(d):
    size = d["image_sky"].shape[0]
    sizes = {}
    pictures = {
        k: fill(d[f"image_{k}"].astype(np.float32).mean(2)) / SCALE[k]
        for k in ("sky", "lamps0", "lamps1", "sun")
    }
    pictures["house"] = fill(d["image_house"].astype(np.float32)) / SCALE["house"]
    for k, v in pictures.items():
        v = v[::-1]  # pictures start at the top
        sizes[k] = [
            save(f"light-{k}", np.sqrt(np.clip(v, 0, 1)), 86),
            save(f"light-{k}-half", np.sqrt(np.clip(half(v), 0, 1)), 84),
        ]
    g = grime(d, size)[::-1]
    sizes["grime"] = [save("light-grime", g, 80), save("light-grime-half", half(g), 80)]
    print("light:", ", ".join(f"{k} {a // 1024}/{b // 1024} KB" for k, (a, b) in sizes.items()))
    # how bright it is along the way, for whoever walks there: six sides of tiny cubes
    way = [
        d[f"way_{k}"].astype(np.float32).reshape(-1, 4, 3).mean(1)
        for k in ("sky", "lamps0", "lamps1", "sun", "house")
    ]
    v = np.concatenate([np.stack([x.mean(1) for x in way[:4]], 1), way[4]], 1)
    s = np.array(
        [SCALE["sky"], SCALE["lamps0"], SCALE["lamps1"], SCALE["sun"], *[SCALE["house"]] * 3]
    )
    table = np.round(np.sqrt(np.clip(v / s, 0, 1)) * 255).astype(np.uint8)
    grid = {
        k: [float(v[0]), float(v[1] - v[0]), len(v)] for k, v in ((k, d[f"way_{k}"]) for k in "xyz")
    }  # first, step, count
    info = {
        "scale": SCALE,
        "lamps": d["lamps"].round(3).tolist(),
        "sun": d["sun"].tolist(),
        "way": {**grid, "sides": 6, "values": 7},
    }
    (BAKE / "light.json").write_text(json.dumps(info), encoding="utf-8")
    (BAKE / "way.bin").write_bytes(table.tobytes())


# ------------------------------------------------------------------------------- textures

FINE = ("asphalt", "pavers", "plaster", "concrete", "granite")  # large on the picture: finer files


def textures():
    lines = []
    for name in REPEAT:
        colour, normal, orm = (
            np.asarray(Image.open(TEXTURES / f"{name}_{k}.png").convert("RGB"), np.float32) / 255
            for k in ("color", "normal", "orm")
        )
        lin = np.where(colour <= 0.04045, colour / 12.92, ((colour + 0.055) / 1.055) ** 2.4)
        lin = lin * (0.2 + 0.8 * orm[..., :1])  # the shade in its small holes
        nr = np.stack([normal[..., 0], normal[..., 1], orm[..., 1]], -1)
        steps = 1 if name in FINE else 2
        for _ in range(steps):
            lin, nr = half(lin), half(nr)
        row = []
        for suffix in ("", "-half"):
            if suffix:
                lin, nr = half(lin), half(nr)
            srgb = np.where(
                lin <= 0.0031308, lin * 12.92, 1.055 * np.maximum(lin, 1e-6) ** (1 / 2.4) - 0.055
            )
            row += [save(f"{name}-color{suffix}", srgb, 80), save(f"{name}-detail{suffix}", nr, 82)]
        lines.append(f"{name} {'/'.join(str(v // 1024) for v in row)}")
    for name, q in (("picture", 82), ("leaf", 78)):
        im = Image.open(TEXTURES / f"{name}_color.png")
        im = im.convert("RGBA" if name == "leaf" else "RGB")
        row = []
        for suffix, s in (
            ("", 2048 if name == "picture" else 1536),
            ("-half", 1024 if name == "picture" else 768),
        ):
            out = im.resize((s, s), Image.LANCZOS)
            out.save(WEB / f"{name}{suffix}.webp", quality=q, method=6, alpha_quality=80)
            row.append((WEB / f"{name}{suffix}.webp").stat().st_size)
        lines.append(f"{name} {'/'.join(str(v // 1024) for v in row)}")
    print("textures (KB, colour/detail/half colour/half detail):", "; ".join(lines))


if __name__ == "__main__":
    want = sys.argv[1:] or ["mesh", "light", "textures"]
    WEB.mkdir(parents=True, exist_ok=True)
    if "textures" in want:
        textures()
    if "mesh" in want or "light" in want:
        with np.load(BAKE / "street.npz") as f:
            data = {k: f[k] for k in f.files}
        if "mesh" in want:
            mesh(data)
        if "light" in want:
            light(data)
