"""Place-and-time expert (module M07): develop on 2015-2024, freeze, then test on 2025 once.

``develop`` trains on 2015-2023 and tunes on 2024 for each candidate H3 resolution (7, 8, 9),
chooses the resolution by the LightGBM model's predictive accuracy index at 5% of the area on
2024 (protocol v1, section 4), and freezes the models at that resolution. ``test`` records the
opening of the 2025 test year in the log first, then evaluates the frozen models once.

Usage::

    python -m vigilia.place.run develop
    python -m vigilia.place.run test --opened-by "Name, role"
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
from collections.abc import Callable
from dataclasses import asdict, dataclass
from functools import partial
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
import polars as pl

from vigilia.data import weather as weather_data
from vigilia.data.opening import is_logged, record
from vigilia.data.paths import data_root, dataset_dir, repo_root
from vigilia.data.periods import Month
from vigilia.data.sf_dispatch import DATASET_ID
from vigilia.place import osm
from vigilia.place.cells import StudyArea, study_area
from vigilia.place.features import (
    FEATURE_NAMES,
    HORIZONS,
    HOUR,
    LOCAL_ZONE,
    TEST_SPLIT,
    Grid,
    Purpose,
    Tables,
    Variant,
    load_calls,
    local_calendar,
    weather_matrix,
)
from vigilia.place.metrics import (
    audit,
    block_bootstrap,
    calibration,
    hit_rate,
    poisson_deviance,
)
from vigilia.place.models import PoissonGBM, SeasonalBaseline, SelfExciting
from vigilia.protocol import load_labels

RESOLUTIONS = (7, 8, 9)
SHARES = (0.01, 0.05, 0.10)
MAX_TRAIN_ROWS = 6_000_000
MAX_VALID_ROWS = 2_000_000
SAMPLE_BLOCK_HOURS = 24 * 7 * 13  # a quarter of a year of rows at a time
VARIANTS: tuple[Variant, ...] = (
    "strict",
    "include_household_suffixes",
    "include_minor_public_disorder",
)
TRAIN_FIRST, TUNE_FIRST, TEST_FIRST, TEST_END = (
    dt.date(2015, 1, 1),
    dt.date(2024, 1, 1),
    dt.date(2025, 1, 1),
    dt.date(2026, 1, 1),
)
CARD = Path("docs") / "models" / "place_time_v1.json"
SEED = 20_261_113


@dataclass
class Prepared:
    """Everything needed to build rows for one resolution and label variant."""

    tables: Tables
    weather: npt.NDArray[np.float32]
    osm: npt.NDArray[np.float32]
    calendar: npt.NDArray[np.int16]

    def _hour_range(self, first: dt.date, end: dt.date, horizon: int) -> tuple[int, int]:
        grid = self.tables.grid
        return grid.hour_of(first), min(grid.hour_of(end), grid.hours - horizon + 1)

    def rows(self, first: dt.date, end: dt.date, horizon: int) -> tuple[np.ndarray, np.ndarray]:
        """Every (hour, cell) whose window starts on or after ``first`` and before ``end``."""
        hours = np.arange(*self._hour_range(first, end, horizon))
        cells = np.arange(len(self.tables.area.cells))
        return np.repeat(hours, cells.size), np.tile(cells, hours.size)

    def window_counts(self, first_hour: int, end_hour: int, horizon: int) -> np.ndarray:
        """Calls in ``[t, t + horizon)`` for every cell and hours ``first_hour`` to ``end_hour``."""
        counts = self.tables.counts
        total = counts[first_hour:end_hour].copy()
        for k in range(1, horizon):
            total += counts[first_hour + k : end_hour + k]
        return total

    def sample(
        self, first: dt.date, end: dt.date, horizon: int, limit: int, rng: np.random.Generator
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        """Hours, cells, targets and weights of a sample of rows (see :func:`sample_rows`).

        Rows are visited a block of hours at a time so that resolution 9 (about 79 million
        training rows) never needs a full-length array.
        """
        start, stop = self._hour_range(first, end, horizon)
        blocks = [
            (a, min(a + SAMPLE_BLOCK_HOURS, stop)) for a in range(start, stop, SAMPLE_BLOCK_HOURS)
        ]
        n_cells = len(self.tables.area.cells)
        positives = sum(int(np.count_nonzero(self.window_counts(a, b, horizon))) for a, b in blocks)
        zeros = (stop - start) * n_cells - positives
        rate = min(1.0, max(limit - positives, 0) / max(zeros, 1))
        hours, cells, targets = [], [], []
        for a, b in blocks:
            y = self.window_counts(a, b, horizon).ravel()
            index = np.flatnonzero((y > 0) | (rng.random(y.size) < rate))
            hours.append(a + index // n_cells)
            cells.append(index % n_cells)
            targets.append(y[index].astype(np.float64))
        y_all = np.concatenate(targets)
        weights = np.where(y_all > 0, 1.0, 1.0 / rate if rate > 0 else 0.0)
        return np.concatenate(hours), np.concatenate(cells), y_all, weights

    def features(
        self, hours: np.ndarray, cells: np.ndarray, horizon: int
    ) -> npt.NDArray[np.float32]:
        """Feature matrix for the rows."""
        return self.tables.features(
            hours, cells, horizon, weather=self.weather, osm=self.osm, local_calendar=self.calendar
        )


def prepare(
    root: Path,
    repo: Path,
    *,
    resolution: int,
    through: Month,
    purpose: Purpose,
    variant: Variant = "primary",
    area: StudyArea | None = None,
) -> Prepared:
    """Load calls, build the study area (from training years only) and the count tables."""
    calls = load_calls(root, repo, through=through, purpose=purpose)
    if area is None:
        training = calls.filter(pl.col("received_datetime") >= dt.datetime(2015, 1, 1)).filter(
            pl.col("received_datetime") < dt.datetime(2024, 1, 1)
        )
        area = study_area(training, resolution)
    last_day = dt.date(
        through.year + through.month // 12, through.month % 12 + 1, 1
    ) - dt.timedelta(days=1)
    grid = Grid.covering(dt.date(2014, 12, 1), last_day)
    tables = Tables.build(calls, area, grid, load_labels().place_time, variant)
    weather = weather_matrix(weather_data.load(root, repo), grid)
    osm_counts = osm.cell_counts(
        dataset_dir("raw", "openstreetmap", root=root) / "SanFrancisco.osm.pbf", area
    )
    return Prepared(tables=tables, weather=weather, osm=osm_counts, calendar=local_calendar(grid))


def sample_rows(
    y: np.ndarray, limit: int, rng: np.random.Generator
) -> tuple[np.ndarray, np.ndarray]:
    """Keep every row with calls and a random share of the rest, weighted to stay unbiased."""
    positive = np.flatnonzero(y > 0)
    zero = np.flatnonzero(y == 0)
    budget = max(limit - positive.size, 0)
    rate = min(1.0, budget / max(zero.size, 1))
    chosen_zero = zero[rng.random(zero.size) < rate]
    index = np.sort(np.concatenate([positive, chosen_zero]))
    weights = np.where(y[index] > 0, 1.0, 1.0 / rate if rate > 0 else 0.0)
    return index, weights


def evaluate(
    y: np.ndarray, mu: np.ndarray, hours: np.ndarray, cells: np.ndarray, cells_in_area: int
) -> dict[str, Any]:
    """Deviance, hit rates and calibration for one model's predictions."""
    result: dict[str, Any] = {"deviance": float(poisson_deviance(y, mu).mean())}
    for share in SHARES:
        hr = hit_rate(hours, cells, mu, y, cells_in_area=cells_in_area, share=share)
        result[f"hit_rate_{share:.0%}"] = hr.hit_rate
        result[f"pai_{share:.0%}"] = hr.pai
    cal = calibration(y, mu)
    result["calibration_slope"] = cal.slope
    result["observed_over_predicted"] = cal.observed_over_predicted
    return result


def fit_horizon(
    prepared: Prepared, horizon: int, rng: np.random.Generator
) -> tuple[SeasonalBaseline, SelfExciting, PoissonGBM, dict[str, Any]]:
    """Fit the three models for one horizon and score them on the full tuning year."""
    seasonal_col = FEATURE_NAMES.index("seasonal")
    h_train, c_train, y_train, weights = prepared.sample(
        TRAIN_FIRST, TUNE_FIRST, horizon, MAX_TRAIN_ROWS, rng
    )
    x_train = prepared.features(h_train, c_train, horizon)
    h_tune, c_tune = prepared.rows(TUNE_FIRST, TEST_FIRST, horizon)
    y_tune = prepared.tables.target(h_tune, c_tune, horizon)
    x_tune = prepared.features(h_tune, c_tune, horizon)
    v_index, v_weights = sample_rows(y_tune, MAX_VALID_ROWS, rng)
    baseline = SeasonalBaseline.tune(x_tune[:, seasonal_col].astype(np.float64), y_tune)
    exciting = SelfExciting.fit(x_train, y_train, weights)
    gbm = PoissonGBM.fit(x_train, y_train, weights, x_tune[v_index], y_tune[v_index], v_weights)
    n = len(prepared.tables.area.cells)
    metrics = {
        "rows_train_sampled": int(y_train.size),
        "rows_tune": int(y_tune.size),
        "calls_tune": float(y_tune.sum()),
        "seasonal_floor": baseline.floor,
        "gbm_rounds": int(gbm.booster.best_iteration),
        "seasonal": evaluate(y_tune, baseline.predict(x_tune[:, seasonal_col]), h_tune, c_tune, n),
        "self_exciting": evaluate(y_tune, exciting.predict(x_tune), h_tune, c_tune, n),
        "gbm": evaluate(y_tune, gbm.predict(x_tune), h_tune, c_tune, n),
    }
    return baseline, exciting, gbm, metrics


def _code_digest(repo: Path) -> str:
    digest = hashlib.sha256()
    for path in sorted((repo / "src" / "vigilia" / "place").glob("*.py")):
        digest.update(path.name.encode())
        digest.update(path.read_bytes())
    return digest.hexdigest()


Fitted = tuple[SeasonalBaseline, SelfExciting, PoissonGBM, dict[str, Any]]


def _fit_seeded(prepared: Prepared, horizon: int, seed: tuple[int, ...]) -> Fitted:
    return fit_horizon(prepared, horizon, np.random.default_rng(list(seed)))


def _fit_or_resume(folder: Path, code: str, fit: Callable[[], Fitted]) -> Fitted:
    """Fit once; a finished fit is kept in ``folder`` so an interrupted run resumes.

    A kept fit is reused only if the place code is unchanged since it was made.
    """
    record = folder / "result.json"
    if record.exists():
        saved = json.loads(record.read_text(encoding="utf-8"))
        if saved["code_sha256"] == code:
            gbm = PoissonGBM.load(folder / "gbm.txt")
            exciting = SelfExciting(
                intercept=saved["self_exciting"]["intercept"],
                weights=tuple(saved["self_exciting"]["weights"]),
                feature_index=tuple(saved["self_exciting"]["feature_index"]),
            )
            print(f"resumed {folder.name}", flush=True)
            return SeasonalBaseline(saved["seasonal_floor"]), exciting, gbm, saved["metrics"]
    baseline, exciting, gbm, metrics = fit()
    gbm.save(folder / "gbm.txt")
    record.write_text(
        json.dumps(
            {
                "code_sha256": code,
                "seasonal_floor": baseline.floor,
                "self_exciting": asdict(exciting),
                "metrics": metrics,
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    return baseline, exciting, gbm, metrics


def develop(root: Path, repo: Path) -> dict[str, Any]:
    """Run development at every resolution, choose one, freeze its models, write the card.

    Each fit has its own seeded generator, so resuming after an interruption gives the same models.
    """
    results: dict[str, Any] = {}
    fitted: dict[int, dict[int, tuple[SeasonalBaseline, SelfExciting, PoissonGBM]]] = {}
    areas: dict[int, StudyArea] = {}
    code = _code_digest(repo)
    models_dir = dataset_dir("processed", "place_time", root=root)
    for resolution in RESOLUTIONS:
        prepared = prepare(
            root, repo, resolution=resolution, through=Month(2024, 12), purpose="develop"
        )
        areas[resolution] = prepared.tables.area
        results[str(resolution)] = {
            "cells": len(prepared.tables.area.cells),
            "calls_outside_study_area": prepared.tables.outside_study_area,
            "calls_at_nonexistent_local_time": prepared.tables.nonexistent_local_time,
        }
        fitted[resolution] = {}
        for horizon in HORIZONS:
            baseline, exciting, gbm, metrics = _fit_or_resume(
                models_dir / "development" / f"resolution_{resolution}_{horizon}h",
                code,
                partial(_fit_seeded, prepared, horizon, (SEED, resolution, horizon)),
            )
            fitted[resolution][horizon] = (baseline, exciting, gbm)
            results[str(resolution)][f"{horizon}h"] = metrics
            print(f"resolution {resolution}, {horizon} h: {json.dumps(metrics)}", flush=True)
    chosen = max(RESOLUTIONS, key=lambda r: results[str(r)]["1h"]["gbm"]["pai_5%"])
    frozen: dict[str, Any] = {
        "version": 1,
        "frozen_at": dt.datetime.now(dt.UTC).replace(microsecond=0).isoformat(),
        "resolution": chosen,
        "cells": list(areas[chosen].cells),
        "neighbourhood": list(areas[chosen].neighbourhood),
        "features": list(FEATURE_NAMES),
        "code_sha256": code,
        "development": results,
        "models": {},
    }
    for horizon in HORIZONS:
        baseline, exciting, gbm = fitted[chosen][horizon]
        sha = gbm.save(models_dir / f"gbm_primary_{horizon}h.txt")
        frozen["models"][f"primary_{horizon}h"] = {
            "gbm_file": f"processed/place_time/gbm_primary_{horizon}h.txt",
            "gbm_sha256": sha,
            "seasonal_floor": baseline.floor,
            "self_exciting": asdict(exciting),
        }
    for number, variant in enumerate(VARIANTS):
        prepared = prepare(
            root,
            repo,
            resolution=chosen,
            through=Month(2024, 12),
            purpose="develop",
            variant=variant,
            area=areas[chosen],
        )
        baseline, exciting, gbm, metrics = _fit_or_resume(
            models_dir / "development" / f"variant_{variant}_1h",
            code,
            partial(_fit_seeded, prepared, 1, (SEED, chosen, 1, 100 + number)),
        )
        sha = gbm.save(models_dir / f"gbm_{variant}_1h.txt")
        frozen["models"][f"{variant}_1h"] = {
            "gbm_file": f"processed/place_time/gbm_{variant}_1h.txt",
            "gbm_sha256": sha,
            "seasonal_floor": baseline.floor,
            "self_exciting": asdict(exciting),
            "tune": metrics,
        }
        print(f"variant {variant}: {json.dumps(metrics)}", flush=True)
    card = repo / CARD
    card.parent.mkdir(parents=True, exist_ok=True)
    card.write_text(json.dumps(frozen, indent=2) + "\n", encoding="utf-8")
    return frozen


def _week_of(grid: Grid, hours: np.ndarray) -> np.ndarray:
    local = pl.DataFrame({"s": grid.start + HOUR * hours}).with_columns(
        pl.from_epoch("s", time_unit="s")
        .dt.replace_time_zone("UTC")
        .dt.convert_time_zone(LOCAL_ZONE)
        .dt.date()
        .alias("d")
    )
    days = (local["d"] - dt.date(1970, 1, 5)).dt.total_days().to_numpy()  # 5 Jan 1970 was a Monday
    return np.asarray(days // 7, dtype=np.int64)


def test(root: Path, repo: Path, *, opened_by: str) -> dict[str, Any]:
    """Log the opening, then evaluate the frozen models on the 2025 test year once."""
    frozen = json.loads((repo / CARD).read_text(encoding="utf-8"))
    for key, entry in frozen["models"].items():
        actual = hashlib.sha256((root / entry["gbm_file"]).read_bytes()).hexdigest()
        if actual != entry["gbm_sha256"]:
            raise RuntimeError(f"frozen model {key} has changed since it was frozen")
    if not is_logged(DATASET_ID, TEST_SPLIT, repo=repo):
        record(
            DATASET_ID,
            TEST_SPLIT,
            repo=repo,
            protocol_version="v1",
            code_version=(
                f"place code sha256 {frozen['code_sha256'][:16]}; "
                f"models frozen {frozen['frozen_at']}"
            ),
            opened_by=opened_by,
            reason="H1 and SC3: evaluate the frozen place-and-time models once",
        )
    area = StudyArea(
        resolution=frozen["resolution"],
        cells=tuple(frozen["cells"]),
        neighbourhood=tuple(frozen["neighbourhood"]),
    )
    report: dict[str, Any] = {"resolution": area.resolution, "cells": len(area.cells)}
    seasonal_col = FEATURE_NAMES.index("seasonal")
    for variant in ("primary", *VARIANTS):
        prepared = prepare(
            root,
            repo,
            resolution=area.resolution,
            through=Month(2025, 12),
            purpose="test",
            variant=variant,
            area=area,
        )
        report.setdefault("outside_study_area", {})[variant] = prepared.tables.outside_study_area
        horizons = HORIZONS if variant == "primary" else (1,)
        for horizon in horizons:
            entry = frozen["models"][f"{variant}_{horizon}h"]
            hours, cells = prepared.rows(TEST_FIRST, TEST_END, horizon)
            y = prepared.tables.target(hours, cells, horizon)
            x = prepared.features(hours, cells, horizon)
            mu_base = SeasonalBaseline(entry["seasonal_floor"]).predict(x[:, seasonal_col])
            exciting = SelfExciting(
                intercept=entry["self_exciting"]["intercept"],
                weights=tuple(entry["self_exciting"]["weights"]),
                feature_index=tuple(entry["self_exciting"]["feature_index"]),
            )
            mu_exc = exciting.predict(x)
            mu_gbm = PoissonGBM.load(root / entry["gbm_file"]).predict(x)
            n = len(area.cells)
            block = _week_of(prepared.tables.grid, hours)
            gain = poisson_deviance(y, mu_base) - poisson_deviance(y, mu_gbm)
            boot = block_bootstrap(block, gain)
            report[f"{variant}_{horizon}h"] = {
                "rows": int(y.size),
                "calls": float(y.sum()),
                "seasonal": evaluate(y, mu_base, hours, cells, n),
                "self_exciting": evaluate(y, mu_exc, hours, cells, n),
                "gbm": evaluate(y, mu_gbm, hours, cells, n),
                "gbm_minus_seasonal_deviance_gain": asdict(boot),
            }
            if variant == "primary" and horizon == 1:
                names = [area.neighbourhood[c] for c in cells]
                report["neighbourhood_audit"] = [asdict(a) for a in audit(names, y, mu_gbm)]
    out = repo / "docs" / "results" / "place_time_test_2025.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("develop", help="train, tune, choose the resolution and freeze")
    test_cmd = commands.add_parser("test", help="open the 2025 test year once and evaluate")
    test_cmd.add_argument("--opened-by", required=True, help="who opens the test year")
    args = parser.parse_args(argv)
    repo, root = repo_root(), data_root()
    if args.command == "develop":
        develop(root, repo)
    else:
        test(root, repo, opened_by=args.opened_by)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
