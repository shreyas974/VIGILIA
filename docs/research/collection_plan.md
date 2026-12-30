# Bengaluru collection plan: study areas and coverage matrix

Written 31 December 2026. The 20 localities below are **candidate study areas**. They are not administrative
assignments, and not safety classifications: no area is called safe or unsafe.

## Study areas checked against the GBA ward map

Each locality's point is taken from OpenStreetMap (southern India extract of 28 Dec 2026, © OpenStreetMap
contributors): its `place=suburb` node, or, for MG Road and Cubbon Park, the metro station of that name, and for
Majestic the Kempegowda Bus Station. The ward is the one of the 369 GBA wards (`web/models/citymap/boundaries.geojson`)
that contains that point. A locality usually spans several wards; the ward walked on each journey is read on the
phone from the person's own position and recorded in the file. The same table as CSV: `results/study_areas.csv`.

| Plan region | Locality | Mapped point (OpenStreetMap) | Corporation on the GBA map | Ward containing the point | Plan region matches |
| --- | --- | --- | --- | --- | --- |
| North | Yelahanka | node/430143744 (place=suburb) | Bengaluru North City Corporation | 3 Yelahanka Old Town | yes |
| North | Hebbal | node/529277252 (place=suburb) | Bengaluru North City Corporation | 56 Hebbal | yes |
| North | Sahakara Nagar | — (not a mapped place name) | not found | not found | — |
| North | Jakkur | node/533588736 (place=suburb) | Bengaluru North City Corporation | 17 Jakkur | yes |
| South | Jayanagar | node/429853334 (place=suburb) | Bengaluru South City Corporation | 8 Tilak Nagara | yes |
| South | JP Nagar | node/429853335 (place=suburb) | Bengaluru South City Corporation | 15 Shakambarinagara | yes |
| South | Banashankari | node/12816045429 (place=suburb) | Bengaluru West City Corporation | 96 Kathriguppe | no |
| South | BTM Layout | node/447032046 (place=suburb) | Bengaluru South City Corporation | 18 Viswamanava Kuvempu Ward | yes |
| East | Whitefield | node/377219489 (place=suburb) | Bengaluru East City Corporation | 38 Whitefield | yes |
| East | KR Puram | node/442134548 (place=suburb) | Bengaluru East City Corporation | 14 K.R Pura | yes |
| East | Marathahalli | node/442068273 (place=suburb) | Bengaluru East City Corporation | 45 Marathahalli | yes |
| East | Indiranagar | node/448991617 (place=suburb) | Bengaluru Central City Corporation | 23 Jogpalya | no |
| West | Rajajinagar | node/429857523 (place=suburb) | Bengaluru West City Corporation | 63 Rajajinagara | yes |
| West | Vijayanagar | node/429857524 (place=suburb) | Bengaluru West City Corporation | 77 Maruthi Mandira Ward | yes |
| West | Nagarbhavi | node/1285911548 (place=suburb) | Bengaluru West City Corporation | 25 Vinayaka Layout | yes |
| West | Basaveshwaranagar | node/7257126382 (place=suburb) | Bengaluru West City Corporation | 43 Kethamaranahalli | yes |
| Central | MG Road | node/6400857554 (metro station) | Bengaluru Central City Corporation | 25 Ashokanagar | yes |
| Central | Cubbon Park surroundings | node/6400857555 (metro station) | Bengaluru Central City Corporation | 3 Vasanth Nagar | yes |
| Central | Majestic | node/2398074914 (bus station) | Bengaluru Central City Corporation | 59 Nehru Nagar | yes |
| Central | Shivajinagar | node/429303186 (place=suburb) | Bengaluru Central City Corporation | 5 Shivajinagar | yes |

What this shows:

- **19 of 20** localities have a mapped point; **17 of 19** lie in the corporation the plan expected.
- **Banashankari**: its mapped point lies in the **West** corporation (ward 96 Kathriguppe), not South.
- **Indiranagar**: its mapped point lies in the **Central** corporation (ward 23 Jogpalya), not East.
- **Sahakara Nagar**: not a mapped place name and not a ward name. Choose a specific street with the volunteers and
  let the phone read its ward.
- All five corporations are covered by at least three localities.

## Environments and times

Each journey records one kind of place: residential street, commercial street, college campus, park, near public
transport, or pedestrian footpath. Periods: morning (6:00 to 12:00), afternoon (12:00 to 16:00), early evening
(16:00 to 19:00). The phone refuses study recordings outside 6:00 to 19:00. No late-night or isolated walks.

## Coverage matrix (filled by the importer from real journeys only)

`.venv/bin/python -m vigilia.data.fieldwork --write` writes `data/metadata/coverage_matrix.csv` with one row per
corporation, ward, locality, kind of place and period:

| Column | Meaning |
| --- | --- |
| corporation, ward, ward_name | From the GBA ward map on the phone |
| locality | The planned study area |
| environment, period | As recorded |
| participants, journeys, hours | Counts of accepted journeys |
| with_movement, with_gps, with_sound | Journeys where that sensor covered more than half the time |
| mean_quality | Mean quality score (0 to 1) of those journeys |

**Today the matrix is empty: no participant journey has been recorded.** A small study will cover a few dozen of the
369 wards at most. It will not represent all 369 wards, and no result will be described as if it did.
