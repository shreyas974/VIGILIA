"""The whole-city map of Bengaluru: boundaries, streets, paths, crossings, parks, water, transit and help places,
as vector tiles that VIGILIA serves itself, plus a coverage report.

Everything comes from one dated OpenStreetMap extract (Geofabrik, ODbL), read on this computer:

    VIGILIA_CITYMAP_PBF=data/raw/osm_india_southern/southern-zone-261228.osm.pbf \\
        .venv-map/bin/python -m vigilia.data.citymap            # build
    .venv-map/bin/python -m vigilia.data.citymap --discover     # list the boundaries the extract holds

writes ``processed/web_models/citymap/``: ``tiles/{z}/{x}/{y}.pbf`` (Mapbox Vector Tile 2.1), ``manifest.json``
(source, checksum, licence, counts, coverage) and ``boundaries.geojson`` (the outlines, simplified).

What it does not claim:

* The city outline is the one mapped in OpenStreetMap. It is NOT the Greater Bengaluru Authority's notified
  delimitation of 2025, whose files (OpenCity) must be downloaded by a person. ``boundary_source`` says which.
* ``lit`` and ``sidewalk`` are what mappers wrote. Where they wrote nothing, the value is unknown, not "no".
  A lamp on the map is not a working lamp.
* A hospital or police station on the map is a mapped feature, not a verified open service.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import math
import os
import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from vigilia.data.paths import data_root

SEARCH_BOX = (12.70, 77.30, 13.35, 77.95)  # south, west, north, east: wide enough for every peripheral ward
MIN_ZOOM, MAX_ZOOM = 9, 15  # the browser draws closer zooms from level 15
EXTENT = 4096
BUFFER_PX = 64
CITY_NAME = re.compile(r"greater bengaluru|bruhat bengaluru|bbmp|bengaluru mahanagara|bangalore mahanagara", re.I)
CORPORATION_NAME = re.compile(r"corporation|nagara palike|mahanagara palike", re.I)
WARD_NAME = re.compile(r"\bward\b", re.I)

# OpenStreetMap highway values: [layer class, smallest zoom, may people walk on it]
ROADS: dict[str, tuple[str, int, bool]] = {
    "motorway": ("motorway", 9, False), "motorway_link": ("motorway", 12, False),
    "trunk": ("main", 9, True), "trunk_link": ("main", 12, True),
    "primary": ("main", 9, True), "primary_link": ("main", 12, True),
    "secondary": ("main", 11, True), "secondary_link": ("main", 12, True),
    "tertiary": ("connecting", 12, True), "tertiary_link": ("connecting", 13, True),
    "unclassified": ("street", 13, True), "residential": ("street", 13, True), "living_street": ("street", 13, True),
    "road": ("street", 13, True), "service": ("service", 14, True), "track": ("service", 14, True),
    "pedestrian": ("footpath", 13, True), "footway": ("footpath", 14, True), "path": ("footpath", 14, True),
    "steps": ("steps", 15, True), "cycleway": ("footpath", 14, True), "corridor": ("footpath", 15, True),
}  # fmt: skip
POI = {
    ("amenity", "hospital"): "hospital", ("amenity", "clinic"): "clinic", ("healthcare", "hospital"): "hospital",
    ("amenity", "police"): "police", ("amenity", "pharmacy"): "pharmacy", ("healthcare", "pharmacy"): "pharmacy",
}  # fmt: skip
TRANSIT = {("highway", "bus_stop"): "bus", ("railway", "station"): "rail", ("railway", "halt"): "rail"}
GREEN = {("leisure", "park"), ("leisure", "garden"), ("landuse", "forest"), ("natural", "wood"),
         ("landuse", "grass"), ("leisure", "playground"), ("landuse", "recreation_ground")}  # fmt: skip
WATER = {("natural", "water"), ("water", "lake"), ("water", "reservoir"), ("landuse", "reservoir")}
AREA_NAMES = {"suburb": 11, "town": 11, "quarter": 13, "neighbourhood": 13, "locality": 14, "village": 12}  # place=* -> first zoom
FLOOR_M = 3.2
UNMAPPED_HEIGHT_M = 6.0  # a low standard block for a building with no mapped height (drawn lighter, keyed as such)
LATIN = re.compile(r"^[\u0020-\u024F\u2010-\u2027]+$")  # inside the blocks mapfont writes


def pbf_path() -> Path:
    named = os.environ.get("VIGILIA_CITYMAP_PBF")
    if named:
        return Path(named)
    found = sorted((data_root() / "raw" / "osm_india_southern").glob("southern-zone-*.osm.pbf"))
    if not found:
        raise FileNotFoundError("No OpenStreetMap extract in data/raw/osm_india_southern/ (see docs/CITY_MAP.md)")
    return found[-1]


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def in_box(lat: float, lon: float, box: tuple[float, float, float, float] = SEARCH_BOX) -> bool:
    return box[0] <= lat <= box[2] and box[1] <= lon <= box[3]


def osm_timestamp(pbf: Path) -> str | None:
    import osmium

    header = osmium.io.Reader(str(pbf), osmium.osm.osm_entity_bits.NOTHING).header()
    return header.get("osmosis_replication_timestamp") or None


# ---------------------------------------------------------------------------------------------- boundaries


def admin_areas(pbf: Path) -> list[dict[str, Any]]:
    """Every administrative area of the extract that reaches the search box, as WKB with its tags."""
    import osmium
    from osmium.filter import TagFilter
    from shapely import wkb

    factory = osmium.geom.WKBFactory()
    found = []
    processor = osmium.FileProcessor(str(pbf)).with_areas(TagFilter(("boundary", "administrative")))
    for obj in processor.with_filter(osmium.filter.EntityFilter(osmium.osm.AREA)):
        if not isinstance(obj, osmium.osm.Area) or obj.tags.get("boundary") != "administrative":
            continue
        try:
            shape = wkb.loads(factory.create_multipolygon(obj), hex=True)
        except Exception:  # noqa: S112 - a broken ring in a far-away area: skipped and counted below
            continue
        west, south, east, north = shape.bounds
        if north < SEARCH_BOX[0] or south > SEARCH_BOX[2] or east < SEARCH_BOX[1] or west > SEARCH_BOX[3]:
            continue
        found.append({
            "osm": f"{'relation' if not obj.from_way() else 'way'}/{obj.orig_id()}",
            "name": obj.tags.get("name", ""), "name_kn": obj.tags.get("name:kn", ""),
            "admin_level": obj.tags.get("admin_level", ""), "ref": obj.tags.get("ward") or obj.tags.get("ref", ""),
            "kind": obj.tags.get("local_authority:IN", ""), "operator": obj.tags.get("operator", ""),
            "version": obj.version, "edited": obj.timestamp.date().isoformat() if obj.timestamp else "",
            "source": obj.tags.get("source", ""), "wikidata": obj.tags.get("wikidata", ""), "shape": shape,
        })  # fmt: skip
    return found


def utm(shape: Any) -> Any:
    """The shape in UTM zone 43N (EPSG:32643), where lengths and areas are in metres. Long edges are cut into pieces
    of at most about 50 m first, so that two shapes sharing a line still share it after projection."""
    import numpy as np
    import shapely
    from pyproj import Transformer

    project = Transformer.from_crs(4326, 32643, always_xy=True)
    return shapely.transform(shapely.segmentize(shape, 0.0005), lambda xy: np.column_stack(project.transform(xy[:, 0], xy[:, 1])))


def choose(areas: list[dict[str, Any]]) -> dict[str, Any]:
    """The city outline (GBA area, admin level 7), its City Corporations (level 8) and its wards (level 10), as tagged
    in OpenStreetMap; the district around it as the wider layer. Invalid shapes are repaired and logged."""
    from shapely.validation import make_valid

    repairs = []
    for area in areas:
        area.setdefault("kind", "")
        area.setdefault("operator", "")
        if not area["shape"].is_valid:
            repairs.append({"osm": area["osm"], "name": area["name"], "repair": "make_valid"})
            area["shape"] = make_valid(area["shape"])
    named = lambda a: a["name"] in ("Bengaluru", "Bangalore") or CITY_NAME.search(a["name"]) or "Greater Bengaluru" in a["operator"]  # noqa: E731
    cities = [a for a in areas if a["admin_level"] == "7" and named(a)] or [a for a in areas if CITY_NAME.search(a["name"]) and not WARD_NAME.search(a["name"])]
    cities.sort(key=lambda a: -utm(a["shape"]).area)
    city = cities[0] if cities else None
    districts = [a for a in areas if a["admin_level"] == "5" and a["name"] in ("Bengaluru Urban", "Bangalore Urban")]

    def share_inside(area: dict[str, Any], outline: Any) -> float:
        return area["shape"].intersection(outline).area / max(area["shape"].area, 1e-12)

    corporations, wards, outside = [], [], []
    if city:
        core = city["shape"]
        for area in areas:
            if area is city or not area["shape"].intersects(core) or area["admin_level"] not in ("8", "10"):
                continue
            is_corporation = area["kind"] == "municipal_corporation" or (area["admin_level"] == "8" and CORPORATION_NAME.search(area["name"]))
            is_ward = area["kind"] == "ward" or (area["admin_level"] == "10" and not area["kind"])
            if not (is_corporation or is_ward):
                continue
            if share_inside(area, core) < 0.5:
                outside.append(area["name"])
                continue
            (corporations if is_corporation else wards).append(area)
        for ward in wards:
            best = max(corporations, key=lambda c: ward["shape"].intersection(c["shape"]).area, default=None)
            ward["corporation"] = best["name"] if best else ""
    return {"city": city, "corporations": corporations, "wards": wards, "district": districts[0] if districts else None,
            "repairs": repairs, "candidates": cities, "outside": outside}  # fmt: skip


def ward_checks(city: dict[str, Any] | None, wards: list[dict[str, Any]]) -> dict[str, Any]:
    """Gaps, overlaps and duplicates of the wards against the city outline, in km² (EPSG:32643)."""
    from shapely import unary_union

    if not city or not wards:
        return {"wards": len(wards), "checked": False}
    shapes = [utm(w["shape"]) for w in wards]
    union = unary_union(shapes)
    outline = utm(city["shape"])
    overlap = sum(s.area for s in shapes) - union.area
    keys = Counter(key(w) for w in wards)
    numbers: dict[str, set[int]] = defaultdict(set)
    for w in wards:
        if str(w["ref"]).isdigit():
            numbers[w.get("corporation", "")].add(int(w["ref"]))
    per_corporation = {c or "(none)": {"wards": len(n), "highest_number": max(n), "missing_numbers": sorted(set(range(1, max(n) + 1)) - n)}
                       for c, n in sorted(numbers.items())}  # fmt: skip
    return {
        "wards": len(wards), "checked": True,
        "city_km2": round(outline.area / 1e6, 2), "ward_union_km2": round(union.area / 1e6, 2),
        "gap_km2": round(outline.difference(union).area / 1e6, 3), "outside_km2": round(union.difference(outline).area / 1e6, 3),
        "overlap_km2": round(max(overlap, 0) / 1e6, 3), "duplicate_keys": sorted(k for k, c in keys.items() if c > 1),
        "missing_ref": sum(1 for w in wards if not w["ref"]), "per_corporation": per_corporation,
    }  # fmt: skip


def key(ward: dict[str, Any]) -> str:
    """A ward's key: its corporation and its number there (numbers start again in each corporation)."""
    return f"{ward.get('corporation', '')} / {ward['ref'] or ward['name']}".lower()


# ------------------------------------------------------------------------------------------------ features


def tag_kind(tags: Any, table: dict[tuple[str, str], str]) -> str | None:
    """The first kind in ``table`` whose tag the object has (the table is in order of precedence)."""
    for (tag, value), kind in table.items():
        if tags.get(tag) == value:
            metro = tags.get("station") in ("subway", "light_rail") or "metro" in (tags.get("network", "") + tags.get("operator", "")).lower()
            return "metro" if kind == "rail" and metro else kind
    return None


def latin_label(tags: Any) -> str:
    """The name the map can draw: ``name:en``, else ``name`` when it is all Latin, else its Latin part
    ("Jayanagar / ಜಯನಗರ"). Empty when there is none: the map then draws no text, and search still finds it."""
    for value in (tags.get("name:en", ""), tags.get("name", "")):
        value = value.strip()
        if value and LATIN.match(value):
            return value
        for part in re.split(r"\s*[/;()]\s*", value):
            if part and LATIN.match(part) and any(c.isalpha() for c in part):
                return part.strip()
    return ""


def metres(value: str) -> float | None:
    """A height tag in metres ("12", "12 m", "12.5"); None for feet or anything unclear."""
    match = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(?:m)?\s*", value or "")
    return float(match.group(1)) if match else None


def building_height(tags: Any) -> tuple[float, float, bool]:
    """Height and base in metres, and whether the height was mapped (``height`` or ``building:levels``)."""
    height = metres(tags.get("height", ""))
    levels = metres(tags.get("building:levels", ""))
    mapped = height is not None or levels is not None
    if height is None:
        height = levels * FLOOR_M if levels is not None else UNMAPPED_HEIGHT_M
    base = metres(tags.get("min_height", ""))
    if base is None:
        min_level = metres(tags.get("building:min_level", ""))
        base = min_level * FLOOR_M if min_level is not None else 0.0
    height = min(max(height, 2.0), 300.0)
    return round(height, 1), round(min(base, height - 1), 1), mapped


def add_point(layers: dict[str, list[dict[str, Any]]], counts: Counter[str], tags: Any, point: tuple[float, float]) -> None:
    """A help place or a stop, at a point: mapped as a point, or the middle of a building or platform outline."""
    kind = tag_kind(tags, POI)
    if kind:
        layers["place"].append({"geometry": point, "props": {"kind": kind, "name": tags.get("name", ""), "label": latin_label(tags)}})
        counts[f"place_{kind}"] += 1
    transit = tag_kind(tags, TRANSIT)
    if transit:
        layers["transit"].append({"geometry": point, "props": {"kind": transit, "name": tags.get("name", ""), "label": latin_label(tags)}})
        counts[f"transit_{transit}"] += 1


def features(pbf: Path, clip: Any) -> tuple[dict[str, list[dict[str, Any]]], Counter[str]]:
    """Streets, paths, crossings, green, water, transit and help places inside ``clip`` (WGS84)."""
    import osmium
    from osmium.filter import KeyFilter
    from shapely import wkb
    from shapely.prepared import prep

    inside = prep(clip)
    west, south, east, north = clip.bounds
    box = (south, west, north, east)
    factory = osmium.geom.WKBFactory()
    layers: dict[str, list[dict[str, Any]]] = defaultdict(list)
    counts: Counter[str] = Counter()
    wanted = KeyFilter("highway", "amenity", "healthcare", "railway", "public_transport", "station", "crossing", "place")
    for obj in osmium.FileProcessor(str(pbf)).with_locations().with_filter(wanted):
        tags = obj.tags
        if isinstance(obj, osmium.osm.Node):
            if not obj.location.valid() or not in_box(obj.location.lat, obj.location.lon, box):
                continue
            point = (obj.location.lon, obj.location.lat)
            add_point(layers, counts, tags, point)
            if tags.get("place") in AREA_NAMES and latin_label(tags):
                kind = tags["place"]
                layers["label"].append({"geometry": point, "props": {"kind": kind, "label": latin_label(tags), "minzoom": AREA_NAMES[kind]}})
                counts["area_name"] += 1
            if tags.get("highway") in ("crossing", "traffic_signals") or "crossing" in tags:
                layers["crossing"].append({"geometry": point, "props": {"kind": tags.get("crossing", "unknown")}})
                counts["crossing"] += 1
        elif isinstance(obj, osmium.osm.Way):
            highway = tags.get("highway")
            if highway not in ROADS and (tag_kind(tags, POI) or tag_kind(tags, TRANSIT)) and obj.is_closed():
                try:
                    middle = wkb.loads(factory.create_linestring(obj), hex=True).centroid
                except Exception:  # noqa: S112
                    continue
                if in_box(middle.y, middle.x, box):
                    add_point(layers, counts, tags, (middle.x, middle.y))
                    counts["place_or_stop_from_outline"] += 1
                continue
            if highway not in ROADS or len(obj.nodes) < 2:
                continue
            try:
                line = wkb.loads(factory.create_linestring(obj), hex=True)
            except Exception:  # noqa: S112 - a way with a missing node location
                counts["skipped_broken_way"] += 1
                continue
            if not inside.intersects(line):
                continue
            klass, minzoom, walkable = ROADS[highway]
            access = tags.get("foot") or tags.get("access") or ""
            if access in ("no", "private"):
                walkable = False
            lit = {"yes": 1, "no": 2}.get(tags.get("lit", ""), 0)
            sidewalk = tags.get("sidewalk") or tags.get("sidewalk:both") or ""
            side = 0 if not sidewalk else (2 if sidewalk in ("no", "none", "separate") else 1)
            crossing = 1 if tags.get("footway") == "crossing" else 0
            props = {"class": klass, "walk": int(walkable), "lit": lit, "sidewalk": side, "crossing": crossing,
                     "label": latin_label(tags), "minzoom": minzoom}  # fmt: skip
            layers["road"].append({"geometry": line, "props": props})
            counts[f"road_{klass}"] += 1
    from osmium.filter import TagFilter

    surfaces = TagFilter(*sorted(GREEN | WATER))  # only these areas are put together, not every building
    for obj in osmium.FileProcessor(str(pbf)).with_areas(surfaces).with_filter(osmium.filter.EntityFilter(osmium.osm.AREA)):
        if not isinstance(obj, osmium.osm.Area):
            continue
        kind = "water" if any(obj.tags.get(k) == v for k, v in WATER) else "green" if any(obj.tags.get(k) == v for k, v in GREEN) else None
        if not kind:
            continue
        try:
            shape = wkb.loads(factory.create_multipolygon(obj), hex=True)
        except Exception:  # noqa: S112
            continue
        if inside.intersects(shape):
            layers[kind].append({"geometry": shape, "props": {"name": obj.tags.get("name", "")}})
            counts[kind] += 1
    buildings(pbf, inside, layers, counts)
    for name in ("place", "transit"):
        layers[name], dropped = one_of_each(layers[name])
        counts[f"{name}_duplicates_dropped"] = dropped
        for kind, n in Counter(item["props"]["kind"] for item in layers[name]).items():
            counts[f"{name}_{kind}"] = n  # after duplicates were dropped
    return layers, counts


def buildings(pbf: Path, inside: Any, layers: dict[str, list[dict[str, Any]]], counts: Counter[str]) -> None:
    """Building outlines with a height in metres; ``mapped`` says whether OpenStreetMap gives the height."""
    import osmium
    from osmium.filter import EntityFilter, KeyFilter
    from shapely import wkb

    factory = osmium.geom.WKBFactory()
    for obj in osmium.FileProcessor(str(pbf)).with_areas(KeyFilter("building")).with_filter(EntityFilter(osmium.osm.AREA)):
        if not isinstance(obj, osmium.osm.Area) or obj.tags.get("building") in ("no", "construction", "proposed", "roof"):
            continue
        try:
            shape = wkb.loads(factory.create_multipolygon(obj), hex=True)
        except Exception:  # noqa: S112 - a broken outline
            counts["building_broken"] += 1
            continue
        if not inside.intersects(shape):
            continue
        height, base, mapped = building_height(obj.tags)
        layers["building"].append({"geometry": shape, "props": {"h": height, "base": base, "mapped": int(mapped)}})
        counts["building"] += 1
        counts["building_height_mapped"] += int(mapped)


def one_of_each(items: list[dict[str, Any]], metres: float = 250) -> tuple[list[dict[str, Any]], int]:
    """A station mapped as a point and as an outline, or a stop on both sides of a road: kept once (same kind and
    name within ``metres``). Unnamed places are all kept, since nothing shows that they are the same."""
    kept: list[dict[str, Any]] = []
    seen: dict[tuple[str, str], list[tuple[float, float]]] = defaultdict(list)
    for item in items:
        name, kind = item["props"]["name"], item["props"]["kind"]
        lon, lat = item["geometry"]
        near = seen[(kind, name)] if name else []
        if any(math.hypot((lat - b) * 111_320, (lon - a) * 108_500) < metres for a, b in near):
            continue
        if name:
            near.append((lon, lat))
        kept.append(item)
    return kept, len(items) - len(kept)


# --------------------------------------------------------------------------------------------------- tiles


def mercator(lon: float, lat: float) -> tuple[float, float]:
    x = lon * 20037508.342789244 / 180
    y = math.log(math.tan((90 + lat) * math.pi / 360)) * 6378137
    return x, y


def tile_range(bounds: tuple[float, float, float, float], z: int) -> tuple[int, int, int, int]:
    west, south, east, north = bounds
    n = 2**z

    def tx(lon: float) -> int:
        return min(n - 1, max(0, int((lon + 180) / 360 * n)))

    def ty(lat: float) -> int:
        r = math.radians(lat)
        return min(n - 1, max(0, int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n)))

    return tx(west), ty(north), tx(east), ty(south)


def tile_bounds(z: int, x: int, y: int) -> tuple[float, float, float, float]:
    size = 2 * 20037508.342789244 / 2**z
    left = -20037508.342789244 + x * size
    top = 20037508.342789244 - y * size
    return left, top - size, left + size, top


def write_tiles(layers: dict[str, list[dict[str, Any]]], bounds: tuple[float, float, float, float], out: Path) -> int:
    """Mapbox Vector Tiles for zooms MIN_ZOOM..MAX_ZOOM; the attribute ``minzoom`` keeps small roads out of wide views."""
    import mapbox_vector_tile
    import numpy as np
    import shapely
    from shapely import STRtree, box
    from shapely.geometry import Point, shape

    def to_merc(geom: Any) -> Any:
        def project(xy: Any) -> Any:
            lon, lat = xy[:, 0], np.clip(xy[:, 1], -85, 85)
            return np.column_stack((lon * 20037508.342789244 / 180, np.log(np.tan((90 + lat) * np.pi / 360)) * 6378137))

        return shapely.transform(geom, project)

    projected: dict[str, list[tuple[Any, dict[str, Any]]]] = {}
    for name, items in layers.items():
        geoms = []
        for item in items:
            g = item["geometry"]
            g = Point(mercator(*g)) if isinstance(g, tuple) else to_merc(g if hasattr(g, "geom_type") else shape(g))
            geoms.append((g, item["props"]))
        projected[name] = geoms
    trees = {name: STRtree([g for g, _ in items]) for name, items in projected.items() if items}
    MIN_ZOOM_OF = {"place": 12, "transit": 13, "crossing": 15, "green": 12, "water": 9, "boundary": 9, "ward": 12, "building": 14, "label": 11, "ward_label": 12}
    written = 0
    for z in range(MIN_ZOOM, MAX_ZOOM + 1):
        x0, y0, x1, y1 = tile_range(bounds, z)
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                left, bottom, right, top = tile_bounds(z, x, y)
                pad = (right - left) * BUFFER_PX / EXTENT
                window = box(left - pad, bottom - pad, right + pad, top + pad)
                tolerance = (right - left) / EXTENT  # one tile pixel
                encoded = []
                for name, tree in trees.items():
                    if z < MIN_ZOOM_OF.get(name, MIN_ZOOM):
                        continue
                    items = projected[name]
                    feats = []
                    for i in tree.query(window):
                        geom, props = items[int(i)]
                        if props.get("minzoom", 0) > z:
                            continue
                        piece = geom.intersection(window) if geom.geom_type != "Point" else geom
                        if piece.is_empty:
                            continue
                        if piece.geom_type in ("Polygon", "MultiPolygon") and piece.area < (4 * tolerance) ** 2:
                            continue  # smaller than 4 x 4 pixels at this zoom
                        if piece.geom_type != "Point" and z < MAX_ZOOM:
                            piece = piece.simplify(tolerance, preserve_topology=False)
                            if piece.is_empty:
                                continue
                        keep = {k: v for k, v in props.items() if k != "minzoom" and v not in ("", None)}
                        feats.append({"geometry": piece.wkt, "properties": keep})
                    if feats:
                        encoded.append({"name": name, "features": feats})
                if not encoded:
                    continue
                data = mapbox_vector_tile.encode(encoded, default_options={"quantize_bounds": (left, bottom, right, top), "extents": EXTENT})
                path = out / str(z) / str(x) / f"{y}.pbf"
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(data)
                written += 1
    return written


# ------------------------------------------------------------------------------------------------ coverage


def coverage(clip: Any, layers: dict[str, list[dict[str, Any]]], parts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Per part (the city, then each corporation or ward): what the map holds, in km and counts. Not a safety score."""
    from shapely import STRtree
    from shapely.geometry import Point

    roads = [(utm(item["geometry"]), item["props"]) for item in layers.get("road", [])]
    tree = STRtree([g for g, _ in roads]) if roads else None
    points = {name: [Point(utm(Point(item["geometry"])).coords[0]) for item in layers.get(name, [])] for name in ("place", "transit", "crossing")}
    kinds = {name: [item["props"]["kind"] for item in layers.get(name, [])] for name in ("place", "transit")}
    point_trees = {name: STRtree(found) for name, found in points.items() if found}
    rows = []
    for part in [{"name": "Whole city outline", "osm": "", "shape": clip, "admin_level": "7"}, *parts]:
        area = utm(part["shape"])
        km = Counter()
        if tree is not None:
            for i in tree.query(area):
                geom, props = roads[int(i)]
                length = geom.intersection(area).length / 1000
                if length <= 0:
                    continue
                km["all"] += length
                if props["walk"]:
                    km["walkable"] += length
                if props["class"] in ("footpath", "steps"):
                    km["footpath"] += length
                km[("lit_unknown", "lit_yes", "lit_no")[props["lit"]]] += length
                if props["sidewalk"]:
                    km["sidewalk_tagged"] += length
        level = {"7": "city", "8": "corporation", "10": "ward"}.get(part.get("admin_level", ""), "part")
        row = {"level": level, "name": part["name"], "osm": part["osm"], "area_km2": round(area.area / 1e6, 2)}
        if level == "ward":
            row |= {"corporation": part.get("corporation", ""), "ward": part.get("ref", ""), "key": key(part)}
        row |= {f"{k}_km": round(v, 1) for k, v in sorted(km.items())}

        def inside(name: str) -> list[int]:
            return [int(i) for i in point_trees[name].query(area, predicate="contains")] if name in point_trees else []

        for name in ("place", "transit"):
            row |= {f"{name}_{k}": c for k, c in sorted(Counter(kinds[name][i] for i in inside(name)).items())}
        row["crossings"] = len(inside("crossing"))
        rows.append(row)
    return rows


def edge_checks(clip: Any) -> list[dict[str, Any]]:
    """Points just inside and just outside the outline in eight directions: each must fall where it should."""
    from shapely.geometry import LineString, Point

    centre = clip.representative_point()
    results = []
    for bearing in range(0, 360, 45):
        far = Point(centre.x + 1.0 * math.sin(math.radians(bearing)), centre.y + 1.0 * math.cos(math.radians(bearing)))
        ray = LineString([centre, far]).intersection(clip.boundary)
        if ray.is_empty:
            continue
        hits = [ray] if ray.geom_type == "Point" else list(getattr(ray, "geoms", []))
        edge = max(hits, key=lambda p: p.distance(centre))
        step = 0.002  # about 200 m
        dx, dy = (edge.x - centre.x), (edge.y - centre.y)
        norm = math.hypot(dx, dy) or 1
        inside = Point(edge.x - step * dx / norm, edge.y - step * dy / norm)
        outside = Point(edge.x + step * dx / norm, edge.y + step * dy / norm)
        results.append({"bearing": bearing, "edge": [round(edge.y, 5), round(edge.x, 5)],
                        "inside_ok": clip.contains(inside), "outside_ok": not clip.contains(outside)})  # fmt: skip
    return results


# -------------------------------------------------------------------------------------------------- output


def outline_feature(area: dict[str, Any], kind: str, tolerance: float = 0.0002) -> dict[str, Any]:
    from shapely.geometry import mapping

    return {"type": "Feature", "geometry": mapping(area["shape"].simplify(tolerance)),
            "properties": {"kind": kind, "name": area["name"], "name_kn": area["name_kn"], "osm": area["osm"],
                           "ref": area["ref"], "admin_level": area["admin_level"], "corporation": area.get("corporation", ""),
                           "osm_version": area.get("version"), "edited": area.get("edited", "")}}  # fmt: skip


def discover(pbf: Path) -> int:
    areas = admin_areas(pbf)
    for area in sorted(areas, key=lambda a: (a["admin_level"], a["name"])):
        print(f"{area['admin_level']:>3}  {area['osm']:<18} {utm(area['shape']).area / 1e6:9.1f} km²  {area['name']}")
    picked = choose(areas)
    print("city:", picked["city"]["name"] if picked["city"] else None, "| corporations:", len(picked["corporations"]), "| wards:", len(picked["wards"]))
    return 0


def build(pbf: Path) -> Path:
    from shapely.geometry import box as make_box

    out = data_root() / "processed" / "web_models" / "citymap"
    tiles = out / "tiles"
    if tiles.exists():
        import shutil

        shutil.rmtree(tiles)  # written only by this function
    tiles.mkdir(parents=True)
    areas = admin_areas(pbf)
    picked = choose(areas)
    city = picked["city"]
    if not city:
        raise SystemExit("No Bengaluru city outline in this extract; run --discover and see docs/CITY_MAP.md")
    clip = city["shape"]
    west, south, east, north = clip.bounds
    margin = 0.01  # about 1 km of streets outside the outline, so routes near the edge stay whole
    layers, counts = features(pbf, make_box(west - margin, south - margin, east + margin, north + margin))
    parts = picked["corporations"] + picked["wards"]
    district = picked["district"]
    layers["boundary"] = [{"geometry": clip.boundary, "props": {"kind": "city", "name": city["name"]}}]
    if district:
        layers["boundary"].append({"geometry": district["shape"].boundary, "props": {"kind": "district", "name": district["name"]}})
    layers["boundary"] += [{"geometry": a["shape"].boundary, "props": {"kind": "corporation", "name": a["name"]}} for a in picked["corporations"]]
    layers["ward"] = [{"geometry": a["shape"].boundary, "props": {"kind": "ward", "name": a["name"], "ref": a["ref"]}} for a in picked["wards"]]
    layers["ward_label"] = [{"geometry": (p.x, p.y), "props": {"label": f"{latin_label({'name': a['name']}) or 'Ward'} ({a['ref']})" if a["ref"] else latin_label({"name": a["name"]})}}
                            for a in picked["wards"] for p in [a["shape"].representative_point()]]  # fmt: skip
    tile_box = (west - margin, south - margin, east + margin, north + margin)
    if district:  # the district line is drawn wherever it crosses the city's tiles
        layers["boundary"][-1]["geometry"] = district["shape"].boundary.intersection(make_box(*tile_box).buffer(0.05))
    written = write_tiles(layers, tile_box, tiles)
    from vigilia.data import mapfont

    fonts_dir = out / "fonts"
    if fonts_dir.exists():
        import shutil

        shutil.rmtree(fonts_dir)  # written only here
    letters = mapfont.write_all(fonts_dir)
    outlines = [outline_feature(city, "city")] + [outline_feature(a, "corporation") for a in picked["corporations"]] + [outline_feature(a, "ward") for a in picked["wards"]]
    (out / "boundaries.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": outlines}, ensure_ascii=False), "utf-8")
    rows = coverage(clip, layers, parts)
    (out / "coverage.json").write_text(json.dumps(rows, ensure_ascii=False, indent=0) + "\n", "utf-8")
    manifest = {
        "version": 1,
        "built_at": dt.datetime.now(dt.UTC).replace(microsecond=0).isoformat(),
        "source": {"file": pbf.name, "url": f"https://download.geofabrik.de/asia/india/southern-zone/{pbf.name}",
                   "sha256": sha256(pbf), "bytes": pbf.stat().st_size, "osm_data_until": osm_timestamp(pbf),
                   "licence": "ODbL-1.0", "attribution": "© OpenStreetMap contributors"},
        "boundary_source": "OpenStreetMap administrative boundaries: the GBA area (admin level 7), its City Corporations (8) and "
                           "wards (10), as mapped; not checked against the GBA delimitation notifications",
        "district": {"name": district["name"], "osm": district["osm"], "area_km2": round(utm(district["shape"]).area / 1e6, 1)} if district else None,
        "corporation_list": [{"name": a["name"], "name_kn": a["name_kn"], "osm": a["osm"], "osm_version": a.get("version"),
                              "edited": a.get("edited"), "source_tag": a.get("source", "")} for a in picked["corporations"]],
        "wards_outside_city": picked["outside"],
        "city": {"name": city["name"], "name_kn": city["name_kn"], "osm": city["osm"], "admin_level": city["admin_level"],
                 "area_km2": round(utm(clip).area / 1e6, 2), "bounds": [round(v, 5) for v in clip.bounds]},
        "candidates": [{"name": a["name"], "osm": a["osm"], "area_km2": round(utm(a["shape"]).area / 1e6, 2)} for a in picked["candidates"]],
        "corporations": len(picked["corporations"]), "wards": ward_checks(city, picked["wards"]),
        "repairs": picked["repairs"], "edge_checks": edge_checks(clip),
        "tiles": {"min_zoom": MIN_ZOOM, "max_zoom": MAX_ZOOM, "count": written, "format": "MVT 2.1, one file per tile"},
        "counts": dict(sorted(counts.items())),
        "buildings": {"count": counts["building"], "height_mapped": counts["building_height_mapped"],
                      "unmapped_drawn_as_m": UNMAPPED_HEIGHT_M, "floor_m": FLOOR_M},
        "fonts": {"stacks": letters, "source": f"{mapfont.FONT_DIR} (Inter, SIL Open Font License 1.1)",
                  "note": "Latin only: MapLibre cannot join Kannada letters, so Kannada names stay in search and tap boxes"},
        "coverage": [row for row in rows if row["level"] != "ward"],
        "coverage_file": "coverage.json (every ward)",
        "missing": [
            "The GBA's own notified boundary files (OpenCity asks for a human check: download by hand), to check the mapped ones",
            "Streetlight inventory with working status", "Crowd or live lighting data (never invented)",
        ],
    }  # fmt: skip
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", "utf-8")
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--discover", action="store_true", help="only list the administrative areas found")
    args = parser.parse_args(argv)
    pbf = pbf_path()
    if args.discover:
        return discover(pbf)
    out = build(pbf)
    manifest = json.loads((out / "manifest.json").read_text("utf-8"))
    print(json.dumps({k: manifest[k] for k in ("city", "corporations", "wards", "tiles", "counts")}, indent=1, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
