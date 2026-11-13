# Data handling rules

**Data is downloaded only by code, only when the registry allows it, and only with the columns the
project needs. Held-out periods are checked for integrity but never explored.** These rules apply
from M1 on and are enforced in code where possible.

| Rule | Detail | Enforced by |
| --- | --- | --- |
| Registry gate | A dataset can be downloaded only when `configs/datasets.yaml` marks it `registered`: source, licence and access terms recorded and confirmed | `vigilia.data.guard.require_downloadable` |
| Minimum columns | Free-text notes in the San Francisco dispatch data are never fetched. Sensitive calls are used as published, without location | Column lists in `vigilia.data.sf_dispatch` and `vigilia.data.recorder` |
| Raw is immutable | Raw files are written once, recorded in a lock with size, SHA-256, row count and the publisher's count, and never edited. Typed and derived data is rebuilt from raw by code | `configs/data_locks/`, `verify` commands |
| No data in Git | Everything under the data root (`$VIGILIA_DATA_DIR` or `data/`) is ignored by Git. Locks and validation reports are committed | `.gitignore`, pre-commit size check |
| Validation before use | Each dataset has a validation report in `docs/data/validation/`; hard failures block use, quality findings are reported | `validate` commands |
| Times as published | San Francisco times are local (America/Los_Angeles) without a zone. Conversion happens in feature code, with daylight-saving changes handled there | `vigilia.data.sf_dispatch.type_frame` |

## Held-out periods

Evaluation protocol v1 holds out the San Francisco tune year (2024), test year (2025) and live
period (2026 onwards).

| Allowed for held-out months | Not allowed for held-out months |
| --- | --- |
| Download, checksums, row counts per month, reconciliation with the publisher | Any count or statistic by call type, priority, disposition, place, or time of day or week |
| Schema validation and quality findings counted over the whole dataset | Plots, maps or tables of their content |
| Reading by evaluation code after the opening is logged in `docs/protocol/test_opening_log.md` | Model fitting or tuning, except tune-year use by model-selection code as the protocol states |

Exploration code calls `vigilia.data.periods.assert_explorable`, which refuses any held-out month.

## Person-level datasets

Splits by person are generated once with seed 20261113, written to `configs/splits/` with their
SHA-256 digests, and committed before any model is trained (protocol v1, section 3).
