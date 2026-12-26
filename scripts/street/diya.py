"""A small clay oil lamp (diya) for the wall of the contacts: one burns for everyone who said yes.

    blender -b --factory-startup -P scripts/street/diya.py

Makes the shape, bakes how much sky reaches every corner with Cycles, saves the editable file to
``assets/blender/environments/diya.blend`` and exports ``assets/exports/street/diya.glb``. The flame is
not part of it: the website draws that (web/src/three/diyas.js). x points to the spout, metres.
"""

from __future__ import annotations

import math
from pathlib import Path

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
BLEND = ROOT / "assets" / "blender" / "environments" / "diya.blend"
OUT = ROOT / "assets" / "exports" / "street" / "diya.glb"
AROUND = 40
LONG, WIDE, HIGH = 0.066, 0.052, 0.036  # half length, half width, height of the rim
# how far out (share of the rim) and how high (share of HIGH) the clay is: from under the foot over the rim into the bowl
OUTSIDE = [(0.0, 0.0), (0.34, 0.0), (0.42, 0.03), (0.60, 0.24), (0.80, 0.55), (0.94, 0.84), (1.0, 0.97)]
RIM = [(0.985, 1.03), (0.945, 1.04), (0.905, 1.0)]
INSIDE = [(0.84, 0.80), (0.70, 0.54), (0.50, 0.33), (0.26, 0.24), (0.0, 0.22)]
OIL = 0.62  # of HIGH


def rim(a):
    """The outline from above: round, drawn out and pinched to a spout at a = 0."""
    a = math.atan2(math.sin(a), math.cos(a))
    spout = math.exp(-((a / 0.42) ** 2))
    pinch = math.exp(-(((abs(a) - 0.72) / 0.34) ** 2))
    r = WIDE * (1 + 0.42 * spout - 0.10 * pinch) + 0.0012 * math.sin(3 * a + 1.1)
    return r * math.cos(a), r * math.sin(a), 0.16 * spout  # the lip of the spout stands a little higher


def shape():
    points, colours, faces = [], [], []
    clay = np.array([0.40, 0.155, 0.075])
    rows = OUTSIDE[1:] + RIM + INSIDE[:-1]
    for k, (out, up) in enumerate(rows):
        for i in range(AROUND):
            a = 2 * math.pi * i / AROUND
            x, y, lift = rim(a)
            # hand made: nothing is quite round, and the foot stays a circle
            keep = min(1.0, max(0.0, (out - 0.4) / 0.35)) if up < 0.9 else 1.0
            r0 = WIDE * out
            x, y = keep * x * out + (1 - keep) * r0 * math.cos(a), keep * y * out + (1 - keep) * r0 * math.sin(a)
            z = HIGH * (up + lift * max(0.0, up - 0.2)) + 0.0006 * math.sin(5 * a + k)
            points.append((x, y, z))
            soot = math.exp(-((math.atan2(math.sin(a), math.cos(a)) / 0.5) ** 2)) * (0.75 if 6 <= k <= 9 else 0.25)
            tone = 1.0 + 0.10 * math.sin(4.3 * a + 2.1 * k) + 0.06 * math.sin(11.0 * a - k)
            colours.append(clay * tone * (1 - soot) + np.array([0.02, 0.016, 0.013]) * soot)
    for k in range(len(rows) - 1):
        for i in range(AROUND):
            a, b = k * AROUND + i, k * AROUND + (i + 1) % AROUND
            faces.append((a, b, b + AROUND, a + AROUND))
    for row, z, flip in ((0, 0.0, True), (len(rows) - 1, HIGH * 0.22, False)):  # under the foot and the bottom of the bowl
        middle = len(points)
        points.append((0.0, 0.0, z))
        colours.append(clay)
        for i in range(AROUND):
            a, b = row * AROUND + i, row * AROUND + (i + 1) % AROUND
            faces.append((b, a, middle) if flip else (a, b, middle))
    return points, faces, colours


def oil():
    """The oil in the bowl, up to the edge of the clay."""
    points, faces = [(0.0, 0.0, HIGH * OIL)], []
    out = 0.775
    for i in range(AROUND):
        x, y, _ = rim(2 * math.pi * i / AROUND)
        points.append((x * out, y * out, HIGH * OIL))
    for i in range(AROUND):
        faces.append((0, 1 + i, 1 + (i + 1) % AROUND))
    return points, faces, [(0.13, 0.055, 0.008)] * len(points)


def wick():
    """Twisted cotton from the oil over the lip, black where it burns."""
    path = [(0.012, 0.004, HIGH * 0.60), (0.034, 0.001, HIGH * 0.70), (0.056, 0.0, HIGH * 1.07), (0.0665, 0.0, HIGH * 1.22), (0.0705, 0.0, HIGH * 1.36)]
    points, faces, colours = [], [], []
    sides = 6
    for k, (x, y, z) in enumerate(path):
        r = (0.0026, 0.0028, 0.0026, 0.0022, 0.0012)[k]
        nxt, before = path[min(k + 1, len(path) - 1)], path[max(k - 1, 0)]
        way = np.array(nxt) - np.array(before)
        way = way / np.linalg.norm(way)
        side = np.array([0.0, 1.0, 0.0])
        up = np.cross(way, side)
        for i in range(sides):
            a = 2 * math.pi * i / sides + 0.7 * k
            points.append(tuple(np.array([x, y, z]) + r * (math.cos(a) * side + math.sin(a) * up)))
            colours.append((0.55, 0.42, 0.24) if k < 2 else (0.20, 0.13, 0.07) if k == 2 else (0.012, 0.010, 0.009))
    for k in range(len(path) - 1):
        for i in range(sides):
            a, b = k * sides + i, k * sides + (i + 1) % sides
            faces.append((a, a + sides, b + sides, b))
    faces.append(tuple((len(path) - 1) * sides + i for i in reversed(range(sides))))
    return points, faces, colours


def add(name, points, faces, colours):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    layer = mesh.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
    layer.data.foreach_set("color", np.column_stack([np.array(colours, float), np.ones(len(points))]).ravel())
    mesh.shade_smooth()
    thing = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(thing)
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    node = material.node_tree.nodes
    colour = node.new("ShaderNodeVertexColor")
    colour.layer_name = "Color"
    shader = node["Principled BSDF"]
    shader.inputs["Roughness"].default_value = 0.08 if name == "Oil" else 0.85
    material.node_tree.links.new(colour.outputs["Color"], shader.inputs["Base Color"])
    mesh.materials.append(material)
    return thing


def bake(things):
    """How much sky reaches each corner, into a second colour layer, then into the alpha of the first."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 256
    scene.render.bake.target = "VERTEX_COLORS"
    bpy.ops.mesh.primitive_plane_add(size=2.0, location=(0, 0, -0.0004))
    ground = bpy.context.object
    for thing in things:
        light = thing.data.color_attributes.new("Sky", "FLOAT_COLOR", "POINT")
        thing.data.color_attributes.active_color = light
        bpy.ops.object.select_all(action="DESELECT")
        thing.select_set(True)
        bpy.context.view_layer.objects.active = thing
        bpy.ops.object.bake(type="AO")
        n = len(thing.data.vertices)
        sky, colour = np.zeros(n * 4), np.zeros(n * 4)
        thing.data.color_attributes["Sky"].data.foreach_get("color", sky)
        thing.data.color_attributes["Color"].data.foreach_get("color", colour)
        colour[3::4] = np.clip(sky[0::4], 0.02, 1.0)
        thing.data.color_attributes["Color"].data.foreach_set("color", colour)
        thing.data.color_attributes.remove(thing.data.color_attributes["Sky"])
        thing.data.color_attributes.active_color = thing.data.color_attributes["Color"]
        thing.data.color_attributes.render_color_index = 0
    bpy.data.objects.remove(ground)


def main():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    things = [add("Clay", *shape()), add("Oil", *oil()), add("Wick", *wick())]
    bake(things)
    BLEND.parent.mkdir(parents=True, exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(OUT), export_format="GLB", export_yup=True, export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_normals=True, export_texcoords=False, export_materials="EXPORT", export_animations=False)
    print("diya", {t.name: len(t.data.polygons) for t in things}, OUT.stat().st_size)


main()
