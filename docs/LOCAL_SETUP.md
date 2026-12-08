# Run VIGILIA locally

The expanded app is native JavaScript modules served by the existing FastAPI application. No frontend package download, cloud account, database server or paid map API is needed. This preserves the tested browser engine and keeps the application lightweight. Next.js/PostGIS migration is deferred until multi-user workflows justify it. This is an explicit architecture decision, not a claim that the proposed production stack is complete.

## Quick preview (existing environment)

```sh
uv run python -m vigilia.server.local --port 8010
```
This binds only localhost and uses an in-memory operational database. It reads the existing real forecast snapshots and research files. No account creation, deliveries or training occurs. For persistent operational research storage use the explicit environment-based command below.

## Existing Linux installation
From the project folder:
```sh
export VIGILIA_API_KEY="choose-a-long-random-local-key"
export VIGILIA_PUBLIC_DASHBOARD=1
uv run uvicorn vigilia.server.app:app --host 127.0.0.1 --port 8010
```
Open http://127.0.0.1:8010/start. Research map: /explore. Standalone: /dashboard. Other screens: /simulator, /research, /privacy, /journey, /status, /help, /accessibility. /team remains key-protected. The public flag should only be used on localhost until the release review is complete.

## Monitoring session (/app)
The session runs the frozen sound and route experts in the browser. Write their browser files once (they stay under `data/processed/web_models/`, outside Git; YAMNet's weights must already be in `data/raw/yamnet/`):
```sh
uv run python -m vigilia.sound.web_export
uv run python -m vigilia.route.web_export
```
Then open http://127.0.0.1:8010/app. Browsers allow the microphone and location only on `localhost` or over HTTPS, so a phone on the local network needs the server behind HTTPS (for example uvicorn's `--ssl-keyfile` and `--ssl-certfile` with a certificate the phone trusts). Contacts (`/app/contacts`) and decision upload need the team key and a user code; alerts are recorded on the server and never delivered. Keep the page open and on screen: hidden pages are paused by the browser and that time counts as monitoring lost.

## Windows 11 / PowerShell (instructions, not executed on Windows)
Install supported Git, Python 3.12, Node 22 and uv from their official sources if absent. No global project dependencies are necessary.
```powershell
git --version
python --version
node --version
uv --version
uv sync --locked
$env:VIGILIA_API_KEY = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$env:VIGILIA_PUBLIC_DASHBOARD = "1"
uv run uvicorn vigilia.server.app:app --host 127.0.0.1 --port 8010
```
Windows dependency compatibility (including TensorFlow and osmium) has not been tested; use WSL2 with the Linux environment if wheels fail. Do not claim native Windows verification until performed.

## Checks
```powershell
uv run pytest
uv run ruff check src tests
uv run mypy
uv run python -m vigilia.evaluation.evidence_audit
cd web
npm test
```
The Node tests use no npm dependencies. Synthetic test fixtures check software behavior; only published real datasets underpin the recorded research results.

## Data pipeline
Original acquisition and model inference stay in vigilia.data and vigilia.server.forecast. Existing systemd units are under deploy/systemd. They are configuration examples, not proof that a scheduler is active. Network jobs must record failure and keep the last snapshot explicitly stale. Never reopen the held-out split to improve the displayed score.

Karnataka: follow KARNATAKA_DATA_ASSESSMENT.md. No CSV was acquired in this upgrade. The importer is ready for the published schema but pending validation against an accessible real file.

## Scope and security
Shared-key write APIs are research-only and are not consumer account authorization. Notification delivery remains false. Journey is a private worksheet, not routing or timed monitoring. Only `/app` may ask for the microphone, location and motion sensors (Permissions-Policy); every other page denies them. Requests are size-limited to 256 KiB; public/research API calls are limited to 120/minute per direct client in this process. Multi-worker deployment needs an ingress/shared rate limit. Local HTTP is not production TLS. Do not publish this server as an emergency product.

## Rollback
All changes are on upgrade/vigilia-2; main and original datasets/model results remain preserved. Save uncommitted upgrade work before switching branches. Do not delete or reset the data folder. A source branch is not a dataset backup. Database restore testing remains required before schema migration; no PostgreSQL migration was performed.
