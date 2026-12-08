"""The VIGILIA dashboards: a public page for everyday users and a team page for the research.

Both are rendered on the server as one HTML page each, with inline CSS and SVG and a few lines of
inline script; nothing is fetched from elsewhere.

The public page (``/dashboard``) reads like a harbour tide table: the city's next hour drawn as a
depth chart of hexagons, from sea teal (below the city average) to sand (above it, capped at 3x),
beside the city's usual rhythm for today as a tide curve with a NOW mark. Then how VIGILIA
responds, what stays on the device, and what has been tested, in plain words. Places are compared
with the city as a whole, never labelled.

The team page (``/team``) carries the confirmatory results, frozen models and server activity.
"""

from __future__ import annotations

import datetime as dt
import html
import json
import math
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import h3

LOCAL_ZONE = ZoneInfo("America/Los_Angeles")
RESULT_ORDER = ("H1", "H2", "H3", "H4a", "H4b", "H5", "H6", "H7")
SEA = (43, 125, 140)
WATER = (234, 242, 244)
SAND = (217, 146, 46)
ICON = (
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E"
    "%3Cpath d='M16 2 28 9v14l-12 7-12-7V9z' fill='%232b7d8c'/%3E%3C/svg%3E"
)
ABOUT_USUAL = 0.25  # within 25% of the usual level reads as "about usual"

TOKENS = """
:root { color-scheme: light dark;
  --band:#0f2f45; --band-ink:#eaf2f4; --ground:#f5f9fa; --panel:#ffffff; --ink:#0f2f45;
  --ink-soft:#3f5f73; --rule:#cfdfe5; --sea:#1f6c79; --sand:#8f5a12; --curve-fill:#dbeaee;
  --focus:#b8741c; --select:#cfe6ea; --hex-line:#ffffff; }
@media (prefers-color-scheme: dark) { :root {
  --band:#071a26; --band-ink:#d7e6ea; --ground:#0b1f2c; --panel:#10283a; --ink:#e3eef1;
  --ink-soft:#a9c2cc; --rule:#23425a; --sea:#6cc0cc; --sand:#e8a84f; --curve-fill:#163a4f;
  --focus:#e8a84f; --select:#1f4b60; --hex-line:#0b1f2c; } }
* { box-sizing:border-box }
html { -webkit-text-size-adjust:100% }
body { margin:0; background:var(--ground); color:var(--ink);
  font:400 1rem/1.55 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans",Ubuntu,Arial,sans-serif;
  font-variant-numeric:tabular-nums }
::selection { background:var(--select); color:var(--ink) }
a { color:inherit; text-underline-offset:3px; text-decoration-thickness:1px }
a:focus-visible, button:focus-visible, [tabindex]:focus-visible { outline:2px solid var(--focus); outline-offset:3px }
.band { background:var(--band); color:var(--band-ink) }
.band-in { max-width:1200px; margin:0 auto; padding:14px 24px; display:flex; flex-wrap:wrap;
  justify-content:space-between; align-items:baseline; gap:4px 24px }
.mark { font-weight:700; letter-spacing:.14em; font-size:1rem }
.band-in span { font-size:.9375rem; opacity:.9 }
main { max-width:1200px; margin:0 auto; padding:28px 24px 56px }
h1 { font-size:1.75rem; line-height:1.2; margin:0 0 6px; font-weight:650; text-wrap:balance }
h2 { font-size:1.25rem; line-height:1.3; margin:0 0 12px; font-weight:650 }
p { margin:0 0 12px; max-width:68ch }
.soft { color:var(--ink-soft) }
.rule { border:0; border-top:1px solid var(--rule); margin:40px 0 32px }
"""

PUBLIC_CSS = """
.chart { display:grid; grid-template-columns:minmax(0,1.45fr) minmax(0,1fr); grid-template-rows:auto 1fr;
  grid-template-areas:'map reading' 'map tide'; column-gap:40px; align-items:start }
.map { grid-area:map } .reading { grid-area:reading } .tide { grid-area:tide }
.map svg { width:100%; height:auto; display:block; min-height:280px;
  max-height:calc(100vh - 170px); max-height:calc(100svh - 170px) }
.map polygon { stroke:var(--hex-line); stroke-width:.6; transition:opacity .15s ease-out }
.map svg:hover polygon { opacity:.82 } .map svg polygon:hover, .map polygon.on { opacity:1; stroke:var(--ink); stroke-width:1.6 }
.legend { display:flex; align-items:center; gap:10px; font-size:.875rem; margin-top:12px; color:var(--ink-soft) }
.scale { flex:1; max-width:260px; height:10px; border-radius:5px;
  background:linear-gradient(90deg,rgb(43,125,140),rgb(234,242,244) 50%,rgb(217,146,46)) }
.note { margin-top:18px }
.readout { min-height:1.6em; margin-top:8px; font-size:.9375rem }
.verdict { font-size:2rem; line-height:1.15; font-weight:650; margin:4px 0 8px }
.tide svg { width:100%; height:auto; display:block; margin:14px 0 4px }
.tide .axis { font-size:.8125rem; fill:var(--ink-soft) }
table { width:100%; border-collapse:collapse }
td, th { text-align:left; vertical-align:top; padding:12px 12px 12px 0; border-top:1px solid var(--rule) }
th { font-weight:650; width:14rem }
.measure { max-width:52rem }
.step { display:inline-block; width:1.75rem; font-weight:700; color:var(--sea) }
.apart { margin-top:28px; border:2px solid var(--ink); border-radius:6px; padding:16px 18px; max-width:68ch }
.apart b { display:block; font-size:1.0625rem; margin-bottom:2px }
.ok { color:var(--sea); font-weight:650 } .no { color:var(--sand); font-weight:650 }
footer { margin-top:44px; padding-top:20px; border-top:2px solid var(--ink); font-size:.9375rem; color:var(--ink-soft) }
@media (max-width:900px) { .chart { column-gap:28px } .verdict { font-size:1.625rem } }
@media (max-width:680px) { .chart { grid-template-columns:1fr; grid-template-rows:auto;
  grid-template-areas:'reading' 'map' 'tide'; row-gap:20px } }
@media (max-width:560px) { main { padding:20px 16px 44px } .band-in { padding:12px 16px }
  td, th { display:block; padding:10px 0 0; border:0 } tr { display:block; border-top:1px solid var(--rule); padding-bottom:10px }
  .legend { flex-wrap:wrap; justify-content:space-between } .scale { order:-1; flex-basis:100%; max-width:none }
  h1 { font-size:1.5rem } }
@media (prefers-reduced-motion:reduce) { * { transition:none !important } }
"""


def _rgb(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> str:
    return "rgb({},{},{})".format(*(round(x + (y - x) * t) for x, y in zip(a, b, strict=True)))


def depth_colour(relative_risk: float) -> str:
    """Sea teal below the city average, pale water at it, sand above it (log scale, 1/3 to 3)."""
    t = max(-1.0, min(1.0, math.log(max(relative_risk, 1e-9)) / math.log(3)))
    return _rgb(WATER, SAND, t) if t >= 0 else _rgb(WATER, SEA, -t)


def depth_chart(tiles: dict[str, Any], width: int = 760) -> str:
    """The hexagon map as an SVG depth chart; each hexagon carries its numbers for the readout."""
    rings = [(c, h3.cell_to_boundary(c["h3"])) for c in tiles["cells"]]
    lats = [lat for _, b in rings for lat, _ in b]
    lngs = [lng for _, b in rings for _, lng in b]
    k = math.cos(math.radians((min(lats) + max(lats)) / 2))
    x0, y1 = min(lngs) * k, max(lats)
    scale = width / (max(lngs) * k - x0)
    height = round((y1 - min(lats)) * scale)
    shapes = []
    for cell, boundary in rings:
        points = " ".join(
            f"{(lng * k - x0) * scale:.1f},{(y1 - lat) * scale:.1f}" for lat, lng in boundary
        )
        rr = cell["relative_risk"]
        shapes.append(
            f'<polygon points="{points}" fill="{depth_colour(rr)}" data-rr="{rr:.2f}" '
            f'data-mu="{cell["expected_calls"]:.3f}"/>'
        )
    return (
        f'<svg viewBox="0 0 {width} {height}" role="img" aria-labelledby="map-title map-sum">'
        f'<title id="map-title">Selected forecast window in San Francisco, each area compared with the city average</title>'
        f"{''.join(shapes)}</svg>"
    )


def tide_curve(per_hour: list[float], now_hour: int, width: int = 440, height: int = 150) -> str:
    """Today's usual rhythm as a tide curve, with the NOW mark at the forecast hour."""
    top = max(per_hour) or 1.0
    pad, base = 10, height - 22
    xs = [pad + i * (width - 2 * pad) / 23 for i in range(24)]
    ys = [base - (v / top) * (base - 14) for v in per_hour]
    line = "M" + " L".join(f"{x:.1f},{y:.1f}" for x, y in zip(xs, ys, strict=True))
    area = f"{line} L{xs[-1]:.1f},{base} L{xs[0]:.1f},{base} Z"
    nx, ny = xs[now_hour], ys[now_hour]
    ticks = "".join(
        f'<text class="axis" x="{xs[h]:.1f}" y="{height - 4}" '
        f'text-anchor="{"start" if h == 0 else "middle"}">{h:02d}:00</text>'
        for h in (0, 6, 12, 18)
    )
    return (
        f'<svg viewBox="0 0 {width} {height}" role="img" aria-label="Usual calls for help by hour today">'
        f'<path d="{area}" fill="var(--curve-fill)"/>'
        f'<path d="{line}" fill="none" stroke="var(--ink)" stroke-width="2.25" stroke-linejoin="round"/>'
        f'<line x1="{xs[0]}" y1="{base}" x2="{xs[-1]}" y2="{base}" stroke="var(--rule)"/>'
        f'<line x1="{nx:.1f}" y1="6" x2="{nx:.1f}" y2="{base}" stroke="var(--focus)" stroke-width="2" stroke-dasharray="4 3"/>'
        f'<circle cx="{nx:.1f}" cy="{ny:.1f}" r="5.5" fill="var(--focus)" stroke="var(--panel)" stroke-width="2"/>'
        f'<text class="axis" x="{min(nx + 8, width - 34):.1f}" y="16" fill="var(--ink)">Hour</text>'
        f"{ticks}</svg>"
    )


def verdict(expected: float, usual: float) -> tuple[str, str]:
    """Plain words for the next hour against the usual level for this hour."""
    if usual <= 0:
        return "No usual level yet", "There is not enough history for this hour."
    ratio = expected / usual
    if ratio > 1 + ABOUT_USUAL:
        word = "Busier than usual"
    elif ratio < 1 - ABOUT_USUAL:
        word = "Quieter than usual"
    else:
        word = "About usual"
    return (
        word,
        f"About {expected:.1f} calls for help are forecast city-wide for the selected window; usually about {usual:.1f}.",
    )


LEVELS = (
    ("Keep watching", "The engine proposes no action. This dashboard does not listen or monitor."),
    (
        "A discreet check",
        "A quiet “Are you OK?” that only you see. Not answering adds a little concern, "
        "but silence alone never alerts anyone.",
    ),
    (
        "Tell your contacts",
        "The engine can propose notifying accepted contacts. In this prototype the event is "
        "recorded, not sent.",
    ),
    (
        "Ask to share your location",
        "A proposed sharing workflow would require your approval. Sharing is not implemented.",
    ),
)

PRIVATE = (
    (
        "Sound",
        "This dashboard does not access your microphone. Browser sound analysis is not implemented.",
    ),
    (
        "Location",
        "This dashboard does not request your location. The whole city map is shown without sending your position.",
    ),
    ("Contacts", "Only people who accepted your invitation can ever be alerted."),
)

TESTED = (
    (
        "H2",
        "Hears danger sounds",
        "screams, shouts, yells, crying, gasps, gunshots, shattering and explosions, better than "
        "the standard sound model it is built on (8 of its 15 sounds could be tested)",
    ),
    ("H1", "Reads the next hour", "more accurately than the usual level for that hour"),
    ("H5", "Combines what it senses", "as well as one large model trained on everything at once"),
    ("H3", "Recognising activity from motion sensors", "did not beat simple rules"),
    (
        "H4a",
        "Noticing when you leave your usual route",
        "did not beat measuring how far off it you are",
    ),
)


def _local_window(tiles: dict[str, Any]) -> tuple[dt.datetime, dt.datetime]:
    start = dt.datetime.fromisoformat(tiles["window_start"]).astimezone(LOCAL_ZONE)
    return start, start + dt.timedelta(hours=int(tiles["horizon_hours"]))


def _tested_rows(summary: dict[str, Any] | None) -> str:
    rows = []
    for key, what, detail in TESTED:
        passed = bool(summary and summary.get(key, {}).get("passes"))
        mark = "<span class='ok'>Shown</span>" if passed else "<span class='no'>Not shown</span>"
        rows.append(f"<tr><th>{html.escape(what)}</th><td>{mark}: {html.escape(detail)}.</td></tr>")
    rows.append(
        "<tr><th>Staying accurate when a sensor drops out</th><td><span class='no'>Not shown</span>: "
        "it lost a little more accuracy than the large model did.</td></tr>"
    )
    rows.append(
        "<tr><th>Warning before a fall</th><td><span class='no'>Not tested yet</span>: "
        "the fall data has not been released to the project.</td></tr>"
    )
    rows.append(
        "<tr><th>Real emergencies</th><td><span class='no'>Not measured</span>: "
        "this project has no validated dataset of real incidents, so this has never been tested.</td></tr>"
    )
    return f"<table>{''.join(rows)}</table>"


READOUT_SCRIPT = """
<script>
(() => {
  const out = document.getElementById('readout');
  const svg = document.querySelector('.map svg');
  if (!out || !svg) return;
  let on = null;
  const show = (p) => {
    if (on) on.classList.remove('on');
    on = p; p.classList.add('on');
    const rr = parseFloat(p.dataset.rr);
    const word = rr >= 1.25 ? 'above' : rr <= 0.8 ? 'below' : 'close to';
    out.textContent = 'This area: ' + rr.toFixed(1) + '\\u00d7 the city average, ' + word + ' it for the selected window.';
  };
  svg.addEventListener('pointerover', (e) => { if (e.target.tagName === 'polygon') show(e.target); });
  svg.addEventListener('click', (e) => { if (e.target.tagName === 'polygon') show(e.target); });
})();
</script>
"""


def load_summary(repo: Path | None) -> dict[str, Any] | None:
    """The confirmatory results, if the repository is at hand."""
    path = None if repo is None else repo / "docs" / "results" / "summary.json"
    if path is None or not path.exists():
        return None
    try:
        result = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(result, dict) or any(not isinstance(v, dict) for v in result.values()):
            return None
        return result
    except (OSError, ValueError):
        return None


def render_public(tiles: dict[str, Any] | None, summary: dict[str, Any] | None) -> str:
    """The public page for everyday users."""
    if tiles is None:
        window = "next hour"
        reading = (
            "<h1 class='verdict'>No forecast yet</h1>"
            "<p>The map appears here once the hourly forecast runs.</p>"
        )
        chart = tide = ""
    else:
        start, end = _local_window(tiles)
        window = f"{start:%A %d %B %Y} · forecast {start:%H:%M}\u2013{end:%H:%M} Pacific"
        rr = [c["relative_risk"] for c in tiles["cells"]]
        above = sum(r >= 1.25 for r in rr)
        below = sum(r <= 0.8 for r in rr)
        chart = (
            f"<div class='map'>{depth_chart(tiles)}"
            "<div class='legend'><span>Below the city average</span><div class='scale' aria-hidden='true'></div>"
            "<span>Above it (up to 3&times;)</span></div>"
            f"<p id='map-sum' class='readout' aria-live='polite'><span id='readout'>Of {len(rr)} areas, "
            f"{above} are above the city average for this window and {below} below. Touch or point at an area "
            "for its number.</span></p></div>"
        )
        usual = tiles.get("usual")
        reading = "<h1 class='verdict'>The next hour</h1>"
        tide = ""
        if usual:
            per_hour = usual["calls_per_hour"]
            expected = sum(c["expected_calls"] for c in tiles["cells"])
            word, sentence = verdict(expected, per_hour[start.hour])
            reading = f"<h1 class='verdict'>{html.escape(word)}</h1><p>{html.escape(sentence)}</p>"
            tide = (
                f"<div class='tide'>{tide_curve(per_hour, start.hour)}"
                f"<p class='soft'>The usual rhythm on a {html.escape(usual['weekday'])}, from the last "
                f"{usual['weeks']} weeks of calls for help with a known location.</p></div>"
            )
    if tiles is not None:
        current = dt.datetime.now(dt.UTC)
        start, end = _local_window(tiles)
        if current >= end:
            reading = (
                "<h1 class='verdict'>Forecast expired</h1><p>This is an archived forecast, not the current outlook.</p>"
                + reading.replace("<h1", "<h2").replace("</h1>", "</h2>")
            )
        elif current < start:
            reading = "<p>Forecast for a future window; not current monitoring.</p>" + reading
        reading += "<p class='soft'>Prediction intervals are not available. Call activity is not your personal probability of harm.</p>"
    levels = "".join(
        f"<tr><th><span class='step'>{i}</span>{html.escape(a)}</th><td>{html.escape(b)}</td></tr>"
        for i, (a, b) in enumerate(LEVELS)
    )
    private = "".join(
        f"<tr><th>{html.escape(a)}</th><td>{html.escape(b)}</td></tr>" for a, b in PRIVATE
    )
    return (
        "<!doctype html><html lang='en'><head><meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width, initial-scale=1'>"
        "<meta name='theme-color' content='#0f2f45'>"
        f"<link rel='icon' href='{ICON}'>"
        f"<title>VIGILIA · San Francisco</title><style>{TOKENS}{PUBLIC_CSS}</style></head><body>"
        "<header class='band'><div class='band-in'><span class='mark'>VIGILIA</span>"
        f"<span>San Francisco · {html.escape(window)}</span></div></header><main>"
        f"<section class='chart' aria-label='Selected forecast window'><div class='reading'>{reading}</div>{chart}{tide}</section>"
        "<p class='soft note'>Colours compare each area with the city as a whole for "
        "the selected forecast window, from past calls for help about assaults, robberies, threats and similar incidents. "
        "They are not a judgement of any neighbourhood or the people who live there.</p>"
        "<hr class='rule'><section class='measure' aria-labelledby='respond'><h2 id='respond'>How VIGILIA responds</h2>"
        "<p>The research engine proposes graduated responses. This dashboard does not monitor you. "
        f"Notifications are logged only, never delivered.</p><table>{levels}</table>"
        "<div class='apart'><b>Emergency help</b>In San Francisco, call 911 for an emergency. "
        "Elsewhere, use your local emergency number. VIGILIA does not place calls or deliver contact alerts.</div></section>"
        "<hr class='rule'>"
        f"<section class='measure' aria-labelledby='private'><h2 id='private'>What stays on your device</h2><table>{private}</table></section>"
        "<hr class='rule'><section class='measure' aria-labelledby='tested'><h2 id='tested'>What has been tested</h2>"
        "<p class='soft'>Each claim was checked once, on data kept aside until the end.</p>"
        f"{_tested_rows(summary)}</section>"
        "<footer><p>VIGILIA is a research prototype. It does not guarantee anyone&rsquo;s safety, it does not "
        "predict crime, and an AI score alone never contacts emergency services.</p>"
        "<p>Forecasts use San Francisco dispatch records. Weather may be unavailable; automatic hourly refresh is not established. "
        "<a href='/team'>Restricted research workspace</a></p></footer>"
        f"</main>{READOUT_SCRIPT if tiles is not None else ''}</body></html>"
    )


TEAM_CSS = """
table { width:100%; border-collapse:collapse; font-size:.9375rem }
th, td { text-align:left; padding:10px 10px 10px 0; border-top:1px solid var(--rule); vertical-align:top }
th { font-weight:650 } td.num { white-space:nowrap }
.ok { color:var(--sea); font-weight:650 } .no { color:var(--sand); font-weight:650 } .off { color:var(--ink-soft) }
.cols { display:grid; grid-template-columns:1fr 1fr; gap:48px; margin-top:40px }
.stats { display:flex; gap:40px } .stats b { display:block; font-size:1.75rem }
.scroll { overflow-x:auto }
@media (max-width:900px) { .cols { grid-template-columns:1fr } }
"""


def _results_table(summary: dict[str, Any]) -> str:
    rows = []
    for h in RESULT_ORDER:
        r = summary.get(h, {})
        if "not_run" in r:
            rows.append(
                f"<tr><td>{h}</td><td>{html.escape(r['claim'])}</td><td class='num'>&ndash;</td>"
                f"<td class='off'>Not run: {html.escape(r['not_run'])}</td></tr>"
            )
        elif r:
            verdict_html = (
                "<span class='ok'>Passes</span>"
                if r.get("passes")
                else "<span class='no'>Does not pass</span>"
            )
            estimate = (
                f"{r['estimate']:+.4f} ({r['low']:+.4f} to {r['high']:+.4f}), p {r['p_value']:.4f}"
            )
            rows.append(
                f"<tr><td>{h}</td><td>{html.escape(r['claim'])}</td><td class='num'>{estimate}</td><td>{verdict_html}</td></tr>"
            )
    return (
        "<div class='scroll'><table><tr><th>Test</th><th>Claim</th><th>Estimate (95% interval)</th>"
        f"<th>Result</th></tr>{''.join(rows)}</table></div>"
    )


def _models(repo: Path) -> str:
    folder = repo / "docs" / "models"

    def load(name: str) -> dict[str, Any] | None:
        path = folder / name
        return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None

    rows = []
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
    if sound and "operating_point" in sound:
        rows.append(
            (
                "Sound",
                f"threshold {sound['operating_point']['frame_llr_threshold']:.2f} (1 false alarm per hour)",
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


def render_team(*, mode: str, counts: dict[str, int], repo: Path | None) -> str:
    """The research team's page."""
    results = models = ""
    summary = load_summary(repo)
    if summary is not None:
        results = (
            "<section aria-labelledby='res'><h2 id='res'>Confirmatory results (test data, Holm over 8 tests)</h2>"
            f"{_results_table(summary)}</section>"
        )
    if repo is not None:
        models = f"<section aria-labelledby='mod'><h2 id='mod'>Frozen models</h2>{_models(repo)}</section>"
    stats = "".join(
        f"<div><span class='soft'>{html.escape(k.capitalize())}</span><b>{v}</b></div>"
        for k, v in counts.items()
    )
    return (
        "<!doctype html><html lang='en'><head><meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width, initial-scale=1'>"
        f"<link rel='icon' href='{ICON}'>"
        f"<title>VIGILIA team</title><style>{TOKENS}{TEAM_CSS}</style></head><body>"
        "<header class='band'><div class='band-in'><span class='mark'>VIGILIA · TEAM</span>"
        f"<span>Server mode: {html.escape(mode)} (pilot: alerts are recorded, never delivered)</span></div></header>"
        f"<main>{results}<div class='cols'>{models}"
        f"<section aria-labelledby='act'><h2 id='act'>Server activity</h2><div class='stats'>{stats}</div></section></div>"
        "<p class='soft' style='margin-top:40px'><a href='/dashboard'>Public page</a></p></main></body></html>"
    )
