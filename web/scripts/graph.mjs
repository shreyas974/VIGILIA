// Which modules a script needs: used by build.mjs to list them in the pages, so that the browser fetches
// them all in one round instead of discovering them one import at a time.
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";

const STATIC_IMPORT = /(?:^|[\s;}])(?:import|export)\b[^;"'`]*?\bfrom\s*["']([^"']+)["']|(?:^|[\s;])import\s*["']([^"']+)["']/g;
const DYNAMIC_IMPORT = /\bimport\(\s*["']([^"']+)["']\s*\)/g;
const resolveUrl = (from, spec) => (spec.startsWith("/") ? spec : posix.normalize(posix.join(posix.dirname(from), spec)));

/** `entry` and everything it imports, as addresses on the site. */
export function graph(web, entry, seen = new Set()) {
  if (seen.has(entry)) return seen;
  const file = join(web, entry);
  if (!existsSync(file)) return seen;
  seen.add(entry);
  for (const m of readFileSync(file, "utf8").matchAll(STATIC_IMPORT)) {
    const spec = m[1] ?? m[2];
    if (spec.startsWith(".") || spec.startsWith("/")) graph(web, resolveUrl(entry, spec), seen);
  }
  return seen;
}

/** The modules `entry` loads later with import("…"). */
export const later = (web, entry) => [...readFileSync(join(web, entry), "utf8").matchAll(DYNAMIC_IMPORT)].map((m) => resolveUrl(entry, m[1]));

/** The 3D scenes pages open once they are drawn: file name in src/three without ".js". */
export const SCENES = ["landing", "gate", "command"];
