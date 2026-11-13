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
| M0 Research and setup | In progress: see [docs/m0/M0_report.md](docs/m0/M0_report.md) |
| M1 Data platform | Not started (needs Gate G1 inputs from M0) |

## Quick start

Requires [uv](https://docs.astral.sh/uv/). uv installs the pinned Python version (3.12) itself.

```bash
uv sync                      # create .venv with locked dependencies
uv run pytest                # run the test suite
uv run ruff check .          # lint
uv run mypy                  # type check
uv run python -m vigilia.registry.render --check docs/data/licence_register.md
```

## Repository layout

```text
configs/datasets.yaml        Every dataset: source, licence, access, role (single source of truth)
src/vigilia/registry/        Loads and validates the manifest; renders the licence register
src/vigilia/protocol/        Frozen label definitions for evaluation protocol v1
tests/                       Unit and property-based tests
docs/protocol/               Evaluation protocol (frozen before any test data is opened)
docs/research/               Prior-art and literature search
docs/legal/                  Law, licence and app-store review
docs/ethics/                 Ethics application, information sheet, consent form, data plan
docs/access_requests/        Text for restricted-dataset access requests
docs/decisions/              Architecture decision records
docs/m0/                     Milestone reports
docs/data/licence_register.md  Generated from configs/datasets.yaml (do not edit by hand)
```

## Rules that apply to every contribution

- **No data in Git.** Datasets are downloaded by code and versioned with DVC (milestone M1).
- **No invented data in results.** Generated data may appear only in unit tests, clearly marked.
- **The protocol is frozen first.** Label definitions and metrics are fixed before test data is opened.
- **Safety rules are tested.** Any change to decision or safety code must keep every
  property-based safety test passing.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full standards.
