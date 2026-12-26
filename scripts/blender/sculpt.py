"""Soft shapes for characters, clouds and rock: a signed distance field, turned into a mesh.

A shape is a list of parts (ellipsoids, capsules) that melt into each other by a given amount. Each
part has a colour; colours blend where parts meet, or stay crisp when `edge` is small. The mesh comes
from OpenVDB, which ships with Blender.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import bpy
import numpy as np
import openvdb
from common import colour_layer, link, rgb
from mathutils import Euler


@dataclass
class Part:
    """One building block. `melt` is how softly it joins what is already there, in metres."""

    kind: str
    centre: tuple
    size: tuple | float
    colour: object = "limewash"
    end: tuple | None = None
    end_size: float | None = None
    turn: tuple = (0, 0, 0)
    melt: float = 0.05
    cut: bool = False
    paint_only: bool = False
    edge: float = 0.02
    grow: float = 0.0
    bone: str = ""


@dataclass
class Shape:
    parts: list[Part] = field(default_factory=list)

    def ball(self, centre, size, colour="limewash", **options) -> Shape:
        size = (size,) * 3 if isinstance(size, (int, float)) else size
        self.parts.append(Part("ball", centre, size, colour, **options))
        return self

    def limb(self, start, end, size, end_size=None, colour="limewash", **options) -> Shape:
        self.parts.append(
            Part(
                "limb",
                start,
                size,
                colour,
                end=end,
                end_size=size if end_size is None else end_size,
                **options,
            )
        )
        return self

    def mirrored(self, kind: str, *args, **options) -> Shape:
        """The same part on both sides of the body (x and -x)."""
        flip = lambda p: (-p[0], p[1], p[2])
        method = getattr(self, kind)
        method(*args, **options)
        turn = options.get("turn", (0, 0, 0))
        other = {**options, "turn": (turn[0], -turn[1], -turn[2])}
        if kind == "ball":
            method(flip(args[0]), *args[1:], **other)
        else:
            method(flip(args[0]), flip(args[1]), *args[2:], **other)
        return self


def distance(part: Part, p: np.ndarray) -> np.ndarray:
    if part.kind == "ball":
        turn = np.array(Euler(part.turn).to_matrix().transposed())
        q = (p - np.array(part.centre)) @ turn.T
        r = np.array(part.size) + part.grow
        k0 = np.linalg.norm(q / r, axis=-1)
        k1 = np.linalg.norm(q / (r * r), axis=-1)
        return np.where(k0 < 1e-6, -r.min(), k0 * (k0 - 1.0) / np.maximum(k1, 1e-6))
    a, b = np.array(part.centre), np.array(part.end)
    ab = b - a
    t = np.clip(((p - a) @ ab) / max(ab @ ab, 1e-9), 0, 1)
    radius = part.size + (part.end_size - part.size) * t + part.grow
    return np.linalg.norm(p - (a + t[..., None] * ab), axis=-1) - radius


def evaluate(shape: Shape, p: np.ndarray) -> np.ndarray:
    d = None
    for part in shape.parts:
        if part.paint_only:
            continue
        e = distance(part, p)
        if d is None:
            d = e
            continue
        k = max(part.melt, 1e-4)
        if part.cut:
            h = np.clip(0.5 - 0.5 * (d + e) / k, 0, 1)
            d = d * (1 - h) - e * h + k * h * (1 - h)
        else:
            h = np.clip(0.5 + 0.5 * (d - e) / k, 0, 1)
            d = d * (1 - h) + e * h - k * h * (1 - h)
    return d


def colours(shape: Shape, p: np.ndarray) -> np.ndarray:
    """Colour at each point: later parts win where they reach the surface."""
    out = None
    for part in shape.parts:
        if part.cut:
            continue
        c = (
            np.array(rgb(part.colour(p) if callable(part.colour) else part.colour))
            if not callable(part.colour)
            else np.array([rgb(part.colour(q)) for q in p])
        )
        if out is None:
            out = np.broadcast_to(c, (len(p), 3)).copy()
            continue
        d = distance(part, p)
        w = np.clip(0.5 - d / (2 * part.edge), 0, 1)
        w = (w * w * (3 - 2 * w))[:, None]
        out = out * (1 - w) + c * w
    return out


def build(
    name: str,
    shape: Shape,
    detail: float = 0.03,
    target: int = 4000,
    mat=None,
    parent=None,
    mirror: bool = False,
    adaptivity: float = 0.0,
) -> bpy.types.Object:
    """Mesh the shape. `detail` is the sampling step in metres, `target` the number of triangles."""
    low, high = np.full(3, np.inf), np.full(3, -np.inf)
    for part in shape.parts:
        if part.cut or part.paint_only:
            continue
        points = [np.array(part.centre)] + ([np.array(part.end)] if part.end is not None else [])
        reach = max(part.size) if part.kind == "ball" else max(part.size, part.end_size)
        for q in points:
            low, high = np.minimum(low, q - reach), np.maximum(high, q + reach)
    pad = 4 * detail
    low, high = low - pad, high + pad
    counts = np.ceil((high - low) / detail).astype(int) + 1
    axes = [low[i] + np.arange(counts[i]) * detail for i in range(3)]
    values = np.empty(counts, dtype=np.float32)
    for i, x in enumerate(axes[0]):
        yy, zz = np.meshgrid(axes[1], axes[2], indexing="ij")
        points = np.stack([np.full_like(yy, x), yy, zz], axis=-1)
        values[i] = evaluate(shape, points)
    grid = openvdb.FloatGrid(3 * detail)
    grid.copyFromArray(np.clip(values, -3 * detail, 3 * detail))
    points, triangles, quads = grid.convertToPolygons(isovalue=0.0, adaptivity=adaptivity)
    points = points * detail + low
    faces = [tuple(int(i) for i in f[::-1]) for f in quads] + [
        tuple(int(i) for i in f[::-1]) for f in triangles
    ]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points.tolist(), [], faces)
    mesh.validate()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    link(obj, parent)
    if mat is not None:
        mesh.materials.append(mat)
    # Pull the vertices onto the exact surface, then thin the mesh out.
    project(obj, shape)
    count = sum(len(f) - 2 for f in faces)
    if target and count > target:
        modifier = obj.modifiers.new("Thin", "DECIMATE")
        modifier.ratio = target / count
        if mirror:
            modifier.use_symmetry, modifier.symmetry_axis = True, "X"
        apply_modifiers(obj)
        project(obj, shape, steps=1)
    mesh = obj.data
    mesh.shade_smooth()
    recolour(obj, shape)
    if outward(obj) < 0:
        mesh.flip_normals()
    return obj


def snap(obj: bpy.types.Object, shape: Shape, reach: float) -> None:
    """Slide vertices onto the borders of painted patches, so the borders are smooth lines."""
    for part in shape.parts:
        if not part.paint_only:
            continue
        p = vertices(obj)
        d = distance(part, p)
        near = np.abs(d) < reach
        if not near.any():
            continue
        q = p[near]
        n = gradient(shape, q)
        g = (
            np.stack(
                [distance(part, q + e) - distance(part, q - e) for e in np.eye(3) * 1e-3], axis=-1
            )
            / 2e-3
        )
        g -= n * np.sum(g * n, axis=-1, keepdims=True)
        length = np.maximum(np.sum(g * g, axis=-1, keepdims=True), 0.15)
        p[near] = onto(shape, q - g * d[near][:, None] / length, steps=2)
        obj.data.vertices.foreach_set("co", p.astype(np.float32).ravel())
        obj.data.update()


def colour_corners(obj: bpy.types.Object, shape: Shape, shade: np.ndarray | None = None) -> None:
    """Colour every face corner from a point just inside its face: patches get clean borders."""
    mesh = obj.data
    for old in list(mesh.color_attributes):
        mesh.color_attributes.remove(old)
    layer = mesh.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    mesh.color_attributes.active_color = layer
    p = vertices(obj)
    corner = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get("vertex_index", corner)
    middle = np.empty((len(mesh.loops), 3))
    for face in mesh.polygons:
        middle[face.loop_start : face.loop_start + face.loop_total] = p[list(face.vertices)].mean(
            axis=0
        )
    c = colours(shape, p[corner] * 0.7 + middle * 0.3)
    if shade is not None:
        c = c * shade[corner]
    layer.data.foreach_set("color", np.hstack([c, np.ones((len(c), 1))]).astype(np.float32).ravel())


def bone_weights(
    shape: Shape, p: np.ndarray, soft: float = 0.028, most: int = 4
) -> tuple[list[str], np.ndarray]:
    """Skin weights from the sculpture itself: every part belongs to a bone, near joints they share."""
    names = sorted(
        {part.bone for part in shape.parts if part.bone and not part.cut and not part.paint_only}
    )
    d = np.full((len(p), len(names)), 9.0)
    for part in shape.parts:
        if part.bone and not part.cut and not part.paint_only:
            k = names.index(part.bone)
            d[:, k] = np.minimum(d[:, k], distance(part, p))
    w = np.exp(-(d - d.min(axis=1, keepdims=True)) / soft)
    order = np.argsort(-w, axis=1)
    for row, keep in enumerate(order):
        w[row, keep[most:]] = 0
    w[w < 0.02] = 0
    return names, w / w.sum(axis=1, keepdims=True)


def recolour(obj: bpy.types.Object, shape: Shape) -> None:
    layer = colour_layer(obj)
    c = colours(shape, vertices(obj))
    layer.data.foreach_set("color", np.hstack([c, np.ones((len(c), 1))]).astype(np.float32).ravel())


def vertices(obj: bpy.types.Object) -> np.ndarray:
    out = np.empty(len(obj.data.vertices) * 3, dtype=np.float32)
    obj.data.vertices.foreach_get("co", out)
    return out.reshape(-1, 3).astype(np.float64)


def gradient(shape: Shape, p: np.ndarray, h: float = 1e-3) -> np.ndarray:
    g = np.stack([evaluate(shape, p + d) - evaluate(shape, p - d) for d in np.eye(3) * h], axis=-1)
    return g / np.maximum(np.linalg.norm(g, axis=-1, keepdims=True), 1e-9)


def project(obj: bpy.types.Object, shape: Shape, steps: int = 2) -> None:
    p = vertices(obj)
    for _ in range(steps):
        p = p - gradient(shape, p) * np.clip(evaluate(shape, p), -0.05, 0.05)[:, None]
    obj.data.vertices.foreach_set("co", p.astype(np.float32).ravel())
    obj.data.update()


def onto(shape: Shape, p: np.ndarray, lift: float = 0.0, steps: int = 12) -> np.ndarray:
    """Move points onto the surface of the shape (`lift` metres above it)."""
    p = np.asarray(p, dtype=np.float64).copy()
    for _ in range(steps):
        p -= gradient(shape, p) * (evaluate(shape, p) - lift)[:, None]
    return p


def apply_modifiers(obj: bpy.types.Object) -> None:
    graph = bpy.context.evaluated_depsgraph_get()
    done = bpy.data.meshes.new_from_object(obj.evaluated_get(graph))
    old, name = obj.data, obj.data.name
    obj.modifiers.clear()
    obj.data = done
    bpy.data.meshes.remove(old)
    obj.data.name = name


def outward(obj: bpy.types.Object) -> float:
    """Positive when the faces point outwards (the signed volume of the mesh)."""
    obj.data.calc_loop_triangles()
    v = vertices(obj)
    tris = np.array([t.vertices for t in obj.data.loop_triangles])
    return float(np.einsum("ij,ij->i", v[tris[:, 0]], np.cross(v[tris[:, 1]], v[tris[:, 2]])).sum())
