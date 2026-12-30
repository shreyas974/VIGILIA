"""OpenCity importers, on small MADE-UP files: points are counted per ward, gaps are never "dark", crime stays
city-wide, PDFs are not imported, and the real 369-ward outline file loads."""

from __future__ import annotations

import json
import zipfile
from pathlib import Path

import numpy as np

from vigilia.data import opencity

KML = """<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>
<Placemark><name>SL-1</name><Point><coordinates>77.55,12.95,0</coordinates></Point></Placemark>
<Placemark><name>SL-2</name><Point><coordinates>77.55,12.95,0</coordinates></Point></Placemark>
<Placemark><name>SL-3</name><Point><coordinates>77.65,12.95</coordinates></Point></Placemark>
<Placemark><name>far</name><Point><coordinates>80.0,13.0,0</coordinates></Point></Placemark>
<Placemark><name>a road</name><LineString><coordinates>77.5,12.9 77.6,12.9</coordinates></LineString></Placemark>
</Document></kml>"""


def two_wards(folder: Path) -> Path:
    def square(x0: float) -> list:
        return [[[x0, 12.9], [x0 + 0.1, 12.9], [x0 + 0.1, 13.0], [x0, 13.0], [x0, 12.9]]]

    features = [
        {
            "type": "Feature",
            "properties": {
                "kind": "ward",
                "corporation": "C",
                "ref": str(i + 1),
                "name": f"W{i + 1}",
            },
            "geometry": {"type": "Polygon", "coordinates": square(x)},
        }
        for i, x in enumerate((77.5, 77.7))
    ]
    path = folder / "boundaries.geojson"
    path.write_text(json.dumps({"type": "FeatureCollection", "features": features}))
    return path


def test_streetlight_points_are_counted_per_ward(tmp_path: Path) -> None:
    (tmp_path / "in").mkdir()
    (tmp_path / "in" / "zone-streetlights.kml").write_text(KML)
    report = opencity.check(tmp_path / "in", two_wards(tmp_path))
    cov = report["files"]["zone-streetlights.kml"]["coverage"]
    assert (cov["points"], cov["outside_box"], cov["duplicates"]) == (4, 1, 1)
    assert cov["by_ward"] == {"C|1": 2, "C|2": 0}
    assert cov["in_box_no_ward"] == 1  # 77.65 lies between the two wards
    written = opencity.write(report, tmp_path)
    text = written[0].read_text()
    assert "not dark" in text and "C,2,0" in text


def test_kmz_and_a_csv_with_coordinates(tmp_path: Path) -> None:
    (tmp_path / "in").mkdir()
    with zipfile.ZipFile(tmp_path / "in" / "lights.kmz", "w") as z:
        z.writestr("doc.kml", KML)
    (tmp_path / "in" / "police_stations.csv").write_text(
        "Station Name,Latitude,Longitude\nA,12.95,77.75\nB,12.95,77.55\n"
    )
    report = opencity.check(tmp_path / "in", two_wards(tmp_path))
    assert report["files"]["lights.kmz"]["coverage"]["by_ward"]["C|1"] == 2
    police = report["files"]["police_stations.csv"]
    assert police["looks_like"] == "police" and police["coverage"]["by_ward"] == {
        "C|1": 1,
        "C|2": 1,
    }


def test_old_ward_counts_are_kept_but_never_mapped(tmp_path: Path) -> None:
    (tmp_path / "in").mkdir()
    (tmp_path / "in" / "streetlights-by-ward.csv").write_text(
        "Ward No,Ward Name,Streetlights\n1,Kempegowda,1200\n"
    )
    entry = opencity.check(tmp_path / "in", two_wards(tmp_path))["files"][
        "streetlights-by-ward.csv"
    ]
    assert entry["ok"] and "coverage" not in entry and "not mapped onto the 369" in entry["note"]


def test_crime_stays_city_wide(tmp_path: Path) -> None:
    (tmp_path / "in").mkdir()
    (tmp_path / "in" / "bengaluru-crime-2023.csv").write_text(
        'Crime Head,2021,2022,2023,Ward\nTheft,"1,200",1300,1400,x\n'
    )
    entry = opencity.check(tmp_path / "in", two_wards(tmp_path))["files"][
        "bengaluru-crime-2023.csv"
    ]
    assert (
        entry["ok"]
        and entry["years"] == ["2021", "2022", "2023"]
        and entry["level"] == "city-wide totals"
    )
    assert "Never divided among wards" in entry["note"] and "ward" in entry["note"]
    assert "coverage" not in entry


def test_xlsx_is_read_without_an_extra_library(tmp_path: Path) -> None:
    path = tmp_path / "crime.xlsx"
    sheet = (
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
        '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>42</v></c></row></sheetData></worksheet>'
    )
    strings = (
        '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Crime Head</t></si>'
        "<si><t>2023</t></si><si><t>Theft</t></si></sst>"
    )
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("xl/worksheets/sheet1.xml", sheet)
        z.writestr("xl/sharedStrings.xml", strings)
    assert opencity.table(path) == [{"crime head": "Theft", "2023": "42"}]


def test_pdf_and_unknown_files_are_not_imported(tmp_path: Path) -> None:
    (tmp_path / "in").mkdir()
    (tmp_path / "in" / "report.pdf").write_bytes(b"%PDF-1.4")
    (tmp_path / "in" / "broken.kml").write_text("<kml")
    files = opencity.check(tmp_path / "in", two_wards(tmp_path))["files"]
    assert not files["report.pdf"]["ok"] and not files["broken.kml"]["ok"]


def test_holes_count_with_the_even_odd_rule() -> None:
    outer = np.array([[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], dtype=float)
    hole = np.array([[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]], dtype=float)
    pts = np.array([[1, 1], [5, 5], [11, 5]], dtype=float)
    assert opencity.inside(pts, [outer, hole]).tolist() == [True, False, False]


def test_the_real_ward_outlines_load() -> None:
    if not opencity.BOUNDARIES.exists():
        return
    places = opencity.wards()
    assert len(places) == 369
    assert all(p["rings"] for p in places)
