// Bounded timing preference only; cannot start a walk or activate permissions.
export const WALK_MINUTES = Object.freeze([5, 10, 20]);

export function requestedCheckIn(phrase) {
  if (/\b(?:no|not|don t|dont|do not|never|cancel|skip|without)\b/.test(phrase)) return null;
  const command = /\b(?:check on me|check in with me|check in|ask if i am okay|ask if i m okay) (?:in|after) (5|10|20|five|ten|twenty) (?:minutes?|mins?)\b/g;
  const matches = [...phrase.matchAll(command)];
  if (matches.length !== 1 || /\b(?:or|and) (?:\d+|five|ten|twenty)\b/.test(phrase)) return null;
  const value = matches[0][1];
  return { five: 5, ten: 10, twenty: 20 }[value] ?? Number(value);
}
export function readCheckIn(search) {
  const wanted = new URLSearchParams(search).getAll("checkin");
  return wanted.length === 1 ? WALK_MINUTES.find((m) => String(m) === wanted[0]) ?? null : null;
}
