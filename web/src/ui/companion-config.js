/**
 * Live AI Companion server URL. Set to the local server when running locally, and empty in
 * production unless configured. Kept separate from firebase-config.js so shell navigation can
 * switch cleanly between the hosted conversation link and the built-in Guide panel.
 */

export function companionUrlFor(hostname = globalThis.location?.hostname ?? "") {
  return hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "localhost"
    ? "http://127.0.0.1:5160"
    : "";
}

export const COMPANION_URL = companionUrlFor();

/** Build the companion conversation URL with the device's chosen pet, collar and optional name. */
export function companionConversationHref(baseUrl, { pet, collar, name } = {}) {
  if (!baseUrl) return "";
  const params = new URLSearchParams({ pet, collar, ...(name ? { name } : {}) });
  return `${baseUrl.replace(/\/+$/, "")}/conversation?${params}`;
}

/** Sidebar "AI Companion" link target: local server when set, otherwise the hosted /companion page. */
export function companionNavHref(baseUrl, petState) {
  return baseUrl ? companionConversationHref(baseUrl, petState) : "/companion";
}
