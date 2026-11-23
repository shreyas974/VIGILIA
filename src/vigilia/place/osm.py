"""Map context per hexagon from the OpenStreetMap extract (ODbL).

Counts, per cell, of a few kinds of mapped feature that describe a place rather than its people:
street lamps, bars and nightclubs, public-transport stops, shops and police stations. Ways (for
example bars mapped as buildings) count at the average of their nodes. The counts are static: the
same extract is used for every hour.
"""

from __future__ import annotations

from collections.abc import Iterable
from pathlib import Path

import h3
import numpy as np
import osmium

from vigilia.place.cells import StudyArea

FEATURES = ("street_lamps", "nightlife", "transit_stops", "shops", "police")


def kind_of(tags: dict[str, str]) -> str | None:
    """Which counted kind a tagged object is, if any."""
    if tags.get("highway") == "street_lamp":
        return "street_lamps"
    amenity = tags.get("amenity")
    if amenity in ("bar", "pub", "nightclub"):
        return "nightlife"
    if amenity == "police":
        return "police"
    if (
        tags.get("highway") == "bus_stop"
        or tags.get("public_transport") in ("platform", "stop_position", "station")
        or tags.get("railway") in ("station", "tram_stop", "subway_entrance", "halt")
    ):
        return "transit_stops"
    if "shop" in tags:
        return "shops"
    return None


def points(path: Path) -> Iterable[tuple[str, float, float]]:
    """(kind, latitude, longitude) for every counted object in an extract."""
    keys = ("highway", "amenity", "public_transport", "railway", "shop")
    processor = (
        osmium.FileProcessor(str(path)).with_locations().with_filter(osmium.filter.KeyFilter(*keys))
    )
    for obj in processor:
        tags = {t.k: t.v for t in obj.tags}
        kind = kind_of(tags)
        if kind is None:
            continue
        if isinstance(obj, osmium.osm.Node):
            if obj.location.valid():
                yield kind, obj.location.lat, obj.location.lon
        elif isinstance(obj, osmium.osm.Way):
            located = [n.location for n in obj.nodes if n.location.valid()]
            if located:
                yield (
                    kind,
                    sum(loc.lat for loc in located) / len(located),
                    sum(loc.lon for loc in located) / len(located),
                )


def cell_counts(path: Path, area: StudyArea) -> np.ndarray:
    """Matrix of counts, one row per study cell and one column per feature in ``FEATURES``."""
    index = area.index
    counts = np.zeros((len(area.cells), len(FEATURES)), dtype=np.float32)
    column = {name: j for j, name in enumerate(FEATURES)}
    for kind, lat, lon in points(path):
        i = index.get(h3.latlng_to_cell(lat, lon, area.resolution))
        if i is not None:
            counts[i, column[kind]] += 1
    return counts
