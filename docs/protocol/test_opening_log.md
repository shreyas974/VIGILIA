# Test opening log

**Five test splits were opened on 23 November 2026**, each recorded here before it was read. Each opening is recorded here before it happens, as evaluation
protocol v1 (section 13) requires. A split is opened once; a second opening needs a new row and a
reason.

| Date | Dataset | Split | Protocol version | Commit | Opened by | Reason |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-11-23 | sf_dispatch_closed | 2025 test year | v1.2 (v1 + amendments 1.1, 1.2) | commit a29091f | SHREYAS | H1 and SC3: evaluate the frozen place-and-time models once |
| 2026-11-23 | extrasensory | outer test folds (H3, H5) | v1.2 (v1 + amendments 1.1, 1.2) | commit a29091f | SHREYAS | H3 and H5: score the frozen ExtraSensory experts once |
| 2026-11-23 | geolife | test people (H4a, H4b) | v1.2 (v1 + amendments 1.1, 1.2) | commit a29091f | SHREYAS | H4a and H4b: score the frozen route expert once |
| 2026-11-23 | fsd50k | evaluation split (H2) | v1.2 (v1 + amendments 1.1, 1.2) | commit a29091f | SHREYAS | H2 (v1.1) and the O1.2 Cllr target: score the frozen sound expert once |
| 2026-11-23 | tau_urban_2020_mobile | development fold 1 evaluation list, devices A-C | v1.2 (v1 + amendments 1.1, 1.2) | commit a29091f | SHREYAS | Sound false alarms per hour at the frozen threshold |
