// GymHood Storage service worker: lets the app open without internet and show
// the last pages it saw. Changes (stock +/-, money, edits) still need internet:
// POST requests and API calls are never cached or replayed.
const VERSION = "v3";
const PAGES = `pages-${VERSION}`;
const ASSETS = `assets-${VERSION}`;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([PAGES, ASSETS]);
      for (const key of await caches.keys()) if (!keep.has(key)) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

function isRsc(request, url) {
  return request.headers.get("RSC") === "1" || url.searchParams.has("_rsc");
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  // Build files, fonts and optimised photos never change at a given URL.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/_next/image") || url.pathname.startsWith("/icons/")) {
    event.respondWith(cacheFirst(request));
    return;
  }

  if (request.mode === "navigate" && !isRsc(request, url)) {
    event.respondWith(networkFirstPage(request, url));
  }
});

async function cacheFirst(request) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

async function networkFirstPage(request, url) {
  const cache = await caches.open(PAGES);
  try {
    const res = await fetch(request);
    // Landing on the login page means signed out: forget saved pages so the
    // next person on this phone can't read them offline.
    if (new URL(res.url).pathname === "/login") {
      await caches.delete(PAGES);
    } else if (res.ok && !res.redirected) {
      await cache.put(url.pathname + url.search, res.clone());
    }
    return res;
  } catch {
    const hit =
      (await cache.match(url.pathname + url.search)) ||
      (await cache.match(url.pathname)) ||
      (await cache.match("/"));
    if (hit) return hit;
    return new Response(
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="background:#080808;color:#f2e9dc;font-family:system-ui;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center"><div><h1 style="color:#c8aa7a">No internet</h1><p>Open this page once while online and it will be available offline.</p></div>',
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }
}

// The app asks for its main pages to be saved ahead of time, so they open
// offline even if they were not visited. Pages the account can't open
// redirect, and redirects are never saved.
self.addEventListener("message", (event) => {
  if (event.data?.type !== "warm" || !Array.isArray(event.data.urls)) return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(PAGES);
      for (const path of event.data.urls) {
        try {
          const res = await fetch(path, { credentials: "same-origin", redirect: "follow" });
          if (res.ok && !res.redirected) await cache.put(path, res.clone());
        } catch {}
      }
    })(),
  );
});
