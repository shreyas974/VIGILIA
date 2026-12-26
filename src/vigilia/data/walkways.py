"""Bengaluru's streets and paths as a small file for walking routes, plus transport stops.

Everything comes from the locked OpenStreetMap extract (`osm_india_southern`, ODbL). The app finds
routes on the device, so neither the start nor the destination is sent to a routing service.

    python -m vigilia.data.walkways

writes ``processed/web_models/bengaluru_walk.bin.gz`` and ``bengaluru_transport.json`` and prints
how much there is. File layout (little endian): ``VWG1``, a u32 length, that many bytes of JSON, zeros up
to a multiple of four, then the arrays named there in order.

* Only ways people may walk on: no motorways, nothing tagged ``foot=no`` or private.
* ``lit`` is what mappers wrote (1 yes, 2 no, 0 nobody said). It says nothing about a lamp working.
"""

from __future__ import annotations

import argparse
import gzip
import json
from pathlib import Path
from typing import Any

import numpy as np

from vigilia.data.paths import data_root, dataset_dir

BOX = (12.80, 77.44, 13.16, 77.80)  # south, west, north, east: the city and its edges
STEP = 1 / 180_000  # degrees: 0.6 m, so that 65,535 steps cover the box
WALKABLE = {
    "primary": 0, "primary_link": 0, "secondary": 0, "secondary_link": 0,
    "trunk": 0, "trunk_link": 0,
    "tertiary": 1, "tertiary_link": 1, "unclassified": 1, "residential": 2, "living_street": 2,
    "road": 2, "service": 3, "track": 3, "footway": 4, "pedestrian": 4, "path": 4, "steps": 4,
    "cycleway": 4,
}  # fmt: skip
CLASSES = ("main road", "connecting road", "residential street", "service road", "footpath")
SIMPLIFY = 5.0  # steps: about 3 m
SMALLEST_PART = 200  # crossings: islands smaller than this are left out


def inside(lat: float, lon: float) -> bool:
    """Whether a point is in the box."""
    return BOX[0] <= lat <= BOX[2] and BOX[1] <= lon <= BOX[3]


def walkable(tags: Any) -> int | None:
    """The class of a way people may walk on, or None."""
    kind = WALKABLE.get(tags.get("highway", ""))
    if kind is None or tags.get("area") == "yes":
        return None
    foot = tags.get("foot")
    if foot in {"no", "private", "use_sidepath"}:
        return None
    if tags.get("access") in {"no", "private"} and foot not in {"yes", "designated", "permissive"}:
        return None
    return None if tags.get("service") in {"parking_aisle", "drive-through"} else kind


def simplify(points: np.ndarray, tolerance: float = SIMPLIFY) -> np.ndarray:
    """Douglas-Peucker: the points that matter, ends included."""
    keep = np.zeros(len(points), dtype=bool)
    keep[[0, -1]] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        base = points[b] - points[a]
        away = points[a + 1 : b] - points[a]
        length = np.hypot(*base)
        off = (
            np.abs(base[0] * away[:, 1] - base[1] * away[:, 0]) / length
            if length
            else np.hypot(*away.T)
        )
        worst = int(np.argmax(off))
        if off[worst] > tolerance:
            middle = a + 1 + worst
            keep[middle] = True
            stack += [(a, middle), (middle, b)]
    return points[keep]


def read(
    pbf: Path,
) -> tuple[list[tuple[int, int, list[int], np.ndarray]], list[dict[str, Any]], dict[str, int]]:
    """The walkable ways in the box, the transport stops, and counts of what mappers recorded."""
    import osmium
    from osmium.filter import KeyFilter

    ways: list[tuple[int, int, list[int], np.ndarray]] = []
    counts = {"lit_yes": 0, "lit_no": 0, "lit_unknown": 0}
    for way in osmium.FileProcessor(str(pbf)).with_locations().with_filter(KeyFilter("highway")):
        if not isinstance(way, osmium.osm.Way):
            continue
        kind = walkable(way.tags)
        if kind is None:
            continue
        refs: list[int] = []
        places: list[tuple[float, float]] = []
        for node in way.nodes:  # the part inside the box, up to where the way first leaves it
            if node.location.valid() and inside(node.location.lat, node.location.lon):
                refs.append(node.ref)
                places.append((node.location.lat, node.location.lon))
            elif len(refs) > 1:
                break
            else:
                refs, places = [], []
        if len(refs) < 2:
            continue
        lit = way.tags.get("lit", "")
        said = 2 if lit == "no" else 1 if lit else 0
        counts[("lit_unknown", "lit_yes", "lit_no")[said]] += 1
        ways.append((kind, said, refs, np.array(places)))
    return ways, *stops(pbf, counts)


def stops(pbf: Path, counts: dict[str, int]) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Bus stops, metro and railway stations, and how many street lamps are on the map."""
    import osmium
    from osmium.filter import KeyFilter

    out: list[dict[str, Any]] = []
    lamps = 0
    wanted = KeyFilter("highway", "railway", "public_transport")
    for node in osmium.FileProcessor(str(pbf), osmium.osm.NODE).with_filter(wanted):
        if not isinstance(node, osmium.osm.Node) or not inside(
            node.location.lat, node.location.lon
        ):
            continue
        tags = node.tags
        if tags.get("highway") == "street_lamp":
            lamps += 1
            continue
        if tags.get("railway") == "station":
            metro = tags.get("station") == "subway" or "Metro" in (
                (tags.get("network") or "") + (tags.get("operator") or "")
            )
            kind = "metro" if metro else "train"
        elif tags.get("highway") == "bus_stop":
            kind = "bus"
        else:
            continue
        name = tags.get("name:en") or tags.get("name")
        if name:
            row: dict[str, Any] = {
                "k": kind,
                "n": name[:60],
                "lat": round(node.location.lat, 5),
                "lon": round(node.location.lon, 5),
            }
            if tags.get("name:kn"):
                row["kn"] = tags["name:kn"][:60]
            out.append(row)
    seen: dict[tuple[str, str], list[dict[str, Any]]] = {}
    unique = []
    for row in out:  # both sides of a road often carry the same stop; one within 60 m is enough
        near = seen.setdefault((row["k"], row["n"]), [])
        if all(abs(row["lat"] - o["lat"]) + abs(row["lon"] - o["lon"]) > 6e-4 for o in near):
            near.append(row)
            unique.append(row)
    return unique, counts | {"street_lamps": lamps}


def graph(ways: list[tuple[int, int, list[int], np.ndarray]]) -> dict[str, np.ndarray]:
    """Crossings and the pieces of way between them."""
    uses: dict[int, int] = {}
    for _, _, refs, _ in ways:
        for i, ref in enumerate(refs):
            uses[ref] = uses.get(ref, 0) + (2 if i in (0, len(refs) - 1) else 1)
    number: dict[int, int] = {}
    where: list[np.ndarray] = []
    pieces: list[tuple[int, int, int, np.ndarray]] = []
    origin = np.array(BOX[:2])
    for kind, lit, refs, places in ways:
        steps = (places - origin) / STEP
        start = 0
        for i in range(1, len(refs)):
            if uses[refs[i]] < 2:
                continue
            for j in (start, i):
                if refs[j] not in number:
                    number[refs[j]] = len(number)
                    where.append(steps[j])
            pieces.append(
                (
                    number[refs[start]],
                    number[refs[i]],
                    kind | lit << 3,
                    simplify(steps[start : i + 1]),
                )
            )
            start = i
    pieces = largest(len(number), pieces)
    used = np.unique([p[:2] for p in pieces])
    renumber = np.full(len(number), -1)
    renumber[used] = np.arange(len(used))
    inner = [np.rint(p[3][1:-1]).astype("<u2").reshape(-1, 2) for p in pieces]
    return {
        "node": np.rint(np.array(where)[used]).astype("<u2").reshape(-1),
        "from": renumber[[p[0] for p in pieces]].astype("<u4"),
        "to": renumber[[p[1] for p in pieces]].astype("<u4"),
        "bend_end": np.cumsum([len(b) for b in inner]).astype("<u4"),
        "bend": np.concatenate(inner).reshape(-1),
        "kind": np.array([p[2] for p in pieces], dtype="u1"),
    }


def largest(count: int, pieces: list[Any]) -> list[Any]:
    """Without the small islands nobody could walk to."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    a, b = np.array([p[0] for p in pieces]), np.array([p[1] for p in pieces])
    _, part = connected_components(
        coo_matrix((np.ones(len(a)), (a, b)), shape=(count, count)), directed=False
    )
    big = np.bincount(part) >= SMALLEST_PART
    return [p for p in pieces if big[part[p[0]]]]


def pack(arrays: dict[str, np.ndarray], about: dict[str, Any]) -> bytes:
    """The file for the app."""
    head = json.dumps(
        about
        | {"arrays": [[name, a.dtype.str.lstrip("<|"), len(a)] for name, a in arrays.items()]},
        separators=(",", ":"),
    ).encode()
    body = b"VWG1" + np.uint32(len(head)).tobytes() + head
    for a in arrays.values():
        body += bytes(-len(body) % 4) + a.tobytes()
    return body


def main(argv: list[str] | None = None) -> int:
    """Command line."""
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.parse_args(argv)
    root = data_root()
    pbf = dataset_dir("raw", "osm_india_southern", root=root) / "southern-zone-latest.osm.pbf"
    ways, places, counts = read(pbf)
    arrays = graph(ways)
    about = {
        "south": BOX[0], "west": BOX[1], "step": STEP, "classes": CLASSES,
        "source": "OpenStreetMap contributors, ODbL",
    }  # fmt: skip
    out = root / "processed" / "web_models"
    raw = pack(arrays, about)
    packed = gzip.compress(raw, 9, mtime=0)
    (out / "bengaluru_walk.bin.gz").write_bytes(packed)
    note = {"source": "OpenStreetMap contributors, ODbL", "stops": places}
    (out / "bengaluru_transport.json").write_text(
        json.dumps(note, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    kinds = {k: sum(p["k"] == k for p in places) for k in ("bus", "metro", "train")}
    print(json.dumps({
        "ways": len(ways), "crossings": len(arrays["node"]) // 2, "pieces": len(arrays["from"]),
        "bends": len(arrays["bend"]) // 2, "MB": round(len(raw) / 1e6, 2),
        "gzip_MB": round(len(packed) / 1e6, 2),
        **counts, **kinds,
    }, indent=1))  # fmt: skip
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
