// AI Companion: the keeper, large in its harbour (or the drawn pet), with the on-device VIGILIA Guide.

import { petStateFor } from "../guide/controller.js";
import { say } from "../guide/strings.js";
import { calledName, companion, currentPet, petSvg } from "../ui/pets.js";
import { appShell, icon } from "../ui/shell.js";
import { attachCompanionReactions } from "../ui/companion-dock.js";
import { mountHarbour } from "../ui/living.js";
import { COMPANION_URL, companionConversationHref } from "../ui/companion-config.js";

const stage = document.getElementById("stage");
const petArt = document.getElementById("pet-art");
const stateLine = document.getElementById("pet-state");
// Only on this computer: a spoken conversation, through a server of its own. It has its own address
// and storage, so the chosen pet travels in the link.
const conversation = document.createElement("aside");
if (COMPANION_URL) {
  conversation.className = "companion-notes";
  conversation.innerHTML = `<p class="companion-local"><b>Live voice conversation</b> <span>In English, on this computer only. Its server runs when VIGILIA was started with</span> <code translate="no">start-voice.cmd</code></p>
   <a class="btn" target="_blank" rel="noopener"><span data-icon="mic"></span><span>Open conversation</span></a>`;
  const link = () => { conversation.querySelector("a").href = companionConversationHref(COMPANION_URL, companion()); };
  link();
  addEventListener("vigilia:pet", link);
  document.querySelector(".companion-notes").before(conversation);
}
let currentState = "idle";
let canTalk = true; // false once the Guide knows this browser has no voice ready, so its Start talking is off
const NO_VOICE = new Set(["unsupported", "unavailable", "denied", "downloadable"]);

const lang = () => (document.documentElement.lang === "kn" ? "kn" : "en");

function renderPetState(next) {
  currentState = next;
  if (stage) stage.dataset.state = next;
  if (stateLine) stateLine.textContent = say(lang(), `companion.state.${next === "idle" && !canTalk ? "pictures" : next}`);
}

function renderCompanion() {
  const { collar } = companion();
  if (petArt) petArt.innerHTML = petSvg(currentPet(), { scene: true, collar });
  for (const node of document.querySelectorAll("[data-pet-name]")) node.textContent = calledName();
}

// Listen before appShell() mounts the inline Guide so the first state event is never missed.
document.addEventListener("vigilia:guide-state", (event) => {
  canTalk = !NO_VOICE.has(event.detail?.voice);
  renderPetState(petStateFor(event.detail));
});
addEventListener("vigilia:language", () => {
  renderCompanion();
  renderPetState(currentState);
});
addEventListener("storage", (event) => {
  if (event.key === "vigiliaCompanion") renderCompanion();
});

renderCompanion();
renderPetState("idle");

await appShell("companion");
mountHarbour(document.querySelector(".scene"), { page: "companion" });
for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon);

// Attach the full live reaction engine (eye gaze, head tilt, petting hearts, typing bob, cursor spotlight).
if (stage && petArt) {
  const fx = document.createElement("span");
  fx.className = "companion-fx";
  fx.setAttribute("aria-hidden", "true");
  fx.innerHTML = '<span class="fx-hearts">♥ ♥</span><span class="fx-sparkles">✦ ✦</span><span class="fx-zzz">z z</span><span class="fx-dizzy">◎</span>';
  stage.prepend(fx);

  const live = document.createElement("span");
  live.className = "sr-only";
  live.setAttribute("aria-live", "polite");
  stage.append(live);

  attachCompanionReactions({
    host: stage,
    petContainer: petArt,
    liveNode: live,
    spotlight: true,
    allowGlobalClick: false,
  });
}
