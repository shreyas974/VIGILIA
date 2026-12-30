/**
 * The large companion on the Overview and on its own page: a still picture first, then the live clay figure over it
 * (../three/companion.js) once the page has settled. Both show what the assistant really does; what they play on top
 * is in pet-life.js.
 */

import { stillness, wants3d } from "./graphics.js";
import { companion, petPicture, showPose } from "./pets.js";
import { enliven } from "./pet-life.js";
import { followMoods } from "./pet-moods.js";

/** Without 3D the picture itself moves a little (companion.css), and shows the pose that fits best. */
const POSE_OF = { laugh: "happy", giggle: "happy", dance: "happy", jump: "happy", wave: "happy", spin: "happy", tilt: "listening", look: "thinking", yawn: "resting", cry: "resting", sad: "resting" };
export function pictureActor(holder, poseNow = () => "idle") {
  const still = stillness();
  let round = 0;
  return {
    async act(name) {
      if (still.matches) return false;
      const mine = (round += 1), clay = holder.querySelector(".clay");
      await showPose(holder, POSE_OF[name] ?? "idle");
      clay?.setAttribute("data-move", ["cry", "sad", "yawn"].includes(name) ? "droop" : ["startled", "sneeze", "jump"].includes(name) ? "leap" : "sway");
      await new Promise((go) => setTimeout(go, 1800));
      clay?.removeAttribute("data-move");
      if (mine !== round) return false;
      showPose(holder, poseNow());
      return true;
    },
  };
}

/** @param host a square element · @param page its name for the tour · @param liveNode where a screen reader is told what the pet does */
export function mountStage(host, { page, liveNode = null } = {}) {
  let live = null, pose = "idle";
  const still = document.createElement("div");
  still.className = "stage-still";
  host.append(still);
  const picture = pictureActor(still, () => pose);
  const draw = () => {
    const { pet, collar } = companion();
    still.innerHTML = petPicture(pet, { pose, collar });
    live?.pet(pet, collar);
  };
  draw();
  addEventListener("vigilia:pet", draw);
  addEventListener("storage", ({ key }) => key === "vigiliaCompanion" && draw());
  followMoods({ pet: host, liveNode, show(next) {
    pose = next;
    showPose(still, next);
    live?.pose(next);
  } });
  enliven({ host, page, actor: () => live ?? picture, pet: () => companion().pet });
  // data-drawn says what was decided: "live" (3D) or "picture" (no graphics chip, motion off, too slow, or 3D failed).
  wants3d().then(async (yes) => {
    if (!yes) return;
    const { mountCompanion } = await import("../three/companion.js"), { pet, collar } = companion();
    live = await mountCompanion(host, { pet, collar });
    live?.pose(pose);
    const now = companion();
    if (now.pet !== pet || now.collar !== collar) live?.pet(now.pet, now.collar); // chosen meanwhile
  }).catch(() => {}) // the picture stays
    .finally(() => (host.dataset.drawn = live ? "live" : "picture"));
}
