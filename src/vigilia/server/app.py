"""The VIGILIA HTTP API (FastAPI).

Endpoints:

- ``GET /health``
- ``GET /v1/place/tiles/latest?horizon=1``: the latest place-prior tile set (whole city; the browser
  looks up its own hexagon, so no location is sent).
- ``POST /v1/contacts/invite``, ``POST /v1/contacts/accept``, ``GET /v1/contacts``: contacts opt in
  before they can receive alerts (ADR-0002, property P9).
- ``POST /v1/alerts``: the app asks the server to notify contacts (L2 and above). Only accepted
  contacts of that user are kept. In pilot mode nothing is delivered and the request is logged
  (ADR-0002); push delivery is not built yet and the response always says so.
- ``POST /v1/decisions``: the app uploads decision records to the research log.
- ``GET /dashboard``: the page for everyday users: the next-hour city map, how VIGILIA responds,
  what stays on the device and what has been tested.
- ``GET /team``: confirmatory results, frozen models and server activity, for the research team.
- ``GET /app``, ``GET /app/contacts``: the monitoring session and trusted contacts (software plan
  W2-W5); ``GET /models/{name}``: the frozen sound and route models the session runs in the browser.
  Only the public dashboard opens without the key when ``VIGILIA_PUBLIC_DASHBOARD=1``;
  the research workspace always requires authentication. Use a local server
  (publishing the city map more widely waits on the project's ethics review).

Requests other than ``/health`` need the header ``X-API-Key`` matching ``VIGILIA_API_KEY``.

Run with::

    VIGILIA_API_KEY=... uvicorn vigilia.server.app:app --port 8000
"""

from __future__ import annotations

import os
import secrets
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.server import tiles
from vigilia.server.dashboard import load_summary, render_public, render_team
from vigilia.server.public import public_router
from vigilia.server.security import SecurityMiddleware
from vigilia.server.store import Store

# Files the browser session loads, from processed/web_models (written by vigilia.sound.web_export
# and vigilia.route.web_export).
WEB_MODELS = "web_models"
MODEL_FILES = {
    "yamnet_web.json": "application/json",
    "yamnet_web.bin": "application/octet-stream",
    "route_web.json": "application/json",
}

Mode = Literal["pilot", "live"]


class InviteRequest(BaseModel):
    """A user invites a contact."""

    user_code: str = Field(min_length=4, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")


class AcceptRequest(BaseModel):
    """A contact accepts with the one-time token."""

    token: str = Field(min_length=10, max_length=200)


class AlertRequest(BaseModel):
    """An alert the engine decided on (L2 or above)."""

    user_code: str = Field(min_length=4, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    level: int = Field(ge=2, le=4)
    reason: str = Field(max_length=40)
    contact_ids: list[str] = Field(max_length=20)


class DecisionRecord(BaseModel):
    """Minimal telemetry allowlist: raw audio/location and arbitrary payloads are rejected."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    time_s: float = Field(ge=0, le=31536000)
    level: int = Field(ge=0, le=4)
    reason: str = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9_ -]+$")
    p: float | None = Field(default=None, ge=0, le=1)


class DecisionBatch(BaseModel):
    """Decision records from one session."""

    user_code: str = Field(min_length=4, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    session_id: str = Field(min_length=1, max_length=64)
    decisions: list[DecisionRecord] = Field(max_length=500)


def create_app(
    *,
    root: Path,
    database: Path | str,
    api_key: str,
    mode: Mode = "pilot",
    repo: Path | None = None,
    public_dashboard: bool = False,
) -> FastAPI:
    """Build the application (tests pass their own folders and key).

    ``public_dashboard`` opens only the public dashboard without the key; use it
    only for a server bound to this computer.
    """
    store = Store(database)
    app = FastAPI(title="VIGILIA", version="2.0.0")
    app.include_router(public_router(root, repo))
    app.add_middleware(SecurityMiddleware)

    def authorised(x_api_key: Annotated[str | None, Header()] = None) -> None:
        if x_api_key is None or not secrets.compare_digest(x_api_key, api_key):
            raise HTTPException(status_code=401, detail="missing or wrong API key")

    guarded = [Depends(authorised)]

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "mode": mode}

    @app.get("/v1/place/tiles/latest", dependencies=guarded)
    def latest_tiles(horizon: Annotated[int, Query(ge=1, le=3)] = 1) -> dict[str, Any]:
        found = tiles.latest(root, horizon)
        if found is None:
            raise HTTPException(status_code=404, detail="no forecast yet")
        return found

    @app.post("/v1/contacts/invite", dependencies=guarded)
    def invite(body: InviteRequest) -> dict[str, str]:
        contact_id, token = store.invite(body.user_code)
        return {"contact_id": contact_id, "token": token}

    @app.post("/v1/contacts/accept", dependencies=guarded)
    def accept(body: AcceptRequest) -> dict[str, str]:
        contact_id = store.accept(body.token)
        if contact_id is None:
            raise HTTPException(status_code=404, detail="unknown invitation")
        return {"contact_id": contact_id, "status": "accepted"}

    @app.get("/v1/contacts", dependencies=guarded)
    def contacts(user_code: Annotated[str, Query(min_length=4, max_length=64)]) -> dict[str, Any]:
        return {"user_code": user_code, "contacts": store.contacts(user_code)}

    @app.post("/v1/alerts", dependencies=guarded)
    def alert(body: AlertRequest) -> dict[str, Any]:
        outcome = store.alert(body.user_code, body.level, body.reason, body.contact_ids, mode=mode)
        return {
            "recipients": outcome.recipients,
            "refused": outcome.refused,
            "delivered": outcome.delivered,
            "mode": outcome.mode,
            "note": "pilot mode: logged, not delivered"
            if mode == "pilot"
            else "push delivery is not built yet: logged, not delivered",
        }

    @app.post("/v1/decisions", dependencies=guarded)
    def decisions(body: DecisionBatch) -> dict[str, int]:
        return {
            "stored": store.log_decisions(
                body.user_code,
                body.session_id,
                [record.model_dump(exclude_none=True) for record in body.decisions],
            )
        }

    pages = [] if public_dashboard else guarded

    @app.get("/", dependencies=pages, response_model=None)
    def home() -> HTMLResponse | RedirectResponse:
        if repo is not None and (repo / "web" / "index.html").is_file():
            return RedirectResponse("/start", status_code=307)
        return HTMLResponse(render_public(tiles.latest(root, 1), load_summary(repo)))

    @app.get("/dashboard", dependencies=pages, response_class=HTMLResponse)
    def dashboard() -> str:
        return render_public(tiles.latest(root, 1), load_summary(repo))

    @app.get("/team", dependencies=guarded, response_class=HTMLResponse)
    def team() -> str:
        return render_team(mode=mode, counts=store.counts(), repo=repo)

    models = dataset_dir("processed", WEB_MODELS, root=root)

    @app.get("/models/{name}", dependencies=pages, response_class=FileResponse)
    def model_file(name: str) -> FileResponse:
        if name not in MODEL_FILES or not (models / name).is_file():
            raise HTTPException(status_code=404, detail="model file not available")
        return FileResponse(models / name, media_type=MODEL_FILES[name])

    if repo is not None and (repo / "web" / "session.html").is_file():
        session_path = repo / "web" / "session.html"

        def session_page() -> FileResponse:
            return FileResponse(session_path)

        for route in ("/app", "/app/contacts"):
            app.add_api_route(
                route,
                session_page,
                response_class=FileResponse,
                methods=["GET"],
                include_in_schema=False,
                dependencies=pages,
            )

    if repo is not None and (repo / "web" / "index.html").is_file():
        app.mount("/assets", StaticFiles(directory=repo / "web" / "src"), name="web-assets")

        shell_path = repo / "web" / "index.html"

        def application_shell() -> FileResponse:
            return FileResponse(shell_path)

        for route in (
            "/start",
            "/explore",
            "/timeline",
            "/research",
            "/privacy",
            "/simulator",
            "/status",
            "/help",
            "/accessibility",
            "/how-it-works",
            "/journey",
            "/settings",
            "/safety",
        ):
            app.add_api_route(
                route,
                application_shell,
                response_class=FileResponse,
                methods=["GET"],
                include_in_schema=False,
                dependencies=pages,
            )
    return app


def _from_environment() -> FastAPI:
    key = os.environ.get("VIGILIA_API_KEY")
    if not key:
        raise RuntimeError("set VIGILIA_API_KEY before starting the server")
    root = data_root()
    database = Path(os.environ.get("VIGILIA_SERVER_DB", str(root / "live" / "server.sqlite3")))
    database.parent.mkdir(parents=True, exist_ok=True)
    mode: Mode = "live" if os.environ.get("VIGILIA_MODE") == "live" else "pilot"
    return create_app(
        root=root,
        database=database,
        api_key=key,
        mode=mode,
        repo=repo_root(),
        public_dashboard=os.environ.get("VIGILIA_PUBLIC_DASHBOARD") == "1",
    )


def __getattr__(name: str) -> FastAPI:
    """``uvicorn vigilia.server.app:app`` builds the app from the environment on first access."""
    if name == "app":
        return _from_environment()
    raise AttributeError(name)
