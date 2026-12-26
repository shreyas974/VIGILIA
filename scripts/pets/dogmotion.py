"""How the four-legged pets move: real dog behaviour, one movement for each thing the companion can say.

Every movement is a function of time (0 to 1) that gives a posture: how far hips, chest, neck and head are
turned, where the paws are. The legs are solved from the paws, so a paw on the ground stays where it is.
Angles are in degrees: nod (nose down), tilt (top of the head to its left), yaw (to its left).
``dog.py`` turns the postures into actions of the Blender rig.
"""

from __future__ import annotations

import math

import numpy as np

import dogrig

FPS = 30
TAU = 2 * math.pi
LEGS = {  # root, middle and foot bone, toes, bone it hangs on, the middle joint bends to the back or the front
    "FL": ("armL", "foreL", "handL", "toesL", "shoulderL", 1),
    "FR": ("armR", "foreR", "handR", "toesR", "shoulderR", 1),
    "HL": ("thighL", "shankL", "footL", "padsL", "hips", -1),
    "HR": ("thighR", "shankR", "footR", "padsR", "hips", -1),
}


def s(t, turns=1.0, shift=0.0):
    return math.sin(TAU * (t * turns + shift))


def ease(x):
    x = min(1.0, max(0.0, x))
    return x * x * x * (x * (6 * x - 15) + 10)


def span(t, a, b):
    """0 before a, 1 after b, soft in between."""
    return ease((t - a) / (b - a))


def hold(t, a, b, c, d):
    """Rises between a and b, falls between c and d."""
    return span(t, a, b) * (1 - span(t, c, d))


def rot(nod=0.0, tilt=0.0, yaw=0.0):
    """Turns about the body's own axes: first tilt, then nod, then yaw."""
    a, b, c = (math.radians(v) for v in (nod, tilt, yaw))
    x = np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])
    y = np.array([[math.cos(b), 0, math.sin(b)], [0, 1, 0], [-math.sin(b), 0, math.cos(b)]])
    z = np.array([[math.cos(c), -math.sin(c), 0], [math.sin(c), math.cos(c), 0], [0, 0, 1]])
    return z @ x @ y


def between(a, b, t):
    """The rotation part of the way from a to b."""
    r = b @ a.T
    angle = math.acos(max(-1.0, min(1.0, (np.trace(r) - 1) / 2)))
    if angle < 1e-6:
        return a
    axis = np.array([r[2, 1] - r[1, 2], r[0, 2] - r[2, 0], r[1, 0] - r[0, 1]]) / (2 * math.sin(angle))
    k = np.array([[0, -axis[2], axis[1]], [axis[2], 0, -axis[0]], [-axis[1], axis[0], 0]])
    w = angle * t
    return (np.eye(3) + math.sin(w) * k + (1 - math.cos(w)) * (k @ k)) @ a


# ------------------------------------------------------------------------------- postures


def stand(**more):
    p = {
        "move": (0, 0, 0), "hips": (0, 0, 0), "chest": (0, 0, 0), "neck": (0, 0, 0), "head": (0, 0, 0),
        "tail": [(0, 0, 0)] * 6, "ears": (0, 0, 0), "tips": (62, 46), "jaw": 0, "tongue": (0, 0, 0), "tongueNod": 0, "tongueTip": 0, "lids": 0, "blade": (0, 0),
        "FL": (0, 0, 0, 0, 0), "FR": (0, 0, 0, 0, 0), "HL": (0, 0, 0, 0, 0), "HR": (0, 0, 0, 0, 0), "knees": (0, -1.0, 0.25),
    }  # legs: how far the paw is from its place (x out, y, z), how the foot is turned, how the toes are; knees: where they point
    p.update(more)
    return p


def sit(**more):
    """Upright on its haunches, front legs straight; the front paws stay where they are when it stands."""
    p = stand(
        move=(0, 0.002, -0.314), hips=(-58, 0, 0), chest=(-41, 0, 0), neck=(-24, 0, 0), head=(-2, 0, 0),
        tail=[(16, 0, 6), (-6, 0, 5), (-14, 0, 6), (-18, 0, 6), (-16, 0, 6), (-10, 0, 4)],
        FL=(-0.012, 0.008, 0, 0, 0), FR=(-0.012, 0.002, 0, 0, 0), HL=(0.014, -0.136, 0, -72, 0), HR=(0.014, -0.124, 0, -72, 0), knees=(0.22, -0.85, 0.50), blade=(-12, -12),
    )
    p.update(more)
    return p


def lie(**more):
    """On its belly, front legs stretched out."""
    p = stand(
        move=(0, 0, -0.304), hips=(-14, 0, 0), chest=(-14, 0, 0), neck=(4, 0, 0), head=(0, 0, 0),
        tail=[(-46, 0, 16), (-30, 0, 22), (-24, 0, 28), (-34, 0, 30), (-34, 0, 28), (-30, 0, 20)],
        FL=(0.002, -0.182, 0, -72, 0), FR=(0.002, -0.172, 0, -72, 0), HL=(0.034, -0.122, 0, -72, 0), HR=(0.034, -0.110, 0, -72, 0), knees=(0.42, -0.85, 0.50), blade=(-8, -8),
    )
    p.update(more)
    return p


def add(a, b, k=1.0):
    return tuple(x + y * k for x, y in zip(a, b, strict=True))


def wag(tail, t, size, turns, lift=0.0):
    """The tail from side to side, its end a little later than its root."""
    out = []
    for i, base in enumerate(tail):
        out.append((base[0] + lift * (1 if i < 2 else 0.4), base[1], base[2] + size * (1.0, 0.8, 0.65, 0.55, 0.5, 0.4)[i] * s(t, turns, -0.055 * i)))
    return out


def pant(p, t, turns, wide=7.0):
    """Mouth open, tongue out, quick breaths: a happy dog."""
    b = 0.5 + 0.5 * s(t, turns)
    p["jaw"] = wide + 2.4 * b
    p["tongue"] = (0, -0.043 - 0.005 * b, 0.0085)
    p["tongueNod"], p["tongueTip"] = -4, 46 + 10 * b
    return p


# ------------------------------------------------------------------------------- the movements


def idle(t):
    """Sits and waits: looks about a little, an ear turns, the tail sweeps."""
    p = sit()
    sway = s(t)
    p["move"] = add(p["move"], (0.004 * sway, 0, 0.0015 * s(t, 3)))
    p["chest"] = (-41 + 0.8 * s(t, 3), 0.8 * sway, 1.5 * sway)
    p["neck"] = (-24 + 1.0 * s(t, 3, 0.1), 1.0 * sway, 3 * s(t, 1, 0.1))
    p["head"] = (-2 + 1.6 * s(t, 1, 0.3), 3.2 * s(t, 1, 0.55), 5 * s(t, 1, 0.08))
    flick = hold(t, 0.55, 0.57, 0.585, 0.61) + 0.7 * hold(t, 0.62, 0.64, 0.65, 0.67)
    p["ears"] = (-14 * flick, 0, 0)
    p["tips"] = (62 - 26 * flick + 2 * sway, 46 + 3 * s(t, 1, 0.2))
    p["tail"] = wag(p["tail"], t, 13 * hold(t, 0.12, 0.2, 0.42, 0.5), 8)
    return p


def greet(t):
    """Lifts a paw and waves it, the whole back end wags."""
    p = sit()
    up = hold(t, 0.06, 0.24, 0.78, 0.96)
    beat = s(t, 5) * hold(t, 0.22, 0.3, 0.68, 0.78)
    p["move"] = add(p["move"], (-0.012 * up, 0, 0))
    p["chest"] = (-43, -3 * up, -2 * up)
    p["neck"] = (-27, 2 * up, 0)
    p["head"] = (-6 * up - 2, 9 * up, 4 * up)
    p["FL"] = (0.012 * up, 0.012 - 0.120 * up, 0.150 * up + 0.028 * beat * up, 26 * up + 24 * beat * up, 30 * up)
    p["ears"] = (-6 * up, 6 * up, 0)
    p["tips"] = (62 - 14 * up, 46 - 10 * up)
    p["tail"] = wag(p["tail"], t, 24, 7)
    return pant(p, t, 7, 4.5 + 2.5 * up)


def listen(t):
    """The head on one side, ears up: what dogs do when they try to understand."""
    p = sit()
    p["chest"] = (-42.5 + 0.5 * s(t, 2), 0, 0)
    p["neck"] = (-28, 6, 1.5 * s(t))
    p["head"] = (-3 + 1.2 * s(t, 1, 0.2), 19 + 2.5 * s(t), 3)
    p["ears"] = (9 + 2 * s(t, 1, 0.4), -3, 0)
    p["tips"] = (30, 10)
    p["tail"] = wag(p["tail"], t, 5, 3)
    return p


def think(t):
    """Looks up and away, then the other way, one ear back."""
    p = sit()
    side = s(t)
    p["neck"] = (-30, 2 * side, 9 * side)
    p["head"] = (-15 + 2 * s(t, 2), -7 * side, 17 * side)
    p["ears"] = (-9 + 8 * side, 5, 0)
    p["tips"] = (50 + 14 * side, 38 - 14 * side)
    p["tail"] = wag(p["tail"], t, 6, 2)
    return p


def talk(t):
    """Speaks with small nods; the mouth itself is moved by the website."""
    p = sit()
    p["chest"] = (-41 + 0.8 * s(t, 3), 0.8 * s(t, 2), 1.2 * s(t))
    p["neck"] = (-25 + 2.0 * s(t, 4, 0.1), 1.5 * s(t, 2), 3 * s(t))
    p["head"] = (-3 + 3.4 * s(t, 4), 5 * s(t, 1, 0.3) + 1.5 * s(t, 3), 6 * s(t, 1, 0.1))
    p["ears"] = (3 * s(t, 4, 0.2), 0, 0)
    p["tips"] = (52 + 5 * s(t, 4, 0.3), 36 + 6 * s(t, 3))
    p["tail"] = wag(p["tail"], t, 14, 6)
    return p


def explain(t):
    """Looks at you, then at the thing, then at you again; a paw helps."""
    p = sit()
    to = hold(t, 0.12, 0.26, 0.48, 0.62)
    paw = hold(t, 0.10, 0.22, 0.44, 0.56)
    p["move"] = add(p["move"], (0.010 * paw, 0, 0))
    p["chest"] = (-42, 1.5 * paw, -5 * to)
    p["neck"] = (-26 + 2 * s(t, 5), 0, -12 * to)
    p["head"] = (-3 + 3 * s(t, 5, 0.1), 5 * s(t, 1, 0.65), -20 * to + 3 * s(t))
    p["FR"] = (0.004, 0.004 - 0.085 * paw, 0.075 * paw + 0.010 * s(t, 5) * paw, 34 * paw, 22 * paw)
    p["tips"] = (46 + 5 * s(t, 5), 28)
    p["tail"] = wag(p["tail"], t, 12, 7)
    return p


def point(t):
    """The pointer's stance: nose, back and tail in one line towards the thing, one front paw lifted."""
    k = 1 + 0.03 * s(t, 2)
    p = stand(
        move=(0.010, -0.020, -0.004 + 0.001 * s(t, 3)), hips=(2, 0, 0), chest=(1, 0, 0), neck=(15 * k, 0, 0), head=(1 + 0.6 * s(t, 3), 0, 1.5 * s(t)),
        tail=[(-22, 0, 0), (-26, 0, 0), (-24, 0, 0), (-28, 0, 0), (-26, 0, 0), (-12, 0, 0)], ears=(10, -2, 0), tips=(26, 8),
        FL=(-0.004, 0.028, 0.092 + 0.003 * s(t, 3), 78, 74), FR=(-0.008, -0.004, 0, 0, 0), HL=(0, 0.030, 0, 8, 0), HR=(0, 0.010, 0, 0, 0),
    )
    p["tail"] = wag(p["tail"], t, 3, 2)
    return p


def guide(t):
    """Stands ready to go, looks back at you and forwards again: come along."""
    back = hold(t, 0.10, 0.26, 0.60, 0.76)
    bob = s(t, 4)
    p = stand(move=(-0.006 * back, 0, -0.004 + 0.003 * bob), hips=(0, 1.2 * s(t, 2), 3 * back), chest=(0, 0, 9 * back), neck=(-4 * back, 0, 34 * back), head=(-2, 9 * back, 62 * back))
    p["FR"] = (0, -0.018 * (1 - back), 0, 0, 0)
    p["ears"] = (4 - 6 * back, 0, 0)
    p["tips"] = (48, 24)
    p["tail"] = wag(p["tail"], t, 25, 8)
    return pant(p, t, 9, 5.5)


def paw_path(u, reach, high, duty, land, off):
    """A trotting paw at u (0 to 1): (y, z, how the foot is turned, the toes)."""
    if u < duty:
        k = u / duty
        return reach * (2 * k - 1), 0.0, land + (off - land) * k**1.6, 0.0  # the toes stay flat until the paw leaves
    k = (u - duty) / (1 - duty)
    lift = math.sin(math.pi * k) ** 0.9 * high * (1.12 - 0.24 * k)
    fold = math.sin(math.pi * min(1.0, k * 1.15)) if k < 0.87 else 0.0
    return reach * (1 - 2 * ease(k * 0.96 + 0.02)), lift, off * (1 - ease(k)) + land * ease(k) + 46 * fold, 58 * math.sin(math.pi * min(1.0, k * 1.25))


def walk(t):
    """An easy trot, 1.25 metres a second when it plays at its own speed."""
    seconds, speed, duty = 0.52, 1.25, 0.52
    reach = speed * seconds * duty / 2
    beat = s(t, 2, 0.12)
    p = stand(
        move=(0.003 * s(t), 0, -0.012 + 0.007 * beat), hips=(1.0 * s(t, 2), 1.8 * s(t), 1.6 * s(t, 1, 0.25)), chest=(-0.8 * s(t, 2), -1.2 * s(t), -1.6 * s(t, 1, 0.25)),
        neck=(3 - 1.4 * s(t, 2, 0.2), 0, 1.0 * s(t)), head=(1 + 1.2 * s(t, 2, 0.45), 1.5 * s(t), 0),
        ears=(5 * s(t, 2, 0.35), 0, 0), tips=(58 + 11 * s(t, 2, 0.42), 42 + 12 * s(t, 2, 0.45)), blade=(0, 0),
    )
    blades = []
    for leg, shift in (("FL", 0.0), ("HR", 0.02), ("FR", 0.5), ("HL", 0.52)):
        u = (t + shift) % 1.0
        front = leg[0] == "F"
        y, z, foot, toes = paw_path(u, reach, 0.052 if front else 0.044, duty, -18 if front else -8, 34 if front else 33)
        p[leg] = (-0.012, y + (0.010 if front else -0.006), z, foot, toes)
        if front:
            blades.append((leg, -15 * math.cos(TAU * (u / duty / 2 if u < duty else 0.5 + (u - duty) / (1 - duty) / 2))))
    p["blade"] = tuple(v for _, v in sorted(blades))
    p["tail"] = wag(p["tail"], t, 9, 1)
    return pant(p, t, 2, 5.0)


def run(t):
    """Runs ahead: a flying trot, 2.8 metres a second when it plays at its own speed."""
    seconds, speed, duty = 0.40, 2.8, 0.34
    reach = speed * seconds * duty / 2
    beat = s(t, 2, 0.10)
    p = stand(
        move=(0.004 * s(t), 0, -0.030 + 0.015 * beat), hips=(2.0 * s(t, 2), 2.4 * s(t), 3.0 * s(t, 1, 0.25)), chest=(-1.8 * s(t, 2), -1.8 * s(t), -3.0 * s(t, 1, 0.25)),
        neck=(13 - 2.2 * s(t, 2, 0.2), 0, 1.4 * s(t)), head=(-7 + 2.0 * s(t, 2, 0.45), 2.0 * s(t), 0),
        ears=(-8 + 11 * s(t, 2, 0.35), 0, 0), tips=(52 + 26 * s(t, 2, 0.42), 34 + 28 * s(t, 2, 0.47)), blade=(0, 0),
    )
    blades = []
    for leg, shift in (("FL", 0.0), ("HR", 0.02), ("FR", 0.5), ("HL", 0.52)):
        u = (t + shift) % 1.0
        front = leg[0] == "F"
        y, z, foot, toes = paw_path(u, reach, 0.092 if front else 0.078, duty, -24 if front else -10, 40 if front else 38)
        p[leg] = (-0.020, y + (0.012 if front else -0.012), z, foot, toes)
        if front:
            blades.append((leg, -23 * math.cos(TAU * (u / duty / 2 if u < duty else 0.5 + (u - duty) / (1 - duty) / 2))))
    p["blade"] = tuple(v for _, v in sorted(blades))
    p["tail"] = wag(p["tail"], t, 7, 1, 10)
    return pant(p, t, 2, 7.0)


def reassure(t):
    """Leans its head to you, ears soft, blinks slowly, puts a paw forward."""
    p = sit()
    p["move"] = add(p["move"], (0, -0.006, -0.004))
    p["chest"] = (-36 + 0.7 * s(t, 2), 0, 0)
    p["neck"] = (-14, 5, 0)
    p["head"] = (5 + 1.5 * s(t), 13 + 2 * s(t, 1, 0.3), 0)
    p["ears"] = (-15, 9, 0)
    p["tips"] = (66, 56)
    p["FL"] = (-0.006, -0.040, 0, -10, 0)
    p["lids"] = 24 * hold(t, 0.30, 0.42, 0.52, 0.66)
    p["tail"] = wag(p["tail"], t, 11, 4)
    return p


def warn(t):
    """Stands tall and still, ears up, tail high: look out."""
    p = stand(
        move=(0, -0.016, 0.004), hips=(3, 0, 0), chest=(-4, 0, 0), neck=(-13, 0, 2 * s(t)), head=(3, 0, 5 * s(t)),
        tail=[(9, 0, 0), (6, 0, 0), (4, 0, 0), (0, 0, 0), (0, 0, 0), (0, 0, 0)], ears=(13, -4, 0), tips=(14, 2),
        FL=(0.006, -0.012, 0, 0, 0), FR=(0.006, 0.004, 0, 0, 0), HL=(0.008, 0.020, 0, 4, 0), HR=(0.008, 0.012, 0, 4, 0),
    )
    p["tail"] = wag(p["tail"], t, 2.5, 6)
    return p


def error(t):
    """Head low, ears down, looks up from below: sorry."""
    k = ease(min(1.0, t * 2.2))
    p = sit()
    p["chest"] = (-41 + 10 * k, 0, 0)
    p["neck"] = (-24 + 30 * k, 0, 3 * s(t) * k)
    p["head"] = (-2 + 15 * k, 5 * k, 3 * s(t, 1, 0.2) * k)
    p["ears"] = (-24 * k, 15 * k, 0)
    p["tips"] = (62 + 14 * k, 46 + 24 * k)
    p["move"] = add(p["move"], (0, 0.004 * k, -0.004 * k))
    return p


def sleep(t):
    """Lies with its chin on its paws and breathes slowly."""
    b = s(t)
    p = lie(move=(0, 0, -0.318 + 0.0022 * b), hips=(-12, 0, 0), chest=(-12 - 0.6 * b, 0, 0), neck=(80 - 0.8 * b, 3, 7), head=(8 + 0.5 * b, 8, 13), blade=(-12, -12), tips=(70, 62))
    p["FL"], p["FR"] = (0.004, -0.204, 0, -72, 0), (-0.004, -0.168, 0, -72, 0)
    p["lids"] = 0
    twitch = hold(t, 0.62, 0.64, 0.66, 0.69)
    p["ears"] = (-13 - 7 * twitch, 12, 0)
    return p


def cheer(t):
    """A play bow, then two hops."""
    bow = hold(t, 0.03, 0.16, 0.26, 0.38)
    hop = 0.0
    for at in (0.40, 0.62):
        k = (t - at) / 0.19
        if 0 < k < 1:
            hop = 4 * k * (1 - k)
    settle = hold(t, 0.38, 0.43, 0.43, 0.48) + hold(t, 0.59, 0.61, 0.62, 0.66) + hold(t, 0.80, 0.84, 0.86, 0.94)
    p = stand(
        move=(0, 0.030 * bow, 0.075 * hop - 0.028 * settle), hips=(17 * bow - 5 * hop, 0, 0), chest=(27 * bow - 8 * hop, 0, 0), neck=(-22 * bow - 10 * hop, 0, 0), head=(-14 * bow - 6 * hop, 8 * s(t, 2) * (1 - bow), 0),
        ears=(8 * hop - 8 * bow, 0, 0), tips=(52 - 30 * hop, 30 - 24 * hop),
    )
    p["FL"] = (0, -0.100 * bow - 0.014 * hop, 0.068 * hop, -48 * bow + 42 * hop, 30 * hop)
    p["FR"] = (0, -0.088 * bow - 0.004 * hop, 0.062 * hop, -48 * bow + 42 * hop, 30 * hop)
    p["HL"] = (0, 0.022 * hop, 0.056 * hop, 16 * hop, 26 * hop)
    p["HR"] = (0, 0.012 * hop, 0.052 * hop, 16 * hop, 26 * hop)
    p["blade"] = (10 * bow, 10 * bow)
    p["tail"] = wag(p["tail"], t, 28, 9)
    return pant(p, t, 7, 7)


def petted(t):
    """Presses its head into the hand, eyes nearly shut."""
    p = sit()
    push = s(t, 2)
    p["chest"] = (-42.5, 2 * s(t), 0)
    p["neck"] = (-29, 4 * s(t), 0)
    p["head"] = (-13 + 3 * push, 9 * s(t), 4 * s(t, 1, 0.25))
    p["ears"] = (-19 + 3 * push, 11, 0)
    p["tips"] = (64, 58)
    p["tail"] = wag(p["tail"], t, 21, 6)
    return p


def yawn(t):
    """A wide yawn with a curled tongue, then it licks its nose."""
    k = hold(t, 0.12, 0.40, 0.56, 0.72)
    lick = hold(t, 0.80, 0.85, 0.88, 0.95)
    p = sit()
    p["neck"] = (-24 - 9 * k, 0, 0)
    p["head"] = (-2 - 17 * k, 5 * k, 0)
    p["ears"] = (-19 * k, 9 * k, 0)
    p["jaw"] = 21 * k + 5 * lick
    p["tongue"] = (0, -0.010 * k - 0.030 * lick, 0.002 * lick)
    p["tongueNod"], p["tongueTip"] = -9 * k - 14 * lick, -34 * k - 40 * lick
    return p


def rest(t):
    """Lies awake, head up: the calm posture beside a long text."""
    p = lie(neck=(-8 + 1.0 * s(t, 2), 0, 4 * s(t)), chest=(-14 + 0.6 * s(t, 2), 0, 0), head=(0, 4 * s(t, 1, 0.3), 6 * s(t, 1, 0.1)))
    p["tips"] = (60, 44)
    p["tail"] = wag(p["tail"], t, 6, 3)
    return p


CLIPS = {  # name: (posture at a time, seconds, does it go round)
    "idle": (idle, 8.0, True),
    "greet": (greet, 3.2, False),
    "listen": (listen, 4.0, True),
    "think": (think, 5.0, True),
    "talk": (talk, 4.0, True),
    "explain": (explain, 5.0, True),
    "point": (point, 4.0, True),
    "guide": (guide, 3.6, True),
    "walk": (walk, 0.52, True),
    "run": (run, 0.40, True),
    "reassure": (reassure, 5.0, True),
    "warn": (warn, 3.0, True),
    "error": (error, 2.4, False),
    "sleep": (sleep, 5.0, True),
    "cheer": (cheer, 2.8, False),
    "petted": (petted, 3.0, True),
    "yawn": (yawn, 3.4, False),
    "rest": (rest, 7.0, True),
}


# ------------------------------------------------------------------------------- from a posture to the bones


class Body:
    """The rest pose of a skeleton and the legs' solver."""

    def __init__(self, bones=None):
        self.bones = bones or dogrig.BONES
        self.head = {n: np.array(b[1], float) for n, b in self.bones.items()}
        self.tail = {n: np.array(b[2], float) for n, b in self.bones.items()}
        self.parent = {n: b[0] for n, b in self.bones.items()}
        self.far = 0.0

    def solve(self, p):
        """{bone: (turn relative to its parent as a matrix, move)} and the paws' places, for a posture."""
        turn, at = {}, {}
        turn["hips"], at["hips"] = rot(*p["hips"]), self.head["hips"] + p["move"]
        chest, neck, head = rot(*p["chest"]), rot(*p["neck"]), rot(*p["head"])
        whole = {"spine": between(turn["hips"], chest, 0.5), "chest": chest, "neck1": between(chest, neck, 0.8), "neck2": between(neck, head, 0.45), "head": head}
        own = {"jaw": rot(p["jaw"]), "tongue": rot(p["tongueNod"]), "tongueTip": rot(p["tongueTip"])}
        nod = side = lean = 0.0
        for i, (a, b, c) in enumerate(p["tail"]):  # the tail bends in the body's plane and swings around the upright axis
            nod, lean, side = nod + a, lean + b, side + c
            whole[f"tail{i + 1}"] = rot(0, 0, side) @ turn["hips"] @ rot(nod, lean)
        for side, m, tip, blade in (("L", 1, p["tips"][0], p["blade"][0]), ("R", -1, p["tips"][1], p["blade"][1])):
            e = p["ears"]
            own[f"ear{side}"], own[f"earTip{side}"] = rot(e[0], e[1] * m, e[2] * m), rot(tip, 0, -8 * m)
            own[f"shoulder{side}"] = rot(blade)
            own[f"lidU{side}"], own[f"lidD{side}"] = rot(p["lids"]), rot(-0.3 * p["lids"])
        legs = {b for leg in LEGS.values() for b in leg[:4]}
        for name, parent in self.parent.items():
            if name == "hips" or name in legs:
                continue
            at[name] = at[parent] + turn[parent] @ (self.head[name] - self.head[parent])
            turn[name] = whole[name] if name in whole else turn[parent] @ own.get(name, np.eye(3))
        for leg, (a, b, c, d, hang, bend) in LEGS.items():
            m = 1 if leg[1] == "L" else -1
            dx, dy, dz, foot, toes = p[leg]
            goal = self.head[d] + np.array([dx * m, dy, dz])
            turn[c] = rot(foot)
            turn[d] = rot(toes)
            ankle = goal - turn[c] @ (self.head[d] - self.head[c])
            root = at[hang] + turn[hang] @ (self.head[a] - self.head[hang])
            la, lb = np.linalg.norm(self.head[b] - self.head[a]), np.linalg.norm(self.head[c] - self.head[b])
            to = ankle - root
            r = np.linalg.norm(to)
            self.far = max(self.far, r / (la + lb))
            r2 = min(r, (la + lb) * 0.997)
            u = to / r
            # the knee points forwards and, when the dog sits, outwards; the elbow points back
            pole = turn[hang] @ np.array([0, bend, 0.0]) if bend > 0 else np.array(p["knees"], float) * (m, 1, 1)
            pole = pole - u * (pole @ u)
            pole /= np.linalg.norm(pole)
            cos = max(-1.0, min(1.0, (la * la + r2 * r2 - lb * lb) / (2 * la * r2)))
            joint = root + u * la * cos + pole * la * math.sqrt(1 - cos * cos)
            end = root + u * r2
            at[a], at[b], at[c] = root, joint, end
            turn[a] = self._aim(self.head[b] - self.head[a], joint - root, self._bend(a, b, c), pole)
            turn[b] = self._aim(self.head[c] - self.head[b], end - joint, self._bend(a, b, c), pole)
            at[d] = end + turn[c] @ (self.head[d] - self.head[c])
        out = {}
        for name, parent in self.parent.items():
            out[name] = (turn[name] if parent is None else turn[parent].T @ turn[name], np.array(p["move"], float) if parent is None else np.zeros(3))
        out["tongue"] = (out["tongue"][0], np.array(p["tongue"], float))
        return out, at, turn

    def _bend(self, a, b, c):
        """Which way the middle joint stands out in the rest pose."""
        root, joint, end = self.head[a], self.head[b], self.head[c]
        u = (end - root) / np.linalg.norm(end - root)
        v = (joint - root) - u * ((joint - root) @ u)
        return v / np.linalg.norm(v)

    @staticmethod
    def _aim(was, now, pole0, pole1):
        def frame(d, p):
            d = d / np.linalg.norm(d)
            p = p - d * (p @ d)
            p = p / np.linalg.norm(p)
            return np.stack([d, p, np.cross(d, p)], 1)

        return frame(np.asarray(now, float), pole1) @ frame(np.asarray(was, float), pole0).T


def quaternion(m):
    """(w, x, y, z) of a rotation matrix."""
    t = np.trace(m)
    if t > 0:
        k = math.sqrt(t + 1) * 2
        return np.array([k / 4, (m[2, 1] - m[1, 2]) / k, (m[0, 2] - m[2, 0]) / k, (m[1, 0] - m[0, 1]) / k])
    i = int(np.argmax(np.diag(m)))
    j, n = (i + 1) % 3, (i + 2) % 3
    k = math.sqrt(1 + m[i, i] - m[j, j] - m[n, n]) * 2
    q = np.zeros(4)
    q[0], q[1 + i], q[1 + j], q[1 + n] = (m[n, j] - m[j, n]) / k, k / 4, (m[j, i] + m[i, j]) / k, (m[n, i] + m[i, n]) / k
    return q


def tracks(clip, rest):
    """Keys for one movement: {bone: (N × 4 turns, N × 3 moves or None)} in each bone's own axes."""
    fn, seconds, loops = CLIPS[clip]
    frames = max(2, round(seconds * FPS))
    body = Body()
    turns, moves = {n: [] for n in rest}, {"hips": [], "tongue": []}
    for f in range(frames + 1):
        t = (f / frames) % 1.0 if loops else f / frames
        out, _, _ = body.solve(fn(t))
        for name, axes in rest.items():
            m, move = out[name]
            q = quaternion(axes.T @ m @ axes)
            if turns[name] and turns[name][-1] @ q < 0:
                q = -q
            turns[name].append(q)
            if name in moves:
                moves[name].append(axes.T @ move)
    return frames, {n: np.array(v) for n, v in turns.items()}, {n: np.array(v) for n, v in moves.items()}, body.far


if __name__ == "__main__":
    body = Body()
    for name, (fn, seconds, _) in CLIPS.items():
        body.far = 0
        low = 1.0
        for i in range(25):
            _, at, turn = body.solve(fn(i / 24))
            low = min(low, *(v[2] for k, v in at.items() if not k.startswith(("toes", "pads"))))
        print(f"{name:10s} {seconds:4.1f} s   reach {body.far:.2f}   lowest joint {low * 1000:4.0f} mm   head at {np.round(at['head'], 3)}")
