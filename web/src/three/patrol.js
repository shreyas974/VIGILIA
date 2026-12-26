/** Moves the keeper between places of the harbour: out of sight, or, far away, in a blink. */
import { Vector3 } from "/vendor/three/three.js";
import { motionAllowed } from "./quality.js";

/** Places the keeper stands at besides the jetty: beside the door and up on the lighthouse. */
export const PORCH = Object.freeze([6.35, 3.22, -3.95]);
/** From this many metres away it may slip to its next place while it is still in the picture. */
const FAR = 11, OUT = 160, IN = 260;

export function createPatrol(world) {
  const eye = new Vector3(), spot = {};
  let waiting = null, since = 0, slipped = 0;
  const seen = () => {
    const k = world.keeper;
    if (!k) return false;
    world.spot(k.head(eye), spot);
    const { width, height } = world.stage.size;
    return spot.front && spot.x > -80 && spot.x < width + 80 && spot.y > -80 && spot.y < height + 160;
  };
  const patrol = {
    get waiting() {
      return Boolean(waiting);
    },
    /** Be at `position` as soon as nobody is looking, then call `then`. */
    appear(position, yaw, then) {
      waiting = { position, yaw, then };
      since = performance.now();
    },
    stay() {
      waiting = null;
    },
    /** Call once for each picture. */
    tick() {
      const k = world.keeper;
      if (!k) return;
      const now = performance.now();
      if (waiting && !slipped && now - since > 500 && k.root.position.distanceTo(world.camera.position) > FAR && seen()) slipped = now;
      if (waiting && (slipped ? now - slipped >= OUT : !seen() || !motionAllowed())) {
        const { position, yaw, then } = waiting;
        waiting = null;
        k.place(position, yaw);
        then?.();
      }
      if (slipped) {
        const t = now - slipped, size = t < OUT ? 1 - t / OUT : (t - OUT) / IN;
        k.root.scale.setScalar(Math.min(1, Math.max(0.01, size)));
        if (t >= OUT + IN) slipped = 0;
      }
      // it looks at the visitor, or at what they point at, unless they are behind it
      const { position } = world.camera, facing = Math.cos(k.root.rotation.y - Math.atan2(position.x - k.root.position.x, position.z - k.root.position.z));
      k.look(patrol.gaze ?? (facing > 0.1 ? (world.eyes ?? position) : null));
    },
    /** A point it looks at instead of the visitor, or null. */
    gaze: null,
  };
  return patrol;
}
