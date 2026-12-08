"""The browser session's server side (software plan W2-W5): pages, model files and permissions."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from vigilia.data.paths import repo_root
from vigilia.server.app import MODEL_FILES, WEB_MODELS, create_app

KEY = "test-key-0123456789"


def _client(root: Path, *, public: bool = False) -> TestClient:
    app = create_app(
        root=root,
        database=root / "server.sqlite3",
        api_key=KEY,
        repo=repo_root(),
        public_dashboard=public,
    )
    return TestClient(app)


def test_session_pages_need_the_key_unless_the_local_dashboard_is_open(tmp_path: Path) -> None:
    closed = _client(tmp_path)
    assert closed.get("/app").status_code == 401
    page = closed.get("/app", headers={"X-API-Key": KEY})
    assert page.status_code == 200
    assert "Start a monitoring session" in page.text
    assert _client(tmp_path, public=True).get("/app/contacts").status_code == 200


def test_only_the_session_page_may_ask_for_sensors(tmp_path: Path) -> None:
    client = _client(tmp_path, public=True)
    session = client.get("/app").headers["permissions-policy"]
    assert "microphone=(self)" in session
    assert "geolocation=(self)" in session
    assert "camera=()" in session
    for path in ("/start", "/dashboard", "/api/v1/status"):
        policy = client.get(path).headers["permissions-policy"]
        assert "microphone=()" in policy
        assert "geolocation=()" in policy


def test_model_files_are_served_from_an_allowlist(tmp_path: Path) -> None:
    client = _client(tmp_path, public=True)
    assert client.get("/models/yamnet_web.json").status_code == 404  # not exported here
    folder = tmp_path / "processed" / WEB_MODELS
    folder.mkdir(parents=True)
    (folder / "route_web.json").write_text('{"trees": []}\n', encoding="utf-8")
    (folder / "secret.txt").write_text("not served\n", encoding="utf-8")
    served = client.get("/models/route_web.json")
    assert served.status_code == 200
    assert served.json() == {"trees": []}
    assert "no-store" not in served.headers.get("cache-control", "")
    assert client.get("/models/secret.txt").status_code == 404
    assert client.get("/models/..%2Fserver.sqlite3").status_code == 404
    assert set(MODEL_FILES) == {"yamnet_web.json", "yamnet_web.bin", "route_web.json"}


def test_session_assets_are_served(tmp_path: Path) -> None:
    client = _client(tmp_path, public=True)
    for asset in (
        "session/page.js",
        "session/controller.js",
        "session/session.css",
        "sound/worker.js",
        "sound/capture-worklet.js",
    ):
        assert client.get(f"/assets/{asset}").status_code == 200, asset
