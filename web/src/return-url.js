/**
 * Where an email link (verify, reset password) may send someone back to: one of VIGILIA's own
 * pages, on one of its own addresses. The address travels in the link as `continueUrl`, which
 * anyone could edit, so everything else is refused and the page falls back to its own site.
 */

const SITES = ["https://vigilia-skit.vercel.app", "https://vigilia-skit-2026.web.app", "https://vigilia-skit-2026.firebaseapp.com"];
const PAGES = ["/setup", "/login", "/app"];

/** The address to return to, without its query, or null when it is not one of ours. */
export function returnUrl(value, here) {
  let url;
  try {
    url = new URL(String(value ?? ""));
  } catch {
    return null;
  }
  const thisComputer = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.username || url.password || !PAGES.includes(url.pathname)) return null;
  return url.origin === here || SITES.includes(url.origin) || thisComputer ? url.origin + url.pathname : null;
}
