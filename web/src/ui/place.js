/**
 * The band of harbour at the top of a signed-in page: the place that page stands for, at the real hour and
 * in the real weather, with the companion in it. When the band is out of sight, the same picture becomes
 * the companion's round window in the corner. Without 3D a still picture and the drawn pet take over.
 */
import { t } from "../i18n.js";
import { mountHarbour } from "./living.js";

/** Which place of the harbour each page is (VIEWS in three/places.js). */
const PLACE = { sessions: "session", setup: "session", contacts: "contacts", invite: "contacts", activity: "activity", nearby: "nearby", research: "research", help: "help", settings: "settings" };
const TALK = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 1 0 14 0M12 18v4m-3 0h6"/></svg>';

/**
 * @param dock what mountCompanionDock() returned
 * @returns { begin() } to call once somebody is signed in, or null when the page has no band
 */
export function mountPlace(page, dock) {
  const band = document.querySelector(".scene.band");
  if (!band || !PLACE[page]) return null;
  const slot = document.createElement("div");
  slot.className = "scene-slot band-slot";
  const heading = document.querySelector("main .workspace-heading");
  heading.after(slot);
  let harbour = null, away = false;

  const talk = document.createElement("button");
  talk.type = "button";
  talk.innerHTML = TALK;
  talk.onclick = () => dock?.setOpen(true, talk);
  const label = () => {
    talk.title = t("Talk to the companion");
    talk.setAttribute("aria-label", talk.title);
  };

  /** The band, or the round window once less than a third of the band can be seen. */
  function show() {
    const scene = harbour?.scene ?? null, art = dock?.art;
    dock?.dock.classList.toggle("is-beside", Boolean(scene) && !away);
    talk.hidden = !scene; // otherwise the drawn pet is there to be touched
    art?.classList.toggle("is-live", Boolean(scene) && away);
    if (!scene || !art) return;
    scene.look(away ? "face" : PLACE[page], away ? art : band);
  }
  new IntersectionObserver((entries) => {
    const next = entries.at(-1).intersectionRatio < 0.3;
    if (next === away) return;
    away = next;
    show();
  }, { rootMargin: "-80px 0px 0px", threshold: [0.3] }).observe(band);

  return {
    begin() {
      harbour = mountHarbour(band, {
        page: PLACE[page],
        touched(kind) {
          if (kind !== "keeper") return false;
          dock?.setOpen(true, talk);
          return true;
        },
        opened: show,
        closed: show,
      });
      slot.querySelector(".scene-tools")?.prepend(talk);
      label();
      show();
      addEventListener("vigilia:language", label);
      addEventListener("vigilia:walk-state", ({ detail }) => {
        document.body.classList.toggle("no-band", detail.active);
        harbour.hold(detail.active); // nothing moves while VIGILIA is listening on a walk
      });
    },
  };
}
