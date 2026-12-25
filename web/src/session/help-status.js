/**
 * What the person is told about the help they asked for, from the press until it is settled.
 *
 * - It never says or suggests "sent" before the server has said so.
 * - While a request takes long, or there is no connection, it says that nothing was sent yet.
 * - A late answer to an older press never replaces what is shown about the newest one.
 * - Nothing is sent again by itself: a button is offered, and the person presses it.
 */

const SLOW_MS = 4000;

/** HelpDelivery's status (help-request.js) as a phase here. */
const PHASE = { all: "sent", partial: "partial", none: "none", "no-contacts": "no-contacts" };

const people = (count) => `${count} contact${count === 1 ? "" : "s"}`;
const IN_DANGER = "If you are in danger, call 112 now.";

/** The words for each phase: the title, and the line under it. */
const TEXT = {
  sending: () => ["Sending your help request\u2026", "It goes to your accepted contacts in their VIGILIA app."],
  slow: () => ["Your help request has not been sent yet.", "Still trying. If you are in danger, call 112 now."],
  sent: ({ deliveredTo }) => [`Help request sent to ${people(deliveredTo)} in their VIGILIA app. They see it when VIGILIA is open; it is not an SMS or a call, so call 112 if you are in danger.`],
  partial: ({ deliveredTo, recipients }) => [`Help request sent to ${deliveredTo} of ${people(recipients)} in their VIGILIA app; the others could not be reached. Sent is not seen, so call 112 if you are in danger.`],
  none: () => ["Your help request was recorded but reached no contact's VIGILIA app. Call 112 if you are in danger."],
  "no-contacts": () => ["Nobody was told. You have no accepted contact yet.", IN_DANGER],
  failed: () => ["Your help request was NOT sent.", IN_DANGER],
  "failed-online": () => ["You are back online. Your help request was NOT sent.", IN_DANGER],
};

const RETRY = { none: "Try again", failed: "Try again", "failed-online": "Send it now" };
const CAN_HIDE = new Set(["sent", "partial", "none", "no-contacts"]);
const REACHED = new Set(["sent", "partial"]);

export class HelpStatus {
  /** `onChange(status)` is called whenever there is something new to show. */
  constructor(onChange, { setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id) } = {}) {
    Object.assign(this, { onChange, setTimer, clearTimer, online: true, timer: null });
    Object.assign(this, { phase: "idle", newest: null, presses: 0, outcome: null, reason: "", earlier: false });
  }

  set(phase, { outcome = null, reason = "" } = {}) {
    this.clearTimer(this.timer);
    Object.assign(this, { phase, outcome, reason });
    this.onChange(this);
  }

  /** A new session: what happened in the last one no longer matters. */
  reset() {
    this.newest = null;
    this.earlier = false;
    this.set("idle");
  }

  /** The person asked for help; returns the press, to hand back with its answer. */
  press() {
    const press = (this.newest = {});
    this.presses += 1;
    if (this.reached) this.earlier = true;
    this.set(this.online ? "sending" : "slow");
    if (this.online) this.timer = this.setTimer(() => this.set("slow"), SLOW_MS);
    return press;
  }

  /** HelpDelivery answered a press: { status, outcome }. */
  answered(press, { status, outcome }) {
    if (press === this.newest) this.set(PHASE[status], { outcome });
    else if (outcome?.deliveredTo > 0 && !this.earlier) {
      this.earlier = true;
      this.onChange(this);
    }
  }

  /** A press could not be sent, with a readable reason. */
  failed(press, reason) {
    if (press === this.newest) this.set("failed", { reason });
  }

  /** The connection was lost (false) or is back (true). */
  connection(online) {
    if (online === this.online) return;
    this.online = online;
    if (online && this.phase === "failed") this.set("failed-online");
    else if (!online && this.phase === "failed-online") this.set("failed");
    else if (!online && this.phase === "sending") this.set("slow");
  }

  hide() {
    if (CAN_HIDE.has(this.phase)) this.set("idle");
  }

  /** Whether the newest request is with at least one contact. */
  get reached() {
    return REACHED.has(this.phase);
  }

  /** What to show, or null while there is nothing to say. */
  get text() {
    if (this.phase === "idle") return null;
    const [title, detail = ""] = TEXT[this.phase](this.outcome ?? {});
    return {
      title,
      reason: this.reason,
      detail,
      earlier: this.earlier && !this.reached && this.phase !== "sending"
        ? "An earlier help request in this session did reach your contacts." : "",
      urgent: !this.reached && this.phase !== "sending",
      call: this.phase !== "sending",
      retry: RETRY[this.phase] ?? null,
      canHide: CAN_HIDE.has(this.phase),
    };
  }
}
