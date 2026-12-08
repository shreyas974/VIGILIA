# Feature readiness — 29 November 2026, updated 8 December 2026

| Capability | Current state | Evidence / limit |
|---|---|---|
| Standalone Harbour dashboard | Implemented | /dashboard; inline CSS/SVG/script; explicit expired forecast |
| Expanded application | Implemented local research surface | /start, /explore, /timeline, /research, /privacy, /simulator, /status, /help, /accessibility, /settings, /safety, /journey |
| Map interaction | Implemented | Actual H3 boundaries, zoom/reset, keyboard and cell selector; no administrative city boundary |
| Forecast history | Implemented | Reads real published snapshots; missing periods not invented |
| Tide curve | Implemented | Historical baseline plus selected forecast; data table; no fake intervals |
| Karnataka | Source catalogue + strict import adapter | Downloads blocked; no real rows acquired; no hourly forecast |
| Research evidence | Implemented | Frozen positive/negative results, model-card fingerprints, critical review |
| Monitoring session | Implemented (W2-W6) | /app: engine every 5 s, discreet check, SOS, help reply, confirmation, location-approval prompt (sharing not built), decision upload by choice; tested in headless Chrome only (Firefox not installed) |
| Response simulator | Implemented, explicitly simulated | Exact tested browser engine; local memory, no external actions |
| Journey | Validated private plan; opt-in save/restore/delete; copy/download | No routing, timer, sensing or delivery |
| Privacy/theme | Implemented | Theme settings; explicit optional plan storage and deletion; data-flow explanations; no trackers |
| Versioned public APIs | Implemented | Cities, forecasts, history, geometry, baseline, evidence, models, status, simulator config, Karnataka context |
| API hardening | Implemented prototype controls | CSP, headers, request IDs, 256KiB limit, in-process rate limit, typed telemetry |
| Multi-user identity/authorization | Missing | Shared-key write APIs remain research-only |
| Contacts | Research workflow with a page | /app/contacts: invite, accept with a one-time code, list (team key); lacks consumer identity, expiry/revocation, delivery |
| Notifications | Disabled | Alerts from a session are recorded on the server (pilot mode) and never delivered; the 112 dialler button needs the person to press call |
| Browser sensing | Implemented for explicit sessions (8 Dec 2026) | /app: microphone (frozen sound expert in plain JavaScript, in a worker), location (route expert on a corridor remembered in the browser; place prior looked up locally), motion (availability only); only while the page is open and on screen; monitoring loss shown and counted; no background monitoring claim |
| AI models | Preserved research components | Real benchmark results; not validated incident forecasting |
| Forecast ingestion/scheduler | Existing code/config | No active-service or fresh-data guarantee |
| PostgreSQL/cloud | Deferred | Local file snapshots and SQLite retained; no deployment or billing |
| Windows | Setup instructions only | Native Windows execution not verified |
| Usability/clinical safety efficacy | Not measured | No participants or results invented |

The expanded app deliberately uses dependency-free ES modules and existing FastAPI. This is a local research release, not completion of every production feature in the 2.0 vision. Missing data, ethics, authentication and validation cannot be replaced by interface controls.
