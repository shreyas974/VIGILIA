"""The browser port's own tests (``web/test``, Node's built-in runner) run as part of the suite.

They replay the Python reference cases through the JavaScript engine and temporal module and test
the safety properties P1-P9 (protocol v1.3, section 11). VIGILIA_PROPERTY_EXAMPLES passes through.
"""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

WEB = Path(__file__).resolve().parents[1] / "web"
NODE = shutil.which("node")


@pytest.mark.skipif(NODE is None, reason="Node.js is not installed")
def test_browser_port_matches_python_and_keeps_p1_to_p9() -> None:
    assert NODE is not None
    files = sorted(str(p.relative_to(WEB)) for p in (WEB / "test").glob("*.test.js"))
    assert files, "no browser tests found"
    result = subprocess.run(  # noqa: S603 - the repository's own test files
        [NODE, "--test", *files],
        cwd=WEB,
        capture_output=True,
        text=True,
        timeout=900,
        check=False,
    )
    assert result.returncode == 0, result.stdout[-4000:] + result.stderr[-2000:]
