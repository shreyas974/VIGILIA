// Objective 1 annotation: an annotator opens one blinded journey file (research/study.js `blind`), marks when each
// sign began, and downloads the annotation. Everything stays in this browser; nothing is sent anywhere.

import { language, setLanguage, t } from "../i18n.js";
import { annotation, onsetAnnotation, readBlinded } from "../research/study.js";

const $ = (s) => document.querySelector(s);
const SVG = "http://www.w3.org/2000/svg";
const SIGNALS = [
  ["speed", "Speed (m/s)"],
  ["routeM", "Distance from the route (m)"],
  ["sound", "Sound model score"],
];
const MOVES = { still: "Standing", walking: "Walking", running: "Running" };
let journey = null, chosenT = null, onsets = [];

$("#language").value = language();
$("#language").addEventListener("change", (e) => setLanguage(e.target.value));

function el(name, attrs = {}, parent = null) {
  const made = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) made.setAttribute(k, v);
  parent?.append(made);
  return made;
}

function draw() {
  const rows = journey.rows, end = rows.at(-1).t || 1;
  const W = 720, left = 150, right = 12, panel = 70, gap = 18;
  const x = (s) => left + (s / end) * (W - left - right);
  const height = (SIGNALS.length + 1) * (panel + gap) + 24;
  const svg = el("svg", { viewBox: `0 0 ${W} ${height}`, role: "img", "aria-label": t("Signals over time") });
  const pick = (event) => {
    const box = svg.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * W;
    if (at < left) return;
    chosenT = Math.max(0, Math.min(end, Math.round(((at - left) / (W - left - right)) * end)));
    cursor.setAttribute("x1", x(chosenT));
    cursor.setAttribute("x2", x(chosenT));
    cursor.removeAttribute("visibility");
    $("#chosen").textContent = `${t("Chosen time")}: ${clock(chosenT)}`;
    $("#add").disabled = false;
  };
  svg.addEventListener("click", pick);
  // movement, as named bands
  const top0 = 4;
  el("text", { x: 0, y: top0 + panel / 2, class: "annot-label" }, svg).textContent = t("Movement");
  rows.forEach((r, i) => {
    const next = rows[i + 1]?.t ?? end, kind = r.movement in MOVES ? r.movement : "gap";
    el("rect", { x: x(r.t), y: top0 + 10, width: Math.max(0.5, x(next) - x(r.t)), height: panel - 20, class: `annot-move ${kind}` }, svg);
  });
  let at = left; // the legend: a swatch beside each name, so the colour is never the only clue
  for (const [kind, name] of [...Object.entries(MOVES), ["gap", "No reading"]]) {
    el("rect", { x: at, y: top0 + panel - 4, width: 10, height: 10, class: `annot-move ${kind}` }, svg);
    const label = el("text", { x: at + 14, y: top0 + panel + 5, class: "annot-axis" }, svg);
    label.textContent = t(name);
    at += 24 + 7 * label.textContent.length;
  }
  SIGNALS.forEach(([key, name], n) => {
    const top = (n + 1) * (panel + gap) + 4;
    const values = rows.map((r) => r[key]).filter(Number.isFinite);
    const lo = Math.min(0, ...values), hi = Math.max(lo + 1e-9, ...values);
    const y = (v) => top + panel - ((v - lo) / (hi - lo)) * panel;
    el("text", { x: 0, y: top + panel / 2, class: "annot-label" }, svg).textContent = t(name);
    el("text", { x: left - 6, y: top + 8, class: "annot-axis end" }, svg).textContent = values.length ? hi.toFixed(1) : "";
    el("text", { x: left - 6, y: top + panel, class: "annot-axis end" }, svg).textContent = values.length ? lo.toFixed(1) : "";
    el("line", { x1: left, x2: W - right, y1: top + panel, y2: top + panel, class: "annot-base" }, svg);
    let path = "";
    rows.forEach((r, i) => {
      const v = r[key];
      if (!Number.isFinite(v)) {
        const next = rows[i + 1]?.t ?? end;
        el("rect", { x: x(r.t), y: top, width: Math.max(0.5, x(next) - x(r.t)), height: panel, class: "annot-gap" }, svg);
        path += " ";
        return;
      }
      path += `${path.endsWith(" ") || !path ? "M" : "L"}${x(r.t).toFixed(1)},${y(v).toFixed(1)}`;
    });
    el("path", { d: path.replace(/ +/g, " ").trim(), class: "annot-line" }, svg);
  });
  el("text", { x: left, y: height - 4, class: "annot-axis" }, svg).textContent = "0:00";
  el("text", { x: W - right, y: height - 4, class: "annot-axis end" }, svg).textContent = clock(end);
  const marks = el("g", {}, svg);
  const cursor = el("line", { x1: 0, x2: 0, y1: 0, y2: height - 16, class: "annot-cursor", visibility: "hidden" }, svg);
  $("#chart").replaceChildren(svg);
  return { marks, x, height };
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
let chart = null;

function list() {
  $("#onsets").replaceChildren(...onsets.map((o, i) => {
    const li = document.createElement("li");
    li.textContent = `${clock(o.t)} · ${t($(`#kind option[value="${o.kind}"]`).textContent)} `;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "link";
    remove.textContent = t("Remove");
    remove.addEventListener("click", () => {
      onsets.splice(i, 1);
      list();
    });
    li.append(remove);
    return li;
  }));
  chart.marks.replaceChildren(...onsets.map((o) => el("line", { x1: chart.x(o.t), x2: chart.x(o.t), y1: 0, y2: chart.height - 16, class: "annot-onset" })));
  $("#none").disabled = onsets.length > 0;
  if (onsets.length) $("#none").checked = false;
  ready();
}

function ready() {
  const code = /^a-[a-z0-9]{2,12}$/.test($("#annotator").value.trim());
  const want = document.querySelector('input[name="want"]:checked');
  $("#download").disabled = !(journey && code && want && (onsets.length || $("#none").checked));
}

$("#file").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const { journey: found, error } = readBlinded(await file.text());
  $("#chart-panel").hidden = !found;
  $("#plan").hidden = !found;
  if (error) {
    journey = null;
    $("#file-status").textContent = t(error);
    ready();
    return;
  }
  journey = found;
  onsets = [];
  chosenT = null;
  $("#file-status").textContent = `${t("Opened")}: ${journey.rows.length} ${t("rows")}, ${clock(journey.rows.at(-1).t)}`;
  const plan = journey.plan ?? {};
  $("#plan").replaceChildren(...[
    ["Kind of journey", plan.kind === "rehearsal" ? "A rehearsal, planned before the journey" : "An ordinary journey"],
    ...(plan.kind === "rehearsal" ? [["Planned rehearsal", plan.rehearsal ?? "—"], ["About minute", String(plan.atMinute ?? "—")]] : []),
  ].flatMap(([k, v]) => {
    const dt = document.createElement("dt"), dd = document.createElement("dd");
    dt.textContent = t(k);
    dd.textContent = t(v);
    return [dt, dd];
  }));
  chart = draw();
  list();
});

$("#add").addEventListener("click", () => {
  if (chosenT === null) return;
  onsets.push({ t: chosenT, kind: $("#kind").value });
  onsets.sort((a, b) => a.t - b.t);
  list();
});
$("#none").addEventListener("change", ready);
for (const choice of document.querySelectorAll('input[name="want"]')) choice.addEventListener("change", ready);
$("#annotator").addEventListener("input", ready);

$("#download").addEventListener("click", () => {
  try {
    const made = onsetAnnotation({
      session: journey.session, annotator: $("#annotator").value.trim(), onsets, durationS: journey.rows.at(-1).t, note: $("#note").value,
    });
    // Objective 2: what should have happened, judged blind (study.js annotation); kept in the same file.
    const minute = Number($("#want-minute").value);
    const decision = annotation({
      session: made.session, annotator: made.annotator, label: document.querySelector('input[name="want"]:checked').value,
      fromS: $("#want-minute").value === "" ? null : minute * 60, reason: $("#want-reason").value,
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify({ ...made, decision, madeAt: new Date().toISOString() }, null, 1)], { type: "application/json" }));
    link.download = `onsets-${made.session}-${made.annotator}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    $("#download-status").textContent = t("Downloaded. Hand the file to the study lead.");
  } catch (error) {
    $("#download-status").textContent = t(error.message);
  }
});
