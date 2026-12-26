/**
 * The companion's six animals: dog, cat, rabbit, otter, parrot and owl. Until somebody chooses, it is
 * the street dog Deepu (a deepa is a lamp), who walks along with a small lamp on its collar. three/pet.js
 * shows them in 3D; these drawings are for small places and for devices that cannot. Each is drawn on the same 320 x 285
 * stage with the same named parts (.pet-head, .pet-ear-left/right, .pet-jaw, .pet-tail, .pet-eye), so
 * the listening, thinking, talking and wagging styles work for every one of them.
 *
 * The person customises their companion: the pet, its name and its collar colour. All three are kept
 * on this device only (localStorage, `vigiliaCompanion`); they are a look, not account data.
 */

const KEY = "vigiliaCompanion";
const OLD_KEY = "vigiliaPet"; // the pet alone, before names and collars
export const NAME_MAX = 24;
/** Collar colours: [band, outline]. */
export const COLLARS = Object.freeze({ green: ["#306b59", "#183e32"], blue: ["#2f5d9e", "#1b3a66"], red: ["#a8433a", "#6e2a24"], gold: ["#c9952a", "#7d5c14"] });
export const COLLAR_NAMES = Object.freeze({
  en: { green: "Green", blue: "Blue", red: "Red", gold: "Gold" },
  kn: { green: "ಹಸಿರು", blue: "ನೀಲಿ", red: "ಕೆಂಪು", gold: "ಚಿನ್ನ" },
});
export const PETS = Object.freeze(["dog", "cat", "rabbit", "otter", "parrot", "owl"]);
const FIRST = PETS[0];
export const PET_NAMES = Object.freeze({
  en: { otter: "Otter", dog: "Dog", cat: "Cat", rabbit: "Rabbit", parrot: "Parrot", owl: "Owl" },
  kn: { otter: "ನೀರುನಾಯಿ", dog: "ನಾಯಿ", cat: "ಬೆಕ್ಕು", rabbit: "ಮೊಲ", parrot: "ಗಿಣಿ", owl: "ಗೂಬೆ" },
});
/** The dog has a name of its own until somebody gives it another. */
const DEEPU = Object.freeze({ en: "Deepu", kn: "ದೀಪು" });

/** What to call the companion: the name it was given, the dog's own, or "". */
export function calledName({ pet, name } = companion(), lang = globalThis.document?.documentElement.lang) {
  return name || (pet === FIRST ? DEEPU[lang === "kn" ? "kn" : "en"] : "");
}

/** The companion as three/world.js wants it. */
export function companionLook({ pet, collar } = companion()) {
  return { kind: pet, collar: COLLARS[collar][0] };
}

/** A pet name as typed, made safe to show: letters, digits, spaces and . ' - only, at most NAME_MAX. */
export function cleanName(name) {
  return String(name ?? "").normalize("NFC").replace(/[^\p{L}\p{M}\p{N} .'-]/gu, "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX).trim();
}

/** This device's companion: { pet, name, collar } (the dog with the green collar by default). */
export function companion() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "null") ?? { pet: localStorage.getItem(OLD_KEY) };
  } catch {
    /* storage blocked or damaged: the defaults */
  }
  return {
    pet: PETS.includes(saved.pet) ? saved.pet : FIRST,
    name: cleanName(saved.name),
    collar: saved.collar in COLLARS ? saved.collar : "green",
  };
}

export const currentPet = () => companion().pet;

/** Change part of the companion, remember it on this device, and redraw it everywhere on the page. */
export function saveCompanion(change) {
  const next = { ...companion(), ...change };
  next.pet = PETS.includes(next.pet) ? next.pet : FIRST;
  next.name = cleanName(next.name);
  next.collar = next.collar in COLLARS ? next.collar : "green";
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage blocked: this page only */
  }
  for (const holder of document.querySelectorAll("[data-pet-art]")) {
    holder.innerHTML = petSvg(next.pet, { scene: holder.dataset.petArt === "scene", className: holder.dataset.petClass || "guardian-pet", collar: next.collar });
  }
  for (const node of document.querySelectorAll("[data-pet-name]")) node.textContent = calledName(next);
  dispatchEvent(new CustomEvent("vigilia:pet", { detail: next }));
  return next;
}

export const choosePet = (kind) => saveCompanion({ pet: kind });

let serial = 0;

/** One pet as an SVG string. `scene` adds the lamp, rings and sparkles of the large view. */
export function petSvg(kind = currentPet(), { scene = false, className = "guardian-pet", collar = companion().collar } = {}) {
  const p = LOOKS[PETS.includes(kind) ? kind : FIRST];
  const [band, edge] = COLLARS[collar] ?? COLLARS.green;
  const u = `pet${++serial}`;
  const stage = scene
    ? `<ellipse cx="160" cy="132" rx="139" ry="125" fill="url(#${u}-lamp)"/>
 <circle cx="160" cy="131" r="102" fill="none" stroke="#d1af73" stroke-opacity=".37"/>
 <circle cx="160" cy="131" r="115" fill="none" stroke="#a1b794" stroke-opacity=".19"/>
 <path d="M52 140h12m-6-6v12m206-42h16m-8-8v16M107 33h9m-4.5-4.5v9" stroke="#ffe0a6" stroke-width="2" stroke-linecap="round" opacity=".66"/>`
    : "";
  return `<svg class="${className}" data-pet="${p.id}" viewBox="0 0 320 285" focusable="false" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
 <defs>
  <linearGradient id="${u}-coat" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${p.coat[0]}"/><stop offset="1" stop-color="${p.coat[1]}"/></linearGradient>
  <linearGradient id="${u}-muzzle" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${p.muzzle[0]}"/><stop offset="1" stop-color="${p.muzzle[1]}"/></linearGradient>
  <radialGradient id="${u}-lamp"><stop stop-color="#ffeaa2" stop-opacity=".36"/><stop offset="1" stop-color="#ffeaa2" stop-opacity="0"/></radialGradient>
 </defs>
 ${stage}
 <ellipse cx="162" cy="250" rx="97" ry="14" fill="#0e271d" opacity="${scene ? ".72" : ".28"}"/>
 <g class="pet-tail">${p.tail}</g>
 <path d="M105 225c0-38 24-65 54-65s55 27 55 65c0 15-16 22-54 22s-55-7-55-22z" fill="url(#${u}-coat)" stroke="${p.line}" stroke-width="3"/>
 <path d="M134 182c3 27 12 44 26 51 14-7 23-24 26-51z" fill="${p.chest}"/>
 ${p.body ?? ""}
 <path d="M104 237c0-13 9-23 22-23s21 11 21 23-43 12-43 0zm70 0c0-12 9-23 22-23 12 0 21 10 21 23 0 12-43 12-43 0z" fill="${p.paw}" stroke="${p.line}" stroke-width="3"/>
 <path d="M123 237v7m9-8v8m55-8v8m8-7v7" stroke="${p.line}" stroke-opacity=".6" stroke-width="2.5" stroke-linecap="round"/>
 <g class="pet-head">
  <path d="M114 171q46 24 91 0l-3 22q-42 19-85 0z" fill="${band}" stroke="${edge}" stroke-width="3"/>
  <path d="M160 187l12 5-1 10q-3 8-11 12-8-4-11-12l-1-10z" fill="#ffdc88" stroke="#f1ac55" stroke-width="2"/>
  <path d="m160 194 1.7 4.3 4.3 1.7-4.3 1.7-1.7 4.3-1.7-4.3-4.3-1.7 4.3-1.7z" fill="#775331"/>
  <g class="pet-ear pet-ear-left">${p.ears[0]}</g>
  <g class="pet-ear pet-ear-right">${p.ears[1]}</g>
  <path d="M96 133c0-36 27-61 63-61s63 25 63 61c0 35-24 55-63 55s-63-20-63-55z" fill="url(#${u}-coat)" stroke="${p.line}" stroke-width="3"/>
  ${p.face.replaceAll("MUZZLE", `url(#${u}-muzzle)`)}
  <g class="pet-jaw">${p.jaw}</g>
  ${p.nose.replaceAll("MUZZLE", `url(#${u}-muzzle)`)}
  <g class="pet-eye">${p.eyes}</g>
 </g>
</svg>`;
}

const roundEyes = (fill) =>
  `<ellipse cx="132" cy="126" rx="6" ry="8" fill="${fill}"/><ellipse cx="187" cy="126" rx="6" ry="8" fill="${fill}"/><circle cx="133.5" cy="123.5" r="2" fill="#ffefcc"/><circle cx="188.5" cy="123.5" r="2" fill="#ffefcc"/>`;

const LOOKS = {
  otter: {
    id: "otter", coat: ["#b07a4e", "#6b4226"], muzzle: ["#fff3dc", "#ecd0a2"], line: "#4a2d1b", chest: "#f3dcb4", paw: "#8a5a37",
    tail: `<path d="M206 230c22 2 40-8 50-26 6-11 18-9 18 3 0 26-28 44-62 40-12-2-16-16-6-17z" fill="#7a4d2e" stroke="#4a2d1b" stroke-width="3" stroke-linejoin="round"/>`,
    ears: [
      `<circle cx="104" cy="92" r="14" fill="#7a4d2e" stroke="#4a2d1b" stroke-width="3"/><circle cx="106" cy="94" r="6.5" fill="#d79f77" opacity=".85"/>`,
      `<circle cx="214" cy="92" r="14" fill="#7a4d2e" stroke="#4a2d1b" stroke-width="3"/><circle cx="212" cy="94" r="6.5" fill="#d79f77" opacity=".85"/>`,
    ],
    face: `<path d="M107 150c4-14 18-20 30-15 8 3 14 5 22 5s14-2 22-5c12-5 26 1 30 15-6 22-25 34-52 34s-46-12-52-34z" fill="MUZZLE"/>
  <path d="M121 113q8-7 16-2m45 0q8-5 16 2" fill="none" stroke="#4a2d1b" stroke-width="3" stroke-linecap="round"/>
  <path d="M130 158l-34-5m34 11-33 6m92-12 34-5m-34 11 33 6" stroke="#4a2d1b" stroke-width="1.8" stroke-linecap="round" opacity=".55"/>`,
    jaw: `<path d="M148 162q11 7 23 0-3 13-11.500 13-8.500 0-11.500-13z" fill="#5a3329"/>`,
    nose: `<path d="M146 143q13.500-7 27 0c1 7-6 11-13.500 13-7.500-2-14.500-6-13.500-13z" fill="#33211a"/><path d="M159.500 156v5m-10 0q5 4 10 0 5 4 10 0" fill="none" stroke="#4a2d1b" stroke-width="2" stroke-linecap="round"/>`,
    eyes: roundEyes("#2a1c15"),
  },
  dog: {
    id: "dog", coat: ["#ffd691", "#b46e43"], muzzle: ["#fff6db", "#efc184"], line: "#724b38", chest: "#f8d6a2", paw: "#f1be81",
    tail: `<path d="M210 218c28-8 42-23 43-43 14 7 20 27 9 45-10 15-30 23-50 20z" fill="#bd7848" stroke="#6e4838" stroke-width="3"/>`,
    ears: [
      `<path d="M110 121C89 116 68 92 72 66c27-4 58 7 69 29z" fill="#a96942" stroke="#6e4838" stroke-width="3"/><path d="M106 106C92 95 84 85 83 75c11 0 27 8 36 18z" fill="#db9869" opacity=".78"/>`,
      `<path d="M211 123c22-6 41-30 38-56-28-5-58 8-69 28z" fill="#a96942" stroke="#6e4838" stroke-width="3"/><path d="M212 106c14-11 22-21 23-31-11 0-27 8-36 18z" fill="#db9869" opacity=".78"/>`,
    ],
    face: `<path d="M102 112c6-20 24-34 44-36 8 25 1 48-21 55-10 3-19-1-23-8z" fill="#bd7948" opacity=".7"/>
  <path d="M132 137c14-6 21-5 27 0 7-5 15-6 28 0 13 6 17 15 13 24-5 13-23 17-41 17s-35-4-41-17c-4-9 1-18 14-24z" fill="MUZZLE"/>
  <path d="M120 115q8-6 15-1m48 0q8-5 15 1" fill="none" stroke="#895437" stroke-width="2.7" stroke-linecap="round"/>`,
    jaw: `<path d="M150 160q9 6 19 0-3 14-10 14-6 0-9-14z" fill="#594035"/>`,
    nose: `<path d="M146 145q13-6 26 0c1 6-5 10-13 12-7-2-13-6-13-12z" fill="#4c352c"/><path d="M159 156v5m-9-1q4 5 9 1 6 4 10-1" fill="none" stroke="#694938" stroke-width="2" stroke-linecap="round"/>`,
    eyes: roundEyes("#352c26"),
  },
  cat: {
    id: "cat", coat: ["#ffcf8a", "#d9813f"], muzzle: ["#fff8ea", "#f5dcb4"], line: "#7a4a2c", chest: "#ffe9c4", paw: "#ffe2b8",
    tail: `<path d="M212 226c30 0 44-20 38-46-4-17 6-28 17-22-1 15-7 27-5 41 4 30-21 43-50 39z" fill="#d9813f" stroke="#7a4a2c" stroke-width="3"/><path d="M247 196l10-4m-12 18l12-3" stroke="#a65a28" stroke-width="3" stroke-linecap="round"/>`,
    ears: [
      `<path d="M104 112L98 54l46 32z" fill="#d9813f" stroke="#7a4a2c" stroke-width="3" stroke-linejoin="round"/><path d="M108 100l-3-34 26 19z" fill="#f2a7a0"/>`,
      `<path d="M214 112l6-58-46 32z" fill="#d9813f" stroke="#7a4a2c" stroke-width="3" stroke-linejoin="round"/><path d="M210 100l3-34-26 19z" fill="#f2a7a0"/>`,
    ],
    face: `<path d="M148 76l4 16m7-18v18m7-16l-4 16" stroke="#a65a28" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M136 147c7-6 15-6 23-1 8-5 16-5 23 1 7 7 1 20-23 21-24-1-30-14-23-21z" fill="MUZZLE"/>
  <path d="M134 152l-32-5m32 12l-32 5m84-12l32-5m-32 12l32 5" stroke="#7a4a2c" stroke-width="2" stroke-linecap="round" opacity=".8"/>`,
    jaw: `<path d="M152 159q7 5 14 0-2 9-7 9-5 0-7-9z" fill="#5c3a30"/>`,
    nose: `<path d="M152 142h14l-7 8z" fill="#e07a72" stroke="#a65449" stroke-width="1.5" stroke-linejoin="round"/>`,
    eyes: `<ellipse cx="132" cy="126" rx="7" ry="9" fill="#5d8a3a"/><ellipse cx="187" cy="126" rx="7" ry="9" fill="#5d8a3a"/><ellipse cx="132" cy="126" rx="2.4" ry="7" fill="#1f2a17"/><ellipse cx="187" cy="126" rx="2.4" ry="7" fill="#1f2a17"/><circle cx="134" cy="122" r="1.8" fill="#fff6dc"/><circle cx="189" cy="122" r="1.8" fill="#fff6dc"/>`,
  },
  rabbit: {
    id: "rabbit", coat: ["#fff6e8", "#dcc3a0"], muzzle: ["#ffffff", "#f3e6d2"], line: "#7c5a40", chest: "#fffaf1", paw: "#fff3e2",
    tail: `<circle cx="215" cy="226" r="17" fill="#fffaf1" stroke="#7c5a40" stroke-width="3"/>`,
    ears: [
      `<path d="M128 90c-15-30-18-70-5-78 15-6 28 32 25 76z" fill="#efe0c8" stroke="#7c5a40" stroke-width="3"/><path d="M132 82c-8-24-10-52-3-58 7-2 13 26 12 56z" fill="#f5b8b0"/>`,
      `<path d="M190 90c15-30 18-70 5-78-15-6-28 32-25 76z" fill="#efe0c8" stroke="#7c5a40" stroke-width="3"/><path d="M186 82c8-24 10-52 3-58-7-2-13 26-12 56z" fill="#f5b8b0"/>`,
    ],
    face: `<ellipse cx="117" cy="146" rx="11" ry="7" fill="#f8c3bb" opacity=".6"/><ellipse cx="201" cy="146" rx="11" ry="7" fill="#f8c3bb" opacity=".6"/>
  <path d="M140 146c6-6 13-6 19-1 6-5 13-5 19 1 6 7 0 18-19 18s-25-11-19-18z" fill="MUZZLE" stroke="#e2cdb0" stroke-width="1.5"/>`,
    jaw: `<path d="M154 162h11v9q-5.5 4-11 0z" fill="#ffffff" stroke="#b49a7e" stroke-width="1.8"/>`,
    nose: `<path d="M154 143h11l-5.5 6z" fill="#e58c86" stroke="#b9645e" stroke-width="1.4" stroke-linejoin="round"/>`,
    eyes: roundEyes("#3a2a22"),
  },
  parrot: {
    id: "parrot", coat: ["#a6e57f", "#2f9b55"], muzzle: ["#ffb35c", "#f07a2c"], line: "#1f5a35", chest: "#dcf3a0", paw: "#c99b74",
    tail: `<path d="M206 222c28 2 50 14 64 36-24 6-46-4-64-20z" fill="#e5484d" stroke="#1f5a35" stroke-width="3" stroke-linejoin="round"/><path d="M210 236c22 6 38 14 48 26" stroke="#2b6fd6" stroke-width="5" stroke-linecap="round"/>`,
    body: `<path d="M108 210c10-16 26-24 40-22-12 10-18 24-18 40z" fill="#2b6fd6" opacity=".75"/>`,
    ears: [
      `<path d="M142 80c-8-22-2-42 12-48 4 18 2 34-4 50z" fill="#f2c14e" stroke="#1f5a35" stroke-width="3" stroke-linejoin="round"/>`,
      `<path d="M163 78c2-22 15-37 30-37-2 18-11 33-24 43z" fill="#e5484d" stroke="#1f5a35" stroke-width="3" stroke-linejoin="round"/>`,
    ],
    face: `<circle cx="132" cy="126" r="14" fill="#ffffff" opacity=".9"/><circle cx="187" cy="126" r="14" fill="#ffffff" opacity=".9"/>
  <path d="M140 141c10-15 32-15 40 0 4 10-3 22-20 28-6-10-16-16-20-28z" fill="MUZZLE" stroke="#a24f18" stroke-width="2.5" stroke-linejoin="round"/>`,
    jaw: `<path d="M150 158q10 10 20 0-4 12-10 13-6-1-10-13z" fill="#d1601f" stroke="#a24f18" stroke-width="2"/>`,
    nose: `<path d="M151 147q9-4 18 0" fill="none" stroke="#a24f18" stroke-width="2" stroke-linecap="round"/>`,
    eyes: `<circle cx="132" cy="126" r="7" fill="#1d1a16"/><circle cx="187" cy="126" r="7" fill="#1d1a16"/><circle cx="134" cy="123" r="2.2" fill="#fff6dc"/><circle cx="189" cy="123" r="2.2" fill="#fff6dc"/>`,
  },
  owl: {
    id: "owl", coat: ["#e9c08a", "#8c5a35"], muzzle: ["#ffc14d", "#e8932a"], line: "#5a3a24", chest: "#f6dfb6", paw: "#e8a23e",
    tail: `<path d="M200 232l34 8-10-24z" fill="#8c5a35" stroke="#5a3a24" stroke-width="3" stroke-linejoin="round"/>`,
    body: `<path d="M140 200q6 6 12 0m8 0q6 6 12 0m-26 14q6 6 12 0m8 0q6 6 12 0" fill="none" stroke="#b6874f" stroke-width="2.5" stroke-linecap="round"/>`,
    ears: [
      `<path d="M108 102L94 58l38 27z" fill="#8c5a35" stroke="#5a3a24" stroke-width="3" stroke-linejoin="round"/>`,
      `<path d="M210 102l14-44-38 27z" fill="#8c5a35" stroke="#5a3a24" stroke-width="3" stroke-linejoin="round"/>`,
    ],
    face: `<circle cx="131" cy="125" r="28" fill="#fbe7c6" stroke="#c99a62" stroke-width="2"/><circle cx="188" cy="125" r="28" fill="#fbe7c6" stroke="#c99a62" stroke-width="2"/>`,
    jaw: `<path d="M155 157q4 5 8 0-2 7-4 7-2 0-4-7z" fill="#c9771f"/>`,
    nose: `<path d="M151 141h17l-8.5 16z" fill="MUZZLE" stroke="#a5611a" stroke-width="2" stroke-linejoin="round"/>`,
    eyes: `<circle cx="131" cy="124" r="14" fill="#ffcf3d" stroke="#5a3a24" stroke-width="2"/><circle cx="188" cy="124" r="14" fill="#ffcf3d" stroke="#5a3a24" stroke-width="2"/><circle cx="131" cy="124" r="7.5" fill="#2b2018"/><circle cx="188" cy="124" r="7.5" fill="#2b2018"/><circle cx="134" cy="120" r="2.4" fill="#fff6dc"/><circle cx="191" cy="120" r="2.4" fill="#fff6dc"/>`,
  },
};
