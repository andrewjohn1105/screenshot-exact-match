// RailKural Service Worker – Offline App Shell, Build Assets & Audio Range Support
// Explicitly excludes /admin, /admin/*, /api/*, authenticated requests, and IndexedDB TTS cache.

// Historical migration baseline: the previous deployed worker used `const SW_VERSION = "v4"`.
const SW_VERSION = "v5";
const SHELL_CACHE = `railkural-shell-${SW_VERSION}`;
const ASSET_CACHE = `railkural-assets-${SW_VERSION}`;
const FONT_CACHE = `railkural-fonts-${SW_VERSION}`;
const NEURAL_RUNTIME_CACHE = "railkural-neural-runtime-v1";
const NINADA_MODEL_CACHE = "ninada-onnx-v5.1.2";
const PREVIOUS_ASSET_CACHE = "railkural-assets-v4";
const ASSET_CACHE_PREFIX = "railkural-assets-";
const MAX_FONT_ENTRIES = 24;
const NAV_NETWORK_TIMEOUT_MS = 4500;
const EXPECTED_CACHES = new Set([SHELL_CACHE, ASSET_CACHE, FONT_CACHE, NEURAL_RUNTIME_CACHE, NINADA_MODEL_CACHE]);

/* __RAILKURAL_BUILD_MANIFEST_START__ */
const BUILD_ID = "dev";
const PRECACHE_BUILD_ASSETS = [];
/* __RAILKURAL_BUILD_MANIFEST_END__ */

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
  "/contact",
  "/disclaimer",
];

const STATIC_PRECACHE_ASSETS = [
  "/manifest.webmanifest",
  "/favicon.svg",
  "/favicon.png",
  "/pwa-192x192.png",
  "/pwa-512x512.png",
  "/pwa-maskable-512x512.png",
  "/apple-touch-icon.png",
  "/audio/TRAN.mp3",
  "/assets/aistudio/RailKural__Voice_of_Every_Station_eceaa4a9.png",
  "/fonts/IBMPlexMono-Regular.woff2",
  "/fonts/IBMPlexMono-SemiBold.woff2",
  "/fonts/IBMPlexMono-Bold.woff2",
  "/fonts/NotoSansTamil-Regular.ttf",
  "/fonts/NotoSansTamil-Bold.ttf",
  "/fonts/NotoSansDevanagari-Regular.ttf",
  "/fonts/NotoSansDevanagari-Bold.ttf",
];

const PRECACHE_ASSETS = Array.from(new Set([...STATIC_PRECACHE_ASSETS, ...PRECACHE_BUILD_ASSETS]));

const ESSENTIAL_ASSETS = new Set(
  PRECACHE_BUILD_ASSETS.length > 0
    ? [
        "/manifest.webmanifest",
        "/favicon.png",
        "/audio/TRAN.mp3",
        "/assets/aistudio/RailKural__Voice_of_Every_Station_eceaa4a9.png",
        ...PRECACHE_BUILD_ASSETS.filter(
          (asset) => asset.startsWith("/assets/") && /\.(?:js|mjs|css)$/i.test(asset),
        ),
      ]
    : [],
);

const STATIC_EXTENSIONS =
  /\.(?:js|mjs|css|png|jpg|jpeg|svg|webp|ico|woff|woff2|ttf|otf|mp3|wav|webmanifest)$/i;

let lastPrecacheReport = {
  buildId: BUILD_ID,
  version: SW_VERSION,
  completedAt: null,
  totalUrls: 0,
  cachedCount: 0,
  failed: [],
};

function sanitizeErrorReason(error) {
  if (!error) return "unknown_error";
  const raw = typeof error === "string" ? error : error.message || error.name || "fetch_error";
  return String(raw)
    .replace(/[\r\n]+/g, " ")
    .slice(0, 140);
}

function normalizePathname(pathname) {
  if (!pathname || pathname === "/") return "/";
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.replace(/\/+$/, "") || "/";
  }
  return pathname;
}

function isPrivateOrApiRequest(request, url) {
  if (url.pathname.startsWith("/api/")) return true;
  if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) return true;
  if (request.headers.has("authorization")) return true;
  if (url.pathname.startsWith("/@vite") || url.pathname.startsWith("/@react-refresh")) return true;
  if (url.pathname.startsWith("/node_modules/") || url.pathname.startsWith("/src/")) return true;
  return false;
}

function isNonCacheableResponse(response) {
  if (!response || !response.headers) return false;
  const cacheControl = (response.headers.get("cache-control") || "").toLowerCase();
  if (cacheControl.includes("no-store") || cacheControl.includes("private")) return true;
  if (response.headers.has("set-cookie")) return true;
  const vary = (response.headers.get("vary") || "").toLowerCase();
  if (vary.split(",").some((part) => part.trim() === "cookie")) return true;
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

function isOfflineNow() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function parseSingleByteRange(rangeHeader, totalLength) {
  if (!rangeHeader || !rangeHeader.trim()) return { kind: "none" };
  if (!Number.isFinite(totalLength) || totalLength <= 0) {
    return { kind: "unsatisfiable", totalLength: Math.max(0, totalLength) };
  }

  const trimmed = rangeHeader.trim();
  if (trimmed.includes(",")) {
    return { kind: "ignore" };
  }

  const match = /^bytes=(\d*)-(\d*)$/i.exec(trimmed);
  if (!match) {
    return { kind: "ignore" };
  }

  const startRaw = match[1] || "";
  const endRaw = match[2] || "";
  if (startRaw === "" && endRaw === "") {
    return { kind: "unsatisfiable", totalLength };
  }

  let start;
  let end;

  if (startRaw === "") {
    const suffixLength = Number.parseInt(endRaw, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
      return { kind: "unsatisfiable", totalLength };
    }
    start = Math.max(0, totalLength - suffixLength);
    end = totalLength - 1;
  } else {
    start = Number.parseInt(startRaw, 10);
    if (!Number.isFinite(start) || start < 0 || start >= totalLength) {
      return { kind: "unsatisfiable", totalLength };
    }
    if (endRaw === "") {
      end = totalLength - 1;
    } else {
      const parsedEnd = Number.parseInt(endRaw, 10);
      if (!Number.isFinite(parsedEnd) || parsedEnd < start) {
        return { kind: "unsatisfiable", totalLength };
      }
      end = Math.min(parsedEnd, totalLength - 1);
    }
  }

  return {
    kind: "partial",
    start,
    end,
    length: end - start + 1,
    totalLength,
  };
}

async function createPartialResponseFromCached(cachedResponse, rangeHeader) {
  if (!cachedResponse || cachedResponse.status !== 200) {
    return cachedResponse;
  }

  const fullBuffer = await cachedResponse.clone().arrayBuffer();
  const totalLength = fullBuffer.byteLength;
  const range = parseSingleByteRange(rangeHeader, totalLength);

  if (range.kind === "none" || range.kind === "ignore") {
    return cachedResponse;
  }

  if (range.kind === "unsatisfiable") {
    return new Response(null, {
      status: 416,
      statusText: "Range Not Satisfiable",
      headers: {
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes */${totalLength}`,
      },
    });
  }

  const contentType =
    (cachedResponse.headers && cachedResponse.headers.get("content-type")) ||
    "application/octet-stream";

  return new Response(fullBuffer.slice(range.start, range.end + 1), {
    status: 206,
    statusText: "Partial Content",
    headers: {
      "Content-Type": contentType,
      "Accept-Ranges": "bytes",
      "Content-Range": `bytes ${range.start}-${range.end}/${totalLength}`,
      "Content-Length": String(range.length),
    },
  });
}

async function cacheUrlsWithDiagnostics(cacheName, urls) {
  const cache = await caches.open(cacheName);
  const uniqueUrls = Array.from(new Set(urls));
  const failed = [];
  let cachedCount = 0;

  await Promise.allSettled(
    uniqueUrls.map(async (url) => {
      try {
        const res = await fetch(url, { cache: "no-cache" });
        if (res && res.status === 200) {
          await cache.put(url, res);
          cachedCount += 1;
        } else {
          failed.push({
            url,
            status: res ? res.status : null,
            reason: res ? `http_${res.status}` : "empty_response",
            essential: ESSENTIAL_ASSETS.has(url),
          });
        }
      } catch (error) {
        failed.push({
          url,
          status: null,
          reason: sanitizeErrorReason(error),
          essential: ESSENTIAL_ASSETS.has(url),
        });
      }
    }),
  );

  return { total: uniqueUrls.length, cachedCount, failed };
}

async function cleanupOldCaches({ includePreviousAssets = false } = {}) {
  const keys = await caches.keys();
  let retainPreviousAssets = false;

  if (
    !includePreviousAssets &&
    self.clients &&
    typeof self.clients.matchAll === "function" &&
    keys.includes(PREVIOUS_ASSET_CACHE)
  ) {
    try {
      const openWindows = await self.clients.matchAll({ type: "window" });
      if (Array.isArray(openWindows) && openWindows.length > 1) {
        retainPreviousAssets = true;
      }
    } catch {
      // If client enumeration fails, conservatively keep previous asset cache briefly
      retainPreviousAssets = true;
    }
  }

  await Promise.all(
    keys
      .filter((key) => {
        if (EXPECTED_CACHES.has(key)) return false;
        if (retainPreviousAssets && key === PREVIOUS_ASSET_CACHE) return false;
        return true;
      })
      .map((key) => caches.delete(key)),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const [shellReport, assetReport] = await Promise.all([
        cacheUrlsWithDiagnostics(SHELL_CACHE, PRECACHE_ROUTES),
        cacheUrlsWithDiagnostics(ASSET_CACHE, PRECACHE_ASSETS),
      ]);

      const allFailed = [...shellReport.failed, ...assetReport.failed];
      const essentialFailed = allFailed.filter((entry) => entry.essential);

      lastPrecacheReport = {
        buildId: BUILD_ID,
        version: SW_VERSION,
        completedAt: new Date().toISOString(),
        totalUrls: shellReport.total + assetReport.total,
        cachedCount: shellReport.cachedCount + assetReport.cachedCount,
        failed: allFailed,
      };

      if (allFailed.length > 0 && typeof console !== "undefined") {
        const summary = allFailed.map((f) => `${f.url} (${f.reason})`).join(", ");
        console.warn(
          `[RailKural SW ${SW_VERSION}] Incomplete precache: ${allFailed.length}/${lastPrecacheReport.totalUrls} failed — ${summary}`,
        );
      }

      if (essentialFailed.length > 0) {
        const errMessage = `[RailKural SW ${SW_VERSION}] Essential precache failed for ${essentialFailed.length} asset(s): ${essentialFailed.map((f) => f.url).join(", ")}`;
        if (typeof console !== "undefined") {
          console.error(errMessage);
        }
        throw new Error(errMessage);
      }

      // First-time installs with no active controller can activate immediately.
      // Updates with an active controller wait safely for the user's Apply Update action.
      if (
        self.registration &&
        !self.registration.active &&
        typeof self.skipWaiting === "function"
      ) {
        await self.skipWaiting();
      }
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await cleanupOldCaches({ includePreviousAssets: false });
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;

  if (data.type === "SKIP_WAITING") {
    void self.skipWaiting();
    return;
  }

  if (data.type === "CLEANUP_LEGACY_CACHES") {
    const task = cleanupOldCaches({ includePreviousAssets: true });
    if (typeof event.waitUntil === "function") {
      event.waitUntil(task);
    }
    return;
  }

  if (data.type === "GET_PRECACHE_STATUS") {
    const reply = { type: "PRECACHE_STATUS", report: lastPrecacheReport };
    if (event.ports && event.ports[0] && typeof event.ports[0].postMessage === "function") {
      event.ports[0].postMessage(reply);
    } else if (event.source && typeof event.source.postMessage === "function") {
      event.source.postMessage(reply);
    }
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

function buildOfflineFallbackResponse() {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RailKural – Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#000000;color:#ffffff;font-family:system-ui,sans-serif;padding:24px;text-align:center}.card{max-width:420px;border:1px solid #262626;border-radius:16px;padding:24px;background:#0a0a0a}h1{margin:0 0 8px;font-size:20px;color:#ffffff}p{margin:0 0 16px;color:#a3a3a3;font-size:14px;line-height:1.5}button{background:#f59e0b;color:#000000;border:0;border-radius:8px;padding:10px 16px;font-weight:600;cursor:pointer}</style></head><body><div class="card"><h1>RailKural is Offline</h1><p>This page could not be loaded offline yet. Return to the main dashboard once connected to finish caching the console.</p><button onclick="location.reload()">Retry</button></div></body></html>`,
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

async function handleNavigationRequest(request, url) {
  const shellCache = await caches.open(SHELL_CACHE);
  const normalizedPathname = normalizePathname(url.pathname || "/");
  const cachedExact =
    (await shellCache.match(normalizedPathname)) || (await shellCache.match(request));
  const cachedFallback = cachedExact || (await shellCache.match("/"));

  if (isOfflineNow() && cachedFallback) {
    return cachedFallback;
  }

  try {
    const networkResponse = cachedFallback
      ? await fetchWithOptionalTimeout(request, NAV_NETWORK_TIMEOUT_MS)
      : await fetch(request);

    if (networkResponse && networkResponse.status >= 400) {
      if (cachedFallback) {
        return cachedFallback;
      }
      if (networkResponse.status >= 500) {
        return buildOfflineFallbackResponse();
      }
      return networkResponse;
    }

    if (
      networkResponse &&
      networkResponse.status === 200 &&
      networkResponse.type === "basic" &&
      !isNonCacheableResponse(networkResponse)
    ) {
      await shellCache.put(normalizedPathname, networkResponse.clone());
    }
    return networkResponse;
  } catch {
    if (cachedFallback) return cachedFallback;
    return buildOfflineFallbackResponse();
  }
}

async function fetchAndCacheStaticAsset(cache, request, url) {
  const response = await fetch(request);
  // Strictly require HTTP 200 so 206 Partial Content responses never fail cache.put()
  if (
    response &&
    response.status === 200 &&
    (response.type === "basic" || response.type === "cors")
  ) {
    await cache.put(url.pathname, response.clone());
  }
  return response;
}

async function matchHashedAssetAcrossRetainedCaches(cache, request, url) {
  const direct = (await cache.match(request)) || (await cache.match(url.pathname));
  if (direct) return direct;

  if (typeof caches.keys !== "function") return undefined;
  try {
    const keys = await caches.keys();
    for (const key of keys) {
      if (key === ASSET_CACHE || !key.startsWith(ASSET_CACHE_PREFIX)) continue;
      const legacyCache = await caches.open(key);
      const hit = (await legacyCache.match(request)) || (await legacyCache.match(url.pathname));
      if (hit) return hit;
    }
  } catch {
    // Ignore legacy lookup errors
  }
  return undefined;
}

async function handleHashedStaticAssetRequest(request, url) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await matchHashedAssetAcrossRetainedCaches(cache, request, url);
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
  const hasRange =
    Boolean(request.headers) &&
    typeof request.headers.has === "function" &&
    request.headers.has("range");

  if (hasRange) {
    const rangeHeader =
      typeof request.headers.get === "function" ? request.headers.get("range") : null;

    if (isOfflineNow()) {
      const cachedFull = (await cache.match(url.pathname)) || (await cache.match(request));
      if (cachedFull) {
        return createPartialResponseFromCached(cachedFull, rangeHeader);
      }
      return Response.error();
    }

    try {
      const response = await fetchAndCacheStaticAsset(cache, request, url);
      if (response && response.status >= 500) {
        const cachedFull = (await cache.match(url.pathname)) || (await cache.match(request));
        if (cachedFull) {
          return createPartialResponseFromCached(cachedFull, rangeHeader);
        }
      }
      return response;
    } catch {
      const cachedFull = (await cache.match(url.pathname)) || (await cache.match(request));
      if (cachedFull) {
        return createPartialResponseFromCached(cachedFull, rangeHeader);
      }
      return Response.error();
    }
  }

  const cached = (await cache.match(request)) || (await cache.match(url.pathname));
  if (cached) {
    if (!isOfflineNow()) {
      const revalidate = fetchAndCacheStaticAsset(cache, request, url).catch(() => undefined);
      if (event && typeof event.waitUntil === "function") {
        event.waitUntil(revalidate);
      }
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

function isNeuralRuntimeRequest(url) {
  if (url.origin !== "https://cdn.jsdelivr.net") return false;
  return (
    url.pathname === "/npm/ninada@5.1.2/dist/index.mjs" ||
    url.pathname === "/npm/onnxruntime-web@1.31.1/dist/ort.web.min.js" ||
    url.pathname.startsWith("/npm/onnxruntime-web@1.31.1/dist/ort-wasm")
  );
}

async function handleNeuralRuntimeRequest(request) {
  const cache = await caches.open(NEURAL_RUNTIME_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response && response.status === 200 && (response.type === "cors" || response.type === "basic")) {
      await cache.put(request, response.clone());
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

  if (isNeuralRuntimeRequest(url)) {
    event.respondWith(handleNeuralRuntimeRequest(request));
    return;
  }

  if (url.origin === "https://fonts.googleapis.com" || url.origin === "https://fonts.gstatic.com") {
    event.respondWith(handleFontCdnRequest(request));
  }
});
