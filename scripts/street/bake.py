"""Calculates the light of the street once, in Cycles, for the browser to use live.

Each kind of light is kept apart, so that the page can turn it up and down by itself: the sky, the
even lamps, the odd lamps, the windows and shops (in colour) and the sun of the afternoon (in colour).
Walls and ground get their light on one picture; small and round things get it in every corner of the
mesh, measured just inside each face; leaves get it from both sides.

    blender --background --factory-startup --python scripts/street/bake.py -- [quick]

Writes ``assets/exports/street/street.npz``; ``pack.py`` makes the small files of the website from it.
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

import scene  # noqa: E402
import street  # noqa: E402
from kit import INDEX, SURFACES, Part, pack  # noqa: E402
from mathutils import Vector  # noqa: E402

OUT = HERE.parents[1] / "assets" / "exports" / "street"
SIZE = 2048
SUN = (
    -0.52,
    -0.46,
    0.60,
)  # where the afternoon sun stands: behind the walker, over the left houses
CAMERA = ((-4.8, -13.0, 0.12), (4.8, 68.0, 3.6))  # the space a camera may use
RAYS = ("diffuse", "glossy", "transmission", "volume_scatter", "shadow")
LAMP_HEAD = 50.0  # a shining face brighter than this is the head of a street lamp


def arrays(part: Part):
    """The faces of a part as flat arrays."""
    sizes = np.array([len(f[0]) for f in part.faces])
    return {
        "points": np.concatenate(part.verts),
        "sizes": sizes,
        "ids": np.concatenate([f[0] for f in part.faces]).astype(np.int64),
        "surface": np.array([f[1] for f in part.faces]),
        "tint": np.array([f[2][:3] for f in part.faces]),
        "uv": np.concatenate([np.asarray(f[3], float) for f in part.faces]),
        "chart": np.array([f[4] for f in part.faces]),
        "smooth": np.array([f[6] for f in part.faces]),
    }


def light_uv(part: Part, a, size, weight=None):
    """Where every corner lies on the light picture (0 to 1), or -1; and the box of every chart."""
    used = np.unique(a["chart"][a["chart"] >= 0])
    if weight is not None:
        used = used[weight[used] > 0]
    charts = [
        part.charts[i] if weight is None else (*part.charts[i][:2], part.charts[i][2] * weight[i])
        for i in used
    ]
    boxes, texels = pack(charts, size)
    place = {int(c): (b, part.charts[c]) for c, b in zip(used, boxes, strict=True)}
    out = np.full((len(a["ids"]), 2), -1.0)
    end = np.cumsum(a["sizes"])
    for f, (e, n) in enumerate(zip(end, a["sizes"], strict=True)):
        c = int(a["chart"][f])
        if c not in place:
            continue
        (x, y, w, h, turned), (cw, ch, _) = place[c]
        q = np.asarray(part.faces[f][5], float) / (cw, ch)
        if turned:
            q = q[:, ::-1]
        out[e - n : e] = (np.array([x, y]) + q * (w, h)) / size
    return out, texels, {c: b for c, (b, _) in place.items()}


def decals(a):
    """Faces that lie on the ground like paint: patches, marks on the road, the kolam."""
    first = np.concatenate([[0], np.cumsum(a["sizes"])[:-1]])
    p = a["points"][a["ids"]]
    centre = np.add.reduceat(p, first) / a["sizes"][:, None]
    n = np.cross(p[first + 1] - p[first], p[first + 2] - p[first])
    n /= np.linalg.norm(n, axis=1)[:, None] + 1e-12
    x, y = np.abs(centre[:, 0]), centre[:, 1]
    road = street.crown(np.minimum(x, street.ROAD)) + np.array([street.hump(v) for v in y])
    ramp = 0.05 + (x - street.KERB) / (street.WALL - street.KERB) * 0.13
    over = np.where(x < street.ROAD, centre[:, 2] - road, centre[:, 2] - ramp)
    near = (x < street.WALL) & (y < street.END) & (over > 0.0015) & (over < 0.012)
    return near & (np.abs(n[:, 2]) > 0.97) & (a["surface"] != INDEX["leaf"])


def plain(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.8, 0.8, 0.8, 1)
    b.inputs["Roughness"].default_value = 1
    b.inputs["Specular IOR Level"].default_value = 0
    return m


def flip(a, whole, faces):
    """Turns faces round that only show their back."""
    end = np.cumsum(a["sizes"])
    for f in faces:
        at = slice(end[f] - a["sizes"][f], end[f])
        a["ids"][at] = a["ids"][at][::-1].copy()
        a["uv"][at] = a["uv"][at][::-1].copy()
        ids, surface, tint, uv, chart, light, smooth = whole.faces[f]
        whole.faces[f] = (ids[::-1], surface, tint, uv[::-1], chart, light, smooth)


def probes(a, faces, side=1):
    """A small copy of each face, a little inside its edges and just above it, to measure the light on."""
    end = np.cumsum(a["sizes"])
    pts, polys, count = [], [], 0
    for f in faces:
        ids = a["ids"][end[f] - a["sizes"][f] : end[f]]
        p = a["points"][ids]
        n = (
            np.cross(p[1] - p[0], p[-1] - p[0])
            if len(p) == 3
            else np.cross(p[2] - p[0], p[3] - p[1])
        )
        n /= np.linalg.norm(n) + 1e-12
        c = p.mean(0)
        pts.append(c + (p - c) * 0.78 + n * 0.0025 * side)
        polys.append(tuple(range(count, count + len(p))))
        count += len(p)
    return np.concatenate(pts), polys


def leaf_probes(a, faces):
    """Two tiny faces in the middle of every spray of leaves, looking to both sides."""
    end = np.cumsum(a["sizes"])
    pts, polys = [], []
    for f in faces:
        p = a["points"][a["ids"][end[f] - 4 : end[f]]]
        n = np.cross(p[2] - p[0], p[3] - p[1])
        n /= np.linalg.norm(n) + 1e-12
        c, r, u = p.mean(0), (p[1] - p[0]) * 0.03, (p[3] - p[0]) * 0.03
        for s in (1, -1):
            q = c + n * 0.03 * s
            polys.append(tuple(range(len(pts), len(pts) + 4)))
            pts += (
                [q - r - u, q + r - u, q + r + u, q - r + u]
                if s > 0
                else [q - r + u, q + r + u, q + r - u, q - r - u]
            )
    return np.array(pts), polys


def probe_object(name, pts, polys, mat):
    me = bpy.data.meshes.new(name)
    me.from_pydata(pts.tolist(), [], polys)
    me.materials.append(mat)
    layer = me.color_attributes.new("light", "FLOAT_COLOR", "CORNER")
    me.color_attributes.active_color = layer
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for ray in RAYS:
        setattr(ob, f"visible_{ray}", False)
    return ob


def probe_grid():
    """Tiny cubes along the way: how bright it is there from each side, for whoever walks."""
    xs, ys, zs = np.arange(-4.5, 4.6, 1.5), np.arange(-8.0, 69.0, 1.0), np.array([0.32, 1.0])
    sides = np.array([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], float)
    pts, polys = [], []
    for z in zs:
        for y in ys:
            for x in xs:
                for n in sides:
                    r = np.cross(n, (0, 0, 1) if abs(n[2]) < 0.5 else (0, 1, 0))
                    u = np.cross(n, r) * -1
                    c = np.array([x, y, z]) + n * 0.01
                    polys.append(tuple(range(len(pts), len(pts) + 4)))
                    pts += [
                        c + 0.01 * (i * r + j * u) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))
                    ]
    return np.array(pts), polys, (xs, ys, zs)


def main():
    quick = "quick" in sys.argv
    t0 = time.time()
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    materials = {n: scene.surface_material(n, 0.6) for n in SURFACES}
    for (
        m
    ) in materials.values():  # the light is kept without the small bumps; the page adds them itself
        for node in m.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                for link in list(node.inputs["Normal"].links):
                    m.node_tree.links.remove(link)
    parts, lamp_places = street.build()
    whole = Part()
    for name in ("ground", "houses", "furniture", "green", "far"):
        whole.add(parts[name])
    a = arrays(whole)
    end = np.cumsum(a["sizes"])
    head = (a["surface"] == INDEX["glow"]) & (a["tint"].max(1) >= LAMP_HEAD)
    leaf = a["surface"] == INDEX["leaf"]
    glow = (a["surface"] == INDEX["glow"]) & ~head
    flat = a["chart"] >= 0
    rest = ~flat & ~leaf

    def some(name, mask):
        q = Part()
        q.points(a["points"])
        q.faces = [whole.faces[i] for i in np.flatnonzero(mask)]
        return scene.to_object(name, q, materials)

    thin = decals(a) & ~leaf
    walls = some("walls", flat & ~thin)
    patches = some("patches", flat & thin)
    for ob in (
        patches,
        some("marks", thin & rest & ~glow & ~head),
    ):  # paint on the road throws no shadow
        for ray in RAYS:
            setattr(ob, f"visible_{ray}", False)
    some("small", rest & ~thin & ~glow & ~head)
    some("leaves", leaf)
    shining = some("shining", glow)
    white = plain("white")
    keep = {walls: np.repeat(flat & ~thin, a["sizes"]), patches: np.repeat(flat & thin, a["sizes"])}

    image = bpy.data.images.new("light", SIZE, SIZE, float_buffer=True, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    for m in {*walls.data.materials, *patches.data.materials}:
        node = m.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        for n in m.node_tree.nodes:
            n.select = False
        node.select = True
        m.node_tree.nodes.active = node
    for ob in keep:
        ob.data.uv_layers.active = ob.data.uv_layers.new(name="light")

    def lay_out(uv):
        for ob, mine in keep.items():
            ob.data.uv_layers["light"].data.foreach_set("uv", uv[mine].astype(np.float32).ravel())

    scene.sky("night")
    world = bpy.context.scene.world.node_tree
    back = world.nodes["Background"]
    for link in list(back.inputs[0].links):
        world.links.remove(link)
    back.inputs[0].default_value = (1, 1, 1, 1)
    lamps = scene.lamps(lamp_places, 1000.0, (1, 1, 1))
    sun_data = bpy.data.lights.new("sun", "SUN")
    sun_data.energy, sun_data.angle = math.pi, 0.02
    sun = bpy.data.objects.new("sun", sun_data)
    sun.rotation_euler = Vector(SUN).to_track_quat("Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(sun)

    s = scene.setup()
    s.cycles.use_denoising = False
    s.cycles.sample_clamp_indirect = 3.0
    s.cycles.max_bounces, s.cycles.diffuse_bounces, s.cycles.glossy_bounces = 6, 5, 2
    bake = s.render.bake
    bake.use_pass_color = False
    bake.margin, bake.margin_type = 6, "EXTEND"

    def on_picture(spp):
        s.cycles.samples = spp
        bake.target = "IMAGE_TEXTURES"
        select(walls, patches)
        bpy.ops.object.bake(type="DIFFUSE")
        px = np.empty(SIZE * SIZE * 4, np.float32)
        image.pixels.foreach_get(px)
        return px.reshape(SIZE, SIZE, 4)[..., :3]

    def on_corners(ob, spp):
        s.cycles.samples = spp
        bake.target = "VERTEX_COLORS"
        select(ob)
        bpy.ops.object.bake(type="DIFFUSE")
        data = ob.data.color_attributes["light"].data
        v = np.empty(len(data) * 4, np.float32)
        data.foreach_get("color", v)
        return v.reshape(-1, 4)[:, :3]

    # 1. What can be seen from the way home? A shining box as large as the space the camera may use
    #    lights exactly that, and the nearer the brighter.
    lo, hi = CAMERA
    bpy.ops.mesh.primitive_cube_add(
        size=1, location=[(p + q) / 2 for p, q in zip(lo, hi, strict=True)]
    )
    box = bpy.context.object
    box.scale = [q - p for p, q in zip(lo, hi, strict=True)]
    lit = bpy.data.materials.new("lit")
    lit.use_nodes = True
    tree = lit.node_tree
    e = tree.nodes.new("ShaderNodeEmission")
    tree.links.new(e.outputs[0], tree.nodes["Material Output"].inputs[0])
    box.data.materials.append(lit)
    back.inputs[1].default_value = 0
    shining.hide_render = True
    sun.hide_render = True
    for o in lamps:
        o.hide_render = True
    bake.use_pass_direct, bake.use_pass_indirect = True, False
    luv, _, boxes = light_uv(whole, a, SIZE)
    lay_out(luv)
    seen = on_picture(64).max(2)
    weight = np.zeros(len(whole.charts))
    for c, (x, y, w, h, _) in boxes.items():
        v = np.sort(seen[y : y + h, x : x + w].ravel())
        if v[-1] > 2e-4:
            weight[c] = np.clip((v[-max(1, len(v) // 4) :].mean() / 0.16) ** 0.5, 0.2, 1.5)
    rest_ids = np.flatnonzero(rest)
    sides = []
    for side in (1, -1):
        pts, polys = probes(a, rest_ids, side)
        probe = probe_object("seen", pts, polys if side > 0 else [q[::-1] for q in polys], white)
        v = on_corners(probe, 96).max(1)
        bpy.data.objects.remove(probe)
        sides.append(
            np.maximum.reduceat(v, np.concatenate([[0], np.cumsum(a["sizes"][rest_ids])[:-1]]))
        )
    near = np.maximum(*sides)
    wrong = rest_ids[(sides[0] < 2e-4) & (sides[1] > 2e-3)]
    if len(wrong):
        names, count = np.unique(a["surface"][wrong], return_counts=True)
        print(
            "turned round:",
            {SURFACES[n]: int(c) for n, c in zip(names, count, strict=True)},
            flush=True,
        )
        flip(a, whole, wrong)
    near[sides[0] < 2e-4] = np.where(sides[1] > 2e-3, near, 0)[sides[0] < 2e-4]
    visible = np.zeros(len(a["sizes"]), bool)
    visible[rest_ids] = near > 2e-4
    visible[flat] = weight[a["chart"][flat]] > 0
    visible[leaf] = True
    bpy.data.objects.remove(box)
    tri = a["sizes"] - 2
    print(
        f"{tri.sum():,} triangles, {tri[visible].sum():,} can be seen ({time.time() - t0:.0f} s)",
        flush=True,
    )

    # 2. The light of each kind, on what can be seen
    luv, texels, _ = light_uv(whole, a, SIZE, weight)
    lay_out(luv)
    print(f"light picture: {texels:.1f} points per metre close by", flush=True)
    bake.use_pass_direct = bake.use_pass_indirect = True
    corner_ids = np.flatnonzero(rest & visible & (a["surface"] != INDEX["glow"]))
    leaf_ids = np.flatnonzero(leaf)
    corner = probe_object("corner", *probes(a, corner_ids), white)
    leaves = probe_object("leaf", *leaf_probes(a, leaf_ids), white)
    pts, polys, grid = probe_grid()
    way = probe_object("way", pts, polys, white)
    groups = {
        "sky": {"sky": 1.0, "spp": 600},
        "lamps0": {"lamps": (0, 2, 4), "spp": 400},
        "lamps1": {"lamps": (1, 3), "spp": 400},
        "house": {"house": True, "spp": 1600},
        "sun": {"sun": True, "spp": 300},
    }
    result = {}
    for name, g in groups.items():
        t1 = time.time()
        back.inputs[1].default_value = g.get("sky", 0.0)
        for i, o in enumerate(lamps):
            o.hide_render = i not in g.get("lamps", ())
        shining.hide_render = "house" not in g
        sun.hide_render = "sun" not in g
        spp = 24 if quick else g["spp"]
        result[f"image_{name}"] = on_picture(spp).astype(np.float16)
        for key, ob in (("corner", corner), ("leaf", leaves), ("way", way)):
            result[f"{key}_{name}"] = on_corners(ob, max(16, spp // 2)).astype(np.float16)
        print(
            f"{name}: {time.time() - t1:.1f} s, mean {result[f'image_{name}'].mean():.4f}",
            flush=True,
        )

    np.savez(
        OUT / "street.npz",
        **result,
        **a,
        visible=visible,
        light_uv=luv.astype(np.float32),
        corner_ids=corner_ids,
        leaf_ids=leaf_ids,
        lamps=np.array(lamp_places),
        sun=np.array(SUN),
        way_x=grid[0],
        way_y=grid[1],
        way_z=grid[2],
    )
    print("written in", round(time.time() - t0, 1), "s", flush=True)
    if end[-1] != len(a["ids"]):
        raise RuntimeError("faces were lost on the way to the light pictures")


def select(*some):
    for o in bpy.context.scene.objects:
        o.select_set(o in some)
    bpy.context.view_layer.objects.active = some[0]


if __name__ == "__main__":
    main()
