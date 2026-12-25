/**
 * The live voice conversation (voice/README.md) has a server of its own that runs only on this
 * computer. The AI Companion page offers it there; hosted copies of VIGILIA have none.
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
