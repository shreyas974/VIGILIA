/**
 * What VIGILIA notices and what it thinks of the next minutes, in words and in one small chart.
 * Everything here is drawn from the early forecast's own numbers (../forecast): nothing is staged.
 */

const SHOWN = 0.3; // a share below this is not worth a word
const VEHICLE = 4.5; // metres per second
const STANDING = 0.35;
const JOGGING = 2.2;

/** "About as usual", or how many times as likely as on a quiet walk. */
export function timesWords(score) {
  const n = Math.exp(score);
  if (n < 1.5) return "About as usual";
  return `${n < 10 ? n.toFixed(1).replace(/\.0$/, "") : Math.round(n)} times a quiet walk`;
}

/**
 * The five signals: what each notices now and how much it adds. `share` runs from 0 to 1, where 1
 * would be enough to ask by itself.
 */
export function signalRows(ahead, { location = true, route = false, routeM = null, rain = false, micOff = false } = {}) {
  const share = (value) => (ahead?.threshold ? Math.min(Math.max(value / ahead.threshold, 0), 1) : 0);
  const has = (name) => Boolean(ahead?.available.includes(name));
  const s = ahead?.shares ?? {};
  const pace = ahead?.speed;
  return [
    {
      id: "sound", icon: "mic", name: "Sound", on: Boolean(ahead) && !micOff,
      text: !ahead || micOff ? "The microphone is off" : s.sound > SHOWN ? "A sound that can mean distress" : "Ordinary sounds",
      share: share(s.sound ?? 0),
    },
    {
      id: "movement", icon: "walk", name: "Movement", on: has("movement"),
      text: !has("movement") ? "No motion sensor here" : s.hurry > SHOWN ? "Running" : { still: "Standing or sitting", walking: "Walking", running: "Running" }[ahead.body],
      share: share(s.hurry ?? 0),
    },
    {
      id: "location", icon: "pin", name: "Pace and stops", on: has("location"),
      text: !location ? "Location is off"
        : !has("location") ? "Waiting for your position"
          : ahead.inputs.stop ? "Standing still for over a minute"
            : pace < STANDING ? "Standing still"
              : pace > VEHICLE ? "Moving as fast as a vehicle"
                : `${pace > JOGGING ? "Running" : "Walking"} pace, ${pace.toFixed(1)} m/s`,
      share: share((s.stop ?? 0) + (s.vehicle ?? 0)),
    },
    {
      id: "route", icon: "route", name: "Route", on: has("route"),
      text: !route ? "No usual route chosen"
        : !has("route") ? "Waiting for your position"
          : s.route > SHOWN ? "Moving away from your usual route"
            : Number.isFinite(routeM) ? `${Math.round(routeM)} m from your usual route` : "On your usual route",
      share: share(s.route ?? 0),
    },
    {
      id: "surroundings", icon: ahead?.dark ? "moon" : "sun", name: "Surroundings", on: Boolean(ahead),
      text: `${ahead?.dark ? "Dark outside" : "Daylight"}${rain ? ", rain" : ""}`,
      share: share(s.dark ?? 0),
    },
  ];
}

/**
 * The rows as a list. `icon` is the app's own icon function; the words are the app's own. Rows that
 * are already there are changed in place, so a bar glides and nothing is read out twice.
 */
export function drawSignals(list, rows, icon) {
  if (list.children.length !== rows.length) {
    list.innerHTML = rows.map((r) => `<li class="signal" data-signal="${r.id}"><span class="signal-icon"></span>
      <span class="signal-name">${r.name}</span><span class="signal-text"></span>
      <span class="signal-bar" aria-hidden="true"><i></i></span></li>`).join("");
  }
  rows.forEach((r, i) => {
    const li = list.children[i];
    const [picture, , text, bar] = li.children;
    li.classList.toggle("off", !r.on);
    if (picture.dataset.name !== r.icon) {
      picture.dataset.name = r.icon;
      picture.innerHTML = icon(r.icon);
    }
    if (text.dataset.text !== r.text) text.dataset.text = text.textContent = r.text;
    bar.firstChild.style.setProperty("--share", r.share.toFixed(3));
  });
}

const CAUSES = {
  sound: "A sound that can mean distress",
  hurry: "You are running",
  stop: "You have been standing still for a while",
  vehicle: "You are moving as fast as a vehicle",
  route: "You are moving away from your usual route",
};

/** What made VIGILIA ask, the strongest sign first. */
export function causes(decision) {
  const shares = decision.ahead?.ask ? decision.ahead.shares : Object.fromEntries(decision.contributions);
  return Object.keys(CAUSES).filter((sign) => shares[sign] > SHOWN).sort((a, b) => shares[b] - shares[a]).slice(0, 3).map((sign) => CAUSES[sign]);
}

const PAD = { left: 40, right: 16, top: 16, bottom: 34 };
const BACK_S = 600;
const AHEAD_S = 600;
const TICKS = [1, 3, 10, 30, 100];

const path = (points) => points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");

/**
 * The last ten minutes and the next ten. Left of "now": the five-minute forecast at every update.
 * Right of it: the forecast for the next one, five and ten minutes, with its band. The dashed line is
 * where VIGILIA asks. The scale is "times as likely as on a quiet walk".
 */
export function aheadChart(decisions, horizonsS, box) {
  const seen = decisions.filter((d) => d.ahead);
  if (!seen.length) return "";
  const W = Math.round(Math.min(1200, Math.max(260, box || 640)));
  const H = Math.round(Math.min(300, Math.max(210, W * 0.5)));
  const now = seen.at(-1);
  const { ahead } = now;
  const past = seen.filter((d) => d.timeS >= now.timeS - BACK_S);
  const top = Math.max(Math.log(30), ahead.threshold + 0.7, ...past.map((d) => d.ahead.scores[1] + 0.4), ...ahead.scores.map((s, h) => s + ahead.halfWidth[h] + 0.2));
  const bottom = -0.8;
  const x = (s) => PAD.left + ((s + BACK_S) / (BACK_S + AHEAD_S)) * (W - PAD.left - PAD.right);
  const y = (v) => PAD.top + (1 - (Math.min(Math.max(v, bottom), top) - bottom) / (top - bottom)) * (H - PAD.top - PAD.bottom);
  const line = past.map((d) => [x(d.timeS - now.timeS), y(d.ahead.scores[1])]);
  const start = [x(0), y(ahead.scores[1])];
  const mid = [start, ...horizonsS.map((h, i) => [x(h), y(ahead.scores[i])])];
  const upper = [start, ...horizonsS.map((h, i) => [x(h), y(ahead.scores[i] + ahead.halfWidth[i])])];
  const lower = [start, ...horizonsS.map((h, i) => [x(h), y(ahead.scores[i] - ahead.halfWidth[i])])];
  const asked = past.filter((d) => d.actions.some((a) => a.kind === "send_check"));
  const ticks = TICKS.filter((n) => Math.log(n) < top);
  const label = `The next ten minutes: ${timesWords(ahead.scores[1]).toLowerCase()} within five minutes. VIGILIA asks at ${Math.round(Math.exp(ahead.threshold))} times.`;
  return `<svg class="chart ahead" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">
    ${ticks.map((n) => `<line class="rule faint" x1="${PAD.left}" x2="${W - PAD.right}" y1="${y(Math.log(n)).toFixed(1)}" y2="${y(Math.log(n)).toFixed(1)}"/><text x="${PAD.left - 8}" y="${(y(Math.log(n)) + 4).toFixed(1)}" text-anchor="end">${n}×</text>`).join("")}
    <line class="rule dashed" x1="${PAD.left}" x2="${W - PAD.right}" y1="${y(ahead.threshold).toFixed(1)}" y2="${y(ahead.threshold).toFixed(1)}"/>
    <text class="when" x="${PAD.left + 6}" y="${(y(ahead.threshold) - 6).toFixed(1)}">VIGILIA asks</text>
    <path class="band" d="${path(upper)} ${path([...lower].reverse()).replace("M", "L")} Z"/>
    ${line.length > 1 ? `<path class="line" d="${path(line)}"/>` : ""}
    <path class="line next" d="${path(mid)}"/>
    <line class="rule" x1="${x(0).toFixed(1)}" x2="${x(0).toFixed(1)}" y1="${PAD.top}" y2="${H - PAD.bottom}"/>
    ${asked.map((d) => `<circle class="ask" cx="${x(d.timeS - now.timeS).toFixed(1)}" cy="${y(d.ahead.scores[1]).toFixed(1)}" r="6"/>`).join("")}
    ${mid.slice(1).map(([a, b]) => `<circle class="dot" cx="${a.toFixed(1)}" cy="${b.toFixed(1)}" r="4"/>`).join("")}
    ${[[-600, "10 min ago", "start"], [0, "now", "middle"], [600, "+10 min", "end"]].map(([s, words, anchor]) => `<text x="${x(s).toFixed(1)}" y="${H - 10}" text-anchor="${anchor}">${words}</text>`).join("")}
  </svg>`;
}

/** The five steps, with the one VIGILIA is on. */
export const STEPS = Object.freeze([
  ["L0", "Watching", "Nothing needs you"],
  ["L1", "Asking you", "Are you okay?"],
  ["L2", "Contacts", "Recorded. Sent only if you ask"],
  ["L3", "Your place", "Shared only if you agree"],
  ["L4", "112", "Only you can call"],
]);
export const stepList = (level) => STEPS.map(([tag, name, text], i) => `<li${i === level ? ' aria-current="step"' : ""} class="${i < level ? "passed" : ""}"><span class="tag${i === level && i >= 2 ? ` l${i}` : ""}">${tag}</span><b>${name}</b><span>${text}</span></li>`).join("");
