# VIGILIA

Research software for **context-aware personal-safety risk forecasting and adaptive intervention**.

VIGILIA is a research prototype. It does not guarantee anyone's safety, it does not predict
crime, and an AI score alone never contacts emergency services.

## Objectives (fixed)

1. **Predictive Danger Forecasting.** Develop a temporal multimodal AI model to forecast emerging
   personal-safety risks before critical escalation, using acoustic, mobility, location, route,
   and environmental context.
2. **Adaptive Intervention Decision.** Develop an adaptive decision engine to select the
   appropriate intervention level based on predicted risk, uncertainty, persistence of evidence,
   and user response, while minimizing false alarms and delayed intervention.

## Status

| Milestone | State |
| --- | --- |
| M0 Research and setup | Done in the repository; remaining team steps in [docs/m0/M0_report.md](docs/m0/M0_report.md) |
| M1 Data platform | In progress: 5 of 7 Tier-1 datasets validated; see [docs/m1/M1_log.md](docs/m1/M1_log.md) |
| M2 Temporal processing | Module and property tests done; see [docs/m2/M2_notes.md](docs/m2/M2_notes.md) |

## Quick start

Requires [uv](https://docs.astral.sh/uv/). uv installs the pinned Python version (3.12) itself.

```bash
uv sync                      # create .venv with locked dependencies
uv run pytest                # run the test suite
uv run ruff check .          # lint
uv run mypy                  # type check
uv run python -m vigilia.registry.render --check docs/data/licence_register.md
```

## Data

Data is downloaded by code into the data root (`$VIGILIA_DATA_DIR`, default `data/`, ignored by
Git). Each download is recorded in a checksummed lock under `configs/data_locks/`. Rules:
[docs/data/handling_rules.md](docs/data/handling_rules.md).

```bash
uv run python -m vigilia.data.sf_dispatch fetch --start 2014-12 --end 2026-10  # SF closed calls
uv run python -m vigilia.data.sf_dispatch validate   # typed Parquet + docs/data/validation/ report
uv run python -m vigilia.data.sf_dispatch verify     # re-check every file against its lock
uv run python -m vigilia.data.recorder               # one snapshot of the SF real-time feed
uv run python -m vigilia.data.explore_sf             # training-period exploration report
uv run python -m vigilia.data.files fetch uci_har    # file datasets listed in configs/sources/
uv run python -m vigilia.temporal.quality            # stream-quality report on real WISDM streams
```

## Repository layout

```text
configs/datasets.yaml        Every dataset: source, licence, access, role (single source of truth)
src/vigilia/registry/        Loads and validates the manifest; renders the licence register
src/vigilia/protocol/        Frozen label definitions for evaluation protocol v1
src/vigilia/data/            Registry-gated downloads, checksummed locks, validation, feed recorder
src/vigilia/temporal/        Temporal processing: clean, common clock, gap policy, filters, windows, scaling
configs/data_locks/          Checksummed lock per downloaded dataset (the data version results cite)
configs/sources/             File lists (URL, path, publisher checksum) for file-published datasets
tests/                       Unit and property-based tests; reference_cases/ for the phone port
docs/protocol/               Evaluation protocol (frozen before any test data is opened)
docs/research/               Prior-art and literature search
docs/legal/                  Law, licence and app-store review
docs/ethics/                 Ethics application, information sheet, consent form, data plan
docs/access_requests/        Text for restricted-dataset access requests
docs/decisions/              Architecture decision records
docs/m0/, docs/m1/, docs/m2/   Milestone reports and logs
docs/data/licence_register.md  Generated from configs/datasets.yaml (do not edit by hand)
docs/data/validation/        Validation report per dataset
deploy/systemd/              Scheduler units for the real-time feed recorder
```

## Rules that apply to every contribution

- **No data in Git.** Datasets are downloaded by code and recorded in checksummed locks.
- **No invented data in results.** Generated data may appear only in unit tests, clearly marked.
- **The protocol is frozen first.** Label definitions and metrics are fixed before test data is opened.
- **Safety rules are tested.** Any change to decision or safety code must keep every
  property-based safety test passing.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full standards.
