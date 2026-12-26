/**
 * Which request a sentence makes, from the same list of patterns as the voice service
 * (requests.json, read by voice/intents.py). Used for typed requests when that service is not there.
 * No model is involved: a sentence that fits no pattern is no request.
 */

/** @param list the content of requests.json */
export function recogniser({ requests, urgent }) {
  const compiled = Object.entries(requests).map(([name, { pattern }]) => [name, new RegExp(pattern, "iu")]);
  const danger = new RegExp(urgent, "iu"), places = compiled.filter(([name]) => name === "hospital" || name === "police");
  return (sentence) => {
    const said = sentence.replaceAll("’", "'").trim();
    // "Where is the police station" is a place to find, unless the person also says they need help.
    const order = danger.test(said) ? compiled : [...places, ...compiled];
    return order.find(([, pattern]) => pattern.test(said))?.[0] ?? null;
  };
}

let loading = null;
/** The recogniser, once the list has been fetched. */
export const loadRecogniser = () => (loading ??= fetch("/src/assistant/requests.json", { credentials: "same-origin" })
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error("The assistant's list of requests could not be loaded."))))
  .then(recogniser)
  .catch((error) => {
    loading = null;
    throw error;
  }));
