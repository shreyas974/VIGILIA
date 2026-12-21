/**
 * Help the person asks for themself, at the page's boundary with the backend. The guard alerts
 * contacts once per session, so an alert the engine raised on its own (record-only) would leave a
 * later help reply or confirmed emergency with nothing to send. The page's explicit handlers ask
 * this module instead; background ticks only ever record.
 *
 * - Only the reasons the backend delivers (the person chose them) become help requests, and only
 *   to accepted contacts (P9). Nothing but the level and reason is added to the request.
 * - One explicit request at a time. A help reply or confirmation joins the one in flight, and once
 *   an inbox entry was written, later ones reuse it.
 * - A manual SOS is always a new send (P2): presses join only an SOS already in flight; behind a
 *   different request in flight, one SOS is queued and sent after it. Nothing is retried by itself.
 * - A record-only write never holds up explicit help, and is skipped while help is in flight.
 */

import { recipients } from "../guard.js";

/** Reasons that mean the person asked for help themself (backend.js DELIVERABLE). */
export const EXPLICIT_REASONS = ["MANUAL_SOS", "HELP_REPLY", "HUMAN_CONFIRMED"];

const alertAction = (decision) => decision.actions.find((a) => a.kind === "alert_contacts");

/** The help request for a decision made from the person's own action, or null. */
export function explicitAlert(decision, contacts) {
  if (!EXPLICIT_REASONS.includes(decision.reason)) return null;
  const to = alertAction(decision)?.recipients ?? recipients(contacts);
  return { level: Math.max(decision.level, 2), reason: decision.reason, recipients: [...to] };
}

/** The record-only alert for a background decision, or null. */
export function backgroundAlert(decision) {
  const action = alertAction(decision);
  if (!action || EXPLICIT_REASONS.includes(decision.reason)) return null;
  return { level: Math.max(decision.level, 2), reason: decision.reason, recipients: [...action.recipients] };
}

/** "none", "partial" or "all": accepted contacts whose inbox entry was written (not read). */
export function deliveryStatus(outcome) {
  if (!outcome.deliveredTo) return "none";
  return outcome.deliveredTo >= outcome.recipients ? "all" : "partial";
}

export class HelpDelivery {
  /** `send({ level, reason })` records the alert and returns the backend's outcome. */
  constructor(send) {
    this.send = send;
    this.inFlight = null; // the explicit request being sent
    this.inFlightReason = null;
    this.queued = null; // an SOS waiting for a different request in flight
    this.backgroundBusy = false;
    this.delivered = null; // the outcome of the explicit request that wrote inbox entries
  }

  /** Send a help request the person asked for; resolves to { status, outcome, repeat? }. */
  explicit(alert) {
    if (!alert.recipients.length) return Promise.resolve({ status: "no-contacts", outcome: null });
    if (this.queued) return this.queued;
    const sos = alert.reason === "MANUAL_SOS";
    if (this.inFlight && (!sos || this.inFlightReason === "MANUAL_SOS")) return this.inFlight;
    if (this.inFlight) {
      this.queued = this.inFlight.catch(() => {}).then(() => {
        this.queued = null;
        return this.start(alert);
      });
      return this.queued;
    }
    if (!sos && this.delivered) return Promise.resolve({ status: deliveryStatus(this.delivered), outcome: this.delivered, repeat: true });
    return this.start(alert);
  }

  start(alert) {
    const sending = this.send({ level: alert.level, reason: alert.reason })
      .then((outcome) => {
        if (outcome.deliveredTo > 0) this.delivered = outcome;
        return { status: deliveryStatus(outcome), outcome };
      })
      .finally(() => {
        if (this.inFlight === sending) [this.inFlight, this.inFlightReason] = [null, null];
      });
    [this.inFlight, this.inFlightReason] = [sending, alert.reason];
    return sending;
  }

  /** Record an alert the engine raised on its own; null when skipped. Never delivered. */
  async background(alert) {
    if (!alert || !alert.recipients.length || this.backgroundBusy || this.inFlight || this.queued) return null;
    this.backgroundBusy = true;
    try {
      return await this.send({ level: alert.level, reason: alert.reason });
    } finally {
      this.backgroundBusy = false;
    }
  }
}
