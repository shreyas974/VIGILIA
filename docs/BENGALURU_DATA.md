# Bengaluru data

## In the app

All from OpenStreetMap (© OpenStreetMap contributors, ODbL), taken from the southern India extract. The extract itself was
deleted after the map was made; rebuilding the map needs a new download.

| What | Amount |
| --- | --- |
| Streets and paths people may walk on | 175,859 |
| Crossings / pieces between them, for routes | 291,656 / 370,561 |
| Named stops | 2,762 bus, 87 metro, 19 railway |
| Hospitals / clinics / pharmacies | 1,378 / 1,129 / 1,059 |
| Police stations | 173 |
| Street lamps on the map | 6,105 |

Walking routes are worked out on the device, so a destination is not sent to a route service. Map pictures come
from openstreetmap.org, which therefore sees which part of the map is open. Weather comes from Open-Meteo.

**Lighting.** Only 2,415 streets are marked as lit and 162 as unlit. For 173,282 nothing is known. The app says
this, and that the map cannot tell whether a lamp works.

**Phone numbers** come from the map and can be old. 112 is always shown.

## Searched on 26 December 2026

| Source | Found | Used |
| --- | --- | --- |
| OpenCity: zone-wise streetlights 2024, ward goods, police jurisdictions, police stations | Listed as public domain | **No.** The site asks visitors to prove they are human, and a program must not get around that. The project's owner can download the files by hand |
| NCRB, Crime in India | The site opens. Yearly totals for whole cities; reuse terms not confirmed | No. A city total says nothing about one person, street or evening |
| Bengaluru City Police, BMTC, BMRCL, data.gov.in | The sites open. No bulk file was checked | No. Stops and stations come from OpenStreetMap |
| BBMP | Did not answer | No |

To add the OpenCity files: save them in `data/raw/opencity_bengaluru_2023/`, enter their address, licence, date and
SHA-256 in `configs/datasets.yaml`, and run `scripts/verify_datasets.py`.

## What the app does not claim

- No area is called safe or dangerous.
- No crime figure is turned into a chance for one person.
- A listed lamp, hospital or police station may be closed, moved or broken.
