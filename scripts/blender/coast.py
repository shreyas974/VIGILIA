"""The harbour: headland, lighthouse, keeper's house, jetty, boats, buoys, palms and far hills.

`build_harbour()` makes one scene with three kinds of objects:

- joined static meshes (`Land`, `Harbour`, `Metal`, `Glass`, `WindowGlow`, `Lens`, ...);
- a kit of single models the website repeats (`Kit_Palm`, `Kit_Boat`, `Kit_Buoy`, `Kit_Lamp`, ...);
- empties whose names start with `At_`: where the website puts the kit, the camera and the keeper.
"""

from __future__ import annotations

import math
import random

import bmesh
import bpy
import numpy as np
from common import (
    bake_shade,
    box,
    empty,
    from_bmesh,
    join,
    lathe,
    material,
    mesh_object,
    mix,
    paint,
    rgb,
    sharpen,
    tube,
)
from mathutils import Matrix, Vector, noise
from sculpt import Shape, build, vertices

GROUND = 3.0  # height of the headland's flat top
DECK = 0.95  # height of the jetty above mean sea level
JETTY_START, JETTY_END = Vector((0.9, 1.5, DECK)), Vector((-2.7, -9.2, DECK))
TOWER = Vector((10.8, 6.6, GROUND - 0.05))
HOUSE = Vector((4.6, 6.9, GROUND - 0.05))


def materials() -> dict:
    return {
        "land": material("Land", (1, 1, 1), roughness=0.95),
        "matte": material("Matte", (1, 1, 1), roughness=0.85),
        "wood": material("Wood", (1, 1, 1), roughness=0.78),
        "paint": material("Paint", (1, 1, 1), roughness=0.5),
        "metal": material("Brass", (1, 1, 1), roughness=0.34, metallic=0.85),
        "leaf": material("Leaf", (1, 1, 1), roughness=0.8),
        "cloth": material("Cloth", (1, 1, 1), roughness=0.9),
        "glass": material("Glass", "#dfeee8", roughness=0.08, alpha=0.28),
        "glow": material("LampGlow", "lamp", roughness=0.5, glow="lamp", strength=3.0),
        "window": material("WindowGlow", "lamp", roughness=0.6, glow="lamp", strength=2.0),
    }


def split_long_edges(obj: bpy.types.Object, longest: float) -> bpy.types.Object:
    """More vertices on large flat faces, so baked shadow has somewhere to live."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for _ in range(4):
        edges = [e for e in bm.edges if e.calc_length() > longest]
        if not edges:
            break
        bmesh.ops.subdivide_edges(bm, edges=edges, cuts=1, use_grid_fill=True)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return obj


def vary(colour, amount: float, seed: float = 0.0, scale: float = 1.0):
    """A colour function: small light and dark shifts over the surface."""
    base = rgb(colour)

    def at(p):
        n = noise.noise(Vector(p) * scale + Vector((seed, seed, seed)))
        return tuple(max(0.0, c * (1 + n * amount)) for c in base)

    return at


# ---------------------------------------------------------------- land


def headland(m) -> bpy.types.Object:
    shape = (
        Shape()
        .ball((8.5, 7.2, -0.6), (9.8, 6.4, 4.1), "laterite")
        .ball((8, 7, 63.0), 60, cut=True, melt=0.7)
        .ball((17.5, 12.5, 0.2), (9.5, 7.5, 6.6), "laterite", melt=2.2)
        .ball((0.8, 4.6, -1.0), (5.0, 3.6, 2.05), "laterite", melt=1.3)
        .ball((-3.6, 7.5, -1.1), (4.0, 3.0, 1.9), "laterite", melt=1.2)
        .ball((13.0, 0.9, -0.4), (1.7, 1.2, 1.2), "laterite", melt=0.5)
        .ball((10.0, 0.2, -0.5), (1.1, 0.9, 0.95), "laterite", melt=0.3)
        .ball((16.4, 2.6, -0.5), (1.8, 1.4, 1.9), "laterite", melt=0.5)
    )
    obj = build("Headland", shape, detail=0.27, target=0, mat=m["land"])
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -1.3], context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()
    mesh = obj.data
    mesh.update()
    normals = [v.normal.copy() for v in mesh.vertices]
    for v, n in zip(mesh.vertices, normals, strict=True):
        steep = max(0.0, 1 - max(0.0, n.z) * 1.15)
        p = v.co.copy()
        # Laterite weathers into ledges: each layer sticks out at its top and is worn away below.
        ledge = (p.z * 1.55 + noise.noise(p * 0.3) * 0.9) % 1.0
        layers = (ledge**1.6 - 0.35) * 0.5
        rough = noise.fractal(p * 0.6, 0.9, 2.1, 4) * 0.55 + abs(noise.noise(p * 1.7)) * 0.22
        v.co += Vector((n.x, n.y, 0)) * (layers + rough) * min(1.0, steep * 1.5)
        v.co.z += noise.noise(p * 0.35) * 0.1 * (1 - steep)
    thin = obj.modifiers.new("Thin", "DECIMATE")
    thin.ratio = 0.52
    from sculpt import apply_modifiers

    apply_modifiers(obj)
    mesh = obj.data
    mesh.update()
    normals = {tuple(v.co): v.normal.copy() for v in mesh.vertices}

    def colour(p):
        n = normals[tuple(p)]
        flat = max(0.0, min(1.0, (n.z - 0.68) / 0.14))
        patch = noise.noise(Vector(p) * 0.7)
        ledge = (p.z * 1.55 + noise.noise(Vector(p) * 0.3) * 0.9) % 1.0
        rock = mix("#5b3327", "#a4603f", max(0.0, min(1.0, 0.25 + 0.75 * ledge + patch * 0.35)))
        rock = mix(rock, "#c79a72", max(0.0, noise.noise(Vector(p) * 1.9)) * 0.55)
        grass = mix(
            "grass_dark",
            "grass",
            max(0.0, min(1.0, 0.5 + patch * 0.8 + noise.noise(Vector(p) * 2.6) * 0.25)),
        )
        beach = max(0.0, min(1.0, (2.1 - p.z) / 0.9)) * max(0.0, min(1.0, (3.6 - p.x) / 1.6))
        top = mix(grass, "sand", max(beach, max(0.0, min(1.0, (1.25 - p.z) / 0.5))))
        c = mix(rock, top, flat)
        wet = max(0.0, min(1.0, (0.45 - p.z) / 0.5))
        return mix(c, mix(c, "#2c1d18", 0.6), wet)

    paint(obj, colour)
    sharpen(obj, 34)
    return obj


def stairs(m) -> bpy.types.Object:
    """Stone steps from the beach up to the house."""
    start, end = Vector((1.15, 2.2, 0.98)), Vector((3.35, 5.0, 2.93))
    steps = []
    count = 9
    yaw = math.atan2(end.y - start.y, end.x - start.x) - math.pi / 2
    for i in range(count):
        p = start.lerp(end, (i + 0.5) / count)
        s = box(
            f"Step{i}",
            (1.35 + random.uniform(-0.08, 0.1), 0.56, 0.42),
            p,
            m["matte"],
            bevel=0.05,
            rotation=(0, 0, yaw + random.uniform(-0.05, 0.05)),
        )
        paint(s, vary("#cdbfa6", 0.35, i, 2.5))
        steps.append(s)
    return join("Stairs", steps)


def ridge(
    name, y, x0, x1, height, colour_low, colour_high, seed, m, columns=70
) -> bpy.types.Object:
    """A far line of hills (the Western Ghats), a simple wall that the mist softens."""
    verts, faces = [], []
    for i in range(columns + 1):
        x = x0 + (x1 - x0) * i / columns
        h = height * (
            0.45 + 0.55 * abs(noise.fractal(Vector((x * 0.018, seed, 0)), 1.0, 2.0, 5) + 0.5)
        )
        edge = min(1.0, min(i, columns - i) / 8)
        verts += [(x, y, -1), (x, y + 4, h * 0.55 * edge), (x, y + 12, h * edge)]
    for i in range(columns):
        for k in range(2):
            a = i * 3 + k
            faces.append((a, a + 3, a + 4, a + 1))
    obj = mesh_object(name, verts, faces, m["land"])
    paint(obj, lambda p: mix(colour_low, colour_high, max(0, min(1, p.z / height))))
    return obj


def basalt_islet(m) -> bpy.types.Object:
    """Six-sided basalt columns, like those of St. Mary's Islands off Malpe."""
    parts = []
    size = 0.62
    for q in range(-6, 7):
        for r in range(-5, 6):
            x, y = size * 1.76 * (q + r / 2), size * 1.53 * r
            d = math.hypot(x / 5.4, y / 3.4)
            n = noise.noise(Vector((x * 0.6, y * 0.6, 2)))
            if d + n * 0.25 > 1:
                continue
            h = max(0.35, 3.6 * max(0.0, 1 - d) ** 0.8 + n * 1.2 + random.uniform(-0.25, 0.25))
            bpy.ops.mesh.primitive_cylinder_add(
                vertices=6,
                radius=size,
                depth=h + 1.2,
                location=(x, y, (h - 1.2) / 2),
                rotation=(0, 0, math.pi / 6),
            )
            c = bpy.context.object
            c.data.materials.append(m["land"])
            shade = random.uniform(-0.12, 0.12)
            paint(
                c,
                lambda p, h=h, shade=shade: mix(
                    "#5d5148", "#9a8a74", 0.35 + shade + (0.45 if p.z > (h + 1.2) / 2 - 0.05 else 0)
                ),
            )
            parts.append(c)
    obj = join("Islet", parts)
    sharpen(obj, 25)
    obj.location = (-33, 34, 0)
    obj.scale = (1.35, 1.35, 1.35)
    return obj


# ---------------------------------------------------------------- lighthouse and house


def lighthouse(m) -> dict:
    """An original tower: limewash, two evergreen bands, a gallery and a lamp room."""
    h = 8.6
    low, high = 1.62, 1.02
    radius = lambda z: low + (high - low) * (z / h) ** 0.85
    bands = [(2.7, 4.0), (6.0, 7.1)]
    heights = sorted({0.0, 0.5, 1.2, 1.9, *(z for b in bands for z in b), 4.7, 5.4, 6.55, 7.8, h})
    profile = [(1.95, -0.2), (1.95, 0.22), (1.78, 0.32)]
    for z in heights[1:]:
        for edge in bands:
            if z == edge[0]:
                profile.append((radius(z - 0.004), z - 0.004))
            if z == edge[1]:
                profile.append((radius(z - 0.004), z - 0.004))
        profile.append((radius(z), z))
    profile += [
        (1.1, h + 0.12),
        (1.42, h + 0.42),
        (1.62, h + 0.52),
        (1.62, h + 0.66),
        (0.0, h + 0.66),
    ]
    tower = lathe("Tower", profile, 40, m["matte"])

    def wall(p):
        if any(a - 0.002 <= p.z < b - 0.002 for a, b in bands):
            return mix("evergreen", "evergreen_dark", 0.3 + 0.3 * noise.noise(Vector(p) * 1.4))
        if p.z < 0.3:
            return vary("#b9ab92", 0.2)(p)
        streak = max(0.0, noise.noise(Vector((p.x * 3, p.y * 3, p.z * 0.35)))) * 0.45
        return mix("limewash", "limewash_shade", streak + max(0.0, 0.5 - p.z * 0.3))

    paint(tower, wall)
    top = h + 0.66
    matte, metal, glass, glow = [tower], [], [], []
    # lamp room
    base = lathe(
        "RoomBase",
        [(0.86, top), (0.86, top + 0.34), (0.8, top + 0.38), (0, top + 0.38)],
        24,
        m["matte"],
    )
    paint(base, "evergreen")
    matte.append(base)
    roof = lathe(
        "RoomRoof",
        [
            (0.98, top + 1.62),
            (1.0, top + 1.7),
            (0.86, top + 1.86),
            (0.56, top + 2.16),
            (0.22, top + 2.36),
            (0.1, top + 2.42),
            (0.1, top + 2.52),
            (0, top + 2.54),
        ],
        28,
        m["matte"],
    )
    paint(roof, lambda p: mix("evergreen_dark", "evergreen", (p.z - top - 1.6) * 0.9))
    matte.append(roof)
    ball = lathe(
        "Finial",
        [(0, top + 2.5), (0.13, top + 2.6), (0.13, top + 2.7), (0, top + 2.8)],
        12,
        m["metal"],
    )
    paint(ball, "brass")
    metal.append(ball)
    for k in range(8):
        a = 2 * math.pi * (k + 0.5) / 8
        bar = tube(
            f"Bar{k}",
            [
                (0.8 * math.cos(a), 0.8 * math.sin(a), top + 0.36),
                (0.8 * math.cos(a), 0.8 * math.sin(a), top + 1.68),
            ],
            0.035,
            6,
            m["metal"],
        )
        paint(bar, "brass")
        metal.append(bar)
    pane = lathe("Pane", [(0.78, top + 0.38), (0.78, top + 1.64)], 24, m["glass"])
    paint(pane, (1, 1, 1))
    glass.append(pane)
    lens = lathe(
        "Lens",
        [
            (0.0, -0.48),
            (0.18, -0.46),
            (0.26, -0.34),
            (0.2, -0.3),
            (0.36, -0.14),
            (0.4, 0),
            (0.36, 0.14),
            (0.2, 0.3),
            (0.26, 0.34),
            (0.18, 0.46),
            (0, 0.48),
        ],
        16,
        m["glow"],
    )
    paint(lens, (1, 1, 1))
    lens.location = (0, 0, top + 1.0)
    glow.append(lens)
    # gallery rail
    for z in (0.32, 0.62):
        ring = [
            (1.5 * math.cos(2 * math.pi * i / 32), 1.5 * math.sin(2 * math.pi * i / 32), top + z)
            for i in range(33)
        ]
        r = tube("Rail", ring, 0.032, 6, m["matte"], caps=False)
        paint(r, "evergreen_dark")
        matte.append(r)
    for k in range(16):
        a = 2 * math.pi * k / 16
        r = tube(
            "Post",
            [
                (1.5 * math.cos(a), 1.5 * math.sin(a), top - 0.02),
                (1.5 * math.cos(a), 1.5 * math.sin(a), top + 0.64),
            ],
            0.026,
            5,
            m["matte"],
        )
        paint(r, "evergreen_dark")
        matte.append(r)
    # door, steps and windows on the side of the viewer
    face = math.radians(-112)
    out = Vector((math.cos(face), math.sin(face), 0))
    yaw = face + math.pi / 2
    door, frame = arch(0.72, 1.55, 0.12, m["paint"]), arch(0.96, 1.72, 0.2, m["matte"])
    paint(door, "evergreen")
    paint(frame, "#e6dac2")
    for o, d in ((frame, 1.62), (door, 1.7)):
        o.location, o.rotation_euler = out * d + Vector((0, 0, 0.26)), (0, 0, yaw)
        matte.append(o)
    knob = box(
        "Knob",
        (0.06, 0.06, 0.06),
        out * 1.79 + Vector((0, 0, 0.95)) + Vector((math.cos(yaw), math.sin(yaw), 0)) * 0.24,
        m["metal"],
        bevel=0.02,
    )
    paint(knob, "brass")
    metal.append(knob)
    for i in range(3):
        s = box(
            f"DoorStep{i}",
            (1.5 + i * 0.3, 0.42, 0.16),
            out * (1.95 + i * 0.36) + Vector((0, 0, 0.2 - i * 0.13)),
            m["matte"],
            bevel=0.03,
            rotation=(0, 0, yaw),
        )
        paint(s, vary("#cdbfa6", 0.3, i))
        matte.append(s)
    windows = []
    for z, turn in ((2.15, -78), (4.85, -112), (7.45, -84)):
        a = math.radians(turn)
        o = Vector((math.cos(a), math.sin(a), 0))
        w, f = arch(0.3, 0.56, 0.06, m["window"]), arch(0.46, 0.72, 0.12, m["matte"])
        paint(w, (1, 1, 1))
        paint(f, "#e6dac2")
        f.location, f.rotation_euler = (
            o * (radius(z) - 0.02) + Vector((0, 0, z - 0.08)),
            (0, 0, a + math.pi / 2),
        )
        w.location, w.rotation_euler = (
            o * (radius(z) + 0.045) + Vector((0, 0, z)),
            (0, 0, a + math.pi / 2),
        )
        matte.append(f)
        windows.append(w)
    for o in matte + metal + glass + glow + windows:
        o.location += TOWER
    return {
        "matte": matte,
        "metal": metal,
        "glass": glass,
        "lens": glow,
        "window": windows,
        "lens_at": TOWER + Vector((0, 0, top + 1.0)),
        "gallery_at": TOWER + Vector((0, 0, top)),
    }


def arch(width, height, depth, mat, segments=8) -> bpy.types.Object:
    """A door or window shape: a rectangle with a round top, facing -Y after rotation 0."""
    r = width / 2
    outline = [(-r, 0), (r, 0)] + [
        (r * math.cos(math.pi * i / segments), height - r + r * math.sin(math.pi * i / segments))
        for i in range(segments + 1)
    ]
    n = len(outline)
    verts = [(x, -depth / 2, z) for x, z in outline] + [(x, depth / 2, z) for x, z in outline]
    faces = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [
        (i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)
    ]
    obj = mesh_object("Arch", verts, faces, mat)
    sharpen(obj)
    return obj


def tiled_roof(width, depth, rise, mat, rows=8, tile=0.34, thick=0.1) -> list[bpy.types.Object]:
    """A hipped roof of Mangalore tiles: every row overlaps the next, every tile is slightly round."""
    parts = []
    ridge_half = max(0.05, (width - depth) / 2)
    for side in range(4):
        long = side % 2 == 0
        half = (width if long else depth) / 2
        reach = depth / 2 if long else width / 2 - ridge_half
        top_half = ridge_half if long else 0.02
        slope = math.hypot(reach, rise)
        columns = max(2, round(2 * half / tile))
        us = np.linspace(-1, 1, columns * 3 + 1)
        lines = []
        for r in range(rows):
            lines += [(r / rows, 0.075), ((r + 1) / rows - 0.004, 0.0)]
        verts, faces = [], []
        for v, lift in lines:
            w = half + (top_half - half) * v
            for u in us:
                x = u * w
                bump = 0.028 * math.cos(2 * math.pi * x / tile)
                out, up = reach / slope, rise / slope
                verts.append(
                    (
                        x,
                        -(reach * (1 - v)) - up * (lift + bump) * 0.6,
                        rise * v + out * (lift + bump),
                    )
                )
        n = len(us)
        for i in range(len(lines) - 1):
            for k in range(n - 1):
                a = i * n + k
                faces.append((a, a + 1, a + n + 1, a + n))
        obj = mesh_object(f"Roof{side}", verts, faces, mat)
        shift = 0 if long else ridge_half
        obj.data.transform(Matrix.Translation((0, 0, 0)))
        turn = Matrix.Rotation(side * math.pi / 2, 4, "Z")
        obj.data.transform(turn @ Matrix.Translation((0, -shift if not long else 0, 0)))

        def colour(p, side=side):
            q = turn.inverted() @ Vector(p)
            cell = Vector(
                (
                    math.floor(q.x / tile + 0.5) * 3.1,
                    math.floor(q.z / rise * rows) * 7.7,
                    side * 5.0,
                )
            )
            n1 = noise.cell(cell)
            return mix(
                mix("tile", "tile_dark", 0.15 + 0.5 * abs(n1)), "#d9805a", max(0.0, n1) * 0.4
            )

        paint(obj, colour)
        sharpen(obj, 35)
        parts.append(obj)
    del thick
    return parts


def house(m) -> dict:
    """The keeper's house: limewashed walls, red tiles, a verandah and a lit window."""
    w, d, h = 4.3, 2.9, 2.25
    matte, wood, window, metal, glow = [], [], [], [], []
    plinth = box("Plinth", (w + 0.7, d + 1.75, 0.34), (0, -0.55, 0.12), m["matte"], bevel=0.06)
    paint(plinth, vary("#bfae92", 0.3))
    walls = split_long_edges(
        box("Walls", (w, d, h), (0, 0, 0.28 + h / 2), m["matte"], bevel=0.05), 0.5
    )
    paint(
        walls,
        lambda p: mix(
            "limewash",
            "limewash_shade",
            0.15
            + 0.5 * max(0.0, noise.noise(Vector(p) * 1.1))
            + (0.35 if p.z < -h / 2 + 0.4 else 0),
        ),
    )
    matte += [plinth, walls]
    top = 0.28 + h
    for part in tiled_roof(w + 1.0, d + 1.0, 1.35, m["matte"], rows=8):
        part.location = (0, 0, top - 0.02)
        matte.append(part)
    cap = tube(
        "Ridge",
        [(-(w - d) / 2 - 0.02, 0, top + 1.36), ((w - d) / 2 + 0.02, 0, top + 1.36)],
        0.1,
        8,
        m["matte"],
    )
    paint(cap, "tile_dark")
    soffit = box("Soffit", (w + 0.86, d + 0.86, 0.08), (0, 0, top - 0.03), m["wood"], bevel=0.0)
    paint(soffit, "teak_dark")
    matte.append(cap)
    wood.append(soffit)
    # verandah in front: a lean-to roof on four posts
    rows, cols = 5, 13
    verts, faces = [], []
    lines = []
    for r in range(rows):
        lines += [(r / rows, 0.07), ((r + 1) / rows - 0.005, 0.0)]
    us = np.linspace(-1, 1, cols * 3 + 1)
    for v, lift in lines:
        for u in us:
            x = u * (w / 2 + 0.3)
            bump = 0.026 * math.cos(2 * math.pi * x / 0.35)
            verts.append((x, -d / 2 - 1.5 + v * 1.5, 1.86 + v * 0.62 + lift + bump))
    n = len(us)
    for i in range(len(lines) - 1):
        for k in range(n - 1):
            a = i * n + k
            faces.append((a, a + 1, a + n + 1, a + n))
    lean = mesh_object("Lean", verts, faces, m["matte"])
    paint(
        lean,
        lambda p: mix(
            "tile",
            "tile_dark",
            0.2
            + 0.45
            * abs(
                noise.cell(
                    Vector(
                        (math.floor(p.x / 0.35 + 0.5) * 3.3, math.floor((p.y + 9) / 0.3) * 5.1, 1)
                    )
                )
            ),
        ),
    )
    sharpen(lean, 35)
    matte.append(lean)
    beam = box("Beam", (w + 0.5, 0.12, 0.14), (0, -d / 2 - 1.36, 1.83), m["wood"], bevel=0.02)
    paint(beam, "teak_dark")
    wood.append(beam)
    for k in range(4):
        x = -w / 2 + 0.1 + k * (w - 0.2) / 3
        post = tube(
            f"Post{k}",
            [(x, -d / 2 - 1.36, 0.28), (x, -d / 2 - 1.36, 1.8)],
            [0.085, 0.07],
            8,
            m["wood"],
        )
        paint(post, vary("teak", 0.3, k, 3))
        foot = box(f"Foot{k}", (0.26, 0.26, 0.2), (x, -d / 2 - 1.36, 0.36), m["matte"], bevel=0.03)
        paint(foot, "limewash_shade")
        wood.append(post)
        matte.append(foot)
    door, frame = arch(0.86, 1.7, 0.1, m["paint"], 8), arch(1.08, 1.84, 0.12, m["wood"], 8)
    paint(
        door, lambda p: mix("evergreen", "evergreen_dark", 0.25 + 0.5 * (abs(p.x * 4.6) % 1 > 0.86))
    )
    paint(frame, "teak_dark")
    frame.location, door.location = (0, -d / 2 - 0.03, 0.28), (0, -d / 2 - 0.07, 0.28)
    wood.append(frame)
    matte.append(door)
    for x in (-1.36, 1.36):
        glowing = box("Pane", (0.66, 0.05, 0.76), (x, -d / 2 - 0.03, 1.36), m["window"], bevel=0.0)
        paint(glowing, (1, 1, 1))
        window.append(glowing)
        for part in (
            (0.86, 0.12, 0.1, 0, 0.43),
            (0.94, 0.16, 0.1, 0, -0.44),
            (0.1, 0.12, 0.8, -0.38, 0),
            (0.1, 0.12, 0.8, 0.38, 0),
            (0.05, 0.1, 0.78, 0, 0),
            (0.7, 0.1, 0.05, 0, 0.02),
        ):
            b = box(
                "Frame",
                part[:3],
                (x + part[3], -d / 2 - 0.05, 1.36 + part[4]),
                m["wood"],
                bevel=0.012,
                segments=1,
            )
            paint(b, "evergreen_dark")
            wood.append(b)
    side = box("SidePane", (0.05, 0.6, 0.7), (-w / 2 - 0.02, 0.2, 1.4), m["window"], bevel=0.0)
    paint(side, (1, 1, 1))
    window.append(side)
    for part in (
        (0.12, 0.8, 0.1, 0, 0.4),
        (0.14, 0.88, 0.1, 0, -0.4),
        (0.1, 0.1, 0.74, -0.34, 0),
        (0.1, 0.1, 0.74, 0.34, 0),
        (0.09, 0.05, 0.7, 0, 0),
    ):
        b = box(
            "Frame",
            part[:3],
            (-w / 2 - 0.04, 0.2 + part[3], 1.4 + part[4]),
            m["wood"],
            bevel=0.012,
            segments=1,
        )
        paint(b, "evergreen_dark")
        wood.append(b)
    # bench, pots and a lamp beside the door
    bench = [
        box("Seat", (1.2, 0.34, 0.07), (-1.35, -d / 2 - 0.32, 0.72), m["wood"], bevel=0.02),
        box("LegA", (0.08, 0.3, 0.42), (-1.85, -d / 2 - 0.32, 0.48), m["wood"], bevel=0.01),
        box("LegB", (0.08, 0.3, 0.42), (-0.85, -d / 2 - 0.32, 0.48), m["wood"], bevel=0.01),
    ]
    for b in bench:
        paint(b, vary("teak", 0.3, 4, 3))
    wood += bench
    for x, y, s in (
        (1.95, -d / 2 - 1.7, 1.0),
        (2.3, -d / 2 - 1.45, 0.7),
        (-2.25, -d / 2 - 1.62, 0.85),
    ):
        pot = lathe(
            "Pot",
            [
                (0.12 * s, 0),
                (0.24 * s, 0.1 * s),
                (0.27 * s, 0.24 * s),
                (0.18 * s, 0.38 * s),
                (0.22 * s, 0.44 * s),
                (0.17 * s, 0.44 * s),
                (0.14 * s, 0.36 * s),
                (0, 0.34 * s),
            ],
            14,
            m["matte"],
            location=(x, y, 0.28),
        )
        paint(pot, vary("laterite", 0.3, x))
        matte.append(pot)
        for k in range(7):
            a = 2 * math.pi * k / 7 + x
            leaf = tube(
                "Leafy",
                [
                    (x, y, 0.62 * s + 0.1),
                    (x + math.cos(a) * 0.12 * s, y + math.sin(a) * 0.12 * s, 0.28 + 0.8 * s),
                    (x + math.cos(a) * 0.32 * s, y + math.sin(a) * 0.32 * s, 0.28 + 0.86 * s),
                ],
                [0.02, 0.05 * s, 0.004],
                4,
                m["matte"],
            )
            paint(leaf, mix("palm", "palm_dark", random.random()))
            matte.append(leaf)
    for group in (matte, wood, window, metal, glow):
        for o in group:
            o.location += HOUSE
    return {
        "matte": matte,
        "wood": wood,
        "window": window,
        "metal": metal,
        "door_at": HOUSE + Vector((0, -d / 2 - 0.8, 0.3)),
        "lamp_at": HOUSE + Vector((0.72, -d / 2 - 0.12, 1.75)),
    }


# ---------------------------------------------------------------- jetty and things on it


def jetty(m) -> dict:
    ahead = (JETTY_END - JETTY_START).normalized()
    side = Vector((-ahead.y, ahead.x, 0))
    length = (JETTY_END - JETTY_START).length
    yaw = math.atan2(ahead.y, ahead.x) + math.pi / 2
    wide = 1.75
    wood, matte, metal, lamps = [], [], [], []
    count = int(length / 0.27)
    for i in range(count):
        p = JETTY_START + ahead * (i + 0.5) * length / count
        end = i > count - 9
        plank = box(
            f"Plank{i}",
            ((wide + (0.95 if end else 0)) + random.uniform(-0.09, 0.09), 0.235, 0.075),
            p + Vector((0, 0, random.uniform(-0.012, 0.012))),
            m["wood"],
            bevel=0.018,
            segments=1,
            rotation=(
                random.uniform(-0.01, 0.01),
                random.uniform(-0.012, 0.012),
                yaw + random.uniform(-0.018, 0.018),
            ),
        )
        tone = random.uniform(0, 0.55)
        paint(
            plank,
            lambda q, tone=tone, i=i: mix(
                "teak", "#c0a078", tone + 0.35 * noise.noise(Vector((q.x * 1.6, i * 3.7, 0)))
            ),
        )
        wood.append(plank)
    for s in (-0.62, 0.62):
        rail = tube(
            "Bearer",
            [
                JETTY_START + side * s - Vector((0, 0, 0.13)),
                JETTY_END + side * s - Vector((0, 0, 0.13)) - ahead * 0.1,
            ],
            0.085,
            6,
            m["wood"],
        )
        paint(rail, "teak_dark")
        wood.append(rail)
    posts = 6
    for i in range(posts):
        t = (i + 0.35) / (posts - 0.35)
        for s in (-1, 1):
            reach = (wide / 2 + (0.42 if i == posts - 1 else -0.02)) * s
            p = JETTY_START + ahead * length * t + side * reach
            tall = 0.42 if (i % 2 or i == posts - 1) else 0.02
            pile = tube(
                f"Pile{i}", [(p.x, p.y, -1.6), (p.x, p.y, DECK + tall)], [0.13, 0.11], 9, m["wood"]
            )
            paint(
                pile,
                lambda q, z=p: mix(
                    mix("teak", "teak_dark", 0.4),
                    "#1f2a26",
                    max(0.0, min(1.0, (0.42 - q.z) / 0.35)),
                ),
            )
            wood.append(pile)
            if tall > 0.1:
                for k in range(3):
                    ring = [
                        (
                            p.x + 0.135 * math.cos(a),
                            p.y + 0.135 * math.sin(a),
                            DECK + 0.14 + k * 0.05,
                        )
                        for a in np.linspace(0, 2 * math.pi, 11)
                    ]
                    rope = tube("Rope", ring, 0.026, 5, m["matte"], caps=False)
                    paint(rope, "rope")
                    matte.append(rope)
    # five lamps along one side: the five levels of VIGILIA's response
    for k in range(5):
        t = 0.08 + 0.2 * k
        lamps.append(JETTY_START + ahead * length * t - side * (wide / 2 - 0.02))
    # at the end: a bell, a life ring, crates and a coil of rope
    end = JETTY_END - ahead * 0.55
    bell_at = end + side * 1.12
    post = tube(
        "BellPost",
        [
            bell_at,
            bell_at + Vector((0, 0, 1.5)),
            bell_at + Vector((0, 0, 1.62)) - side * 0.1,
            bell_at + Vector((0, 0, 1.66)) - side * 0.42,
        ],
        [0.075, 0.065, 0.06, 0.05],
        8,
        m["wood"],
    )
    paint(post, vary("teak", 0.3, 9, 3))
    wood.append(post)
    bell = lathe(
        "Bell",
        [
            (0.0, 0.0),
            (0.07, -0.01),
            (0.1, -0.08),
            (0.12, -0.17),
            (0.18, -0.25),
            (0.165, -0.26),
            (0.1, -0.2),
            (0, -0.18),
        ],
        18,
        m["metal"],
        location=bell_at + Vector((0, 0, 1.58)) - side * 0.36,
    )
    paint(bell, "brass")
    metal.append(bell)
    ring_post = end - side * 1.12
    stand = box(
        "RingBoard",
        (0.62, 0.07, 1.15),
        ring_post + Vector((0, 0, 0.58)),
        m["wood"],
        bevel=0.02,
        rotation=(0, 0, yaw),
    )
    paint(stand, vary("evergreen", 0.25, 2, 2))
    wood.append(stand)
    bm = bmesh.new()
    segments, sides = 28, 8
    for i in range(segments):
        a = 2 * math.pi * i / segments
        for j in range(sides):
            b = 2 * math.pi * j / sides
            r = 0.23 + 0.065 * math.cos(b)
            bm.verts.new((r * math.cos(a), 0.065 * math.sin(b), r * math.sin(a)))
    bm.verts.ensure_lookup_table()
    for i in range(segments):
        for j in range(sides):
            bm.faces.new(
                [
                    bm.verts[i * sides + j],
                    bm.verts[i * sides + (j + 1) % sides],
                    bm.verts[((i + 1) % segments) * sides + (j + 1) % sides],
                    bm.verts[((i + 1) % segments) * sides + j],
                ]
            )
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ring = from_bmesh("LifeRing", bm, m["paint"])
    paint(
        ring, lambda p: "tile" if (math.degrees(math.atan2(p.z, p.x)) + 20) % 90 < 40 else "cream"
    )
    ring.location = ring_post + Vector((0, 0, 0.72)) + ahead * 0.09
    ring.rotation_euler = (0, 0, yaw)
    matte.append(ring)
    for dx, dy, s, turn in (
        (0.55, -1.5, 0.5, 0.2),
        (0.62, -2.05, 0.42, -0.25),
        (0.58, -1.5, 0.34, 0.5),
    ):
        z = DECK + s / 2 + (0.53 if s == 0.34 else 0.03)
        c = box(
            "Crate",
            (s, s, s),
            JETTY_END + side * dx + ahead * dy + Vector((0, 0, z - DECK)),
            m["wood"],
            bevel=0.02,
            segments=1,
            rotation=(0, 0, yaw + turn),
        )
        paint(c, vary("teak", 0.4, s * 9, 4))
        wood.append(c)
    coil_at = JETTY_END - ahead * 2.7 - side * 0.5
    turns = [
        (
            coil_at.x + (0.26 - 0.012 * i) * math.cos(i * 0.6),
            coil_at.y + (0.26 - 0.012 * i) * math.sin(i * 0.6),
            DECK + 0.07 + 0.0035 * i,
        )
        for i in range(20)
    ]
    coil = tube("Coil", turns, 0.035, 6, m["matte"])
    paint(coil, "rope")
    matte.append(coil)
    return {
        "wood": wood,
        "matte": matte,
        "metal": metal,
        "lamps": lamps,
        "yaw": yaw,
        "bell_at": bell_at + Vector((0, 0, 1.45)) - side * 0.36,
        "ring_at": ring.location.copy(),
    }


def lamp_post(m) -> list[bpy.types.Object]:
    """Kit: a jetty lamp. The glow is its own mesh, so each lamp can be lit or dimmed."""
    post = tube(
        "Post",
        [(0, 0, 0), (0, 0, 1.75), (0.03, 0, 1.92), (0.16, 0, 2.0), (0.3, 0, 1.97)],
        [0.06, 0.05, 0.042, 0.034, 0.03],
        8,
        m["wood"],
    )
    paint(post, vary("teak", 0.35, 3, 3))
    cap = lathe(
        "Cap",
        [(0.02, 0.1), (0.04, 0.06), (0.13, 0.0), (0.12, -0.03), (0, -0.03)],
        12,
        m["metal"],
        location=(0.3, 0, 1.86),
    )
    foot = lathe(
        "Foot",
        [(0, -0.3), (0.1, -0.3), (0.1, -0.26), (0, -0.25)],
        12,
        m["metal"],
        location=(0.3, 0, 1.86),
    )
    bars = [
        tube(
            "Bar",
            [
                (0.3 + 0.095 * math.cos(a), 0.095 * math.sin(a), 1.58),
                (0.3 + 0.105 * math.cos(a), 0.105 * math.sin(a), 1.84),
            ],
            0.009,
            4,
            m["metal"],
        )
        for a in (0.78, 2.36, 3.92, 5.5)
    ]
    for o in [cap, foot, *bars]:
        paint(o, "brass")
    glow = lathe(
        "Glow",
        [(0, -0.24), (0.06, -0.22), (0.082, -0.13), (0.055, -0.05), (0, -0.03)],
        10,
        m["glow"],
        location=(0.3, 0, 1.86),
    )
    paint(glow, (1, 1, 1))
    return [
        join("Kit_Lamp", [post]),
        join("Kit_LampMetal", [cap, foot, *bars]),
        join("Kit_LampGlow", [glow]),
    ]


# ---------------------------------------------------------------- kit


def split_faces(obj, name, keep) -> bpy.types.Object:
    """Move the faces for which `keep(vertex indices)` is true into a new object."""
    other = obj.copy()
    other.data = obj.data.copy()
    other.name = other.data.name = name
    bpy.context.scene.collection.objects.link(other)
    for o, wanted in ((obj, False), (other, True)):
        bm = bmesh.new()
        bm.from_mesh(o.data)
        doomed = [f for f in bm.faces if bool(keep([v.index for v in f.verts])) != wanted]
        bmesh.ops.delete(bm, geom=doomed, context="FACES")
        bm.to_mesh(o.data)
        bm.free()
        o.data.update()
    return other


def boat(m) -> list[bpy.types.Object]:
    """Kit: a wooden fishing boat with raised ends, a painted top band and a stern lamp."""
    length, stations, ribs = 4.4, 19, 7
    outer, inner = [], []

    def section(t, inset=0.0):
        s = 2 * t - 1
        beam = 0.66 * (1 - abs(s) ** 2.4) ** 0.75 + 0.012 - inset
        sheer = 0.44 + 0.46 * abs(s) ** 2.6
        keel = -0.24 + 0.4 * abs(s) ** 3.2 + inset
        pts = []
        for k in range(-ribs, ribs + 1):
            u = k / ribs
            a = abs(u)
            x = max(beam, 0.008) * math.copysign(1 - (1 - a) ** 2.1, u)
            z = keel + (sheer - keel) * a**2.0
            pts.append((x, s * length / 2 * (1 - 0.03 * (inset > 0)), z))
        return pts

    for i in range(stations):
        outer += section(i / (stations - 1))
        inner += section(i / (stations - 1), 0.055)
    n = 2 * ribs + 1
    faces = []
    for i in range(stations - 1):
        for k in range(n - 1):
            a = i * n + k
            faces.append((a, a + n, a + n + 1, a + 1))
            b = a + stations * n
            faces.append((b, b + 1, b + n + 1, b + n))
    shift = stations * n
    for i in range(stations - 1):
        for k in (0, n - 1):
            a, b = i * n + k, (i + 1) * n + k
            faces.append((a, a + shift, b + shift, b) if k == 0 else (a, b, b + shift, a + shift))
    hull = mesh_object("Hull", outer + inner, faces, m["paint"])
    count = len(outer)
    order = {tuple(np.round(v.co, 5)): i for i, v in enumerate(hull.data.vertices)}

    def colour(p):
        i = order[tuple(np.round(p, 5))]
        k = abs((i % count) % n - ribs)
        if i >= count:
            return vary("teak", 0.35, 2, 3)(p)
        # The website tints white parts of the band with each boat's own colour.
        return (
            (1, 1, 1)
            if k >= ribs - 1
            else ("cream" if k == ribs - 2 else vary("#4f3a2c", 0.3, 1, 3)(p))
        )

    paint(hull, colour)
    sharpen(hull, 48)
    rim = []
    for sgn in (-1, 1):
        pts = [section(i / (stations - 1))[0 if sgn < 0 else -1] for i in range(stations)]
        r = tube("Rim", [(x, y, z + 0.012) for x, y, z in pts], 0.036, 6, m["wood"])
        paint(r, "teak_dark")
        rim.append(r)
    seats = []
    for y in (-1.15, -0.1, 1.0):
        s = box(
            "Seat",
            (1.16 - abs(y) * 0.16, 0.26, 0.05),
            (0, y, 0.3),
            m["wood"],
            bevel=0.012,
            segments=1,
        )
        paint(s, vary("#b08d63", 0.3, y, 3))
        seats.append(s)
    net = build(
        "Net",
        Shape()
        .ball((0, 0.45, 0.16), (0.36, 0.34, 0.2), "rope")
        .ball((0.12, 0.62, 0.22), (0.2, 0.2, 0.16), "#a99268", melt=0.08)
        .ball((-0.16, 0.36, 0.24), (0.18, 0.2, 0.13), "#c9b285", melt=0.08),
        detail=0.05,
        target=260,
        mat=m["wood"],
    )
    oar = tube("Oar", [(0.32, -1.9, 0.52), (0.3, 0.9, 0.42)], [0.022, 0.026], 6, m["wood"])
    blade = box("Blade", (0.15, 0.5, 0.025), (0.325, -2.1, 0.53), m["wood"], bevel=0.01, segments=1)
    for o in (oar, blade):
        paint(o, "#c7a878")
    mast = tube("LampPole", [(0, 1.66, 0.5), (0, 1.7, 1.18)], [0.026, 0.02], 6, m["wood"])
    paint(mast, "teak_dark")
    cap = lathe(
        "BoatCap",
        [(0, 0.17), (0.08, 0.13), (0.075, 0.11), (0, 0.11)],
        10,
        m["metal"],
        location=(0, 1.7, 1.16),
    )
    foot = lathe(
        "BoatFoot",
        [(0, -0.02), (0.065, -0.02), (0.065, 0.0), (0, 0.0)],
        10,
        m["metal"],
        location=(0, 1.7, 1.16),
    )
    paint(cap, "brass")
    paint(foot, "brass")
    glow = lathe(
        "Glow",
        [(0, 0), (0.05, 0.02), (0.055, 0.07), (0.03, 0.11), (0, 0.115)],
        10,
        m["glow"],
        location=(0, 1.7, 1.16),
    )
    paint(glow, (1, 1, 1))
    bake_shade([hull, *rim, *seats, net], strength=0.85, distance=0.9, ground=False)
    band = split_faces(
        hull,
        "Kit_BoatBand",
        lambda ids: all(i < count and abs(i % n - ribs) >= ribs - 1 for i in ids),
    )
    return [
        join("Kit_Boat", [hull]),
        join("Kit_BoatBand", [band]),
        join("Kit_BoatWood", [*rim, *seats, net, oar, blade, mast]),
        join("Kit_BoatMetal", [cap, foot]),
        join("Kit_BoatGlow", [glow]),
    ]


def buoy(m) -> list[bpy.types.Object]:
    """Kit: a channel buoy. White areas are tinted per buoy."""
    body = lathe(
        "Body",
        [
            (0, -0.5),
            (0.3, -0.48),
            (0.55, -0.3),
            (0.62, -0.05),
            (0.62, 0.16),
            (0.56, 0.26),
            (0.3, 0.34),
            (0.26, 0.4),
            (0.14, 1.32),
            (0.1, 1.36),
            (0, 1.36),
        ],
        24,
        m["paint"],
    )
    paint(body, lambda p: (1, 1, 1) if p.z > 0.36 or -0.02 > p.z else "cream")
    belt = lathe("Belt", [(0.6, 0.0), (0.68, 0.03), (0.68, 0.11), (0.6, 0.14)], 24, m["wood"])
    paint(belt, "#3a3530")
    cage = [
        tube(
            "Cage",
            [
                (0.15 * math.cos(a), 0.15 * math.sin(a), 1.32),
                (0.15 * math.cos(a), 0.15 * math.sin(a), 1.62),
            ],
            0.014,
            5,
            m["metal"],
        )
        for a in (0.4, 1.97, 3.54, 5.11)
    ]
    cap = lathe("Cap", [(0.19, 1.6), (0.2, 1.63), (0.08, 1.74), (0, 1.76)], 14, m["metal"])
    ring = tube(
        "Ring",
        [
            (0.6 * math.cos(a), 0.6 * math.sin(a), 0.32 + 0.05 * math.sin(a * 2))
            for a in np.linspace(0.3, 1.2, 5)
        ],
        0.03,
        5,
        m["metal"],
    )
    for o in [*cage, cap, ring]:
        paint(o, "brass")
    glow = lathe(
        "Glow", [(0, 1.36), (0.09, 1.39), (0.1, 1.48), (0.06, 1.57), (0, 1.59)], 12, m["glow"]
    )
    paint(glow, (1, 1, 1))
    bake_shade([body, belt], strength=0.6, distance=0.7, ground=False)
    heights = [v.co.z for v in body.data.vertices]
    band = split_faces(
        body,
        "Kit_BuoyBand",
        lambda ids: all(heights[i] > 0.335 for i in ids) or all(heights[i] < -0.04 for i in ids),
    )
    return [
        join("Kit_Buoy", [body]),
        join("Kit_BuoyBand", [band]),
        join("Kit_BuoyBelt", [belt]),
        join("Kit_BuoyMetal", [*cage, cap, ring]),
        join("Kit_BuoyGlow", [glow]),
    ]


def palm(m, name="Kit_Palm", height=5.6, lean=0.9, fronds=12, seed=3) -> list[bpy.types.Object]:
    rng = random.Random(seed)
    points, radii = [], []
    for i in range(23):
        t = i / 22
        points.append((lean * t**1.7, 0.12 * math.sin(t * 3), height * t))
        radii.append(
            (0.2 - 0.095 * t) * (1.0 + (0.1 if i % 2 else 0))
            + (0.1 * (1 - t / 0.08) if t < 0.08 else 0)
        )
    trunk = tube("Trunk", points, radii, 8, m["wood"])
    paint(trunk, lambda p: mix("#8b7355", "#b59f7d", 0.5 + 0.5 * math.sin(p.z * 23) * 0.6))
    top = Vector(points[-1])
    nuts = []
    for k in range(5):
        a = k * 1.3 + 0.4
        nut = lathe(
            "Nut",
            [(0, -0.15), (0.1, -0.09), (0.125, 0), (0.09, 0.1), (0, 0.14)],
            8,
            m["wood"],
            location=top + Vector((math.cos(a) * 0.17, math.sin(a) * 0.17, -0.14)),
        )
        paint(nut, mix("coconut", "palm", 0.25 * (k % 3)))
        nuts.append(nut)
    verts, faces, tones = [], [], []
    for f in range(fronds):
        a = 2 * math.pi * f / fronds + rng.uniform(-0.18, 0.18)
        lift, reach = (
            rng.uniform(0.25, 0.95) if f % 2 else rng.uniform(-0.05, 0.4),
            rng.uniform(2.0, 2.45),
        )
        out = Vector((math.cos(a), math.sin(a), 0))
        side = Vector((-out.y, out.x, 0))
        spine = lambda t, lift=lift, reach=reach, out=out: (
            top
            + out * reach * (t - 0.08 * t * t)
            + Vector((0, 0, lift * 1.6 * t - (1.5 + lift * 0.9) * t * t))
        )
        tone = rng.random()
        leaves = 15
        for k in range(leaves):
            t0, t1 = 0.08 + 0.9 * k / leaves, 0.08 + 0.9 * (k + 0.86) / leaves
            long = 0.62 * math.sin(math.pi * min(1, (t0 * 0.92 + 0.1))) ** 0.7 + 0.05
            for s in (-1, 1):
                p0, p1 = spine(t0), spine(t1)
                tip = spine(min(1.0, t0 + 0.16)) + side * s * long + Vector((0, 0, -long * 0.42))
                i = len(verts)
                verts += [p0, p1, tip]
                faces.append((i, i + 1, i + 2) if s > 0 else (i, i + 2, i + 1))
                tones += [tone * 0.4, tone * 0.4 + 0.15, 0.75 + tone * 0.25]
    crown = mesh_object("Crown", verts, faces, m["leaf"])
    index = iter(tones)
    paint(crown, lambda p: mix("palm_dark", "#86b35f", next(index)))
    bake_shade([trunk], strength=0.5, distance=1.0, ground=True)
    return [join(name, [trunk, *nuts]), join(f"{name}Leaf", [crown])]


def gull(m) -> bpy.types.Object:
    """Kit: a gull with spread wings. The website flaps the wings (distance from the body, x)."""
    body = build(
        "GullBody",
        Shape()
        .ball((0, 0, 0), (0.09, 0.26, 0.085), "cream")
        .ball((0, -0.24, 0.04), 0.07, "cream", melt=0.05)
        .ball((0, 0.27, 0.0), (0.07, 0.1, 0.02), "limewash_shade", melt=0.05)
        .limb((0, -0.3, 0.03), (0, -0.38, 0.015), 0.02, 0.006, "gold", melt=0.004),
        detail=0.02,
        target=240,
        mat=m["matte"],
    )
    verts, faces = [], []
    for s in (-1, 1):
        i = len(verts)
        verts += [
            (s * 0.05, -0.12, 0.03),
            (s * 0.05, 0.11, 0.03),
            (s * 0.42, -0.17, 0.1),
            (s * 0.4, 0.07, 0.09),
            (s * 0.8, 0.0, 0.05),
            (s * 0.7, 0.09, 0.05),
        ]
        quads = [(0, 2, 3, 1), (2, 4, 5, 3)]
        faces += [tuple(i + k for k in (q if s < 0 else q[::-1])) for q in quads]
    wings = mesh_object("GullWings", verts, faces, m["leaf"])
    paint(wings, lambda p: mix("cream", "#8d9896", max(0, abs(p.x) - 0.35) * 2.2))
    return join("Kit_Gull", [body, wings])


def tuft(m) -> bpy.types.Object:
    verts, faces = [], []
    rng = random.Random(5)
    for k in range(9):
        a, lean = 2 * math.pi * k / 9 + rng.random(), rng.uniform(0.05, 0.2)
        h, w = rng.uniform(0.2, 0.4), 0.022
        c, s = math.cos(a), math.sin(a)
        i = len(verts)
        verts += [(-s * w, c * w, 0), (s * w, -c * w, 0), (c * lean, s * lean, h)]
        faces.append((i, i + 1, i + 2))
    obj = mesh_object("Kit_Tuft", verts, faces, m["leaf"])
    paint(obj, lambda p: mix("grass_dark", "#b7c97a", min(1, p.z * 2.6)))
    return obj


def cloud(m, name, seed) -> bpy.types.Object:
    rng = random.Random(seed)
    shape = Shape().ball((0, 0, 0), (1.7, 0.95, 0.72), "cloud")
    for k in range(7):
        x = -1.9 + 3.8 * k / 6 + rng.uniform(-0.2, 0.2)
        r = 0.42 + 0.55 * (1 - (x / 2.4) ** 2) * rng.uniform(0.7, 1.1)
        shape.ball(
            (x, rng.uniform(-0.3, 0.3), 0.12 + r * 0.45), (r, r * 0.9, r * 0.86), "cloud", melt=0.16
        )
    shape.ball((0, 0, -31.0), 30.72, cut=True, melt=0.12)
    obj = build(name, shape, detail=0.11, target=900, mat=m["matte"])
    paint(obj, lambda p: mix("#cfc8c4", "cloud", max(0, min(1, 0.25 + p.z * 0.9))))
    return obj


def flag(m) -> list[bpy.types.Object]:
    """Kit: a mast with a flag. The website waves the cloth with the real wind."""
    mast = tube("Mast", [(0, 0, 0), (0, 0, 4.4)], [0.06, 0.035], 8, m["wood"])
    paint(mast, "#e9dfca")
    knob = lathe("Knob", [(0, 4.38), (0.07, 4.44), (0, 4.52)], 10, m["metal"])
    paint(knob, "brass")
    nx, nz = 14, 6
    verts = [
        (0.05 + 1.5 * i / nx, 0, 3.42 + 0.9 * k / nz * (1 - 0.32 * i / nx) + 0.144 * i / nx)
        for i in range(nx + 1)
        for k in range(nz + 1)
    ]
    faces = [
        (i * (nz + 1) + k, (i + 1) * (nz + 1) + k, (i + 1) * (nz + 1) + k + 1, i * (nz + 1) + k + 1)
        for i in range(nx)
        for k in range(nz)
    ]
    cloth = mesh_object("Kit_FlagCloth", verts, faces, m["cloth"])
    paint(cloth, lambda p: "gold" if abs(p.z - 3.87) < 0.09 else "evergreen")
    return [join("Kit_Flag", [mast, knob]), cloth]


def tide_staff(m) -> bpy.types.Object:
    """A gauge in the water: every band is 25 cm, so the sea level can be read off it."""
    verts, faces, tones = [], [], []
    step = 0.25
    for k in range(16):
        z0, z1 = -1.5 + k * step, -1.5 + (k + 1) * step
        i = len(verts)
        for x, y in ((-0.13, -0.035), (0.13, -0.035), (0.13, 0.035), (-0.13, 0.035)):
            verts += [(x, y, z0), (x, y, z1)]
        faces += [
            (i, i + 2, i + 3, i + 1),
            (i + 2, i + 4, i + 5, i + 3),
            (i + 4, i + 6, i + 7, i + 5),
            (i + 6, i, i + 1, i + 7),
        ]
        tones += ["cream" if k % 2 else ("tile" if k % 4 == 0 else "evergreen")] * 8
    i = len(verts)
    verts += [(-0.13, -0.035, 2.5), (0.13, -0.035, 2.5), (0.13, 0.035, 2.5), (-0.13, 0.035, 2.5)]
    faces.append((i, i + 1, i + 2, i + 3))
    tones += ["cream"] * 4
    obj = mesh_object("TideStaff", verts, faces, m["paint"], smooth=False)
    index = iter(tones)
    paint(obj, lambda p: next(index))
    return obj


# ---------------------------------------------------------------- everything together


def build_harbour() -> dict:
    m = materials()
    land = headland(m)
    steps = stairs(m)
    tower, home, pier = lighthouse(m), house(m), jetty(m)
    staff = tide_staff(m)
    staff_at = JETTY_START.lerp(JETTY_END, 0.62) + Vector((1.5, 0.2, 0))
    staff.location = (staff_at.x, staff_at.y, 0)

    solid = join("Harbour", [steps, *tower["matte"], *home["matte"], *pier["matte"], staff])
    wood = join("Timber", [*home["wood"], *pier["wood"]])
    metal = join("Metal", [*tower["metal"], *pier["metal"]])
    glass = join("Glass", tower["glass"])
    windows = join("Windows", [*tower["window"], *home["window"]])
    bake_shade([land, solid, wood], strength=0.85, distance=2.2, rays=48, ground=False)
    lens = tower["lens"][0]
    lens.name = lens.data.name = "Lens"

    islet = basalt_islet(m)
    bake_shade([islet], strength=0.8, distance=1.4, ground=False)
    hills = [
        ridge("HillsNear", 105, -170, 190, 15, "#6f8f74", "#5f8069", 3.3, m),
        ridge("HillsFar", 165, -260, 280, 34, "#86a29a", "#7793a0", 8.1, m, 80),
    ]

    kit = [
        *lamp_post(m),
        *boat(m),
        *buoy(m),
        *palm(m),
        *palm(m, "Kit_PalmB", 4.4, -0.7, 11, 8),
        gull(m),
        tuft(m),
        cloud(m, "Kit_CloudA", 2),
        cloud(m, "Kit_CloudB", 9),
        *flag(m),
    ]

    anchors = {}

    def at(name, p, yaw=0.0, scale=1.0):
        e = empty(f"At_{name}", tuple(p))
        e.rotation_euler, e.scale = (0, 0, yaw), (scale,) * 3
        anchors[name] = e

    for i, p in enumerate(pier["lamps"]):
        at(f"Lamp_{i}", p, pier["yaw"] + math.pi)
    slots = [
        ((-3.35, -4.4), 0.32),
        ((1.0, -3.9), 0.3),
        ((-4.35, -7.6), 0.26),
        ((0.15, -7.4), 0.36),
        ((3.4, -1.9), 1.25),
        ((-5.2, -1.2), -0.5),
        ((4.6, -5.6), 0.9),
        ((-7.4, -5.0), 0.1),
    ]
    for i, ((x, y), yaw) in enumerate(slots):
        at(f"Boat_{i}", (x, y, 0), yaw)
    for i, (x, y) in enumerate(((-9.5, -9.5), (6.2, -10.5), (13.5, -5.5))):
        at(f"Buoy_{i}", (x, y, 0), i * 1.1)
    surface = lambda x, y: next(
        (land.matrix_world @ hit[1]).z for hit in [land.ray_cast((x, y, 30), (0, 0, -1))] if hit[0]
    )
    for i, (x, y, yaw, scale, kind) in enumerate(
        (
            (0.9, 8.6, 0.3, 1.0, "A"),
            (2.4, 9.6, 2.4, 0.9, "B"),
            (7.6, 9.4, 1.2, 1.12, "A"),
            (-2.6, 7.6, 2.9, 0.92, "A"),
            (13.8, 9.8, 0.5, 0.95, "B"),
            (15.8, 12.2, 1.9, 1.1, "A"),
            (19.4, 12.8, 3.6, 1.0, "A"),
            (17.6, 9.2, 5.2, 0.85, "B"),
            (22.4, 13.6, 0.9, 0.95, "B"),
            (-4.6, 8.4, 4.2, 0.8, "B"),
        )
    ):
        at(f"Palm{kind}_{i}", (x, y, surface(x, y) - 0.12), yaw, scale)
    at("Lens", tower["lens_at"])
    at("Gallery", tower["gallery_at"])
    at("Flag", (13.4, 4.4, surface(13.4, 4.4)), 0)
    at("Door", home["door_at"])
    at("HouseLamp", home["lamp_at"])
    at("Bell", pier["bell_at"])
    at("LifeRing", pier["ring_at"])
    at("Tide", (staff_at.x, staff_at.y, 0))
    # the way home: from the end of the jetty, up the steps, to the door
    ahead = (JETTY_END - JETTY_START).normalized()
    path = [
        JETTY_END - ahead * 1.6,
        JETTY_START.lerp(JETTY_END, 0.5),
        JETTY_START + ahead * 0.3,
        Vector((1.15, 2.05, 1.2)),
        Vector((3.35, 5.0, 3.12)),
        Vector((4.1, 4.75, 3.14)),
        home["door_at"],
    ]
    for i, p in enumerate(path):
        at(f"Path_{i}", p)
    rng = random.Random(11)
    placed = 0
    while placed < 130:
        x, y = rng.uniform(-1, 21), rng.uniform(2.8, 16)
        hit = land.ray_cast((x, y, 30), (0, 0, -1))
        near = min(
            (Vector((x, y)) - HOUSE.xy).length - 2.9, (Vector((x, y)) - TOWER.xy).length - 2.6
        )
        if not hit[0] or hit[2].z < 0.8 or hit[1].z < 1.9 or near < 0:
            continue
        at(
            f"Tuft_{placed}",
            hit[1] - Vector((0, 0, 0.03)),
            rng.uniform(0, 6.28),
            rng.uniform(0.7, 1.35),
        )
        placed += 1
    static = [land, solid, wood, metal, glass, windows, lens, islet, *hills]
    return {"static": static, "kit": kit, "anchors": list(anchors.values())}


def place_kit(scene: dict) -> list[bpy.types.Object]:
    """Copies of the kit at their places, only to look at the scene in Blender."""
    kits = {o.name: o for o in scene["kit"]}
    copies = []
    which = {
        "Lamp": ["Kit_Lamp", "Kit_LampMetal", "Kit_LampGlow"],
        "Boat": ["Kit_Boat", "Kit_BoatBand", "Kit_BoatWood", "Kit_BoatMetal", "Kit_BoatGlow"],
        "Buoy": ["Kit_Buoy", "Kit_BuoyBand", "Kit_BuoyBelt", "Kit_BuoyMetal", "Kit_BuoyGlow"],
        "PalmA": ["Kit_Palm", "Kit_PalmLeaf"],
        "PalmB": ["Kit_PalmB", "Kit_PalmBLeaf"],
        "Tuft": ["Kit_Tuft"],
        "Flag": ["Kit_Flag", "Kit_FlagCloth"],
    }
    for anchor in scene["anchors"]:
        kind = anchor.name.split("_")[1]
        for name in which.get(kind, []):
            c = bpy.data.objects.new(f"Look_{name}", kits[name].data)
            bpy.context.scene.collection.objects.link(c)
            c.matrix_world = Matrix.LocRotScale(
                anchor.location, anchor.rotation_euler, anchor.scale
            )
            copies.append(c)
    for o in scene["kit"]:
        o.hide_render = True
    return copies


__all__ = ["build_harbour", "materials", "place_kit", "vertices"]
