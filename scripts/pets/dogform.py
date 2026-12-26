"""The shape of the companion: a slender Indian street dog, about 50 cm at the shoulder.

Written as distance fields in metres (numpy only), standing square and looking towards -y, Z up. The
mouth is open by ``GAPE`` in the sculpture, so that both lips and the inside exist; the jaw bone closes it.
``dog.py`` (Blender) turns the fields into a mesh, ``dogcoat.py`` paints the coat.
"""

from __future__ import annotations

import math

import numpy as np

SIZE = 1.27  # a young dog: the head is large for the body
MM = 0.001 * SIZE
HEAD = np.array([0.0, -0.338, 0.606])  # the middle of the skull
HEAD_PITCH = math.radians(7)  # the nose a little lower than the skull
SHORT, SHORT_FROM = 0.74, -57.0  # the muzzle is drawn at full length and then pushed in
GAPE = math.radians(15)
JAW_AT = np.array([0.0, 4.0, -26.0])  # the hinge, in the head's own millimetres
EYE_AT = np.array([27.0, -40.5, 9.5])
EYE_R = 15.0
EYE_WAY = np.array([0.33, -0.94, 0.07]) / np.linalg.norm([0.33, -0.94, 0.07])


# ------------------------------------------------------------------------------- shapes


def length(*v):
    return np.sqrt(sum(a * a for a in v))


def ball(p, c, r):
    r = np.broadcast_to(np.asarray(r, np.float32), (3,))
    q = [(p[i] - c[i]) / r[i] for i in range(3)]
    k0 = length(*q)
    k1 = length(*[q[i] / r[i] for i in range(3)])
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)


def rod(p, a, b, r0, r1=None):
    r1 = r0 if r1 is None else r1
    a, b = np.asarray(a, np.float32), np.asarray(b, np.float32)
    ab = b - a
    t = np.clip(sum((p[i] - a[i]) * ab[i] for i in range(3)) / (ab @ ab), 0, 1)
    return length(*[p[i] - a[i] - ab[i] * t for i in range(3)]) - (r0 + (r1 - r0) * t)


def chain(p, points, k):
    """Rods through (x, y, z, r) points."""
    d = None
    for a, b in zip(points, points[1:], strict=False):
        e = rod(p, a[:3], b[:3], a[3], b[3])
        d = e if d is None else melt(d, e, k)
    return d


def curve(y, knots):
    ks, vs = np.array(knots, np.float32).T
    i = np.clip(np.searchsorted(ks, y) - 1, 0, len(ks) - 2)
    t = np.clip((y - ks[i]) / (ks[i + 1] - ks[i]), 0, 1)
    # Catmull-Rom would overshoot at the lips; a straight line with soft ends is enough
    return vs[i] + (vs[i + 1] - vs[i]) * t


def loft(p, wide, low, high, n=2.4, soft=0.0, lean=0.0):
    """A rounded section whose width, floor and roof change along y (between the first and last knot).

    ``soft`` rounds the two ends, ``lean`` tilts the front end back below the middle.
    """
    y = p[1]
    y0, y1 = wide[0][0], wide[-1][0]
    w, lo, hi = curve(y, wide), curve(y, low), curve(y, high)
    zc, h = (lo + hi) / 2, np.maximum((hi - lo) / 2, 0.5)
    k = (np.abs(p[0] / w) ** n + np.abs((p[2] - zc) / h) ** n) ** (1 / n)
    d = (k - 1) * np.minimum(w, h)
    ends = np.maximum(y0 - y - lean * (p[2] - zc), y - y1)
    return -melt(-d, -ends, soft) if soft else np.maximum(d, ends)


def melt(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)


def cut(a, b, k=1.0):
    return -melt(-a, b, k)


def spin(p, at, angle):
    """Points turned about the x axis through ``at``."""
    co, si = math.cos(angle), math.sin(angle)
    y, z = p[1] - at[1], p[2] - at[2]
    return [p[0], y * co + z * si + at[1], z * co - y * si + at[2]]


# ------------------------------------------------------------------------------- the head (millimetres)


def to_head(p):
    """World metres to the head's own millimetres."""
    q = [(p[i] - HEAD[i]) / MM for i in range(3)]
    q = spin(q, (0, 0, 0), -HEAD_PITCH)
    q[1] = np.where(q[1] < SHORT_FROM, SHORT_FROM + (q[1] - SHORT_FROM) / SHORT, q[1])
    return q


def from_head(p):
    p = np.array(p, float)
    p[..., 1] = np.where(p[..., 1] < SHORT_FROM, SHORT_FROM + (p[..., 1] - SHORT_FROM) * SHORT, p[..., 1])
    q = spin([p[..., 0], p[..., 1], p[..., 2]], (0, 0, 0), HEAD_PITCH)
    return np.stack(q, -1) * MM + HEAD


def eye_axes():
    """Forward, outward (to the outer corner, a little up) and up of the left eye."""
    f = EYE_WAY
    out = np.array([0.90, 0.38, 0.20])
    out -= f * (out @ f)
    out /= np.linalg.norm(out)
    return f, out, np.cross(out, f) * (1 if np.cross(out, f)[2] > 0 else -1)


def lids(q, close=0.0, brow=0.0):
    """The lids of the left eye: a thin cap over the ball with an almond opening; ``close`` 0 to 1."""
    f, out, up = eye_axes()
    r = [q[i] - EYE_AT[i] for i in range(3)]
    u, v, w = (sum(r[i] * a[i] for i in range(3)) for a in (out, up, f))
    # half heights above and below
    top, low = 11.0 * (1 - close) - 5.4 * close, 9.0 * (1 - close) + 5.8 * close
    a = 13.4
    centre = -0.2
    big = lambda b: (a * a + b * b) / (2 * max(abs(b), 0.4))
    if top > 0:
        d_top = length(u, v - centre - (top - big(top))) - big(top)
    else:
        d_top = big(top) - length(u, v - centre - (top + big(top)))
    d_low = length(u, v - centre + (low - big(low))) - big(low)
    hole = np.maximum(d_top, d_low)
    hole = np.maximum(hole, -w)
    shell = length(*r) - (EYE_R + 1.9)
    return shell, np.maximum(hole, -(shell + 6)), (u, v, w)


def ear(q, turn=0.0, back=0.0):
    """The left ear: a leaf-shaped cup, open to the front."""
    base, tip = np.array([32.0, 18.0, 33.0]), np.array([51.0, 10.0, 110.0])
    if turn or back:
        tip = tip + np.array([18.0 * turn + 8 * back, 62.0 * back, -14.0 * turn - 26.0 * back])
    axis = tip - base
    tall = np.linalg.norm(axis)
    axis = axis / tall
    face = np.array([0.42, -0.90, 0.0])
    face -= axis * (face @ axis)
    face /= np.linalg.norm(face)
    side = np.cross(axis, face)
    r = [q[i] - base[i] for i in range(3)]
    s = sum(r[i] * axis[i] for i in range(3))
    a = sum(r[i] * side[i] for i in range(3))
    b = sum(r[i] * face[i] for i in range(3))
    b = b - 0.0032 * s * s * (s > 0) + 0.10 * s  # the tip leans forward a little
    wide = [
        (-16, 6.0),
        (-8, 15.0),
        (4, 22.0),
        (18, 25.5),
        (32, 25.0),
        (48, 20.5),
        (62, 14.0),
        (73, 7.5),
        (tall, 2.6),
    ]
    deep = [
        (-16, 6.0),
        (-8, 11.0),
        (4, 13.5),
        (18, 13.0),
        (32, 11.5),
        (48, 8.5),
        (62, 6.2),
        (73, 4.2),
        (tall, 2.2),
    ]
    w, h = curve(s, wide), curve(s, deep)
    outer = (length(a / w, b / h) - 1) * np.minimum(w, h)
    outer = np.maximum(outer, np.maximum(-16 - s, s - tall))
    w2, h2 = np.maximum(w - 3.0, 0.6), np.maximum(h * 1.12, 0.8)
    inner = (length(a / w2, (b - h * 0.62 - 1.0) / h2) - 1) * np.minimum(w2, h2)
    inner = np.maximum(inner, 7.0 - s)
    return outer, inner


# fmt: off
UPPER = [(-146, 12.0), (-138, 16.5), (-126, 19.5), (-104, 21.5), (-80, 25.5), (-56, 31.5), (-32, 38.0), (-10, 42.0)]
UPPER_LOW = [(-146, -27), (-137, -30), (-124, -31.5), (-100, -32.5), (-66, -31.0), (-40, -27), (-10, -26)]
UPPER_HIGH = [(-146, -1.0), (-136, 2.0), (-116, 4.0), (-92, 6.0), (-72, 9.5), (-56, 17.0), (-38, 28.5), (-10, 40.0)]
LOWER = [(-138, 6.0), (-127, 10.0), (-104, 13.0), (-74, 17.5), (-42, 24.0), (-12, 32.0), (14, 35.0)]
LOWER_LOW = [(-138, -37), (-126, -42.5), (-104, -47.5), (-72, -51.5), (-41, -56.5), (-12, -60), (14, -58)]
LOWER_HIGH = [(-138, -22.0), (-126, -23.0), (-104, -25.5), (-72, -27.0), (-41, -22.5), (-12, -22), (14, -22)]
LIPS = np.array([(-150, -31), (-128, -32), (-100, -33), (-66, -30), (-40, -24)], float)  # where they meet, seen from the side
# fmt: on


FLEWS = [
    ((6.6, -135.5, -25.0), (12.5, -126, -25.5), 7.2, 7.8),
    ((12.5, -126, -25.5), (19.5, -88, -26.5), 7.8, 8.2),
    ((19.5, -88, -26.5), (30.5, -46, -17.5), 8.2, 9.0),
]


def jaw(q, gape=GAPE):
    """The lower jaw with its lip, opened by ``gape``."""
    o = spin(q, JAW_AT, gape)
    m = [np.abs(o[0]), o[1], o[2]]
    d = loft(m, LOWER, LOWER_LOW, LOWER_HIGH, 2.3, 9, 0.25)
    d = melt(d, ball(m, (0, -126, -36.5), (9.5, 8.5, 7.0)), 7)
    trough = loft(
        m,
        [(-130, 4.0), (-120, 6.5), (-84, 9.5), (-45, 15.0), (0, 20.0)],
        [(-130, -32), (-84, -39), (0, -45)],
        [(-130, 5), (0, 5)],
        3.0,
    )
    return cut(d, trough, 2.0), o


def tongue(q, gape=GAPE, out=0.0):
    o = spin(q, JAW_AT, gape)
    wide = [
        (-124 - 23 * out, 4.0),
        (-117 - 21 * out, 8.2 + 1.6 * out),
        (-98, 10.4 + 1.0 * out),
        (-62, 12.5),
        (-20, 14.5),
    ]
    high = [
        (-124 - 23 * out, -29 - 11 * out),
        (-114 - 10 * out, -26.5 - 4 * out),
        (-86, -28.0),
        (-50, -31),
        (-20, -32),
    ]
    low = [(a, b - 7.0) for a, b in high]
    groove = 1.5 * np.exp(-((o[0] / 2.4) ** 2))
    return loft([o[0], o[1], o[2] + groove], wide, low, high, 2.2)


def skull(q, close=0.0, brow=0.0, smile=0.0, ears=(0.0, 0.0), gape=GAPE, solid=False):
    """The head without the neck. ``brow`` lifts the inner brows, ``smile`` draws the corners back.

    ``solid`` leaves the mouth filled: how deep a point is in it tells the inside from the outside.
    """
    m = [np.abs(q[0]), q[1], q[2]]
    d = ball(m, (0, 10, 5), (51, 58, 47))
    d = melt(d, ball(m, (0, -24, 17), (42, 34, 31)), 18)  # forehead
    d = melt(d, ball(m, (32, -14, -9), (21, 40, 20)), 14)  # cheek bone
    d = melt(d, ball(m, (31, 18, -20), (20, 33, 30)), 16)  # the muscle that bites
    top = loft(m, UPPER, UPPER_LOW, UPPER_HIGH, 2.4, 9, 0.30)
    d = melt(d, top, 13)
    d = melt(d, rod(m, *FLEWS[0]), 6)  # the hanging lips: two soft lobes under the nose
    d = melt(d, rod(m, *FLEWS[1]), 9)
    d = melt(d, rod(m, *FLEWS[2]), 12)
    d = melt(
        d,
        rod(m, (12, -47 + 1.5 * brow, 25.0 + 4.0 * brow), (36, -31, 25.0), 5.0 + 0.8 * brow, 5.5),
        14,
    )  # brow
    d = melt(
        d, rod(m, (17, -58, 6.0), (22, -88, -6), 5.0, 4.0), 12
    )  # below the eye, towards the nose
    d = cut(d, rod(m, (0, -60, 27), (0, -34, 53), 1.0), 9)  # the furrow of the forehead
    # inside of the mouth
    roof = loft(
        m,
        [(-126, 6.0), (-116, 11.0), (-90, 13.5), (-60, 17.5), (-38, 21.0), (-15, 21.0)],
        [(-126, -75), (-15, -75)],
        [(-126, -25), (-110, -23), (-60, -23), (-38, -22), (-15, -23)],
        3.0,
    )
    if not solid:
        d = cut(d, roof, 2.0)
    low, _ = jaw(q, gape)
    corner = np.clip((q[1] + 48 + 3 * smile) / 16, 0, 1)
    d = melt(d, low, 1.2 + 9.0 * corner)
    # the cheeks close the mouth behind its corner
    back = np.array([1.5, 7.0, 5.0]) * smile
    d = melt(d, rod(m, np.array([29.0, -38, -24]) + back, (32, -6, -26), 6.0, 13.0), 13)
    # nose
    pad = ball(m, (0, -143.0, -6), (14.6, 12.0, 10.6))
    pad = melt(pad, ball(m, (9.0, -143.0, -9.5), (7.2, 9.4, 7.0)), 3)
    d = melt(d, pad, 2.0)
    d = cut(d, ball(m, (6.9, -154.5, -8.1), (3.0, 7.0, 3.1)), 1.2)
    d = cut(d, rod(m, (8.4, -152.0, -9.7), (15.2, -145.0, -11.5), 0.9, 1.3), 1.0)
    d = cut(d, rod(m, (0, -155.5, -8.5), (0, -146, -17.5), 0.7), 1.2)
    d = cut(d, rod(m, (0, -146, -17.5), (0, -140, -34.5), 0.7), 1.3)
    # eyes
    shell, hole, _ = lids(m, close, brow)
    d = cut(d, length(*[m[i] - EYE_AT[i] for i in range(3)]) - (EYE_R + 0.5), 0.8)
    d = melt(
        d, np.maximum(shell, -(length(*[m[i] - EYE_AT[i] for i in range(3)]) - (EYE_R + 0.35))), 3.2
    )
    d = cut(d, np.maximum(hole, length(*[m[i] - EYE_AT[i] for i in range(3)]) - (EYE_R + 6)), 0.9)
    d = cut(d, rod(m, (15.6, -55.0, 6.0), (12.2, -59.0, 2.6), 1.2, 0.6), 1.5)  # the inner corner
    # ears
    outer, inner = ear(m, *ears)
    d = melt(d, outer, 9)
    d = cut(d, inner, 2.0)
    return d


# ------------------------------------------------------------------------------- the body (metres)

LEG_F = [
    (0.050, -0.205, 0.430),
    (0.054, -0.246, 0.350),
    (0.062, -0.166, 0.288),
    (0.058, -0.174, 0.127),
    (0.057, -0.184, 0.052),
    (0.058, -0.222, 0.017),
]
LEG_H = [
    (0.052, 0.205, 0.418),
    (0.066, 0.142, 0.300),
    (0.060, 0.278, 0.163),
    (0.058, 0.262, 0.052),
    (0.059, 0.222, 0.017),
]
TAIL = [
    (0, 0.262, 0.462, 0.026),
    (0, 0.312, 0.496, 0.0235),
    (0.003, 0.350, 0.548, 0.0235),
    (0.008, 0.352, 0.608, 0.024),
    (0.014, 0.312, 0.648, 0.024),
    (0.020, 0.258, 0.648, 0.022),
    (0.025, 0.222, 0.612, 0.018),
    (0.027, 0.222, 0.570, 0.010),
]
NAPE = [
    (0, -0.140, 0.455, 0.052),
    (0, -0.215, 0.525, 0.045),
    (0, -0.266, 0.566, 0.044),
    (0, -0.305, 0.598, 0.042),
]
THROAT = [
    (0, -0.225, 0.410, 0.060),
    (0, -0.278, 0.486, 0.044),
    (0, -0.302, 0.526, 0.041),
    (0, -0.326, 0.560, 0.038),
]
COLLAR_AT, COLLAR_WAY = np.array([0, -0.268, 0.535]), np.array([0, -0.62, 0.785])


def spline(points, n=28):
    """A smooth line through points (Catmull-Rom), as n + 1 points."""
    q = np.asarray(points, float)
    q = np.concatenate([[2 * q[0] - q[1]], q, [2 * q[-1] - q[-2]]])
    out = []
    for t in np.linspace(0, len(points) - 1, n + 1):
        i = min(int(t), len(points) - 2)
        f = t - i
        a, b, c, d = q[i : i + 4]
        out.append(
            0.5
            * (
                2 * b
                + (c - a) * f
                + (2 * a - 5 * b + 4 * c - d) * f**2
                + (3 * b - a - 3 * c + d) * f**3
            )
        )
    return np.array(out)


def paw(p, at, front=True):
    """Four toes with their pads and claws."""
    x, y, z = at
    d = ball(p, (x, y + 0.027, 0.027), (0.0250, 0.030, 0.0235))
    for i, (dx, reach) in enumerate(
        ((-0.0190, 0.011), (-0.0069, 0.0005), (0.0069, 0.0), (0.0190, 0.011))
    ):
        a = (x + dx * 0.80, y + 0.024 + reach * 0.5, 0.033)
        m = (x + dx * 1.02, y + 0.003 + reach, 0.0265)
        e = (x + dx * 1.12, y - 0.0165 + reach, 0.0130)
        toe = melt(rod(p, a, m, 0.0106, 0.0112), rod(p, m, e, 0.0112, 0.0100), 0.005)
        d = melt(d, toe, 0.0035) if i else melt(d, toe, 0.006)
    d = melt(d, ball(p, (x, y + 0.022, 0.0095), (0.0145, 0.0135, 0.0095)), 0.003)
    return np.maximum(d, -p[2] - 0.0002)


LEGS, LEGS_FROM = 0.80, 0.30  # a young dog stands lower: the legs are drawn long and then pushed in
DROP = LEGS_FROM * (1 - LEGS)
WAIST, WAIST_TO, BACK = -0.10, 0.10, 0.66  # and its back is shorter: this stretch of it is pushed together
GONE = (WAIST_TO - WAIST) * (1 - BACK)


def to_model(p):
    z, y = p[2] + DROP, p[1]
    y = np.where(y > WAIST, np.where(y < WAIST_TO - GONE, WAIST + (y - WAIST) / BACK, y + GONE), y)
    return [p[0], y, np.where(z < LEGS_FROM, LEGS_FROM - (LEGS_FROM - z) / LEGS, z)]


def from_model(p):
    p = np.array(p, float)
    y, z = p[..., 1].copy(), p[..., 2]
    p[..., 1] = np.where(y > WAIST, np.where(y < WAIST_TO, WAIST + (y - WAIST) * BACK, y - GONE), y)
    p[..., 2] = np.where(z < LEGS_FROM, LEGS_FROM - (LEGS_FROM - z) * LEGS, z) - DROP
    return p


def body(p):
    m = [np.abs(p[0]), p[1], p[2]]
    d = ball(m, (0, -0.090, 0.390), (0.076, 0.165, 0.112))  # ribs
    d = melt(d, ball(m, (0, -0.212, 0.368), (0.060, 0.082, 0.084)), 0.05)  # breast
    d = melt(d, ball(m, (0, 0.085, 0.418), (0.060, 0.155, 0.066)), 0.05)  # loin
    d = melt(d, ball(m, (0, 0.194, 0.428), (0.064, 0.094, 0.066)), 0.045)  # hips
    d = melt(
        d, rod(m, (0, -0.165, 0.470), (0, 0.01, 0.462), 0.030, 0.029), 0.04
    )  # withers and back
    d = melt(d, rod(m, (0, 0.01, 0.462), (0, 0.232, 0.458), 0.029, 0.026), 0.04)
    d = melt(d, melt(chain(p, NAPE, 0.03), chain(p, THROAT, 0.03), 0.045), 0.05)
    # front leg
    a = LEG_F
    d = melt(d, ball(m, (0.052, -0.190, 0.392), (0.031, 0.056, 0.092)), 0.036)
    d = melt(d, rod(m, a[1], (0.061, -0.178, 0.300), 0.026, 0.027), 0.036)
    d = melt(d, ball(m, (0.060, -0.150, 0.330), (0.022, 0.036, 0.054)), 0.026)  # triceps
    leg = rod(m, a[2], a[3], 0.0250, 0.0140)
    leg = melt(leg, ball(m, (0.062, -0.172, 0.250), (0.0225, 0.0260, 0.050)), 0.016)
    leg = melt(leg, ball(m, (0.061, -0.138, 0.290), (0.011, 0.011, 0.015)), 0.018)  # elbow
    leg = melt(leg, ball(m, a[3], (0.0158, 0.0162, 0.0200)), 0.016)
    leg = melt(leg, rod(m, a[3], a[4], 0.0142, 0.0152), 0.014)
    leg = melt(leg, paw(m, a[5]), 0.010)
    leg = melt(
        leg, rod(m, (0.058, -0.157, 0.112), (0.058, -0.160, 0.105), 0.0052), 0.006
    )  # the small pad behind
    d = melt(d, leg - 0.0042, 0.018)
    # hind leg
    h = LEG_H
    d = melt(d, ball(m, (0.055, 0.190, 0.388), (0.040, 0.078, 0.084)), 0.036)
    d = melt(d, rod(m, (0.059, 0.178, 0.372), h[1], 0.049, 0.0335), 0.030)
    d = melt(d, rod(m, (0.053, 0.242, 0.390), (0.060, 0.224, 0.285), 0.037, 0.019), 0.030)
    shank = rod(m, h[1], h[2], 0.0320, 0.0125)
    shank = melt(shank, ball(m, (0.065, 0.186, 0.258), (0.0245, 0.0330, 0.0440)), 0.018)
    shank = melt(
        shank, rod(m, (0.061, 0.232, 0.262), (0.060, 0.293, 0.178), 0.0110, 0.0078), 0.014
    )  # the tendon
    shank = melt(shank, ball(m, (0.060, 0.284, 0.162), (0.0145, 0.0165, 0.0165)), 0.012)
    shank = melt(shank, rod(m, (0.060, 0.278, 0.150), h[3], 0.0138, 0.0146), 0.012)
    shank = melt(shank, paw(m, h[4]), 0.010)
    d = melt(d, shank - 0.0040, 0.024)
    d = melt(d, chain(p, spline(TAIL), 0.010) - 0.002, 0.022)
    return d


def dog(p, **face):
    """The whole animal in metres."""
    p = to_model(p)
    d = body(p)
    q = to_head(p)
    near = length(*q) < 230
    if near.any():
        s = skull([c[near] for c in q], **face) * MM
        d = d.copy()
        d[near] = melt(d[near], s, 0.016)
    return d


def tongue_field(p, **k):
    return tongue(to_head(to_model(p)), **k) * MM


def head_at(p):
    """A point of the head (its own millimetres) in the world."""
    return from_model(from_head(p))
