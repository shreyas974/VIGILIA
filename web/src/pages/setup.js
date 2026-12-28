// Get ready: acknowledge how VIGILIA handles data, see what the browser will ask for, start.

import { saveProfile } from "../firebase.js";
import { appShell, icon } from "../ui/shell.js";
import { mountPeek } from "../ui/gate.js";
import { play } from "../ui/motion.js";

const { user, me, name } = await appShell("setup", { profile: true });
mountPeek();
const $ = (s) => document.querySelector(s);
for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon);

function show(step) {
  for (const panel of document.querySelectorAll("[data-panel]")) {
    panel.hidden = panel.dataset.panel !== String(step);
    if (!panel.hidden) play(panel, "enter");
  }
  for (const li of document.querySelectorAll(".stepper li")) {
    const n = Number(li.dataset.step);
    li.classList.toggle("done", n < step);
    if (n === step) li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
  }
}

if (me.demoAcknowledged) $("#agree").checked = true;
$("#to-2").onclick = async () => {
  if (!$("#agree").checked) {
    $("#error").textContent = "Please confirm you understand how VIGILIA works first.";
    $("#error").hidden = false;
    return;
  }
  $("#error").hidden = true;
  try {
    await saveProfile(user.uid, name || "Friend", { demoAcknowledged: true });
  } catch (error) {
    $("#error").textContent = `Could not save: ${error.message}`;
    $("#error").hidden = false;
    return;
  }
  show(2);
};
$("#to-3").onclick = () => show(3);
const nextPage = new URLSearchParams(location.search).get("next");
if (nextPage && nextPage.startsWith("/") && !nextPage.startsWith("//")) $("#start").href = nextPage;

// Show live browser permission states on step 2 when supported (never prompts early).
const PERM_LABEL = {
  granted: ["Allowed", "status ok"],
  denied: ["Blocked", "status pending"],
  prompt: ["Will ask", "status neutral"],
};
for (const [perm, id] of [["microphone", "#setup-mic-state"], ["geolocation", "#setup-geo-state"]]) {
  navigator.permissions?.query?.({ name: perm }).then((res) => {
    const el = $(id);
    if (!el) return;
    const sync = () => {
      const [label, cls] = PERM_LABEL[res.state] ?? ["Will ask", "status neutral"];
      el.textContent = label;
      el.className = cls;
    };
    sync();
    res.addEventListener?.("change", sync);
  }).catch(() => {});
}
