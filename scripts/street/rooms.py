"""What one sees through a lit window at night: eight small rooms, a chemist's shelves, a tea stall.

Runs inside Blender and renders each room with Cycles, looking straight through a window of 1.25 m.
The pictures go to ``assets/textures/rooms`` and are joined with the signs by ``pictures.py``.

    blender --background --factory-startup --python scripts/street/rooms.py
"""

from __future__ import annotations

import math
import random
import sys
from pathlib import Path

import bpy

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "assets" / "textures" / "rooms"


def lin(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


def material(name, colour, rough=0.6, metal=0.0, emit=0.0, see=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*colour, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*colour, 1)
        b.inputs["Emission Strength"].default_value = emit
    if see:  # cloth with light behind it
        t = m.node_tree
        d, tr, mixer = (
            t.nodes.new("ShaderNodeBsdfDiffuse"),
            t.nodes.new("ShaderNodeBsdfTranslucent"),
            t.nodes.new("ShaderNodeMixShader"),
        )
        d.inputs[0].default_value = tr.inputs[0].default_value = (*colour, 1)
        mixer.inputs[0].default_value = see
        t.links.new(d.outputs[0], mixer.inputs[1])
        t.links.new(tr.outputs[0], mixer.inputs[2])
        t.links.new(mixer.outputs[0], t.nodes["Material Output"].inputs[0])
    return m


def box(lo, hi, mat):
    x0, y0, z0 = lo
    x1, y1, z1 = hi
    v = [(x, y, z) for z in (z0, z1) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
    f = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    me = bpy.data.meshes.new("box")
    me.from_pydata(v, [], f)
    me.materials.append(mat)
    o = bpy.data.objects.new("box", me)
    bpy.context.scene.collection.objects.link(o)
    return o


def turned(profile, at, mat, sides=20):
    v, f = [], []
    for r, z in profile:
        v += [
            (
                at[0] + r * math.cos(2 * math.pi * k / sides),
                at[1] + r * math.sin(2 * math.pi * k / sides),
                at[2] + z,
            )
            for k in range(sides)
        ]
    for i in range(len(profile) - 1):
        for k in range(sides):
            n = (k + 1) % sides
            f.append((i * sides + k, i * sides + n, (i + 1) * sides + n, (i + 1) * sides + k))
    me = bpy.data.meshes.new("turned")
    me.from_pydata(v, [], f)
    me.materials.append(mat)
    me.shade_smooth()
    o = bpy.data.objects.new("turned", me)
    bpy.context.scene.collection.objects.link(o)
    return o


def curtain(x0, x1, y, z0, z1, mat, folds, seed):
    rnd = random.Random(seed)
    nx, nz = 120, 16
    a = [rnd.uniform(0.7, 1.3) for _ in range(12)]
    v, f = [], []
    for j in range(nz + 1):
        t = j / nz
        for i in range(nx + 1):
            s = i / nx
            phase = s * folds * 2 * math.pi
            k = a[int(s * 11.99)]
            depth = (0.035 + 0.02 * t) * math.sin(phase) * k + 0.008 * math.sin(phase * 2.7 + 1)
            v.append(
                (x0 + (x1 - x0) * s + 0.012 * math.cos(phase) * k, y + depth, z1 + (z0 - z1) * t)
            )
    for j in range(nz):
        for i in range(nx):
            p = j * (nx + 1) + i
            f.append((p, p + 1, p + nx + 2, p + nx + 1))
    me = bpy.data.meshes.new("curtain")
    me.from_pydata(v, [], f)
    me.materials.append(mat)
    me.shade_smooth()
    o = bpy.data.objects.new("curtain", me)
    bpy.context.scene.collection.objects.link(o)


def light(kind, at, colour, power, size=0.1, size_y=None, look=None):
    d = bpy.data.lights.new("light", kind)
    d.color, d.energy = colour, power
    if kind == "AREA":
        d.shape = "RECTANGLE"
        d.size, d.size_y = size, size_y or size
    else:
        d.shadow_soft_size = size
    o = bpy.data.objects.new("light", d)
    o.location = at
    if look:
        o.rotation_euler = look
    bpy.context.scene.collection.objects.link(o)


def start():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    s.cycles.device = "GPU"
    s.cycles.samples = 160
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 10
    s.render.resolution_x = s.render.resolution_y = 512
    s.render.image_settings.file_format = "PNG"
    s.view_settings.view_transform = "AgX"
    w = bpy.data.worlds.new("dark")
    s.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.002, 0.003, 0.006, 1)
    return s


def camera(size, centre_z, below=0.0, away=6.0):
    """Looks straight in; ``below`` metres lower than the window, still framing it exactly."""
    c = bpy.data.cameras.new("cam")
    c.sensor_width = 36
    c.lens = 36 * away / size
    c.shift_y = below / size
    o = bpy.data.objects.new("cam", c)
    o.location = (0, -away, centre_z - below)
    o.rotation_euler = (math.pi / 2, 0, 0)
    bpy.context.scene.collection.objects.link(o)
    bpy.context.scene.camera = o


ROOMS = [  # wall, light, curtain, how far open, seen from below, what is inside
    dict(wall="#d8c9a4", lamp="bulb", cloth="#b5542f", open=0.45, below=0.0, things="shelf"),
    dict(wall="#a9c3b0", lamp="tube", cloth="#d9d2bd", open=0.30, below=2.6, things="fan"),
    dict(wall="#d9b9a2", lamp="bulb", cloth="#d8b45c", open=0.0, below=0.0, things="none"),
    dict(wall="#e2dccb", lamp="tube", cloth="#55708c", open=0.62, below=2.6, things="fan"),
    dict(wall="#cdb98f", lamp="bulb", cloth="#7d2f38", open=0.22, below=2.6, things="pictures"),
    dict(wall="#b7c6d2", lamp="tv", cloth="#8d9a94", open=0.5, below=0.0, things="tv"),
    dict(wall="#e6d7b8", lamp="bulb", cloth="#efe3c8", open=0.0, below=2.6, things="none"),
    dict(wall="#d5c3a0", lamp="tube", cloth="#6d8f62", open=0.7, below=0.0, things="kitchen"),
]


def room(i, spec):
    s = start()
    rnd = random.Random(40 + i)
    wall = material("wall", lin(spec["wall"]), 0.8)
    white = material("white", (0.75, 0.74, 0.70), 0.7)
    wood = material("wood", (0.16, 0.075, 0.032), 0.45)
    dark = material("dark", (0.02, 0.02, 0.022), 0.4)
    steel = material("steel", (0.72, 0.72, 0.72), 0.22, 1.0)
    z0, z1, d = -1.55, 1.35, 3.1  # the window centre is at z = 0
    box((-1.9, d, z0), (1.9, d + 0.1, z1), wall)
    box((-2.0, 0.1, z0), (-1.9, d, z1), wall)
    box((1.9, 0.1, z0), (2.0, d, z1), wall)
    box((-2, 0.1, z1), (2, d + 0.1, z1 + 0.1), white)
    box((-2, 0.1, z0 - 0.1), (2, d + 0.1, z0), material("floor", (0.32, 0.25, 0.19), 0.35))
    for x0, x1, a, b in (
        (-2, -0.64, z0, z1),
        (0.64, 2, z0, z1),
        (-0.64, 0.64, 0.64, z1),
        (-0.64, 0.64, z0, -0.64),
    ):
        box((x0, 0.0, a), (x1, 0.12, b), wall)
    things = spec["things"]
    if things in ("shelf", "kitchen"):
        for z in (0.55, 0.12, -0.32):
            box((-1.1, d - 0.28, z), (1.0, d, z + 0.035), wood)
            x = -1.05
            while x < 0.9:
                w, h = rnd.uniform(0.03, 0.17), rnd.uniform(0.14, 0.33)
                colour = lin(
                    rnd.choice(
                        [
                            "#8a2f2a",
                            "#2f4f6d",
                            "#c9a14a",
                            "#3f6a4a",
                            "#d8d2c4",
                            "#5b3f63",
                            "#a85a32",
                        ]
                    )
                )
                if things == "kitchen" and rnd.random() < 0.75:
                    turned(
                        [
                            (0.001, 0),
                            (w / 2 + 0.03, 0),
                            (w / 2 + 0.03, h * 0.7),
                            (w / 2, h * 0.75),
                            (0.001, h * 0.8),
                        ],
                        (x + w / 2 + 0.03, d - 0.14, z + 0.035),
                        steel,
                    )
                    w += 0.07
                else:
                    box(
                        (x, d - 0.24, z + 0.035),
                        (x + w, d - 0.05, z + 0.035 + h),
                        material("b", colour, 0.5),
                    )
                x += w + rnd.uniform(0.005, 0.06)
    if things in ("pictures", "tv", "fan"):
        for x, z, w, h in (
            (-0.75, 0.35, 0.42, 0.55),
            (-0.12, 0.42, 0.36, 0.45),
            (0.55, 0.30, 0.5, 0.62),
        ):
            box((x, d - 0.03, z - h / 2), (x + w, d, z + h / 2), wood)
            box(
                (x + 0.03, d - 0.035, z - h / 2 + 0.03),
                (x + w - 0.03, d - 0.03, z + h / 2 - 0.03),
                material("p", lin(rnd.choice(["#c69a56", "#6b87a0", "#a85745", "#dfd6c0"])), 0.4),
            )
    if things in ("tv", "pictures"):
        box((0.75, 1.6, z0), (1.85, 2.9, z0 + 2.05), wood)
    if things == "tv":
        box((-0.7, d - 0.12, -0.62), (0.35, d - 0.07, -0.02), dark)
        box(
            (-0.67, d - 0.125, -0.59),
            (0.32, d - 0.12, -0.05),
            material("screen", (0.10, 0.28, 0.62), emit=3),
        )
    if things == "fan" or spec["below"]:
        turned(
            [(0.001, 0), (0.10, 0.01), (0.12, 0.07), (0.05, 0.12), (0.015, 0.13), (0.015, 0.36)],
            (0.1, 1.5, z1 - 0.36),
            white,
        )
        for k in range(3):
            o = box((0.1, -0.065, -0.005), (0.62, 0.065, 0.005), white)
            o.location = (0.1, 1.5, z1 - 0.30)
            o.rotation_euler = (0.12, 0, 0.5 + k * 2 * math.pi / 3)
    if spec["lamp"] == "bulb":
        light("POINT", (0.35, 1.7, z1 - 0.42), (1.0, 0.62, 0.30), 62, 0.06)
        turned(
            [(0.001, -0.06), (0.05, -0.03), (0.06, 0.01), (0.03, 0.07), (0.001, 0.08)],
            (0.35, 1.7, z1 - 0.42),
            material("bulb", (1, 0.72, 0.4), emit=30),
        )
    elif spec["lamp"] == "tube":
        light("AREA", (0.0, d - 0.12, z1 - 0.32), (0.86, 0.95, 1.0), 50, 1.2, 0.05, (-0.7, 0, 0))
        box(
            (-0.6, d - 0.08, z1 - 0.34),
            (0.6, d - 0.04, z1 - 0.30),
            material("tube", (0.88, 0.96, 1), emit=16),
        )
    else:
        light(
            "AREA", (-0.17, d - 0.14, -0.32), (0.35, 0.58, 1.0), 26, 1.0, 0.55, (-math.pi / 2, 0, 0)
        )
        light("POINT", (1.4, 0.7, 0.9), (1.0, 0.6, 0.3), 6, 0.1)
    cloth = material("cloth", lin(spec["cloth"]), see=0.55)
    o = spec["open"]
    if o < 0.02:
        curtain(-0.72, 0.72, 0.22, -0.8, 0.74, cloth, 13, i)
    else:
        half = 0.72 * (1 - o)
        curtain(-0.72, -0.72 + half, 0.22, -0.8, 0.74, cloth, 7, i)
        curtain(0.72 - half * 0.85, 0.72, 0.22, -0.8, 0.74, cloth, 6, i + 50)
    box((-0.75, 0.205, 0.735), (0.75, 0.235, 0.755), steel)
    camera(1.25, 0.0, spec["below"])
    s.view_settings.exposure = {"bulb": 2.1, "tube": -0.3, "tv": 1.0}[spec["lamp"]]
    s.render.filepath = str(OUT / f"room{i}.png")
    bpy.ops.render.render(write_still=True)


def shelves(kind):
    """The back wall of a shop, 2.6 m wide and as high."""
    s = start()
    rnd = random.Random(7 if kind == "chemist" else 8)
    d = 0.4
    back = material("back", (0.62, 0.64, 0.62) if kind == "chemist" else (0.20, 0.33, 0.36), 0.7)
    board = material("board", (0.55, 0.56, 0.55) if kind == "chemist" else (0.17, 0.08, 0.035), 0.5)
    box((-1.4, d, -1.4), (1.4, d + 0.05, 1.4), back)
    rows = 8 if kind == "chemist" else 5
    pitch = 2.6 / rows
    for r in range(rows):
        z = -1.3 + r * pitch
        box((-1.4, 0.05, z), (1.4, d, z + 0.02), board)
        x = -1.28
        while x < 1.22:
            if kind == "chemist":
                w, h = rnd.uniform(0.045, 0.13), rnd.uniform(0.08, pitch - 0.08)
                c = lin(
                    rnd.choice(
                        [
                            "#e8e6df",
                            "#e8e6df",
                            "#e4e9ee",
                            "#c94b3c",
                            "#2f6fa8",
                            "#e0b13a",
                            "#3f8f6b",
                            "#8f4f9a",
                            "#e58a3c",
                            "#7fb6cf",
                        ]
                    )
                )
                n = rnd.randint(1, 5)
                for k in range(n):
                    box(
                        (x, 0.12, z + 0.02), (x + w, d - 0.05, z + 0.02 + h), material("b", c, 0.35)
                    )
                    box(
                        (x + 0.006, 0.119, z + 0.02 + h * 0.52),
                        (x + w - 0.006, 0.12, z + 0.02 + h * 0.74),
                        material(
                            "l",
                            lin(
                                rnd.choice(["#c23b2e", "#24598f", "#2b7a55", "#e8e6df", "#333333"])
                            ),
                            0.4,
                        ),
                    )
                    x += w + 0.003
                x += rnd.uniform(0.0, 0.05)
            else:
                rad, h = rnd.uniform(0.07, 0.10), rnd.uniform(0.22, 0.32)
                c = lin(
                    rnd.choice(["#b06a2c", "#d9a24a", "#7a3b1d", "#c4b08a", "#a83a2a", "#5d7a3a"])
                )
                turned(
                    [
                        (0.001, 0),
                        (rad, 0),
                        (rad, h * 0.78),
                        (rad * 0.8, h * 0.88),
                        (rad * 0.8, h * 0.9),
                        (0.001, h * 0.9),
                    ],
                    (x + rad, 0.22, z + 0.02),
                    material("jar", c, 0.12),
                )
                turned(
                    [(rad * 0.86, h * 0.88), (rad * 0.86, h), (0.001, h)],
                    (x + rad, 0.22, z + 0.02),
                    material(
                        "lid", lin(rnd.choice(["#c23b2e", "#2b5fa0", "#e0c04a", "#d8d6cf"])), 0.35
                    ),
                )
                x += rad * 2 + rnd.uniform(0.01, 0.05)
    if kind == "chemist":
        light("AREA", (0, -0.9, 1.6), (0.93, 0.98, 1.0), 95, 2.4, 0.2, (0.75, 0, 0))
        light("AREA", (0, -1.4, -0.6), (0.93, 0.98, 1.0), 35, 2.4, 1.2, (math.pi / 2, 0, 0))
    else:
        light("POINT", (-0.3, -0.75, 0.95), (1.0, 0.66, 0.33), 85, 0.05)
    camera(2.6, 0.0, away=7)
    s.view_settings.exposure = -0.5 if kind == "chemist" else 0
    s.render.filepath = str(OUT / f"{kind}.png")
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    wanted = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    for i, spec in enumerate(ROOMS):
        if not wanted or str(i) in wanted:
            room(i, spec)
    for kind in ("chemist", "stall"):
        if not wanted or kind in wanted:
            shelves(kind)
