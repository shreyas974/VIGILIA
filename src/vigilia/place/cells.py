"""Hexagon cells for San Francisco: which cells make up the study area, and their neighbours.

Calls are published at anonymised intersections, so a call's cell depends only on its
intersection. The study area is every cell that held at least one located call of any type in the
training years; the area share used by the hit-rate metric counts cells in this set.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass

import h3
import numpy as np
import polars as pl
from scipy import sparse


def cells_of(frame: pl.DataFrame, resolution: int) -> pl.Series:
    """The cell of each row's location (null where the call has no location)."""
    points = frame.select("lat", "lon").unique().drop_nulls()
    lookup = {
        (lat, lon): h3.latlng_to_cell(lat, lon, resolution) for lat, lon in points.iter_rows()
    }
    return pl.Series(
        "cell",
        [
            lookup.get((lat, lon)) if lat is not None and lon is not None else None
            for lat, lon in frame.select("lat", "lon").iter_rows()
        ],
        dtype=pl.String,
    )


@dataclass(frozen=True)
class StudyArea:
    """The study cells at one resolution, their order, neighbours and neighbourhoods."""

    resolution: int
    cells: tuple[str, ...]
    neighbourhood: tuple[str, ...]

    @property
    def index(self) -> dict[str, int]:
        """Column index of each cell."""
        return {cell: i for i, cell in enumerate(self.cells)}

    def ring_matrix(self) -> sparse.csr_matrix:
        """Adjacency matrix of each cell's immediate neighbours inside the study area."""
        index = self.index
        rows, cols = [], []
        for i, cell in enumerate(self.cells):
            for neighbour in h3.grid_ring(cell, 1):
                j = index.get(neighbour)
                if j is not None:
                    rows.append(i)
                    cols.append(j)
        n = len(self.cells)
        return sparse.csr_matrix((np.ones(len(rows), dtype=np.float32), (rows, cols)), shape=(n, n))

    def centroids(self) -> tuple[np.ndarray, np.ndarray]:
        """Latitude and longitude of each cell's centre."""
        lat_lon = np.array([h3.cell_to_latlng(cell) for cell in self.cells])
        return lat_lon[:, 0], lat_lon[:, 1]


def study_area(training_calls: pl.DataFrame, resolution: int) -> StudyArea:
    """Cells with at least one located call in the training calls, ordered by cell id.

    Each cell's neighbourhood is the publisher's neighbourhood field most common among its calls.
    """
    located = training_calls.filter(pl.col("lat").is_not_null()).with_columns(
        cells_of(training_calls.filter(pl.col("lat").is_not_null()), resolution)
    )
    names: dict[str, Counter[str]] = {}
    for cell, name in located.select("cell", "analysis_neighborhood").iter_rows():
        names.setdefault(cell, Counter())[name or "unknown"] += 1
    cells = tuple(sorted(names))
    return StudyArea(
        resolution=resolution,
        cells=cells,
        neighbourhood=tuple(names[c].most_common(1)[0][0] for c in cells),
    )
