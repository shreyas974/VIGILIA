"""How real sensor streams behave under the temporal module's rules (measured on WISDM 2019).

For every subject and activity segment of each WISDM stream (phone and watch, accelerometer and
gyroscope), this cleans the readings, puts them on the 20 Hz common clock with the gap policy and
cuts the default windows. It reports sampling intervals, out-of-order and duplicate timestamps,
gaps longer than the policy, the share of grid points that are present, and the share of usable
windows. The numbers justify the gap policy and the common clock (docs/m2/M2_notes.md).

Usage::

    python -m vigilia.temporal.quality
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from vigilia.data.lock import read_lock
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.data.validate_har import WISDM_RAW, read_wisdm
from vigilia.temporal.align import MAX_INTERP_GAP_NS, clean, resample
from vigilia.temporal.windows import DEFAULT_WINDOWS, windows

STREAMS = ("phone/accel", "phone/gyro", "watch/accel", "watch/gyro")


@dataclass
class StreamQuality:
    """Totals for one stream across all segments."""

    readings: int = 0
    segments: int = 0
    intervals_ms: list[np.ndarray] = field(default_factory=list)
    out_of_order: int = 0
    duplicates: int = 0
    long_gaps: int = 0
    grid_points: int = 0
    present_points: int = 0
    windows: dict[str, list[int]] = field(
        default_factory=lambda: {k: [0, 0] for k in DEFAULT_WINDOWS}
    )

    def add_segment(self, times: np.ndarray, values: np.ndarray) -> None:
        """Measure one subject-activity segment."""
        self.readings += times.size
        self.segments += 1
        t, x, report = clean(times, values)
        self.out_of_order += report.out_of_order
        self.duplicates += report.duplicates_merged
        if t.size < 2:
            return
        gaps = np.diff(t)
        self.intervals_ms.append(gaps / 1e6)
        self.long_gaps += int(np.count_nonzero(gaps > MAX_INTERP_GAP_NS))
        g, y = resample(t, x)
        present = np.isfinite(y).all(axis=1)
        self.grid_points += g.size
        self.present_points += int(np.count_nonzero(present))
        for name, spec in DEFAULT_WINDOWS.items():
            found = windows(g, y, spec)
            self.windows[name][0] += sum(w.usable for w in found)
            self.windows[name][1] += len(found)


def measure(root: Path) -> dict[str, StreamQuality]:
    """Measure every WISDM stream."""
    raw = dataset_dir("interim", "wisdm_2019", root=root) / WISDM_RAW
    result = {}
    for stream in STREAMS:
        device, sensor = stream.split("/")
        quality = StreamQuality()
        for path in sorted((raw / device / sensor).glob("*.txt")):
            frame = read_wisdm(path).drop_nulls()
            for segment in frame.partition_by("activity", maintain_order=True):
                quality.add_segment(
                    segment["timestamp"].to_numpy().astype(np.int64),
                    segment.select("x", "y", "z").to_numpy().astype(np.float64),
                )
        result[stream] = quality
    return result


def render(qualities: dict[str, StreamQuality], *, lock_digest: str) -> str:
    """The report as Markdown."""
    rows = []
    for stream, q in qualities.items():
        intervals = np.concatenate(q.intervals_ms) if q.intervals_ms else np.empty(0)
        p1, p50, p99 = (
            (np.percentile(intervals, p) for p in (1, 50, 99)) if intervals.size else (0, 0, 0)
        )
        usable = " / ".join(
            f"{used / total:.1%}" if total else "-" for used, total in q.windows.values()
        )
        rows.append(
            f"| {stream} | {q.readings:,} | {q.segments:,} | {p1:.1f} / {p50:.1f} / {p99:.1f} | "
            f"{q.out_of_order:,} | {q.duplicates:,} | {q.long_gaps:,} | "
            f"{q.present_points / q.grid_points:.2%} | {usable} |"
        )
    windows_label = " / ".join(DEFAULT_WINDOWS)
    return "\n".join(
        [
            "# Stream quality: WISDM 2019 under the temporal rules",
            "",
            "**Real phone and watch streams are irregular but almost gap-free: on the 20 Hz common "
            "clock with a 200 ms interpolation limit, nearly every grid point is present.** All "
            "numbers are *measured* by `python -m vigilia.temporal.quality`.",
            "",
            f"Data version: WISDM 2019 lock digest `{lock_digest}`. Segments are one subject doing "
            "one activity (about 3 minutes each).",
            "",
            f"| Stream | Readings | Segments | Interval ms (1st / median / 99th percentile) | "
            f"Out of order | Duplicates | Gaps > 200 ms | Grid points present | "
            f"Usable windows ({windows_label}) |",
            "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
            *rows,
            "",
            "A window is usable when at least 80% of its 20 Hz grid points are present in every "
            "channel. Out-of-order readings are sorted and duplicates merged by mean before "
            "resampling. In WISDM every duplicate is an exact copy of a whole line: subject 1629 "
            "has each reading recorded twice in all 18 activities and all four streams, which also "
            "explains the 18 out-of-order jumps per stream (where each copied block restarts).",
            "",
        ]
    )


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args(argv)
    repo = repo_root()
    text = render(measure(data_root()), lock_digest=read_lock("wisdm_2019", repo=repo).digest())
    out = args.out or repo / "docs" / "data" / "exploration" / "wisdm_stream_quality.md"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(text, encoding="utf-8")
    print(f"report written to {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
