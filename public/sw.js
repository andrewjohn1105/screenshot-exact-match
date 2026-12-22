// RailKural Service Worker – Offline App Shell & Static Assets
// Explicitly excludes /api/* routes, authenticated requests, and IndexedDB TTS cache.

const SW_VERSION = "v2";
const SHELL_CACHE = `railkural-shell-${SW_VERSION}`;
const ASSET_CACHE = `railkural-assets-${SW_VERSION}`;
const FONT_CACHE = `railkural-fonts-${SW_VERSION}`;
const MAX_FONT_ENTRIES = 24;
const NAV_NETWORK_TIMEOUT_MS = 4500;
const EXPECTED_CACHES = new Set([SHELL_CACHE, ASSET_CACHE, FONT_CACHE]);

const PRECACHE_ROUTES = [
  "/",
  "/queue",
  "/train-finder",
  "/quick-picks",
  "/history",
  "/templates",
  "/requests",
  "/preferences",
  "/about",
  "/disclaimer",
];

const PRECACHE_ASSETS = [
  "/manifest.webmanifest",
  "/favicon.svg",
  "/pwa-192x192.png",
  "/pwa-512x512.png",
  "/pwa-maskable-512x512.png",
  "/apple-touch-icon.png",
  "/audio/TRAN.mp3",
  "/fonts/IBMPlexMono-Regular.woff2",
  "/fonts/IBMPlexMono-SemiBold.woff2",
  "/fonts/IBMPlexMono-Bold.woff2",
  "/fonts/NotoSansTamil-Regular.ttf",
  "/fonts/NotoSansTamil-Bold.ttf",
  "/fonts/NotoSansDevanagari-Regular.ttf",
  "/fonts/NotoSansDevanagari-Bold.ttf",
];

const STATIC_EXTENSIONS =
  /\.(?:js|mjs|css|png|jpg|jpeg|svg|webp|ico|woff|woff2|ttf|otf|mp3|wav|webmanifest)$/i;

function isPrivateOrApiRequest(request, url) {
  if (url.pathname.startsWith("/api/")) return true;
  if (request.headers.has("authorization")) return true;
  if (url.pathname.startsWith("/@vite") || url.pathname.startsWith("/@react-refresh")) return true;
  if (url.pathname.startsWith("/node_modules/") || url.pathname.startsWith("/src/")) return true;
  return false;
}

function isHashedStaticAsset(url) {
  return url.pathname.startsWith("/assets/");
}

function isCacheableStaticAsset(url) {
  return (
    isHashedStaticAsset(url) ||
    url.pathname.startsWith("/fonts/") ||
    url.pathname.startsWith("/audio/") ||
    STATIC_EXTENSIONS.test(url.pathname)
  );
}

async function cacheUrlsResilient(cacheName, urls) {
  const cache = await caches.open(cacheName);
  const uniqueUrls = Array.from(new Set(urls));
  await Promise.allSettled(
    uniqueUrls.map(async (url) => {
      try {
        const res = await fetch(url, { cache: "no-cache" });
        if (res && res.status === 200) {
          await cache.put(url, res);
        }
      } catch {
        // Ignore transient individual failures so app shell install remains resilient
      }
    }),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.all([
      cacheUrlsResilient(SHELL_CACHE, PRECACHE_ROUTES),
      cacheUrlsResilient(ASSET_CACHE, PRECACHE_ASSETS),
    ]),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => !EXPECTED_CACHES.has(key)).map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    void self.skipWaiting();
  }
});

async function fetchWithOptionalTimeout(request, timeoutMs) {
  if (typeof AbortController === "undefined" || timeoutMs <= 0) {
    return fetch(request);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function trimFontCache(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length <= MAX_FONT_ENTRIES) return;
    const excess = keys.slice(0, keys.length - MAX_FONT_ENTRIES);
    await Promise.all(excess.map((key) => cache.delete(key)));
  } catch {
    // Ignore cache trim errors
  }
}

async function handleNavigationRequest(request, url) {
  const shellCache = await caches.open(SHELL_CACHE);
  const pathname = url.pathname || "/";
  const cachedExact = (await shellCache.match(pathname)) || (await shellCache.match(request));
  const cachedFallback = cachedExact || (await shellCache.match("/"));

  if (typeof navigator !== "undefined" && navigator.onLine === false && cachedFallback) {
    return cachedFallback;
  }

  try {
    const networkResponse = cachedFallback
      ? await fetchWithOptionalTimeout(request, NAV_NETWORK_TIMEOUT_MS)
      : await fetch(request);
    if (networkResponse && networkResponse.status === 200 && networkResponse.type === "basic") {
      await shellCache.put(pathname, networkResponse.clone());
    }
    return networkResponse;
  } catch {
    if (cachedFallback) return cachedFallback;

    return new Response(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RailKural – Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#101a33;color:#f4f6fb;font-family:system-ui,sans-serif;padding:24px;text-align:center}.card{max-width:420px;border:1px solid #2b395c;border-radius:16px;padding:24px;background:#162241}h1{margin:0 0 8px;font-size:20px}p{margin:0 0 16px;color:#b8c2d9;font-size:14px;line-height:1.5}button{background:#f5862a;color:#101a33;border:0;border-radius:8px;padding:10px 16px;font-weight:600;cursor:pointer}</style></head><body><div class="card"><h1>RailKural is Offline</h1><p>This page could not be loaded offline yet. Return to the main dashboard once connected to finish caching the console.</p><button onclick="location.reload()">Retry</button></div></body></html>`,
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }
}

async function fetchAndCacheStaticAsset(cache, request, url) {
  const response = await fetch(request);
  // Strictly require HTTP 200 so 206 Partial Content responses (e.g. range media) never fail cache.put()
  if (
    response &&
    response.status === 200 &&
    (response.type === "basic" || response.type === "cors")
  ) {
    await cache.put(url.pathname, response.clone());
  }
  return response;
}

async function handleHashedStaticAssetRequest(request, url) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = (await cache.match(request)) || (await cache.match(url.pathname));
  if (cached) {
    return cached;
  }

  try {
    return await fetchAndCacheStaticAsset(cache, request, url);
  } catch {
    return Response.error();
  }
}

async function handleUnhashedStaticAssetRequest(request, url, event) {
  const cache = await caches.open(ASSET_CACHE);

  // Range requests (e.g. partial media seeks) must go straight to network without caching 206 responses
  if (
    request.headers &&
    typeof request.headers.has === "function" &&
    request.headers.has("range")
  ) {
    try {
      return await fetchAndCacheStaticAsset(cache, request, url);
    } catch {
      const fallback = (await cache.match(request)) || (await cache.match(url.pathname));
      return fallback || Response.error();
    }
  }

  const cached = (await cache.match(request)) || (await cache.match(url.pathname));
  if (cached) {
    const revalidate = fetchAndCacheStaticAsset(cache, request, url).catch(() => undefined);
    if (event && typeof event.waitUntil === "function") {
      event.waitUntil(revalidate);
    }
    return cached;
  }

  try {
    return await fetchAndCacheStaticAsset(cache, request, url);
  } catch {
    return Response.error();
  }
}

async function handleFontCdnRequest(request) {
  const cache = await caches.open(FONT_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response && response.status === 200) {
      await cache.put(request, response.clone());
      await trimFontCache(cache);
    }
    return response;
  } catch {
    return Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    if (isPrivateOrApiRequest(request, url)) {
      // Never cache /api/* or authenticated responses in the service worker
      return;
    }

    if (request.mode === "navigate") {
      event.respondWith(handleNavigationRequest(request, url));
      return;
    }

    if (isHashedStaticAsset(url)) {
      event.respondWith(handleHashedStaticAssetRequest(request, url));
      return;
    }

    if (isCacheableStaticAsset(url)) {
      event.respondWith(handleUnhashedStaticAssetRequest(request, url, event));
      return;
    }
    return;
  }

  if (url.origin === "https://fonts.googleapis.com" || url.origin === "https://fonts.gstatic.com") {
    event.respondWith(handleFontCdnRequest(request));
  }
});
