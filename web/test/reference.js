// Loads the reference cases the Python side writes, and converts their updates to the browser shape.

import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const CASES = new URL("../../tests/reference_cases/", import.meta.url);

export function engineCases() {
  return JSON.parse(gunzipSync(readFileSync(new URL("engine.json.gz", CASES))).toString("utf8"));
}

export function temporalCases() {
  return JSON.parse(readFileSync(new URL("temporal.json", CASES), "utf8"));
}

export function tunedConfigJson() {
  const card = new URL("../../docs/models/engine_v1.json", import.meta.url);
  return JSON.parse(readFileSync(card, "utf8")).config;
}

export function updateFromJson(json) {
  return {
    timeS: json.time_s,
    experts: Object.fromEntries(
      Object.entries(json.experts).map(([name, r]) => [name, { available: r.available, llr: r.llr }]),
    ),
    placeRelativeRisk: json.place_relative_risk,
    reply: json.reply,
    humanConfirmation: json.human_confirmation,
    manualSos: json.manual_sos,
    sessionEnd: json.session_end,
    contacts: json.contacts.map((c) => ({ id: c.id, accepted: c.accepted })),
  };
}

/** JSON null stands for a missing value in the temporal cases. */
export function fromNulls(value) {
  if (Array.isArray(value)) return value.map(fromNulls);
  return value === null ? NaN : value;
}
