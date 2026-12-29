"""The city map builder: tile arithmetic, boundary choice, ward checks and edge checks, on made-up shapes."""

from __future__ import annotations

import math

import pytest

citymap = pytest.importorskip("vigilia.data.citymap")
shapely = pytest.importorskip("shapely")
pytest.importorskip("pyproj")
from shapely.geometry import box  # noqa: E402


def test_tile_range_and_bounds_agree() -> None:
    bengaluru = (77.46, 12.83, 77.78, 13.14)
    x0, y0, x1, y1 = citymap.tile_range(bengaluru, 12)
    assert x0 <= x1 and y0 <= y1
    left, bottom, right, top = citymap.tile_bounds(12, x0, y0)
    west_m, north_m = citymap.mercator(77.46, 13.14)
    assert left <= west_m <= right and bottom <= north_m <= top
    assert math.isclose(right - left, top - bottom)


def area(name: str, shape: object, level: str = "8", ref: str = "") -> dict:
    return {"osm": f"relation/{abs(hash(name)) % 10_000}", "name": name, "name_kn": "", "admin_level": level, "ref": ref,
            "wikidata": "", "shape": shape}  # fmt: skip


def test_choose_takes_the_city_and_the_wards_inside_it() -> None:
    city = area("Bruhat Bengaluru Mahanagara Palike", box(77.5, 12.9, 77.7, 13.1))
    ward_a = area("Ward 1", box(77.5, 12.9, 77.6, 13.1), "10", "1")
    ward_b = area("Ward 2", box(77.6, 12.9, 77.7, 13.1), "10", "2")
    district = area("Bengaluru Urban", box(77.3, 12.7, 77.9, 13.3), "5")
    picked = citymap.choose([district, ward_a, city, ward_b])
    assert picked["city"] is city
    assert {w["name"] for w in picked["wards"]} == {"Ward 1", "Ward 2"}
    checks = citymap.ward_checks(picked["city"], picked["wards"])
    assert checks["checked"] and checks["gap_km2"] < 0.01 and checks["overlap_km2"] < 0.01
    assert checks["duplicate_keys"] == []


def test_ward_checks_report_gaps_and_overlaps() -> None:
    city = area("Greater Bengaluru", box(77.5, 12.9, 77.7, 13.1))
    left = area("Ward 1", box(77.5, 12.9, 77.62, 13.1), "10", "1")
    right = area("Ward 1", box(77.6, 12.9, 77.68, 13.1), "10", "1")
    checks = citymap.ward_checks(city, [left, right])
    assert checks["overlap_km2"] > 0 and checks["gap_km2"] > 0
    assert checks["duplicate_keys"] == [" / 1"]


def test_no_city_means_no_choice() -> None:
    assert citymap.choose([area("Bengaluru Urban", box(77.3, 12.7, 77.9, 13.3), "5")])["city"] is None


def test_edge_checks_fall_inside_and_outside() -> None:
    results = citymap.edge_checks(box(77.5, 12.9, 77.7, 13.1))
    assert len(results) == 8
    assert all(r["inside_ok"] and r["outside_ok"] for r in results)


def test_metro_comes_before_railway_and_bus() -> None:
    assert citymap.tag_kind({"railway": "station", "station": "subway"}, citymap.TRANSIT) == "metro"
    assert citymap.tag_kind({"public_transport": "platform", "subway": "yes"}, citymap.TRANSIT) is None
    assert citymap.tag_kind({"railway": "station", "network": "Namma Metro"}, citymap.TRANSIT) == "metro"
    assert citymap.tag_kind({"railway": "station"}, citymap.TRANSIT) == "rail"
    assert citymap.tag_kind({"highway": "bus_stop"}, citymap.TRANSIT) == "bus"
    assert citymap.tag_kind({"amenity": "police"}, citymap.POI) == "police"


def test_one_of_each_keeps_a_named_station_once_and_every_unnamed_place() -> None:
    station = {"geometry": (77.6, 12.97), "props": {"kind": "metro", "name": "MG Road"}}
    outline = {"geometry": (77.6005, 12.9702), "props": {"kind": "metro", "name": "MG Road"}}
    far = {"geometry": (77.65, 12.97), "props": {"kind": "metro", "name": "MG Road"}}
    unnamed = [{"geometry": (77.6, 12.97), "props": {"kind": "pharmacy", "name": ""}}] * 2
    kept, dropped = citymap.one_of_each([station, outline, far, *unnamed])
    assert dropped == 1 and len(kept) == 4


def test_latin_label_draws_only_what_the_map_can_write() -> None:
    assert citymap.latin_label({"name": "Jayanagar"}) == "Jayanagar"
    assert citymap.latin_label({"name": "ಜಯನಗರ", "name:en": "Jayanagar"}) == "Jayanagar"
    assert citymap.latin_label({"name": "Jayanagar / ಜಯನಗರ"}) == "Jayanagar"
    assert citymap.latin_label({"name": "ಜಯನಗರ"}) == ""  # no text drawn; search still finds it
    assert citymap.latin_label({"name": "1st Main Road – 4th Block"}) == "1st Main Road – 4th Block"


def test_building_height_says_whether_it_was_mapped() -> None:
    assert citymap.building_height({"height": "21 m"}) == (21.0, 0.0, True)
    assert citymap.building_height({"building:levels": "4"}) == (12.8, 0.0, True)
    assert citymap.building_height({"building": "yes"}) == (citymap.UNMAPPED_HEIGHT_M, 0.0, False)
    assert citymap.building_height({"height": "40 ft"}) == (citymap.UNMAPPED_HEIGHT_M, 0.0, False)  # unclear: not guessed
    assert citymap.building_height({"building:levels": "3", "building:min_level": "1"}) == (9.6, 3.2, True)


def test_map_letters_are_distance_pictures_in_maplibre_glyph_format() -> None:
    from vigilia.data import mapfont

    solid = mapfont.sdf([255] * 16, 4, 4)
    assert len(solid) == (4 + 6) ** 2
    middle, corner = solid[5 * 10 + 5], solid[0]
    assert middle > 191 > corner  # 191 is the edge at cutoff 0.25
    message = mapfont.block_file("inter-regular", 0, [mapfont.glyph_message(65, solid, 4, 4, 1, -20, 16)])
    assert message[0] == 0x0A and b"inter-regular" in message and b"0-255" in message
    assert mapfont._sint(5, -20) == bytes([0x28, 39])  # zigzag: -20 -> 39
