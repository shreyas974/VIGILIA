"""The browser-port conformance cases must match what the Python engine produces today.

SYNTHETIC DATA: the sessions are generated from a fixed seed.

Everything must match exactly except floating-point numbers, which may differ in their last bits
between platforms (the stored cases were generated on Linux; Windows' maths library rounds
differently by about 1e-15). Those must agree to 1e-12, relative or absolute.
"""

from __future__ import annotations

import gzip
import json
import math
from pathlib import Path

from vigilia.engine.reference import cases

CASES = Path(__file__).resolve().parent / "reference_cases" / "engine.json.gz"
TOLERANCE = 1e-12


def _differences(stored: object, current: object, path: str = "") -> list[str]:
    """Paths where the two JSON values differ: structure, keys, strings, integers and booleans
    exactly; floats within TOLERANCE."""
    if isinstance(stored, dict) and isinstance(current, dict):
        if stored.keys() != current.keys():
            return [f"{path}: keys {sorted(stored)} != {sorted(current)}"]
        return [d for k in stored for d in _differences(stored[k], current[k], f"{path}.{k}")]
    if isinstance(stored, list) and isinstance(current, list):
        if len(stored) != len(current):
            return [f"{path}: length {len(stored)} != {len(current)}"]
        return [
            d
            for i, (a, b) in enumerate(zip(stored, current, strict=True))
            for d in _differences(a, b, f"{path}[{i}]")
        ]
    floats = isinstance(stored, float) or isinstance(current, float)
    numbers = all(isinstance(v, int | float) and not isinstance(v, bool) for v in (stored, current))
    if floats and numbers:
        assert isinstance(stored, int | float) and isinstance(current, int | float)
        close = math.isclose(stored, current, rel_tol=TOLERANCE, abs_tol=TOLERANCE)
        return [] if close else [f"{path}: {stored!r} != {current!r}"]
    if type(stored) is not type(current) or stored != current:
        return [f"{path}: {stored!r} != {current!r}"]
    return []


def test_reference_cases_are_current() -> None:
    stored = json.loads(gzip.decompress(CASES.read_bytes()))
    differences = _differences(stored, json.loads(json.dumps(cases())))
    assert not differences, (
        f"{len(differences)} differences, first: {differences[:3]}; "
        "regenerate with: python -m vigilia.engine.reference " + str(CASES)
    )


def test_tolerance_still_catches_real_changes() -> None:
    assert _differences({"p": 0.5, "level": 1}, {"p": 0.5 + 1e-15, "level": 1}) == []
    assert _differences({"p": 0.5}, {"p": 0.5001}) != []
    assert _differences({"level": 1}, {"level": 2}) != []
    assert _differences({"reason": "A"}, {"reason": "B"}) != []
    assert _differences([1, 2], [1, 2, 3]) != []
    assert _differences({"a": True}, {"a": 1}) != []
