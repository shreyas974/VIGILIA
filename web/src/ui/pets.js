/**
 * The companion's five pets: dog, cat, rabbit, parrot and owl, as pictures of the clay figures (img/companions/, made by
 * scripts/render-companions.mjs from ../three/companion.js). Every pet wears VIGILIA's collar with the gold star.
 *
 * The person customises their companion: the pet, its name and its collar colour. All three are kept
 * on this device only (localStorage, `vigiliaCompanion`); they are a look, not account data.
 */

const KEY = "vigiliaCompanion";
const OLD_KEY = "vigiliaPet"; // the pet alone, before names and collars
export const NAME_MAX = 24;
/** Collar colours, as shown on the buttons. */
export const COLLARS = Object.freeze({ green: "#2f6a50", blue: "#3b6590", red: "#a8432f", gold: "#c08a35" });
export const COLLAR_NAMES = Object.freeze({
  en: { green: "Green", blue: "Blue", red: "Red", gold: "Gold" },
  kn: { green: "ಹಸಿರು", blue: "ನೀಲಿ", red: "ಕೆಂಪು", gold: "ಚಿನ್ನ" },
});
export const PETS = Object.freeze(["dog", "cat", "rabbit", "parrot", "owl"]);
export const PET_NAMES = Object.freeze({
  en: { dog: "Dog", cat: "Cat", rabbit: "Rabbit", parrot: "Parrot", owl: "Owl" },
  kn: { dog: "ನಾಯಿ", cat: "ಬೆಕ್ಕು", rabbit: "ಮೊಲ", parrot: "ಗಿಣಿ", owl: "ಗೂಬೆ" },
});

/** A pet name as typed, made safe to show: letters, digits, spaces and . ' - only, at most NAME_MAX. */
export function cleanName(name) {
  return String(name ?? "").normalize("NFC").replace(/[^\p{L}\p{M}\p{N} .'-]/gu, "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX).trim();
}

/** This device's companion: { pet, name, collar } (the dog, unnamed, green collar by default). */
export function companion() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "null") ?? { pet: localStorage.getItem(OLD_KEY) };
  } catch {
    /* storage blocked or damaged: the defaults */
  }
  return {
    pet: PETS.includes(saved.pet) ? saved.pet : "dog",
    name: cleanName(saved.name),
    collar: saved.collar in COLLARS ? saved.collar : "green",
  };
}

export const currentPet = () => companion().pet;

/** Change part of the companion, remember it on this device, and redraw it everywhere on the page. */
export function saveCompanion(change) {
  const next = { ...companion(), ...change };
  next.pet = PETS.includes(next.pet) ? next.pet : "dog";
  next.name = cleanName(next.name);
  next.collar = next.collar in COLLARS ? next.collar : "green";
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage blocked: this page only */
  }
  for (const holder of document.querySelectorAll("[data-pet-art]")) holder.innerHTML = petPicture(next.pet, { pose: holder.dataset.petArt, collar: next.collar });
  for (const node of document.querySelectorAll("[data-pet-name]")) node.textContent = next.name;
  dispatchEvent(new CustomEvent("vigilia:pet", { detail: next }));
  return next;
}

/** An empty page or list: the pet at rest, what is missing, and one next step (a link or a button). */
export const nothingYet = (words, step = "") => `<div class="none-yet"><span data-pet-art="resting" aria-hidden="true">${petPicture(undefined, { pose: "resting" })}</span><p>${words}</p>${step}</div>`;

export const choosePet = (kind) => saveCompanion({ pet: kind });

/** What a picture can show; "face" is the head alone. */
export const PICTURES = Object.freeze(["idle", "listening", "thinking", "speaking", "happy", "resting", "face"]);
export const pictureOf = (pet, pose) => `/img/companions/${PETS.includes(pet) ? pet : "dog"}-${PICTURES.includes(pose) ? pose : "idle"}.webp`;

/** One pet as HTML. The picture has the green collar; another colour lies over it (see companion.css). */
export function petPicture(kind = currentPet(), { pose = "idle", collar = companion().collar } = {}) {
  const pet = PETS.includes(kind) ? kind : "dog", shown = PICTURES.includes(pose) ? pose : "idle", size = shown === "face" ? 176 : 520;
  return `<span class="clay" data-pet="${pet}" data-pose="${shown}" data-collar="${collar in COLLARS ? collar : "green"}"><img src="${pictureOf(pet, shown)}" width="${size}" height="${size}" alt="" decoding="async" draggable="false"><i></i></span>`;
}

/** Shows another pose of the pet in `holder`, once its picture is there: nothing blinks in between. */
export async function showPose(holder, pose) {
  const clay = holder.querySelector(".clay"), src = clay && pictureOf(clay.dataset.pet, pose);
  if (!clay || clay.dataset.wants === pose || (!clay.dataset.wants && clay.dataset.pose === pose)) return;
  clay.dataset.wants = pose;
  const next = new Image();
  next.src = src;
  await next.decode().catch(() => {});
  if (clay.dataset.wants !== pose || !next.naturalWidth) return; // something else is wanted by now, or it could not be read
  clay.querySelector("img").src = src;
  clay.dataset.pose = pose;
}

/**
 * Five tiles to choose the pet from, as one radio group: Tab reaches the chosen one, the arrow keys move on.
 * @param names shows the name under each pet
 */
export function mountPetTiles(holder, { language, names = true }) {
  holder.setAttribute("role", "radiogroup");
  const draw = () => {
    const now = companion(), words = PET_NAMES[language()], had = holder.contains(document.activeElement);
    holder.innerHTML = PETS.map((pet) => `<button type="button" role="radio" class="pet-tile" data-pet="${pet}" aria-checked="${pet === now.pet}" tabindex="${pet === now.pet ? 0 : -1}" aria-label="${words[pet]}" translate="no">${petPicture(pet, { pose: "face", collar: now.collar })}${names ? `<span aria-hidden="true">${words[pet]}</span>` : ""}</button>`).join("");
    if (had) holder.querySelector('[aria-checked="true"]').focus();
  };
  holder.addEventListener("click", ({ target }) => {
    const pet = target.closest("[role=radio]")?.dataset.pet;
    if (pet) choosePet(pet);
  });
  holder.addEventListener("keydown", (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    choosePet(PETS[(PETS.indexOf(currentPet()) + step + PETS.length) % PETS.length]);
  });
  for (const change of ["vigilia:pet", "vigilia:language"]) addEventListener(change, draw);
  draw();
}
