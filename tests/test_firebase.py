"""The Firebase backend and the whole app in a real browser, on the local emulators (demo-vigilia).

- ``web/test-backend``: Firestore rules, invitations (preview, accept, decline, expiry), alerts to
  accepted contacts only (P9, never delivered), rate limit, session records and timelines,
  leaving a circle and data deletion: the app's backend code and direct writes against the rules.
- ``web/e2e/app.e2e.mjs``: headless Chrome on Firebase Hosting: sign up, verify the email, set up
  the demo, run a demo session until the real engine asks a check-in, answer, save, then Activity
  and Nearby help; console errors and Content-Security-Policy violations fail it.

The demo project never reaches real Firebase services. Skipped without the Firebase CLI, Java,
Node or Chrome, or without the exported browser models.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from vigilia.data.paths import data_root, repo_root

FIREBASE = shutil.which("firebase")
NODE = shutil.which("node")
NEEDED = ("route_web.json", "bengaluru_places.json")
MODELS = data_root() / "processed" / "web_models"


def _chrome() -> str | None:
    """Chrome from $CHROME, the PATH, or its usual Windows install folders."""
    found = os.environ.get("CHROME") or shutil.which("google-chrome") or shutil.which("chrome")
    if found:
        return found
    roots = ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")
    for root in filter(None, (os.environ.get(r) for r in roots)):
        exe = Path(root) / "Google" / "Chrome" / "Application" / "chrome.exe"
        if exe.is_file():
            return str(exe)
    return None


CHROME = _chrome()
# The voice part needs the local service and Ollama, so it is run by hand (docs/VOICE_ASSISTANT.md).
PARTS = ("account", "journey", "research", "help", "pages")
TOOLS = all(shutil.which(t) for t in ("firebase", "java", "node")) and CHROME is not None


@pytest.mark.skipif(not TOOLS, reason="needs the Firebase CLI, Java, Node and Chrome")
@pytest.mark.skipif(not all((MODELS / n).is_file() for n in NEEDED), reason="export the models")
def test_backend_and_app_on_emulators(tmp_path: Path) -> None:
    assert FIREBASE is not None
    assert NODE is not None
    repo = repo_root()
    build = subprocess.run(  # noqa: S603 - the repository's own build script
        [NODE, "web/scripts/build.mjs"], cwd=repo, capture_output=True, text=True, check=False
    )
    assert build.returncode == 0, build.stderr
    # Its own ports (5150, 9199, 8180), so a running app (npm start) does not block the test.
    made = subprocess.run(  # noqa: S603 - the repository's own script
        [NODE, "web/scripts/test-config.mjs"], cwd=repo, capture_output=True, text=True, check=False
    )
    assert made.returncode == 0, made.stderr
    out = tmp_path / "app.json"
    script = (
        "node --test --test-timeout=120000 web/test-backend/backend.test.mjs && "
        f'node web/e2e/app.e2e.mjs --base http://127.0.0.1:5150 --out "{out}" --only {",".join(PARTS)}'
    )
    result = subprocess.run(  # noqa: S603 - the Firebase CLI on the demo project only
        [
            FIREBASE,
            "--project",
            "demo-vigilia",
            "--config",
            "firebase.test.json",
            "emulators:exec",
            "--only",
            "auth,firestore,hosting",
            script,
        ],
        cwd=repo,
        capture_output=True,
        text=True,
        timeout=600,
        encoding="utf-8",
        env=os.environ | {"CHROME": CHROME or ""},
        check=False,
    )
    assert result.returncode == 0, result.stdout[-4000:] + result.stderr[-3000:]
    plain = re.sub(r"\x1b\[[0-9;]*m", "", result.stdout)
    assert re.search(r"^\S fail 0\s*$", plain, re.MULTILINE)
    record = json.loads(out.read_text(encoding="utf-8"))
    assert set(record["parts"]) == set(PARTS)
    for name, part in record["parts"].items():
        assert part["steps"], name
        assert not part["problems"], name
        assert "error" not in part, name
    steps = [s["step"] for part in record["parts"].values() for s in part["steps"]]
    assert any(s.startswith("the level rises from Routine to Monitor") for s in steps)
    assert any(s.startswith("Kannada stays from page to page") for s in steps)
