/**
 * What the companion shows for each thing it is really doing. No DOM and no three.js in here: the 3D
 * keeper, the small companion on every page and the tests all use the same list.
 */

const CONFUSED = new Set(["notUnderstood", "voice.denied", "voice.nomatch", "voice.installFailed"]);

const FEELINGS = Object.freeze({ petted: "petted", dizzy: "petted", celebrate: "celebrating", worried: "error", sleep: "sleeping", yawn: "yawning" });
/** What happens around it (a mood of ui/companion-dock.js) as a key of STATES in three/keeper.js, or null. */
export const sceneFeeling = (mood) => FEELINGS[mood] ?? null;

/** A Guide state (guide/controller.js) as a key of STATES in three/keeper.js, or null for nothing special. */
export function sceneMood(state) {
  if (!state) return null;
  if (state.phase === "listening") return "listening";
  if (state.phase === "emergency") return "warning";
  if (state.speaking) return "speaking";
  if (state.thinking || state.message === "talk.checking" || state.voice === "downloading") return "thinking";
  if (state.message === "choose") return "thinking"; // "Which one did you mean?"
  if (state.message === "done") return "celebrating";
  if (state.phase === "blocked" || CONFUSED.has(state.message)) return "error";
  if (state.phase === "result" || state.phase === "preview") return state.selected === "walk" ? "explaining" : "pointing";
  return null;
}
