# Dataset inventory — 30 December 2026

Every dataset VIGILIA has used, from the committed data locks (`configs/data_locks/*.lock.json`: file, source URL,
SHA-256 and size of each file as first fetched). "On this laptop" was checked on 30 Dec 2026. Nothing here was
downloaded today.

| Dataset | Owner and source | Licence | Used for | Files | Size | On this laptop |
| --- | --- | --- | --- | --- | --- | --- |
| Law Enforcement Dispatched Calls for Service: Closed | San Francisco Dept. of Emergency Management (DataSF, Socrata API) | PDDL-1.0 | H1 place-and-time | 143 pages | 0.35 GB | no |
| Open-Meteo Historical Weather | Open-Meteo | CC-BY-4.0 | H1 weather features | 13 | <0.01 GB | no |
| FSD50K | Music Technology Group, UPF (Zenodo 4060432) | CC-BY-4.0 dataset, per-clip CC | H2 sound | 11 | 24.68 GB | no |
| YAMNet | Google (TensorFlow Models) | Apache-2.0 | H2 sound embeddings | 5 | 0.02 GB | no (the browser head is exported) |
| TAU Urban Acoustic Scenes 2020 Mobile, dev | Tampere University (Zenodo 3819968) | non-commercial | sound false alarms in city noise | 18 | 27.36 GB | no |
| ExtraSensory | UC San Diego (Vaizman, Ellis, Lanckriet) | ExtraSensory terms | H3 movement, H5 fusion | 4 | 0.23 GB | no |
| GeoLife GPS Trajectories 1.3 | Microsoft Research Asia | MSR-LA, non-commercial | H4 route | 1 | 0.31 GB | no |
| UCI HAR | UCI | CC-BY-4.0 | movement exploration | 1 | 0.06 GB | no |
| WISDM 2019 | Fordham University (UCI) | CC-BY-4.0 | movement exploration | 1 | 0.31 GB | no |
| OpenStreetMap, India South extract (28 Dec 2026) | OSM contributors (Geofabrik) | ODbL-1.0 | the Bengaluru map | 1 | 0.56 GB | **yes** |
| OpenStreetMap, older extracts and places | OSM contributors | ODbL-1.0 | earlier map, places | 4 | 0.62 GB | no |
| Companion sentences (461 typed, six sets) | written and labelled by the developers | repository | companion checks | 6 | small | yes |
| Fine-tune sentences (967) | written by the developers; similar test sentences removed | repository | 1.7B LoRA trial | 1 | small | yes |
| Kannada samples (3) | made with espeak-ng | — | listening only | 3 | small | yes, not in git |

**Never available:** KFall (falls; access not granted, so H6 was not run), StudentLife and K-EmoPhone (reply delays;
unreachable or not granted, so H7 was not run), any street-level incident data for Bengaluru, any real speech
from VIGILIA users.

**Checksums.** The SHA-256 of every file is in its lock. A re-download is checked against it: a file whose
checksum differs is a different version and is reported, never used silently. DataSF pages are an API query, so
a fresh query may differ from the November copy; the lock tells which.

**Re-downloading** everything above would take about 54 GB. The two big ones are FSD50K (24.7 GB) and TAU (27.4 GB).
The H1, H3, H4 and H5 data together are about 0.9 GB. Even then, a rerun would be a **reproduction** of a test that was
already opened on 23 Nov 2026, not a new confirmatory test.
