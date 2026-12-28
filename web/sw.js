/**
 * Keeps one small page on the device, so opening VIGILIA without internet shows "Call 112" and
 * "Try again" instead of the browser's own error page.
 *
 * It keeps nothing else. Every page, script and answer still comes from the network, so nobody runs
 * an old copy of the app, and nothing about a person is stored here.
 */

const VERSION = "593fc3edac82"; // written by scripts/build.mjs from the three files below
const CACHE = `vigilia-offline-${VERSION}`;
const PAGE = "/offline";
const FILES = [PAGE, "/src/ui/offline.css", "/img/favicon.svg"];

async function keep() {
  const cache = await caches.open(CACHE);
  await Promise.all(FILES.map(async (path) => {
    const response = await fetch(path, { cache: "reload" });
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    // A plain copy: browsers refuse to show a page from an answer that was redirected, and the
    // copy is already unpacked. The page keeps the security headers it came with.
    const headers = new Headers(response.headers);
    for (const name of ["content-encoding", "content-length"]) headers.delete(name);
    await cache.put(path, new Response(await response.blob(), { headers }));
  }));
}

async function tidy() {
  for (const name of await caches.keys()) {
    if (name.startsWith("vigilia-offline-") && name !== CACHE) await caches.delete(name);
  }
  await self.registration.navigationPreload?.enable(); // so this adds no wait when there is internet
  await self.clients.claim();
}

const kept = async (path) => (await (await caches.open(CACHE)).match(path)) ?? Response.error();

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(keep());
});

self.addEventListener("activate", (event) => event.waitUntil(tidy()));

self.addEventListener("fetch", (event) => {
  const { request, preloadResponse } = event;
  if (request.method !== "GET") return;
  const { origin, pathname } = new URL(request.url);
  if (origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        return (await preloadResponse) ?? (await fetch(request));
      } catch {
        return kept(PAGE);
      }
    })());
  } else if (FILES.includes(pathname)) {
    event.respondWith(fetch(request).catch(() => kept(pathname)));
  }
});
