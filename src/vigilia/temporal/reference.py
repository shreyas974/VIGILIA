"""Shared reference cases for the temporal module: inputs, parameters and expected outputs.

The phone port (Kotlin, milestone M11) must reproduce every case to within 1e-9. The file
``tests/reference_cases/temporal.json`` is generated from the Python reference implementation and
checked by the test suite, so it can never drift from the code. Missing values are written as
``null``.

Usage::

    python -m vigilia.temporal.reference --write tests/reference_cases/temporal.json
    python -m vigilia.temporal.reference --check tests/reference_cases/temporal.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

import numpy as np

from vigilia.temporal.align import GapPolicy, clean, resample
from vigilia.temporal.filters import hampel, median_filter
from vigilia.temporal.scaling import StandardScaler
from vigilia.temporal.windows import WindowSpec, windows

MS = 1_000_000


def _encode(array: np.ndarray) -> Any:
    """Nested lists with ``None`` for missing values."""
    if array.dtype.kind in "iu":
        return array.tolist()
    return [
        _encode(row) if isinstance(row, np.ndarray) else (None if np.isnan(row) else float(row))
        for row in array
    ]


def _clean_case() -> dict[str, Any]:
    t = np.array([100 * MS, 0, 40 * MS, 40 * MS, 400 * MS], dtype=np.int64)
    x = np.array([[3.0], [1.0], [2.0], [4.0], [9.0]])
    t2, x2, report = clean(t, x)
    return {
        "name": "clean: sort, merge a duplicate timestamp by mean, count out-of-order",
        "function": "clean",
        "input": {"times_ns": t.tolist(), "values": _encode(x)},
        "expected": {
            "times_ns": t2.tolist(),
            "values": _encode(x2),
            "out_of_order": report.out_of_order,
            "duplicates_merged": report.duplicates_merged,
        },
    }


def _resample_case(name: str, t: list[int], x: list[float], gap_ns: int) -> dict[str, Any]:
    times = np.array(t, dtype=np.int64)
    values = np.array(x, dtype=np.float64)[:, np.newaxis]
    g, y = resample(times, values, period_ns=50 * MS, policy=GapPolicy(max_interp_gap_ns=gap_ns))
    return {
        "name": name,
        "function": "resample",
        "params": {"period_ns": 50 * MS, "max_interp_gap_ns": gap_ns},
        "input": {"times_ns": t, "values": _encode(values)},
        "expected": {"times_ns": g.tolist(), "values": _encode(y)},
    }


def _filter_cases() -> list[dict[str, Any]]:
    x = np.array([[1.0], [100.0], [2.0], [3.0], [np.nan], [4.0], [5.0]])
    spike = np.array([[1.0], [1.0], [1.0], [50.0], [1.0], [1.0], [1.0]])
    filtered, mask = hampel(spike, 5, 3.0)
    return [
        {
            "name": "median filter, length 3, a missing point stays missing",
            "function": "median_filter",
            "params": {"length": 3},
            "input": {"values": _encode(x)},
            "expected": {"values": _encode(median_filter(x, 3))},
        },
        {
            "name": "Hampel filter, length 5, three robust sigmas: a spike is replaced",
            "function": "hampel",
            "params": {"length": 5, "n_sigmas": 3.0},
            "input": {"values": _encode(spike)},
            "expected": {"values": _encode(filtered), "replaced": mask.ravel().tolist()},
        },
    ]


def _windows_case() -> dict[str, Any]:
    t = np.arange(0, 3_000 * MS, 50 * MS, dtype=np.int64)
    x = np.ones((t.size, 1))
    x[10:30] = np.nan  # one second missing
    spec = WindowSpec(length_ns=2_000 * MS, hop_ns=1_000 * MS, min_coverage=0.8)
    found = windows(t, x, spec, period_ns=50 * MS)
    return {
        "name": "2 s windows, 1 s hop, with one second missing",
        "function": "windows",
        "params": {
            "length_ns": spec.length_ns,
            "hop_ns": spec.hop_ns,
            "min_coverage": spec.min_coverage,
            "period_ns": 50 * MS,
        },
        "input": {"times_ns": t.tolist(), "values": _encode(x)},
        "expected": [
            {
                "end_ns": w.end_ns,
                "start_row": w.start_row,
                "stop_row": w.stop_row,
                "coverage": w.coverage,
                "usable": w.usable,
            }
            for w in found
        ],
    }


def _scaler_case() -> dict[str, Any]:
    train = np.array([[1.0, 10.0], [3.0, 10.0], [5.0, 10.0], [np.nan, 10.0]])
    later = np.array([[3.0, 12.0], [7.0, np.nan]])
    scaler = StandardScaler.fit(train, split="train", fitted_on="reference case")
    return {
        "name": "standard scaler: missing points ignored, a constant channel gets scale 1",
        "function": "standard_scaler",
        "input": {"fit": _encode(train), "transform": _encode(later)},
        "expected": {
            "mean": list(scaler.mean),
            "scale": list(scaler.scale),
            "transformed": _encode(scaler.transform(later)),
        },
    }


def cases() -> list[dict[str, Any]]:
    """Every reference case."""
    return [
        _clean_case(),
        _resample_case(
            "resample: interpolate across a 60 ms gap, leave a 300 ms gap missing",
            [0, 40 * MS, 100 * MS, 400 * MS],
            [1.0, 3.0, 3.0, 9.0],
            200 * MS,
        ),
        _resample_case(
            "resample: readings off the grid are interpolated onto it",
            [30 * MS, 130 * MS, 230 * MS],
            [0.0, 10.0, 0.0],
            200 * MS,
        ),
        *_filter_cases(),
        _windows_case(),
        _scaler_case(),
    ]


def render() -> str:
    """The reference file's full text."""
    document = {
        "version": 1,
        "generated_by": "python -m vigilia.temporal.reference",
        "cases": cases(),
    }
    return json.dumps(document, indent=2) + "\n"


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--write", type=Path)
    group.add_argument("--check", type=Path)
    args = parser.parse_args(argv)
    text = render()
    if args.write:
        args.write.parent.mkdir(parents=True, exist_ok=True)
        args.write.write_text(text, encoding="utf-8")
        return 0
    current = args.check.read_text(encoding="utf-8") if args.check.is_file() else ""
    if current != text:
        print(f"{args.check} is out of date; run with --write {args.check}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
