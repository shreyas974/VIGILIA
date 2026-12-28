/**
 * The large companion on the Overview and on its own page: a still picture first, then the live clay figure over it
 * (../three/companion.js) once the page has settled. Both show what the assistant really does.
 */

import { wants3d } from "./graphics.js";
import { companion, petPicture, showPose } from "./pets.js";
import { followMoods } from "./pet-moods.js";

/** @param host a square element · @param liveNode where a screen reader is told what the pet does */
export function mountStage(host, { liveNode = null } = {}) {
  let live = null, pose = "idle";
  const still = document.createElement("div");
  still.className = "stage-still";
  host.append(still);
  const draw = () => {
    const { pet, collar } = companion();
    still.innerHTML = petPicture(pet, { pose, collar });
    live?.pet(pet, collar);
  };
  draw();
  addEventListener("vigilia:pet", draw);
  addEventListener("storage", ({ key }) => key === "vigiliaCompanion" && draw());
  const moods = followMoods({ pet: host, liveNode, show(next) {
    pose = next;
    showPose(still, next);
    live?.pose(next);
  } });
  host.addEventListener("click", moods.greet);
  wants3d().then(async (yes) => {
    if (!yes) return;
    const { mountCompanion } = await import("../three/companion.js"), { pet, collar } = companion();
    live = await mountCompanion(host, { pet, collar });
    live?.pose(pose);
    const now = companion();
    if (now.pet !== pet || now.collar !== collar) live?.pet(now.pet, now.collar); // chosen meanwhile
  }).catch(() => {}); // the picture stays
}
