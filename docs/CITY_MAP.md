# City map (Greater Bengaluru)

The page "Map" (`/nearby`; `/map` forwards there) draws all of the Greater Bengaluru Authority (GBA) area on the
device. It is the app's only map page: it also lists the nearest hospitals, police stations, pharmacies, metro
stations and bus stops (from `bengaluru_places.json`) around a sample point, an area you search for, or your
position, numbered on the map. The old Nearby help page with map pictures from OpenStreetMap's servers is gone. It uses vector
tiles that VIGILIA serves itself, so no tile, search or route request leaves the computer. The page shows what
OpenStreetMap contributors have mapped. It never calls a place safe or dangerous, and it shows no incidents,
because there is no public data on incidents with a time and a place.

## Build it

```bash
# once: the map tools (about 270 MB, outside the repository)
python3 -m venv .venv-map
.venv-map/bin/pip install osmium geopandas shapely pyproj pyogrio mapbox-vector-tile pyyaml pydantic pytest

.venv-map/bin/python -m pip install freetype-py   # or: uv pip install --python .venv-map/bin/python freetype-py
# the build (about 11 minutes and 4.2 GB of memory on an i5-11400H)
PYTHONPATH=src .venv-map/bin/python -m vigilia.data.citymap
# show the city outlines it would choose, without building
PYTHONPATH=src .venv-map/bin/python -m vigilia.data.citymap --discover

cd web && npm run build      # copies the tiles into web/models/citymap and vendors MapLibre
```

Input: the newest `data/raw/osm_india_southern/*.osm.pbf`, or the file named in `VIGILIA_CITYMAP_PBF`.
Output: `data/processed/web_models/citymap/`, which holds `tiles/{z}/{x}/{y}.pbf` (zoom 9–15),
`fonts/` (letters for names), `boundaries.geojson`, `coverage.json` (every ward) and `manifest.json` (the source hash,
the checks and the counts). About 80 MB, most of it buildings.
Neither the data nor the tiles are committed.

## Source and licence

- Geofabrik "India, southern zone" extract, `southern-zone-261228.osm.pbf`, 562,619,971 bytes,
  sha256 `c707da44…3284af`, with OpenStreetMap data until 2026-12-28 21:21 UTC.
  Its lock file is `configs/data_locks/osm_india_southern_2026_12_28.lock.json`.
- Licence: ODbL 1.0. The map shows "© OpenStreetMap contributors" at all times.
- The renderer is MapLibre GL JS 5.24.2 (BSD-3-Clause). It is vendored into `web/vendor/maplibre/` with its
  licence, and runs under the strict security header: the CSP build, a worker from `'self'`, and no fonts or icons
  from outside.
- Names on the map are drawn from letter files that `vigilia.data.mapfont` makes from the Inter font installed on
  this computer (`/usr/share/fonts/opentype/inter`, Debian package fonts-inter, SIL Open Font License 1.1), with
  FreeType (freetype-py, build tool only). Only Latin letters: MapLibre cannot join Kannada letters, so a name is
  drawn from `name:en`, or the Latin part of `name`; Kannada names stay in search and in the tap boxes.

## 3D and your own trip

- **3D** tilts the map and raises the buildings. Of 864,832 mapped buildings only 14,185 (1.6%) have a mapped
  height (`height` or `building:levels`, 3.2 m a floor). The switch decides how the rest are drawn:
  - *All buildings*: the rest rise as low 6 m blocks in a lighter colour, keyed "Height not mapped: drawn as a
    low block".
  - *Mapped heights only*: the rest stay flat outlines.
  A height in feet or written unclearly is treated as not mapped, never guessed.
- **Record my trip** draws your own way through the city from your phone's position, coloured by how you said you
  travel: walk (dotted), bus, metro, or car or auto. You press the way; VIGILIA does not guess it. It shows the
  distance by each way, the time and the speed now, and follows you (in 3D it turns with your direction).
  Readings rougher than 60 m, jumps faster than 180 km/h and wobble under 4 m are not drawn
  (`web/src/route/trip.js`). The trip lives only in the page: not stored, not sent, gone when the page closes.
  It is not a VIGILIA journey: it alerts nobody.
- No buses or trains of other people are shown: there is no open live feed for Bengaluru, and nothing is invented.

## Boundaries, as mapped in OpenStreetMap

| Level | What | Count | Area |
|---|---|---|---|
| 7 | Bengaluru, operator "Greater Bengaluru Authority" (relation/7902476) | 1 | 717.21 km² |
| 8 | City Corporations (`local_authority:IN=municipal_corporation`) | 5 | |
| 10 | Wards (`local_authority:IN=ward`) | 369 | |

The builder checks the ward map on every build. Results for this extract:

- Wards per corporation: Central 63, East 50, North 72, South 72, West 112.
  The numbering is complete in each corporation (ward numbers repeat between corporations, so a ward is keyed by
  corporation plus number).
- All wards together cover 717.21 km². The gap is 0.003 km², overlap 0, area outside the city 0,
  with no duplicates and no shapes that needed repair. 8 of 8 edge checks passed.

**Caveat:** the ward outlines were last edited in OpenStreetMap on 2025-11-26 and carry no `source` tag.
They have **not been checked against the GBA's own notification**. The page says "Boundary as mapped in
OpenStreetMap" and never presents them as official.

## What the map holds (inside the city outline)

| | Whole city | Central | East | North | South | West |
|---|---|---|---|---|---|---|
| Area, km² | 717.2 | 77.9 | 163.7 | 159.8 | 152.3 | 163.6 |
| Mapped ways, km | 18,184 | 2,325 | 3,433 | 3,860 | 3,947 | 4,620 |
| Footpaths, km | 1,445 | 442 | 286 | 206 | 281 | 231 |
| Ways tagged lit=yes, km | 585 | 138 | 123 | 125 | 130 | 71 |
| Ways tagged lit=no, km | 92.5 | 8.7 | 4.5 | 6.0 | 41.4 | 31.8 |
| Lighting not mapped, km | 17,506 | 2,178 | 3,305 | 3,729 | 3,776 | 4,518 |
| Ways with sidewalk tags, km | 987 | 194 | 211 | 151 | 306 | 125 |
| Hospitals | 1,057 | 224 | 131 | 179 | 204 | 319 |
| Police stations | 133 | 46 | 18 | 19 | 22 | 28 |
| Metro stations | 80 | | | | | |
| Bus stops | 1,998 | 322 | 247 | 408 | 387 | 634 |

The figures per ward are in `coverage.json`. The tiles also cover a margin around the city, so the counts in the
manifest (for example 141 police stations and 87 metro stations) are a little higher than these.

Places mapped as building outlines are counted at the outline's centre. A place with the same kind and name within
250 m is kept only once (42 places and 973 stops were dropped this way). Unnamed places are never merged.

## Data gaps that matter for VIGILIA

- **Lighting:** about 96% of the mapped length has no lighting tag. The "Lighting as mapped" view shows unknown in
  its own colour, and a walk says "The map has almost no information about street lights here". A `lit=yes` tag
  does not mean that a lamp works.
- **Pavements:** only about 5% of the length has sidewalk tags.
- **Missing layers:** these are not on the map, and the page says so.
  - official GBA ward files
  - a streetlight inventory (BESCOM or GBA)
  - incidents with a time and a place
  - sound or movement data

## Privacy

- Your position is off until you press "Show my position". It stays in the page, is never stored or sent, and
  stops when you leave the page.
- Walks are planned on the device (`web/src/route/planner.js`) over the existing Bengaluru walking graph.
  "I need help" and "Call 112" stay in the top bar on this page.

## Tests

- `tests/test_citymap.py`: tile maths; city and ward choice; gaps and overlaps; edge checks; metro before rail; one
  of each named place; Latin names; building heights; the letter files' format.
- `web/test/trip.test.js`: legs by the way you chose, the line stays joined, rough readings and jumps left out.
- `web/test/citymap.test.js`:
  - no outside addresses, fonts or icons
  - no inline style or script
  - unknown always has its own colour
  - no safe or danger words
  - every text has Kannada
  - each view is checked against MapLibre's own style rules
  - the tiles start at a zoom where the whole city fits
