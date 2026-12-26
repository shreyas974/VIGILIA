// Settings: profile (name, log out, delete account), privacy, permissions; and account deletion
// after confirming the password.

import { language, setLanguage, t } from "../i18n.js";
import { LOCAL, account, authMessage, call, checkConnection, saveProfile } from "../firebase.js";
import { onSubmit } from "../ui/forms.js";
import { appShell, icon, initials, toast } from "../ui/shell.js";
import { setTheme, theme } from "../ui/theme.js";
import { consent, records } from "../session/collect.js";
import { graphicsChoice, motionPaused, setGraphics, setMotionPaused } from "../three/quality.js";
import { allowWeather, weatherAllowed } from "../environment/weather.js";
import { play } from "../ui/motion.js";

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

const LINKED = ["safety", "research", "connection"]; // tabs with an address of their own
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
// How much 3D, and whether pictures move: for the street on the front page.
function showGraphics() {
  $("#profile").graphics.value = graphicsChoice();
  $("#profile").still.checked = motionPaused();
}
showGraphics();
$("#profile").graphics.onchange = (event) => setGraphics(event.target.value);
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
$("#research-get").onclick = async () => save(`vigilia-journeys-${new Date().toISOString().slice(0, 10)}.json`, await records.all());
$("#research-clear").onclick = async () => {
  if (!confirm(t("Delete all research recordings in this browser? This cannot be undone."))) return;
  await records.clear();
  showResearch();
};
showResearch();
if (LINKED.includes(location.hash.slice(1))) document.querySelector(`[data-tab="${location.hash.slice(1)}"]`).click();
