# Architecture audit and migration

## Existing
Browser → FastAPI → JSON forecast snapshots / SQLite operational events. Offline Python pipelines train and evaluate models. Plain JavaScript engine matches Python reference cases. This is a useful research foundation, not a multi-user production service.

## Target decisions
Preserve the existing Python package and frozen models. Retain `/dashboard` as a self-contained surface and add `/` as its alias. Build the expanded application separately; select React/TypeScript only after verifying package availability and test tooling. Do not replace the tested engine with an unrelated implementation.

Versioned public APIs should return curated city, forecast, baseline, geometry, availability and research-claim data. No precise user location is needed. Restricted journeys/contacts require real identity-bound authorization before activation. PostgreSQL/PostGIS should receive a separate schema and migration path; no in-place deletion of SQLite or original forecasts.

```mermaid
flowchart LR
  A[Standalone dashboard] --> B[Public read services]
  C[Expanded application] --> B
  C --> D[Local response simulator]
  B --> E[Validated forecast snapshots]
  F[Authenticated research workspace] --> G[Research results and operational metadata]
  H[Ingestion and forecast workers] --> E
```

## Migration / rollback
Baseline commit 5173c73 and main remain unchanged; edits are on upgrade/vigilia-2. Preserve data/, docs/results/, docs/models/, configs/splits/ and protocol records. A branch is a source checkpoint, not a backup of ignored datasets. Before database migration, create a SQLite online backup, verify integrity and test restoration. Do not claim backup recovery until that test runs. Roll back the application to the baseline only after saving upgrade work; do not use destructive reset commands. New database tables and new application surfaces remain additive until parity checks pass.
