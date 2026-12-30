"""BENGALURU_COVERAGE.md from the map build (web/models/citymap/manifest.json and coverage.json). Reads files only.

    python3 scripts/coverage_report.py
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAP = ROOT / "web/models/citymap"


def main() -> None:
    manifest = json.loads((MAP / "manifest.json").read_text())
    rows = json.loads((MAP / "coverage.json").read_text())
    city = next(r for r in rows if r["level"] == "city")
    corps = sorted((r for r in rows if r["level"] == "corporation"), key=lambda r: r["name"])
    wards = [r for r in rows if r["level"] == "ward"]
    per = manifest["wards"]["per_corporation"]
    g = lambda r, k: r.get(k, 0)  # noqa: E731  a missing count in the build means none were mapped
    pct = lambda a, b: f"{100 * a / b:.1f}%" if b else "—"  # noqa: E731

    lines = [
        "# Bengaluru map coverage",
        "",
        f"Made by `python3 scripts/coverage_report.py` from the map build of {manifest['built_at'][:10]} "
        f"(OpenStreetMap data until {manifest['source']['osm_data_until'][:10]}, {manifest['source']['licence']}, "
        f"{manifest['source']['attribution']}).",
        "",
        "**Map coverage is not safety-data coverage.** The map can show every ward, road and mapped place. It says nothing",
        "about how safe a street is: there is no street-level incident data, no streetlight inventory with working status,",
        "and no live crowd or lighting data. Nothing on the map is labelled safe or dangerous.",
        "",
        "Boundaries: " + manifest["boundary_source"] + ".",
        "",
        "## Wards",
        "",
        "| Corporation | Wards in the map | Numbered 1 to | Missing numbers | Area km² |",
        "| --- | --- | --- | --- | --- |",
    ]
    for c in corps:
        p = per[c["name"]]
        lines.append(f"| {c['name'].replace(' City Corporation', '')} | {p['wards']} | {p['highest_number']} | "
                     f"{', '.join(map(str, p['missing_numbers'])) or 'none'} | {c['area_km2']:.1f} |")
    w = manifest["wards"]
    lines += [
        f"| **All five** | **{w['wards']}** | | **none** | **{city['area_km2']:.1f}** |",
        "",
        f"The ward outlines together cover {w['ward_union_km2']} km² of the city's {w['city_km2']} km² "
        f"(gap {w['gap_km2']} km², overlap {w['overlap_km2']} km², duplicate keys {len(w['duplicate_keys'])}). "
        f"Edge checks in 8 directions: {sum(e['inside_ok'] and e['outside_ok'] for e in manifest['edge_checks'])} of 8 correct.",
        "'Verified' here means consistent with the OpenStreetMap outlines, **not** checked against the GBA 2025 notification.",
        "",
        "## Roads, walking and lighting",
        "",
        "| Corporation | All ways km | Walkable km | Footpaths km | Sidewalk tagged km | Lit: yes km | Lit: no km | Lit: unknown | Crossings |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for c in [*corps, city]:
        name = "**Whole city**" if c is city else c["name"].replace(" City Corporation", "")
        lines.append(f"| {name} | {g(c, 'all_km'):,.0f} | {g(c, 'walkable_km'):,.0f} | {g(c, 'footpath_km'):,.0f} | {g(c, 'sidewalk_tagged_km'):,.0f} | "
                     f"{g(c, 'lit_yes_km'):,.0f} | {g(c, 'lit_no_km'):,.0f} | {pct(g(c, 'lit_unknown_km'), g(c, 'all_km'))} | {g(c, 'crossings'):,} |")
    lines += [
        "",
        f"Lighting is known only where OpenStreetMap has a `lit` tag: unknown for {pct(city['lit_unknown_km'], city['all_km'])} of the "
        "city's ways. A `lit=yes` tag says a light was mapped, not that it works tonight.",
        "",
        "## Places of help and transport (as mapped)",
        "",
        "| Corporation | Police | Hospitals | Clinics | Pharmacies | Bus stops | Metro stations | Rail stations |",
        "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for c in [*corps, city]:
        name = "**Whole city**" if c is city else c["name"].replace(" City Corporation", "")
        lines.append(f"| {name} | {g(c, 'place_police')} | {g(c, 'place_hospital')} | {g(c, 'place_clinic')} | {g(c, 'place_pharmacy')} | "
                     f"{g(c, 'transit_bus')} | {g(c, 'transit_metro')} | {g(c, 'transit_rail')} |")
    empty = {k: sum(1 for r in wards if not g(r, k)) for k in ["place_police", "place_hospital", "transit_bus", "footpath_km", "lit_yes_km"]}
    lines += [
        "",
        "A mapped hospital or police station is a place on the map, not a verified open service.",
        "",
        "## Wards with nothing of a kind mapped",
        "",
        "| What | Wards without it (of 369) |",
        "| --- | --- |",
        f"| Police station | {empty['place_police']} |",
        f"| Hospital | {empty['place_hospital']} |",
        f"| Bus stop | {empty['transit_bus']} |",
        f"| Any footpath | {empty['footpath_km']} |",
        f"| Any way tagged lit=yes | {empty['lit_yes_km']} |",
        "",
        "## Safety data",
        "",
        "| Data | Available | Note |",
        "| --- | --- | --- |",
        "| Ward and corporation outlines | Yes, 369 wards | OpenStreetMap; GBA notification not compared |",
        "| Road and footpath network | Yes | OpenStreetMap, as mapped |",
        "| Streetlights | Partly | Only `lit` tags; no inventory, no working status |",
        "| Police stations, hospitals, clinics, pharmacies | Yes, as mapped | Not checked as open services |",
        "| Bus, metro and rail stops | Yes, as mapped | No timetables |",
        "| Historical incident data for Bengaluru streets | **No** | Only city-level police totals exist publicly; never spread over streets |",
        "| Live crowd or lighting | **No** | Never invented |",
        "",
        "Missing, as recorded by the build: " + "; ".join(manifest["missing"]) + ".",
        "",
    ]
    (ROOT / "BENGALURU_COVERAGE.md").write_text("\n".join(lines))
    print("\n".join(lines[14:22]))


if __name__ == "__main__":
    main()
