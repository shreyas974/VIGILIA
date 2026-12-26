"""Shared pieces for every VIGILIA model: units, palette, materials, baked shading, export, previews.

One Blender unit is one metre. Models are built with Z up and their front towards -Y, which glTF
turns into Y up and the front towards the viewer (+Z). Nothing here needs an image texture: colour
and soft shading are baked into the vertex colour attribute "Color", so the files stay small.

Used by the other scripts in this folder, which run inside Blender:

    blender --background --factory-startup --python scripts/blender/generate_assets.py
"""

from __future__ import annotations

import math
import random
from itertools import pairwise
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[2]
SOURCES = ROOT / "assets" / "blender"  # editable .blend files (committed)
EXPORTS = (
    ROOT / "assets" / "exports" / "models"
)  # raw GLB, before optimize_assets.mjs (not committed)
PREVIEWS = ROOT / "assets" / "exports" / "previews"  # renders to look at (not committed)

# The coast of Karnataka: laterite, limewash, red Mangalore tiles, teak, palms. sRGB.
PALETTE = {
    "evergreen": "#2f5d4a",
    "evergreen_dark": "#1f4236",
    "gold": "#e8b86d",
    "lamp": "#ffd58a",
    "limewash": "#f4ecdc",
    "limewash_shade": "#d9ccb4",
    "laterite": "#a9583c",
    "laterite_dark": "#6f3a2a",
    "tile": "#b9553a",
    "tile_dark": "#8c3b28",
    "sand": "#dcc59d",
    "teak": "#8f6543",
    "teak_dark": "#5a3e2c",
    "rope": "#cdb78f",
    "iron": "#3b474a",
    "brass": "#b98a44",
    "grass": "#7ba35d",
    "grass_dark": "#4f7a45",
    "palm": "#5a9457",
    "palm_dark": "#35683f",
    "coconut": "#7a5a34",
    "red": "#c63a2e",
    "blue": "#2f6f8f",
    "cream": "#fbf3e2",
    "cloud": "#f7f3ec",
}


def rgb(colour: str | tuple) -> tuple[float, float, float]:
    """A palette name, "#rrggbb" or a linear tuple, as linear RGB."""
    if not isinstance(colour, str):
        return tuple(colour[:3])
    value = PALETTE.get(colour, colour).lstrip("#")
    srgb = [int(value[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb)


def mix(a, b, t: float) -> tuple[float, float, float]:
    a, b = rgb(a), rgb(b)
    return tuple(x + (y - x) * t for x, y in zip(a, b, strict=True))


# ---------------------------------------------------------------- scene and objects


def reset(seed: int = 7) -> None:
    """An empty file, and the same random numbers every time."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    random.seed(seed)
    np.random.seed(seed)


def link(obj: bpy.types.Object, parent: bpy.types.Object | None = None) -> bpy.types.Object:
    if obj.name not in bpy.context.scene.collection.all_objects:
        bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def empty(name: str, location=(0, 0, 0), parent=None) -> bpy.types.Object:
    obj = bpy.data.objects.new(name, None)
    obj.location = location
    return link(obj, parent)


def mesh_object(
    name: str, vertices, faces, mat=None, parent=None, smooth: bool = True
) -> bpy.types.Object:
    """A mesh from plain vertex and face lists."""
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in vertices], [], [tuple(f) for f in faces])
    mesh.validate()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    link(obj, parent)
    if mat is not None:
        mesh.materials.append(mat)
    if smooth:
        mesh.shade_smooth()
    return obj


def from_bmesh(
    name: str, bm: bmesh.types.BMesh, mat=None, parent=None, smooth: bool = True
) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    link(obj, parent)
    if mat is not None:
        mesh.materials.append(mat)
    if smooth:
        mesh.shade_smooth()
    return obj


def box(
    name: str,
    size,
    location=(0, 0, 0),
    mat=None,
    parent=None,
    bevel: float = 0.03,
    segments: int = 2,
    rotation=(0, 0, 0),
) -> bpy.types.Object:
    """A box with soft edges. `location` is its centre."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel > 0:
        width = min(bevel, min(size) * 0.45)
        bmesh.ops.bevel(
            bm,
            geom=bm.edges[:],
            offset=width,
            segments=segments,
            profile=0.6,
            affect="EDGES",
            clamp_overlap=True,
        )
    obj = from_bmesh(name, bm, mat, parent)
    obj.location, obj.rotation_euler = location, rotation
    sharpen(obj)
    return obj


def lathe(
    name: str,
    profile,
    segments: int = 24,
    mat=None,
    parent=None,
    location=(0, 0, 0),
    closed: bool = False,
) -> bpy.types.Object:
    """Turn a profile [(radius, height), ...] around Z: towers, buoys, lamps, roofs."""
    verts, faces = [], []
    rings = []
    for radius, z in profile:
        if radius <= 1e-6:
            rings.append([len(verts)])
            verts.append((0, 0, z))
        else:
            rings.append(list(range(len(verts), len(verts) + segments)))
            verts += [
                (
                    radius * math.cos(2 * math.pi * i / segments),
                    radius * math.sin(2 * math.pi * i / segments),
                    z,
                )
                for i in range(segments)
            ]
    pairs = list(pairwise(rings)) + ([(rings[-1], rings[0])] if closed else [])
    for low, high in pairs:
        for i in range(segments):
            j = (i + 1) % segments
            if len(low) == 1 and len(high) == 1:
                continue
            if len(low) == 1:
                faces.append((low[0], high[j], high[i]))
            elif len(high) == 1:
                faces.append((low[i], low[j], high[0]))
            else:
                faces.append((low[i], low[j], high[j], high[i]))
    obj = mesh_object(name, verts, faces, mat, parent)
    obj.location = location
    sharpen(obj)
    return obj


def tube(
    name: str, points, radius, segments: int = 8, mat=None, parent=None, caps: bool = True
) -> bpy.types.Object:
    """A round bar along points. `radius` is a number or one number per point."""
    pts = [Vector(p) for p in points]
    radii = list(radius) if hasattr(radius, "__len__") else [radius] * len(pts)
    verts, faces = [], []
    normal = None
    for i, p in enumerate(pts):
        ahead = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if normal is None:
            normal = ahead.orthogonal().normalized()
        normal = (normal - ahead * normal.dot(ahead)).normalized()
        side = ahead.cross(normal)
        for k in range(segments):
            a = 2 * math.pi * k / segments
            verts.append(p + (normal * math.cos(a) + side * math.sin(a)) * radii[i])
    for i in range(len(pts) - 1):
        for k in range(segments):
            a, b = i * segments + k, i * segments + (k + 1) % segments
            faces.append((a, b, b + segments, a + segments))
    if caps:
        faces.append(tuple(reversed(range(segments))))
        faces.append(tuple(range(len(verts) - segments, len(verts))))
    obj = mesh_object(name, verts, faces, mat, parent)
    sharpen(obj, 50)
    return obj


def sharpen(obj: bpy.types.Object, angle: float = 40) -> None:
    """Smooth shading, with edges sharper than `angle` degrees kept crisp."""
    obj.data.shade_smooth()
    obj.data.set_sharp_from_angle(angle=math.radians(angle))


def wobble(
    obj: bpy.types.Object, amount: float = 0.02, scale: float = 1.2, seed: float = 0.0
) -> bpy.types.Object:
    """Small uneven shifts, so nothing looks machine-made."""
    for v in obj.data.vertices:
        p = obj.matrix_basis @ v.co
        v.co += (
            Vector(noise.noise_vector(p * scale + Vector((seed, seed * 1.7, seed * 0.3)))) * amount
        )
    obj.data.update()
    return obj


def join(name: str, objects, parent=None) -> bpy.types.Object:
    """One object from several, keeping each part's material."""
    objects = [o for o in objects if o is not None]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(objects) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = obj.data.name = name
    if parent is not None:
        obj.parent = parent
    return obj


# ---------------------------------------------------------------- materials


def material(
    name: str,
    colour="limewash",
    roughness: float = 0.85,
    metallic: float = 0.0,
    glow=None,
    strength: float = 0.0,
    alpha: float = 1.0,
) -> bpy.types.Material:
    """A glTF-ready material: base colour x vertex colour "Color", roughness, metal, glow, alpha.

    The web code finds materials by name: anything called *Glow* is lit by the time of day.
    """
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    base = (*rgb(colour), 1.0)
    attribute = nodes.new("ShaderNodeVertexColor")
    attribute.layer_name = "Color"
    multiply = nodes.new("ShaderNodeMix")
    multiply.data_type, multiply.blend_type = "RGBA", "MULTIPLY"
    multiply.inputs["Factor"].default_value = 1.0
    colour_inputs = [s for s in multiply.inputs if s.type == "RGBA"]
    colour_inputs[1].default_value = base
    links.new(attribute.outputs["Color"], colour_inputs[0])
    links.new(next(s for s in multiply.outputs if s.type == "RGBA"), shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    if glow is not None:
        shader.inputs["Emission Color"].default_value = (*rgb(glow), 1.0)
        shader.inputs["Emission Strength"].default_value = strength
    if alpha < 1:
        shader.inputs["Alpha"].default_value = alpha
        mat.surface_render_method = "BLENDED"
    mat.diffuse_color = base
    return mat


def colour_layer(obj: bpy.types.Object) -> bpy.types.Attribute:
    colours = obj.data.color_attributes
    layer = colours.get("Color") or colours.new("Color", "FLOAT_COLOR", "POINT")
    colours.active_color = layer
    return layer


def paint(obj: bpy.types.Object, colour) -> bpy.types.Object:
    """Set the vertex colour: one colour, or a function of the vertex position in the object."""
    layer = colour_layer(obj)
    for v, item in zip(obj.data.vertices, layer.data, strict=True):
        item.color = (*rgb(colour(v.co) if callable(colour) else colour), 1.0)
    return obj


def occlusion(
    objects,
    blockers=None,
    strength: float = 0.75,
    distance: float = 1.6,
    rays: int = 40,
    ground: bool = True,
    tint=(0.36, 0.3, 0.42),
) -> dict:
    """Soft contact shadow for every vertex of `objects`: {object: (vertices, 3) colour factors}."""
    objects = [o for o in objects if o.type == "MESH"]
    bpy.context.view_layer.update()
    verts, tris = [], []
    for o in [*objects, *(blockers or [])]:
        base = len(verts)
        verts += [o.matrix_world @ v.co for v in o.data.vertices]
        o.data.calc_loop_triangles()
        tris += [tuple(base + i for i in t.vertices) for t in o.data.loop_triangles]
    if ground:
        low = min(v.z for v in verts) - 0.002
        base = len(verts)
        verts += [Vector((x, y, low)) for x, y in ((-60, -60), (60, -60), (60, 60), (-60, 60))]
        tris += [(base, base + 1, base + 2), (base, base + 2, base + 3)]
    tree = BVHTree.FromPolygons(verts, tris)
    golden = math.pi * (3 - math.sqrt(5))
    hemisphere = []
    for i in range(rays):
        z = 1 - (i + 0.5) / rays
        r = math.sqrt(max(0.0, 1 - z * z))
        hemisphere.append((r * math.cos(golden * i), r * math.sin(golden * i), z))
    out = {}
    for o in objects:
        turn = o.matrix_world.to_3x3().inverted().transposed()
        shade = np.ones((len(o.data.vertices), 3))
        for i, v in enumerate(o.data.vertices):
            n = (turn @ v.normal).normalized()
            side = n.orthogonal().normalized()
            up = n.cross(side)
            start = o.matrix_world @ v.co + n * 0.012
            blocked = total = 0.0
            for hx, hy, hz in hemisphere:
                weight = hz
                hit = tree.ray_cast(start, side * hx + up * hy + n * hz, distance)
                total += weight
                if hit[0] is not None:
                    blocked += weight * (1 - (hit[3] / distance) ** 1.2)
            dark = strength * blocked / total
            shade[i] = [1 - dark * (1 - t * 0.55) for t in tint]
        out[o] = shade
    return out


def bake_shade(objects, **options) -> None:
    """Multiply soft contact shadow into "Color", from all given objects at once."""
    for o, shade in occlusion(objects, **options).items():
        for factor, item in zip(shade, colour_layer(o).data, strict=True):
            old = item.color
            item.color = (old[0] * factor[0], old[1] * factor[1], old[2] * factor[2], 1.0)


# ---------------------------------------------------------------- files


def triangles(obj: bpy.types.Object) -> int:
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def report(title: str) -> int:
    total = 0
    for o in sorted(bpy.context.scene.objects, key=lambda o: o.name):
        if o.type == "MESH":
            count = triangles(o)
            total += count
            print(
                f"  {o.name}: {count} triangles, {', '.join(m.name for m in o.data.materials if m)}"
            )
    print(f"{title}: {total} triangles")
    return total


def save(group: str, name: str) -> Path:
    """The editable source file: assets/blender/<group>/<name>.blend."""
    path = SOURCES / group / f"{name}.blend"
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(path), compress=True)
    return path


def export_glb(name: str, objects=None, **options) -> Path:
    """Raw GLB for the web (optimize_assets.mjs makes the small one the site loads)."""
    path = EXPORTS / f"{name}.glb"
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects or bpy.context.scene.objects:
        o.select_set(True)
        for child in o.children_recursive:
            child.select_set(True)
    settings = {
        "export_format": "GLB",
        "use_selection": True,
        "export_apply": True,
        "export_yup": True,
        "export_normals": True,
        "export_tangents": False,
        "export_texcoords": False,
        "export_materials": "EXPORT",
        "export_vertex_color": "MATERIAL",
        "export_cameras": False,
        "export_lights": False,
        "export_animations": False,
    } | options
    bpy.ops.export_scene.gltf(filepath=str(path), **settings)
    print(f"{path.name}: {path.stat().st_size / 1024:.0f} KB raw")
    return path


def preview(
    name: str,
    camera=(6, -9, 4),
    target=(0, 0, 1.2),
    lens: float = 45,
    size=(900, 640),
    night: bool = False,
    water: bool = True,
    samples: int = 24,
) -> Path:
    """Render the current scene to look at it: soft sun, sky light and (optionally) a sea plane."""
    scene = bpy.context.scene
    made = []
    world = bpy.data.worlds.get("Preview") or bpy.data.worlds.new("Preview")
    if world.node_tree is None:
        world.use_nodes = True
    background = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    background.inputs["Color"].default_value = (
        (0.03, 0.05, 0.1, 1) if night else (0.55, 0.68, 0.8, 1)
    )
    background.inputs["Strength"].default_value = 0.8
    scene.world = world
    sun_data = bpy.data.lights.new("PreviewSun", "SUN")
    sun_data.energy, sun_data.angle = (0.8 if night else 3.2), 0.12
    sun_data.color = (0.6, 0.72, 1) if night else (1, 0.9, 0.76)
    sun = link(bpy.data.objects.new("PreviewSun", sun_data))
    sun.rotation_euler = (math.radians(52), math.radians(8), math.radians(-38))
    made.append(sun)
    if water:
        bm = bmesh.new()
        bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=80)
        sea = from_bmesh("PreviewSea", bm, material("PreviewSea", "#2b6f78", roughness=0.25))
        paint(sea, (1, 1, 1))
        made.append(sea)
    cam_data = bpy.data.cameras.new("PreviewCamera")
    cam_data.lens = lens
    cam = link(bpy.data.objects.new("PreviewCamera", cam_data))
    cam.location = camera
    cam.rotation_euler = (Vector(target) - Vector(camera)).to_track_quat("-Z", "Y").to_euler()
    made.append(cam)
    scene.camera = cam
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = samples
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.view_settings.view_transform = "AgX"
    path = PREVIEWS / f"{name}.png"
    path.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(path)
    scene.render.image_settings.file_format = "PNG"
    bpy.ops.render.render(write_still=True)
    for o in made:
        data = o.data
        bpy.data.objects.remove(o)
        if isinstance(data, bpy.types.Light):
            bpy.data.lights.remove(data)
        elif isinstance(data, bpy.types.Camera):
            bpy.data.cameras.remove(data)
        elif isinstance(data, bpy.types.Mesh):
            bpy.data.meshes.remove(data)
    return path
