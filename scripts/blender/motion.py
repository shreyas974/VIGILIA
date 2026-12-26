"""How the night watch moves: one set of clips for all six animals.

A clip is a function of t (0 to 1) that returns a pose. Angles are in degrees around the character's own
axes, whatever way its bones point: pitch (a nod is positive), yaw (turning to its left is positive) and
roll. Lids, brows, eyes and the mouth are not in the clips: the website moves them live.
"""

from __future__ import annotations

import math

import bpy
from characters import BONES
from mathutils import Matrix, Quaternion, Vector

FPS = 24
TAU = 2 * math.pi


def s(t, turns=1.0, shift=0.0):
    return math.sin(TAU * turns * t + shift)


def ease(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def hold(t, up=0.18, down=0.82):
    """0 to 1 and back: raised between `up` and `down`."""
    return ease(t / up) * ease((1 - t) / (1 - down))


def pulse(t, at, width):
    return math.exp(-(((t - at) / width) ** 2))


def carry(t, sway=1.0, lift=0.0):
    """The left arm holds the lantern a little in front of the body."""
    return {
        "armL": (-24 - 34 * lift, 6, -6 - 26 * lift),
        "foreL": (-44 - 26 * lift + 1.5 * sway * s(t), 10, 4),
        "pawL": (6 * lift, 0, 0),
        "lantern": (3 * sway * s(t, 1, 0.8), 0, 3.5 * sway * s(t, 1, 2.1)),
    }


def tail(t, size=1.0, turns=1.0, lift=0.0):
    return {
        "tail1": (-3 * lift, 7 * size * s(t, turns), 0),
        "tail2": (-4 * lift, 9 * size * s(t, turns, -0.8), 0),
        "tail3": (-5 * lift, 12 * size * s(t, turns, -1.6), 0),
    }


def idle(t):
    b = s(t)
    twitch = pulse(t, 0.68, 0.022) - 0.6 * pulse(t, 0.73, 0.022)
    return {
        "hips": ((0.009 * s(t, 1, 0.5), 0, 0.004 * b), (0, 1.5 * s(t, 1, 0.5), 0.8 * s(t, 1, 0.5))),
        "spine": (0.8 * b, 0, -0.8 * s(t, 1, 0.5)),
        "chest": (-1.3 * b, 0, 0),
        "head": (1.4 * s(t, 1, -0.7), 2.4 * s(t, 1, 0.4), 1.6 * s(t, 1, 1.2)),
        "armR": (-5 + 1.2 * b, 0, 5 + 1.6 * b),
        "foreR": (-14 + 1.5 * b, 0, 0),
        "earL": (0, 0, 9 * twitch),
        "earR": (0, 0, 2 * b),
        "scarf": (-2 + 2 * s(t, 1, 1.0), 0, 1.6 * s(t, 1, 0.4)),
        **carry(t),
        **tail(t),
    }


def greet(t):
    h = hold(t, 0.16, 0.8)
    wave = s(t, 4) * h
    hop = max(0.0, math.sin(math.pi * min(1, t / 0.24))) ** 2
    return {
        "hips": ((0, 0, 0.045 * hop - 0.012 * pulse(t, 0.3, 0.05)), (0, -5 * h, -2 * h)),
        "spine": (-2 * h, 0, -3 * h),
        "chest": (-3 * h, -4 * h, -4 * h),
        "head": (-4 * h, -2 * h, 9 * h + 2 * wave),
        "armR": (-34 * h, 0, 5 + 71 * h + 4 * wave),
        "foreR": (-14 * (1 - h) - 12 * h, 0, 52 * h + 24 * wave),
        "pawR": (0, 0, 16 * wave),
        "legL": (10 * hop, 0, 0),
        "legR": (-8 * hop, 0, 0),
        "earL": (0, 0, -8 * h),
        "earR": (0, 0, 8 * h),
        "scarf": (-10 * hop, 0, -3 * wave),
        **carry(t, 1 + 3 * h),
        **tail(t, 1.6, 3, 2 * h),
    }


def listen(t):
    b = s(t)
    return {
        "hips": ((0.012, -0.012, 0.003 * b), (3, 4, 1.5)),
        "spine": (4, 2, 1),
        "chest": (3 + 0.8 * b, 3, 1),
        "head": (3 + 1.2 * s(t, 1, 0.6), 9, -11 + 1.4 * b),
        "armR": (-34 + 1.5 * b, 0, 72),
        "foreR": (-16, 0, 82),
        "pawR": (0, 0, 24),
        "earL": (0, 0, -10 + 2 * b),
        "earR": (0, 0, 15 + 3 * s(t, 2)),
        "scarf": (-4 + 1.5 * b, 0, 0),
        **carry(t, 0.7),
        **tail(t, 0.6),
    }


def think(t):
    b = s(t)
    tap = max(0.0, s(t, 3)) ** 3
    return {
        "hips": ((-0.012, 0, 0.003 * b), (-1, -4, -2)),
        "spine": (-1, -2, 1),
        "chest": (-3 + 0.8 * b, -3, 2),
        "head": (-10 + 2 * s(t, 1, 0.6), -16 + 6 * b, 8 + 1.5 * b),
        "armR": (-58, 0, 6),
        "foreR": (-74 + 2 * b, 0, 34),
        "pawR": (-8 + 6 * s(t, 2), 0, 14),
        "footR": (-13 * tap, 0, 0),
        "earR": (0, 0, 5),
        "scarf": (2 * b, 0, 0),
        **carry(t, 0.6),
        **tail(t, 0.8, 1, 1),
    }


def talk(t):
    a, c = s(t, 2), s(t, 3, 0.7)
    return {
        "hips": ((0.008 * s(t), 0, 0.004 * a), (1, 2 * s(t), 0.8 * s(t))),
        "spine": (0.8 * c, 0, -0.8 * s(t)),
        "chest": (-2 + 1.2 * a, 2 * s(t, 1, 0.6), 0),
        "head": (1 + 2.6 * c, 3.5 * s(t, 1, 0.4), 2.6 * s(t, 2, 0.3)),
        "armR": (-36 - 9 * a, 0, 16 + 6 * c),
        "foreR": (-52 - 13 * s(t, 2, 0.8), 0, 10 + 8 * c),
        "pawR": (-10 * s(t, 2, 1.2), 0, 8 * c),
        "earL": (0, 0, 2.5 * c),
        "earR": (0, 0, -2.5 * c),
        "scarf": (-2 + 3 * a, 0, 1.5 * c),
        **carry(t, 1.2),
        **tail(t, 1.0, 1),
    }


def explain(t):
    a = s(t)
    sweep = s(t, 2, 0.4)
    return {
        "hips": ((-0.012 * a, 0, 0.004 * sweep), (1, -4 + 3 * a, 0)),
        "spine": (1, -2, 0),
        "chest": (-3 + 1.2 * sweep, -4 + 4 * a, 1.5),
        "head": (2 + 2 * sweep, -6 + 8 * a, 4 * s(t, 1, 0.8)),
        "armR": (-44 - 7 * sweep, 0, 42 + 11 * a),
        "foreR": (-36 - 9 * sweep, 0, 22 + 10 * a),
        "pawR": (-8 * sweep, 0, 14),
        "scarf": (-3 + 3 * sweep, 0, 2 * a),
        **carry(t, 1.2, 0.25 + 0.1 * a),
        **tail(t, 1.1),
    }


def point(t):
    b = s(t)
    jab = 0.5 + 0.5 * s(t, 2)
    glance = ease((s(t, 1, -0.6) + 0.2) * 2)
    return {
        "hips": ((-0.014, 0, 0.003 * b), (0, -11, -2)),
        "spine": (0, -5, -1),
        "chest": (-2 + 0.8 * b, -9, -2),
        "head": (0, -34 * glance + 10 * (1 - glance), 3),
        "armR": (-10, 0, 62 + 4 * jab),
        "foreR": (-4, 0, 12 + 10 * jab),
        "pawR": (0, 0, 4 + 6 * jab),
        "earL": (0, 0, -5),
        "earR": (0, 0, 6),
        "scarf": (-2, 0, 3 + 2 * b),
        **carry(t, 0.9),
        **tail(t, 0.9),
    }


def step(t, stride, bob):
    a = s(t)
    return {
        "hips": ((0.012 * a, 0, bob * abs(math.cos(TAU * t)) - bob * 0.5), (3, 5 * a, 3 * a)),
        "legL": (-stride * a, 0, 0),
        "legR": (stride * a, 0, 0),
        "footL": (stride * 0.62 * max(0.0, math.cos(TAU * t)) + stride * 0.25 * a, 0, 0),
        "footR": (stride * 0.62 * max(0.0, -math.cos(TAU * t)) - stride * 0.25 * a, 0, 0),
    }


def walk(t):
    a = s(t)
    return {
        **step(t, 34, 0.03),
        "spine": (3, -3 * a, -2 * a),
        "chest": (1 + 1.5 * s(t, 2), -5 * a, -2 * a),
        "head": (-2 + 1.6 * s(t, 2, 0.8), 3 * a, 2 * a),
        "armR": (-34 * -a - 8, 0, 8),
        "foreR": (-22 - 12 * max(0.0, a), 0, 4),
        "scarf": (-12 + 5 * s(t, 2), 0, 3 * a),
        "earL": (3 * s(t, 2), 0, 0),
        "earR": (3 * s(t, 2), 0, 0),
        **carry(t, 3.0, 0.45),
        **tail(t, 1.4, 1, 1),
    }


def guide(t):
    a = s(t)
    call = 0.5 + 0.5 * s(t, 2)
    return {
        **step(t, 14, 0.014),
        "spine": (1, -4, -1.5 * a),
        "chest": (-2, -6, -1 * a),
        "head": (-1 + 1.5 * s(t, 2), 9, 4 + 2 * a),
        "armR": (-42 - 10 * call, 0, 34),
        "foreR": (-30 - 52 * call, 0, 10),
        "pawR": (-18 * call, 0, 0),
        "scarf": (-6 + 3 * s(t, 2), 0, 2 * a),
        **carry(t, 1.8, 0.95),
        **tail(t, 1.2, 1, 1),
    }


def reassure(t):
    b = s(t)
    nod = max(0.0, s(t, 2, -0.4)) ** 2
    return {
        "hips": ((0.012 * b, 0, 0.003 * s(t, 2)), (1, 2 * b, 1.6 * b)),
        "spine": (2, 0, -1.4 * b),
        "chest": (1 + 1.2 * s(t, 2), 0, 0),
        "head": (4 + 7 * nod, 3 * b, 7 + 2 * b),
        "armR": (-30, 0, 4),
        "foreR": (-66 + 2 * s(t, 2), 62, 0),
        "pawR": (-8, 24, 0),
        "earL": (0, 0, 7),
        "earR": (0, 0, -7),
        "scarf": (1.5 * b, 0, 0),
        **carry(t, 0.7),
        **tail(t, 0.8),
    }


def warn(t):
    b, q = s(t), s(t, 2)
    return {
        "hips": ((0, -0.01, 0.008), (0, 0, 0.5 * b)),
        "spine": (-3, 0, 0),
        "chest": (-5 + 0.8 * q, 0, 0),
        "head": (0.5 * q, 3 * b, 0),
        "armR": (-84 - 3 * q, 0, 14),
        "foreR": (-14 - 4 * q, 0, 6),
        "pawR": (-62, 0, 0),
        "earL": (-6, 0, -13),
        "earR": (-6, 0, 13),
        "scarf": (-3 + 2 * q, 0, 0),
        **carry(t, 1.6, 1.0),
        **tail(t, 0.4, 1, 3),
    }


def error(t):
    shake = s(t, 3) * hold(t, 0.12, 0.8)
    return {
        "hips": ((0, 0.006, -0.012), (3, 0, 0)),
        "spine": (4, 0, 0),
        "chest": (6 + 0.8 * s(t), 0, 0),
        "head": (11, 13 * shake, 5),
        "armR": (-3, 0, -4),
        "foreR": (-10, 0, 0),
        "earL": (6, 0, 26),
        "earR": (6, 0, -26),
        "scarf": (4, 0, 2 * shake),
        "armL": (-14, 4, 2),
        "foreL": (-26, 6, 0),
        "lantern": (2 * s(t), 0, 2 * s(t, 1, 1)),
        **tail(t, 0.3, 1, -1),
    }


def sleep(t):
    b = s(t)
    return {
        "hips": ((0, 0.05, -0.2), (4, 0, 2)),
        "spine": (6 + 1.6 * b, 0, 1),
        "chest": (8 - 2.2 * b, 0, 1),
        "neck": (5, 0, 0),
        "head": (17 + 2 * s(t, 1, -0.5), 5, 9),
        "legL": (-84, 9, 0),
        "legR": (-84, -9, 0),
        "footL": (14, 0, 0),
        "footR": (14, 0, 0),
        "armR": (-34, 0, 0),
        "foreR": (-38, 0, -26),
        "armL": (-34, 0, -4),
        "foreL": (-18, 0, 8),
        "earL": (4, 0, 16),
        "earR": (4, 0, -16),
        "lantern": (0, 0, 0),
        "scarf": (-14 + 1.5 * b, 0, 0),
        "tail1": (14, 9, 0),
        "tail2": (0, 18, 0),
        "tail3": (0, 22 + 2 * b, 0),
    }


def cheer(t):
    jump = [max(0.0, math.sin(math.pi * x)) for x in (t / 0.45, (t - 0.45) / 0.35)]
    air = jump[0] + 0.6 * (jump[1] if t > 0.45 else 0)
    h = hold(t, 0.14, 0.78)
    return {
        "hips": (
            (0, 0, 0.13 * air - 0.03 * pulse(t, 0.46, 0.04) - 0.02 * pulse(t, 0.02, 0.05)),
            (-4 * h, 0, 3 * s(t, 2) * h),
        ),
        "spine": (-3 * h, 0, 0),
        "chest": (-6 * h, 0, 3 * s(t, 2) * h),
        "head": (-9 * h, 0, 7 * s(t, 2) * h),
        "legL": (-12 * air, 0, -8 * air),
        "legR": (8 * air, 0, 8 * air),
        "footL": (20 * air, 0, 0),
        "footR": (20 * air, 0, 0),
        "armR": (-34 * h, 0, 5 + 82 * h + 8 * s(t, 5) * h),
        "foreR": (-12, 0, 46 * h),
        "earL": (0, 0, -12 * h),
        "earR": (0, 0, 12 * h),
        "scarf": (-24 * air, 0, 0),
        **carry(t, 1 + 4 * h, 1.0 * h),
        **tail(t, 1.8, 3, 3 * h),
    }


def petted(t):
    b, q = s(t), s(t, 2)
    return {
        "hips": ((0.014 * q, 0, 0.004), (0, 0, 2.6 * q)),
        "spine": (0, 0, -2 * q),
        "chest": (-3, 0, -2 * q),
        "head": (-9 + 2 * b, 0, 11 + 5 * q),
        "armR": (-26, 0, 14 + 4 * q),
        "foreR": (-46, 0, 0),
        "earL": (2, 0, 12 + 4 * q),
        "earR": (2, 0, -12 + 4 * q),
        "scarf": (-3, 0, 3 * q),
        **carry(t, 1.4),
        **tail(t, 2.0, 3, 2),
    }


def yawn(t):
    h = hold(t, 0.32, 0.66)
    return {
        "hips": ((0, 0.01 * h, 0.006 * h), (-2 * h, 0, 0)),
        "spine": (-5 * h, 0, 0),
        "chest": (-9 * h, 0, -2 * h),
        "head": (-17 * h, 4 * h, 5 * h),
        "armR": (-46 * h - 5, 0, 5 + 34 * h),
        "foreR": (-14 - 62 * h, 34 * h, 30 * h),
        "earL": (4 * h, 0, 14 * h),
        "earR": (4 * h, 0, -14 * h),
        "scarf": (-3 * h, 0, 0),
        **carry(t, 0.8),
        **tail(t, 0.6, 1, 2 * h),
    }


# name: (function, seconds, loops)
CLIPS = {
    "idle": (idle, 4.4, True),
    "greet": (greet, 2.4, False),
    "listen": (listen, 3.2, True),
    "think": (think, 3.8, True),
    "talk": (talk, 3.4, True),
    "explain": (explain, 4.0, True),
    "point": (point, 3.0, True),
    "guide": (guide, 1.8, True),
    "walk": (walk, 0.95, True),
    "reassure": (reassure, 3.6, True),
    "warn": (warn, 2.6, True),
    "error": (error, 2.6, False),
    "sleep": (sleep, 5.0, True),
    "cheer": (cheer, 1.7, False),
    "petted": (petted, 1.8, True),
    "yawn": (yawn, 2.6, False),
}


def turn(angles) -> Quaternion:
    p, y, r = (math.radians(a) for a in angles)
    return Quaternion((0, 0, 1), y) @ Quaternion((0, 1, 0), r) @ Quaternion((1, 0, 0), p)


def pose_at(rig, fn, t) -> dict:
    """{bone: (location, rotation)} in the bones' own axes."""
    pose = fn(t)
    out, total = {}, {}
    for name, (parent, *_) in BONES.items():
        value = pose.get(name, (0, 0, 0))
        place = Vector((0, 0, 0))
        if name == "hips" and isinstance(value[0], tuple):
            place, value = Vector(value[0]), value[1]
        q = turn(value)
        above = total.get(parent, Quaternion())
        if name == "lantern":  # hangs straight down whatever the arm does
            q = above.inverted() @ q
        total[name] = above @ q
        rest = rig.data.bones[name].matrix_local.to_3x3()
        local = (rest.inverted() @ q.to_matrix() @ rest).to_quaternion()
        out[name] = (rest.inverted() @ place, local)
    return out


def bake(rig) -> list[str]:
    """One action and one NLA track for every clip."""
    scene = bpy.context.scene
    scene.render.fps = FPS
    rig.animation_data_create()
    for bone in rig.pose.bones:
        bone.rotation_mode = "QUATERNION"
    for name, (fn, seconds, loops) in CLIPS.items():
        frames = max(2, round(seconds * FPS))
        action = bpy.data.actions.new(name)
        rig.animation_data.action = action
        rows: dict[tuple, list] = {}
        last: dict[str, Quaternion] = {}
        for f in range(frames + 1):
            t = (f / frames) % 1.0 if loops else f / frames
            for bone, (place, q) in pose_at(rig, fn, t).items():
                if bone in last and last[bone].dot(q) < 0:
                    q = -q
                last[bone] = q
                for i in range(4):
                    rows.setdefault(
                        (f'pose.bones["{bone}"].rotation_quaternion', i, bone), []
                    ).append((f, q[i]))
                if bone == "hips":
                    for i in range(3):
                        rows.setdefault((f'pose.bones["{bone}"].location', i, bone), []).append(
                            (f, place[i])
                        )
        for (path, index, bone), keys in rows.items():
            values = [v for _, v in keys]
            still = (1.0 if index == 0 else 0.0) if "rotation" in path else 0.0
            if max(abs(v - still) for v in values) < 1e-6 and bone not in ("hips",):
                keys = [keys[0], keys[-1]]
            curve = action.fcurve_ensure_for_datablock(rig, path, index=index, group_name=bone)
            curve.keyframe_points.add(len(keys))
            curve.keyframe_points.foreach_set("co", [x for key in keys for x in key])
            for point_ in curve.keyframe_points:
                point_.interpolation = "LINEAR"
            curve.update()
        rig.animation_data.action = None
        track = rig.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 0, action)
        strip.name = name
        track.mute = True
    for track in rig.animation_data.nla_tracks:
        track.mute = False
    return list(CLIPS)


def show(rig, name, t) -> None:
    """Put the rig into one moment of a clip (for preview pictures)."""
    for bone, (place, q) in pose_at(rig, CLIPS[name][0], t).items():
        pb = rig.pose.bones[bone]
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion, pb.location = q, place


__all__ = ["CLIPS", "Matrix", "bake", "show"]
