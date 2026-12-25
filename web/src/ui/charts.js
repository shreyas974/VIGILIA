/**
 * Small SVG charts for a session, drawn from the engine's real decisions:
 * - evidenceChart: the concern estimate (log-odds) with its uncertainty band against the L1 and L2
 *   thresholds ("sound" tab), or the route expert's evidence per update ("route" tab);
 * - bandChart: the uncertainty band up to a moment, for "Why this check-in?".
 *
 * One unit of a drawing is one pixel of the box it goes in, so its words are as easy to read on a
 * phone as on a desktop. Its colours follow the page's theme (`.chart` in layout.css).
 */

const PAD = { left: 40, right: 28, top: 14, bottom: 34 };

const logit = (p) => Math.log(p / (1 - p));

/** The width to draw for a box this wide (a box that is not on screen has none yet). */
const fit = (box) => Math.round(Math.min(1200, Math.max(260, box || 640)));
/** The main chart is taller where it has room; the band chart is a small companion to it. */
const mainHeight = (width) => Math.round(Math.min(360, Math.max(250, width * 0.62)));
const BAND_HEIGHT = 200;

function scaleX(maxS, width) {
  return (s) => PAD.left + (s / maxS) * (width - PAD.left - PAD.right);
}

function scaleY(lo, hi, height) {
  return (v) => PAD.top + (1 - (Math.min(Math.max(v, lo), hi) - lo) / (hi - lo)) * (height - PAD.top - PAD.bottom);
}

function path(points) {
  return points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
}

const MARK_ROOM = 72; // pixels a "120 min" and the gap after it need

/** The minutes to mark on an axis: round ones, and never so many that the words touch. */
export function minuteMarks(maxS, width) {
  const most = Math.max(1, Math.floor((width - PAD.left - PAD.right) / MARK_ROOM));
  const step = [1, 2, 5, 10, 15, 30, 60].find((m) => maxS / 60 / m <= most) ?? Math.ceil(maxS / 60 / most);
  const marks = [];
  for (let m = 0; m * 60 <= maxS; m += step) marks.push(m);
  return marks;
}

const minuteAxis = (x, maxS, width, height) =>
  minuteMarks(maxS, width).map((m) => `<text x="${x(m * 60).toFixed(1)}" y="${height - 10}" text-anchor="middle">${m} min</text>`).join("");

/** The engine's concern (log-odds and band) or the route evidence over session time. */
export function evidenceChart(decisions, tab, config, box) {
  const W = fit(box);
  const H = mainHeight(W);
  const live = decisions.filter((d) => d.update.sessionEnd === null);
  const lastS = live.length ? live.at(-1).timeS : 0;
  const maxS = Math.max(480, Math.ceil(lastS / 120) * 120);
  const x = scaleX(maxS, W);
  if (tab === "route") {
    const y = scaleY(-4, 4, H);
    const points = live.filter((d) => d.update.experts.route?.available).map((d) => [x(d.timeS), y(d.update.experts.route.llr)]);
    const forecasts = live.filter((d) => d.update.experts.route?.available && d.update.experts.route.llr !== 0);
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Route evidence over the session: ${forecasts.length} route forecasts, all near zero means the walk stayed on the route">
      <line class="rule dashed" x1="${PAD.left}" x2="${W - PAD.right}" y1="${y(0)}" y2="${y(0)}"/>
      <text x="${PAD.left - 8}" y="${y(0) + 4}" text-anchor="end">0</text>
      <text x="${PAD.left - 8}" y="${y(3) + 4}" text-anchor="end">+3</text>
      <text x="${PAD.left - 8}" y="${y(-3) + 4}" text-anchor="end">−3</text>
      ${points.length > 1 ? `<path class="line route" d="${path(points)}"/>` : ""}
      ${forecasts.map((d) => `<circle class="dot route" cx="${x(d.timeS).toFixed(1)}" cy="${y(d.update.experts.route.llr).toFixed(1)}" r="5"/>`).join("")}
      ${minuteAxis(x, maxS, W, H)}
    </svg>`;
  }
  const lo = config.baseLogOdds - 1.5;
  const hi = Math.max(config.thresholds.l2 + 1.5, ...live.map((d) => logit(Math.min(d.pHigh, 0.999999)) + 0.5));
  const y = scaleY(lo, hi, H);
  const mid = live.map((d) => [x(d.timeS), y(d.logOdds)]);
  const upper = live.map((d) => [x(d.timeS), y(logit(Math.min(d.pHigh, 0.999999)))]);
  const lower = live.map((d) => [x(d.timeS), y(logit(Math.max(d.pLow, 1e-9)))]);
  const band = upper.length ? `${path(upper)} ${path([...lower].reverse()).replace("M", "L")} Z` : "";
  const level = (v, label) => `<line class="rule" x1="${PAD.left}" x2="${W - PAD.right}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${PAD.left - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${label}</text>`;
  const checks = live.filter((d) => d.actions.some((a) => a.kind === "send_check"));
  const now = mid.at(-1)?.map((v) => v.toFixed(1));
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Concern estimate over the session with its uncertainty band; ${checks.length} check-in${checks.length === 1 ? "" : "s"} so far">
    ${level(lo + 0.6, "L0")}${level(config.thresholds.l1, "L1")}${level(config.thresholds.l2, "L2")}
    ${band ? `<path class="band" d="${band}"/>` : ""}
    ${mid.length > 1 ? `<path class="line" d="${path(mid)}"/>` : ""}
    ${checks.map((d) => `<circle class="ask" cx="${x(d.timeS).toFixed(1)}" cy="${y(d.logOdds).toFixed(1)}" r="6"/>`).join("")}
    ${now ? `<circle class="now" cx="${now[0]}" cy="${now[1]}" r="7"/><circle class="dot" cx="${now[0]}" cy="${now[1]}" r="5"/>` : ""}
    ${minuteAxis(x, maxS, W, H)}
  </svg>`;
}

/** The uncertainty band up to `untilS`, with that moment marked and named by its time (`when`). */
export function bandChart(decisions, untilS, box, when = "") {
  const shown = decisions.filter((d) => d.timeS <= untilS + 20 && d.update.sessionEnd === null);
  if (shown.length < 2) return "";
  const W = fit(box);
  const H = BAND_HEIGHT;
  const maxS = shown.at(-1).timeS;
  const x = scaleX(maxS, W);
  const ups = shown.map((d) => logit(Math.min(d.pHigh, 0.999999)));
  const lows = shown.map((d) => logit(Math.max(d.pLow, 1e-9)));
  const y = scaleY(Math.min(...lows) - 0.5, Math.max(...ups) + 0.5, H);
  const upper = shown.map((d, i) => [x(d.timeS), y(ups[i])]);
  const lower = shown.map((d, i) => [x(d.timeS), y(lows[i])]);
  const at = x(untilS);
  const roomRight = W - PAD.right - at > 60;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Uncertainty band of the concern estimate up to the check-in">
    <path class="band" d="${path(upper)} ${path([...lower].reverse()).replace("M", "L")} Z"/>
    <path class="line" d="${path(shown.map((d) => [x(d.timeS), y(d.logOdds)]))}"/>
    <line class="mark" x1="${at.toFixed(1)}" x2="${at.toFixed(1)}" y1="${PAD.top}" y2="${H - PAD.bottom}"/>
    ${when ? `<text class="when" x="${(at + (roomRight ? 8 : -8)).toFixed(1)}" y="${PAD.top + 10}" text-anchor="${roomRight ? "start" : "end"}">${when}</text>` : ""}
    ${minuteAxis(x, maxS, W, H)}
  </svg>`;
}
