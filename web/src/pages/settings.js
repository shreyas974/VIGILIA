// Settings: profile (name, log out, delete account), privacy, permissions; and account deletion
// after confirming the password.

import { language, setLanguage, t } from "../i18n.js";
import { LOCAL, account, authMessage, call, checkConnection, saveProfile } from "../firebase.js";
import { onSubmit } from "../ui/forms.js";
import { appShell, icon, initials, toast } from "../ui/shell.js";
import { setTheme, theme } from "../ui/theme.js";
import { consent, nextPlan, records } from "../session/collect.js";
import { WAIT, replyTimes } from "../session/decision.js";
import { graphicsOn, motionPaused, setGraphics, setMotionPaused } from "../ui/graphics.js";
import { COLLARS, COLLAR_NAMES, NAME_MAX, companion, mountPetTiles, petPicture, saveCompanion } from "../ui/pets.js";
import { allowWeather, weatherAllowed } from "../environment/weather.js";
import { play } from "../ui/motion.js";
import { manner } from "../assistant/manner.js";
import { Remembered } from "../assistant/memory.js";

const { user, name, profileKnown } = await appShell("settings", { profile: true });
const $ = (s) => document.querySelector(s);
for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon);

function showName(value) {
  $("#name-show").textContent = value;
  $("#avatar").textContent = initials(value);
}
showName(name);
$("#email").textContent = user.email ?? "";
$("#profile").name.value = name;
// Without a connection the name above is only a guess: Save waits until the profile was read.
profileKnown.then((saved) => {
  if ($("#profile").name.value === name) $("#profile").name.value = saved.name;
  showName(saved.name);
  $("#profile").querySelector('[type="submit"]').disabled = false;
});

const LINKED = ["companion", "safety", "research", "connection"]; // tabs with an address of their own
for (const button of document.querySelectorAll("[data-tab]")) {
  button.onclick = () => {
    history.replaceState(null, "", LINKED.includes(button.dataset.tab) ? `#${button.dataset.tab}` : location.pathname);
    for (const b of document.querySelectorAll("[data-tab]")) b.setAttribute("aria-selected", String(b === button));
    for (const panel of document.querySelectorAll("[data-panel]")) {
      panel.hidden = panel.dataset.panel !== button.dataset.tab;
      if (!panel.hidden) play(panel, "enter");
    }
    if (button.dataset.tab === "connection") showConnection();
  };
}

$("#profile").language.value = language();
$("#profile").language.onchange = (event) => setLanguage(event.target.value); // show it at once; Save keeps it
$("#profile").theme.value = theme();
$("#profile").theme.onchange = (event) => setTheme(event.target.value);
addEventListener("vigilia:theme", () => {
  if ($("#profile")?.theme) $("#profile").theme.value = theme();
});
// Whether pictures are in 3D, and whether pictures and lights move.
function showGraphics() {
  $("#profile").graphics.checked = graphicsOn();
  $("#profile").still.checked = motionPaused();
}
showGraphics();
$("#profile").graphics.onchange = (event) => setGraphics(event.target.checked);
$("#profile").still.onchange = (event) => setMotionPaused(event.target.checked);
addEventListener("vigilia:graphics", showGraphics);
addEventListener("vigilia:motion", showGraphics);

$("#weather-switch").checked = weatherAllowed();
$("#weather-switch").onchange = (event) => allowWeather(event.target.checked);
onSubmit($("#profile"), async (event) => {
  const value = event.target.name.value.trim();
  if (!value) return toast("Enter a name.");
  try {
    await saveProfile(user.uid, value, { language: event.target.language.value });
    showName(value);
    toast("Saved.");
  } catch (error) {
    toast(error.message);
  }
});

$("#signout").onclick = async () => {
  try {
    await account.signOut();
    location.replace("/");
  } catch (error) {
    toast(error.message);
  }
};

/** Hand a file to the person's own downloads. */
function save(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$("#export-data").onclick = async () => {
  const btn = $("#export-data");
  btn.disabled = true;
  try {
    const data = await call("exportMyData");
    save(`vigilia-data-${new Date().toISOString().slice(0, 10)}.json`, data);
    toast("Your data export downloaded.");
  } catch (error) {
    toast(error.message);
  } finally {
    btn.disabled = false;
  }
};

try {
  const state = (await navigator.permissions.query({ name: "geolocation" })).state;
  $("#perm-location").textContent = { granted: "Allowed", denied: "Blocked in this browser", prompt: "Not asked yet" }[state] ?? state;
} catch {
  $("#perm-location").textContent = "Your browser does not report it.";
}

/** Connection: do the sign-in service, the database and live updates answer? Asked only on request. */
async function showConnection() {
  const button = $("#check-connection");
  if (button.disabled) return;
  button.disabled = true;
  const put = (el, text, kind) => Object.assign(el, { textContent: text, className: `status ${kind}` });
  const rows = [...document.querySelectorAll("[data-check]")];
  for (const row of rows) put(row, "Checking…", "neutral");
  const found = await checkConnection();
  for (const row of rows) {
    const { ok, ms } = found[row.dataset.check];
    put(row, ok ? (ms ? `Working (${ms} ms)` : "Working") : "Not reachable", ok ? "ok" : "pending");
  }
  button.disabled = false;
}
$("#check-connection").onclick = showConnection;
$("#connection-copy").textContent = LOCAL
  ? "This page uses the test copy on this computer. Nothing here reaches real people."
  : "This page uses the live VIGILIA service.";
addEventListener("vigilia:connection", () => {
  if (!$('[data-panel="connection"]').hidden) showConnection();
});

const showView = (name) => {
  for (const v of document.querySelectorAll("[data-view]")) {
    v.hidden = v.dataset.view !== name;
    if (!v.hidden) play(v, "enter");
  }
};
$("#to-delete").onclick = () => showView("delete");
$("#cancel").onclick = () => showView("settings");
onSubmit($("#delete-form"), async (event) => {
  const error = $("#delete-error");
  error.hidden = true;
  const button = event.target.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    if (!event.target.password.value) throw new Error("Enter your password to confirm.");
    await account.confirmIdentity(event.target.password.value);
    await account.deleteEverything();
    location.replace("/");
  } catch (e) {
    error.textContent = e.code ? authMessage(e) : e.message;
    error.hidden = false;
    button.disabled = false;
  }
});


// Automatic help requests: a choice made beforehand, kept in the profile, where the server looks too.
function showReplyTimes() {
  const known = replyTimes.read().length, wait = replyTimes.wait();
  $("#reply-times").textContent = wait === null ? `${known} of ${WAIT.answersNeeded} answers known. Until then VIGILIA starts from ${WAIT.usual} s.` : `From your last ${known} answers: VIGILIA starts from ${wait} s.`;
  $("#reply-times-clear").disabled = !known;
}
showReplyTimes();
$("#reply-times-clear").onclick = () => {
  replyTimes.clear();
  showReplyTimes();
  toast("Your reply times were deleted.");
};

const autoHelp = $("#auto-help");
const sayAuto = (on) => ($("#auto-help-state").textContent = on ? "On. The countdown can run during a journey." : "Off. If you don't answer, nobody is contacted.");
profileKnown.then(({ me }) => {
  autoHelp.checked = me.autoHelp === true;
  autoHelp.disabled = false;
  sayAuto(autoHelp.checked);
});
autoHelp.onchange = async () => {
  autoHelp.disabled = true;
  try {
    await saveProfile(user.uid, $("#name-show").textContent, { autoHelp: autoHelp.checked });
  } catch (error) {
    autoHelp.checked = !autoHelp.checked;
    toast(`Could not save: ${error.message}`);
  }
  autoHelp.disabled = false;
  sayAuto(autoHelp.checked);
};

// Research recordings (../session/collect.js): only for a volunteer who agreed here.
async function showResearch() {
  const given = consent.read(), kept = await records.all().catch(() => []);
  $("#research-adult").closest("label").hidden = $("#research-on").hidden = Boolean(given);
  $("#research-off").hidden = !given;
  $("#research-state").textContent = `${given ? `On since ${new Date(given.agreedAt).toLocaleDateString()}. After each journey you decide whether to keep it.` : "Off."} ${kept.length} journey${kept.length === 1 ? "" : "s"} kept in this browser.`;
  $("#research-get").hidden = $("#research-clear").hidden = !kept.length;
  showRehearsal();
}
$("#research-adult").onchange = (event) => ($("#research-on").disabled = !event.target.checked);
$("#research-on").onclick = () => {
  try {
    consent.give();
  } catch {
    toast("This browser blocks storage, so journeys cannot be kept.");
  }
  showResearch();
};
$("#research-off").onclick = () => {
  consent.withdraw();
  $("#research-adult").checked = false;
  $("#research-on").disabled = true;
  showResearch();
};
// A rehearsal for the next journey, written before it starts (collect.js nextPlan).
function showRehearsal() {
  const pending = nextPlan.read();
  $("#rehearsal").hidden = !consent.read();
  $("#rehearsal-cancel").hidden = !pending;
  $("#rehearsal-state").textContent = pending
    ? `${t("Planned for your next journey")}: ${t($(`#rehearsal-kind option[value="${pending.rehearsal}"]`)?.textContent ?? pending.rehearsal)}, ${t("about minute")} ${pending.atMinute}.`
    : t("No rehearsal planned. Your next journey will be an ordinary one.");
}
$("#rehearsal-save").onclick = () => {
  try {
    nextPlan.write({ rehearsal: $("#rehearsal-kind").value, atMinute: Number($("#rehearsal-minute").value) });
  } catch {
    toast("This browser blocks storage, so the plan cannot be kept.");
  }
  showRehearsal();
};
$("#rehearsal-cancel").onclick = () => {
  nextPlan.cancel();
  showRehearsal();
};
$("#research-get").onclick = async () => save(`vigilia-journeys-${new Date().toISOString().slice(0, 10)}.json`, await records.all());
$("#research-clear").onclick = async () => {
  if (!confirm(t("Delete all research recordings in this browser? This cannot be undone."))) return;
  await records.clear();
  showResearch();
};
showResearch();
// Your companion: pet, name and collar, applied at once and kept on this device only.
function drawCompanion() {
  const lang = language(), now = companion();
  $("#collar-swatches").innerHTML = Object.entries(COLLARS).map(([id, band]) => `<button type="button" role="radio" class="collar-swatch" data-collar="${id}" aria-checked="${id === now.collar}"><span class="swatch" data-band="${band}"></span><span translate="no">${COLLAR_NAMES[lang][id]}</span></button>`).join("");
  for (const swatch of document.querySelectorAll("[data-band]")) swatch.style.background = swatch.dataset.band;
  $("#companion-preview-name").textContent = now.name || t("Your companion");
  if (document.activeElement !== $("#pet-name")) $("#pet-name").value = now.name;
  for (const holder of document.querySelectorAll(".companion-preview-art")) holder.innerHTML = petPicture(now.pet);
}
$("#pet-name").maxLength = NAME_MAX;
mountPetTiles($("#pet-cards"), { language });
$("#collar-swatches").addEventListener("click", (event) => {
  const swatch = event.target.closest("[data-collar]");
  if (swatch) saveCompanion({ collar: swatch.dataset.collar });
});
$("#pet-name").addEventListener("input", (event) => saveCompanion({ name: event.target.value }));
$("#pet-name").addEventListener("change", (event) => {
  event.target.value = companion().name; // show the name as it was kept
});
$("#companion-reset").onclick = () => {
  saveCompanion({ pet: "dog", name: "", collar: "green" });
  toast("Your companion is the dog again.");
};
addEventListener("vigilia:pet", drawCompanion);
addEventListener("vigilia:language", drawCompanion);
drawCompanion();

// Speaking first, and what the companion was asked to remember (../assistant/manner.js, memory.js).
{
  const now = manner.read();
  $("#ahead-talk").value = now.talk;
  $("#ahead-quiet").checked = now.quietHours;
  [$("#ahead-from").value, $("#ahead-to").value] = [now.from, now.to];
  $("#ahead-talk").onchange = ({ target }) => manner.set({ talk: target.value });
  $("#ahead-quiet").onchange = ({ target }) => manner.set({ quietHours: target.checked });
  for (const [id, name] of [["#ahead-from", "from"], ["#ahead-to", "to"]]) $(id).onchange = ({ target }) => {
    if (target.value) manner.set({ [name]: target.value });
  };
}
const remembered = new Remembered(user.uid);
const LABELS = { name: "What to call you", note: "Note", home: "Home", office: "Work", college: "College", school: "School", hostel: "Hostel", gym: "Gym" };
function drawRemembered() {
  const list = remembered.list();
  $("#remembered-none").hidden = list.length > 0;
  $("#remembered-list").replaceChildren(...list.map((item) => {
    const row = document.createElement("li");
    row.innerHTML = `<label class="field grow-b"><span></span><span class="input"><input maxlength="120" autocomplete="off"></span></label><button type="button" class="icon-button ghost">${icon("trash")}</button>`;
    row.querySelector("label > span").textContent = LABELS[item.label] ?? "Place";
    const input = row.querySelector("input"), drop = row.querySelector("button");
    input.value = item.value;
    input.onchange = () => {
      remembered.change(item.id, input.value);
      drawRemembered();
      toast("Saved.");
    };
    drop.setAttribute("aria-label", "Delete this");
    drop.onclick = () => {
      remembered.remove(item.id);
      drawRemembered();
      toast("Deleted.");
    };
    return row;
  }));
}
drawRemembered();

if (LINKED.includes(location.hash.slice(1))) document.querySelector(`[data-tab="${location.hash.slice(1)}"]`).click();
