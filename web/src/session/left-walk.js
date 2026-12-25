/**
 * A live session runs only while its page is open. Leaving the page ends it, so the next VIGILIA
 * page in the same tab says so: nobody should think that VIGILIA still listens.
 */

const KEY = "vigiliaWalkLeft";

const tabStorage = () => {
  try {
    return globalThis.sessionStorage;
  } catch {
    return null; // blocked in this browser
  }
};

/** The session's page is being left while the session runs. */
export function rememberLeft(storage = tabStorage()) {
  try {
    storage.setItem(KEY, "1");
  } catch {
    /* storage blocked: the next page cannot know */
  }
}

/** Whether a session was ended that way. Asking forgets it: it is said once. */
export function takeLeft(storage = tabStorage()) {
  try {
    const left = storage.getItem(KEY) !== null;
    storage.removeItem(KEY);
    return left;
  } catch {
    return false;
  }
}
