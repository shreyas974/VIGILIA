"""Synthetic contract tests. No synthetic data is used as research evidence."""

import datetime as dt
from pathlib import Path

from fastapi.testclient import TestClient

from vigilia.server.app import create_app
from vigilia.server.tiles import tile_set, write


def test_shells_and_curated_data(tmp_path: Path, repo_root: Path) -> None:
    client = TestClient(
        create_app(
            root=tmp_path,
            database=":memory:",
            api_key="test",
            repo=repo_root,
            public_dashboard=True,
        )
    )
    for route in (
        "/start",
        "/explore",
        "/research",
        "/privacy",
        "/simulator",
        "/status",
        "/journey",
    ):
        response = client.get(route)
        assert response.status_code == 200
        assert "/assets/app.js" in response.text
        assert "frame-ancestors 'none'" in response.headers["content-security-policy"]
    assert client.get("/assets/engine.js").status_code == 200
    assert client.get("/api/v1/cities/bengaluru/forecast").json()["status"] == "unavailable"
    assert client.get("/api/v1/regions/karnataka/data").json()["records"] == []
    assert client.get("/api/v1/simulator/config").json()["mode"] == "simulation_only"
    assert client.get("/team").status_code == 401


def test_history_geometry_and_no_path_traversal(tmp_path: Path) -> None:
    moment = dt.datetime(2026, 1, 1, tzinfo=dt.UTC)
    write(
        tmp_path,
        tile_set(
            window_start=moment,
            horizon_h=1,
            resolution=9,
            cells=["8928308280fffff"],
            expected=[0.1],
            model_sha256="test",
            issued_at=moment,
        ),
    )
    client = TestClient(create_app(root=tmp_path, database=":memory:", api_key="test"))
    history = client.get("/api/v1/cities/san-francisco/forecast-history").json()
    run = history["runs"][0]["id"]
    geometry = client.get("/api/v1/cities/san-francisco/geometry", params={"run_id": run}).json()
    assert len(geometry["cells"][0]["coordinates"]) == 6
    assert geometry["boundary"] is None
    assert (
        client.get(
            "/api/v1/cities/san-francisco/forecast", params={"run_id": "../../secret"}
        ).status_code
        == 422
    )
    assert client.get("/api/v1/cities/san-francisco/forecast-history?limit=9999").status_code == 422


def test_telemetry_privacy_and_limits(tmp_path: Path) -> None:
    client = TestClient(create_app(root=tmp_path, database=":memory:", api_key="test"))
    body = {
        "user_code": "P001",
        "session_id": "test",
        "decisions": [{"time_s": 1, "level": 0, "reason": "TEST", "latitude": 12.9}],
    }
    assert client.post("/v1/decisions", json=body, headers={"X-API-Key": "test"}).status_code == 422
    assert (
        client.post(
            "/v1/decisions", content=b"x" * 262145, headers={"X-API-Key": "test"}
        ).status_code
        == 413
    )
    for _ in range(121):
        response = client.get("/api/v1/status")
    assert response.status_code == 429
    assert response.headers["x-request-id"]


def test_corrupt_optional_data_returns_recoverable_error(tmp_path: Path) -> None:
    import json

    root = tmp_path / "data"
    repo = tmp_path / "repo"
    card = repo / "docs" / "models" / "engine_v1.json"
    card.parent.mkdir(parents=True)
    card.write_text("{invalid")
    client = TestClient(create_app(root=root, database=":memory:", api_key="test", repo=repo))
    assert client.get("/api/v1/simulator/config").status_code == 503
    moment = dt.datetime(2026, 1, 1, tzinfo=dt.UTC)
    document = tile_set(
        window_start=moment,
        horizon_h=1,
        resolution=9,
        cells=[],
        expected=[],
        model_sha256="test",
        issued_at=moment,
    )
    document["usual"] = {"calls_per_hour": [-1] * 24}
    write(root, document)
    assert client.get("/api/v1/cities/san-francisco/baseline").status_code == 503
    document["usual"] = {"calls_per_hour": [0.0] * 24}
    write(root, document)
    assert client.get("/api/v1/cities/san-francisco/baseline").status_code == 200
    card.write_text(json.dumps({"config": []}))
    assert client.get("/api/v1/simulator/config").status_code == 503


def test_home_and_corrupt_research_summary(tmp_path: Path, repo_root: Path) -> None:
    from vigilia.server.dashboard import load_summary

    client = TestClient(
        create_app(
            root=tmp_path,
            database=":memory:",
            api_key="test",
            repo=repo_root,
            public_dashboard=True,
        )
    )
    response = client.get("/", follow_redirects=False)
    assert response.status_code == 307
    assert response.headers["location"] == "/start"
    summary = tmp_path / "docs" / "results" / "summary.json"
    summary.parent.mkdir(parents=True)
    for content in ("{invalid", "[]", '{"H1": 42}'):
        summary.write_text(content)
        assert load_summary(tmp_path) is None
