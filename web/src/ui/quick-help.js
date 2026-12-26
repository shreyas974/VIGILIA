/**
 * Help outside a journey: the "I need help" button in the top bar of every page opens this sheet. It
 * works without any model or sensor. Calling 112 is always the first choice; a request to accepted
 * contacts goes out only on the press here, and the sheet says exactly what became of it.
 */

import { call, contacts as loadContacts } from "../firebase.js";
import { connection } from "../connection.js";
import { HelpDelivery } from "../session/help-request.js";
import { HelpStatus } from "../session/help-status.js";
import { locate } from "../nearby.js";
import { recipients } from "../guard.js";
import { icon } from "./icons.js";

const OPEN = "vigiliaOpenRequest", DAY = 86400_000;
/** The last request sent from this sheet that was not withdrawn: { uid, alertId, at, place }, for later pages. */
const kept = {
  read(uid) {
    try {
      const open = JSON.parse(localStorage.getItem(OPEN));
      return open?.uid === uid && Date.now() - open.at < DAY ? open : null;
    } catch {
      return null;
    }
  },
  write(open) {
    try {
      if (open) localStorage.setItem(OPEN, JSON.stringify(open));
      else localStorage.removeItem(OPEN);
    } catch {
      /* storage blocked: it can be withdrawn on this page only */
    }
  },
};
const people = (n) => `${n} contact${n === 1 ? "" : "s"}`;

/** @returns { open() } */
export function mountQuickHelp(uid) {
  const sheet = document.createElement("dialog");
  sheet.className = "sheet";
  sheet.setAttribute("aria-labelledby", "sheet-title");
  sheet.innerHTML = `<header class="sheet-head"><h2 id="sheet-title">Get help</h2><button type="button" class="icon-button ghost" data-close aria-label="Close">${icon("x")}</button></header>
    <a class="btn danger lg wide" href="tel:112">${icon("phone")}Call 112</a>
    <p class="small muted">Police, ambulance and fire. This opens your phone's dialler; you make the call.</p>
    <hr>
    <h3>Ask your trusted contacts</h3>
    <p class="small" id="sheet-who" role="status">Checking your contacts…</p>
    <label class="check"><input type="checkbox" id="sheet-place">Send where I am now with it</label>
    <button type="button" class="lg wide" id="sheet-send" disabled>${icon("lifebuoy")}<span>Send a help request</span></button>
    <div class="sheet-state" id="sheet-state" role="alert" hidden></div>
    <a class="link-arrow small" href="/nearby">Hospitals and police stations near you ${icon("arrow")}</a>`;
  document.body.append(sheet);
  const $ = (s) => sheet.querySelector(s);
  const sessionId = `h${Date.now().toString(36)}`;
  const delivery = new HelpDelivery((alert) => call("recordAlert", { ...alert, sessionId, live: true }));
  const before = kept.read(uid);
  let accepted = null, place = "", alertId = before?.alertId ?? null;

  const status = new HelpStatus(draw);
  function draw() {
    const { text } = status, box = $("#sheet-state");
    const old = !text && alertId;
    box.hidden = !text && !old;
    box.dataset.tone = !text ? "" : text.urgent ? "urgent" : status.reached ? "done" : "busy";
    box.replaceChildren(...[old && `A request you sent at ${new Date(before.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} is still in your contacts' app${before.place ? ", with your location" : ""}.`, text?.title, text?.reason, text?.detail, place].filter(Boolean).map((line, i) => Object.assign(document.createElement(i ? "p" : "b"), { textContent: line })));
    $("#sheet-send span").textContent = status.phase === "idle" ? "Send a help request" : "Send again";
    if (alertId && (status.reached || status.phase === "idle")) {
      const back = Object.assign(document.createElement("button"), { type: "button", className: "sm", textContent: "I'm okay, withdraw my request", onclick: withdraw });
      box.append(back);
    }
  }
  connection.subscribe((state) => state !== "unknown" && status.connection(state === "online"));

  async function look() {
    try {
      accepted = (await loadContacts(uid)).filter((c) => c.status === "accepted").map((c) => ({ id: c.id, accepted: true }));
      $("#sheet-who").textContent = accepted.length
        ? `Goes to ${people(accepted.length)} in their VIGILIA app. It is not an SMS or a call.`
        : "You have no accepted contact yet, so there is nobody to send it to.";
    } catch {
      accepted = null;
      $("#sheet-who").textContent = "Your contacts could not be loaded. You can still try to send.";
    }
    $("#sheet-send").disabled = accepted?.length === 0;
  }

  $("#sheet-send").onclick = async () => {
    const press = status.press();
    place = "";
    // The position is asked for at the same time and never holds the request up.
    const where = $("#sheet-place").checked ? locate().catch((error) => error) : null;
    let result;
    try {
      if (!accepted) await look();
      result = await delivery.explicit({ level: 2, reason: "MANUAL_SOS", recipients: accepted ? recipients(accepted) : ["unknown"] });
    } catch (error) {
      status.failed(press, error.message);
      return;
    }
    if (result.outcome?.deliveredTo > 0) {
      alertId = result.outcome.alertId;
      kept.write({ uid, alertId, at: Date.now(), place: false });
    }
    status.answered(press, result);
    if (!where || !status.reached) return;
    const fix = await where;
    if (fix instanceof Error) place = `Your location was not sent: ${fix.message}`;
    else {
      try {
        const { shared: count } = await call("shareLocation", { alertId, lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy });
        kept.write({ uid, alertId, at: Date.now(), place: true });
        place = `Your location, accurate to about ${Math.round(fix.accuracy)} m, was added for ${people(count)}. It is not updated as you move.`;
      } catch (error) {
        place = `Your location was not sent: ${error.message}`;
      }
    }
    draw();
  };
  async function withdraw() {
    try {
      await call("withdrawAlert", { alertId });
      kept.write(null);
      delivery.delivered = null;
      alertId = null;
      place = "";
      status.reset();
      $("#sheet-who").textContent = "Your request was removed from your contacts' app. Tell them yourself that you are okay.";
    } catch (error) {
      place = `It could not be removed: ${error.message}`;
      draw();
    }
  }
  $("[data-close]").onclick = () => sheet.close();
  // Not `onclick = …`: such a handler that returns false cancels the click, also one on Call 112.
  sheet.addEventListener("click", (event) => {
    if (event.target === sheet) sheet.close();
  });
  return {
    open() {
      if (sheet.open) return;
      sheet.showModal();
      draw();
      if (status.phase === "idle") look();
    },
  };
}
