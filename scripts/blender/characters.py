"""The keeper and the five pets of the night watch: sculpted, rigged and ready to talk.

One skeleton, one scarf, one lantern, six bodies. Every animal has

- `Body`  the skinned fur or feathers, with the shapes `jaw`, `smile` and `frown`;
- `Mouth` the mouth or beak, with one shape per sound: aa, E, I, O, U, PP, FF, and smile, frown;
- `Bits`  eyes, lids, brows, nose, scarf and lantern, each following one bone.

Eyelids, brows and eyes are bones, so the website can blink and look around on top of any clip.
The character stands on z = 0 and faces -Y; its left side is +X. The lantern is in the left paw, so the
right paw is free to wave and to point at the page.
"""

from __future__ import annotations

import math
from itertools import pairwise

import bpy
import numpy as np
from common import (
    join,
    lathe,
    link,
    material,
    mesh_object,
    mix,
    occlusion,
    paint,
    rgb,
    sharpen,
    tube,
)
from mathutils import Matrix, Vector
from objects import lantern_parts, outline
from sculpt import Shape, bone_weights, build, colour_corners, onto, snap, vertices

SPECIES = ("otter", "dog", "cat", "rabbit", "parrot", "owl")
SOUNDS = ("aa", "E", "I", "O", "U", "PP", "FF")
EYE = Vector((0.118, -0.226, 1.112))
EYE_R = 0.084
PAW = Vector((0.385, -0.12, 0.4))

# name: (parent, head, tail)
BONES = {
    "root": (None, (0, 0, 0), (0, 0, 0.12)),
    "hips": ("root", (0, 0.01, 0.34), (0, 0, 0.48)),
    "spine": ("hips", (0, 0, 0.48), (0, 0, 0.62)),
    "chest": ("spine", (0, 0, 0.62), (0, 0, 0.8)),
    "neck": ("chest", (0, 0, 0.8), (0, -0.005, 0.88)),
    "head": ("neck", (0, -0.005, 0.88), (0, -0.01, 1.3)),
    "scarf": ("chest", (0.07, -0.21, 0.79), (0.09, -0.25, 0.6)),
    "tail1": ("hips", (0, 0.17, 0.25), (0, 0.42, 0.11)),
    "tail2": ("tail1", (0, 0.42, 0.11), (0, 0.66, 0.08)),
    "tail3": ("tail2", (0, 0.66, 0.08), (0, 0.88, 0.13)),
}
for side, s in (("L", 1), ("R", -1)):
    BONES |= {
        f"arm{side}": ("chest", (s * 0.19, -0.01, 0.735), (s * 0.315, -0.03, 0.575)),
        f"fore{side}": (f"arm{side}", (s * 0.315, -0.03, 0.575), (s * 0.37, -0.1, 0.44)),
        f"paw{side}": (f"fore{side}", (s * 0.37, -0.1, 0.44), (s * 0.395, -0.14, 0.35)),
        f"leg{side}": ("hips", (s * 0.145, 0, 0.32), (s * 0.165, -0.01, 0.1)),
        f"foot{side}": (f"leg{side}", (s * 0.165, -0.01, 0.1), (s * 0.17, -0.2, 0.04)),
        f"ear{side}": ("head", (s * 0.21, 0.0, 1.24), (s * 0.27, 0.0, 1.4)),
        f"eye{side}": ("head", (s * EYE.x, EYE.y, EYE.z), (s * EYE.x, EYE.y - 0.1, EYE.z)),
        f"lidU{side}": ("head", (s * EYE.x, EYE.y, EYE.z), (s * EYE.x, EYE.y - 0.08, EYE.z)),
        f"lidD{side}": ("head", (s * EYE.x, EYE.y, EYE.z), (s * EYE.x, EYE.y - 0.06, EYE.z)),
        f"brow{side}": ("head", (s * 0.115, -0.27, 1.235), (s * 0.115, -0.33, 1.235)),
    }
BONES["lantern"] = ("pawL", tuple(PAW), (PAW.x, PAW.y, PAW.z - 0.2))

LOOKS = {
    "otter": {
        "coat": "#7d583f",
        "back": "#5f4130",
        "cream": "#ecd9b8",
        "iris": "#8a5a2b",
        "nose": "#2e2320",
        "brow": "#4a3226",
    },
    "dog": {
        "coat": "#dba35f",
        "back": "#c1803f",
        "cream": "#fbeed2",
        "iris": "#6f4522",
        "nose": "#33261f",
        "brow": "#8a5a35",
    },
    "cat": {
        "coat": "#e59a4e",
        "back": "#c9742f",
        "cream": "#fff1da",
        "iris": "#6f9a3f",
        "nose": "#d9776d",
        "brow": "#a65a28",
    },
    "rabbit": {
        "coat": "#cbbfb4",
        "back": "#a99b90",
        "cream": "#fbf4ea",
        "iris": "#7a4a35",
        "nose": "#d98d86",
        "brow": "#7d6f66",
    },
    "parrot": {
        "coat": "#58a552",
        "back": "#3c8547",
        "cream": "#a9d27a",
        "iris": "#c9a24b",
        "nose": "#c9483a",
        "brow": "#2f6e3b",
    },
    "owl": {
        "coat": "#a57d55",
        "back": "#7f5c3e",
        "cream": "#f3e4c8",
        "iris": "#e0a32e",
        "nose": "#d99a3a",
        "brow": "#5d412c",
    },
}


def materials() -> dict:
    return {
        "fur": material("Fur", (1, 1, 1), roughness=0.88),
        "scarf": material("Scarf", (1, 1, 1), roughness=0.92),
        "eye": material("Eye", (1, 1, 1), roughness=0.12),
        "shiny": material("Nose", (1, 1, 1), roughness=0.32),
        "mouth": material("Mouth", (1, 1, 1), roughness=0.6),
        "metal": material("Brass", (1, 1, 1), roughness=0.34, metallic=0.85),
        "paint": material("Cap", (1, 1, 1), roughness=0.5),
        "glass": material("Glass", "#dfeee8", roughness=0.08, alpha=0.28),
        "glow": material("LampGlow", "lamp", roughness=0.5, glow="lamp", strength=3.0),
        "spark": material("Spark", (1, 1, 1), roughness=0.4, glow=(1, 1, 1), strength=1.0),
    }


# ---------------------------------------------------------------- bodies


def sculpture(kind: str, jaw: float = 0.0, smile: float = 0.0) -> Shape:
    """The body of one animal. `jaw` lowers the chin, `smile` lifts (or drops) the cheeks."""
    look = LOOKS[kind]
    coat, back, cream = look["coat"], look["back"], look["cream"]
    bird = kind in ("parrot", "owl")
    s = Shape()
    fat = {"owl": 1.1, "rabbit": 1.03}.get(kind, 1.0)
    s.ball((0, 0.015, 0.4), (0.265 * fat, 0.235 * fat, 0.27), coat, bone="hips")
    s.ball((0, -0.01, 0.53), (0.245 * fat, 0.215 * fat, 0.23), coat, bone="spine", melt=0.08)
    s.ball((0, 0.0, 0.69), (0.205 * fat, 0.18 * fat, 0.18), coat, bone="chest", melt=0.08)
    s.limb((0, 0, 0.74), (0, -0.01, 0.9), 0.13, colour=coat, bone="neck", melt=0.05)
    if bird:
        s.mirrored(
            "limb", (0.13, 0.0, 0.26), (0.13, -0.01, 0.07), 0.06, 0.035, look["nose"], melt=0.03
        )
        s.parts[-2].bone, s.parts[-1].bone = "legL", "legR"
        for x in (-0.05, 0, 0.05):
            s.mirrored(
                "limb",
                (0.13, -0.02, 0.035),
                (0.13 + x * 1.5, -0.15, 0.028),
                0.032,
                0.022,
                look["nose"],
                melt=0.02,
            )
            s.parts[-2].bone, s.parts[-1].bone = "footL", "footR"
    else:
        s.mirrored("limb", (0.145, 0, 0.32), (0.165, -0.01, 0.12), 0.125, 0.09, coat, melt=0.05)
        s.parts[-2].bone, s.parts[-1].bone = "legL", "legR"
        long = {"rabbit": 0.225, "otter": 0.18}.get(kind, 0.165)
        s.mirrored(
            "ball",
            (0.17, 0.09 - long, 0.055),
            (0.098, long, 0.066),
            cream if kind in ("cat", "dog", "rabbit") else back,
            melt=0.03,
            edge=0.006,
        )
        s.parts[-2].bone, s.parts[-1].bone = "footL", "footR"
    # arms or wings
    if bird:
        s.mirrored(
            "ball",
            (0.265, 0.0, 0.62),
            (0.05, 0.12, 0.17),
            back,
            turn=(0, -0.45, 0),
            melt=0.03,
            edge=0.01,
        )
        s.parts[-2].bone, s.parts[-1].bone = "armL", "armR"
        s.mirrored(
            "ball",
            (0.335, -0.02, 0.48),
            (0.045, 0.1, 0.13),
            back,
            turn=(0, -0.4, 0),
            melt=0.03,
            edge=0.01,
        )
        s.parts[-2].bone, s.parts[-1].bone = "foreL", "foreR"
        s.mirrored(
            "ball",
            (0.383, -0.05, 0.385),
            (0.036, 0.07, 0.09),
            "#2f6e3b" if kind == "parrot" else "#65472f",
            turn=(0, -0.3, 0),
            melt=0.02,
            edge=0.01,
        )
        s.parts[-2].bone, s.parts[-1].bone = "pawL", "pawR"
    else:
        s.mirrored(
            "limb", (0.185, -0.01, 0.735), (0.315, -0.03, 0.575), 0.076, 0.066, coat, melt=0.03
        )
        s.parts[-2].bone, s.parts[-1].bone = "armL", "armR"
        s.mirrored(
            "limb", (0.315, -0.03, 0.575), (0.37, -0.1, 0.45), 0.066, 0.062, coat, melt=0.012
        )
        s.parts[-2].bone, s.parts[-1].bone = "foreL", "foreR"
        s.mirrored(
            "ball",
            (0.382, -0.117, 0.405),
            (0.07, 0.074, 0.076),
            cream if kind in ("cat", "dog") else back,
            melt=0.012,
            edge=0.006,
        )
        s.parts[-2].bone, s.parts[-1].bone = "pawL", "pawR"
    # tails
    if kind == "otter":
        s.limb((0, 0.15, 0.27), (0, 0.42, 0.12), 0.15, 0.105, back, bone="tail1", melt=0.09)
        s.limb((0, 0.42, 0.12), (0, 0.66, 0.085), 0.105, 0.07, back, bone="tail2", melt=0.02)
        s.limb((0, 0.66, 0.085), (0, 0.9, 0.12), 0.07, 0.028, back, bone="tail3", melt=0.02)
    elif kind == "dog":
        s.limb((0, 0.2, 0.36), (0, 0.33, 0.52), 0.075, 0.07, coat, bone="tail1", melt=0.05)
        s.limb((0, 0.33, 0.52), (0.02, 0.3, 0.68), 0.07, 0.06, coat, bone="tail2", melt=0.02)
        s.limb((0.02, 0.3, 0.68), (0.03, 0.2, 0.74), 0.06, 0.035, cream, bone="tail3", melt=0.02)
    elif kind == "cat":
        s.limb((0, 0.2, 0.28), (0, 0.42, 0.3), 0.06, 0.055, coat, bone="tail1", melt=0.05)
        s.limb((0, 0.42, 0.3), (0, 0.55, 0.52), 0.055, 0.05, back, bone="tail2", melt=0.02)
        s.limb((0, 0.55, 0.52), (0.02, 0.5, 0.76), 0.05, 0.042, coat, bone="tail3", melt=0.02)
    elif kind == "rabbit":
        s.ball((0, 0.27, 0.33), 0.1, cream, bone="tail1", melt=0.03)
    elif kind == "parrot":
        s.limb((0, 0.16, 0.32), (0, 0.42, 0.15), 0.085, 0.052, back, bone="tail1", melt=0.06)
        s.limb((0, 0.42, 0.15), (0, 0.66, 0.085), 0.052, 0.042, "#2f6e3b", bone="tail2", melt=0.02)
        s.limb((0, 0.66, 0.085), (0, 0.92, 0.07), 0.042, 0.016, "#4d86a8", bone="tail3", melt=0.02)
    else:
        s.ball((0, 0.24, 0.2), (0.12, 0.13, 0.05), back, bone="tail1", turn=(0.8, 0, 0), melt=0.04)
    # head
    down = 0.034 * jaw
    lift = 0.02 * smile
    if bird:
        wide = 0.33 if kind == "owl" else 0.285
        s.ball((0, -0.01, 1.1), (wide, 0.275, 0.262), coat, bone="head", melt=0.05)
        s.mirrored(
            "ball", (0.13, -0.15, 1.05 + lift), (0.15, 0.115, 0.14), coat, bone="head", melt=0.05
        )
        if kind == "owl":
            s.mirrored(
                "limb",
                (0.17, -0.05, 1.3),
                (0.235, -0.03, 1.415),
                0.06,
                0.016,
                back,
                melt=0.04,
                edge=0.01,
            )
        else:
            s.limb(
                (0, -0.02, 1.33),
                (0, 0.07, 1.43),
                0.06,
                0.022,
                "#7cc06a",
                melt=0.04,
                edge=0.01,
                bone="earL",
            )
            s.limb(
                (0, 0.05, 1.32),
                (0, 0.15, 1.39),
                0.055,
                0.018,
                coat,
                melt=0.04,
                edge=0.01,
                bone="earL",
            )
        if kind == "owl":
            s.parts[-2].bone, s.parts[-1].bone = "earL", "earR"
    else:
        # an otter's head is wide and flat on top, with small ears low at the sides
        top, half, high = {"otter": (1.078, 0.338, 0.226), "cat": (1.1, 0.325, 0.258)}.get(
            kind, (1.1, 0.315, 0.258)
        )
        s.ball((0, -0.015, top), (half, 0.275, high), coat, bone="head", melt=0.05)
        puff = {"otter": 0.168, "rabbit": 0.15, "cat": 0.14, "dog": 0.13}[kind]
        s.mirrored(
            "ball", (0.165, -0.12, 1.015 + lift), (puff, 0.135, 0.12), coat, bone="head", melt=0.06
        )
        nose = {
            "otter": (0.15, 0.1, 0.082),
            "dog": (0.13, 0.15, 0.09),
            "cat": (0.115, 0.075, 0.07),
            "rabbit": (0.12, 0.08, 0.08),
        }[kind]
        reach = {"otter": -0.265, "dog": -0.285, "cat": -0.262, "rabbit": -0.262}[kind]
        s.ball((0, reach, 0.995), nose, coat, bone="head", melt=0.045)
        s.ball(
            (0, reach + 0.035, 0.935 - down), (0.092, 0.085, 0.052), coat, bone="head", melt=0.035
        )
        if kind == "otter":
            s.mirrored("ball", (0.29, 0.02, 1.2), (0.05, 0.036, 0.048), back, melt=0.018, edge=0.01)
        elif kind == "dog":
            s.mirrored(
                "limb",
                (0.24, 0.0, 1.27),
                (0.345, -0.05, 1.03),
                0.075,
                0.07,
                back,
                melt=0.025,
                edge=0.01,
            )
        elif kind == "cat":
            s.mirrored(
                "limb",
                (0.19, 0.0, 1.27),
                (0.25, 0.0, 1.44),
                0.095,
                0.014,
                coat,
                melt=0.03,
                edge=0.01,
            )
        else:
            s.mirrored(
                "ball",
                (0.155, 0.02, 1.5),
                (0.074, 0.042, 0.235),
                coat,
                turn=(0.0, 0.14, 0.0),
                melt=0.045,
                edge=0.01,
            )
        s.parts[-2].bone, s.parts[-1].bone = "earL", "earR"
    # feet stand flat on the ground
    s.ball((0, 0, -20.0), 20.0, cut=True, melt=0.012)
    # painted patches: later ones win
    # (deep along y, so their borders cut the surface at a steep angle and stay clean)
    s.ball(
        (0, -0.62, 0.47 if not bird else 0.5),
        (0.245, 0.56, 0.35),
        cream,
        paint_only=True,
        edge=0.004,
    )
    if kind == "otter":  # pale cheeks that run into a pale throat
        s.ball((0, -0.62, 0.955), (0.335, 0.6, 0.152), cream, paint_only=True, edge=0.004)
        s.ball((0, -0.6, 0.8), (0.2, 0.56, 0.2), cream, paint_only=True, edge=0.004)
    if kind == "rabbit":
        s.ball((0, -0.62, 0.978), (0.255, 0.56, 0.128), cream, paint_only=True, edge=0.004)
    if kind in ("dog", "cat"):
        s.ball((0, -0.62, 0.975), (0.185, 0.56, 0.135), cream, paint_only=True, edge=0.004)
    if kind == "dog":
        s.ball((0, -0.5, 1.17), (0.04, 0.45, 0.2), cream, paint_only=True, edge=0.004)
    if kind == "cat":
        for x in (-0.055, 0.0, 0.055):
            s.ball(
                (x, -0.17, 1.335 - abs(x) * 0.4),
                (0.014, 0.12, 0.075),
                look["back"],
                paint_only=True,
                edge=0.004,
            )
        for z in (0.34, 0.44, 0.54):
            s.mirrored(
                "ball",
                (0.25, 0.1, z),
                (0.12, 0.09, 0.02),
                look["back"],
                paint_only=True,
                edge=0.004,
            )
        s.mirrored(
            "ball",
            (0.225, -0.055, 1.35),
            (0.045, 0.05, 0.075),
            "#f0b7a4",
            paint_only=True,
            edge=0.004,
        )
    if kind == "rabbit":
        s.mirrored(
            "ball",
            (0.155, -0.16, 1.5),
            (0.045, 0.16, 0.18),
            "#e8b9ae",
            turn=(0.0, 0.14, 0.0),
            paint_only=True,
            edge=0.004,
        )
    if kind == "owl":
        s.mirrored(
            "ball", (0.125, -0.55, 1.1), (0.165, 0.5, 0.185), cream, paint_only=True, edge=0.004
        )
        for row, z in enumerate((0.61, 0.52, 0.43)):
            for k in range(-1, 2) if row % 2 == 0 else (-0.5, 0.5):
                s.ball(
                    (k * 0.085, -0.3, z),
                    (0.026, 0.2, 0.017),
                    "#cfae80",
                    paint_only=True,
                    edge=0.004,
                )
    if kind == "parrot":
        s.mirrored(
            "ball", (0.12, -0.55, 1.108), (0.14, 0.5, 0.145), "#d5e8b4", paint_only=True, edge=0.004
        )
        s.ball((0, -0.3, 1.33), (0.1, 0.24, 0.05), "#6fb3c9", paint_only=True, edge=0.004)
    return s


# ---------------------------------------------------------------- eyes, lids, brows, nose, scarf


def cap(name, radius, stops, mat, segments=28) -> bpy.types.Object:
    """Rings on a sphere around -Y: `stops` are (angle in degrees, colour) pairs, crisp in between."""
    verts, faces, tones = [(0, -radius, 0)], [], [rgb(stops[0][1])]
    rings = []
    previous = 0.0
    for angle, colour in stops:
        steps = max(1, round((angle - previous) / 13))
        for i in range(steps + 1):
            a = math.radians(previous + (angle - previous) * i / steps)
            if a < 1e-4:
                continue
            ring = []
            for k in range(segments):
                b = 2 * math.pi * k / segments
                ring.append(len(verts))
                verts.append(
                    (
                        radius * math.sin(a) * math.cos(b),
                        -radius * math.cos(a),
                        radius * math.sin(a) * math.sin(b),
                    )
                )
                tones.append(rgb(colour))
            rings.append(ring)
        previous = angle
    first = rings[0]
    for k in range(segments):
        faces.append((0, first[k], first[(k + 1) % segments]))
    for low, high in pairwise(rings):
        for k in range(segments):
            j = (k + 1) % segments
            faces.append((low[k], high[k], high[j], low[j]))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = link(bpy.data.objects.new(name, mesh))
    mesh.materials.append(mat)
    mesh.shade_smooth()
    layer = mesh.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
    for item, tone in zip(layer.data, tones, strict=True):
        item.color = (*tone, 1)
    normals = [Vector(v).normalized() for v in verts]
    mesh.normals_split_custom_set_from_vertices(normals)
    return obj


def lid(name, upper: bool, colour, mat, open_at: float) -> bpy.types.Object:
    """Half a shell around the eyeball. It turns around the x axis; `open_at` is where its edge rests."""
    r = EYE_R + 0.005
    verts, faces = [], []
    arcs, segments = 9, 18
    for i in range(arcs + 1):
        a = math.pi * 0.62 * i / arcs
        for k in range(segments + 1):
            b = math.pi * k / segments
            x = math.cos(b)
            v = Vector((x, -math.sin(b), 0))
            v = Matrix.Rotation(-a if upper else a, 3, "X") @ v
            verts.append(v * r)
    n = segments + 1
    for i in range(arcs):
        for k in range(segments):
            q = (i * n + k, i * n + k + 1, (i + 1) * n + k + 1, (i + 1) * n + k)
            faces.append(q if upper else q[::-1])
    shell = mesh_object(name, verts, faces, mat)
    edge = tube(
        name + "Edge",
        [
            Vector((math.cos(b), -math.sin(b), 0)) * (r - 0.0005)
            for b in np.linspace(0, math.pi, 21)
        ],
        [
            0.0055 * math.sin(max(0.12, min(math.pi - 0.12, b))) ** 0.5
            for b in np.linspace(0, math.pi, 21)
        ],
        6,
        mat,
    )
    paint(shell, colour)
    paint(edge, mix(colour, "#1d1410", 0.45) if upper else colour)
    obj = join(name, [shell, edge])
    obj.data.transform(Matrix.Rotation(math.radians(-open_at), 4, "X"))
    obj.data.update()
    return obj


def face_bits(kind: str, shape: Shape, m: dict) -> dict:
    """{bone: [objects]} for everything that follows one bone exactly."""
    look = LOOKS[kind]
    bits: dict[str, list] = {}
    add = lambda bone, *objects: bits.setdefault(bone, []).extend(objects)
    iris = look["iris"]
    big = {"owl": 1.12}.get(kind, 1.0)
    for side, s in (("L", 1), ("R", -1)):
        at = Matrix.Translation((s * EYE.x, EYE.y, EYE.z))
        ball = cap(
            "Ball",
            EYE_R,
            [
                (24 * big, "#17110f"),
                (30 * big, mix(iris, "#1d120c", 0.45)),
                (41 * big, iris),
                (44 * big, mix(iris, "#1d120c", 0.6)),
                (118, "#fffaf0"),
            ],
            m["eye"],
        )
        # the lower half of the iris catches more light, which makes the eye look alive
        for v, item in zip(
            ball.data.vertices, ball.data.color_attributes["Color"].data, strict=True
        ):
            a = math.degrees(math.acos(max(-1, min(1, -v.co.y / EYE_R))))
            if 24 * big < a < 44 * big:
                item.color = (
                    *[c * (1.0 + max(0.0, -v.co.z / EYE_R) * 1.5) for c in item.color[:3]],
                    1,
                )
        ball.matrix_world = at @ Matrix.Rotation(math.radians(s * 5), 4, "Z")
        add(f"eye{side}", ball)
        for yaw, pitch, size in ((-17, 21, 8.5), (15, -17, 4)):
            spark = cap("Spark", EYE_R + 0.0022, [(size, "#ffffff")], m["spark"], 14)
            spark.matrix_world = (
                at
                @ Matrix.Rotation(math.radians(yaw), 4, "Z")
                @ Matrix.Rotation(math.radians(-pitch), 4, "X")
            )
            add("head", spark)
        colour = {"owl": look["cream"], "parrot": "#d5e8b4"}.get(kind, look["coat"])
        top = lid("LidU", True, colour, m["fur"], 40)
        low = lid("LidD", False, colour, m["fur"], -45)
        for o in (top, low):
            o.matrix_world = at
        add(f"lidU{side}", top)
        add(f"lidD{side}", low)
        height = 1.245 if kind != "owl" else 1.268
        line = np.array(
            [
                [
                    s * (0.066 + 0.116 * t),
                    -0.34,
                    height + 0.013 * math.sin(math.pi * t) + 0.013 * (t - 0.5),
                ]
                for t in np.linspace(0, 1, 9)
            ]
        )
        line = onto(shape, line, 0.004)
        brow = tube(
            "Brow",
            [tuple(p) for p in line],
            [0.006, 0.011, 0.0135, 0.0145, 0.0145, 0.0135, 0.012, 0.009, 0.004],
            8,
            m["fur"],
        )
        paint(brow, look["brow"])
        add(f"brow{side}", brow)
    if kind not in ("parrot", "owl"):
        size = {
            "otter": (0.064, 0.032, 0.036),
            "dog": (0.05, 0.034, 0.036),
            "cat": (0.028, 0.02, 0.019),
            "rabbit": (0.027, 0.02, 0.018),
        }[kind]
        tip = onto(shape, np.array([[0, -0.6, 1.035 if kind != "dog" else 1.045]]))[0]
        nose = build(
            "NoseTip",
            Shape()
            .ball((0, tip[1] + 0.004, tip[2]), size, look["nose"])
            .ball(
                (0, tip[1] + 0.006, tip[2] - size[2] * 0.7),
                (size[0] * 0.45, size[1] * 0.8, size[2] * 0.6),
                look["nose"],
                melt=0.012,
            ),
            detail=0.008,
            target=420,
            mat=m["shiny"],
        )
        add("head", nose)
        if kind in ("otter", "cat", "rabbit"):
            for s in (-1, 1):
                for k in range(3):
                    root = onto(shape, np.array([[s * 0.105, -0.4, 1.0 - k * 0.022]]))[0]
                    end = (
                        root[0] + s * 0.17,
                        root[1] - 0.035 + k * 0.012,
                        root[2] + 0.028 - k * 0.035,
                    )
                    mid = (root[0] + s * 0.085, root[1] - 0.034, root[2] + 0.02 - k * 0.012)
                    w = tube(
                        "Whisker", [tuple(root), mid, end], [0.0036, 0.003, 0.0012], 4, m["fur"]
                    )
                    paint(w, "#f7ecd6" if kind != "rabbit" else "#efe6dc")
                    add("head", w)
    # the scarf, its two ends and VIGILIA's star
    verts, rows = [], []
    turns, around = 60, 11
    for i in range(turns):
        a = 2 * math.pi * i / turns
        fold = 0.007 * math.sin(a * 7) + 0.005 * math.sin(a * 11 + 1)
        ring = []
        for k in range(around):
            b = 2 * math.pi * k / around
            out = 0.192 + (0.056 + fold) * math.cos(b)
            ring.append(len(verts))
            verts.append(
                (
                    out * math.cos(a) * 1.04,
                    out * math.sin(a) * 0.96 - 0.006,
                    0.822 + (0.05 + fold) * math.sin(b) - 0.024 * -math.sin(a),
                )
            )
        rows.append(ring)
    faces = [
        (
            rows[i][k],
            rows[(i + 1) % turns][k],
            rows[(i + 1) % turns][(k + 1) % around],
            rows[i][(k + 1) % around],
        )
        for i in range(turns)
        for k in range(around)
    ]
    wrap = mesh_object("Wrap", verts, faces, m["scarf"])
    paint(wrap, (1, 1, 1))
    add("neck", wrap)
    knot = build(
        "Knot",
        Shape().ball((0.075, -0.235, 0.775), (0.05, 0.036, 0.045), (1, 1, 1)),
        detail=0.012,
        target=180,
        mat=m["scarf"],
    )
    paint(knot, (1, 1, 1))
    add("scarf", knot)
    for dx, lean, long in ((0.0, 0.05, 0.2), (0.035, 0.13, 0.165)):
        verts, faces = [], []
        for i in range(8):
            t = i / 7
            w = 0.034 + 0.02 * t
            x, y, z = (
                0.07 + dx + lean * t,
                -0.252 - 0.012 * math.sin(t * 3) - dx * 0.2,
                0.765 - long * t,
            )
            verts += [
                (x - w, y, z),
                (x, y - 0.012, z - (0.012 if i == 7 else 0)),
                (x + w, y, z),
                (x, y + 0.012, z),
            ]
        for i in range(7):
            for k in range(4):
                a, b = i * 4 + k, i * 4 + (k + 1) % 4
                faces.append((a, b, b + 4, a + 4))
        faces += [(0, 3, 2, 1), (28, 29, 30, 31)]
        end = mesh_object("ScarfEnd", verts, faces, m["scarf"])
        paint(
            end, lambda p: (1, 1, 1) if abs(p.z - (0.765 - long) - 0.035) > 0.009 else rgb("gold")
        )
        add("scarf", end)
    points = []
    for k in range(8):
        r = 0.052 if k % 2 == 0 else 0.019
        points.append((r * math.sin(k * math.pi / 4), r * math.cos(k * math.pi / 4)))
    star = outline("Star", points[::-1], 0.022, m["metal"], 0.004, 2)
    star.location = (-0.035, -0.262, 0.8)
    star.rotation_euler = (0.28, 0, -0.12)
    paint(star, "#f0b545")
    add("neck", star)
    parts = lantern_parts(
        {"metal": m["metal"], "paint": m["paint"], "glass": m["glass"], "glow": m["glow"]}, 0.34
    )
    for group in parts.values():
        for o in group:
            o.location = PAW + Vector((0, 0, -0.92 * 0.34 + 0.012))
            add("lantern", o)
    return bits


# ---------------------------------------------------------------- mouths


def mouth_shapes(kind: str) -> dict:
    """width, height above and below the lip line, corner lift, and how far the jaw drops."""
    k = {"otter": 1.0, "dog": 1.08, "cat": 0.86, "rabbit": 0.82}.get(kind, 1.0)
    base = {
        "rest": (0.062, 0.0016, 0.0032, 0.011, 0.0),
        "aa": (0.058, 0.007, 0.052, 0.008, 1.0),
        "E": (0.07, 0.006, 0.028, 0.01, 0.5),
        "I": (0.074, 0.005, 0.016, 0.014, 0.25),
        "O": (0.036, 0.013, 0.037, 0.0, 0.7),
        "U": (0.024, 0.011, 0.019, 0.0, 0.3),
        "PP": (0.05, 0.001, 0.002, 0.002, -0.1),
        "FF": (0.056, 0.002, 0.009, 0.004, 0.1),
        "smile": (0.08, 0.0018, 0.0042, 0.026, 0.0),
        "frown": (0.054, 0.0016, 0.0032, -0.014, 0.0),
    }
    return {
        name: (w * k, up * k, low * k, corner * k, jaw)
        for name, (w, up, low, corner, jaw) in base.items()
    }


def animal_mouth(kind: str, m: dict) -> bpy.types.Object:
    """A soft dark opening that lies on the muzzle; every sound is one shape of it."""
    nu, nv = 17, 8
    z0 = {"otter": 0.962, "dog": 0.966, "cat": 0.958, "rabbit": 0.956}[kind]

    def points(shape_values):
        w, up, low, corner, jaw = shape_values
        flat = []
        for j in range(nv + 1):
            v = j / nv
            for i in range(nu + 1):
                u = -1 + 2 * i / nu
                bow = max(0.0, 1 - abs(u) ** 2.2) ** 0.62
                lift = corner * abs(u) ** 1.7
                x = w * u
                z = z0 + lift + (up * bow) * v - (low * bow) * (1 - v)
                flat.append((x, -0.5, z))
        surface = sculpture(kind, jaw=max(0.0, jaw))
        p = np.array(flat)
        # straight back onto the face first, then exactly onto the surface
        lo, hi = np.full(len(p), -0.5), np.full(len(p), -0.12)
        for _ in range(26):
            mid = (lo + hi) / 2
            q = p.copy()
            q[:, 1] = mid
            inside = evaluate_inside(surface, q)
            hi, lo = np.where(inside, mid, hi), np.where(inside, lo, mid)
        p[:, 1] = (lo + hi) / 2
        return onto(surface, p, 0.0035, steps=2)

    shapes = mouth_shapes(kind)
    base = points(shapes["rest"])
    n = nu + 1
    faces = [
        (j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i)
        for j in range(nv)
        for i in range(nu)
    ]
    obj = mesh_object("Mouth", base.tolist(), faces, m["mouth"])
    tones = []
    for j in range(nv + 1):
        v = j / nv
        for i in range(nu + 1):
            u = -1 + 2 * i / nu
            tongue = (
                max(0.0, min(1.0, (0.5 - v) * 5)) * max(0.0, min(1.0, (0.72 - abs(u)) * 5))
                if 0 < j
                else 0.0
            )
            teeth = 1.0 if j == nv - 1 and abs(u) < 0.62 else 0.0
            dark = mix("#5a2420", "#2f1110", v)
            tones.append(mix(mix(dark, "#e07f74", tongue), "#fff6e8", teeth))
    index = iter(tones)
    paint(obj, lambda p: next(index))
    add_shapes(obj, {name: points(values) for name, values in shapes.items() if name != "rest"})
    return obj


def evaluate_inside(shape: Shape, p: np.ndarray) -> np.ndarray:
    from sculpt import evaluate

    return evaluate(shape, p) < 0


def beak(kind: str, m: dict) -> bpy.types.Object:
    """A bird's beak in two halves; the lower half swings open with the sound."""
    colour = LOOKS[kind]["nose"]
    if kind == "parrot":
        top = (
            Shape()
            .ball((0, -0.29, 1.055), (0.062, 0.075, 0.062), colour)
            .limb((0, -0.34, 1.05), (0, -0.375, 0.975), 0.045, 0.012, colour, melt=0.03)
        )
        low = Shape().ball((0, -0.282, 0.985), (0.045, 0.055, 0.028), mix(colour, "#5d2018", 0.5))
    else:
        top = (
            Shape()
            .ball((0, -0.285, 1.05), (0.04, 0.05, 0.045), colour)
            .limb((0, -0.32, 1.045), (0, -0.35, 0.985), 0.032, 0.009, colour, melt=0.02)
        )
        low = Shape().ball((0, -0.283, 0.995), (0.03, 0.043, 0.022), mix(colour, "#5d3a18", 0.5))
    upper = build("Upper", top, detail=0.011, target=460, mat=m["shiny"])
    lower = build("Lower", low, detail=0.011, target=240, mat=m["shiny"])
    inside = build(
        "Inside",
        Shape().ball((0, -0.268, 1.0), (0.04, 0.045, 0.034), "#4a1c18"),
        detail=0.012,
        target=160,
        mat=m["shiny"],
    )
    count = len(upper.data.vertices)
    obj = join("Mouth", [upper, lower, inside])
    base = vertices(obj)
    swing = {
        "aa": 1.0,
        "E": 0.55,
        "I": 0.35,
        "O": 0.75,
        "U": 0.4,
        "PP": 0.0,
        "FF": 0.12,
        "smile": 0.12,
        "frown": 0.0,
    }
    hinge = np.array([0, -0.235, 1.01])
    shapes = {}
    moved = np.zeros(len(base), dtype=bool)
    moved[count : count + len(lower_range(obj, count))] = True
    for name, amount in swing.items():
        a = math.radians(27 * amount)
        p = base.copy()
        q = p[moved] - hinge
        p[moved] = hinge + np.stack(
            [
                q[:, 0],
                q[:, 1] * math.cos(a) - q[:, 2] * math.sin(a),
                q[:, 1] * math.sin(a) + q[:, 2] * math.cos(a),
            ],
            axis=-1,
        )
        shapes[name] = p
    add_shapes(obj, shapes)
    return obj


def lower_range(obj, start):
    """The vertices of the lower beak: everything after the upper half that is not the dark inside."""
    dark = np.array(rgb("#4a1c18"))
    layer = obj.data.color_attributes["Color"].data
    out = []
    for i in range(start, len(obj.data.vertices)):
        if np.abs(np.array(layer[i].color[:3]) - dark).max() < 0.02:
            break
        out.append(i)
    return out


def add_shapes(obj, shapes: dict) -> None:
    obj.shape_key_add(name="Basis", from_mix=False)
    for name, p in shapes.items():
        key = obj.shape_key_add(name=name, from_mix=False)
        key.data.foreach_set("co", np.asarray(p, dtype=np.float32).ravel())
        key.value = 0.0


# ---------------------------------------------------------------- putting an animal together


def skeleton() -> bpy.types.Object:
    data = bpy.data.armatures.new("Keeper")
    rig = link(bpy.data.objects.new("Keeper", data))
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for name, (parent, head, tail) in BONES.items():
        bone = data.edit_bones.new(name)
        bone.head, bone.tail = head, tail
        bone.parent = data.edit_bones[parent] if parent else None
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def bind(obj, rig, names, weights) -> None:
    for k, name in enumerate(names):
        group = obj.vertex_groups.new(name=name)
        for i in np.nonzero(weights[:, k])[0]:
            group.add([int(i)], float(weights[i, k]), "REPLACE")
    modifier = obj.modifiers.new("Keeper", "ARMATURE")
    modifier.object = rig
    obj.parent = rig


HEAD_SCALE, HEAD_BASE = 1.16, Vector((0, 0, 0.87))
ON_HEAD = {
    "head",
    "eyeL",
    "eyeR",
    "lidUL",
    "lidUR",
    "lidDL",
    "lidDR",
    "browL",
    "browR",
    "earL",
    "earR",
}


def enlarge_head(rig, body, pieces, mouth) -> None:
    """A larger head reads better at small sizes. Everything that belongs to it grows around the neck."""
    base = np.array(HEAD_BASE)

    def grown(p, w):
        return p + (base + (p - base) * HEAD_SCALE - p) * w[:, None]

    def apply(obj, w):
        keys = obj.data.shape_keys.key_blocks if obj.data.shape_keys else [None]
        for key in keys:
            points = key.data if key else obj.data.vertices
            p = np.empty(len(points) * 3, dtype=np.float32)
            points.foreach_get("co", p)
            p = grown(p.reshape(-1, 3).astype(float), w).astype(np.float32)
            points.foreach_set("co", p.ravel())
            if key and key == obj.data.shape_keys.reference_key:
                obj.data.vertices.foreach_set("co", p.ravel())
        obj.data.update()

    z = np.clip((vertices(body)[:, 2] - 0.85) / 0.12, 0, 1)
    apply(body, z * z * (3 - 2 * z))
    apply(mouth, np.ones(len(mouth.data.vertices)))
    heads = {g.index for g in pieces.vertex_groups if g.name in ON_HEAD}
    apply(
        pieces,
        np.array(
            [1.0 if any(g.group in heads for g in v.groups) else 0.0 for v in pieces.data.vertices]
        ),
    )
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for bone in rig.data.edit_bones:
        if bone.name in ON_HEAD:
            for end in ("tail",) if bone.name == "head" else ("head", "tail"):
                setattr(bone, end, HEAD_BASE + (getattr(bone, end) - HEAD_BASE) * HEAD_SCALE)
    bpy.ops.object.mode_set(mode="OBJECT")


def character(kind: str, detail: float = 0.0155, target: int = 8600) -> dict:
    m = materials()
    shape = sculpture(kind)
    body = build("Body", shape, detail=detail, target=target, mat=m["fur"], mirror=True)
    snap(body, shape, 0.0125)
    bits = face_bits(kind, shape, m)
    mouth = beak(kind, m) if kind in ("parrot", "owl") else animal_mouth(kind, m)
    scarf = [o for group in (bits["neck"], bits["scarf"]) for o in group]
    shade = occlusion(
        [body],
        blockers=[o for o in scarf if "Star" not in o.name],
        strength=0.62,
        distance=0.34,
        rays=44,
        ground=True,
        tint=(0.5, 0.3, 0.3),
    )[body]
    colour_corners(body, shape, shade)
    base = vertices(body)
    add_shapes(
        body,
        {
            "jaw": onto(sculpture(kind, jaw=1.0), base, steps=3),
            "smile": onto(sculpture(kind, smile=1.0), base, steps=3),
            "frown": onto(sculpture(kind, smile=-0.8), base, steps=3),
        },
    )
    rig = skeleton()
    bind(body, rig, *bone_weights(shape, base))
    joined = []
    for bone, objects in bits.items():
        for o in objects:
            group = o.vertex_groups.new(name=bone)
            group.add(list(range(len(o.data.vertices))), 1.0, "REPLACE")
            joined.append(o)
    pieces = join("Bits", joined)
    modifier = pieces.modifiers.new("Keeper", "ARMATURE")
    modifier.object = rig
    pieces.parent = rig
    bind(mouth, rig, ["head"], np.ones((len(mouth.data.vertices), 1)))
    enlarge_head(rig, body, pieces, mouth)
    return {"rig": rig, "body": body, "bits": pieces, "mouth": mouth}


__all__ = ["BONES", "LOOKS", "SOUNDS", "SPECIES", "character", "lathe", "sharpen"]
