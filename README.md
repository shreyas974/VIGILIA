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
| M1 Data platform | Tier-1 datasets validated; splits in `configs/splits/`; see [docs/m1/M1_log.md](docs/m1/M1_log.md) |
| M2 Temporal processing | Module and property tests done; see [docs/m2/M2_notes.md](docs/m2/M2_notes.md) |
| M3-M13 Experts, fusion, engine, server | Research components implemented; failed and deferred hypotheses remain. Recorded evaluations on 23 Nov 2026: [docs/results/summary.md](docs/results/summary.md) |
| Browser web app (software only, [amendment v1.3](docs/protocol/amendment_v1_3.md)) | W1-W6 built (8 Dec 2026): monitoring sessions at `/app` run the engine, the frozen sound expert (YAMNet in plain JavaScript) and the route expert in the browser; contacts at `/app/contacts`; delivery stays off. Plan and measurements in [docs/software_plan.md](docs/software_plan.md); the phone work is archived in `archive/hardware/` |

## Current local application

Run `uv run python -m vigilia.server.local --port 8010` and open
[the start page](http://127.0.0.1:8010/start). Private planning supports validation, optional
browser-only saving, deletion, and user-initiated copy/text export. The research map, evidence
and simulator remain separate. The monitoring session at [/app](http://127.0.0.1:8010/app) senses
only while its page is open and the person started it; alerts are recorded, never delivered, and
the 112 dialler opens only after the person confirms. It needs the browser models (below).
See [quality gates](docs/QUALITY_BENCHMARK.md), [research review](docs/RESEARCH_JUDGE_REVIEW.md),
and [software acceptance](docs/SOFTWARE_ACCEPTANCE.md). Scientific novelty and real-incident
forecasting are not established by passing software tests.

## Quick start

Requires [uv](https://docs.astral.sh/uv/). uv installs the pinned Python version (3.12) itself.

```bash
uv sync --locked             # create .venv with locked dependencies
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

## Models: develop, then test once

Each expert has a `develop` step (training and validation data only; freezes the models and writes
a card in `docs/models/`) and a `test` step that records the opening in
[docs/protocol/test_opening_log.md](docs/protocol/test_opening_log.md) before reading any test
data. Run `test` only after the team approves it and the frozen code is committed.

```bash
uv run python -m vigilia.data.splits check           # splits still match the data and digests
uv run python -m vigilia.place.run develop           # place and time (H1), 2015-2024 only
uv run python -m vigilia.movement.run develop        # movement experts and fusion (H3, H5)
uv run python -m vigilia.route.run develop           # route expert (H4a, H4b)
uv run python -m vigilia.sound.embed ARCHIVE OUT --prefix FSD50K.dev_audio/   # YAMNet frames
uv run python -m vigilia.sound.run develop           # sound expert (H2, as amended in v1.1)
uv run python -m vigilia.place.run test --opened-by "Name, role"              # once, after approval
```

## Decision engine and server

```bash
uv run pytest tests/test_engine_properties.py        # safety properties P1-P9 (2,000 cases each)
VIGILIA_PROPERTY_EXAMPLES=100000 uv run pytest tests/test_engine_properties.py   # optional extended property-test budget; not the current CI default
uv run python -m vigilia.engine.reference tests/reference_cases/engine.json.gz   # browser-port cases
uv run python -m vigilia.sound.web_export            # sound expert for the browser (+ reference cases)
uv run python -m vigilia.route.web_export            # route expert for the browser (+ reference cases)
uv run python -m vigilia.evaluation.browser_e2e      # session in headless Chrome on development audio
(cd web && node --test test/*.test.js)              # browser engine vs Python, P1-P9 (also run by pytest)
VIGILIA_API_KEY=... uv run uvicorn vigilia.server.app:app --port 8000
VIGILIA_API_KEY=local-dev-key VIGILIA_PUBLIC_DASHBOARD=1 uv run uvicorn vigilia.server.app:app --host 127.0.0.1 --port 8000   # public pages open locally; /team still requires the API key
uv run python -m vigilia.data.recorder               # archive the live dispatch feed (every 10 minutes)
uv run python -m vigilia.server.forecast --horizon 1  # forecast the next hour
uv run python -m vigilia.server.loadtest http://127.0.0.1:8000 --key ...    # 50 requests/s
```

## Repository layout

```text
configs/datasets.yaml        Every dataset: source, licence, access, role (single source of truth)
src/vigilia/registry/        Loads and validates the manifest; renders the licence register
src/vigilia/protocol/        Frozen label definitions for evaluation protocol v1
src/vigilia/data/            Registry-gated downloads, checksummed locks, validation, feed recorder
src/vigilia/temporal/        Temporal processing: clean, common clock, gap policy, filters, windows, scaling
src/vigilia/place/           Place-and-time expert: H3 cells, features, seasonal, self-exciting, LightGBM
src/vigilia/movement/        ExtraSensory sensor-group experts, movement baselines (H3), fusion test (H5)
src/vigilia/sound/           YAMNet frames, the sound head, calibration (H2)
src/vigilia/route/           Stay points, HMM map matching, corridors, departure forecasts (H4)
src/vigilia/fusion/          Likelihood-ratio fusion and the stacking rule
src/vigilia/engine/          Decision engine and safety guard (P1-P9), reference cases for the browser port
src/vigilia/replay/          Replay harness and fixed-rule baselines (T3, T4, H7)
src/vigilia/server/          FastAPI server: place tiles, contacts, alert relay, decision log
src/vigilia/evaluation/      Shared metrics (AUPRC, F1, calibration, Cllr) and the person bootstrap
src/vigilia/third_party/     Vendored YAMNet code (Apache 2.0) with its notice
web/                         The browser app: engine, safety guard and temporal processing in plain JavaScript
archive/hardware/            The archived phone phase: Kotlin engine, TFLite export, handover
configs/splits/              Data splits by person or time, with SHA-256 digests
configs/data_locks/          Checksummed lock per downloaded dataset (the data version results cite)
configs/sources/             File lists (URL, path, publisher checksum) for file-published datasets
tests/                       Unit and property-based tests; reference_cases/ for the browser port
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
