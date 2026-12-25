// A short status message at the bottom of the screen, shared by every page (no other imports,
// so public pages can use it without loading Firebase).

let toastTimer;
const ERROR_HINT = /error|fail|could not|couldn't|blocked|denied|enter |not verified|missing|wrong|invalid|unable|outside/i;

/** A short message at the bottom of the screen (read out by screen readers). */
export function toast(message) {
  let box = document.querySelector(".toast");
  if (!box) {
    box = document.createElement("div");
    box.className = "toast";
    box.setAttribute("role", "status");
    document.body.append(box);
  }
  const text = String(message ?? "");
  box.textContent = text;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    box.hidden = true;
  }, 5000);
  dispatchEvent(new CustomEvent("vigilia:toast", { detail: { message: text, kind: ERROR_HINT.test(text) ? "error" : "success" } }));
}
