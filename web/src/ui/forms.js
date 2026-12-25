/**
 * Handle a form's submit in script.
 *
 * On a slow connection a form can be pressed before the script that handles it has loaded.
 * transitions.js then holds it back, because sent the browser's own way it would put what was
 * typed (a password too) in the page's address. That press counts as soon as the script is here.
 */
export function onSubmit(form, handler) {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    return handler(event);
  });
  if (form.dataset.early === undefined) return;
  delete form.dataset.early;
  form.removeAttribute("aria-busy");
  form.requestSubmit();
}
