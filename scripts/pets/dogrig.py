"""The companion's skeleton: where the joints are and which skin follows which bone (numpy only)."""

from __future__ import annotations

import numpy as np

import dogform as form


def _head(x, y, z):
    return tuple(form.from_head(np.array([x, y, z], float)))  # moved into the world below


def _bones():
    """name: (parent, head, tail, deforms the body by itself)"""
    b = {
        "hips": (None, (0, 0.235, 0.440), (0, 0.130, 0.452), True),
        "spine": ("hips", (0, 0.130, 0.452), (0, 0.000, 0.458), True),
        "chest": ("spine", (0, 0.000, 0.458), (0, -0.165, 0.455), True),
        "neck1": ("chest", (0, -0.165, 0.455), (0, -0.250, 0.535), True),
        "neck2": ("neck1", (0, -0.250, 0.535), _head(0, 46, -8), True),
        "head": ("neck2", _head(0, 46, -8), _head(0, -100, -8), True),
        "jaw": ("head", _head(*form.JAW_AT), _head(0, -118, -40), False),
        "tongue": ("jaw", _head(0, -28, -38), _head(0, -102, -33), False),
        "tongueTip": ("tongue", _head(0, -102, -33), _head(0, -124, -33), False),
    }
    tail = form.spline(form.TAIL, 6)
    for i in range(6):
        b[f"tail{i + 1}"] = (f"tail{i}" if i else "hips", tuple(tail[i, :3]), tuple(tail[i + 1, :3]), True)
    for side, s in (("L", 1), ("R", -1)):
        m = lambda x, y, z, s=s: (s * x, y, z)
        eye = form.EYE_AT * (s, 1, 1)
        ahead = eye + form.EYE_WAY * (s, 1, 1) * 20
        for name in (f"eye{side}", f"lidU{side}", f"lidD{side}"):
            b[name] = ("head", _head(*eye), _head(*ahead), False)
        b[f"brow{side}"] = ("head", _head(s * 21, -42, 27), _head(s * 21, -62, 30), False)
        base, tip = np.array([32.0, 18.0, 33.0]), np.array([51.0, 10.0, 110.0])
        mid = base + (tip - base) * 0.5
        b[f"ear{side}"] = ("head", _head(*(base * (s, 1, 1))), _head(*(mid * (s, 1, 1))), False)
        b[f"earTip{side}"] = (f"ear{side}", _head(*(mid * (s, 1, 1))), _head(*(tip * (s, 1, 1))), False)
        b[f"shoulder{side}"] = ("chest", m(0.040, -0.128, 0.452), m(0.055, -0.240, 0.352), True)
        b[f"arm{side}"] = (f"shoulder{side}", m(0.055, -0.240, 0.352), m(0.061, -0.152, 0.290), True)
        b[f"fore{side}"] = (f"arm{side}", m(0.061, -0.152, 0.290), m(0.058, -0.174, 0.127), True)
        b[f"hand{side}"] = (f"fore{side}", m(0.058, -0.174, 0.127), m(0.058, -0.200, 0.030), True)
        b[f"toes{side}"] = (f"hand{side}", m(0.058, -0.200, 0.030), m(0.058, -0.246, 0.010), True)
        b[f"thigh{side}"] = ("hips", m(0.048, 0.200, 0.418), m(0.066, 0.140, 0.300), True)
        b[f"shank{side}"] = (f"thigh{side}", m(0.066, 0.140, 0.300), m(0.060, 0.280, 0.163), True)
        b[f"foot{side}"] = (f"shank{side}", m(0.060, 0.280, 0.163), m(0.059, 0.246, 0.034), True)
        b[f"pads{side}"] = (f"foot{side}", m(0.059, 0.246, 0.034), m(0.059, 0.200, 0.010), True)
    at = lambda p: tuple(float(v) for v in form.from_model(np.array(p, float)))
    return {name: (parent, at(head), at(tail), own) for name, (parent, head, tail, own) in b.items()}


BONES = _bones()


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def face_weights(pts):
    """{bone: weight} for the parts of the head that move by themselves; the rest stays with the head."""
    p = [pts[:, i] for i in range(3)]
    q = form.to_head(form.to_model(p))
    out = {}
    near = form.length(*q) < 200
    # the lower jaw: which of the two mouth halves is nearer
    low, o = form.jaw(q)
    m = [np.abs(q[0]), q[1], q[2]]
    up = form.loft(m, form.UPPER, form.UPPER_LOW, form.UPPER_HIGH, 2.4, 9, 0.30)
    up = form.melt(up, form.ball(m, (31, -14, -8), (20, 40, 19)), 14)
    band = 2.5 + 11.0 * smooth(q[1], -62, -34)
    share = smooth((up - low) / band, -1.0, 1.0)
    share *= 1 - smooth(q[1], -26, 16)
    # the inside of the lower jaw belongs to it as well
    inside = (form.length(o[0] / 14, 1) < 2) & (q[1] < -30) & (o[2] < -27)
    share = np.where(inside & (up > 0.5), np.maximum(share, 1 - smooth(q[1], -40, -24)), share)
    below = o[2] > -20
    share = np.where(below, share * (1 - smooth(o[2], -27, -18)), share)
    out["jaw"] = np.where(near, share, 0)
    f, side, upward = form.eye_axes()
    for name, s in (("L", 1), ("R", -1)):
        r = [q[0] * s - form.EYE_AT[0], q[1] - form.EYE_AT[1], q[2] - form.EYE_AT[2]]
        u, v, w = (sum(r[i] * a[i] for i in range(3)) for a in (side, upward, f))
        far = form.length(*r)
        close = 1 - smooth(far, form.EYE_R + 3.4, form.EYE_R + 8.5)
        ends = 1 - smooth(np.abs(u), 9.0, 15.0)
        angle = np.degrees(np.arctan2(v, np.maximum(w, 1e-3)))
        mine = q[0] * s > 0
        out[f"lidU{name}"] = np.where(mine, close * ends * smooth(angle, -4, 9) * (1 - smooth(angle, 30, 66)), 0)
        out[f"lidD{name}"] = np.where(mine, close * ends * smooth(-angle, -4, 9) * (1 - smooth(-angle, 26, 58)), 0)
        brow = np.exp(-(((q[0] * s - 21) / 13) ** 2) - ((q[1] + 45) / 16) ** 2 - ((q[2] - 27) / 11) ** 2)
        out[f"brow{name}"] = np.where(mine, np.clip(brow * 1.15 - 0.1, 0, 1) * (1 - out[f"lidU{name}"]), 0)
        base, tip = np.array([32.0, 18.0, 33.0]), np.array([51.0, 10.0, 110.0])
        axis = (tip - base) / np.linalg.norm(tip - base)
        t = sum((q[i] * (s if i == 0 else 1) - base[i]) * axis[i] for i in range(3))
        on = np.where(near & mine & (q[2] > 26), smooth(t, -9, 15), 0)
        bend = smooth(t, 24, 56)
        out[f"ear{name}"], out[f"earTip{name}"] = on * (1 - bend), on * bend
    return out


def turned(pts, weight, at, axis, angle):
    """Points turned about an axis, as far as their weight says (linear, like the graphics card does it)."""
    axis = np.asarray(axis, float) / np.linalg.norm(axis)
    r = pts - at
    c, s = np.cos(angle), np.sin(angle)
    q = r * c + np.cross(axis, r) * s + axis * (r @ axis)[:, None] * (1 - c) + at
    return pts + (q - pts) * weight[:, None]
