/**
 * What the Activity page may say about help requests, from what was really stored.
 *
 * An alert is stored with `delivered: true` when it was passed on to the person's accepted
 * contacts. It does not say whether anyone has seen it, and neither does this.
 */

const SENT = ["Sent to your contacts", "ok"];
const RECORDED = ["Recorded only", "neutral"];
const NOT_SENT = ["Not sent", "pending"];

export const alertStatus = (alert) => (alert.delivered === true ? SENT : RECORDED);

/** Asking for help in a session, and the reason its alert was stored with. */
const REASONS = { sos: "MANUAL_SOS", reply_help: "HELP_REPLY", emergency_confirmed: "HUMAN_CONFIRMED" };

/**
 * The status of a session's event, or null for the kinds that have nothing to do with sending.
 * `since` is the time of the oldest alert that was loaded (0 when all were): nothing can be said
 * about a session from before it.
 */
export function eventStatus(kind, session, alerts, since = 0) {
  const reason = REASONS[kind];
  if (!reason) return null;
  if (alerts.some((a) => a.sessionId === session.id && a.reason === reason && a.delivered === true)) return SENT;
  return session.demo || session.start < since ? RECORDED : NOT_SENT;
}
