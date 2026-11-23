"""The VIGILIA HTTP API (FastAPI).

Endpoints:

- ``GET /health``
- ``GET /v1/place/tiles/latest?horizon=1``: the latest place-prior tile set (whole city; the phone
  looks up its own hexagon, so no location is sent).
- ``POST /v1/contacts/invite``, ``POST /v1/contacts/accept``, ``GET /v1/contacts``: contacts opt in
  before they can receive alerts (ADR-0002, property P9).
- ``POST /v1/alerts``: the phone asks the server to notify contacts (L2 and above). Only accepted
  contacts of that user are kept. In pilot mode nothing is delivered and the request is logged
  (ADR-0002); push delivery is not built yet and the response always says so.
- ``POST /v1/decisions``: the phone uploads decision records to the research log.
- ``GET /dashboard``: counts and the latest forecast, for the team.

Requests other than ``/health`` need the header ``X-API-Key`` matching ``VIGILIA_API_KEY``.

Run with::

    VIGILIA_API_KEY=... uvicorn vigilia.server.app:app --port 8000
"""

from __future__ import annotations

import html
import os
import secrets
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from vigilia.data.paths import data_root
from vigilia.server import tiles
from vigilia.server.store import Store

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


class DecisionBatch(BaseModel):
    """Decision records from one session."""

    user_code: str = Field(min_length=4, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    session_id: str = Field(min_length=1, max_length=64)
    decisions: list[dict[str, Any]] = Field(max_length=5000)


def create_app(*, root: Path, database: Path | str, api_key: str, mode: Mode = "pilot") -> FastAPI:
    """Build the application (tests pass their own folders and key)."""
    store = Store(database)
    app = FastAPI(title="VIGILIA", version="1.0.0")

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
        for record in body.decisions:
            if not {"time_s", "level", "reason"} <= set(record):
                raise HTTPException(
                    status_code=422, detail="each decision needs time_s, level, reason"
                )
        return {"stored": store.log_decisions(body.user_code, body.session_id, body.decisions)}

    @app.get("/dashboard", dependencies=guarded, response_class=HTMLResponse)
    def dashboard() -> str:
        counts = store.counts()
        rows = "".join(f"<tr><td>{html.escape(k)}</td><td>{v}</td></tr>" for k, v in counts.items())
        forecast = tiles.latest(root, 1)
        summary = "no forecast yet"
        if forecast is not None:
            rr = [c["relative_risk"] for c in forecast["cells"]]
            summary = (
                f"window {html.escape(forecast['window_start'])}, {len(rr)} hexagons, "
                f"relative risk {min(rr):.2f}-{max(rr):.2f}"
            )
        return (
            "<!doctype html><html><head><meta charset='utf-8'><title>VIGILIA server</title>"
            "<meta name='viewport' content='width=device-width, initial-scale=1'></head>"
            "<body style='font-family:system-ui;margin:16px'><h1>VIGILIA server</h1>"
            f"<p>Mode: <b>{mode}</b>. Latest 1-hour forecast: {summary}.</p>"
            f"<table border='1' cellpadding='6'><tr><th>Table</th><th>Rows</th></tr>{rows}</table>"
            "</body></html>"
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
    return create_app(root=root, database=database, api_key=key, mode=mode)


def __getattr__(name: str) -> FastAPI:
    """``uvicorn vigilia.server.app:app`` builds the app from the environment on first access."""
    if name == "app":
        return _from_environment()
    raise AttributeError(name)
