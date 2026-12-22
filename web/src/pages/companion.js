// AI Companion: the full-size animated pet paired with the on-device VIGILIA Guide.

import { petStateFor } from "../guide/controller.js";
import { say } from "../guide/strings.js";
import { companion, currentPet, petSvg } from "../ui/pets.js";
import { appShell, icon } from "../ui/shell.js";

const stage = document.getElementById("stage");
const petArt = document.getElementById("pet-art");
const stateLine = document.getElementById("pet-state");
let currentState = "idle";

const lang = () => (document.documentElement.lang === "kn" ? "kn" : "en");

function renderPetState(next) {
  currentState = next;
  if (stage) stage.dataset.state = next;
  if (stateLine) stateLine.textContent = say(lang(), `companion.state.${next}`);
}

function renderCompanion() {
  const { collar, name } = companion();
  if (petArt) petArt.innerHTML = petSvg(currentPet(), { scene: true, collar });
  for (const node of document.querySelectorAll("[data-pet-name]")) node.textContent = name;
}

// Listen before appShell() mounts the inline Guide so the first state event is never missed.
document.addEventListener("vigilia:guide-state", (event) => {
  renderPetState(petStateFor(event.detail));
});
addEventListener("vigilia:language", () => renderPetState(currentState));
addEventListener("storage", (event) => {
  if (event.key === "vigiliaCompanion") renderCompanion();
});

renderCompanion();
renderPetState("idle");

await appShell("companion");
for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon);
