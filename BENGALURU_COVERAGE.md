# Bengaluru map coverage

Made by `python3 scripts/coverage_report.py` from the map build of 2026-12-29 (OpenStreetMap data until 2026-12-28, ODbL-1.0, © OpenStreetMap contributors).

**Map coverage is not safety-data coverage.** The map can show every ward, road and mapped place. It says nothing
about how safe a street is: there is no street-level incident data, no streetlight inventory with working status,
and no live crowd or lighting data. Nothing on the map is labelled safe or dangerous.

Boundaries: OpenStreetMap administrative boundaries: the GBA area (admin level 7), its City Corporations (8) and wards (10), as mapped; not checked against the GBA delimitation notifications.

## Wards

| Corporation | Wards in the map | Numbered 1 to | Missing numbers | Area km² |
| --- | --- | --- | --- | --- |
| Bengaluru Central | 63 | 63 | none | 77.9 |
| Bengaluru East | 50 | 50 | none | 163.7 |
| Bengaluru North | 72 | 72 | none | 159.8 |
| Bengaluru South | 72 | 72 | none | 152.3 |
| Bengaluru West | 112 | 112 | none | 163.6 |
| **All five** | **369** | | **none** | **717.2** |

The ward outlines together cover 717.21 km² of the city's 717.21 km² (gap 0.003 km², overlap 0.0 km², duplicate keys 0). Edge checks in 8 directions: 8 of 8 correct.
'Verified' here means consistent with the OpenStreetMap outlines, **not** checked against the GBA 2025 notification.

## Roads, walking and lighting

| Corporation | All ways km | Walkable km | Footpaths km | Sidewalk tagged km | Lit: yes km | Lit: no km | Lit: unknown | Crossings |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Bengaluru Central | 2,325 | 2,008 | 442 | 194 | 138 | 9 | 93.7% | 2,468 |
| Bengaluru East | 3,432 | 2,552 | 286 | 211 | 122 | 4 | 96.3% | 967 |
| Bengaluru North | 3,860 | 3,340 | 206 | 151 | 124 | 6 | 96.6% | 643 |
| Bengaluru South | 3,947 | 3,261 | 281 | 306 | 130 | 41 | 95.7% | 1,142 |
| Bengaluru West | 4,620 | 4,164 | 231 | 125 | 71 | 32 | 97.8% | 872 |
| **Whole city** | 18,184 | 15,325 | 1,445 | 987 | 585 | 92 | 96.3% | 6,092 |

Lighting is known only where OpenStreetMap has a `lit` tag: unknown for 96.3% of the city's ways. A `lit=yes` tag says a light was mapped, not that it works tonight.

## Places of help and transport (as mapped)

| Corporation | Police | Hospitals | Clinics | Pharmacies | Bus stops | Metro stations | Rail stations |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Bengaluru Central | 46 | 224 | 227 | 211 | 322 | 19 | 4 |
| Bengaluru East | 18 | 131 | 173 | 193 | 247 | 13 | 6 |
| Bengaluru North | 19 | 179 | 212 | 147 | 408 | 2 | 7 |
| Bengaluru South | 22 | 204 | 190 | 241 | 387 | 24 | 0 |
| Bengaluru West | 28 | 319 | 213 | 191 | 634 | 22 | 6 |
| **Whole city** | 133 | 1057 | 1015 | 983 | 1998 | 80 | 23 |

A mapped hospital or police station is a place on the map, not a verified open service.

## Wards with nothing of a kind mapped

| What | Wards without it (of 369) |
| --- | --- |
| Police station | 276 |
| Hospital | 89 |
| Bus stop | 19 |
| Any footpath | 59 |
| Any way tagged lit=yes | 193 |

## Safety data

| Data | Available | Note |
| --- | --- | --- |
| Ward and corporation outlines | Yes, 369 wards | OpenStreetMap; GBA notification not compared |
| Road and footpath network | Yes | OpenStreetMap, as mapped |
| Streetlights | Partly | Only `lit` tags; no inventory, no working status |
| Police stations, hospitals, clinics, pharmacies | Yes, as mapped | Not checked as open services |
| Bus, metro and rail stops | Yes, as mapped | No timetables |
| Historical incident data for Bengaluru streets | **No** | Only city-level police totals exist publicly; never spread over streets |
| Live crowd or lighting | **No** | Never invented |

Missing, as recorded by the build: The GBA's own notified boundary files (OpenCity asks for a human check: download by hand), to check the mapped ones; Streetlight inventory with working status; Crowd or live lighting data (never invented).

## Official Bengaluru sources checked on 30 December 2026

| Source | What it has | Status |
| --- | --- | --- |
| [OpenCity: Bengaluru zone-wise streetlights](https://data.opencity.in/dataset/bengaluru-zone-wise-streetlights) | BBMP streetlight maps (KML) and lists by zone, 2024; public domain per OpenCity | **Not downloaded**: the site asks "Verify you are human", which only you can answer. Not all eight zones confirmed. No working status, so a mapped light still does not mean lit tonight |
| [OpenCity: Bengaluru streetlights by ward](https://data.opencity.in/dataset/bengaluru-streetlights) | Streetlight count per (old BBMP) ward | Not downloaded (same check); "No licence provided"; old 198/243-ward numbering, not the 369 GBA wards |
| [OpenCity: Bengaluru crime data 2023](https://data.opencity.in/dataset/bengaluru-crime-data-2023) | City-wide totals by crime type, 2021–2023 (Bengaluru City Police) | Not downloaded. City totals only: **cannot** be turned into ward or street incidents, and will not be |
| [OpenCity: Bengaluru City Police](https://data.opencity.in/dataset?organization=bengaluru-city-police) | Police station locations; Karnataka district crime tables 2022–2025 | Not downloaded; station locations could be compared with the 133 mapped in OpenStreetMap |

The ward-by-ward table of what is mapped is in `BENGALURU_WARDS.md`.

## Importers ready for the OpenCity files (30 Dec 2026)

The pages were opened in the browser for you to pass the human check. Nothing went around it.

**Steps:**
1. Download the files by hand into `data/raw/opencity/` (not in git). Keep the words "streetlight", "crime" or
   "police" in the file names.
2. Check them: `.venv/bin/python -m vigilia.data.opencity`
3. Add them: `.venv/bin/python -m vigilia.data.opencity --write`. This writes `results/opencity_import.json` and
   one per-ward CSV for each map file.

**What each file may become** (`src/vigilia/data/opencity.py`, 8 tests on made-up files):

| File | Becomes | Never |
| --- | --- | --- |
| Streetlight map (KML, KMZ, or CSV with coordinates) | points per ward of the 369 GBA wards; points outside the city and duplicates are counted | a ward with no points is "none in this file", **never "dark"** |
| Streetlights by old ward (CSV) | kept with the old BBMP ward numbers | mapped onto the 369 new wards (the boundaries differ) |
| Crime 2021–2023 (CSV or XLSX) | city-wide totals by crime type and year | divided among wards or streets, or turned into a chance for a place |
| Police stations (CSV or KML with coordinates) | points per ward, next to the 133 police places in OpenStreetMap | |
| PDF tables | reported as not importable | guessed from text |

**Real coverage:** **Not measured.** No OpenCity file has been downloaded yet. A timing check with 100,000 random
points over the real 369 ward outlines took 1.1 s.
