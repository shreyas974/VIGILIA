/**
 * The place prior in the browser (software plan W2): the server's whole-city forecast tiles and the
 * hexagon outlines are downloaded, and the browser finds its own hexagon, so the position is never
 * sent. Only a forecast whose window covers the present is used; otherwise the place term is
 * neutral (relative risk 1), and outside the forecast's hexagons it is neutral too.
 */

/** Ray-casting test of a point against a ring of [lon, lat] coordinates. */
export function insideRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export class PlacePrior {
  /** `forecast` and `geometry` as returned by /api/v1/cities/{city}/forecast and /geometry. */
  constructor(forecast, geometry) {
    this.status = forecast?.status ?? "unavailable";
    this.windowStart = forecast?.window_start ? new Date(forecast.window_start) : null;
    this.windowEnd = forecast?.window_end ? new Date(forecast.window_end) : null;
    const risk = new Map((forecast?.cells ?? []).map((c) => [c.h3, c.relative_activity]));
    this.cells = (geometry?.cells ?? [])
      .filter((c) => risk.has(c.id))
      .map((c) => {
        const lons = c.coordinates.map((p) => p[0]);
        const lats = c.coordinates.map((p) => p[1]);
        return {
          id: c.id,
          ring: c.coordinates,
          risk: risk.get(c.id),
          box: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)],
        };
      });
  }

  /** Whether the forecast window covers `now`. */
  current(now = new Date()) {
    return this.windowStart !== null && this.windowStart <= now && now < this.windowEnd;
  }

  /** { cell, relativeRisk, used } for a position; neutral unless a current forecast covers it. */
  lookup(lat, lon, now = new Date()) {
    const found = this.cells.find(
      (c) =>
        lon >= c.box[0] && lon <= c.box[2] && lat >= c.box[1] && lat <= c.box[3] && insideRing(lon, lat, c.ring),
    );
    if (!found) return { cell: null, relativeRisk: 1, used: false };
    if (!this.current(now)) return { cell: found.id, relativeRisk: 1, used: false };
    return { cell: found.id, relativeRisk: found.risk, used: true };
  }
}
