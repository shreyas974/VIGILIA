/**
 * What VIGILIA answers to a request it recognised. Every answer is made here from the state of this page,
 * not by the language model, so it cannot say that a sensor works, a contact was told or a journey is safe
 * when that is not known. An answer never does anything: what has an effect is a button for the person.
 *
 * state: {
 *   journey: null or { timeS, concern, asked, requested, sensors: { sound, location, motion }, lastCheck, sharing },
 *   contacts: { accepted, pending } or null (not known), micState, locationState: "granted" | "denied" | "prompt" | null,
 *   online: boolean
 * }
 */

import { LEVELS, confidenceText, reasons, trendText } from "../ui/journey.js";

const people = (n) => `${n} contact${n === 1 ? "" : "s"}`;
const minutes = (s) => `${Math.max(1, Math.round(s / 60))} min`;
/** The trend and the confidence, as the page says them. */
const sure = (concern) => {
  const { name, why } = confidenceText(concern?.confidence);
  return `Trend: ${trendText(concern?.trend)[0].toLowerCase()}. Confidence: ${name.toLowerCase()}. ${why.join(" ")}`;
};
const go = (label, href) => ({ label, href });
const press = (label, name, kind = "") => ({ label, press: name, kind });
const CALL = { label: "Call 112", href: "tel:112", kind: "danger" };

const NO_JOURNEY = "No journey is being monitored right now. VIGILIA uses sound, movement and location only while a journey you started is running.";

const PERMISSION = {
  microphone: {
    granted: "This browser allows the microphone for VIGILIA. It is used during a journey, while you hold the talk button, or while you let me listen for “Hey Vigilia”.",
    denied: "The microphone is blocked in this browser. Allow it in the site settings, then start again.",
    prompt: "The microphone has not been allowed yet. The browser asks when you start a journey.",
  },
  location: {
    granted: "This browser allows VIGILIA to use your location. It is used only while you follow it on a map or during a journey.",
    denied: "Location is blocked in this browser. Allow it in the site settings to use the map and your route.",
    prompt: "Location has not been allowed yet. The browser asks when you start a journey or open the map.",
  },
};
const UNKNOWN = "This browser does not say whether it is allowed.";

const answers = {
  help({ contacts }) {
    const who = contacts === null
      ? "I could not check your contacts."
      : contacts.accepted ? `Your request can go to ${people(contacts.accepted)} in their VIGILIA app.` : "You have no accepted contact yet, so nobody would get a request.";
    return { text: `If you are in danger, call 112 now. ${who} Nothing is sent until you press.`, actions: [CALL, press("Ask my contacts for help", "help", "primary")] };
  },
  okay({ journey }) {
    if (journey?.asked) return { text: "Good to hear. Press the button to answer the check-in, and the journey goes on.", actions: [press("I'm okay", "okay", "primary")] };
    return { text: journey ? "Good to hear. There is no check-in waiting, so there is nothing to answer." : "Good to hear. No journey is being monitored right now." };
  },
  share({ journey }) {
    if (journey?.sharing) return { text: "Your location is already shared with your accepted contacts. You can stop it at the top of the journey page." };
    if (!journey) return { text: "Your location can be shared only during a journey, together with a request for help.", actions: [go("Start a journey", "/session")] };
    return { text: "Your location goes only to accepted contacts, together with a request for help. Press to send both.", actions: [press("Ask for help and share my location", "share", "primary")] };
  },
  why({ journey }) {
    if (!journey) return { text: NO_JOURNEY };
    const from = journey.lastCheck ?? journey.concern;
    if (!from) return { text: "The journey has just started, so there is nothing to explain yet." };
    const what = journey.lastCheck ? "VIGILIA asked because of this:" : `VIGILIA has not asked you anything. The level is “${LEVELS[from.state][0]}”:`;
    return { text: `${what} ${reasons(from).join(" ")}` };
  },
  stop({ journey }) {
    if (!journey) return { text: NO_JOURNEY };
    return { text: "Press to end the journey. VIGILIA then stops listening and stops following your location.", actions: [press("End journey", "stop", "primary")] };
  },
  status({ journey, online }) {
    if (!journey) return { text: NO_JOURNEY, actions: [go("Start a journey", "/session")] };
    const level = journey.requested ? LEVELS.requested : LEVELS[journey.concern?.state ?? "insufficient"];
    return { text: `The journey has been running for ${minutes(journey.timeS)}. Level: ${level[0]}. ${sure(journey.concern)}${online ? "" : " There is no connection, so a help request cannot be sent. Calling 112 still works."}` };
  },
  start({ journey }) {
    if (journey) return { text: "A journey is already being monitored." };
    return { text: "Choose how you travel and where to, then press Start monitoring.", actions: [press("Start a journey", "start", "primary")] };
  },
  microphone({ journey, micState }) {
    if (journey) {
      if (!journey.sensors.sound) return { text: "The microphone is not used in this journey, so sounds are not noticed." };
      return { text: journey.concern?.sensors.sound ? "Yes. Sound is arriving and is judged on this device." : "The microphone is on, but no sound is arriving at the moment." };
    }
    return { text: PERMISSION.microphone[micState] ?? UNKNOWN };
  },
  location({ journey, locationState }) {
    if (journey) {
      if (!journey.sensors.location) return { text: "Location is not used in this journey." };
      return { text: journey.concern?.sensors.location ? "Yes. Your position is arriving and stays on this device." : "Location is on, but there is no steady position yet." };
    }
    return { text: PERMISSION.location[locationState] ?? UNKNOWN };
  },
  hospital: () => ({ text: "The list of hospitals is on this device and comes from OpenStreetMap. In an emergency, call 112 first.", actions: [go("Show hospitals near me", "/nearby?view=hospital"), CALL] }),
  police: () => ({ text: "The list of police stations is on this device and comes from OpenStreetMap. In an emergency, call 112 first.", actions: [go("Show police stations near me", "/nearby?view=police"), CALL] }),
  contacts({ contacts }) {
    const text = contacts === null
      ? "Your contacts could not be read right now."
      : contacts.accepted + contacts.pending ? `${contacts.accepted} accepted, ${contacts.pending} still invited. Only accepted contacts can get a request from you.` : "You have no trusted contacts yet.";
    return { text, actions: [go("Open contacts", "/contacts")] };
  },
  route: ({ journey }) => (journey
    ? { text: "Your map is on this page.", actions: [press("Show the map", "route")] }
    : { text: "There is no journey right now, so there is no route to show.", actions: [go("Plan a journey", "/session")] }),
  information: () => ({ text: "During a journey VIGILIA uses the sound level and kind, your movement, your position and speed, your route if you chose one, and whether it is dark. Weather is shown but not counted. All of it is judged on this device; recordings are never made." }),
  decides: () => ({ text: "Fixed rules decide, not a language model. Trained models turn sound, movement and your route into signs, and the rules read the signs. One odd sign is only watched. When several come together, I ask “Are you okay?” and show you the reasons." }),
  told: () => ({ text: "The red button opens your options, and nothing is sent yet. When you press to send, the request goes to your trusted contacts who accepted your invitation. Nobody calls 112 for you, so call it yourself in an emergency." }),
  place_safety: () => ({ text: "I can't tell whether a road or an area is safe or dangerous. There is no public record for Bengaluru with the time and place of incidents, so I won't guess, and I give no percentage. I can show you hospitals and police stations near you.", actions: [press("I need help", "help"), go("Open Nearby help", "/nearby")] }),
  model: () => ({ text: "I talk with Qwen3 4B, an open language model on this computer. It only does the talking. Fixed rules decide about concern and help." }),
  abilities: () => ({ text: "I am VIGILIA, a program and not a person. I can explain what VIGILIA notices, tell you the state of a journey, find a place, plan the way there, read the weather and open a page. I cannot call anyone, and I cannot tell whether a place is safe." }),
};

/** The answer to a request: { text, actions: [{ label, href } or { label, press }] }. */
export function answerTo(name, state) {
  const made = answers[name]?.(state);
  return made ? { actions: [], ...made } : { text: "I do not know that request.", actions: [] };
}

/** What the language model is told about this moment: only what the page knows. */
export function factsFor(state) {
  const { journey, contacts, online } = state;
  return [
    journey ? `A journey has been monitored for ${minutes(journey.timeS)}.` : "The person is not on a journey, and nothing is being monitored.",
    journey?.concern && `Concern level: ${LEVELS[journey.concern.state][0]}. ${reasons(journey.concern).join(" ")}`,
    contacts ? `Trusted contacts: ${contacts.accepted} accepted, ${contacts.pending} invited.` : "The trusted contacts are not known.",
    online ? "The device is online." : "The device is offline.",
  ].filter(Boolean).join(" ");
}
