"""Builds the companion in Blender from the fields in ``dogform.py``.

blender --background --factory-startup --python scripts/pets/dog.py -- <job>

clay [views]   quick look at the shape            mesh [views]  the triangles
make           mesh, skin weights, coat layout    look [views]  the finished animal in a studio
clips [names]  a sheet of its movements           export        assets/exports/pets/dog.glb for the website
save           assets/blender/pets/dog.blend, the editable file
Between make and export: python scripts/pets/dogcoat.py paints the coat, pictures.py makes the small files.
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
import dogrig  # noqa: E402

PREVIEWS = ROOT / "assets" / "exports" / "previews"


def surface(field, low, high, step, block=24):
    """The surface of a field as (points, faces); only blocks the surface can touch are evaluated."""
    low, high = np.asarray(low, float), np.asarray(high, float)
    n = np.ceil((high - low) / step / block).astype(int)
    size = block * step
    c = [low[i] + (np.arange(n[i]) + 0.5) * size - 0.5 * step for i in range(3)]
    g = np.meshgrid(*c, indexing="ij")
    middle = field([a.astype(np.float32) for a in g])
    take = np.argwhere(np.abs(middle) < size * 1.3)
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
    return pts * step + low, quads.tolist() + tris.tolist()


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
    "face": ((0.0, -1.25, 0.58), (0, -0.40, 0.57), 98),
    "face3": ((0.52, -1.08, 0.63), (0, -0.38, 0.575), 98),
    "profile": ((0.92, -0.40, 0.59), (0, -0.365, 0.575), 92),
    "mouth": ((0.34, -0.92, 0.49), (0, -0.41, 0.55), 115),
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
            location=form.head_at(form.EYE_AT * (s, 1, 1)),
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
    lo, hi = form.head_at(np.zeros(3)) + (-0.095, -0.175, -0.115), form.head_at(np.zeros(3)) + (0.095, 0.095, 0.155)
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


# ---------------------------------------------------------------- the mesh the website gets


def gradient(field, pts, h):
    g = np.zeros_like(pts)
    for i in range(3):
        e = np.zeros(3)
        e[i] = h
        g[:, i] = field([(pts[:, k] + e[k]).astype(np.float64) for k in range(3)]) - field([(pts[:, k] - e[k]).astype(np.float64) for k in range(3)])
    return g / (2 * h)


def settle(field, pts, steps=2, h=0.0004):
    """Moves points onto the exact surface."""
    for _ in range(steps):
        d = field([pts[:, k] for k in range(3)])
        g = gradient(field, pts, h)
        n2 = np.maximum((g * g).sum(1), 0.05)
        pts = pts - g * np.clip(d / n2, -0.002, 0.002)[:, None]
    return pts


def fineness(pts):
    """0 where triangles may be large, 1 where the shape is small and people look: the face, then the paws."""
    q = form.to_head(form.to_model([pts[:, i] for i in range(3)]))
    r = form.length(*q)
    head = 1 - dogrig.smooth(r, 120, 190)
    eyes = np.exp(-((form.length(np.abs(q[0]) - form.EYE_AT[0], q[1] - form.EYE_AT[1], q[2] - form.EYE_AT[2]) / 20) ** 4))
    nose = np.exp(-((form.length(q[0], q[1] + 146, q[2] + 4) / 20) ** 4))
    lips = np.exp(-((form.length(q[0] * 0.4, (q[1] + 85) * 0.4, q[2] + 30) / 24) ** 4))
    paws = (1 - dogrig.smooth(pts[:, 2], 0.04, 0.07)) * 0.45
    return np.clip(np.maximum.reduce([head * 0.55, eyes, nose * 0.95, lips * 0.85, paws]), 0, 1)


def unfold(ob, field):
    """Triangles that were folded over while thinning out: their corners are evened out, the last ones collapsed."""
    me = ob.data
    for turn in range(14):
        p = points(ob)
        me.calc_loop_triangles()
        tri = np.empty(len(me.loop_triangles) * 3, np.int64)
        me.loop_triangles.foreach_get("vertices", tri)
        tri = tri.reshape(-1, 3)
        a, b, c = (p[tri[:, i]] for i in range(3))
        n = np.cross(b - a, c - a)
        size = np.linalg.norm(n, axis=1)
        way = gradient(field, (a + b + c) / 3, 0.0008)
        way /= np.maximum(np.linalg.norm(way, axis=1, keepdims=True), 1e-9)
        side = (n * way).sum(1) / np.maximum(size, 1e-12)
        side *= np.sign(np.median(side))
        long = np.maximum.reduce([np.linalg.norm(b - a, axis=1), np.linalg.norm(c - b, axis=1), np.linalg.norm(a - c, axis=1)])
        bad = (side < 0.45) | (size < 0.03 * long * long)
        if turn in (0, 13) or not bad.any():
            print("folded triangles", int(bad.sum()), flush=True)
        if not bad.any():
            break
        if turn % 4 == 3:  # still folded: take the shortest edge out
            import bmesh

            bm = bmesh.new()
            bm.from_mesh(me)
            bm.verts.ensure_lookup_table()
            edges = set()
            for f in np.nonzero(bad)[0]:
                v = [bm.verts[int(i)] for i in tri[f]]
                pairs = [bm.edges.get((v[i], v[(i + 1) % 3])) for i in range(3)]
                pairs = [e for e in pairs if e]
                if pairs:
                    edges.add(min(pairs, key=lambda e: e.calc_length()))
            bmesh.ops.collapse(bm, edges=list(edges), uvs=False)
            bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
            bm.to_mesh(me)
            bm.free()
            me.validate()
            continue
        move = np.zeros(len(p), bool)
        move[tri[bad].ravel()] = True
        total, count = np.zeros_like(p), np.zeros(len(p))
        for i in range(3):
            for j in range(3):
                if i != j:
                    np.add.at(total, tri[:, i], p[tri[:, j]])
                    np.add.at(count, tri[:, i], 1)
        p[move] += 0.7 * (total[move] / np.maximum(count[move], 1)[:, None] - p[move])
        p[move] = settle(field, p[move])
        me.vertices.foreach_set("co", p.astype(np.float32).ravel())
        me.update()


def build_mesh(target=17000):
    t = time.time()
    field = lambda p: form.dog(p)
    pts, faces = surface(field, (-0.16, -0.60, -0.01), (0.16, 0.42, 0.80), 0.0014)
    print("volume", len(pts), round(time.time() - t, 1), flush=True)
    ob = to_object("Deepu", pts, faces)
    p = np.empty(len(ob.data.vertices) * 3, np.float32)
    ob.data.vertices.foreach_get("co", p)
    w = fineness(p.reshape(-1, 3).astype(float))
    group = ob.vertex_groups.new(name="fine")
    for level in np.unique(np.round(w, 2)):
        group.add(np.nonzero(np.round(w, 2) == level)[0].tolist(), float(level), "REPLACE")
    triangles = sum(len(f) - 2 for f in faces)
    mod = ob.modifiers.new("fewer", "DECIMATE")
    mod.ratio = target / triangles
    mod.vertex_group = "fine"
    mod.invert_vertex_group = True
    mod.vertex_group_factor = 0.006
    mod.use_symmetry = True
    mod.symmetry_axis = "X"
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.modifier_apply(modifier="fewer")
    ob.vertex_groups.clear()
    me = ob.data
    n = len(me.vertices)
    p = np.empty(n * 3, np.float32)
    me.vertices.foreach_get("co", p)
    p = settle(field, p.reshape(-1, 3).astype(float))
    me.vertices.foreach_set("co", p.astype(np.float32).ravel())
    me.update()
    unfold(ob, field)
    n = len(me.vertices)
    print("mesh", n, "points", len(me.polygons), "faces", round(time.time() - t, 1), flush=True)
    return ob


# ---------------------------------------------------------------- joints, skin and the layout of the coat


def skeleton():
    data = bpy.data.armatures.new("Deepu")
    rig = bpy.data.objects.new("Rig", data)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for name, (parent, head, tail, own) in dogrig.BONES.items():
        bone = data.edit_bones.new(name)
        bone.head, bone.tail, bone.use_deform = head, tail, own
        bone.parent = data.edit_bones[parent] if parent else None
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def points(ob):
    p = np.empty(len(ob.data.vertices) * 3, np.float32)
    ob.data.vertices.foreach_get("co", p)
    return p.reshape(-1, 3).astype(float)


def bind(ob, rig):
    """Skin weights: Blender's heat method for the body, the shapes themselves for the face. Returns (names, weights)."""
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    names = list(dogrig.BONES)
    w = np.zeros((len(ob.data.vertices), len(names)))
    column = {g.index: names.index(g.name) for g in ob.vertex_groups}
    for v in ob.data.vertices:
        for g in v.groups:
            w[v.index, column[g.group]] = g.weight
    # the curled tail hangs over the back, which must not follow its end
    p = points(ob)
    line = form.from_model(form.spline(form.TAIL, 60)[:, :3])
    away = np.sqrt(((p[:, None] - line[None]) ** 2).sum(-1)).min(1)
    for i in range(2, 7):
        w[:, names.index(f"tail{i}")] *= 1 - dogrig.smooth(away, 0.034, 0.05)
    empty = w.sum(1) < 1e-4
    print("without weight:", int(empty.sum()), flush=True)
    if empty.any():
        full = np.nonzero(~empty)[0]
        for i in np.nonzero(empty)[0]:
            w[i] = w[full[np.argmin(((p[full] - p[i]) ** 2).sum(1))]]
    # the head itself is stiff
    q = form.to_head(form.to_model([p[:, i] for i in range(3)]))
    stiff = 1 - dogrig.smooth(form.length(q[0], q[1] * 0.8 + 18, q[2] - 6), 62, 96)
    ears = q[2] > 40
    stiff = np.where(ears & (form.length(*q) < 190), 1.0, stiff)
    w /= w.sum(1, keepdims=True)
    head = names.index("head")
    w *= (1 - stiff)[:, None]
    w[:, head] += stiff
    face = dogrig.face_weights(p)
    total = np.minimum(sum(face.values()), 1.0)
    w *= (1 - total)[:, None]
    for name, part in face.items():
        w[:, names.index(name)] += part * np.where(total > 0, total / np.maximum(sum(face.values()), 1e-9), 0)
    # four bones for each point at most
    small = np.argsort(w, 1)[:, :-4]
    np.put_along_axis(w, small, 0, 1)
    w[w < 0.012] = 0
    w /= w.sum(1, keepdims=True)
    ob.vertex_groups.clear()
    for k, name in enumerate(names):
        group = ob.vertex_groups.new(name=name)
        for i in np.nonzero(w[:, k])[0]:
            group.add([int(i)], float(w[i, k]), "REPLACE")
    return names, w


def close_mouth(p, jaw):
    """The mouth was drawn open so that both lips exist; the figure at rest has it shut."""
    q = np.stack(form.to_head(form.to_model([p[:, i] for i in range(3)])), -1)
    shut = np.stack(form.spin([q[:, 0], q[:, 1], q[:, 2]], form.JAW_AT, form.GAPE * 0.97), -1)
    return form.head_at(q + (shut - q) * jaw[:, None]) * (jaw > 0)[:, None] + p * (jaw <= 0)[:, None]


SEGMENTS = ["headL", "headR", "bodyL", "bodyR", "mouthU", "mouthD", "earLo", "earLi", "earRo", "earRi", "tailL", "tailR"]
SEGMENTS += ["nose"]
SEGMENTS += [f"{leg}{side}{part}" for leg in ("front", "hind") for side in "LR" for part in ("Out", "In", "Sole")]


def segments(ob, names, w, open_pts):
    """Which piece of the coat each face belongs to; the cuts between them lie where nobody looks."""
    me = ob.data
    n = len(me.polygons)
    tri = np.empty(n * 3, np.int64)
    me.polygons.foreach_get("vertices", tri)
    tri = tri.reshape(-1, 3)
    c = open_pts[tri].mean(1)
    e1, e2 = open_pts[tri[:, 1]] - open_pts[tri[:, 0]], open_pts[tri[:, 2]] - open_pts[tri[:, 0]]
    normal = np.cross(e1, e2)
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-12)
    fw = w[tri].mean(1)
    of = lambda *bones: sum(fw[:, names.index(b)] for b in bones)
    left = c[:, 0] > 0
    seg = np.where(left, SEGMENTS.index("bodyL"), SEGMENTS.index("bodyR"))
    q = form.to_head(form.to_model([c[:, i] for i in range(3)]))
    head = (of("head", "jaw", "lidUL", "lidUR", "lidDL", "lidDR", "browL", "browR", "earL", "earR") + of("neck2") * 0.5) > 0.5
    seg = np.where(head, np.where(left, 0, 1), seg)
    # inside the mouth
    jaw = of("jaw")
    closed = form.spin(q, form.JAW_AT, form.GAPE)
    r = [q[i] + (closed[i] - q[i]) * jaw for i in range(3)]
    near = (form.length(*q) < 175) & (q[2] < 5)
    depth = np.where(near, form.skull([np.where(near, x, 500.0) for x in r], gape=0.0, solid=True), 0)
    inside = depth < -3.2
    seg = np.where(inside, np.where(jaw > 0.5, SEGMENTS.index("mouthD"), SEGMENTS.index("mouthU")), seg)
    m = [np.abs(q[0]), q[1], q[2]]
    pad = np.minimum(form.ball(m, (0, -143.0, -6), (14.6, 12.0, 10.6)), form.ball(m, (9.0, -143.0, -9.5), (7.2, 9.4, 7.0)))
    seg = np.where((form.length(*q) < 190) & (pad < 1.2), SEGMENTS.index("nose"), seg)
    for side, s in (("L", 1), ("R", -1)):
        ear = of(f"ear{side}", f"earTip{side}") > 0.62
        front = normal @ (np.array([0.42 * s, -0.90, 0.0]))
        seg = np.where(ear, np.where(front > 0.15, SEGMENTS.index(f"ear{side}i"), SEGMENTS.index(f"ear{side}o")), seg)
        for leg, bones in (("front", ("arm", "fore", "hand", "toes")), ("hind", ("shank", "foot", "pads"))):
            on = of(*[b + side for b in bones]) > 0.55
            joints = [dogrig.BONES[b + side] for b in bones]
            pts = np.array([joints[0][1], *[j[2] for j in joints]])
            axis = np.interp(c[:, 2], pts[::-1, 2], pts[::-1, 0])
            out = (c[:, 0] - axis) * s > 0
            sole = (normal[:, 2] < -0.55) & (c[:, 2] < 0.022)
            seg = np.where(on, np.where(sole, SEGMENTS.index(f"{leg}{side}Sole"), np.where(out, SEGMENTS.index(f"{leg}{side}Out"), SEGMENTS.index(f"{leg}{side}In"))), seg)
    tail = of(*[f"tail{i}" for i in range(1, 7)]) > 0.6
    line = form.from_model(form.spline(form.TAIL, 60)[:, :3])
    nearest = np.argmin(((c[:, None, 1:] - line[None, :, 1:]) ** 2).sum(-1), 1)
    seg = np.where(tail, np.where(c[:, 0] > line[nearest, 0], SEGMENTS.index("tailL"), SEGMENTS.index("tailR")), seg)
    # neighbours decide for lone faces
    edges = {}
    for f, t in enumerate(tri):
        for a, b in ((0, 1), (1, 2), (2, 0)):
            edges.setdefault((min(t[a], t[b]), max(t[a], t[b])), []).append(f)
    pairs = np.array([v for v in edges.values() if len(v) == 2])
    for _ in range(6):
        votes = np.zeros((n, len(SEGMENTS)))
        np.add.at(votes, (pairs[:, 0], seg[pairs[:, 1]]), 1)
        np.add.at(votes, (pairs[:, 1], seg[pairs[:, 0]]), 1)
        votes[np.arange(n), seg] += 0.9
        seg = votes.argmax(1)
    border = lambda: {k for k, v in edges.items() if len(v) != 2 or seg[v[0]] != seg[v[1]]}
    # crumbs join the piece around them
    for _ in range(4):
        part = islands(tri, border())
        few = np.bincount(part)[part] < 24
        if not few.any():
            break
        votes = np.zeros((part.max() + 1, len(SEGMENTS)))
        for a, b in ((0, 1), (1, 0)):
            on = few[pairs[:, a]] & (part[pairs[:, a]] != part[pairs[:, b]])
            np.add.at(votes, (part[pairs[on, a]], seg[pairs[on, b]]), 1)
        move = few & (votes[part].sum(1) > 0)
        seg = np.where(move, votes[part].argmax(1), seg)
    return seg, border(), tri, normal


GROW = {"nose": 2.2, "head": 1.75, "ear": 1.25, "mouth": 0.8, "front": 1.05, "hind": 1.0, "tail": 0.95, "body": 1.0}


def islands(tri, cuts):
    """A number for each face: the same for faces that hang together without crossing a cut."""
    root = np.arange(len(tri))

    def find(i):
        while root[i] != i:
            root[i] = root[root[i]]
            i = root[i]
        return i

    seen = {}
    for f, t in enumerate(tri):
        for a, b in ((0, 1), (1, 2), (2, 0)):
            k = (min(t[a], t[b]), max(t[a], t[b]))
            if k in cuts:
                continue
            if k in seen:
                root[find(f)] = find(seen[k])
            else:
                seen[k] = f
    return np.unique([find(i) for i in range(len(tri))], return_inverse=True)[1]


def unwrap(ob, seg, cuts, tri, p):
    me = ob.data
    for e in me.edges:
        e.use_seam = (min(e.vertices), max(e.vertices)) in cuts
    me.uv_layers.new(name="UVMap")
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=0.002)
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers[0].data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 3, 2)
    # every piece at the same scale; the few that did not unfold are laid flat as they are
    e1, e2 = p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]]
    cross = np.cross(e1, e2)
    real = np.linalg.norm(cross, axis=1) / 2
    part, uv = islands(tri, cuts), np.nan_to_num(uv.astype(float), nan=0.0, posinf=0.0, neginf=0.0)
    x, y = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]
    drawn = np.abs(x[:, 0] * y[:, 1] - x[:, 1] * y[:, 0]) / 2
    flat = 0
    for k in range(part.max() + 1):
        on = part == k
        share = drawn[on].sum() / max(real[on].sum(), 1e-12)
        each = drawn[on] / np.maximum(real[on], 1e-12) / max(share, 1e-12)
        bad = not np.isfinite(share) or share < 1e-9 or on.sum() < 4 or np.quantile(each, 0.9) > 14 or (each.max() > 60 and on.sum() < 300)
        if on.sum() > 40 or bad:
            print("  piece", k, SEGMENTS[seg[np.argmax(on)]], int(on.sum()), "faces, stretch up to", round(float(np.nan_to_num(each).max()), 1), "flat" if bad else "", flush=True)
        if bad:
            n = cross[on].sum(0)
            n /= max(np.linalg.norm(n), 1e-12)
            a = np.cross(n, [0.3, 0.2, 0.93])
            a = a / np.linalg.norm(a) if np.linalg.norm(a) > 1e-9 else np.array([1.0, 0, 0])
            corners = p[tri[on]]
            uv[on] = np.stack([corners @ a, corners @ np.cross(n, a)], -1)
            flat += 1
        else:
            uv[on] /= np.sqrt(share)
    print("pieces", part.max() + 1, "laid flat", flat, flush=True)
    scale = np.array([next(v for k, v in GROW.items() if SEGMENTS[s].startswith(k)) for s in seg])
    uv = (uv * scale[:, None, None]).astype(np.float32)
    me.uv_layers[0].data.foreach_set("uv", uv.ravel())
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="FRACTION", margin=0.0035, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers[0].data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 3, 2)
    a, b = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]
    print("coat layout uses", round(float(np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]).sum() / 2), 3), "of the square", flush=True)
    return uv


def vertex_normals(field, pts):
    g = gradient(field, pts, 0.0008)
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)


CACHE = ROOT / "assets" / "textures" / "pets" / "dog"


def face_shapes(opened, shut, jaw):
    """How far each point moves for a smile, a frown and rounded lips (from the mouth at rest)."""
    out = {}
    q = np.stack(form.to_head(form.to_model([opened[:, i] for i in range(3)])), -1)
    near = np.linalg.norm(q, axis=1) < 170
    for name, much in (("smile", 1.0), ("frown", -0.8)):
        p = settle(lambda v, much=much: form.dog(v, smile=much), opened, steps=4)
        out[name] = (close_mouth(p, jaw) - shut) * near[:, None]
    r = np.stack(form.spin([q[:, 0], q[:, 1], q[:, 2]], form.JAW_AT, form.GAPE * 0.97), -1)
    at = q + (r - q) * jaw[:, None]
    line = np.interp(at[:, 1], *form.LIPS.T)
    lips = np.exp(-(((at[:, 2] - line) / 9.0) ** 2)) * dogrig.smooth(-at[:, 1], 28, 52) * near
    pushed = at + np.stack([-0.20 * at[:, 0] * lips, -7.0 * lips * dogrig.smooth(at[:, 1], -128, -60), 0 * lips], -1)
    out["round"] = (form.head_at(pushed) - form.head_at(at)) * near[:, None]
    for k, v in out.items():
        v[np.linalg.norm(v, axis=1) < 0.00005] = 0
        print("shape", k, "moves", int((np.abs(v).sum(1) > 0).sum()), "points, at most", round(float(np.linalg.norm(v, axis=1).max() * 1000), 1), "mm", flush=True)
    return out


def open_sky(pts, normal, tri, rays=72, reach=0.45):
    """How much of its surroundings each point sees past the animal's own body (0 to 1, by the cosine)."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    tree = BVHTree.FromPolygons([Vector(p) for p in pts], [tuple(map(int, t)) for t in tri])
    k = np.arange(rays) + 0.5
    r, a = np.sqrt(k / rays), k * math.pi * (3 - math.sqrt(5))
    local = np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - r * r)], -1)
    out = np.zeros(len(pts))
    for i, (p, n) in enumerate(zip(pts, normal, strict=True)):
        side = np.cross(n, [0.13, 0.31, 0.94])
        side /= np.linalg.norm(side)
        way = local @ np.stack([side, np.cross(n, side), n])
        start = Vector(p + n * 0.0015)
        seen = 0.0
        for d in way:
            far = tree.ray_cast(start, Vector(d), reach)[3]
            seen += 1.0 if far is None else min(1.0, (far / reach) ** 1.5) * 0.6
        out[i] = seen / rays
    return out


def make():
    ob = build_mesh()
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.mesh.dissolve_degenerate(threshold=0.00002)
    bpy.ops.mesh.delete_loose()
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.object.mode_set(mode="OBJECT")
    ob.data.validate()
    rig = skeleton()
    names, w = bind(ob, rig)
    opened = points(ob)
    normal = vertex_normals(form.dog, opened)
    shut = close_mouth(opened, w[:, names.index("jaw")])
    seg, cuts, tri, flat = segments(ob, names, w, opened)
    uv = unwrap(ob, seg, cuts, tri, opened)
    CACHE.mkdir(parents=True, exist_ok=True)
    shapes = face_shapes(opened, shut, w[:, names.index("jaw")])
    sky = open_sky(shut, normal, tri)
    np.savez_compressed(CACHE / "mesh.npz", **{f"shape_{k}": v for k, v in shapes.items()}, names=np.array(names), weights=w, open=opened, shut=shut, sky=sky, normal=normal, tri=tri, uv=uv, seg=seg, segments=np.array(SEGMENTS))
    print({SEGMENTS[i]: int(n) for i, n in enumerate(np.bincount(seg, minlength=len(SEGMENTS)))}, flush=True)


# ---------------------------------------------------------------- the whole animal


def material(name, **values):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    for k, v in values.items():
        b.inputs[k.replace("_", " ")].default_value = v
    return m


def coat_material(coat):
    m = material("Coat", Roughness=0.72)
    t = m.node_tree
    b = t.nodes["Principled BSDF"]
    for name, space, to in ((f"{coat}-color.png", "sRGB", "Base Color"), ("detail.png", "Non-Color", None)):
        node = t.nodes.new("ShaderNodeTexImage")
        node.image = bpy.data.images.load(str(CACHE / name))
        node.image.colorspace_settings.name = space
        if to:
            t.links.new(node.outputs[0], b.inputs[to])
            continue
        split = t.nodes.new("ShaderNodeSeparateColor")
        join = t.nodes.new("ShaderNodeCombineColor")
        bump = t.nodes.new("ShaderNodeNormalMap")
        t.links.new(node.outputs[0], split.inputs[0])
        t.links.new(split.outputs[0], join.inputs[0])
        t.links.new(split.outputs[1], join.inputs[1])
        join.inputs[2].default_value = 0.95
        t.links.new(join.outputs[0], bump.inputs["Color"])
        t.links.new(bump.outputs[0], b.inputs["Normal"])
    return m


def outward(part):
    """Turns the triangles of a closed part round when they look inwards."""
    p, t = np.asarray(part["points"], float), np.asarray(part["triangles"], int)
    q = p - p.mean(0)
    volume = (q[t[:, 0]] * np.cross(q[t[:, 1]], q[t[:, 2]])).sum()
    part["triangles"] = t if volume > 0 else t[:, ::-1]
    return part


def add(name, part, rig, mat, smooth=True):
    ob = to_object(name, part["points"], [list(map(int, t)) for t in part["triangles"]])
    me = ob.data
    me.polygons.foreach_set("use_smooth", np.full(len(me.polygons), smooth))
    loops = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get("vertex_index", loops)
    if part.get("uv") is not None:
        me.uv_layers.new(name="UVMap").data.foreach_set("uv", np.asarray(part["uv"], np.float32)[loops].ravel())
    if part.get("colours") is not None:
        c = np.ones((len(me.vertices), 4), np.float32)
        c[:, : part["colours"].shape[1]] = part["colours"]
        me.color_attributes.new("Color", "FLOAT_COLOR", "POINT").data.foreach_set("color", c.ravel())
    if part.get("normals") is not None:
        me.normals_split_custom_set_from_vertices(np.asarray(part["normals"]).tolist())
    me.materials.append(mat)
    for bone, w in part["weights"].items():
        group = ob.vertex_groups.new(name=bone)
        for v in np.nonzero(w > 0.004)[0]:
            group.add([int(v)], float(w[v]), "REPLACE")
    ob.modifiers.new("Rig", "ARMATURE").object = rig
    ob.parent = rig
    return ob


def tongue(rig, mat):
    lo, hi = form.head_at(np.array([-22.0, -150, -60])), form.head_at(np.array([22.0, 10, -10]))
    pts, faces = surface(lambda p: form.tongue_field(p, gape=0.0), np.minimum(lo, hi) - 0.01, np.maximum(lo, hi) + 0.01, 0.0011)
    ob = to_object("Tongue", pts, faces)
    mod = ob.modifiers.new("fewer", "DECIMATE")
    mod.ratio = 420 / sum(len(f) - 2 for f in faces)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier="fewer")
    p = points(ob)
    tri = [list(f.vertices) for f in ob.data.polygons]
    bpy.data.objects.remove(ob)
    q = np.stack(form.to_head(form.to_model([p[:, i] for i in range(3)])), -1)
    free, tip = dogrig.smooth(-q[:, 1], 40, 92), dogrig.smooth(-q[:, 1], 93, 111)
    shade = np.clip(0.75 + 0.25 * np.exp(-((q[:, 0] / 6) ** 2)) * -1 + 0.2, 0.5, 1)[:, None]
    colour = np.array([0.72, 0.30, 0.30]) * shade
    return add("Tongue", {"points": p, "triangles": [t for f in tri for t in ([f[:3]] if len(f) == 3 else [f[:3], [f[0], f[2], f[3]]])], "colours": colour, "weights": {"jaw": 1 - free, "tongue": free * (1 - tip), "tongueTip": free * tip}}, rig, mat)


def assemble(coat="fawn"):
    import doggear as gear

    d, k = np.load(CACHE / "mesh.npz"), np.load(CACHE / "skin.npz")
    names, w = [str(n) for n in d["names"]], d["weights"]
    rig = skeleton()
    for bone in rig.data.bones:
        bone.use_deform = True
    jaw = w[:, names.index("jaw")]
    turn = form.GAPE * 0.97 * jaw  # the normals of the lower jaw turn with it
    n = d["normal"].copy()
    c, s = np.cos(turn), np.sin(turn)
    n[:, 1], n[:, 2] = n[:, 1] * c + n[:, 2] * s, n[:, 2] * c - n[:, 1] * s
    marks = np.stack([k["fur"], k["wet"], k["thin"], d["sky"]], -1)
    body = add("Body", {"points": d["shut"], "triangles": d["tri"], "normals": n, "colours": marks, "weights": {b: w[:, i] for i, b in enumerate(names)}}, rig, coat_material(coat))
    uv = body.data.uv_layers.new(name="UVMap")
    loops = np.empty(len(body.data.loops), np.int64)
    body.data.loops.foreach_get("vertex_index", loops)
    corner = (d["tri"][:, None, :] == loops.reshape(-1, 3)[:, :, None]).argmax(2)  # Blender may start a triangle elsewhere
    uv.data.foreach_set("uv", np.take_along_axis(d["uv"].astype(np.float32), corner[:, :, None], 1).ravel())
    body.shape_key_add(name="Basis", from_mix=False)
    for name in ("smile", "frown", "round"):
        key = body.shape_key_add(name=name, from_mix=False)
        key.data.foreach_set("co", (d["shut"] + d[f"shape_{name}"]).astype(np.float32).ravel())
        key.value = 0.0
    flow = body.data.attributes.new("_FLOW", "FLOAT_VECTOR", "POINT")
    flow.data.foreach_set("vector", k["flow"].astype(np.float32).ravel())
    eye = material("Eye", Base_Color=(0.05, 0.02, 0.01, 1), Roughness=0.04)
    for side in "LR":
        add(f"Eye{side}", outward(gear.eye(side)), rig, eye)
    flesh = material("Bits", Roughness=0.35)
    colour = flesh.node_tree.nodes.new("ShaderNodeVertexColor")
    colour.layer_name = "Color"
    flesh.node_tree.links.new(colour.outputs[0], flesh.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
    add("Teeth", gear.teeth(), rig, flesh)
    add("Claws", gear.claws(), rig, flesh)
    tongue(rig, flesh)
    band, brass, glass = map(outward, gear.collar())
    for part in (band, brass, glass):
        part["weights"] = gear.follow(part["points"], d["shut"], w, names)
    for part in (brass, glass):  # stiff: as one piece
        for b in part["weights"]:
            part["weights"][b] = np.full(len(part["points"]), float(part["weights"][b].mean()))
    add("Collar", band, rig, material("Collar", Base_Color=(0.05, 0.16, 0.12, 1), Roughness=0.6))
    add("Brass", brass, rig, material("Brass", Base_Color=(0.75, 0.52, 0.22, 1), Metallic=1.0, Roughness=0.3))
    add("Lamp", glass, rig, material("Lamp", Base_Color=(1, 0.7, 0.35, 1), Emission_Color=(1, 0.62, 0.25, 1), Emission_Strength=9.0))
    return rig


def bake(rig, motion):
    """One action and one track for every movement."""
    from mathutils import Matrix

    bpy.context.scene.render.fps = motion.FPS
    rest = {b.name: np.array(b.matrix_local.to_3x3(), float) for b in rig.data.bones}
    rig.animation_data_create()
    for bone in rig.pose.bones:
        bone.rotation_mode = "QUATERNION"
    for clip in motion.CLIPS:
        frames, turns, moves, far = motion.tracks(clip, rest)
        action = bpy.data.actions.new(clip)
        rig.animation_data.action = action
        for bone, keys in turns.items():
            still = np.abs(keys - keys[0]).max() < 1e-6
            parts = [("rotation_quaternion", keys)] + ([("location", moves[bone])] if bone in moves else [])
            for path, values in parts:
                for i in range(values.shape[1]):
                    v = values[[0, -1], i] if still and path[0] == "r" else values[:, i]
                    at = np.linspace(0, frames, len(v))
                    curve = action.fcurve_ensure_for_datablock(rig, f'pose.bones["{bone}"].{path}', index=i, group_name=bone)
                    curve.keyframe_points.add(len(v))
                    curve.keyframe_points.foreach_set("co", np.stack([at, v], 1).ravel())
                    curve.keyframe_points.foreach_set("interpolation", [1] * len(v))  # straight lines
                    curve.update()
        rig.animation_data.action = None
        track = rig.animation_data.nla_tracks.new()
        track.name = clip
        strip = track.strips.new(clip, 0, action)
        strip.name = clip
        track.mute = True
        print(f"clip {clip} {frames} frames, legs stretched to {far:.2f}")
    return Matrix


def sheet(rig, motion, clips, columns=6, size=(300, 270), angle=38):
    """Small pictures of the movements, one row each."""
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    shade = scene.display.shading
    shade.light, shade.color_type, shade.show_cavity, shade.show_shadows = "STUDIO", "TEXTURE", True, True
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.view_settings.view_transform = "Standard"
    bpy.ops.mesh.primitive_plane_add(size=4)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.type, cam.data.ortho_scale = "ORTHO", 0.98
    a, up = math.radians(angle), math.radians(9)
    way = np.array([math.sin(a) * math.cos(up), -math.cos(a) * math.cos(up), math.sin(up)])
    from mathutils import Vector

    middle = Vector((0, -0.02, 0.33))
    cam.location = middle + Vector(way) * 3
    cam.rotation_euler = (-Vector(way)).to_track_quat("-Z", "Y").to_euler()
    path = PREVIEWS / "clip-frame.png"
    scene.render.filepath, scene.render.image_settings.file_format = str(path), "PNG"
    rows = []
    for clip in clips:
        for track in rig.animation_data.nla_tracks:
            track.mute = track.name != clip
        frames = max(2, round(motion.CLIPS[clip][1] * motion.FPS))
        row = []
        for c in range(columns):
            scene.frame_set(round(frames * c / columns))
            bpy.ops.render.render(write_still=True)
            image = bpy.data.images.load(str(path), check_existing=False)
            v = np.empty(size[0] * size[1] * 4, np.float32)
            image.pixels.foreach_get(v)
            row.append(v.reshape(size[1], size[0], 4))
            bpy.data.images.remove(image)
        rows.append(np.concatenate(row, 1))
    whole = np.concatenate(rows[::-1], 0)
    out = bpy.data.images.new("sheet", whole.shape[1], whole.shape[0])
    out.pixels.foreach_set(whole.ravel())
    out.filepath_raw, out.file_format = str(PREVIEWS / "dog-clips.png"), "PNG"
    out.save()
    path.unlink()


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
    if args[0] == "mesh":
        ob = build_mesh()
        m = bpy.data.materials.new("clay")
        m.use_nodes = True
        m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.42, 0.30, 0.21, 1)
        ob.data.materials.append(m)
        w = ob.modifiers.new("wire", "WIREFRAME")
        w.thickness, w.use_replace = 0.0006, False
        eyeballs()
        studio()
        for v in args[1:]:
            shoot("dog-mesh", v)
    if args[0] == "make":
        make()
    if args[0] == "look":
        coat = next((a[5:] for a in args if a.startswith("coat=")), "fawn")
        assemble(coat)
        studio(samples=64)
        for v in [a for a in args[1:] if "=" not in a] or ["side", "front", "three", "face", "face3", "profile"]:
            shoot(f"dog-{coat}", v)
    if args[0] == "clips":
        import dogmotion

        rig = assemble("fawn")
        for m in bpy.data.materials:
            pictures = [n for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image and "color" in n.image.name]
            if pictures:
                m.node_tree.nodes.active = pictures[0]
        bake(rig, dogmotion)
        given = {a.split("=")[0]: float(a.split("=")[1]) for a in args if "=" in a}  # angle=90 across=3 big=600
        big = int(given.get("big", 300))
        sheet(rig, dogmotion, [a for a in args[1:] if "=" not in a] or list(dogmotion.CLIPS), int(given.get("across", 6)), (big, big * 9 // 10), given.get("angle", 38))
    if args[0] == "save":  # the editable file: model, skeleton, movements, coat, a small studio
        import dogmotion

        rig = assemble("fawn")
        bake(rig, dogmotion)
        for track in rig.animation_data.nla_tracks:
            track.mute = track.name != "idle"
        for image in bpy.data.images:
            small = ROOT / "assets" / "exports" / "pets" / f"dog-{Path(image.filepath).stem}.webp"
            if image.filepath and small.exists():
                image.filepath = str(small)
                image.reload()
                image.pack()
        studio(samples=128)
        shoot("dog-save", "three")
        bpy.context.scene.frame_end = round(dogmotion.CLIPS["idle"][1] * dogmotion.FPS)
        out = ROOT / "assets" / "blender" / "pets" / "dog.blend"
        out.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(out), compress=True)
        print("saved", out.stat().st_size // 1024, "KB")
    if args[0] == "export":
        import dogmotion

        rig = assemble("fawn")
        bake(rig, dogmotion)
        out = ROOT / "assets" / "exports" / "pets"
        out.mkdir(parents=True, exist_ok=True)
        for m in bpy.data.materials:  # the website has its own materials: only the names count
            m.node_tree.nodes.clear()
        bpy.ops.object.select_all(action="SELECT")
        bpy.ops.export_scene.gltf(
            filepath=str(out / "dog.glb"), export_format="GLB", use_selection=True, export_apply=False, export_yup=True, export_skins=True, export_morph=True,
            export_morph_normal=False, export_animations=True, export_animation_mode="NLA_TRACKS", export_force_sampling=False, export_optimize_animation_size=True, export_attributes=True, export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_influence_nb=4, export_all_influences=False,
            export_texcoords=True, export_normals=True, export_tangents=False, export_materials="EXPORT", export_image_format="NONE", export_def_bones=False,
        )
        print("exported", (out / "dog.glb").stat().st_size // 1024, "KB")
