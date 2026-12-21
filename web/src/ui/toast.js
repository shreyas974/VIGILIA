// A short status message at the bottom of the screen, shared by every page (no other imports,
// so public pages can use it without loading Firebase).

let toastTimer;
/** A short message at the bottom of the screen (read out by screen readers). */
export function toast(message) {
  let box = document.querySelector(".toast");
  if (!box) {
    box = document.createElement("div");
    box.className = "toast";
    box.setAttribute("role", "status");
    document.body.append(box);
  }
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    box.hidden = true;
  }, 5000);
}
