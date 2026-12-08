"""The session page in real headless Chrome (software plan W6), with synthetic audio.

A short run: a fake microphone playing a quiet synthetic tone, an emulated position walking along a
remembered route, and an SOS near the end. It checks that the page scores sound in the browser,
keeps monitoring active, uses the route expert and handles SOS. The measured run on real
development audio is ``python -m vigilia.evaluation.browser_e2e``.

Skipped without Chrome, Node.js or the exported browser models.
"""

from __future__ import annotations

import math
import shutil
from pathlib import Path

import numpy as np
import pytest

from vigilia.data.paths import data_root, repo_root
from vigilia.evaluation.browser_e2e import _free_port, _serve, drive, write_wav

CHROME = shutil.which("google-chrome") or shutil.which("chromium")
MODELS = data_root() / "processed" / "web_models"
NEEDED = ("yamnet_web.json", "yamnet_web.bin", "route_web.json")


@pytest.mark.skipif(CHROME is None or shutil.which("node") is None, reason="needs Chrome and Node")
@pytest.mark.skipif(
    not all((MODELS / name).is_file() for name in NEEDED),
    reason="run vigilia.sound.web_export and vigilia.route.web_export first",
)
def test_session_runs_in_chrome(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    assert CHROME is not None
    monkeypatch.setenv("CHROME", CHROME)
    seconds = 25
    t = np.arange(16_000 * (seconds + 5)) / 16_000
    rng = np.random.default_rng(7)
    write_wav(
        tmp_path / "quiet.wav",
        0.05 * np.sin(2 * math.pi * 300 * t) + 0.01 * rng.standard_normal(t.size),
    )
    port = _free_port()
    _serve(data_root(), repo_root(), port)
    record = drive(
        repo_root(),
        f"http://127.0.0.1:{port}",
        tmp_path / "quiet.wav",
        seconds,
        tmp_path / "run.json",
        extra=["--sos"],
    )
    assert record["sampleRate"] == 16_000
    assert len(record["frames"]) >= 30  # about two frames per second
    assert record["monitoringShare"] >= 0.95
    assert record["summary"]["shown"]
    decisions = record["decisions"]
    assert any(d["experts"]["route"] is not None for d in decisions)
    assert any(d["reason"] == "MANUAL_SOS" for d in decisions)
    assert not any(d["level"] == 4 for d in decisions)  # P1: SOS alone is not a confirmation
    assert any("none has accepted" in line for line in record["log"])
