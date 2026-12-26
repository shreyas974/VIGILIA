import { selectPageTool } from "../guide/voice-actions.js";
// Settings: profile (name, log out, delete account), privacy, permissions; and account deletion
// after confirming the password.

import { language, setLanguage } from "../i18n.js";
import { LOCAL, account, authMessage, call, checkConnection, saveProfile } from "../firebase.js";
import { onSubmit } from "../ui/forms.js";
import { appShell, icon, initials, toast } from "../ui/shell.js";
import { setTheme, theme } from "../ui/theme.js";
import { COLLARS, COLLAR_NAMES, NAME_MAX, PETS, PET_NAMES, calledName, companion, petSvg, saveCompanion } from "../ui/pets.js";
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

const LINKED = ["companion", "connection"]; // tabs with an address of their own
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
// How much 3D, and whether pictures move: the same choices as in the controls on the harbour.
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

$("#export-data").onclick = async () => {
  const btn = $("#export-data");
  btn.disabled = true;
  try {
    const data = await call("exportMyData");
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vigilia-data-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Your data export downloaded.");
  } catch (error) {
    toast(error.message);
  } finally {
    btn.disabled = false;
  }
};

try {
  const state = (await navigator.permissions.query({ name: "geolocation" })).state;
  $("#perm-location").textContent = { granted: "Allowed (Overview, Nearby help and live sessions)", denied: "Blocked in this browser", prompt: "Not asked yet" }[state] ?? state;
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


// Select only the harmless view named by a local voice command.
selectPageTool(document, new URLSearchParams(location.search).get("view"), 'settings');

// Your companion: pet, name and collar, applied at once and kept on this device only.
function drawCompanion() {
  const lang = document.documentElement.lang === "kn" ? "kn" : "en";
  const now = companion();
  $("#pet-cards").innerHTML = PETS.map((pet) => `<button type="button" role="radio" class="pet-card" data-pet="${pet}" aria-checked="${pet === now.pet}">${petSvg(pet, { className: "pet-card-svg", collar: now.collar })}<span translate="no">${PET_NAMES[lang][pet]}</span></button>`).join("");
  $("#collar-swatches").innerHTML = Object.entries(COLLARS).map(([id, [band]]) => `<button type="button" role="radio" class="collar-swatch" data-collar="${id}" aria-checked="${id === now.collar}"><span class="swatch" style-band="${band}"></span><span translate="no">${COLLAR_NAMES[lang][id]}</span></button>`).join("");
  for (const swatch of document.querySelectorAll("[style-band]")) swatch.style.background = swatch.getAttribute("style-band");
  $("#companion-preview-name").textContent = calledName(now) || (lang === "kn" ? "ನಿಮ್ಮ ಸಹಚರ" : "Your companion");
  if (document.activeElement !== $("#pet-name")) $("#pet-name").value = now.name;
  for (const holder of document.querySelectorAll(".companion-preview-art")) holder.innerHTML = petSvg(now.pet, { scene: true, collar: now.collar });
}
$("#pet-name").maxLength = NAME_MAX;
$("#pet-cards").addEventListener("click", (event) => {
  const card = event.target.closest("[data-pet]");
  if (card) saveCompanion({ pet: card.dataset.pet });
});
$("#collar-swatches").addEventListener("click", (event) => {
  const swatch = event.target.closest("[data-collar]");
  if (swatch) saveCompanion({ collar: swatch.dataset.collar });
});
$("#pet-name").addEventListener("input", (event) => saveCompanion({ name: event.target.value }));
$("#pet-name").addEventListener("change", (event) => {
  event.target.value = companion().name; // show the name as it was kept
});
$("#companion-reset").onclick = () => {
  saveCompanion({ pet: "otter", name: "", collar: "green" });
  toast("Your companion is Deepu the otter again.");
};
addEventListener("vigilia:pet", drawCompanion);
addEventListener("vigilia:language", drawCompanion);
drawCompanion();
if (LINKED.includes(location.hash.slice(1))) document.querySelector(`[data-tab="${location.hash.slice(1)}"]`).click();
