/**
 * Objective 2, the real-world study: what a consenting volunteer's journey keeps, how it is annotated by someone
 * who does not see what VIGILIA decided, and how the four decision systems are scored against that annotation.
 *
 * Rules (see docs/research/objective2_study.md):
 * - Only adult volunteers who agreed in Settings, Research (../session/collect.js). Nothing leaves the browser
 *   unless the volunteer downloads it and hands it over themselves. No sound, words, positions or addresses.
 * - A journey is "ordinary" or a "rehearsal". A rehearsal is a safe, staged sign (for example a short run to a
 *   bus, a planned stop), written down BEFORE the journey starts. No rehearsal ever involves real danger, other
 *   people, or a real request for help, and no request is sent to a real contact during one.
 * - Ground truth comes from the annotator, never from VIGILIA's own decisions: the blinded copy has no levels,
 *   no check-ins, no signs and no states (`blind`).
 * - Real records are scored apart from the made-up journeys (decision-eval.mjs) and never pooled with them.
 */

export const STUDY_SCHEMA = "vigilia-journey-2";
export const KINDS = Object.freeze({ ordinary: "An ordinary journey", rehearsal: "A rehearsal, planned before the journey" });
export const REHEARSALS = Object.freeze({
  run: "A short run (for example to catch a bus)",
  stop: "A planned stop of a few minutes",
  detour: "A planned detour from the route",
  silence: "Not answering a check-in for a while (the phone stays with me)",
});
export const LABELS = Object.freeze(["none", "check", "offer"]);
const DECISION_KINDS = new Set(["check", "reply_ok", "reply_help", "sos", "alert", "emergency_confirmed", "dialler_opened"]);

/** A rehearsal plan, written before the journey; it cannot be changed after the start. */
export function plan({ kind = "ordinary", rehearsal = null, atMinute = null, writtenAt = new Date() } = {}) {
  if (!(kind in KINDS)) throw new Error(`unknown kind ${kind}`);
  if (kind === "rehearsal" && !(rehearsal in REHEARSALS)) throw new Error("a rehearsal needs one of the planned kinds");
  return Object.freeze({
    kind,
    rehearsal: kind === "rehearsal" ? rehearsal : null,
    atMinute: kind === "rehearsal" && Number.isFinite(atMinute) ? Math.max(0, Math.round(atMinute)) : null,
    writtenAt: new Date(writtenAt).toISOString(),
  });
}

/**
 * The decision record of one journey, from the session's events: every check-in, when it reached the screen,
 * when and how it was answered (or not), cancellations, the person's own requests, and the latency of each update.
 */
export function decisions(events, trace, stepMs = []) {
  const checks = [];
  for (const e of events) {
    if (e.kind === "check") checks.push({ sentS: e.time_s, deliveredS: e.time_s, answer: null, answeredS: null, responseS: null });
    if ((e.kind === "reply_ok" || e.kind === "reply_help") && checks.length && checks.at(-1).answer === null) {
      const last = checks.at(-1);
      Object.assign(last, { answer: e.kind === "reply_ok" ? "ok" : "help", answeredS: e.time_s, responseS: e.time_s - last.sentS });
    }
  }
  const levels = trace.filter((r, i) => r.level !== trace[i - 1]?.level).map((r) => ({ t: r.t, level: r.level }));
  const sorted = [...stepMs].sort((a, b) => a - b);
  const pct = (p) => (sorted.length ? Number(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))].toFixed(2)) : null);
  return {
    checkIns: checks,
    unanswered: checks.filter((c) => c.answer === null).length,
    cancelled: events.filter((e) => e.kind === "reply_ok").length,
    ownRequests: events.filter((e) => e.kind === "sos").length,
    alertsSent: events.filter((e) => e.kind === "alert").length,
    levels,
    uncertainty: trace.map((r) => ({ t: r.t, confidence: r.confidence ?? null, quality: r.reliability ?? null })),
    updateMs: { p50: pct(0.5), p95: pct(0.95), n: sorted.length },
    events: events.filter((e) => DECISION_KINDS.has(e.kind)),
  };
}

/** One study journey as it is kept: the version 1 record (collect.js) plus the plan and the decision record. */
export function studyRecord(base, { studyPlan, events, trace, stepMs }) {
  if (!studyPlan) throw new Error("a study journey needs its plan, written before the start");
  return { ...base, schema: STUDY_SCHEMA, plan: studyPlan, decisions: decisions(events, trace, stepMs) };
}

/**
 * What the annotator sees: the sensor rows, the plan and what the volunteer reported. Everything VIGILIA decided
 * (levels, check-ins, signs, states, answers to check-ins) is removed, so it cannot become the ground truth.
 */
export function blind(record) {
  return {
    schema: `${record.schema}-blind`,
    session: record.session,
    plan: record.plan ?? null,
    everyS: record.everyS,
    rows: record.rows.map(({ t, movement, speed, routeM, sound, quality, gpsM = null, dark = null, missing = [] }) => (
      { t, movement, speed, routeM, sound, quality, gpsM, dark, missing })),
    startedAt: record.startedAt ?? null, // the clock that the rows' t counts from, so other notes can be lined up
    reported: { travel: record.reported?.travel ?? null },
  };
}

/** An annotation: what should have happened, with the annotator's code and reason; one per annotator. */
export function annotation({ session, annotator, label, fromS = null, reason = "" }) {
  if (!LABELS.includes(label)) throw new Error(`a label is one of ${LABELS.join(", ")}`);
  if (!/^a-[a-z0-9]{2,12}$/.test(annotator)) throw new Error("an annotator is a code like a-01, never a name");
  return { session, annotator, label, fromS: Number.isFinite(fromS) ? fromS : null, reason: String(reason).slice(0, 300) };
}

/** Agreement of two annotators (Cohen's kappa) and the agreed label of each journey; disagreements are left out. */
export function agree(annotations) {
  const by = new Map();
  for (const a of annotations) by.set(a.session, [...(by.get(a.session) ?? []), a]);
  const pairs = [...by.values()].filter((list) => list.length >= 2).map((list) => [list[0].label, list[1].label]);
  const agreed = new Map([...by].filter(([, list]) => list.length >= 2 && list[0].label === list[1].label).map(([s, list]) => [s, list[0].label]));
  if (!pairs.length) return { kappa: null, pairs: 0, agreed };
  const po = pairs.filter(([a, b]) => a === b).length / pairs.length;
  const pe = LABELS.reduce((sum, l) => sum + (pairs.filter(([a]) => a === l).length / pairs.length) * (pairs.filter(([, b]) => b === l).length / pairs.length), 0);
  return { kappa: pe === 1 ? 1 : (po - pe) / (1 - pe), pairs: pairs.length, agreed };
}

/** What a system did on one journey, from its decision record: offer (help offered), check, or none. */
export function outcome(decisionRecord) {
  if (decisionRecord.levels?.some((l) => l.level >= 3) || decisionRecord.alertsSent) return "offer";
  return decisionRecord.checkIns?.length ? "check" : "none";
}

/** Score decisions against the agreed labels: macro-F1, accuracy, missed assistance, unnecessary escalation. */
export function score(rows) {
  const n = rows.length;
  if (!n) return { journeys: 0 };
  const f1 = LABELS.map((l) => {
    const tp = rows.filter((r) => r.got === l && r.want === l).length;
    const fp = rows.filter((r) => r.got === l && r.want !== l).length;
    const fn = rows.filter((r) => r.got !== l && r.want === l).length;
    return 2 * tp + fp + fn ? (2 * tp) / (2 * tp + fp + fn) : null;
  }).filter((v) => v !== null);
  const needed = rows.filter((r) => r.want === "offer"), notNeeded = rows.filter((r) => r.want !== "offer");
  return {
    journeys: n,
    accuracy: rows.filter((r) => r.got === r.want).length / n,
    macroF1: f1.reduce((a, b) => a + b, 0) / f1.length,
    missedAssistance: needed.length ? needed.filter((r) => r.got !== "offer").length / needed.length : null,
    unnecessaryEscalation: notNeeded.length ? notNeeded.filter((r) => r.got === "offer").length / notNeeded.length : null,
    unneededChecks: rows.filter((r) => r.want === "none" && r.got !== "none").length,
  };
}

/**
 * Objective 1: when did a sign begin? An annotator marks the onset of each sign they see in the blinded rows (and
 * the written plan), in seconds since the start. The forecast is later scored on how long before these onsets it
 * warned. Kinds are the planned rehearsal kinds, or "other" for a sign that was not planned.
 */
export const ONSET_SCHEMA = "vigilia-onsets-1";
export const ONSET_KINDS = Object.freeze([...Object.keys(REHEARSALS), "other"]);

export function onsetAnnotation({ session, annotator, onsets = [], durationS = Infinity, note = "" }) {
  if (!/^a-[a-z0-9]{2,12}$/.test(annotator)) throw new Error("an annotator is a code like a-01, never a name");
  if (typeof session !== "string" || !session) throw new Error("an annotation belongs to one journey");
  const kept = onsets.map(({ t, kind }) => {
    if (!ONSET_KINDS.includes(kind)) throw new Error(`a kind is one of ${ONSET_KINDS.join(", ")}`);
    if (!Number.isFinite(t) || t < 0 || t > durationS) throw new Error("an onset lies within the journey");
    return { t: Math.round(t), kind };
  }).sort((a, b) => a.t - b.t);
  return { schema: ONSET_SCHEMA, session, annotator, onsets: kept, none: kept.length === 0, note: String(note).slice(0, 300) };
}

/**
 * Two annotators' onsets of one journey, matched when the same kind lies within `toleranceS` seconds. Agreed onsets
 * are the mean of the two; the rest are counted as disagreements and left out of the ground truth.
 */
export function agreeOnsets(a, b, toleranceS = 15) {
  if (a.session !== b.session) throw new Error("both annotations must be of the same journey");
  const left = [...b.onsets], agreed = [];
  let unmatched = 0;
  for (const one of a.onsets) {
    const at = left.findIndex((o) => o.kind === one.kind && Math.abs(o.t - one.t) <= toleranceS);
    if (at < 0) {
      unmatched += 1;
      continue;
    }
    agreed.push({ t: Math.round((one.t + left[at].t) / 2), kind: one.kind, apartS: Math.abs(one.t - left[at].t) });
    left.splice(at, 1);
  }
  unmatched += left.length;
  return { session: a.session, agreed, unmatched, annotators: [a.annotator, b.annotator] };
}

/** A blinded file, or the reason it cannot be used. Pure. */
export function readBlinded(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "This is not a journey file." };
  }
  if (!String(data?.schema ?? "").endsWith("-blind")) return { error: "This file is not blinded. Ask the study lead for the blinded copy." };
  if ("decisions" in data || "checkIns" in data || data.rows?.some((r) => "level" in r || "signs" in r || "state" in r)) {
    return { error: "This file shows decisions of VIGILIA, so it cannot be annotated blind." };
  }
  if (!Array.isArray(data.rows) || !data.rows.length || typeof data.session !== "string") return { error: "This journey has no rows." };
  return { journey: data };
}
