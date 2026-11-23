"""Tests for the server: authentication, tiles, contact opt-in, alert relay and decision log.

SYNTHETIC DATA: hexagons, forecasts, users and decisions are made up by the test.
"""

from __future__ import annotations

import datetime as dt
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from vigilia.server import tiles
from vigilia.server.app import create_app

KEY = "test-key-123"
HEADERS = {"X-API-Key": KEY}


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    app = create_app(root=tmp_path, database=tmp_path / "server.sqlite3", api_key=KEY)
    return TestClient(app)


def test_authentication(client: TestClient) -> None:
    assert client.get("/health").json() == {"status": "ok", "mode": "pilot"}
    assert client.get("/v1/contacts", params={"user_code": "P001"}).status_code == 401
    wrong = {"X-API-Key": "nope"}
    assert (
        client.get("/v1/contacts", params={"user_code": "P001"}, headers=wrong).status_code == 401
    )


def test_tiles_are_capped_written_chained_and_served(client: TestClient, tmp_path: Path) -> None:
    assert client.get("/v1/place/tiles/latest", headers=HEADERS).status_code == 404
    mu = np.array([0.01, 0.4, 0.5, 0.6, 5.0])
    rr = tiles.relative_risk(mu)  # mean 1.302: the smallest and largest hit the 3x cap
    assert float(np.min(rr)) == pytest.approx(1 / 3) and float(np.max(rr)) == pytest.approx(3.0)
    assert rr[2] == pytest.approx(0.5 / mu.mean())
    start = dt.datetime(2026, 11, 14, 10, tzinfo=dt.UTC)
    for hour in range(2):
        doc = tiles.tile_set(
            window_start=start + dt.timedelta(hours=hour),
            horizon_h=1,
            resolution=8,
            cells=[f"cell{i}" for i in range(5)],
            expected=mu,
            model_sha256="abc",
            issued_at=start,
        )
        path = tiles.write(tmp_path, doc)
    assert tiles.verify(path.parent) == []
    served = client.get("/v1/place/tiles/latest", params={"horizon": 1}, headers=HEADERS).json()
    assert served["window_start"].startswith("2026-11-14T11:00")
    assert len(served["cells"]) == 5
    path.write_text("{}")
    assert any("changed" in p for p in tiles.verify(path.parent))


def test_contacts_opt_in_and_alerts_reach_only_accepted_contacts(client: TestClient) -> None:
    a = client.post("/v1/contacts/invite", json={"user_code": "P001"}, headers=HEADERS).json()
    b = client.post("/v1/contacts/invite", json={"user_code": "P001"}, headers=HEADERS).json()
    other = client.post("/v1/contacts/invite", json={"user_code": "P002"}, headers=HEADERS).json()
    assert (
        client.post("/v1/contacts/accept", json={"token": a["token"]}, headers=HEADERS).status_code
        == 200
    )
    assert (
        client.post(
            "/v1/contacts/accept", json={"token": other["token"]}, headers=HEADERS
        ).status_code
        == 200
    )
    assert (
        client.post("/v1/contacts/accept", json={"token": "x" * 20}, headers=HEADERS).status_code
        == 404
    )
    listed = client.get("/v1/contacts", params={"user_code": "P001"}, headers=HEADERS).json()
    assert {c["contact_id"]: c["accepted"] for c in listed["contacts"]} == {
        a["contact_id"]: True,
        b["contact_id"]: False,
    }
    response = client.post(
        "/v1/alerts",
        json={
            "user_code": "P001",
            "level": 2,
            "reason": "EXPECTED_COST",
            "contact_ids": [a["contact_id"], b["contact_id"], other["contact_id"]],
        },
        headers=HEADERS,
    ).json()
    assert response["recipients"] == [a["contact_id"]]
    assert response["refused"] == [b["contact_id"], other["contact_id"]]
    assert response["delivered"] is False and response["mode"] == "pilot"
    bad = {"user_code": "P001", "level": 1, "reason": "x", "contact_ids": []}
    assert client.post("/v1/alerts", json=bad, headers=HEADERS).status_code == 422


def test_decision_log_and_dashboard(client: TestClient) -> None:
    batch = {
        "user_code": "P001",
        "session_id": "s1",
        "decisions": [{"time_s": 5.0, "level": 0, "reason": "EXPECTED_COST", "p": 0.01}],
    }
    assert client.post("/v1/decisions", json=batch, headers=HEADERS).json() == {"stored": 1}
    batch["decisions"] = [{"time_s": 5.0}]
    assert client.post("/v1/decisions", json=batch, headers=HEADERS).status_code == 422
    page = client.get("/dashboard", headers=HEADERS)
    assert page.status_code == 200 and "Decisions" in page.text and "No forecast yet" in page.text


def test_dashboard_page(tmp_path: Path, repo_root: Path) -> None:
    from vigilia.server.dashboard import _colour

    closed = TestClient(create_app(root=tmp_path, database=tmp_path / "a.db", api_key=KEY))
    assert closed.get("/dashboard").status_code == 401  # the key is needed by default
    app = create_app(
        root=tmp_path,
        database=tmp_path / "b.db",
        api_key=KEY,
        repo=repo_root,
        public_dashboard=True,
    )
    client = TestClient(app)
    empty = client.get("/dashboard")
    assert empty.status_code == 200 and "No forecast yet" in empty.text
    cells = ["8928308280fffff", "8928308283bffff"]
    doc = tiles.tile_set(
        window_start=dt.datetime(2026, 11, 23, 16, tzinfo=dt.UTC),
        horizon_h=1,
        resolution=9,
        cells=cells,
        expected=[0.01, 0.2],
        model_sha256="x",
        issued_at=dt.datetime(2026, 11, 23, 15, tzinfo=dt.UTC),
    )
    tiles.write(tmp_path, doc)
    page = client.get("/dashboard").text
    assert page.count("<polygon") == 2 and "8928308280fffff" in page
    assert "Frozen models" in page
    assert _colour(1.0) == "rgb(241,239,232)" and _colour(3.0) == "rgb(234,88,12)"
