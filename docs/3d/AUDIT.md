# Audit before the 3D work

25 December 2026. The state audited here is commit `45964b0`, tagged `before-3d`. It is the live site
(`b870815`) plus the connection rebuild of the same day.

## What VIGILIA is, and what that means for this brief

VIGILIA keeps a person company on a walk home in Bengaluru: it listens on the phone, asks "Are you okay?"
when the evidence stays high, and passes a request for help to contacts the person chose. The brief for
this work describes a *coastal* safety site with tides and harbours. Bengaluru has no sea.

Decision: the product and its safety rules stay. The coast is the art direction: a small harbour in
Karnataka with a lighthouse, where a keeper stays awake until everyone is home. That fits the existing
headline, "A light on the way home". Real data drives the scene where it exists (Bengaluru's weather and
sun, the person's own contacts and connection). The sea level comes from a tide model for Mangaluru, is
labelled as scenery, and never affects a walk.

## Architecture

| Part | Now |
|---|---|
| Pages | 20 HTML pages in `web/`, one ES module each in `web/src/pages/`, no bundler, no server code |
| Backend | `web/src/backend.js` in the browser; `firebase/firestore.rules` decides what is allowed |
| Services | Firebase Auth, Firestore, AI Logic (typed questions); OpenStreetMap tiles; nothing else |
| Hosting | Vercel (`vigilia-skit.vercel.app`), Firebase Hosting as an older copy |
| Security headers | CSP with `default-src 'none'`, no `unsafe-inline`, no `unsafe-eval`; same list in `web/vercel.json` and `firebase.json` |
| Languages | English and Kannada, exact-string dictionary |
| Tests | 275 unit, 18 backend, 10 rules, one end-to-end run in Chrome, one layout audit |

What the CSP means for 3D: WebAssembly needs `wasm-unsafe-eval`
([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src)),
so the Draco and Basis decoders cannot run, and textures inside a GLB load through `blob:` addresses, which
are blocked. The models therefore use vertex colours, quantized attributes and meshopt compression with
the plain JavaScript decoder. The policy is not loosened.

## Animations and visuals to replace or keep

| Now | Where | Decision |
|---|---|---|
| Isometric street, WebGL | `three/street-scene.js`, home | Replaced by the harbour. The practice walk (start, check in, arrive) stays as a feature |
| Ribbon "V", WebGL and `v-glass.svg` | `three/vglass.js`, login, signup, 404 | Replaced by the harbour at night |
| Lantern, WebGL | `three/lantern.js`, overview | Replaced by the harbour dashboard |
| Particles on a 2D canvas, two blurred gradients, three orbs | `ui/ambient.js`, every page | Removed: 1.5 s of main-thread work on the login page, and it says nothing |
| Pets as SVG with 15 keyframe animations | `ui/pets.js`, `ui/companion-dock.js` | Rebuilt as rigged 3D characters; the drawing stays as the fallback |
| Cursor ring | `ui/cursor.js` | Kept for mouse users, off under reduced motion |
| `street-still.svg`, `v-mini` images in page heads | home, app pages | Replaced by the harbour picture and by small 3D objects |
| Line icons | everywhere | Kept: they are crisp at 16 px, take the text colour and need no GPU |

## Problems found

Speed, measured with Lighthouse 13.9.1 in headless Chrome on this computer (software graphics, simulated
throttling):

| Page | Performance | Accessibility | LCP | TBT | CLS |
|---|---|---|---|---|---|
| Home, phone | 55 | 100 | 1.2 s | 1,570 ms | **0.384** |
| Home, desktop | 82 | 100 | 0.8 s | 240 ms | **0.184** |
| Login, phone | 71 | 95 | 1.0 s | 2,670 ms | 0 |

1. **The home page jumps.** The Guide is built by script and grows from nothing to 960 px. CLS must be 0.1
   or less ([web.dev](https://web.dev/articles/vitals)).
2. **3D blocks the page.** The street and the V build and compile at once; a slow graphics chip gets the
   same work as a fast one. There is no quality setting.
3. **three.js is sent unminified:** 221 KiB can be saved, more with unused parts removed.
4. **Login:** a link inside an `aria-hidden` area can still be reached with Tab; no meta description.
5. **No way to stop moving pictures** except the system's reduced-motion setting. WCAG 2.2.2 asks for a
   control ([W3C](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html)).
6. **Three unrelated 3D worlds:** a street, a glass letter and a lantern.
7. **The companion is a flat drawing** with a jaw that opens and closes on a timer, not with its words.
8. **No weather or daylight** anywhere, although rain and darkness matter to a walk at night.

Security, found during the audit and still open because they need the owner: App Check is off, the web API
key has no referrer restriction, and `vigilia-skit.vercel.app` is not among the authorized domains in
Firebase. `npm audit` reports no known vulnerabilities.

## Rollback

- `git switch upgrade/vigilia-2` is the code that is live now (`b870815`).
- `git switch --detach before-3d` is that code plus the connection rebuild.
- On Vercel, "Instant Rollback" returns to the previous production deployment. This work is deployed as a
  preview first and replaces nothing until the owner says so.
- The rules in `firebase/firestore.rules` do not change, so a rollback of the pages needs no database step.
