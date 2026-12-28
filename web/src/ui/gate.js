/** The pages before signing in (log in, sign up, reset, verify, email links, "not found"): a card, the pet looking over it, and the switches. */
import { companion, petPicture, showPose } from "./pets.js";
import { mountFlipbook } from "./flipbook.js";
import { mountThemeSwitch } from "./theme.js";

/** This device's pet looks over the card, and shuts its eyes while a password is typed. */
export function mountPeek(peek = document.querySelector(".peek")) {
  if (!peek) return;
  const pose = peek.dataset.petArt, { pet, collar } = companion();
  if (pet !== "dog" || collar !== "green") peek.innerHTML = petPicture(pet, { pose, collar }); // the page itself shows the dog
  const secret = (target) => target?.matches?.('input[autocomplete$="password"]');
  const film = mountFlipbook(peek), show = (next) => {
    showPose(peek, next);
    film.pose(next);
  };
  show(pose);
  document.addEventListener("focusin", ({ target }) => show(secret(target) ? "resting" : pose));
  document.addEventListener("focusout", ({ relatedTarget }) => secret(relatedTarget) || relatedTarget?.closest?.(".reveal") || show(pose));
  addEventListener("vigilia:toast", ({ detail }) => film.act(detail?.kind === "error" ? "sad" : "laugh"));
  addEventListener("vigilia:pet", film.refresh);
}

export function mountGate() {
  mountThemeSwitch();
  mountPeek();
}
