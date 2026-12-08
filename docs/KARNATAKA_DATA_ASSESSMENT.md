# Karnataka data availability — 29 November 2026

## Verdict
Public Karnataka datasets exist. No suitable open, synchronized personal-safety incident dataset was verified. Annual district totals cannot validate next-hour H3 forecasts, warning lead time or multimodal personal danger inference. Do not train on invented timestamps or spread annual totals over hexagons and call that real data.

## Verified catalogue records
| Source | Contents | Appropriate use | Status |
|---|---|---|---|
| [Karnataka 2025](https://data.opencity.in/dataset/karnataka-crime-data-2025) | District/commissionerate IPC/BNS and SLL totals; CSV listed as 1.1 KiB | Annual context, source coverage, count validation | Catalogue verified; CSV and datastore returned HTTP 403 |
| [Karnataka 2024](https://data.opencity.in/dataset/karnataka-crime-data-2024) | District totals and crime categories; SCRB report | Descriptive analysis, label comparison | Original CSV URL returned HTTP 403 |
| [Karnataka Legislative Council reply](https://kla.kar.nic.in/council/Replies/unstarred/20032025/usq1497%2820032025%29.pdf) | Published district crime table | Primary-source reconciliation | Download certificate verification failed; not bypassed |
| [Bengaluru 2023](https://data.opencity.in/dataset/bengaluru-crime-data-2023) | Annual city crime records | Context, not hourly model training | Existing manifest; not downloaded this review |

OpenCity identifies Karnataka State Police as source and lists Other (Public Domain). This is publisher metadata, not a complete independent legal determination. The user has no local Karnataka file. No Karnataka numbers are displayed as measured results.

## Integration delivered
The application includes Bengaluru with forecast disabled and a source/availability explanation. `/api/v1/regions/karnataka/data` serves no records until a real CSV passes validation. The import adapter preserves original bytes with SHA-256, checks schema, nonnegative integers, duplicate units and published totals, and atomically publishes a context report. Parser tests use explicitly synthetic examples, never as research results.

```powershell
uv run python -m vigilia.data.karnataka --csv "C:\path\ka-district-wise-2025.csv" --year 2025
```

The adapter is pending validation against the actual file because access failed. Schema assumptions follow the published data dictionary. If headings change, it fails instead of guessing. A future successful import must be manually reconciled with the publisher before claiming confirmed authenticity.

## What is needed for local forecasting
Authorized de-identified event data with occurrence/report timestamps, coarse coordinates, label definitions, dispatch availability timestamps, geographic coverage and sufficient chronological history. Keep separate forward test windows and explicit underreporting limitations. IPC/BNS transition and district/unit changes must be harmonized rather than silently treated as a stable time series. No resident-level risk or causal crime-prevention conclusion follows from aggregate counts.
