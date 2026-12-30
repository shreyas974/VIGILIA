"""Importers for Bengaluru files from OpenCity (data.opencity.in), checked before anything uses them.

OpenCity asks "Verify you are human", so these files are downloaded **by hand** by the user into
``data/raw/opencity/`` (never fetched here, never around the check). Then:

    .venv/bin/python -m vigilia.data.opencity            # check every file there and report coverage
    .venv/bin/python -m vigilia.data.opencity --write    # also write the per-ward tables to results/

What each kind of file may become, and what it may not:
- **Streetlight maps** (KML/KMZ, or CSV with coordinates): points counted per ward of the 369 GBA wards
  (web/models/citymap/boundaries.geojson). A ward with no point in the file means "none in this file", **never
  dark**: the inventory has no working status and may miss zones.
- **Streetlights by ward** (CSV): counts by the *old* BBMP ward numbers. Kept as they are; never mapped onto the
  369 new wards (the boundaries differ).
- **Crime statistics** (CSV/XLSX): city-wide totals by crime type and year. Kept at city level only. **Never**
  divided among wards or streets, and never turned into a probability for a place.
- **Police stations** (CSV/KML with coordinates): points per ward, compared with what OpenStreetMap maps.
- PDF tables are reported as not importable (they need checking by hand).
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import re
import zipfile
from collections import Counter
from pathlib import Path
from typing import Any
from xml.etree import ElementTree

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
INBOX = ROOT / "data" / "raw" / "opencity"
BOUNDARIES = ROOT / "web" / "models" / "citymap" / "boundaries.geojson"
# A generous box around the GBA area; points outside are counted and left out.
BOX = (77.30, 12.70, 77.90, 13.25)  # west, south, east, north
LAT = ("lat", "latitude", "y", "lat_y")
LON = ("lon", "lng", "long", "longitude", "x", "lon_x")


# ---------------------------------------------------------------- reading
def kind_of(path: Path) -> str:
    suffix = path.suffix.lower().lstrip(".")
    return {
        "kml": "kml",
        "kmz": "kmz",
        "csv": "csv",
        "xlsx": "xlsx",
        "pdf": "pdf",
        "geojson": "geojson",
        "json": "geojson",
    }.get(suffix, "unknown")


def _kml_text(path: Path) -> bytes:
    if kind_of(path) == "kmz":
        with zipfile.ZipFile(path) as z:
            inner = next(n for n in z.namelist() if n.lower().endswith(".kml"))
            return z.read(inner)
    return path.read_bytes()


def kml_points(path: Path) -> list[tuple[float, float, str]]:
    """Every point placemark: (lon, lat, name). Lines and polygons are not lights and are skipped."""
    root = ElementTree.fromstring(_kml_text(path))  # noqa: S314 (a local file the user downloaded)
    out = []
    for mark in root.iter():
        if not mark.tag.endswith("Placemark"):
            continue
        name = next((e.text or "" for e in mark.iter() if e.tag.endswith("name")), "")
        for point in (e for e in mark.iter() if e.tag.endswith("Point")):
            coords = next((e.text for e in point.iter() if e.tag.endswith("coordinates")), None)
            if coords:
                lon, lat, *_ = (float(v) for v in coords.strip().split(","))
                out.append((lon, lat, name.strip()))
    return out


def xlsx_rows(path: Path) -> list[list[str]]:
    """The first sheet of an .xlsx as rows of text (no extra library: the file is zipped XML)."""
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(path) as z:
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            for item in ElementTree.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", ns):  # noqa: S314
                shared.append("".join(t.text or "" for t in item.iter() if t.tag.endswith("}t")))
        sheet = sorted(n for n in z.namelist() if n.startswith("xl/worksheets/sheet"))[0]
        rows = []
        for row in ElementTree.fromstring(z.read(sheet)).iter(f"{{{ns['m']}}}row"):  # noqa: S314
            cells: dict[int, str] = {}
            for cell in row.findall("m:c", ns):
                ref = re.match(r"([A-Z]+)", cell.get("r", "A"))
                col = 0
                for ch in ref.group(1) if ref else "A":
                    col = col * 26 + ord(ch) - 64
                value = cell.find("m:v", ns)
                inline = cell.find("m:is", ns)
                text = (
                    (value.text or "")
                    if value is not None
                    else "".join(t.text or "" for t in inline.iter() if t.tag.endswith("}t"))
                    if inline is not None
                    else ""
                )
                cells[col - 1] = (
                    shared[int(text)] if cell.get("t") == "s" and text.isdigit() else text
                )
            rows.append([cells.get(i, "") for i in range(max(cells) + 1)] if cells else [])
        return rows


def table(path: Path) -> list[dict[str, str]]:
    """A CSV or XLSX as dictionaries keyed by lower-case, trimmed headers (the first non-empty row)."""
    if kind_of(path) == "xlsx":
        rows = [r for r in xlsx_rows(path) if any(c.strip() for c in r)]
    else:
        text = path.read_bytes().decode("utf-8-sig", errors="replace")
        rows = [r for r in csv.reader(io.StringIO(text)) if any(c.strip() for c in r)]
    if not rows:
        return []
    head = [re.sub(r"\s+", " ", h).strip().lower() for h in rows[0]]
    return [dict(zip(head, (c.strip() for c in r), strict=False)) for r in rows[1:]]


def table_points(rows: list[dict[str, str]]) -> list[tuple[float, float, str]] | None:
    """(lon, lat, name) from a table with coordinate columns, or None when it has none."""
    if not rows:
        return None
    lat = next((h for h in rows[0] if h in LAT), None)
    lon = next((h for h in rows[0] if h in LON), None)
    if not (lat and lon):
        return None
    name = next((h for h in rows[0] if "name" in h or "station" in h), None)
    out = []
    for r in rows:
        try:
            out.append((float(r[lon]), float(r[lat]), r.get(name, "") if name else ""))
        except (ValueError, KeyError):
            continue
    return out


# ---------------------------------------------------------------- places
def wards(path: Path = BOUNDARIES) -> list[dict[str, Any]]:
    """The 369 GBA wards: corporation, number, name and outline rings (lon, lat arrays)."""
    found = []
    for f in json.loads(path.read_text("utf-8"))["features"]:
        p = f["properties"]
        if p.get("kind") != "ward":
            continue
        g = f["geometry"]
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        rings = [np.asarray(ring, dtype=float) for poly in polys for ring in poly]
        found.append(
            {
                "corporation": p.get("corporation", ""),
                "ward": p.get("ref", ""),
                "name": p.get("name", ""),
                "rings": rings,
            }
        )
    return found


def inside(points: np.ndarray, rings: list[np.ndarray]) -> np.ndarray:
    """Even-odd rule over every ring (holes and several parts count correctly), vectorised."""
    x, y = points[:, 0], points[:, 1]
    hit = np.zeros(len(points), dtype=bool)
    for ring in rings:
        x1, y1 = ring[:, 0], ring[:, 1]
        x2, y2 = np.roll(x1, -1), np.roll(y1, -1)
        for a, b, c, d in zip(x1, y1, x2, y2, strict=True):
            crosses = ((b > y) != (d > y)) & (x < (c - a) * (y - b) / ((d - b) or 1e-15) + a)
            hit ^= crosses
    return hit


def per_ward(
    points: list[tuple[float, float, str]], places: list[dict[str, Any]]
) -> dict[str, Any]:
    """Points counted per ward; and how many fell outside the box or outside every ward."""
    xy = np.array([(p[0], p[1]) for p in points], dtype=float).reshape(-1, 2)
    west, south, east, north = BOX
    in_box = (xy[:, 0] >= west) & (xy[:, 0] <= east) & (xy[:, 1] >= south) & (xy[:, 1] <= north)
    dupes = len(xy) - len({(round(a, 6), round(b, 6)) for a, b in xy})
    left = np.flatnonzero(in_box)
    counts, taken = {}, np.zeros(len(xy), dtype=bool)
    for w in places:
        allx = np.concatenate([r[:, 0] for r in w["rings"]])
        ally = np.concatenate([r[:, 1] for r in w["rings"]])
        near = left[
            (xy[left, 0] >= allx.min())
            & (xy[left, 0] <= allx.max())
            & (xy[left, 1] >= ally.min())
            & (xy[left, 1] <= ally.max())
            & ~taken[left]
        ]
        hit = near[inside(xy[near], w["rings"])] if len(near) else near
        taken[hit] = True
        counts[f"{w['corporation']}|{w['ward']}"] = len(hit)
    return {
        "points": len(xy),
        "outside_box": int((~in_box).sum()),
        "duplicates": dupes,
        "in_a_ward": int(taken.sum()),
        "in_box_no_ward": int(in_box.sum() - taken.sum()),
        "wards_with_points": sum(1 for v in counts.values() if v),
        "wards": len(places),
        "by_ward": counts,
    }


# ---------------------------------------------------------------- what each file is
def classify(path: Path) -> str:
    name = path.name.lower()
    if "crime" in name:
        return "crime"
    if "police" in name or "station" in name:
        return "police"
    if "light" in name:
        return "streetlights"
    return "unknown"


def crime_summary(rows: list[dict[str, str]]) -> dict[str, Any]:
    """City-wide totals only. Refuses any ward- or place-level breakdown."""
    if not rows:
        return {"ok": False, "why": "empty table"}
    head = list(rows[0])
    placey = [h for h in head if h in LAT + LON or "ward" in h or "address" in h]
    years = [h for h in head if re.fullmatch(r"(19|20)\d\d", h)]
    numbers = sum(1 for r in rows for h in years if re.fullmatch(r"[\d,]+", r.get(h, "")))
    return {
        "ok": bool(years) and numbers > 0,
        "rows": len(rows),
        "columns": head,
        "years": years,
        "numeric_cells": numbers,
        "level": "city-wide totals",
        "note": "Kept at city level. Never divided among wards or streets, never a probability for a place."
        + (f" Columns that look like places were ignored: {placey}." if placey else ""),
    }


def check(folder: Path = INBOX, boundaries: Path = BOUNDARIES) -> dict[str, Any]:
    """Every file in the inbox: what it is, whether it is usable, and the coverage it gives."""
    places = wards(boundaries) if boundaries.exists() else []
    report: dict[str, Any] = {"folder": str(folder), "wards_known": len(places), "files": {}}
    for path in sorted(p for p in folder.glob("*") if p.is_file()) if folder.exists() else []:
        kind, what = kind_of(path), classify(path)
        entry: dict[str, Any] = {"format": kind, "looks_like": what}
        try:
            if kind == "pdf":
                entry.update(
                    ok=False, why="a PDF table cannot be imported safely; it needs checking by hand"
                )
            elif kind in ("kml", "kmz"):
                pts = kml_points(path)
                entry.update(
                    ok=bool(pts),
                    **(
                        {"coverage": per_ward(pts, places)}
                        if pts
                        else {"why": "no point placemarks"}
                    ),
                )
            elif kind in ("csv", "xlsx"):
                rows = table(path)
                if what == "crime":
                    entry.update(crime_summary(rows))
                else:
                    pts = table_points(rows)
                    if pts:
                        entry.update(ok=True, coverage=per_ward(pts, places))
                    else:
                        ward_col = next((h for h in (rows[0] if rows else {}) if "ward" in h), None)
                        entry.update(
                            ok=bool(rows),
                            rows=len(rows),
                            columns=list(rows[0]) if rows else [],
                            note=(
                                "counts by the old BBMP ward numbers: kept as they are, not mapped onto the 369 GBA wards"
                                if ward_col
                                else "no coordinates"
                            ),
                        )
            else:
                entry.update(ok=False, why="unknown format")
        except (
            ValueError,
            KeyError,
            zipfile.BadZipFile,
            ElementTree.ParseError,
            StopIteration,
            IndexError,
        ) as error:
            entry.update(ok=False, why=f"could not be read: {error!r}"[:200])
        report["files"][path.name] = entry
    return report


def write(report: dict[str, Any], out: Path) -> list[Path]:
    """Per-ward CSV for each usable point file. Zero means none in that file, never dark or unsafe."""
    made = []
    for name, entry in report["files"].items():
        cov = entry.get("coverage")
        if not cov:
            continue
        stem = re.sub(r"[^a-z0-9]+", "_", Path(name).stem.lower()).strip("_")
        path = out / f"opencity_{stem}_by_ward.csv"
        with path.open("w", newline="") as f:
            w = csv.writer(f)
            w.writerow(
                ["corporation", "ward", f"points in {name} (0 = none in this file, not dark)"]
            )
            for key, n in sorted(cov["by_ward"].items()):
                w.writerow([*key.split("|", 1), n])
        made.append(path)
    return made


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Check OpenCity files downloaded by hand")
    parser.add_argument("--folder", type=Path, default=INBOX)
    parser.add_argument("--write", action="store_true", help="write per-ward tables to results/")
    args = parser.parse_args(argv)
    report = check(args.folder)
    if not report["files"]:
        print(
            f"No files in {args.folder}. Download them by hand from data.opencity.in (the site asks a human check)."
        )
        return 0
    summary = {
        n: {k: v for k, v in e.items() if k != "coverage"}
        | (
            {"coverage": {k: v for k, v in e["coverage"].items() if k != "by_ward"}}
            if "coverage" in e
            else {}
        )
        for n, e in report["files"].items()
    }
    print(json.dumps(summary, indent=1))
    kinds = Counter(e["looks_like"] for e in report["files"].values() if e.get("ok"))
    print("usable:", dict(kinds))
    if args.write:
        out = ROOT / "results"
        (out / "opencity_import.json").write_text(json.dumps(summary, indent=1) + "\n")
        for p in write(report, out):
            print("written", p.relative_to(ROOT))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
