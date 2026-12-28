// Insights: the numbers of the last journey on this device, and the measured quality of every model.

import { nothingYet } from "../ui/pets.js";
import { appShell } from "../ui/shell.js";
import { LEVELS, lastJourney, percent } from "../ui/journey.js";
import { insightHtml } from "../ui/insight.js";
import { modelTable } from "../model-report.js";

await appShell("insights");
const $ = (s) => document.querySelector(s);
const rules = await fetch("/models/concern_rules_v2.json", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

const SIGNS = { sound: "Distress-like sound", running: "Running", sudden: "Stopped suddenly after running", stop: "Standing still for long", vehicle: "Moving as fast as a vehicle", route: "Away from the route" };
const FORECAST = { stop: "coming to a standstill", stay: "still standing", leave: "leaving the usual route" };
const share = (rows, has) => `${Math.round((100 * rows.filter(has).length) / rows.length)}% of the time`;

function draw() {
  const last = lastJourney.read();
  $("#last").hidden = $("#forget").hidden = !last;
  $("#no-journey").hidden = Boolean(last);
  $("#last-sub").hidden = !last;
  if (!last) {
    $("#no-journey").innerHTML = nothingYet("No journey has been recorded on this device yet. Finish one, and its signals appear here.", '<a class="btn primary lg" href="/session">Get ready to walk</a>');
    return;
  }
  const { trace } = last;
  $("#last-sub").textContent = `${new Date(last.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}, ${last.minutes} min. Kept on this device only, without any position.`;
  $("#signals").innerHTML = insightHtml(trace, { soundLimit: rules?.sound.llr ?? null });

  const seen = new Map();
  for (const row of trace) for (const sign of row.signs) seen.set(sign, (seen.get(sign) ?? 0) + 5);
  const highest = ["insufficient", "routine", "monitor", "check"].findLast((state) => trace.some((r) => r.state === state));
  $("#evidence").innerHTML = [`<li><b>Highest level:</b> ${LEVELS[highest][0]}</li>`, ...(seen.size
    ? [...seen].map(([sign, s]) => `<li>${SIGNS[sign]}: a sign for ${s < 90 ? `${s} s` : `${Math.round(s / 60)} min`}</li>`)
    : ["<li>No unusual sign was noticed.</li>"])].join("");

  const next = trace.filter((r) => r.next?.p.some((p) => p !== null)), latest = next.at(-1);
  $("#forecast").innerHTML = latest
    ? `<p class="small">The last forecast of the journey, for ${FORECAST[latest.next.task]}:</p><dl class="facts-list">${[10, 30, 60].map((h, i) => `<div><dt>Within ${h} s</dt><dd class="num">${latest.next.p[i] === null ? "Not validated" : percent(latest.next.p[i])}</dd></div>`).join("")}</dl><p class="tiny muted">A forecast of movement, not of danger.</p>`
    : '<p class="small muted">Data unavailable: the forecast needs one minute of steady positions.</p>';
  $("#quality").innerHTML = [
    ["Sound", share(trace, (r) => r.sound !== null)], ["Movement", share(trace, (r) => r.body !== null)], ["Location", share(trace, (r) => r.speed !== null)],
    ["All three together", share(trace, (r) => r.reliability === "good")],
  ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
}
draw();
$("#forget").onclick = () => {
  lastJourney.clear();
  draw();
};

$("#models").innerHTML = modelTable();
