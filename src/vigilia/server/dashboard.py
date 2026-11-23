"""The team dashboard: forecast map, confirmatory results, frozen models and server activity.

Rendered on the server as one HTML page with an inline SVG map, no external scripts or fonts.
Hexagons are coloured by relative risk on a diverging scale centred on the city average (1x),
from 1/3 (blue) to 3x (orange), the cap the place prior may use.
"""

from __future__ import annotations

import html
import json
import math
from pathlib import Path
from typing import Any

import h3

RESULT_ORDER = ("H1", "H2", "H3", "H4a", "H4b", "H5", "H6", "H7")
COLD = (37, 99, 235)
NEUTRAL = (241, 239, 232)
WARM = (234, 88, 12)

STYLE = """
:root { --bg:#f7f6f2; --card:#ffffff; --ink:#1c1b19; --muted:#6b6862; --line:#e4e1da;
  --pass:#15803d; --fail:#b45309; --off:#8a8780; }
@media (prefers-color-scheme: dark) { :root { --bg:#141413; --card:#1f1e1c; --ink:#ecebe7;
  --muted:#a29f98; --line:#34322e; --pass:#4ade80; --fail:#fbbf24; --off:#8a8780; } }
* { box-sizing:border-box } body { margin:0; background:var(--bg); color:var(--ink);
  font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif }
main { max-width:1180px; margin:0 auto; padding:24px 16px 48px }
header { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:baseline; gap:8px }
h1 { font-size:22px; margin:0 } h2 { font-size:16px; margin:0 0 12px } .muted { color:var(--muted) }
.grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(320px,1fr)); gap:16px; margin-top:16px }
.card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:16px; min-width:0 }
.wide { grid-column:1/-1 } .stats { display:flex; flex-wrap:wrap; gap:24px }
.stat b { display:block; font-size:24px; font-variant-numeric:tabular-nums }
table { width:100%; border-collapse:collapse; font-size:14px } th,td { text-align:left;
  padding:8px 6px; border-bottom:1px solid var(--line); vertical-align:top }
td.num { font-variant-numeric:tabular-nums; white-space:nowrap }
.pass { color:var(--pass); font-weight:600 } .fail { color:var(--fail) } .off { color:var(--off) }
.scroll { overflow-x:auto } svg { width:100%; height:auto; display:block }
.legend { display:flex; align-items:center; gap:8px; font-size:13px; margin-top:8px }
.bar { flex:1; height:10px; border-radius:5px;
  background:linear-gradient(90deg,rgb(37,99,235),rgb(241,239,232),rgb(234,88,12)) }
polygon:hover { stroke:var(--ink); stroke-width:1.5 }
"""


def _mix(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> str:
    return "rgb({},{},{})".format(*(round(x + (y - x) * t) for x, y in zip(a, b, strict=True)))


def _colour(relative_risk: float) -> str:
    """Diverging colour: log scale, 1/3 to 3."""
    t = max(-1.0, min(1.0, math.log(max(relative_risk, 1e-9)) / math.log(3)))
    return _mix(NEUTRAL, WARM, t) if t >= 0 else _mix(NEUTRAL, COLD, -t)


def forecast_map(tiles: dict[str, Any], width: int = 720) -> str:
    """SVG map of a tile set."""
    rings = []
    for cell in tiles["cells"]:
        boundary = h3.cell_to_boundary(cell["h3"])  # (lat, lng) pairs
        rings.append((cell, boundary))
    lats = [lat for _, b in rings for lat, _ in b]
    lngs = [lng for _, b in rings for _, lng in b]
    lat0 = (min(lats) + max(lats)) / 2
    k = math.cos(math.radians(lat0))
    x0, x1 = min(lngs) * k, max(lngs) * k
    y0, y1 = min(lats), max(lats)
    scale = width / (x1 - x0)
    height = round((y1 - y0) * scale)
    shapes = []
    for cell, boundary in rings:
        points = " ".join(
            f"{(lng * k - x0) * scale:.1f},{(y1 - lat) * scale:.1f}" for lat, lng in boundary
        )
        tip = (
            f"{cell['h3']}: {cell['relative_risk']:.2f}x city average, "
            f"{cell['expected_calls']:.3f} expected calls"
        )
        shapes.append(
            f'<polygon points="{points}" fill="{_colour(cell["relative_risk"])}" '
            f'stroke="rgba(0,0,0,0.08)" stroke-width="0.5"><title>{html.escape(tip)}</title></polygon>'
        )
    return (
        f'<svg viewBox="0 0 {width} {height}" role="img" '
        f'aria-label="Place-and-time forecast by hexagon">{"".join(shapes)}</svg>'
    )


def _results_table(summary: dict[str, Any]) -> str:
    rows = []
    for h in RESULT_ORDER:
        r = summary.get(h, {})
        if "not_run" in r:
            rows.append(
                f"<tr><td>{h}</td><td>{html.escape(r['claim'])}</td><td class='num'>-</td>"
                f"<td class='off'>Not run: {html.escape(r['not_run'])}</td></tr>"
            )
            continue
        if not r:
            continue
        verdict = (
            "<span class='pass'>Passes</span>"
            if r.get("passes")
            else ("<span class='fail'>Does not pass</span>")
        )
        estimate = (
            f"{r['estimate']:+.4f} ({r['low']:+.4f} to {r['high']:+.4f}), p {r['p_value']:.4f}"
        )
        rows.append(
            f"<tr><td>{h}</td><td>{html.escape(r['claim'])}</td>"
            f"<td class='num'>{estimate}</td><td>{verdict}</td></tr>"
        )
    return (
        "<div class='scroll'><table><tr><th>Test</th><th>Claim</th><th>Estimate (95% interval)</th>"
        f"<th>Result</th></tr>{''.join(rows)}</table></div>"
    )


def _models(repo: Path) -> str:
    folder = repo / "docs" / "models"
    rows = []

    def load(name: str) -> dict[str, Any] | None:
        path = folder / name
        return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None

    place = load("place_time_v1.json")
    if place:
        rows.append(
            (
                "Place and time",
                f"H3 resolution {place['resolution']}, {len(place['cells'])} hexagons",
                place["frozen_at"],
            )
        )
    es = load("extrasensory_experts_v1.json")
    if es:
        rows.append(
            (
                "Movement and fusion",
                f"{len(es['folds'])} folds, plain likelihood-ratio sum",
                es["frozen_at"],
            )
        )
    route = load("route_v1.json")
    if route:
        rows.append(("Route", f"departure distance {route['d_metres']:.0f} m", route["frozen_at"]))
    sound = load("sound_v1.json")
    if sound:
        op = sound.get("operating_point", {})
        rows.append(
            (
                "Sound",
                f"threshold {op.get('frame_llr_threshold', float('nan')):.2f} (1 false alarm/hour)",
                sound["frozen_at"],
            )
        )
    engine = load("engine_v1.json")
    if engine:
        c = engine["chosen"]
        rows.append(
            (
                "Decision engine",
                f"{c['checks_per_hour']:.2f} checks/h, {c['alerts_per_hour']:.3f} alerts/h, {c['W60']['missed_rate']:.0%} events missed (validation)",
                engine["tuned_at"],
            )
        )
    body = "".join(
        f"<tr><td>{html.escape(a)}</td><td>{html.escape(b)}</td><td class='num'>{html.escape(c[:10])}</td></tr>"
        for a, b, c in rows
    )
    return f"<table><tr><th>Model</th><th>Frozen setting</th><th>Frozen</th></tr>{body}</table>"


def render(
    *, mode: str, counts: dict[str, int], tiles: dict[str, Any] | None, repo: Path | None
) -> str:
    """The whole page."""
    stats = "".join(
        f"<div class='stat'><span class='muted'>{html.escape(k.capitalize())}</span><b>{v}</b></div>"
        for k, v in counts.items()
    )
    if tiles is None:
        place = "<p class='muted'>No forecast yet. Run <code>python -m vigilia.server.forecast</code>.</p>"
    else:
        rr = sorted(c["relative_risk"] for c in tiles["cells"])
        place = (
            f"<p class='muted'>Window starting {html.escape(tiles['window_start'][:16].replace('T', ' '))} UTC, "
            f"{tiles['horizon_hours']} hour, {len(rr)} hexagons. Hover a hexagon for its numbers.</p>"
            f"{forecast_map(tiles)}"
            "<div class='legend'><span>1/3x</span><div class='bar'></div><span>3x city average</span></div>"
        )
    results = ""
    models = ""
    if repo is not None:
        path = repo / "docs" / "results" / "summary.json"
        if path.exists():
            results = (
                "<section class='card wide'><h2>Confirmatory results (test data, Holm over 8 tests)</h2>"
                f"{_results_table(json.loads(path.read_text(encoding='utf-8')))}</section>"
            )
        models = f"<section class='card'><h2>Frozen models</h2>{_models(repo)}</section>"
    return (
        "<!doctype html><html lang='en'><head><meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width, initial-scale=1'>"
        f"<title>VIGILIA dashboard</title><style>{STYLE}</style></head><body><main>"
        "<header><h1>VIGILIA</h1>"
        f"<span class='muted'>Server mode: <b>{html.escape(mode)}</b> "
        "(pilot: alerts are logged, never delivered)</span></header>"
        f"<div class='grid'><section class='card wide'><h2>Place-and-time forecast, San Francisco</h2>{place}</section>"
        f"{results}{models}"
        f"<section class='card'><h2>Server activity</h2><div class='stats'>{stats}</div></section>"
        "</div></main></body></html>"
    )
