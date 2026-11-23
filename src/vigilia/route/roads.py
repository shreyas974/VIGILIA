"""Road network for map matching, read from an OpenStreetMap extract.

Every way with a ``highway`` tag that people travel on becomes a chain of edges between
consecutive nodes. The graph is undirected, because pedestrians and cyclists, who are most of
GeoLife's travel, are not bound by one-way rules. The network is today's map while GeoLife was
recorded in 2007-2012, so roads built or removed since then can cause matching errors; this is a
stated limitation of the route results.

Candidate search uses a k-d tree over pieces of at most 30 m, so long edges are found by any part
of their length. Network distance between two positions on edges uses a Dijkstra search bounded
by a distance limit.
"""

from __future__ import annotations

import heapq
import math
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import numpy.typing as npt
from scipy.spatial import cKDTree

from vigilia.route.geo import Projection, point_segment

TRAVELLED = frozenset(
    {
        "motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link",
        "secondary", "secondary_link", "tertiary", "tertiary_link", "unclassified",
        "residential", "living_street", "service", "pedestrian", "footway", "path",
        "cycleway", "track", "steps", "road", "busway",
    }
)  # fmt: skip
PIECE_M = 30.0
Array = npt.NDArray[np.float64]


@dataclass
class Candidates:
    """Up to k nearby edges for one observation."""

    edges: npt.NDArray[np.int64]
    distance: Array  # metres from the observation to the edge
    fraction: Array  # where the closest point lies along the edge, 0 at its first node


@dataclass
class RoadGraph:
    """Nodes (x, y in metres), undirected edges and indexes for search."""

    x: Array
    y: Array
    edge_a: npt.NDArray[np.int64]
    edge_b: npt.NDArray[np.int64]
    length: Array = field(init=False)
    neighbours: list[list[tuple[int, float]]] = field(init=False, repr=False)
    tree: cKDTree = field(init=False, repr=False)
    piece_edge: npt.NDArray[np.int64] = field(init=False, repr=False)

    def __post_init__(self) -> None:
        self.length = np.hypot(
            self.x[self.edge_b] - self.x[self.edge_a], self.y[self.edge_b] - self.y[self.edge_a]
        )
        self.neighbours = [[] for _ in range(self.x.size)]
        for a, b, d in zip(
            self.edge_a.tolist(), self.edge_b.tolist(), self.length.tolist(), strict=True
        ):
            self.neighbours[a].append((b, d))
            self.neighbours[b].append((a, d))
        pieces = np.maximum(np.ceil(self.length / PIECE_M), 1).astype(np.int64)
        self.piece_edge = np.repeat(np.arange(self.edge_a.size), pieces)
        start = np.r_[0, np.cumsum(pieces)[:-1]]
        rank = np.arange(self.piece_edge.size) - np.repeat(start, pieces)
        t = (rank + 0.5) / np.repeat(pieces, pieces)
        ax, ay = self.x[self.edge_a][self.piece_edge], self.y[self.edge_a][self.piece_edge]
        bx, by = self.x[self.edge_b][self.piece_edge], self.y[self.edge_b][self.piece_edge]
        self.tree = cKDTree(np.column_stack([ax + t * (bx - ax), ay + t * (by - ay)]))

    @property
    def edges(self) -> int:
        """Number of edges."""
        return int(self.edge_a.size)

    def distance_to_edges(
        self, px: Array, py: Array, edges: npt.NDArray[np.int64]
    ) -> tuple[Array, Array]:
        """Distance and fraction along each edge, for points broadcast against edges."""
        return point_segment(
            px,
            py,
            self.x[self.edge_a[edges]],
            self.y[self.edge_a[edges]],
            self.x[self.edge_b[edges]],
            self.y[self.edge_b[edges]],
        )

    def candidates(self, px: Array, py: Array, radius: float, k: int) -> list[Candidates]:
        """For each point, the ``k`` nearest edges within ``radius`` metres."""
        found = self.tree.query_ball_point(np.column_stack([px, py]), radius + PIECE_M / 2)
        out = []
        for i, pieces in enumerate(found):
            edges = np.unique(self.piece_edge[np.asarray(pieces, dtype=np.int64)])
            if edges.size == 0:
                out.append(Candidates(edges, np.empty(0), np.empty(0)))
                continue
            distance, fraction = self.distance_to_edges(px[i], py[i], edges)
            keep = np.flatnonzero(distance <= radius)
            keep = keep[np.argsort(distance[keep], kind="stable")[:k]]
            out.append(Candidates(edges[keep], distance[keep], fraction[keep]))
        return out

    def route_distance(self, e1: int, f1: float, e2: int, f2: float, limit: float) -> float:
        """Shortest network distance between two positions on edges; inf beyond ``limit``."""
        if e1 == e2:
            return abs(f2 - f1) * float(self.length[e1])
        l1, l2 = float(self.length[e1]), float(self.length[e2])
        a1, b1 = int(self.edge_a[e1]), int(self.edge_b[e1])
        targets = {int(self.edge_a[e2]): f2 * l2, int(self.edge_b[e2]): (1 - f2) * l2}
        best = math.inf
        dist: dict[int, float] = {}
        heap = [(f1 * l1, a1), ((1 - f1) * l1, b1)]
        heapq.heapify(heap)
        while heap:
            d, node = heapq.heappop(heap)
            if d >= best or d > limit:
                break
            if node in dist:
                continue
            dist[node] = d
            if node in targets:
                best = min(best, d + targets[node])
            for nxt, w in self.neighbours[node]:
                if nxt not in dist:
                    heapq.heappush(heap, (d + w, nxt))
        return best if best <= limit else math.inf

    def save(self, path: Path) -> None:
        """Cache the graph's arrays."""
        path.parent.mkdir(parents=True, exist_ok=True)
        np.savez(path, x=self.x, y=self.y, edge_a=self.edge_a, edge_b=self.edge_b)

    @classmethod
    def load(cls, path: Path) -> RoadGraph:
        """Read a cached graph."""
        data = np.load(path)
        return cls(x=data["x"], y=data["y"], edge_a=data["edge_a"], edge_b=data["edge_b"])


def from_osm(pbf: Path, projection: Projection) -> RoadGraph:
    """Build the graph from an OpenStreetMap extract."""
    import osmium

    index: dict[int, int] = {}
    lats: list[float] = []
    lons: list[float] = []
    edge_a: list[int] = []
    edge_b: list[int] = []
    processor = (
        osmium.FileProcessor(str(pbf))
        .with_locations()
        .with_filter(osmium.filter.KeyFilter("highway"))
    )
    for obj in processor:
        if not isinstance(obj, osmium.osm.Way) or obj.tags.get("highway") not in TRAVELLED:
            continue
        previous = -1
        for ref in obj.nodes:
            if not ref.location.valid():
                previous = -1
                continue
            node = index.get(ref.ref)
            if node is None:
                node = index[ref.ref] = len(lats)
                lats.append(ref.location.lat)
                lons.append(ref.location.lon)
            if previous >= 0 and previous != node:
                edge_a.append(previous)
                edge_b.append(node)
            previous = node
    x, y = projection.forward(np.array(lats), np.array(lons))
    return RoadGraph(
        x=x, y=y, edge_a=np.array(edge_a, dtype=np.int64), edge_b=np.array(edge_b, dtype=np.int64)
    )
