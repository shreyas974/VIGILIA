/**
 * Small SVG charts for a session, drawn from the engine's real decisions:
 * - evidenceChart: the concern estimate (log-odds) with its uncertainty band against the L1 and L2
 *   thresholds ("sound" tab), or the route expert's evidence per update ("route" tab);
 * - bandChart: the uncertainty band up to a moment, for "Why this check-in?".
 */

const W = 640;
const H = 250;
const PAD = { left: 44, right: 14, top: 14, bottom: 34 };

const logit = (p) => Math.log(p / (1 - p));

function scaleX(maxS) {
  return (s) => PAD.left + (s / maxS) * (W - PAD.left - PAD.right);
}

function scaleY(lo, hi) {
  return (v) => PAD.top + (1 - (Math.min(Math.max(v, lo), hi) - lo) / (hi - lo)) * (H - PAD.top - PAD.bottom);
}

function path(points) {
  return points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
}

function minuteAxis(x, maxS) {
  const step = maxS > 600 ? 240 : 120;
  const ticks = [];
  for (let s = 0; s <= maxS; s += step) {
    ticks.push(`<text x="${x(s).toFixed(1)}" y="${H - 10}" text-anchor="middle">${s / 60} min</text>`);
  }
  return ticks.join("");
}

/** The engine's concern (log-odds and band) or the route evidence over session time. */
export function evidenceChart(decisions, tab, config, lengthS) {
  const live = decisions.filter((d) => d.update.sessionEnd === null);
  const lastS = live.length ? live.at(-1).timeS : 0;
  const maxS = Math.max(480, Math.ceil(lastS / 120) * 120);
  const x = scaleX(maxS);
  if (tab === "route") {
    const y = scaleY(-4, 4);
    const points = live.filter((d) => d.update.experts.route?.available).map((d) => [x(d.timeS), y(d.update.experts.route.llr)]);
    const forecasts = live.filter((d) => d.update.experts.route?.available && d.update.experts.route.llr !== 0);
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Route evidence over the session: ${forecasts.length} route forecasts, all near zero means the walk stayed on the route">
      <line x1="${PAD.left}" x2="${W - PAD.right}" y1="${y(0)}" y2="${y(0)}" stroke="#8a847a" stroke-dasharray="4 4"/>
      <text x="${PAD.left - 8}" y="${y(0) + 4}" text-anchor="end">0</text>
      <text x="${PAD.left - 8}" y="${y(3) + 4}" text-anchor="end">+3</text>
      <text x="${PAD.left - 8}" y="${y(-3) + 4}" text-anchor="end">−3</text>
      ${forecasts.map((d) => `<circle cx="${x(d.timeS).toFixed(1)}" cy="${y(d.update.experts.route.llr).toFixed(1)}" r="5" fill="#a8502b" stroke="#fff" stroke-width="2"/>`).join("")}
      ${points.length > 1 ? `<path d="${path(points)}" fill="none" stroke="#a8502b" stroke-opacity="0.35" stroke-width="2"/>` : ""}
      ${minuteAxis(x, maxS)}
    </svg>`;
  }
  const lo = config.baseLogOdds - 1.5;
  const hi = Math.max(config.thresholds.l2 + 1.5, ...live.map((d) => logit(Math.min(d.pHigh, 0.999999)) + 0.5));
  const y = scaleY(lo, hi);
  const mid = live.map((d) => [x(d.timeS), y(d.logOdds)]);
  const upper = live.map((d) => [x(d.timeS), y(logit(Math.min(d.pHigh, 0.999999)))]);
  const lower = live.map((d) => [x(d.timeS), y(logit(Math.max(d.pLow, 1e-9)))]);
  const band = upper.length ? `${path(upper)} ${path([...lower].reverse()).replace("M", "L")} Z` : "";
  const level = (v, label) => `<line x1="${PAD.left}" x2="${W - PAD.right}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#8a847a" stroke-opacity="0.35"/><text x="${PAD.left - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${label}</text>`;
  const checks = live.filter((d) => d.actions.some((a) => a.kind === "send_check"));
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Concern estimate over the session with its uncertainty band; ${checks.length} check-ins so far">
    <defs><linearGradient id="bandfill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f6a52" stop-opacity="0.26"/><stop offset="1" stop-color="#2f6a52" stop-opacity="0.04"/></linearGradient></defs>
    ${level(lo + 0.6, "L0")}${level(config.thresholds.l1, "L1")}${level(config.thresholds.l2, "L2")}
    ${band ? `<path d="${band}" fill="url(#bandfill)"/>` : ""}
    ${mid.length > 1 ? `<path d="${path(mid)}" fill="none" stroke="#2f6a52" stroke-width="2.5" stroke-linejoin="round"/>` : ""}
    ${checks.map((d) => `<circle cx="${x(d.timeS).toFixed(1)}" cy="${y(d.logOdds).toFixed(1)}" r="6" fill="#fff" stroke="#2f6a52" stroke-width="2.5"/>`).join("")}
    ${mid.length ? `<circle class="now" cx="${mid.at(-1)[0].toFixed(1)}" cy="${mid.at(-1)[1].toFixed(1)}" r="7" fill="#2f6a52" fill-opacity="0.25"/><circle cx="${mid.at(-1)[0].toFixed(1)}" cy="${mid.at(-1)[1].toFixed(1)}" r="5" fill="#2f6a52" stroke="#fff" stroke-width="2"/>` : ""}
    ${minuteAxis(x, maxS)}
  </svg>`;
}

/** The uncertainty band up to `untilS`, with the moment marked. */
export function bandChart(decisions, untilS) {
  const shown = decisions.filter((d) => d.timeS <= untilS + 20 && d.update.sessionEnd === null);
  if (shown.length < 2) return "";
  const maxS = shown.at(-1).timeS;
  const x = scaleX(maxS);
  const ups = shown.map((d) => logit(Math.min(d.pHigh, 0.999999)));
  const lows = shown.map((d) => logit(Math.max(d.pLow, 1e-9)));
  const y = scaleY(Math.min(...lows) - 0.5, Math.max(...ups) + 0.5);
  const upper = shown.map((d, i) => [x(d.timeS), y(ups[i])]);
  const lower = shown.map((d, i) => [x(d.timeS), y(lows[i])]);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Uncertainty band of the concern estimate up to the check-in">
    <path d="${path(upper)} ${path([...lower].reverse()).replace("M", "L")} Z" fill="#2f6a52" fill-opacity="0.18"/>
    <path d="${path(shown.map((d) => [x(d.timeS), y(d.logOdds)]))}" fill="none" stroke="#2f6a52" stroke-width="2.5"/>
    <line x1="${x(untilS).toFixed(1)}" x2="${x(untilS).toFixed(1)}" y1="${PAD.top}" y2="${H - PAD.bottom}" stroke="#a8502b" stroke-width="2" stroke-dasharray="5 4"/>
    ${minuteAxis(x, maxS)}
  </svg>`;
}
