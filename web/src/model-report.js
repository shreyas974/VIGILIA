/**
 * The models used in a journey and their measured quality, as recorded in docs/models/*.json. A test
 * compares these words with those files, so they cannot drift apart.
 */
export const MEASURED = Object.freeze({
  sound: { auprc: 0.748, falseAlarmsPerHour: 1.09 },
  movement: { f1: 0.989, people: 20 },
  stop: { base: [0.066, 0.167, 0.271], ap: [0.369, 0.452, 0.53], auc: [0.885, 0.784, 0.736] },
});

export function modelRows(m = MEASURED) {
  return [
    { name: "Sound", version: "YAMNet with a classifier, sound v1", says: "Whether a sound is like a scream, crying, breaking glass or similar", from: "FSD50K and TAU Urban 2020 recordings", measured: `Average precision ${m.sound.auprc}; ${m.sound.falseAlarmsPerHour} false alarms an hour`, state: "Tested on recordings", ok: true },
    { name: "Movement", version: "Logistic model, movement v1", says: "Standing, walking or running", from: "WISDM phone recordings", measured: `F1 ${m.movement.f1} on ${m.movement.people} unseen people`, state: "Tested on recordings", ok: true },
    { name: "Movement forecast", version: "Short forecast v1", says: "Whether you come to a standstill within 10, 30 or 60 s", from: "GeoLife GPS journeys, Beijing", measured: `Average precision ${m.stop.ap.join(", ")} where a guess gets ${m.stop.base.join(", ")}`, state: "Exploratory", ok: true },
    { name: "Concern level", version: "Written rules v2", says: "How the signs, their order and their trend are put together", from: "Nothing: engineering choices, not learned", measured: "Each sign was counted on ordinary recordings; the whole cannot be scored", state: "Not validated for danger", ok: false },
    { name: "Decision engine", version: "Engine v1 with five written levels", says: "When to give a hint, ask you or offer help, and when to stay quiet", from: "Engineering choices and simulated replays of recordings", measured: "No real check-ins have been studied", state: "Not validated for danger", ok: false },
  ];
}

/** The rows as a table's inside. */
export const modelTable = () => `<thead><tr><th>Model</th><th>What it says</th><th>Learned from</th><th>Measured</th><th>State</th></tr></thead><tbody>${modelRows()
  .map((r) => `<tr><td><b>${r.name}</b><br><span class="tiny muted">${r.version}</span></td><td>${r.says}</td><td>${r.from}</td><td>${r.measured}</td><td><span class="status ${r.ok ? "ok" : "pending"}">${r.state}</span></td></tr>`)
  .join("")}</tbody>`;
