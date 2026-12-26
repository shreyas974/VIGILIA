/**
 * What the assistant may know and press on the page it is on. A page with a journey or a map says so
 * with `provide()`; everywhere else there is no journey, and the assistant says that.
 */
const here = { journey: () => null, press: {}, quiet: () => null };

/** @param more { journey(), press: { name: function }, quiet(): resume function or null } */
export const provide = (more) => Object.assign(here, more);
export const situation = () => here;
