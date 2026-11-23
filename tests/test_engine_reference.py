"""The Kotlin conformance cases must match what the Python engine produces today.

SYNTHETIC DATA: the sessions are generated from a fixed seed.
"""

from __future__ import annotations

import gzip
import json
from pathlib import Path

from vigilia.engine.reference import cases

CASES = (
    Path(__file__).resolve().parents[1] / "engine-kotlin/src/test/resources/reference_cases.json.gz"
)


def test_reference_cases_are_current() -> None:
    stored = json.loads(gzip.decompress(CASES.read_bytes()))
    assert stored == json.loads(json.dumps(cases())), (
        "regenerate with: python -m vigilia.engine.reference " + str(CASES)
    )
