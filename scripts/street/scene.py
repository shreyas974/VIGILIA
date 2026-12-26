"""The street in Blender: objects, materials, light, and pictures of it from the walker's eyes.

    blender --background --factory-startup --python scripts/street/scene.py -- look [view ...]
    blender --background --factory-startup --python scripts/street/scene.py -- save

``look`` renders the named views (or all) into ``assets/exports/previews``; ``save`` writes the
editable file ``assets/blender/environments/street.blend``.
"""

from __future__ import annotations

import math
import sys
import time
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import street  # noqa: E402
from kit import SURFACES  # noqa: E402

ROOT = HERE.parents[1]
TEXTURES = ROOT / "assets" / "textures"
PREVIEWS = ROOT / "assets" / "exports" / "previews"
BLEND = ROOT / "assets" / "blender" / "environments" / "street.blend"

SIZE = {  # metres covered by one repeat of the texture
    "asphalt": 2.0, "granite": 1.0, "pavers": 2.0, "plaster": 3.0, "concrete": 2.0, "bark": 0.8, "shutter": 1.5,
    "steel_green": 1.5, "steel_black": 1.5, "steel_grey": 1.5, "teak": 1.0, "cloth": 0.4, "soil": 1.0,
}  # fmt: skip
WET = {"asphalt": 1.0, "granite": 0.8, "pavers": 0.8, "concrete": 0.55, "soil": 0.7}


# ------------------------------------------------------------------------------- materials


class Nodes:
    """Short writing for a tree of shader nodes."""

    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.tree = self.mat.node_tree
        self.bsdf = self.tree.nodes["Principled BSDF"]
        self.out = self.tree.nodes["Material Output"]

    def add(self, kind, inputs=None, **props):
        n = self.tree.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        for k, v in (inputs or {}).items():
            self.put(v, n.inputs[k])
        return n

    def put(self, value, socket):
        if hasattr(value, "is_output"):
            self.tree.links.new(value, socket)
        elif isinstance(value, bpy.types.Node):
            self.tree.links.new(value.outputs[0], socket)
        else:
            socket.default_value = value

    def math(self, op, a, b=0.0, c=None):
        n = self.add("ShaderNodeMath", {0: a, 1: b}, operation=op)
        if c is not None:
            self.put(c, n.inputs[2])
        return n.outputs[0]

    def mix(self, a, b, t, blend="MIX"):
        n = self.add("ShaderNodeMix", data_type="RGBA", blend_type=blend)
        self.put(t, n.inputs[0])
        self.put(a, n.inputs[6])
        self.put(b, n.inputs[7])
        return n.outputs[2]

    def image(self, name, uv, colour=True):
        img = bpy.data.images.get(name) or bpy.data.images.load(str(TEXTURES / name))
        img.colorspace_settings.name = "sRGB" if colour else "Non-Color"
        return self.add("ShaderNodeTexImage", {"Vector": uv}, image=img, extension="REPEAT")

    def step(self, x, lo, hi):
        return self.add(
            "ShaderNodeMapRange", {0: x, 1: lo, 2: hi}, interpolation_type="SMOOTHSTEP"
        ).outputs[0]


def surface_material(name: str, wet: float = 0.0) -> bpy.types.Material:
    t = Nodes(name)
    b = t.bsdf
    uv = t.add("ShaderNodeUVMap", uv_map="uv").outputs[0]
    tint = t.add("ShaderNodeAttribute", attribute_name="tint").outputs[0]
    if name in ("glow", "sign", "leaf"):
        pic = t.image("leaf_color.png" if name == "leaf" else "picture_color.png", uv)
        colour = t.mix(pic.outputs[0], tint, 1.0, "MULTIPLY")
        if name == "glow":
            e = t.add("ShaderNodeEmission", {"Color": colour, "Strength": 1.0})
            t.put(e.outputs[0], t.out.inputs[0])
            return t.mat
        if name == "sign":
            t.put(colour, b.inputs["Base Color"])
            t.put(0.35, b.inputs["Roughness"])
            return t.mat
        d = t.add("ShaderNodeBsdfDiffuse", {"Color": colour})
        g = t.add("ShaderNodeBsdfGlossy", {"Color": (1, 1, 1, 1), "Roughness": 0.38})
        s = t.add(
            "ShaderNodeBsdfTranslucent",
            {"Color": t.mix(colour, (1.5, 1.7, 0.5, 1), 1.0, "MULTIPLY")},
        )
        leaf = t.add("ShaderNodeMixShader", {0: 0.35, 1: d.outputs[0], 2: s.outputs[0]})
        leaf = t.add("ShaderNodeMixShader", {0: 0.045, 1: leaf.outputs[0], 2: g.outputs[0]})
        hole = t.add("ShaderNodeBsdfTransparent")
        cut = t.math("GREATER_THAN", pic.outputs[1], 0.42)
        mixed = t.add("ShaderNodeMixShader", {0: cut, 1: hole.outputs[0], 2: leaf.outputs[0]})
        t.put(mixed.outputs[0], t.out.inputs[0])
        return t.mat
    if name in ("paint", "glass", "wire"):
        t.put(tint, b.inputs["Base Color"])
        t.put(0.06 if name == "glass" else 0.38, b.inputs["Roughness"])
        return t.mat
    scaled = t.add("ShaderNodeVectorMath", {0: uv}, operation="SCALE")
    t.put(1 / SIZE[name], scaled.inputs["Scale"])
    v = scaled.outputs[0]
    colour = t.mix(t.image(f"{name}_color.png", v).outputs[0], tint, 1.0, "MULTIPLY")
    orm = t.add("ShaderNodeSeparateColor", {0: t.image(f"{name}_orm.png", v, False).outputs[0]})
    rough = orm.outputs[1]
    normal = t.add(
        "ShaderNodeNormalMap",
        {"Color": t.image(f"{name}_normal.png", v, False).outputs[0]},
        uv_map="uv",
    )
    t.put(1.5 if name == "asphalt" else 1.0, normal.inputs["Strength"])
    colour = t.mix(
        colour, (0, 0, 0, 1), t.math("MULTIPLY", t.math("SUBTRACT", 1.0, orm.outputs[0]), 0.8)
    )
    # dirt and rain marks on walls, moss at their feet
    geo = t.add("ShaderNodeNewGeometry")
    place = geo.outputs[0]
    if name in ("plaster", "concrete", "granite"):
        xyz = t.add("ShaderNodeSeparateXYZ", {0: place})
        up = t.add("ShaderNodeSeparateXYZ", {0: geo.outputs[1]}).outputs[2]
        run = t.add("ShaderNodeVectorMath", {0: place, 1: (1.9, 1.9, 0.16)}, operation="MULTIPLY")
        streak = t.add(
            "ShaderNodeTexNoise",
            {"Vector": run.outputs[0], "Scale": 1.0, "Detail": 6.0, "Roughness": 0.62},
        ).outputs[0]
        blot = t.add(
            "ShaderNodeTexNoise", {"Vector": place, "Scale": 0.55, "Detail": 7.0, "Roughness": 0.6}
        ).outputs[0]
        dirt = t.math("MULTIPLY", t.step(streak, 0.47, 0.72), t.step(blot, 0.36, 0.66))
        foot = t.math("MULTIPLY", t.step(xyz.outputs[2], 0.95, 0.12), t.step(blot, 0.30, 0.62))
        dirt = t.math("MAXIMUM", t.math("MULTIPLY", dirt, 0.72), t.math("MULTIPLY", foot, 0.8))
        dirt = t.math("MULTIPLY", dirt, t.step(up, 0.7, 0.3))
        colour = t.mix(colour, t.mix(colour, (0.30, 0.27, 0.22, 1), 1.0, "MULTIPLY"), dirt)
        moss = t.math(
            "MULTIPLY",
            t.math("MULTIPLY", t.step(xyz.outputs[2], 0.75, 0.1), t.step(blot, 0.52, 0.68)),
            0.7,
        )
        colour = t.mix(
            colour, (0.030, 0.040, 0.014, 1), t.math("MULTIPLY", moss, t.step(up, 0.7, 0.3))
        )
    bump = normal.outputs[0]
    if name in WET and wet:
        up = t.add("ShaderNodeSeparateXYZ", {0: geo.outputs[1]}).outputs[2]
        flat = t.step(up, 0.80, 0.97)
        x = t.add("ShaderNodeSeparateXYZ", {0: place}).outputs[0]
        big = t.add(
            "ShaderNodeTexNoise", {"Vector": place, "Scale": 0.33, "Detail": 3.0, "Roughness": 0.5}
        ).outputs[0]
        fine = t.add(
            "ShaderNodeTexNoise", {"Vector": place, "Scale": 1.7, "Detail": 5.0, "Roughness": 0.6}
        ).outputs[0]
        level = t.math("ADD", t.math("MULTIPLY", big, 0.72), t.math("MULTIPLY", fine, 0.28))
        if name == "asphalt":  # the water stands along the kerbs
            edge = t.math("MULTIPLY", t.step(t.math("ABSOLUTE", x), 1.7, 3.1), 0.085)
            level = t.math("ADD", level, edge)
        pool = t.math(
            "MULTIPLY",
            t.step(
                level, 0.545 if name == "asphalt" else 0.60, 0.585 if name == "asphalt" else 0.64
            ),
            flat,
        )
        damp = t.math("MULTIPLY", flat, WET[name] * wet)
        colour = t.mix(colour, t.mix(colour, (0.42, 0.42, 0.44, 1), 1.0, "MULTIPLY"), damp)
        rough = t.math("MULTIPLY", rough, t.math("SUBTRACT", 1.0, t.math("MULTIPLY", damp, 0.58)))
        rough = t.add("ShaderNodeMix", {0: pool, 2: rough, 3: 0.015}).outputs[0]
        colour = t.mix(colour, t.mix(colour, (0.55, 0.55, 0.56, 1), 1.0, "MULTIPLY"), pool)
        bump = t.add("ShaderNodeMix", data_type="VECTOR")
        t.put(pool, bump.inputs[0])
        t.put(normal.outputs[0], bump.inputs[4])
        t.put(geo.outputs[1], bump.inputs[5])
        bump = bump.outputs[1]
    t.put(colour, b.inputs["Base Color"])
    t.put(rough, b.inputs["Roughness"])
    t.put(bump, b.inputs["Normal"])
    return t.mat


# ------------------------------------------------------------------------------- objects


def to_object(name, part, materials, only=None):
    """One Blender object of a part; ``only`` picks faces by surface number."""
    faces = part.faces if only is None else [f for f in part.faces if f[1] in only]
    if not faces:
        return None
    pts = np.concatenate(part.verts)
    used, back = np.unique(np.concatenate([f[0] for f in faces]), return_inverse=True)
    sizes = np.array([len(f[0]) for f in faces])
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(used))
    me.vertices.foreach_set("co", pts[used].astype(np.float32).ravel())
    me.loops.add(len(back))
    me.loops.foreach_set("vertex_index", back.astype(np.int32))
    me.polygons.add(len(faces))
    me.polygons.foreach_set(
        "loop_start", np.concatenate([[0], np.cumsum(sizes)[:-1]]).astype(np.int32)
    )
    surfaces = np.array([f[1] for f in faces])
    kinds = sorted(set(surfaces.tolist()))
    for k in kinds:
        me.materials.append(materials[SURFACES[k]])
    me.polygons.foreach_set("material_index", np.searchsorted(kinds, surfaces).astype(np.int32))
    me.polygons.foreach_set("use_smooth", np.array([f[6] for f in faces]))
    uv = me.uv_layers.new(name="uv")
    uv.data.foreach_set("uv", np.concatenate([np.asarray(f[3], np.float32) for f in faces]).ravel())
    tint = me.attributes.new("tint", "FLOAT_COLOR", "CORNER")
    colours = np.repeat(np.array([[*f[2][:3], 1.0] for f in faces], np.float32), sizes, 0)
    tint.data.foreach_set("color", colours.ravel())
    me.update(calc_edges=True)
    me.validate()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


# ------------------------------------------------------------------------------- light and camera


def sky(kind="night"):
    w = bpy.data.worlds.new("sky")
    bpy.context.scene.world = w
    w.use_nodes = True
    t = w.node_tree
    bg = t.nodes["Background"]
    geo = t.nodes.new("ShaderNodeTexCoord")
    sep = t.nodes.new("ShaderNodeSeparateXYZ")
    ramp = t.nodes.new("ShaderNodeValToRGB")
    t.links.new(geo.outputs["Generated"], sep.inputs[0])
    t.links.new(sep.outputs[2], ramp.inputs[0])
    t.links.new(ramp.outputs[0], bg.inputs[0])
    stops = {
        "night": [
            (0.0, (0.105, 0.080, 0.078)),
            (0.10, (0.070, 0.070, 0.100)),
            (0.35, (0.028, 0.046, 0.095)),
            (1.0, (0.010, 0.020, 0.052)),
        ],
        "dusk": [
            (0.0, (0.42, 0.26, 0.20)),
            (0.08, (0.30, 0.24, 0.27)),
            (0.3, (0.10, 0.15, 0.28)),
            (1.0, (0.035, 0.070, 0.170)),
        ],
        "day": [(0.0, (0.80, 0.82, 0.86)), (0.3, (0.55, 0.65, 0.82)), (1.0, (0.28, 0.42, 0.72))],
    }[kind]
    el = ramp.color_ramp.elements
    el[0].position, el[0].color = stops[0][0], (*stops[0][1], 1)
    el[1].position, el[1].color = stops[-1][0], (*stops[-1][1], 1)
    for pos, c in stops[1:-1]:
        e = el.new(pos)
        e.color = (*c, 1)
    return w


def lamps(places, power=1100.0, colour=(1.0, 0.76, 0.48)):
    made = []
    for i, (x, y, z) in enumerate(places):
        d = bpy.data.lights.new(f"lamp{i}", "AREA")
        d.shape, d.size, d.size_y = "RECTANGLE", 0.4, 0.2
        d.color, d.energy, d.spread = colour, power, math.radians(158)
        o = bpy.data.objects.new(f"lamp{i}", d)
        o.location = (x, y, z - 0.06)
        o.rotation_euler = (0, math.radians(-12), 0)  # tilted towards the road
        o.visible_camera = False
        bpy.context.scene.collection.objects.link(o)
        made.append(o)
    return made


def camera(at, look, lens=26, name="walker"):
    from mathutils import Vector

    c = bpy.data.objects.get(name)
    if c is None:
        c = bpy.data.objects.new(name, bpy.data.cameras.new(name))
        bpy.context.scene.collection.objects.link(c)
    c.location = at
    c.rotation_euler = (Vector(look) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    c.data.lens = lens
    c.data.clip_end = 600
    bpy.context.scene.camera = c
    return c


VIEWS = {  # name: eye, looked at, lens
    "start": ((-1.5, -3.5, 1.55), (0.35, 20.0, 1.95), 25),
    "chemist": ((-2.2, 8.0, 1.6), (4.6, 17.0, 1.75), 26),
    "tea": ((1.6, 16.6, 1.6), (-4.6, 25.5, 1.5), 28),
    "middle": ((-1.2, 28.0, 1.6), (1.4, 46.0, 1.9), 26),
    "bus": ((-1.8, 29.5, 1.6), (4.6, 36.6, 1.5), 28),
    "home": ((1.8, 55.0, 1.6), (-6.2, 63.2, 1.9), 26),
}


def setup(width=1280, height=720, samples=96):
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    c = s.cycles
    c.device = "GPU"
    c.samples = samples
    c.use_denoising = True
    c.denoiser = "OPENIMAGEDENOISE"
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.transparent_max_bounces = 8, 4, 4, 24
    c.sample_clamp_indirect = 6.0
    c.caustics_reflective = c.caustics_refractive = False
    s.render.resolution_x, s.render.resolution_y = width, height
    s.view_settings.view_transform = "AgX"
    s.view_settings.look = "AgX - Medium High Contrast"
    s.render.use_persistent_data = True
    return s


def make(kind="night", wet=0.0):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    materials = {n: surface_material(n, wet) for n in SURFACES}
    parts, places = street.build()
    for name, part in parts.items():
        to_object(name, part, materials)
    sky(kind)
    return parts, lamps(places)


def main():
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else ["look"]
    t0 = time.time()
    s = None
    kind = next((a[4:] for a in args if a.startswith("sky=")), "night")
    make(kind)
    print("built", round(time.time() - t0, 1), "s")
    if args[0] == "save":
        BLEND.parent.mkdir(parents=True, exist_ok=True)
        camera(*VIEWS["start"])
        bpy.ops.wm.save_as_mainfile(filepath=str(BLEND), compress=True, relative_remap=True)
        return
    quick = "quick" in args
    s = setup(960 if quick else 1600, 540 if quick else 900, 48 if quick else 192)
    s.view_settings.exposure = float(next((a[4:] for a in args if a.startswith("exp=")), "0.6"))
    for name in [a for a in args[1:] if a in VIEWS] or list(VIEWS):
        camera(*VIEWS[name])
        s.render.filepath = str(PREVIEWS / f"street-{kind}-{name}.png")
        t1 = time.time()
        bpy.ops.render.render(write_still=True)
        print("view", name, round(time.time() - t1, 1), "s")


if __name__ == "__main__":
    main()
