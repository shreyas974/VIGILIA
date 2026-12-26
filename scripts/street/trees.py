"""Trees that grew: branches found by space colonisation, leaves as cut-out sprays on the twigs."""

from __future__ import annotations

import math

import numpy as np
from kit import Part
from parts import LEAVES


def grow(
    rng,
    base,
    trunk,
    crown,
    radii,
    points=650,
    step=0.38,
    influence=3.4,
    kill=0.85,
    lift=0.12,
    rounds=130,
):
    """Nodes of a tree: positions and the number of each node's parent.

    ``trunk``: where the crown's first branching is; ``crown``, ``radii``: the ellipsoid full of air
    the branches grow into.
    """
    base, trunk, crown, radii = (np.asarray(v, float) for v in (base, trunk, crown, radii))
    n = max(3, int(np.linalg.norm(trunk - base) / step))
    t = np.linspace(0, 1, n)[:, None]
    bend = np.sin(np.pi * t) * rng.normal(0, 0.10, 3) * (1, 1, 0)
    nodes = list(base + (trunk - base) * t + bend)
    parent = [-1, *range(n - 1)]
    d = rng.normal(size=(points * 3, 3))
    d /= np.linalg.norm(d, axis=1)[:, None]
    r = rng.random(len(d)) ** (1 / 4.5)  # most of the leaves are near the outside
    pull = crown + d * r[:, None] * radii
    pull = pull[d[:, 2] > -0.45][:points]
    near = np.full(len(pull), np.inf)
    who = np.zeros(len(pull), int)
    fresh = list(range(n - 1, n))
    for _ in range(rounds):
        for i in fresh:
            dist = np.linalg.norm(pull - nodes[i], axis=1)
            closer = dist < near
            near[closer], who[closer] = dist[closer], i
        keep = near > kill
        pull, near, who = pull[keep], near[keep], who[keep]
        if not len(pull):
            break
        reach = influence if len(nodes) > n + 12 else 99
        fresh = []
        for i in np.unique(who[near < reach]):
            v = pull[(who == i) & (near < reach)] - nodes[i]
            v = (v / np.linalg.norm(v, axis=1)[:, None]).sum(0)
            v = v / (np.linalg.norm(v) + 1e-9) + rng.normal(0, 0.10, 3) + (0, 0, lift)
            q = nodes[i] + v / np.linalg.norm(v) * step
            if min(np.linalg.norm(q - nodes[j]) for j in [*fresh, i]) > step * 0.4:
                nodes.append(q)
                parent.append(int(i))
                fresh.append(len(nodes) - 1)
        if not fresh:
            break
    return np.array(nodes), np.array(parent)


def thickness(parent, foot=0.24, tip=0.011):
    """Every branch is as thick as all it carries; ``foot`` is the radius of the trunk."""
    n = len(parent)
    total = np.zeros(n)
    kids = np.bincount(parent[parent >= 0], minlength=n)
    power = math.log((kids == 0).sum()) / math.log(foot / tip)
    for i in range(n - 1, -1, -1):
        if kids[i] == 0:
            total[i] = tip**power
        if parent[i] >= 0:
            total[parent[i]] += total[i]
    return total ** (1 / power), kids


def wood(p: Part, nodes, parent, radius, thinnest=0.02, tint=(1, 1, 1), flare=1.5):
    """The branches as tubes, each running on into its thickest child."""
    children = [[] for _ in nodes]
    for i, q in enumerate(parent):
        if q >= 0:
            children[q].append(i)
    starts = [(None, 0)]
    while starts:
        before, i = starts.pop()
        chain = [] if before is None else [before]
        while True:
            chain.append(i)
            kids = sorted(
                (k for k in children[i] if radius[k] > thinnest), key=lambda k: -radius[k]
            )
            starts += [(i, k) for k in kids[1:]]
            if not kids:
                break
            i = kids[0]
        if len(chain) < 2:
            continue
        pts, r = nodes[chain], radius[chain].copy()
        if before is None:  # the foot of the trunk spreads
            foot = np.exp(-(pts[:, 2] - pts[0, 2]) / 0.35)
            r *= 1 + (flare - 1) * foot
        else:
            r[0] = r[1] * 1.15
        thick = r.max()
        p.tube(pts, r, 14 if thick > 0.12 else 8 if thick > 0.05 else 5, "bark", tint, caps=False)


def foliage(
    p: Part,
    rng,
    nodes,
    parent,
    radius,
    kids,
    plant="feather",
    size=0.95,
    each=1.0,
    thin=0.032,
    droop=0.25,
    tint=(1, 1, 1),
    loose=0.19,
):
    """Sprays of leaves along the thin twigs, facing the light above them."""
    uv = LEAVES[plant]
    centre = nodes[radius < thin].mean(0)
    for i in np.flatnonzero(radius < thin):
        for _ in range(int(each + rng.random())):
            ahead = nodes[i] - nodes[parent[i]]
            ahead = ahead / np.linalg.norm(ahead)
            out = nodes[i] - centre
            out[2] *= 0.6
            out /= np.linalg.norm(out) + 1e-6
            up = ahead * 0.8 + out * 0.7 + rng.normal(0, 0.45, 3) - (0, 0, droop)
            up /= np.linalg.norm(up)
            face = np.array([0, 0, 1.0]) + rng.normal(0, 0.45, 3)
            side = np.cross(up, face)
            side /= np.linalg.norm(side) + 1e-6
            s = size * rng.uniform(0.7, 1.15) / 2
            k = rng.uniform(0.72, 1.12)
            p.card(
                nodes[i] + up * s * 0.7 + rng.normal(0, loose, 3),
                side * s,
                up * s,
                uv,
                tint=tuple(c * k for c in tint),
            )


def rain_tree(
    rng,
    height=8.0,
    spread=5.2,
    over=(0, 0),
    trunk_h=3.0,
    points=560,
    leaf=1.0,
    each=1.0,
    plant="feather",
    tint=(1, 1, 1),
):
    """A wide, flat crown over a short trunk. ``over`` moves the crown towards the road."""
    p = Part()
    crown = (over[0], over[1], height - 1.6)
    nodes, parent = grow(
        rng,
        (0, 0, 0),
        (over[0] * 0.25, over[1] * 0.25, trunk_h),
        crown,
        (spread, spread, 1.9),
        points,
    )
    radius, kids = thickness(parent, 0.03 * height)
    wood(p, nodes, parent, radius)
    foliage(p, rng, nodes, parent, radius, kids, plant, leaf, each, tint=tint)
    return p


def palm(rng, height=8.0, fronds=17, length=2.9, lean=0.25):
    """A coconut palm: ringed trunk, feathered fronds with their own leaflets."""
    p = Part()
    t = np.linspace(0, 1, 26)
    trunk = np.stack([lean * height * 0.16 * t**2, 0.05 * np.sin(3 * t), height * t], 1)
    ring = 1 + 0.06 * (np.arange(26) % 2)
    p.tube(
        trunk,
        (0.17 - 0.075 * t + 0.10 * np.exp(-t * 14)) * ring,
        10,
        "bark",
        (1.1, 1.05, 0.98),
        caps=False,
    )
    top = trunk[-1]
    green = np.array([0.050, 0.095, 0.020])
    for i in range(fronds):
        a = i * 2.399 + rng.uniform(-0.15, 0.15)
        rise = 1.15 - 1.75 * (i / fronds) ** 1.3 + rng.uniform(-0.1, 0.1)
        d = np.array([math.cos(a), math.sin(a), 0])
        s = np.linspace(0, 1, 9)
        ln = length * rng.uniform(0.85, 1.05)
        path = (
            top
            + d * (s * ln * math.cos(rise * 0.7))[:, None]
            + np.array([0, 0, 1]) * (ln * (np.sin(rise) * s - 0.72 * s**2.2))[:, None]
        )
        k = rng.uniform(0.75, 1.2)
        p.tube(path, 0.022 * (1 - 0.85 * s), 4, "paint", tuple(green * 2.0 * k), caps=False)
        ahead = np.gradient(path, axis=0)
        ahead /= np.linalg.norm(ahead, axis=1)[:, None]
        for j in range(27):
            u = 0.14 + 0.85 * j / 26
            q = np.array([np.interp(u, s, path[:, c]) for c in range(3)])
            f = np.array([np.interp(u, s, ahead[:, c]) for c in range(3)])
            side = np.cross(f, (0, 0, 1))
            side /= np.linalg.norm(side) + 1e-9
            ll = 0.62 * math.sin(math.pi * (0.16 + 0.76 * u)) * rng.uniform(0.85, 1.1)
            for sgn in (-1, 1):
                v = side * sgn * 0.86 + f * 0.55 - np.array([0, 0, 0.42 + 0.25 * rng.random()])
                v /= np.linalg.norm(v)
                w = np.cross(v, (0, 0, 1))
                w = w / (np.linalg.norm(w) + 1e-9) * 0.02
                mid, end = q + v * ll * 0.55, q + v * ll - np.array([0, 0, 0.10 * ll])
                first = p.points([q - w, q + w, mid + w * 1.3, mid - w * 1.3, end])
                c = tuple(green * k * rng.uniform(0.8, 1.2))
                for ids in ((0, 1, 2, 3), (3, 2, 4)):
                    p.face(
                        [first + x for x in ids],
                        "paint",
                        c,
                        [(0, 0), (0.02, 0), (0.02, 0.3), (0, 0.3)][: len(ids)],
                    )
    return p
