/**
 * The signals of one journey over time, drawn from the numbers the journey itself recorded every five
 * seconds (`traceRow` in journey.js). Where a sensor gave nothing, the line has a gap: a missing value is
 * never drawn as zero.
 */

import { LEVELS, STEP_TEXT } from "./journey.js";

const W = 720, LEFT = 64, RIGHT = 8;
const STEP_S = 5;

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

function axis(lastS, height) {
  const every = [60, 120, 300, 600, 900, 1800, 3600].find((s) => lastS / s <= 6) ?? 3600, marks = [];
  for (let s = 0; s <= lastS; s += every) marks.push(s);
  return marks.map((s) => `<text x="${x(s, lastS).toFixed(1)}" y="${height - 2}"${s ? ' text-anchor="middle"' : ""}>${clock(s)}</text>`).join("");
}
const x = (s, lastS) => LEFT + (s / lastS) * (W - LEFT - RIGHT);

/** Coloured blocks for a value that has a name: `name(row)` gives the class of each row. */
function strip(rows, lastS, y, height, name) {
  const parts = [];
  for (const row of rows) {
    const cls = name(row), last = parts.at(-1);
    if (last?.cls === cls && row.t - last.to <= STEP_S * 1.5) last.to = row.t;
    else parts.push({ cls, from: row.t, to: row.t });
  }
  return parts.map((p) => `<rect class="${p.cls}" x="${x(p.from, lastS).toFixed(1)}" y="${y}" width="${Math.max(1.5, x(Math.min(lastS, p.to + STEP_S), lastS) - x(p.from, lastS)).toFixed(1)}" height="${height}"/>`).join("");
}

/** A line over time, broken where there is no value. */
export function linePath(rows, value, lastS, top, bottom, max) {
  let path = "", pen = false;
  for (const row of rows) {
    const v = value(row);
    if (v === null || v === undefined) {
      pen = false;
      continue;
    }
    path += `${pen ? "L" : "M"}${x(row.t, lastS).toFixed(1)} ${(bottom - (Math.min(v, max) / max) * (bottom - top)).toFixed(1)}`;
    pen = true;
  }
  return path;
}

function lineChart(rows, lastS, { title, note, value, unit, limit = null, floor }) {
  const known = rows.map(value).filter((v) => v !== null && v !== undefined);
  if (!known.length) return `<figure><figcaption><b>${title}</b><span>Data unavailable in this journey</span></figcaption></figure>`;
  const max = Math.max(floor, limit ?? 0, ...known) * 1.1, H = 120, top = 8, bottom = 96;
  const y = (v) => bottom - (v / max) * (bottom - top);
  return `<figure><figcaption><b>${title}</b><span>${note}</span></figcaption>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}">
      <line class="axis" x1="${LEFT}" x2="${W - RIGHT}" y1="${bottom}" y2="${bottom}"/>
      <text x="0" y="${bottom}">0</text><text x="0" y="${top + 10}">${max < 10 ? max.toFixed(1) : Math.round(max)}${unit}</text>
      ${limit === null ? "" : `<line class="limit" x1="${LEFT}" x2="${W - RIGHT}" y1="${y(limit).toFixed(1)}" y2="${y(limit).toFixed(1)}"/>`}
      <path class="plot" d="${linePath(rows, value, lastS, top, bottom, max)}"/>${axis(lastS, H)}
    </svg></figure>`;
}

/** @param trace rows from `traceRow`; `soundLimit` the score from which a sound counts as a sign */
export function insightHtml(trace, { soundLimit = null } = {}) {
  if (trace.length < 2) return '<p class="small muted">Not enough readings yet.</p>';
  const lastS = Math.max(STEP_S, trace.at(-1).t);
  const names = ["insufficient", "routine", "monitor", "check"];
  const availability = [["Sound", (r) => r.sound !== null], ["Movement", (r) => r.body !== null], ["Location", (r) => r.speed !== null]];
  return `<div class="trace">
    <figure><figcaption><b>Concern level</b><span>One block for every update</span></figcaption>
      <svg viewBox="0 0 ${W} 44" role="img" aria-label="Concern level over the journey">${strip(trace, lastS, 0, 24, (r) => r.state)}${axis(lastS, 44)}</svg>
      <p class="legend">${names.map((n) => `<span><i class="${n}"></i>${LEVELS[n][0]}</span>`).join("")}</p></figure>
    ${trace.some((r) => Number.isInteger(r.level)) ? `<figure><figcaption><b>What VIGILIA did</b><span>The five levels, 0 to 4</span></figcaption>
      <svg viewBox="0 0 ${W} 44" role="img" aria-label="Decision level over the journey">${strip(trace, lastS, 0, 24, (r) => `step-${r.level}`)}${axis(lastS, 44)}</svg>
      <p class="legend">${STEP_TEXT.map(([name], i) => `<span><i class="step-${i}"></i>${name}</span>`).join("")}</p></figure>` : ""}
    ${lineChart(trace, lastS, { title: "Sound evidence", note: soundLimit === null ? "Score of the sound model" : "Above the dashed line it counts as a sign", value: (r) => (r.sound === null ? null : Math.max(0, r.sound)), unit: "", limit: soundLimit, floor: 2 })}
    ${lineChart(trace, lastS, { title: "Speed", note: "From your location", value: (r) => (r.speed === null ? null : r.speed * 3.6), unit: " km/h", floor: 8 })}
    ${lineChart(trace, lastS, { title: "Distance from route", note: "Only when a route was chosen", value: (r) => r.metres, unit: " m", floor: 60 })}
    <figure><figcaption><b>Sensors reporting</b><span>Gaps are times without readings</span></figcaption>
      <svg viewBox="0 0 ${W} 92" role="img" aria-label="Times each sensor was reporting">${availability
        .map(([name, has], i) => `<text x="0" y="${i * 24 + 13}">${name}</text>${strip(trace, lastS, i * 24 + 2, 14, (r) => (has(r) ? "has" : "lacks"))}`)
        .join("")}${axis(lastS, 92)}</svg></figure>
  </div>`;
}
