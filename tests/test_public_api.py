"""Synthetic fixtures verify API boundaries; not measured forecast performance."""

import datetime as dt
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from vigilia.server.app import create_app
from vigilia.server.public import forecast_view


@pytest.mark.parametrize(("hour", "status"), [(9, "upcoming"), (10, "current"), (11, "stale")])
def test_window_boundaries(hour: int, status: str) -> None:
    document = {
        "window_start": "2026-11-28T10:00:00+00:00",
        "issued_at": "2026-11-28T09:55:00+00:00",
        "horizon_hours": 1,
        "model_sha256": "test-only",
        "cells": [],
    }
    result = forecast_view(document, dt.datetime(2026, 11, 28, hour, tzinfo=dt.UTC))
    assert result.status == status
    assert result.data_cutoff is None
    assert result.prediction_intervals_available is False


def test_public_reads_do_not_open_private_workspace(tmp_path: Path, repo_root: Path) -> None:
    client = TestClient(
        create_app(
            root=tmp_path,
            database=":memory:",
            api_key="test",
            repo=repo_root,
            public_dashboard=True,
        )
    )
    assert client.get("/api/v1/cities").json()[0]["emergency_number"] == "911"
    assert client.get("/api/v1/cities/unknown").status_code == 404
    assert client.get("/api/v1/cities/san-francisco/forecast").json()["status"] == "unavailable"
    assert client.get("/api/v1/status").json()["notifications"] == "disabled"
    assert client.get("/team").status_code == 401
    assert client.get("/v1/contacts?user_code=P001").status_code == 401
    claims = {c["id"]: c for c in client.get("/api/v1/research/claims").json()["claims"]}
    assert claims["H3"]["status"] == "does_not_pass"
    assert claims["H6"]["status"] == "not_run"
    assert client.get("/").status_code == 200
