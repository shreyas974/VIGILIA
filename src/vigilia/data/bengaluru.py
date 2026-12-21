"""Bengaluru help places for the everyday app, from OpenStreetMap (ODbL).

The app's "nearby help" list: police stations, hospitals, clinics, pharmacies, fuel stations, metro
and railway stations and bus stops across the Bengaluru districts (Bengaluru Urban, Bengaluru Rural
and Bengaluru South, so Nelamangala, Doddaballapur, Devanahalli, Hoskote, Anekal, Ramanagara,
Kanakapura and Magadi as well as the city). The phone downloads the whole file and
finds what is near it, so its position is never sent. OpenStreetMap is volunteer-mapped: places
can be missing, closed or misplaced, and opening hours are often absent, which the app says.

``extract`` reads the same places from the locked Geofabrik southern-zone extract already on disk
(no download); ``fetch`` runs one Overpass API query instead. Either records the raw file's
SHA-256 in ``configs/data_locks/osm_bengaluru_places.lock.json``; ``build`` writes the compact app
file ``processed/web_models/bengaluru_places.json``.

Usage::

    python -m vigilia.data.bengaluru extract
    python -m vigilia.data.bengaluru build
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import math
from pathlib import Path
from typing import Any

from vigilia.data.paths import data_root, dataset_dir, repo_root

DATASET_ID = "osm_bengaluru_places"
RAW_FILE = "places.json"
OUTPUT = "bengaluru_places.json"
AREAS_OUTPUT = "bengaluru_areas.json"
# Named places people say they are in, for "set where I am" when a device cannot locate itself.
AREA_KINDS = ("city", "town", "suburb", "quarter", "neighbourhood", "village", "hamlet", "locality")
# South, west, north, east: the three Bengaluru districts with a margin (Kanakapura in the south,
# Magadi and Nelamangala in the west, Doddaballapur in the north, Hoskote in the east).
BBOX = (12.25, 76.95, 13.60, 78.05)
AREA = "Bengaluru Urban, Bengaluru Rural and Bengaluru South districts"
SOUTHERN_ZONE = "osm_india_southern"
SOUTHERN_ZONE_FILE = "southern-zone-latest.osm.pbf"
OVERPASS_URL = "https://overpass-api.de/api/interpreter"
QUERY = """[out:json][timeout:180];
(
  nwr["amenity"~"^(police|hospital|clinic|pharmacy|fuel)$"]({s},{w},{n},{e});
  nwr["railway"="station"]({s},{w},{n},{e});
  nwr["station"="subway"]({s},{w},{n},{e});
  node["highway"="bus_stop"]({s},{w},{n},{e});
);
out center tags;"""

# App categories, in the order the app lists them.
KINDS = ("police", "hospital", "clinic", "pharmacy", "metro", "railway", "fuel", "bus_stop")


def kind_of(tags: dict[str, str]) -> str | None:
    """The app category of an OpenStreetMap element, or None if it is not one."""
    amenity = tags.get("amenity")
    if amenity in {"police", "hospital", "clinic", "pharmacy", "fuel"}:
        return amenity
    if tags.get("station") == "subway":
        return "metro"
    if tags.get("railway") == "station":
        return "railway"
    if tags.get("highway") == "bus_stop":
        return "bus_stop"
    return None


def position(element: dict[str, Any]) -> tuple[float, float] | None:
    """Latitude and longitude of a node, or the centre Overpass gives for a way or relation."""
    if "lat" in element and "lon" in element:
        return float(element["lat"]), float(element["lon"])
    centre = element.get("center")
    if centre:
        return float(centre["lat"]), float(centre["lon"])
    return None


def compact(raw: dict[str, Any]) -> dict[str, Any]:
    """The app file: one short record per place, deduplicated by OpenStreetMap id."""
    seen: set[tuple[str, int]] = set()
    places = []
    for element in raw["elements"]:
        tags = element.get("tags", {})
        kind = kind_of(tags)
        where = position(element)
        key = (element["type"], int(element["id"]))
        if kind is None or where is None or key in seen:
            continue
        seen.add(key)
        record: dict[str, Any] = {
            "k": kind,
            "lat": round(where[0], 6),
            "lon": round(where[1], 6),
        }
        name = tags.get("name:en") or tags.get("name")
        if name:
            record["n"] = name[:80]
        if tags.get("name:kn"):
            record["kn"] = tags["name:kn"][:80]
        phone = tags.get("phone") or tags.get("contact:phone")
        if phone:
            record["ph"] = phone.split(";")[0].strip()[:30]
        if tags.get("opening_hours"):
            record["oh"] = tags["opening_hours"][:60]
        if tags.get("emergency") == "yes":
            record["em"] = 1
        places.append(record)
    places.sort(key=lambda p: (KINDS.index(p["k"]), p["lat"], p["lon"]))
    counts = {k: sum(p["k"] == k for p in places) for k in KINDS}
    return {
        "version": 1,
        "area": AREA,
        "bbox": list(BBOX),
        "osm_base": raw.get("osm3s", {}).get("timestamp_osm_base"),
        "attribution": "© OpenStreetMap contributors, ODbL 1.0 (openstreetmap.org/copyright)",
        "counts": counts,
        "places": places,
    }


def lock(root: Path, repo: Path, retrieved_at: str, source: str = OVERPASS_URL) -> Path:
    """Record the raw file's size and SHA-256 in the dataset's lock."""
    path = dataset_dir("raw", DATASET_ID, root=root) / RAW_FILE
    data = path.read_bytes()
    entry = {
        "version": 1,
        "dataset_id": DATASET_ID,
        "files": [
            {
                "path": f"raw/{DATASET_ID}/{RAW_FILE}",
                "url": source,
                "params": {"bbox": list(BBOX)},
                "retrieved_at": retrieved_at,
                "size_bytes": len(data),
                "sha256": hashlib.sha256(data).hexdigest(),
                "rows": len(json.loads(data)["elements"]),
                "publisher_rows": None,
            }
        ],
    }
    out = repo / "configs" / "data_locks" / f"{DATASET_ID}.lock.json"
    out.write_text(json.dumps(entry, indent=2) + "\n", encoding="utf-8")
    return out


def fetch(root: Path, repo: Path) -> Path:
    """Run the Overpass query, save the response and lock it."""
    import httpx

    south, west, north, east = BBOX
    query = QUERY.format(s=south, w=west, n=north, e=east)
    response = httpx.post(
        OVERPASS_URL,
        data={"data": query},
        headers={"User-Agent": "VIGILIA research (student project)"},
        timeout=300,
    )
    response.raise_for_status()
    folder = dataset_dir("raw", DATASET_ID, root=root)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / RAW_FILE).write_bytes(response.content)
    return lock(root, repo, dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ"))


def extract(root: Path, repo: Path) -> Path:
    """The places inside BBOX from the locked southern-zone extract, in Overpass's JSON form."""
    import osmium
    from osmium.filter import KeyFilter, TagFilter

    from vigilia.data.lock import read_lock

    pbf = dataset_dir("raw", SOUTHERN_ZONE, root=root) / SOUTHERN_ZONE_FILE
    expected = read_lock(SOUTHERN_ZONE, repo=repo).files[0].sha256
    digest = hashlib.sha256()
    with pbf.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 22), b""):
            digest.update(block)
    if digest.hexdigest() != expected:
        raise RuntimeError(f"{pbf} does not match its lock")
    wanted = TagFilter(
        *(("amenity", a) for a in ("police", "hospital", "clinic", "pharmacy", "fuel")),
        ("railway", "station"),
        ("station", "subway"),
        ("highway", "bus_stop"),
    )
    south, west, north, east = BBOX
    elements: list[dict[str, Any]] = []
    for obj in osmium.FileProcessor(str(pbf)).with_locations().with_filter(wanted):
        if isinstance(obj, osmium.osm.Node):
            if not obj.location.valid():
                continue
            lat, lon, kind = obj.location.lat, obj.location.lon, "node"
        elif isinstance(obj, osmium.osm.Way):
            points = [(n.lat, n.lon) for n in obj.nodes if n.location.valid()]
            if not points:
                continue
            lat = sum(p[0] for p in points) / len(points)
            lon = sum(p[1] for p in points) / len(points)
            kind = "way"
        else:
            continue  # relations are rare for these places and have no simple centre here
        if south <= lat <= north and west <= lon <= east:
            tags = {t.k: t.v for t in obj.tags}
            elements.append({"type": kind, "id": obj.id, "lat": lat, "lon": lon, "tags": tags})
    areas: list[dict[str, Any]] = []
    for node in osmium.FileProcessor(str(pbf), osmium.osm.NODE).with_filter(KeyFilter("place")):
        if not isinstance(node, osmium.osm.Node) or not node.location.valid():
            continue
        lat, lon = node.location.lat, node.location.lon
        tags = {t.k: t.v for t in node.tags}
        if tags.get("place") in AREA_KINDS and south <= lat <= north and west <= lon <= east:
            areas.append({"type": "node", "id": node.id, "lat": lat, "lon": lon, "tags": tags})
    header = osmium.io.Reader(str(pbf), osmium.osm.osm_entity_bits.NOTHING)
    stamp = header.header().get("osmosis_replication_timestamp")
    header.close()
    raw = {"osm3s": {"timestamp_osm_base": stamp}, "elements": elements, "areas": areas}
    folder = dataset_dir("raw", DATASET_ID, root=root)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / RAW_FILE).write_text(json.dumps(raw), encoding="utf-8")
    source = f"derived from {SOUTHERN_ZONE} (sha256 {expected[:16]}), bbox {list(BBOX)}"
    return lock(root, repo, dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ"), source)


def compact_areas(raw: dict[str, Any]) -> dict[str, Any]:
    """The area list: name (English and Kannada), kind and position, one per name and kind."""
    seen: set[tuple[str, str, float, float]] = set()
    areas = []
    for element in raw.get("areas", []):
        tags = element["tags"]
        name = tags.get("name:en") or tags.get("name")
        if not name:
            continue
        key = (name, tags["place"], round(element["lat"], 3), round(element["lon"], 3))
        if key in seen:
            continue
        seen.add(key)
        record: dict[str, Any] = {
            "n": name[:80],
            "t": tags["place"],
            "lat": round(element["lat"], 5),
            "lon": round(element["lon"], 5),
        }
        if tags.get("name:kn"):
            record["kn"] = tags["name:kn"][:80]
        areas.append(record)
    # Several villages share a name (there are two Adakamaranahallis), so each area says which
    # town it is nearest to.
    towns = [a for a in areas if a["t"] in ("city", "town")]
    for area in areas:
        if area["t"] in ("city", "town") or not towns:
            continue
        k = math.cos(math.radians(area["lat"]))
        town = min(
            towns, key=lambda t: (t["lat"] - area["lat"]) ** 2 + ((t["lon"] - area["lon"]) * k) ** 2
        )
        if town["n"] != area["n"]:
            area["near"] = town["n"]
    areas.sort(key=lambda a: (AREA_KINDS.index(a["t"]), a["n"]))
    return {
        "version": 1,
        "area": AREA,
        "bbox": list(BBOX),
        "osm_base": raw.get("osm3s", {}).get("timestamp_osm_base"),
        "attribution": "© OpenStreetMap contributors, ODbL 1.0 (openstreetmap.org/copyright)",
        "areas": areas,
    }


def build(root: Path) -> Path:
    """Write the compact app files (places, and areas when the raw file has them)."""
    raw = json.loads((dataset_dir("raw", DATASET_ID, root=root) / RAW_FILE).read_text("utf-8"))
    out = dataset_dir("processed", "web_models", root=root) / OUTPUT
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(compact(raw), separators=(",", ":")) + "\n", encoding="utf-8")
    if raw.get("areas"):
        text = json.dumps(compact_areas(raw), separators=(",", ":")) + "\n"
        (out.parent / AREAS_OUTPUT).write_text(text, encoding="utf-8")
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("command", choices=["extract", "fetch", "build", "lock"])
    parser.add_argument("--retrieved-at", help="for lock: when the existing file was retrieved")
    args = parser.parse_args(argv)
    if args.command == "extract":
        print(f"locked {extract(data_root(), repo_root())}")
    elif args.command == "fetch":
        print(f"locked {fetch(data_root(), repo_root())}")
    elif args.command == "lock":
        stamp = args.retrieved_at or dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        print(f"locked {lock(data_root(), repo_root(), stamp)}")
    else:
        out = build(data_root())
        print(f"wrote {out} ({out.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
