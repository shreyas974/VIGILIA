/**
 * The safety guard: hard rules applied after the expected-cost proposal; the browser port of
 * `vigilia.engine.guard` (protocol v1.3, section 11).
 *
 * The guard never consults the models. It decides the final level and the actions from the
 * proposal and a few facts about the session:
 *
 * - P1: L4 only with a human confirmation in the input.
 * - P2: manual SOS alerts the accepted contacts in the same update, whatever else is going on.
 * - P3: without positive expert evidence in the session, nothing goes above L1.
 * - Contact alerts (L2 and above) also need persistent evidence (CUSUM at or over its threshold).
 * - P9: alerts go only to registered contacts who accepted.
 *
 * Facts: { proposal (0-3), manualSos, humanConfirmation, reply, positiveEvidenceSeen,
 * persistent, checkPending, inCooldown, contactsAlerted, locationRequested, contacts }.
 */

import { Level, Reason, action } from "./types.js";

/** Contacts allowed to receive alerts (P9). */
export function recipients(contacts) {
  return contacts.filter((c) => c.accepted).map((c) => c.id);
}

function alert(facts, detail) {
  return facts.contactsAlerted ? [] : [action("alert_contacts", recipients(facts.contacts), detail)];
}

function verdict(level, reason, actions) {
  return { level, reason, actions };
}

/** Apply the hard rules in priority order. */
export function decide(facts) {
  if (facts.manualSos) {
    const level = facts.humanConfirmation ? Level.L4 : Level.L2;
    return verdict(level, Reason.MANUAL_SOS, [
      action("alert_contacts", recipients(facts.contacts), "manual SOS"),
      action("open_emergency_dialler", [], "112"),
    ]);
  }
  if (facts.humanConfirmation) {
    return verdict(Level.L4, Reason.HUMAN_CONFIRMED, [
      ...alert(facts, "emergency confirmed"),
      action("open_emergency_dialler", [], "112"),
    ]);
  }
  if (facts.reply === "help") {
    const actions = alert(facts, "user asked for help");
    if (!facts.locationRequested) actions.push(action("request_location_approval"));
    return verdict(Level.L3, Reason.HELP_REPLY, actions);
  }
  let proposal = facts.proposal;
  let reason = facts.reply === "ok" ? Reason.OK_REPLY : Reason.EXPECTED_COST;
  if (proposal >= Level.L2 && !facts.positiveEvidenceSeen) {
    [proposal, reason] = [Level.L1, Reason.SILENCE_CAP];
  } else if (proposal >= Level.L2 && !facts.persistent) {
    [proposal, reason] = [Level.L1, Reason.PERSISTENCE_GATE];
  }
  if (proposal >= Level.L2) {
    const actions = alert(facts, "persistent evidence");
    if (proposal === Level.L3 && !facts.locationRequested) {
      actions.push(action("request_location_approval"));
    }
    if (!facts.checkPending && !facts.inCooldown) {
      // The user is asked too, so the silence clock runs whenever contacts are alerted: a
      // stronger case then never has less silence evidence than a weaker one (P4).
      actions.push(action("send_check"));
    }
    return verdict(proposal, reason, actions);
  }
  if (proposal === Level.L1) {
    if (facts.checkPending) {
      // Keep a cap as the reason: it says why there was no alert.
      const capped = reason === Reason.SILENCE_CAP || reason === Reason.PERSISTENCE_GATE;
      return verdict(Level.L1, capped ? reason : Reason.CHECK_PENDING, []);
    }
    if (facts.inCooldown) return verdict(Level.L0, Reason.CHECK_COOLDOWN, []);
    return verdict(Level.L1, reason, [action("send_check")]);
  }
  return verdict(Level.L0, reason, []);
}
