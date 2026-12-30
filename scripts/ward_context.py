"""BENGALURU_WARDS.md and results/bengaluru_wards.csv: what is mapped in each of the 369 wards. Reads files only.

An environmental context assessment, kept apart from any crime or danger estimate:
- it counts what OpenStreetMap shows (walkable roads, footpaths, crossings, roads tagged lit, places of help, transport);
- it gives no score, no rank and no colour, and never calls a ward safe or dangerous;
- "lit unknown" means no one mapped lighting there, not that the street is dark;
- there is no ward-level incident data, so none is shown or estimated.
"""

from __future__ import annotations

import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAP = ROOT / "web/models/citymap"
COLUMNS = (
    ("corporation", "Corporation"),
    ("ward", "Ward no."),
    ("name", "Ward"),
    ("area_km2", "Area km²"),
    ("walkable_km", "Walkable km"),
    ("footpath_km", "Footpath km"),
    ("sidewalk_tagged_km", "Sidewalk tagged km"),
    ("crossings", "Crossings"),
    ("lit_yes_km", "Lit: yes km"),
    ("lit_unknown_share", "Lit unknown"),
    ("place_police", "Police"),
    ("place_hospital", "Hospitals"),
    ("place_clinic", "Clinics"),
    ("place_pharmacy", "Pharmacies"),
    ("transit_bus", "Bus stops"),
    ("transit_metro", "Metro"),
)


def main() -> None:
    manifest = json.loads((MAP / "manifest.json").read_text())
    wards = [r for r in json.loads((MAP / "coverage.json").read_text()) if r["level"] == "ward"]
    wards.sort(key=lambda r: (r["corporation"], int(r["ward"]) if str(r["ward"]).isdigit() else 0))
    rows = []
    for w in wards:
        row = {k: w.get(k, 0) for k, _ in COLUMNS}
        row["corporation"] = w["corporation"].replace(" City Corporation", "")
        row["lit_unknown_share"] = (
            f"{w.get('lit_unknown_km', 0) / w['all_km']:.0%}" if w.get("all_km") else "n/a"
        )
        rows.append(row)
    out = ROOT / "results/bengaluru_wards.csv"
    with out.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=[k for k, _ in COLUMNS])
        writer.writeheader()
        writer.writerows(rows)
    source = manifest.get("source", {})
    lines = [
        "# Bengaluru wards: what is mapped (environmental context)",
        "",
        f"Made by `python3 scripts/ward_context.py` from the map build ({'OpenStreetMap until ' + source.get('osm_data_until', '?')[:10]}, ODbL-1.0, "
        "© OpenStreetMap contributors). The same table as CSV: `results/bengaluru_wards.csv`.",
        "",
        "**What this is not.** It is not a crime map and not a safety rating. No ward is called safe or dangerous, "
        "nothing is scored or ranked, and no incidents are estimated: there is no open ward- or street-level incident "
        "data for Bengaluru. City and district crime totals exist (Bengaluru City Police, Karnataka State Police), but "
        "they cannot be divided among streets or wards, and they are not used here.",
        "",
        "**How to read it.** Every number counts what volunteers have mapped in OpenStreetMap. A zero can mean "
        '"not mapped" as well as "not there". "Lit unknown" is the share of road length with no lighting tag: '
        "it does **not** mean dark. A mapped police station or hospital is not a verified open service.",
        "",
        "| " + " | ".join(h for _, h in COLUMNS) + " |",
        "| " + " | ".join("---" for _ in COLUMNS) + " |",
    ]
    for r in rows:
        lines.append("| " + " | ".join(str(r[k]) for k, _ in COLUMNS) + " |")
    (ROOT / "BENGALURU_WARDS.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(len(rows), "wards written")


if __name__ == "__main__":
    main()
