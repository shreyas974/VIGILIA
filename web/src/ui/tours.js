/**
 * The pet's tours of the website: a person says what they need, and the pet walks to the parts of the pages that are
 * for it. A stop is { page, at, say: [en, kn] }: `at` finds the part, the first one that is there and shown. There is
 * no stop on the pages of a journey or in Help, because no pet goes there; the last stop may lead to one with `go`.
 * The Kannada has not been checked by a speaker yet.
 */

/** Where the running tour is kept from page to page: { id, at }. */
export const TOUR_KEY = "vigiliaTour";
/** The address of each page a tour can visit. */
export const PLACES = Object.freeze({ front: "/", home: "/app", assistant: "/assistant", contacts: "/contacts", nearby: "/nearby", insights: "/insights", activity: "/activity", research: "/research", settings: "/settings" });

const HELP = (page) => ({ page, at: "#top-help", say: ["This red button is on every page. It works without me, and it opens the ways to get help.", "ಈ ಕೆಂಪು ಬಟನ್ ಎಲ್ಲಾ ಪುಟಗಳಲ್ಲೂ ಇದೆ. ನಾನಿಲ್ಲದೆಯೂ ಕೆಲಸ ಮಾಡುತ್ತದೆ, ಸಹಾಯ ಪಡೆಯುವ ದಾರಿಗಳನ್ನು ತೆರೆಯುತ್ತದೆ."] });
const INVITE = { page: "contacts", at: "#invite-panel, #add", say: ["Invite somebody you trust here. They can get a help request only after they accept.", "ನಿಮಗೆ ನಂಬಿಕೆ ಇರುವವರನ್ನು ಇಲ್ಲಿ ಆಹ್ವಾನಿಸಿ. ಅವರು ಒಪ್ಪಿದ ಮೇಲೆ ಮಾತ್ರ ಸಹಾಯ ವಿನಂತಿ ತಲುಪುತ್ತದೆ."] };
const PLACES_NEAR = { page: "nearby", at: ".nearby-toolbar", say: ["Choose hospitals, police stations or pharmacies. The places come from OpenStreetMap, and some may be missing.", "ಆಸ್ಪತ್ರೆ, ಪೊಲೀಸ್ ಠಾಣೆ ಅಥವಾ ಔಷಧಿ ಅಂಗಡಿ ಆಯ್ಕೆಮಾಡಿ. ಸ್ಥಳಗಳು OpenStreetMap‌ನಿಂದ ಬಂದಿವೆ, ಕೆಲವು ಇಲ್ಲದಿರಬಹುದು."] };
const START = { page: "home", at: "#walk-start", say: ["Every journey starts with this button. It asks one thing at a time: where to, who to tell, which sensors.", "ಪ್ರತಿ ಪ್ರಯಾಣ ಈ ಬಟನ್‌ನಿಂದ ಶುರು. ಒಂದೊಂದಾಗಿ ಕೇಳುತ್ತದೆ: ಎಲ್ಲಿಗೆ, ಯಾರಿಗೆ ತಿಳಿಸಬೇಕು, ಯಾವ ಸೆನ್ಸರ್."] };

const ASK = { page: "front", at: "#ask", say: ["Type a question here. The answers come from what this page really knows.", "ಇಲ್ಲಿ ಪ್ರಶ್ನೆ ಬರೆಯಿರಿ. ಈ ಪುಟಕ್ಕೆ ನಿಜವಾಗಿ ಗೊತ್ತಿರುವುದರಿಂದ ಉತ್ತರ ಬರುತ್ತದೆ."] };
const NOTICES = { page: "front", at: ".notice-cards", say: ["Sound, movement and route. VIGILIA notices these three on a walk, and only after you press Start.", "ಶಬ್ದ, ಚಲನೆ ಮತ್ತು ಮಾರ್ಗ. ನಡೆಯುವಾಗ VIGILIA ಗಮನಿಸುವುದು ಈ ಮೂರನ್ನು, ಅದೂ ನೀವು ಪ್ರಾರಂಭ ಒತ್ತಿದ ಮೇಲೆ."] };
const PRACTICE = { page: "front", at: ".walk-tray", say: ["Press Start, Check in and Arrive to see how a walk feels. Nothing is recorded here.", "ನಡಿಗೆ ಹೇಗಿರುತ್ತದೆ ಎಂದು ನೋಡಲು ಈ ಮೂರು ಬಟನ್ ಒತ್ತಿ. ಇಲ್ಲಿ ಏನೂ ದಾಖಲಾಗುವುದಿಲ್ಲ."] };
const LEVELS = { page: "front", at: ".track", say: ["One small sign is only watched. When several come together, VIGILIA asks “Are you okay?”. Press a number to read more.", "ಒಂದು ಸಣ್ಣ ಸೂಚನೆಯನ್ನು ಗಮನಿಸಲಾಗುತ್ತದೆ ಅಷ್ಟೇ. ಹಲವು ಒಟ್ಟಿಗೆ ಬಂದರೆ VIGILIA “ನೀವು ಚೆನ್ನಾಗಿದ್ದೀರಾ?” ಎಂದು ಕೇಳುತ್ತದೆ. ಹೆಚ್ಚು ಓದಲು ಸಂಖ್ಯೆ ಒತ್ತಿ."] };
const PRIVATE = { page: "front", at: ".private-cols", say: ["What stays on your device, what is kept in your account, and what leaves only when you press.", "ನಿಮ್ಮ ಸಾಧನದಲ್ಲಿ ಉಳಿಯುವುದು, ಖಾತೆಯಲ್ಲಿ ಇಡುವುದು, ಮತ್ತು ನೀವು ಒತ್ತಿದಾಗ ಮಾತ್ರ ಹೊರಗೆ ಹೋಗುವುದು."] };
const FAILED = { page: "front", at: ".missed", say: ["We also show what did not work. Even I had to read this twice.", "ಕೆಲಸ ಮಾಡದೇ ಇದ್ದುದನ್ನೂ ತೋರಿಸುತ್ತೇವೆ. ನಾನೂ ಇದನ್ನು ಎರಡು ಸಲ ಓದಬೇಕಾಯಿತು."] };
const TABLE = { page: "front", at: "#models", say: ["Every model and its test result. They were tested on recordings, never on real emergencies.", "ಪ್ರತಿ ಮಾದರಿ ಮತ್ತು ಅದರ ಪರೀಕ್ಷಾ ಫಲಿತಾಂಶ. ದಾಖಲೆಗಳ ಮೇಲೆ ಪರೀಕ್ಷಿಸಲಾಗಿದೆ, ನಿಜವಾದ ತುರ್ತು ಪರಿಸ್ಥಿತಿಯಲ್ಲಿ ಎಂದಿಗೂ ಅಲ್ಲ."] };
const JOIN = { page: "front", at: "#end-start", say: ["That was all. With an account you can plan a real walk and invite your contacts. My paws are tired.", "ಇಷ್ಟೇ. ಖಾತೆ ಇದ್ದರೆ ನಿಜವಾದ ನಡಿಗೆ ಯೋಜಿಸಿ, ಸಂಪರ್ಕಗಳನ್ನು ಆಹ್ವಾನಿಸಬಹುದು. ನನ್ನ ಕಾಲು ಸೋತಿದೆ."] };

/** need -> its words on the button, and its stops. */
export const TOURS = Object.freeze({
  walk: { name: ["Get ready to walk", "ನಡೆಯಲು ಸಿದ್ಧವಾಗಿ"], stops: [START,
    { page: "home", at: "#ready", say: ["Here you see what works on this device before you go.", "ಹೊರಡುವ ಮೊದಲು ಈ ಸಾಧನದಲ್ಲಿ ಏನು ಕೆಲಸ ಮಾಡುತ್ತದೆ ಎಂದು ಇಲ್ಲಿ ಕಾಣುತ್ತದೆ."] },
    HELP("home"), INVITE,
    { ...INVITE, at: ".contact-board > .panel", say: ["The journey page has no pet, so nothing distracts you. I wait here and guard the biscuits.", "ಪ್ರಯಾಣದ ಪುಟದಲ್ಲಿ ಸಾಕುಪ್ರಾಣಿ ಇರುವುದಿಲ್ಲ, ನಿಮ್ಮ ಗಮನ ಬೇರೆಡೆ ಹೋಗದಿರಲಿ ಎಂದು. ನಾನು ಇಲ್ಲೇ ಬಿಸ್ಕತ್ತು ಕಾಯುತ್ತೇನೆ."], go: ["/session", "Go to the journey page", "ಪ್ರಯಾಣದ ಪುಟಕ್ಕೆ ಹೋಗಿ"] }] },
  people: { name: ["Add someone I trust", "ನಂಬಿಕೆಯವರನ್ನು ಸೇರಿಸಿ"], stops: [INVITE,
    { page: "contacts", at: ".contact-board > .panel", say: ["Everyone you invited stands here, with who has accepted and who has not yet.", "ನೀವು ಆಹ್ವಾನಿಸಿದವರೆಲ್ಲ ಇಲ್ಲಿದ್ದಾರೆ: ಯಾರು ಒಪ್ಪಿದ್ದಾರೆ, ಯಾರು ಇನ್ನೂ ಇಲ್ಲ."] },
    { page: "contacts", at: "[aria-labelledby=guard-title]", say: ["And here are the people who chose you. When one of them asks for help, it shows on this page.", "ನಿಮ್ಮನ್ನು ಆಯ್ಕೆ ಮಾಡಿದವರು ಇಲ್ಲಿದ್ದಾರೆ. ಅವರಲ್ಲಿ ಯಾರಾದರೂ ಸಹಾಯ ಕೇಳಿದರೆ ಈ ಪುಟದಲ್ಲಿ ಕಾಣುತ್ತದೆ."] },
    HELP("contacts")] },
  near: { name: ["Find help nearby", "ಹತ್ತಿರದ ಸಹಾಯ ಹುಡುಕಿ"], stops: [PLACES_NEAR,
    { page: "nearby", at: "#locate", say: ["This button asks your browser where you are. The position stays on this device.", "ನೀವು ಎಲ್ಲಿದ್ದೀರಿ ಎಂದು ಈ ಬಟನ್ ಬ್ರೌಸರ್ ಅನ್ನು ಕೇಳುತ್ತದೆ. ಸ್ಥಾನ ಈ ಸಾಧನದಲ್ಲೇ ಉಳಿಯುತ್ತದೆ."] },
    { page: "nearby", at: "#places", say: ["The nearest ones stand first. I already asked: none of them sells carrots.", "ಹತ್ತಿರದವು ಮೊದಲು. ನಾನು ಆಗಲೇ ಕೇಳಿದೆ: ಯಾರೂ ಕ್ಯಾರೆಟ್ ಮಾರುವುದಿಲ್ಲ."] },
    HELP("nearby")] },
  how: { name: ["How it decides", "ಅದು ಹೇಗೆ ನಿರ್ಧರಿಸುತ್ತದೆ"], stops: [
    { page: "insights", at: "[aria-labelledby=last-title]", say: ["After a journey you can see here which signs were noticed and why VIGILIA asked you.", "ಪ್ರಯಾಣದ ನಂತರ ಯಾವ ಸೂಚನೆಗಳು ಕಂಡವು ಮತ್ತು VIGILIA ನಿಮ್ಮನ್ನು ಏಕೆ ಕೇಳಿತು ಎಂದು ಇಲ್ಲಿ ಕಾಣುತ್ತದೆ."] },
    { page: "insights", at: "[aria-labelledby=models-title]", say: ["These models give the signs. Fixed rules choose the level. I have no vote, I only have paws.", "ಈ ಮಾದರಿಗಳು ಸೂಚನೆ ಕೊಡುತ್ತವೆ. ಸ್ಥಿರ ನಿಯಮಗಳು ಮಟ್ಟ ಆಯ್ಕೆಮಾಡುತ್ತವೆ. ನನಗೆ ಮತವಿಲ್ಲ, ಪಂಜ ಮಾತ್ರ ಇದೆ."] },
    { page: "research", at: "#objectives", say: ["The full test results, also the bad ones. Bring tea.", "ಪೂರ್ಣ ಪರೀಕ್ಷಾ ಫಲಿತಾಂಶಗಳು, ಕೆಟ್ಟವೂ ಸೇರಿ. ಚಹಾ ತನ್ನಿ."] }] },
  all: { name: ["Show me everything", "ಎಲ್ಲವನ್ನೂ ತೋರಿಸಿ"], stops: [START, HELP("home"),
    { page: "assistant", at: ".assistant-panel", say: ["Ask or type here. It can prepare things for you, and you press the last button yourself.", "ಇಲ್ಲಿ ಕೇಳಿ ಅಥವಾ ಬರೆಯಿರಿ. ಅದು ಸಿದ್ಧಪಡಿಸುತ್ತದೆ, ಕೊನೆಯ ಬಟನ್ ನೀವೇ ಒತ್ತುತ್ತೀರಿ."] },
    INVITE, PLACES_NEAR,
    { page: "insights", at: "[aria-labelledby=last-title]", say: ["Here you see why VIGILIA asked you something on your last journey.", "ಕಳೆದ ಪ್ರಯಾಣದಲ್ಲಿ VIGILIA ನಿಮ್ಮನ್ನು ಏಕೆ ಕೇಳಿತು ಎಂದು ಇಲ್ಲಿ ಕಾಣುತ್ತದೆ."] },
    { page: "activity", at: "#records, #empty", say: ["All your saved journeys. No sound and no path is in here.", "ಉಳಿಸಿದ ಎಲ್ಲಾ ಪ್ರಯಾಣಗಳು. ಇದರಲ್ಲಿ ಶಬ್ದವೂ ಇಲ್ಲ, ಹಾದಿಯೂ ಇಲ್ಲ."] },
    { page: "settings", at: ".preferences-layout > .segments", say: ["Language, privacy, reply times, and my collar. The collar is the important one.", "ಭಾಷೆ, ಗೌಪ್ಯತೆ, ಉತ್ತರದ ಸಮಯ, ಮತ್ತು ನನ್ನ ಕೊರಳಪಟ್ಟಿ. ಮುಖ್ಯವಾದುದು ಕೊರಳಪಟ್ಟಿ."] }] },
  what: { visitor: true, name: ["What does it do?", "ಇದು ಏನು ಮಾಡುತ್ತದೆ?"], stops: [NOTICES, PRACTICE, LEVELS, JOIN] },
  keeps: { visitor: true, name: ["What does it keep about me?", "ನನ್ನ ಬಗ್ಗೆ ಏನು ಇಟ್ಟುಕೊಳ್ಳುತ್ತದೆ?"], stops: [PRIVATE, NOTICES] },
  proof: { visitor: true, name: ["How well does it work?", "ಎಷ್ಟು ಚೆನ್ನಾಗಿ ಕೆಲಸ ಮಾಡುತ್ತದೆ?"], stops: [FAILED, TABLE, LEVELS] },
  round: { visitor: true, name: ["Show me everything", "ಎಲ್ಲವನ್ನೂ ತೋರಿಸಿ"], stops: [ASK, NOTICES, PRACTICE, LEVELS, PRIVATE, FAILED, JOIN] },
});

/**
 * Which tours to offer, the most useful first: without a contact who accepted, that comes first.
 * @param known what the app has read: { accepted } or null while it does not know
 */
export function offerFor(page, known = null) {
  const list = Object.keys(TOURS).filter((id) => Boolean(TOURS[id].visitor) === (page === "front"));
  return known?.accepted === 0 ? ["people", ...list.filter((id) => id !== "people")] : list;
}

/** The words around a tour. */
export const WORDS = Object.freeze({
  hello: ["Hello, I am your companion. What do you need today?", "ನಮಸ್ಕಾರ, ನಾನು ನಿಮ್ಮ ಸಂಗಾತಿ. ಇಂದು ನಿಮಗೆ ಏನು ಬೇಕು?"],
  helloNamed: ["Hello, I am {name}. What do you need today?", "ನಮಸ್ಕಾರ, ನಾನು {name}. ಇಂದು ನಿಮಗೆ ಏನು ಬೇಕು?"],
  no: ["Not now", "ಈಗ ಬೇಡ"], next: ["Next", "ಮುಂದೆ"], back: ["Back", "ಹಿಂದೆ"], stop: ["Stop the tour", "ಪರಿಚಯ ನಿಲ್ಲಿಸಿ"], done: ["Done", "ಮುಗಿಯಿತು"],
  hush: ["No more jokes", "ತಮಾಷೆ ಸಾಕು"], close: ["Close", "ಮುಚ್ಚಿ"], of: ["{n} of {all}", "{all} ರಲ್ಲಿ {n}"], label: ["Tour with your companion", "ನಿಮ್ಮ ಸಂಗಾತಿಯೊಂದಿಗೆ ಪರಿಚಯ"],
});

/* ---------- Where a bubble may stand ---------- */

export const EDGE = 12;
const GAP = 18;
export const meets = (a, b, air = 6) => a.left < b.right + air && a.right > b.left - air && a.top < b.bottom + air && a.bottom > b.top - air;
/**
 * A place for a box of `size` beside `near`, inside `view` and on none of `keep`, or null when there is none.
 * All are { left, top, right, bottom }; the answer is { left, top, side }.
 */
export function placeBeside(near, size, view, keep = []) {
  const middle = (near.left + near.right) / 2 - size.width / 2, level = (near.top + near.bottom) / 2 - size.height / 2;
  const tries = [
    ["above", middle, near.top - GAP - size.height], ["below", middle, near.bottom + GAP], ["right", near.right + GAP, level], ["left", near.left - GAP - size.width, level],
    ["above", near.left, near.top - GAP - size.height], ["above", near.right - size.width, near.top - GAP - size.height], ["below", near.left, near.bottom + GAP], ["below", near.right - size.width, near.bottom + GAP],
    ["right", near.right + GAP, near.top], ["left", near.left - GAP - size.width, near.top], ["right", near.right + GAP, near.bottom - size.height], ["left", near.left - GAP - size.width, near.bottom - size.height],
  ];
  for (const [side, x, y] of tries) {
    const left = Math.max(view.left + EDGE, Math.min(view.right - EDGE - size.width, x)), top = Math.max(view.top + EDGE, Math.min(view.bottom - EDGE - size.height, y));
    const box = { left, top, right: left + size.width, bottom: top + size.height };
    if (left >= view.left && top >= view.top && !meets(box, near, 0) && !keep.some((other) => meets(box, other))) return { left, top, side };
  }
  return null;
}
