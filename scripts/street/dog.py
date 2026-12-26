"""Builds the companion in Blender from the fields in ``dogform.py``.

blender --background --factory-startup --python scripts/street/dog.py -- clay [views]
"""

from __future__ import annotations

import math
import sys
import time
from pathlib import Path

import bpy
import numpy as np
import openvdb

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))

import dogform as form  # noqa: E402

PREVIEWS = ROOT / "assets" / "exports" / "previews"


def surface(field, low, high, step, block=24):
    """The surface of a field as (points, faces); only blocks the surface can touch are evaluated."""
    low, high = np.asarray(low, float), np.asarray(high, float)
    n = np.ceil((high - low) / step / block).astype(int)
    size = block * step
    c = [low[i] + (np.arange(n[i]) + 0.5) * size - 0.5 * step for i in range(3)]
    g = np.meshgrid(*c, indexing="ij")
    middle = field([a.astype(np.float32) for a in g])
    take = np.argwhere(np.abs(middle) < size * 0.95)
    grid = openvdb.FloatGrid(3 * step)
    o = np.arange(block) * step
    batch = 64
    for s in range(0, len(take), batch):
        ijk = take[s : s + batch]
        base = low + ijk * size
        pts = [
            (
                base[:, i, None, None, None]
                + [o[:, None, None], o[None, :, None], o[None, None, :]][i][None]
            ).astype(np.float32)
            for i in range(3)
        ]
        pts = [np.broadcast_to(q, (len(ijk), block, block, block)) for q in pts]
        v = np.clip(field(pts), -3 * step, 3 * step).astype(np.float32)
        for k, at in enumerate(ijk):
            grid.copyFromArray(np.ascontiguousarray(v[k]), ijk=tuple(int(x) * block for x in at))
    pts, tris, quads = grid.convertToPolygons(isovalue=0.0, adaptivity=0.0)
    return pts * step + low, [f[::-1] for f in quads.tolist()] + [f[::-1] for f in tris.tolist()]


def to_object(name, pts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(np.asarray(pts).tolist(), [], faces)
    me.validate()
    me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def studio(size=(900, 700), samples=48):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    scene.cycles.device = "GPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.view_settings.view_transform = "AgX"
    world = bpy.data.worlds.new("studio")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.32, 0.36, 0.42, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.8
    scene.world = world
    for at, power, w, colour in (
        ((-1.6, -1.8, 1.9), 60, 1.0, (1, 0.93, 0.82)),
        ((1.9, 0.8, 1.6), 42, 0.7, (0.75, 0.86, 1)),
        ((0.4, -2.2, 0.5), 8, 0.6, (1, 1, 1)),
    ):
        lamp = bpy.data.lights.new("lamp", "AREA")
        lamp.energy, lamp.size, lamp.color = power, w, colour
        ob = bpy.data.objects.new("lamp", lamp)
        ob.location = at
        d = np.array([0, -0.1, 0.4]) - at
        ob.rotation_euler = (
            math.atan2(math.hypot(d[0], d[1]), -d[2]),
            0,
            math.atan2(d[1], d[0]) - math.pi / 2,
        )
        scene.collection.objects.link(ob)
    ground = to_object("ground", [(-4, -4, 0), (4, -4, 0), (4, 4, 0), (-4, 4, 0)], [(0, 1, 2, 3)])
    m = bpy.data.materials.new("ground")
    m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.18, 0.18, 0.18, 1)
    ground.data.materials.append(m)


VIEWS = {  # from, to, lens
    "side": ((2.6, 0.0, 0.52), (0, -0.02, 0.40), 78),
    "front": ((0.0, -2.6, 0.55), (0, 0, 0.42), 84),
    "three": ((1.5, -1.95, 0.85), (0, -0.04, 0.40), 74),
    "back": ((-1.6, 1.9, 0.95), (0, 0.0, 0.38), 74),
    "face": ((0.0, -1.25, 0.665), (0, -0.40, 0.650), 105),
    "face3": ((0.52, -1.08, 0.70), (0, -0.395, 0.652), 105),
    "profile": ((0.92, -0.42, 0.66), (0, -0.395, 0.650), 100),
    "mouth": ((0.34, -0.92, 0.56), (0, -0.43, 0.625), 120),
    "feet": ((0.8, -1.2, 0.35), (0.03, -0.18, 0.09), 100),
}


def shoot(name, view):
    scene = bpy.context.scene
    at, to, lens = VIEWS[view]
    cam = bpy.data.objects.get("cam") or bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    if cam.name not in scene.collection.objects:
        scene.collection.objects.link(cam)
    cam.data.lens, cam.data.clip_start = lens, 0.02
    d = np.array(to) - at
    cam.location = at
    cam.rotation_euler = (
        math.atan2(math.hypot(d[0], d[1]), -d[2]),
        0,
        math.atan2(d[1], d[0]) - math.pi / 2,
    )
    scene.camera = cam
    PREVIEWS.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(PREVIEWS / f"{name}-{view}.png")
    bpy.ops.render.render(write_still=True)


def eyeballs():
    for s in (1, -1):
        bpy.ops.mesh.primitive_uv_sphere_add(
            segments=32,
            ring_count=20,
            radius=form.EYE_R * form.MM,
            location=form.from_head(form.EYE_AT * (s, 1, 1)),
        )
        ob = bpy.context.object
        bpy.ops.object.shade_smooth()
        m = bpy.data.materials.new("eye")
        m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value, b.inputs["Roughness"].default_value = (
            (0.03, 0.014, 0.008, 1),
            0.05,
        )
        ob.data.materials.append(m)


def clay(views, gape=0.0):
    t = time.time()
    body = surface(lambda p: form.dog(p), (-0.16, -0.60, -0.01), (0.16, 0.45, 0.82), 0.0030)
    print("body", len(body[0]), round(time.time() - t, 1), flush=True)
    lo, hi = form.HEAD + (-0.085, -0.185, -0.105), form.HEAD + (0.085, 0.085, 0.145)
    head = surface(lambda p: form.dog(p, gape=gape), lo, hi, 0.0010)
    print("head", len(head[0]), round(time.time() - t, 1), flush=True)
    m = bpy.data.materials.new("clay")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value, b.inputs["Roughness"].default_value = (
        (0.42, 0.30, 0.21, 1),
        0.65,
    )
    pts, faces = np.asarray(body[0]), body[1]
    keep = ~((pts > lo + 0.004).all(1) & (pts < hi - 0.004).all(1))
    faces = [f for f in faces if keep[list(f)].any()]
    for name, (p, f) in {
        "body": (pts, faces),
        "head": head,
        "tongue": surface(lambda p: form.tongue_field(p, gape=gape), lo, hi, 0.0010),
    }.items():
        to_object(name, p, f).data.materials.append(m)
    eyeballs()
    studio()
    for v in views:
        shoot("dog-clay", v)
    print("done", round(time.time() - t, 1), flush=True)


if __name__ == "__main__":
    bpy.ops.wm.read_factory_settings(use_empty=True)
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else ["clay"]
    if args[0] == "clay":
        gape = [float(a[5:]) for a in args if a.startswith("gape=")]
        clay(
            [a for a in args[1:] if "=" not in a]
            or ["side", "front", "three", "face", "face3", "profile"],
            math.radians(gape[0]) if gape else 0.0,
        )
