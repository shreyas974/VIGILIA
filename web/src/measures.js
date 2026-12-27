/**
 * What the two objectives should be measured by, and what is known: a value from a recorded result, with its
 * source, or "Not measured" and why. A missing result is never replaced by an estimate. Tests compare the
 * values with docs/models and docs/results, and SCRIPTED with a fresh run of the made-up journeys.
 */

const NO_INCIDENTS = "No recordings of real incidents with time and place exist for Bengaluru.";
const NO_PEOPLE = "No people have used VIGILIA on real journeys yet. That needs an ethics review first.";
const row = (name, value, why, part = null) => Object.freeze({ name, value, why, part });

/** `value` null: not measured for the objective itself. `part`: a measured piece of it, which is not the same. */
export const MEASURES = Object.freeze([
  {
    title: "Objective 1: forecast",
    rows: [
      row("Precision", null, NO_INCIDENTS, "Coming to a standstill within 10, 30 and 60 s: average precision 0.369, 0.452 and 0.530 (25 people, GPS from Beijing, exploratory)."),
      row("Recall", null, NO_INCIDENTS),
      row("F1", null, NO_INCIDENTS, "Telling standing, walking and running apart: 0.989 (20 people, phone recordings)."),
      row("Forecast lead time", null, "The test of warnings before falls (H6) could not run: access to the data was not granted."),
      row("Brier score", null, NO_INCIDENTS, "Recognising distress sounds: 0.040 (10,231 test clips). Standstill forecasts: 15% to 20% better than always saying the usual rate."),
      row("Calibration error", null, NO_INCIDENTS, "Recognising distress sounds: 0.010. Short movement forecasts shown on the journey page: at most 0.044."),
      row("Robustness to missing sensors", null, "The effect on real journeys is unknown.", "Software tests only: a lost sensor gives the trend “unknown” and lower confidence, and never raises concern."),
    ],
  },
  {
    title: "Objective 2: decision",
    rows: [
      row("False alarms per user-day (3 hours of journeys)", null, NO_PEOPLE, "Harmless city sound taken for distress: 1.09 an hour on recordings. One such sound alone no longer leads to a question."),
      row("Intervention latency", null, "Nobody knows when help was needed in a real case, so a delay cannot be measured. No reply times of real people exist either."),
      row("Missed interventions", null, NO_INCIDENTS),
      row("Unnecessary escalations", null, NO_PEOPLE),
      row("Interruptions", null, NO_PEOPLE),
      row("Decision accuracy", null, "There are no real journeys with a known right decision. The test against fixed rules (H7) was not run."),
      row("Human-confirmation compliance", null, NO_PEOPLE, "Software tests only: nothing was sent without a press or a countdown that had been switched on, and 112 was never called."),
    ],
  },
]);

/**
 * The made-up journeys of test/scripted.js under the old fixed 60 second rule and the new rules:
 * [questions, seconds until help is offered or null, requests sent without a press]. They check the software only.
 */
export const SCRIPTED = Object.freeze([
  ["Normal walk", [0, null, 0], [0, null, 0]],
  ["Unlit street", [0, null, 0], [0, null, 0]],
  ["Street with unknown lighting", [0, null, 0], [0, null, 0]],
  ["Route change alone", [1, 60, 0], [2, 120, 0]],
  ["Running for a bus, with that answer", [2, null, 0], [1, null, 0]],
  ["Film scream heard once", [1, null, 0], [0, null, 0]],
  ["Phone in a bag, no answer, no signs", [0, null, 0], [0, null, 0]],
  ["Brief signs, then none, and no answer", [1, 60, 0], [2, null, 0]],
  ["Running, distress sound, sudden stop, no answer", [1, null, 0], [1, 30, 0]],
  ["The same with the countdown switched on", [1, null, 0], [1, 30, 1]],
  ["Microphone lost", [0, null, 0], [0, null, 0]],
  ["Offline when asking for help", [0, null, 0], [0, null, 0]],
  ["Countdown cancelled", [1, null, 0], [1, 30, 0]],
  ["Someone is following me", [1, null, 0], [1, 10, 0]],
]);

const times = (n) => (n === 0 ? "No question" : n === 1 ? "1 question" : `${n} questions`);
const outcome = ([questions, offeredS, sent]) => [times(questions), offeredS === null ? null : `help offered after ${offeredS} s`, sent ? "sent after the countdown" : null].filter(Boolean).map((part) => `<span>${part}</span>`).join(", ");
const cell = (label, inside) => `<td><span class="cell-label">${label}</span><span>${inside}</span></td>`;

export const measuresTable = ({ rows }) => `<thead><tr><th>Measure</th><th>Value</th><th>Source, or why not</th></tr></thead><tbody>${rows
  .map((r) => `<tr><td>${r.name}</td><td><span class="status ${r.value === null ? "neutral" : "ok"}">${r.value ?? "Not measured"}</span></td>${cell("Source, or why not", `<span>${r.why}</span>${r.part ? `<br><span class="small muted">Measured for a part of it:</span> <span class="small muted">${r.part}</span>` : ""}`)}</tr>`)
  .join("")}</tbody>`;

export const scriptedTable = () => `<thead><tr><th>Made-up journey</th><th>Old fixed 60 s rule</th><th>New rules</th></tr></thead><tbody>${SCRIPTED
  .map(([name, old, now]) => `<tr><td>${name}</td>${cell("Old fixed 60 s rule", outcome(old))}${cell("New rules", outcome(now))}</tr>`)
  .join("")}</tbody>`;
