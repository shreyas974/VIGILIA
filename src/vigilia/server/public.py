"""Curated read-only public data. No user coordinates or operational database access."""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import math
import re
from pathlib import Path
from typing import Any, Literal

import h3
from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field

from vigilia.server import tiles
from vigilia.server.dashboard import load_summary


class City(BaseModel):
    id: str = "san-francisco"
    name: str = "San Francisco"
    country_code: str = "US"
    timezone: str = "America/Los_Angeles"
    emergency_number: str = "911"
    forecast_enabled: bool = True
    boundary_available: bool = False
    description: str = "Research benchmark; call activity is not an individual harm probability."


class Cell(BaseModel):
    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)
    h3: str
    expected_calls: float = Field(ge=0)
    relative_activity: float = Field(ge=1 / 3 - 0.000001, le=3)
    lower_bound: float | None = None
    upper_bound: float | None = None


class Forecast(BaseModel):
    city_id: str = "san-francisco"
    status: Literal["current", "stale", "upcoming", "unavailable"]
    generated_at: dt.datetime | None = None
    window_start: dt.datetime | None = None
    window_end: dt.datetime | None = None
    data_cutoff: dt.datetime | None = None
    model_version: str | None = None
    prediction_intervals_available: bool = False
    cells: list[Cell] = Field(default_factory=list)


def forecast_view(document: dict[str, Any] | None, now: dt.datetime) -> Forecast:
    """Never relabel a historical snapshot as live; data cutoff stays unknown if absent."""
    if document is None:
        return Forecast(status="unavailable")
    start = dt.datetime.fromisoformat(document["window_start"])
    generated = dt.datetime.fromisoformat(document["issued_at"])
    if start.tzinfo is None or generated.tzinfo is None:
        raise ValueError("forecast timestamps must include timezone")
    end = start + dt.timedelta(hours=document["horizon_hours"])
    status: Literal["current", "stale", "upcoming"] = (
        "stale" if now >= end else "upcoming" if now < start else "current"
    )
    return Forecast(
        status=status,
        generated_at=generated,
        window_start=start,
        window_end=end,
        model_version=document["model_sha256"],
        cells=[
            Cell(
                h3=c["h3"], expected_calls=c["expected_calls"], relative_activity=c["relative_risk"]
            )
            for c in document["cells"]
        ],
    )


def public_router(root: Path, repo: Path | None) -> APIRouter:
    router = APIRouter(prefix="/api/v1", tags=["public research data"])

    known_cities = {
        "san-francisco": City(),
        "bengaluru": City(
            id="bengaluru",
            name="Bengaluru",
            country_code="IN",
            timezone="Asia/Kolkata",
            emergency_number="112",
            forecast_enabled=False,
            description=(
                "Annual Karnataka sources identified; "
                "no validated local forecast or downloaded records."
            ),
        ),
    }

    def check(city_id: str) -> None:
        if city_id not in known_cities:
            raise HTTPException(404, "City is not supported")

    def snapshot(run_id: str | None = None) -> dict[str, Any] | None:
        try:
            if run_id is None:
                return tiles.latest(root, 1)
            if not re.fullmatch(r"[0-9]{8}T[0-9]{6}Z_1h", run_id):
                raise HTTPException(422, "Invalid forecast identifier")
            day = dt.datetime.strptime(run_id[:16], "%Y%m%dT%H%M%SZ")
            file = root / "live" / tiles.FOLDER / f"{day:%Y/%m/%d}" / f"{run_id}.json"
            if not file.is_file():
                raise HTTPException(404, "Forecast snapshot not found")
            result: dict[str, Any] = json.loads(file.read_text())
            return result
        except (OSError, ValueError, KeyError, TypeError) as exc:
            raise HTTPException(503, "Forecast data is temporarily unavailable") from exc

    @router.get("/cities", response_model=list[City])
    def cities() -> list[City]:
        return list(known_cities.values())

    @router.get("/cities/{city_id}", response_model=City)
    def city(city_id: str) -> City:
        check(city_id)
        return known_cities[city_id]

    @router.get("/cities/{city_id}/forecast", response_model=Forecast)
    def forecast(city_id: str, response: Response, run_id: str | None = None) -> Forecast:
        check(city_id)
        response.headers["Cache-Control"] = "public, max-age=30, must-revalidate"
        try:
            return (
                forecast_view(snapshot(run_id), dt.datetime.now(dt.UTC))
                if known_cities[city_id].forecast_enabled
                else Forecast(city_id=city_id, status="unavailable")
            )
        except (ValueError, KeyError, TypeError) as exc:
            raise HTTPException(503, "Forecast data failed validation") from exc

    @router.get("/cities/{city_id}/baseline")
    def baseline(city_id: str, run_id: str | None = None) -> dict[str, Any]:
        check(city_id)
        document = snapshot(run_id) if known_cities[city_id].forecast_enabled else None
        usual = None if document is None else document.get("usual")
        if usual is None:
            return {"status": "unavailable", "calls_per_hour": []}
        values = usual.get("calls_per_hour") if isinstance(usual, dict) else None
        if (
            not isinstance(values, list)
            or len(values) != 24
            or any(
                isinstance(value, bool)
                or not isinstance(value, (int, float))
                or not math.isfinite(value)
                or value < 0
                for value in values
            )
        ):
            raise HTTPException(503, "Historical baseline failed validation")
        return {
            "status": "historical",
            "timezone": City().timezone,
            "weekday": usual.get("weekday"),
            "weeks": usual.get("weeks"),
            "calls_per_hour": usual.get("calls_per_hour", []),
            "limitation": "Historical baseline, not 24-hour future predictions.",
        }

    @router.get("/research/claims")
    def claims() -> dict[str, Any]:
        summary = load_summary(repo)
        if summary is None:
            return {"status": "unavailable", "claims": []}
        evidence = {
            "H1": (
                "place_time_v1",
                "SF closed dispatch calls, held-out 2025",
                "Chronological cell-hour count forecast",
            ),
            "H2": (
                "sound_v1",
                "FSD50K evaluation clips",
                "Clip classification, eight tested target labels",
            ),
            "H3": (
                "extrasensory_experts_v1",
                "ExtraSensory, held-out participants",
                "Grouped human activity classification",
            ),
            "H4a": (
                "route_v1",
                "GeoLife, held-out participants",
                "Five-minute corridor departure forecast",
            ),
            "H4b": (
                "route_v1",
                "GeoLife, held-out participants",
                "Ten-minute corridor departure forecast",
            ),
            "H5": (
                "extrasensory_experts_v1",
                "ExtraSensory, held-out participants",
                "Fusion noninferiority comparison",
            ),
            "H6": ("not_evaluated", "KFall unavailable", "Not run"),
            "H7": ("engine_v1", "Real reply delays unavailable", "Not run"),
        }
        return {
            "status": "available",
            "claims": [
                {
                    "id": key,
                    "claim": item.get("claim"),
                    "status": "not_run"
                    if item.get("not_run")
                    else "passes"
                    if item.get("passes")
                    else "does_not_pass",
                    "estimate": item.get("estimate"),
                    "lower_bound": item.get("low"),
                    "upper_bound": item.get("high"),
                    "limitation": item.get("not_run")
                    or (
                        "Retrospective benchmark: later OSM snapshot and archived weather "
                        "availability are not an as-of-time live deployment validation."
                        if key == "H1"
                        else None
                    ),
                    "evaluation_reference": "docs/results/summary.json",
                    "model_version": evidence.get(key, ("unknown", "unknown", "unknown"))[0],
                    "dataset": evidence.get(key, ("unknown", "unknown", "unknown"))[1],
                    "methodology": evidence.get(key, ("unknown", "unknown", "unknown"))[2],
                }
                for key, item in summary.items()
            ],
            "limitation": "Component benchmarks do not establish real-incident prevention.",
        }

    @router.get("/status")
    def status() -> dict[str, Any]:
        try:
            availability = forecast_view(snapshot(), dt.datetime.now(dt.UTC)).status
        except (HTTPException, ValueError, KeyError, TypeError):
            availability = "unavailable"
        return {
            "forecast": availability,
            "notifications": "disabled",
            "device_monitoring": "not_implemented",
            "product": "research_prototype",
        }

    @router.get("/cities/{city_id}/geometry")
    def geometry(city_id: str, response: Response, run_id: str | None = None) -> dict[str, Any]:
        check(city_id)
        document = snapshot(run_id) if known_cities[city_id].forecast_enabled else None
        response.headers["Cache-Control"] = "public, max-age=300"
        try:
            features = (
                []
                if document is None
                else [
                    {
                        "id": c["h3"],
                        "coordinates": [[lon, lat] for lat, lon in h3.cell_to_boundary(c["h3"])],
                    }
                    for c in document["cells"]
                ]
            )
        except (ValueError, KeyError, TypeError) as exc:
            raise HTTPException(503, "Geometry validation failed") from exc
        return {
            "status": "available" if features else "unavailable",
            "cells": features,
            "boundary": None,
            "limitation": "Model coverage cells, not an administrative city boundary.",
        }

    @router.get("/cities/{city_id}/forecast-history")
    def history(city_id: str, limit: int = Query(default=48, ge=1, le=168)) -> dict[str, Any]:
        check(city_id)
        files = sorted((root / "live" / tiles.FOLDER).glob("*/*/*/*_1h.json"), reverse=True)
        if not known_cities[city_id].forecast_enabled:
            files = []
        rows = []
        for file in files[:limit]:
            try:
                doc = json.loads(file.read_text())
                view = forecast_view(doc, dt.datetime.now(dt.UTC))
                rows.append(
                    {"id": file.stem, "window_start": view.window_start, "status": view.status}
                )
            except (ValueError, KeyError, TypeError, OSError):
                continue
        return {"runs": rows, "limit": limit, "continuous_coverage": False}

    @router.get("/research/models")
    def models() -> dict[str, Any]:
        names = {
            "place_time_v1": "Place and time",
            "sound_v1": "Sound classification",
            "route_v1": "Route deviation",
            "extrasensory_experts_v1": "Movement and fusion",
            "engine_v1": "Graduated response",
        }
        rows = []
        for name, label in names.items():
            path = None if repo is None else repo / "docs" / "models" / f"{name}.json"
            if path is not None and path.is_file():
                rows.append(
                    {
                        "id": name,
                        "name": label,
                        "card_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                        "evaluation_reference": "docs/results/summary.json",
                        "limitation": "Research model, not validated incident prevention.",
                    }
                )
        return {"models": rows}

    @router.get("/simulator/config")
    def simulator_config() -> dict[str, Any]:
        path = None if repo is None else repo / "docs" / "models" / "engine_v1.json"
        if path is None or not path.is_file():
            raise HTTPException(503, "Engine configuration unavailable")
        try:
            card = json.loads(path.read_text())
            if not isinstance(card, dict) or not isinstance(card.get("config"), dict):
                raise ValueError("Invalid engine configuration")
        except (OSError, ValueError, TypeError) as exc:
            raise HTTPException(503, "Engine configuration failed validation") from exc
        return {
            "config": card["config"],
            "mode": "simulation_only",
            "source_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            "limitation": (
                "Reply timing and uncertainty are modeling assumptions, "
                "not real incident probabilities."
            ),
        }

    @router.get("/regions/karnataka/data")
    def karnataka() -> dict[str, Any]:
        file = root / "processed" / "karnataka_context" / "validated.json"
        if file.is_file():
            result: dict[str, Any] = json.loads(file.read_text())
            return result
        return {
            "status": "download_blocked",
            "records": [],
            "source_url": "https://data.opencity.in/dataset/karnataka-crime-data-2025",
            "granularity": "Annual district and commissionerate totals",
            "forecast_eligible": False,
            "limitation": (
                "Download returned HTTP 403 on 29 November 2026. "
                "No local data or Bengaluru forecast is substituted."
            ),
        }

    return router
