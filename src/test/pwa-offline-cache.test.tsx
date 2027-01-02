import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockNavigate = vi.fn(async () => {});

vi.mock("@tanstack/react-router", async () => {
  const actual =
    await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    Link: ({
      to,
      children,
      ...rest
    }: {
      to: string;
      children: ReactNode;
      [key: string]: unknown;
    }) => (
      <a href={to} {...rest}>
        {children}
      </a>
    ),
  };
});

import { AppShell } from "@/components/railkural/AppShell";
import { ControlPanel } from "@/components/railkural/ControlPanel";
import { OutputPanel } from "@/components/railkural/OutputPanel";
import { generateAnnouncement } from "@/lib/railkural/announcements";
import {
  clearAudioCache,
  computeTtsCacheKey,
  getAudioCacheStats,
  getCachedAudio,
  MAX_TTS_CACHE_ENTRY_BYTES,
  putCachedAudio,
  resolveCanonicalTtsSettings,
  setConfiguredAudioCacheMaxMb,
} from "@/lib/railkural/audio-cache";
import { createTextExportBlob, exportAnnouncementWav } from "@/lib/railkural/export";
import {
  __resetPwaForTests,
  applyServiceWorkerUpdate,
  initializePwaLifecycle,
} from "@/lib/railkural/pwa";
import { DEFAULT_FORM } from "@/lib/railkural/sample-data";
import {
  __clearInFlightTtsRequestsForTests,
  __resetSarvamAvailabilityForTests,
  fetchSarvamSpeech,
  SarvamClientError,
} from "@/lib/railkural/speech-engine";
import { STORAGE_KEYS } from "@/lib/railkural/storage";
import { RailKuralProvider } from "@/lib/railkural/store";
import type { HistoryEntry } from "@/lib/railkural/types";
import os from "node:os";
import { PUBLIC_CONFIG_CACHE_KEY, PublicConfigProvider } from "@/lib/railkural/public-config";
import { parseSingleByteRange } from "@/lib/railkural/byte-range";
import { Route as RootRoute } from "@/routes/__root";
import { PreferencesPage } from "@/routes/preferences";
import {
  collectProductionPrecacheAssets,
  injectPrecacheManifestIntoSwSource,
} from "../../scripts/sw-precache-manifest.mjs";

interface FakeIdbOptions {
  quotaLimitBytes?: number;
  seedRawRecord?: { key: string; value: unknown };
}

function createFakeIndexedDb(options: FakeIdbOptions = {}) {
  const stores = new Map<string, Map<string, unknown>>();
  let currentTotalBytes = 0;

  const initialStore = new Map<string, unknown>();
  if (options.seedRawRecord) {
    initialStore.set(options.seedRawRecord.key, options.seedRawRecord.value);
  }
  stores.set("tts-audio", initialStore);

  const ensureStore = (name: string) => {
    let s = stores.get(name);
    if (!s) {
      s = new Map();
      stores.set(name, s);
    }
    return s;
  };

  const makeReq = <T,>(executor: () => T): IDBRequest<T> => {
    const req = {
      result: undefined as unknown as T,
      error: null as DOMException | null,
      onsuccess: null as ((ev: Event) => void) | null,
      onerror: null as ((ev: Event) => void) | null,
    };
    queueMicrotask(() => {
      try {
        req.result = executor();
        req.onsuccess?.(new Event("success"));
      } catch (err) {
        req.error = err as DOMException;
        req.onerror?.(new Event("error"));
      }
    });
    return req as unknown as IDBRequest<T>;
  };

  const recomputeSize = (s: Map<string, unknown>) => {
    let total = 0;
    for (const val of s.values()) {
      if (typeof val === "object" && val !== null && "sizeBytes" in val) {
        const sb = (val as { sizeBytes?: unknown }).sizeBytes;
        if (typeof sb === "number") total += sb;
      }
    }
    currentTotalBytes = total;
  };

  const factory: IDBFactory = {
    cmp: (a, b) => (a === b ? 0 : String(a) < String(b) ? -1 : 1),
    databases: async () => [],
    deleteDatabase: () => makeReq(() => undefined) as unknown as IDBOpenDBRequest,
    open: (dbName: string) => {
      const storeNames = new Set<string>(["tts-audio"]);
      const dbObj = {
        name: dbName,
        version: 1,
        objectStoreNames: {
          contains: (name: string) => storeNames.has(name),
          length: 1,
          item: () => "tts-audio",
          [Symbol.iterator]: () => storeNames.values(),
        },
        close: vi.fn(),
        createObjectStore: (name: string) => {
          storeNames.add(name);
          ensureStore(name);
          return { createIndex: vi.fn() };
        },
        transaction: (storeName: string) => {
          const s = ensureStore(storeName);
          const txObj = {
            error: null as DOMException | null,
            oncomplete: null as (() => void) | null,
            onerror: null as (() => void) | null,
            onabort: null as (() => void) | null,
            objectStore: () => ({
              get: (key: string) => makeReq(() => s.get(key)),
              getAll: () => makeReq(() => Array.from(s.values())),
              put: (val: { key: string; sizeBytes?: number }) =>
                makeReq(() => {
                  const existing = s.get(val.key) as { sizeBytes?: number } | undefined;
                  const nextProjected =
                    currentTotalBytes - (existing?.sizeBytes ?? 0) + (val.sizeBytes ?? 0);
                  if (
                    options.quotaLimitBytes !== undefined &&
                    nextProjected > options.quotaLimitBytes
                  ) {
                    throw new DOMException("Browser storage quota exceeded", "QuotaExceededError");
                  }
                  s.set(val.key, val);
                  recomputeSize(s);
                  return val.key;
                }),
              delete: (key: string) =>
                makeReq(() => {
                  s.delete(key);
                  recomputeSize(s);
                }),
              clear: () =>
                makeReq(() => {
                  s.clear();
                  recomputeSize(s);
                }),
              createIndex: vi.fn(),
            }),
          };
          setTimeout(() => {
            txObj.oncomplete?.();
          }, 8);
          return txObj as unknown as IDBTransaction;
        },
      };

      const openReq = {
        result: dbObj,
        error: null,
        onupgradeneeded: null as ((ev: Event) => void) | null,
        onsuccess: null as ((ev: Event) => void) | null,
        onerror: null as ((ev: Event) => void) | null,
        onblocked: null as ((ev: Event) => void) | null,
      };
      queueMicrotask(() => {
        openReq.onupgradeneeded?.(new Event("upgradeneeded"));
        openReq.onsuccess?.(new Event("success"));
      });
      return openReq as unknown as IDBOpenDBRequest;
    },
  };

  return { factory, getMap: () => ensureStore("tts-audio") };
}

function setOnlineState(online: boolean): void {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => online,
  });
}

function makeFakeAudioBuffer(sampleRate: number, lengthFrames: number, amp = 0.2): AudioBuffer {
  const ch0 = new Float32Array(lengthFrames);
  const ch1 = new Float32Array(lengthFrames);
  for (let i = 0; i < lengthFrames; i++) {
    const v = Math.sin((i / sampleRate) * 440 * Math.PI * 2) * amp;
    ch0[i] = v;
    ch1[i] = v;
  }
  return {
    sampleRate,
    length: lengthFrames,
    duration: lengthFrames / sampleRate,
    numberOfChannels: 2,
    getChannelData: (c: number) => (c === 0 ? ch0 : ch1),
    copyFromChannel: vi.fn(),
    copyToChannel: vi.fn(),
  } as unknown as AudioBuffer;
}

function createAudioParam(initial = 0) {
  let val = initial;
  return {
    get value() {
      return val;
    },
    set value(next: number) {
      val = next;
    },
    setValueAtTime: vi.fn((next: number) => {
      val = next;
    }),
    linearRampToValueAtTime: vi.fn((next: number) => {
      val = next;
    }),
    setTargetAtTime: vi.fn((next: number) => {
      val = next;
    }),
    cancelScheduledValues: vi.fn(),
  };
}

function createOfflineContextCtor() {
  return class MockOfflineAudioContext {
    sampleRate: number;
    length: number;
    numberOfChannels: number;
    destination = { connect: vi.fn(), disconnect: vi.fn() };
    constructor(channels: number, length: number, sampleRate: number) {
      this.numberOfChannels = channels;
      this.length = length;
      this.sampleRate = sampleRate;
    }
    createGain() {
      return { gain: createAudioParam(1), connect: vi.fn(), disconnect: vi.fn() };
    }
    createBiquadFilter() {
      return {
        type: "highpass",
        frequency: createAudioParam(300),
        Q: createAudioParam(1),
        gain: createAudioParam(0),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }
    createDynamicsCompressor() {
      return {
        threshold: createAudioParam(-18),
        knee: createAudioParam(12),
        ratio: createAudioParam(3),
        attack: createAudioParam(0.01),
        release: createAudioParam(0.18),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }
    createWaveShaper() {
      return { curve: null, oversample: "none", connect: vi.fn(), disconnect: vi.fn() };
    }
    createConvolver() {
      return { buffer: null, normalize: true, connect: vi.fn(), disconnect: vi.fn() };
    }
    createDelay() {
      return { delayTime: createAudioParam(0.1), connect: vi.fn(), disconnect: vi.fn() };
    }
    createOscillator() {
      return {
        type: "sine",
        frequency: createAudioParam(60),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
    }
    createBuffer(_ch: number, len: number, sr: number) {
      return makeFakeAudioBuffer(sr, len, 0);
    }
    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
    }
    decodeAudioData = vi.fn(async (buf: ArrayBuffer) => {
      const view = new Uint8Array(buf);
      const amp = view[0] === 0xaa ? 0.45 : 0.25;
      return makeFakeAudioBuffer(this.sampleRate, this.sampleRate, amp);
    });
    startRendering = vi.fn(async () => makeFakeAudioBuffer(this.sampleRate, this.length, 0.3));
  };
}

function createLiveAudioContextCtor() {
  const startedBuffers: AudioBuffer[] = [];
  const ctx = {
    sampleRate: 44100,
    currentTime: 0,
    state: "running" as AudioContextState,
    destination: { connect: vi.fn(), disconnect: vi.fn() },
    resume: vi.fn(async () => {
      ctx.state = "running";
    }),
    suspend: vi.fn(async () => {
      ctx.state = "suspended";
    }),
    close: vi.fn(async () => {
      ctx.state = "closed";
    }),
    createGain: vi.fn(() => ({ gain: createAudioParam(1), connect: vi.fn(), disconnect: vi.fn() })),
    createBiquadFilter: vi.fn(() => ({
      type: "highpass",
      frequency: createAudioParam(300),
      Q: createAudioParam(1),
      gain: createAudioParam(0),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createDynamicsCompressor: vi.fn(() => ({
      threshold: createAudioParam(-18),
      knee: createAudioParam(12),
      ratio: createAudioParam(3),
      attack: createAudioParam(0.01),
      release: createAudioParam(0.18),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createWaveShaper: vi.fn(() => ({
      curve: null,
      oversample: "none",
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createConvolver: vi.fn(() => ({
      buffer: null,
      normalize: true,
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createDelay: vi.fn(() => ({
      delayTime: createAudioParam(0.1),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createOscillator: vi.fn(() => ({
      type: "sine",
      frequency: createAudioParam(60),
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    })),
    createBuffer: vi.fn((_c: number, len: number, sr: number) => makeFakeAudioBuffer(sr, len, 0)),
    createBufferSource: vi.fn(() => {
      const src = {
        buffer: null as AudioBuffer | null,
        loop: false,
        onended: null as (() => void) | null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(() => {
          if (src.buffer && !src.loop) {
            startedBuffers.push(src.buffer);
            queueMicrotask(() => {
              src.onended?.();
            });
          }
        }),
        stop: vi.fn(),
      };
      return src;
    }),
    decodeAudioData: vi.fn(async (buf: ArrayBuffer) => {
      const view = new Uint8Array(buf);
      return makeFakeAudioBuffer(44100, 4410, view[0] === 0xaa ? 0.5 : 0.25);
    }),
  };

  return {
    AudioContextCtor: vi.fn(function () {
      return ctx;
    }),
    startedBuffers,
  };
}

function readPngDimensions(filePath: string): { width: number; height: number } {
  const data = fs.readFileSync(filePath);
  expect(data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true);
  return {
    width: data.readUInt32BE(16),
    height: data.readUInt32BE(20),
  };
}

describe("Phase 6 Step 7 – Full Offline PWA & Bounded TTS Audio Cache", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setOnlineState(true);
    __clearInFlightTtsRequestsForTests();
    __resetSarvamAvailabilityForTests();
    __resetPwaForTests();
    setConfiguredAudioCacheMaxMb(100);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    setOnlineState(true);
  });

  it("provides a valid Web App Manifest, PNG icons at required sizes, and manifest/meta links in root head", async () => {
    const publicDir = path.resolve(process.cwd(), "public");
    const manifestPath = path.join(publicDir, "manifest.webmanifest");
    expect(fs.existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
      id: string;
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      theme_color: string;
      background_color: string;
      icons: Array<{ src: string; sizes: string; type: string; purpose: string }>;
    };

    expect(manifest.id).toBe("/");
    expect(manifest.name).toContain("RailKural");
    expect(manifest.short_name).toBe("RailKural");
    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.theme_color).toBe("#000000");
    expect(manifest.background_color).toBe("#000000");

    const any192 = manifest.icons.find((i) => i.sizes === "192x192" && i.purpose === "any");
    const any512 = manifest.icons.find((i) => i.sizes === "512x512" && i.purpose === "any");
    const maskable512 = manifest.icons.find(
      (i) => i.sizes === "512x512" && i.purpose === "maskable",
    );
    expect(any192).toBeTruthy();
    expect(any512).toBeTruthy();
    expect(maskable512).toBeTruthy();
    expect(maskable512?.src).not.toBe(any512?.src);

    expect(readPngDimensions(path.join(publicDir, "pwa-192x192.png"))).toEqual({
      width: 192,
      height: 192,
    });
    expect(readPngDimensions(path.join(publicDir, "pwa-512x512.png"))).toEqual({
      width: 512,
      height: 512,
    });
    expect(readPngDimensions(path.join(publicDir, "pwa-maskable-512x512.png"))).toEqual({
      width: 512,
      height: 512,
    });
    expect(readPngDimensions(path.join(publicDir, "apple-touch-icon.png"))).toEqual({
      width: 180,
      height: 180,
    });

    const headConfig = await Promise.resolve(RootRoute.options.head?.({} as never));
    expect(
      headConfig?.links?.some((l) => l?.rel === "manifest" && l.href === "/manifest.webmanifest"),
    ).toBe(true);
    expect(
      headConfig?.links?.some(
        (l) => l?.rel === "apple-touch-icon" && l.href === "/apple-touch-icon.png",
      ),
    ).toBe(true);
    expect(
      headConfig?.meta?.some((m) => Boolean(m && "name" in m && m.name === "theme-color")),
    ).toBe(true);
  });

  it("registers service worker for offline shell, cleans stale cache versions, excludes /api/*, and defers updates during active playback", async () => {
    const swSource = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    const swListeners = new Map<string, (ev: unknown) => void>();
    const cacheStore = new Map<string, Map<string, Response>>([
      ["railkural-old-v0", new Map([["/", new Response("old")]])],
    ]);
    const deletedCaches: string[] = [];

    const mockCaches = {
      open: vi.fn(async (name: string) => {
        let m = cacheStore.get(name);
        if (!m) {
          m = new Map();
          cacheStore.set(name, m);
        }
        return {
          put: vi.fn(async (req: RequestInfo, res: Response) => {
            const key = typeof req === "string" ? req : req.url;
            m!.set(key, res);
          }),
          match: vi.fn(async (req: RequestInfo) => {
            const key = typeof req === "string" ? req : req.url;
            return (
              m!.get(key) ?? (key.startsWith("http") ? m!.get(new URL(key).pathname) : undefined)
            );
          }),
        };
      }),
      keys: vi.fn(async () => Array.from(cacheStore.keys())),
      delete: vi.fn(async (name: string) => {
        deletedCaches.push(name);
        return cacheStore.delete(name);
      }),
    };

    const skipWaiting = vi.fn(async () => {});
    const claim = vi.fn(async () => {});
    const swFetch = vi.fn(async (input: RequestInfo | URL) => {
      const urlStr = typeof input === "string" ? input : input.toString();
      if (urlStr.includes("/audio/TRAN.mp3")) {
        return new Response(new Uint8Array([0xaa, 0xbb]).buffer, { status: 200 });
      }
      return new Response(`cached:${urlStr}`, { status: 200 });
    });

    const swGlobal = {
      location: { origin: "http://localhost:3000" },
      caches: mockCaches,
      clients: { claim },
      fetch: swFetch,
      skipWaiting,
      addEventListener: (type: string, cb: (ev: unknown) => void) => {
        swListeners.set(type, cb);
      },
    };

    const runner = new Function("self", "caches", "fetch", "Response", "URL", swSource);
    runner(swGlobal, mockCaches, swFetch, Response, URL);

    // Activate cleans old caches without touching IndexedDB
    let activatePromise: Promise<void> = Promise.resolve();
    swListeners.get("activate")?.({
      waitUntil: (p: Promise<void>) => {
        activatePromise = p;
      },
    });
    await activatePromise;
    expect(deletedCaches).toContain("railkural-old-v0");
    expect(claim).toHaveBeenCalledTimes(1);

    // /api/tts must NOT be intercepted or cached by SW fetch handler
    let apiRespondCalled = false;
    swListeners.get("fetch")?.({
      request: new Request("http://localhost:3000/api/tts"),
      respondWith: () => {
        apiRespondCalled = true;
      },
    });
    expect(apiRespondCalled).toBe(false);

    // Authenticated requests must NEVER be cached
    let authRespondCalled = false;
    swListeners.get("fetch")?.({
      request: new Request("http://localhost:3000/preferences", {
        headers: { Authorization: "Bearer secret-token" },
      }),
      respondWith: () => {
        authRespondCalled = true;
      },
    });
    expect(authRespondCalled).toBe(false);

    // Static asset offline fallback serves /audio/TRAN.mp3 from asset cache
    let installPromise: Promise<void> = Promise.resolve();
    swListeners.get("install")?.({
      waitUntil: (p: Promise<void>) => {
        installPromise = p;
      },
    });
    await installPromise;
    swFetch.mockRejectedValueOnce(new TypeError("Offline"));

    let assetResponsePromise: Promise<Response> | null = null;
    swListeners.get("fetch")?.({
      request: new Request("http://localhost:3000/audio/TRAN.mp3"),
      respondWith: (p: Promise<Response>) => {
        assetResponsePromise = p;
      },
    });
    expect(assetResponsePromise).not.toBeNull();
    const cachedIntroRes = await assetResponsePromise!;
    expect(cachedIntroRes.ok).toBe(true);

    // Safe SW update deferral during active playback
    const waitingPostMessage = vi.fn();
    const fakeReg = {
      waiting: { state: "installed", postMessage: waitingPostMessage } as unknown as ServiceWorker,
      installing: null,
      addEventListener: vi.fn(),
      update: vi.fn(async () => {}),
    } as unknown as ServiceWorkerRegistration;

    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        controller: {},
        register: vi.fn(async () => fakeReg),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    initializePwaLifecycle();
    await waitFor(() => {
      expect(fakeReg.addEventListener).toHaveBeenCalled();
    });

    const deferredResult = applyServiceWorkerUpdate({ isPlaybackBusy: true });
    expect(deferredResult.applied).toBe(false);
    expect(deferredResult.deferred).toBe(true);
    expect(waitingPostMessage).not.toHaveBeenCalled();

    const appliedResult = applyServiceWorkerUpdate({ isPlaybackBusy: false });
    expect(appliedResult.applied).toBe(true);
    expect(waitingPostMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
  });

  it("precaches /contact for offline use, preserves private/API exclusions, and uses pitch-black offline fallback HTML", async () => {
    const swSource = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");

    expect(swSource).toContain('const SW_VERSION = "v4"');
    const precacheMatch = swSource.match(/const PRECACHE_ROUTES = \[([\s\S]*?)\];/);
    expect(precacheMatch).not.toBeNull();
    expect(precacheMatch![1]).toContain('"/contact"');

    // Pitch-black offline fallback colours (no legacy navy)
    expect(swSource).toContain("background:#000000");
    expect(swSource).toContain("color:#ffffff");
    expect(swSource).toContain("background:#0a0a0a");
    expect(swSource).toContain("background:#f59e0b");
    expect(swSource).not.toContain("#101a33");
    expect(swSource).not.toContain("#162241");

    // Preserve exclusions for /admin, /admin/*, /api/*, and private response headers
    expect(swSource).toContain('url.pathname.startsWith("/api/")');
    expect(swSource).toContain('url.pathname === "/admin" || url.pathname.startsWith("/admin/")');
    expect(swSource).toContain('cacheControl.includes("no-store")');
    expect(swSource).toContain('cacheControl.includes("private")');
    expect(swSource).toContain('response.headers.has("set-cookie")');
    expect(swSource).toContain('part.trim() === "cookie"');

    const swListeners = new Map<string, (ev: unknown) => void>();
    const cacheStore = new Map<string, Map<string, Response>>();
    const mockCaches = {
      open: vi.fn(async (name: string) => {
        let m = cacheStore.get(name);
        if (!m) {
          m = new Map();
          cacheStore.set(name, m);
        }
        return {
          put: vi.fn(async (req: RequestInfo, res: Response) => {
            const key = typeof req === "string" ? req : req.url;
            m!.set(key, res);
          }),
          match: vi.fn(async (req: RequestInfo) => {
            const key = typeof req === "string" ? req : req.url;
            return (
              m!.get(key) ?? (key.startsWith("http") ? m!.get(new URL(key).pathname) : undefined)
            );
          }),
        };
      }),
      keys: vi.fn(async () => Array.from(cacheStore.keys())),
      delete: vi.fn(async (name: string) => cacheStore.delete(name)),
    };

    const swFetch = vi.fn(async (input: RequestInfo | URL) => {
      const urlStr = typeof input === "string" ? input : input.toString();
      if (urlStr === "/contact") {
        return new Response("<html><body>Contact RailKural</body></html>", {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      }
      return new Response(`ok:${urlStr}`, { status: 200 });
    });

    const swGlobal = {
      location: { origin: "http://localhost:3000" },
      caches: mockCaches,
      clients: { claim: vi.fn(async () => {}) },
      fetch: swFetch,
      skipWaiting: vi.fn(async () => {}),
      addEventListener: (type: string, cb: (ev: unknown) => void) => {
        swListeners.set(type, cb);
      },
    };

    const runner = new Function("self", "caches", "fetch", "Response", "URL", swSource);
    runner(swGlobal, mockCaches, swFetch, Response, URL);

    // /admin, /admin/login, and /api/public/config must never be intercepted
    for (const excludedPath of ["/admin", "/admin/login", "/api/public/config"]) {
      let intercepted = false;
      swListeners.get("fetch")?.({
        request: new Request(`http://localhost:3000${excludedPath}`),
        respondWith: () => {
          intercepted = true;
        },
      });
      expect(intercepted).toBe(false);
    }

    // Install precaches /contact into railkural-shell-v4
    let installPromise: Promise<void> = Promise.resolve();
    swListeners.get("install")?.({
      waitUntil: (p: Promise<void>) => {
        installPromise = p;
      },
    });
    await installPromise;
    expect(cacheStore.get("railkural-shell-v4")?.has("/contact")).toBe(true);

    // Offline navigation to /contact serves the cached /contact response
    setOnlineState(false);
    swFetch.mockRejectedValue(new TypeError("Offline"));
    let contactNavPromise: Promise<Response> | null = null;
    const contactReq = {
      method: "GET",
      mode: "navigate",
      url: "http://localhost:3000/contact",
      headers: new Headers(),
    } as unknown as Request;
    swListeners.get("fetch")?.({
      request: contactReq,
      respondWith: (p: Promise<Response>) => {
        contactNavPromise = p;
      },
    });
    expect(contactNavPromise).not.toBeNull();
    const contactRes = await contactNavPromise!;
    expect(contactRes.status).toBe(200);
    expect(await contactRes.text()).toContain("Contact RailKural");

    // Uncached navigation with no "/" fallback returns pitch-black 503 offline HTML
    cacheStore.get("railkural-shell-v4")?.delete("/");
    let fallbackPromise: Promise<Response> | null = null;
    const uncachedReq = {
      method: "GET",
      mode: "navigate",
      url: "http://localhost:3000/not-yet-cached",
      headers: new Headers(),
    } as unknown as Request;
    swListeners.get("fetch")?.({
      request: uncachedReq,
      respondWith: (p: Promise<Response>) => {
        fallbackPromise = p;
      },
    });
    expect(fallbackPromise).not.toBeNull();
    const fallbackRes = await fallbackPromise!;
    expect(fallbackRes.status).toBe(503);
    const fallbackHtml = await fallbackRes.text();
    expect(fallbackHtml).toContain("#000000");
    expect(fallbackHtml).toContain("#0a0a0a");
    expect(fallbackHtml).toContain("#ffffff");
    expect(fallbackHtml).toContain("#f59e0b");
    expect(fallbackHtml).not.toContain("#101a33");
    expect(fallbackHtml).not.toContain("#162241");
  });

  it("caches TTS audio in IndexedDB with canonical keys, LRU eviction, per-item 10MB cap, corruption cleanup, QuotaExceeded handling, and isolated clear", async () => {
    const fakeIdb = createFakeIndexedDb();
    vi.stubGlobal("indexedDB", fakeIdb.factory);

    const taSettings = resolveCanonicalTtsSettings({
      languageCode: "ta-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
    });
    const kavithaSettings = resolveCanonicalTtsSettings({
      languageCode: "ta-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "kavitha",
    });
    const hiSettings = resolveCanonicalTtsSettings({
      languageCode: "hi-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
    });

    const keyTaSimran = await computeTtsCacheKey({ text: "Vanakkam", settings: taSettings });
    const keyTaKavitha = await computeTtsCacheKey({ text: "Vanakkam", settings: kavithaSettings });
    const keyHiSimran = await computeTtsCacheKey({ text: "Vanakkam", settings: hiSettings });
    // Locked voice config coerces all ta-IN requests to simran (bulbul:v3), so taSimran === taKavitha !== hiSimran
    expect(keyTaKavitha).toBe(keyTaSimran);
    expect(new Set([keyTaSimran, keyTaKavitha, keyHiSimran]).size).toBe(2);

    // Reject oversized (>10MB) entry cleanly
    const oversizedBuf = new ArrayBuffer(MAX_TTS_CACHE_ENTRY_BYTES + 1024);
    const oversizedWrite = await putCachedAudio({
      key: "too-big",
      language: "ta",
      voicePersona: "simran",
      audioData: oversizedBuf,
      speaker: "simran",
      provider: "bulbul:v3",
      settings: taSettings,
    });
    expect(oversizedWrite.cached).toBe(false);
    expect(oversizedWrite.reason).toBe("ENTRY_TOO_LARGE");

    // LRU eviction under small custom budget (1000 bytes)
    const entryA = new Uint8Array(400).fill(1).buffer;
    const entryB = new Uint8Array(400).fill(2).buffer;
    const entryC = new Uint8Array(400).fill(3).buffer;

    await putCachedAudio({
      key: "clip-a",
      language: "ta",
      voicePersona: "simran",
      audioData: entryA,
      speaker: "simran",
      provider: "bulbul:v3",
      settings: taSettings,
      maxTotalBytes: 900,
      now: 1000,
    });
    await putCachedAudio({
      key: "clip-b",
      language: "hi",
      voicePersona: "simran",
      audioData: entryB,
      speaker: "simran",
      provider: "bulbul:v3",
      settings: hiSettings,
      maxTotalBytes: 900,
      now: 2000,
    });

    // Touch clip-a so clip-b becomes least recently used
    const hitA = await getCachedAudio("clip-a");
    expect(hitA?.audioData.byteLength).toBe(400);

    const writeC = await putCachedAudio({
      key: "clip-c",
      language: "ta",
      voicePersona: "kavitha",
      audioData: entryC,
      speaker: "kavitha",
      provider: "bulbul:v3",
      settings: kavithaSettings,
      maxTotalBytes: 900,
      now: 3000,
    });
    expect(writeC.cached).toBe(true);
    expect(writeC.evictedCount).toBe(1);
    expect(await getCachedAudio("clip-b")).toBeNull();
    expect((await getCachedAudio("clip-a"))?.audioData.byteLength).toBe(400);
    expect((await getCachedAudio("clip-c"))?.audioData.byteLength).toBe(400);

    // Ensure no sensitive secrets in cached record metadata
    const storedA = fakeIdb.getMap().get("clip-a") as Record<string, unknown>;
    expect(JSON.stringify(storedA)).not.toMatch(/API_KEY|Bearer|api-subscription-key/i);

    // Clear audio cache must leave localStorage user data intact
    window.localStorage.setItem(STORAGE_KEYS.history, JSON.stringify([{ id: "keep-me" }]));
    await clearAudioCache();
    const statsAfterClear = await getAudioCacheStats();
    expect(statsAfterClear.entryCount).toBe(0);
    expect(window.localStorage.getItem(STORAGE_KEYS.history)).toContain("keep-me");

    // Corrupted IndexedDB entry returns null cleanly & gets purged
    const corruptedIdb = createFakeIndexedDb({
      seedRawRecord: { key: "bad-entry", value: { key: "bad-entry", corrupt: true } },
    });
    vi.stubGlobal("indexedDB", corruptedIdb.factory);
    expect(await getCachedAudio("bad-entry")).toBeNull();
    expect(corruptedIdb.getMap().has("bad-entry")).toBe(false);

    // QuotaExceededError fails gracefully without crashing
    const quotaIdb = createFakeIndexedDb({ quotaLimitBytes: 100 });
    vi.stubGlobal("indexedDB", quotaIdb.factory);
    const quotaWrite = await putCachedAudio({
      key: "over-quota",
      language: "ta",
      voicePersona: "simran",
      audioData: new Uint8Array(250).buffer,
      speaker: "simran",
      provider: "bulbul:v3",
      settings: taSettings,
    });
    expect(quotaWrite.cached).toBe(false);
    expect(quotaWrite.reason).toBe("QUOTA_EXCEEDED");
  });

  it("deduplicates concurrent in-flight TTS requests, serves cached playback offline (TRAN.mp3 + Tamil preload + sequence), and rejects uncached offline requests honestly", async () => {
    const fakeIdb = createFakeIndexedDb();
    vi.stubGlobal("indexedDB", fakeIdb.factory);

    const ttsCalls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/audio/TRAN.mp3")) {
        return new Response(new Uint8Array([0xaa, 0xbb, 0xcc]).buffer, {
          status: 200,
          headers: { "Content-Type": "audio/mpeg" },
        });
      }
      if (url.includes("/api/tts")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { languageCode: string };
        ttsCalls.push(body.languageCode);
        await new Promise((r) => setTimeout(r, 15));
        const tagByte = body.languageCode === "ta-IN" ? 1 : body.languageCode === "hi-IN" ? 2 : 3;
        return new Response(new Uint8Array([tagByte, 0x11, 0x22]).buffer, {
          status: 200,
          headers: {
            "Content-Type": "audio/wav",
            "X-TTS-Speaker": "simran",
            "X-TTS-Provider": "bulbul:v3",
          },
        });
      }
      return new Response("not found", { status: 404 });
    });

    // In-flight deduplication: 2 concurrent requests for identical text make 1 /api/tts call
    const [r1, r2] = await Promise.all([
      fetchSarvamSpeech({
        text: "Same announcement",
        languageCode: "ta-IN",
        voice: "female",
        model: "bulbul:v3",
        speaker: "simran",
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
      fetchSarvamSpeech({
        text: "Same announcement",
        languageCode: "ta-IN",
        voice: "female",
        model: "bulbul:v3",
        speaker: "simran",
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
    ]);
    expect(ttsCalls).toEqual(["ta-IN"]);
    expect(r1.audioData.byteLength).toBe(3);
    expect(r2.audioData.byteLength).toBe(3);

    // Offline cache miss throws explicit OFFLINE_CACHE_MISS without hitting fetch or SpeechSynthesis
    setOnlineState(false);
    await expect(
      fetchSarvamSpeech({
        text: "Never cached announcement",
        languageCode: "en-IN",
        voice: "female",
        model: "bulbul:v3",
        speaker: "simran",
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({
      code: "OFFLINE_CACHE_MISS",
    });

    // Render ControlPanel + OutputPanel, play online once (caches ta/hi/en), then switch offline & replay
    setOnlineState(true);
    ttsCalls.length = 0;
    const { AudioContextCtor, startedBuffers } = createLiveAudioContextCtor();
    vi.stubGlobal("AudioContext", AudioContextCtor);
    vi.stubGlobal("fetch", fetchMock);

    render(
      <RailKuralProvider>
        <ControlPanel />
        <OutputPanel />
      </RailKuralProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Generate Announcement$/i }));
    await waitFor(() => expect(screen.getByTestId("script-preview")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /^Play$/i }));
    await waitFor(() => {
      expect(ttsCalls).toEqual(["ta-IN", "hi-IN", "en-IN"]);
      expect(screen.getByRole("status").textContent).toContain("Ready to speak");
    });

    // Now go offline & replay the SAME announcement -> uses IndexedDB cache (0 /api/tts calls)
    setOnlineState(false);
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    ttsCalls.length = 0;
    startedBuffers.length = 0;
    const playedIntroSrcs: string[] = [];
    vi.stubGlobal(
      "Audio",
      class MockOfflineHtmlAudio {
        preload = "auto";
        currentTime = 0;
        paused = true;
        volume = 1;
        src = "";
        private listeners = new Map<string, Set<EventListener>>();
        constructor(src = "") {
          this.src = src;
        }
        addEventListener(type: string, cb: EventListener) {
          const set = this.listeners.get(type) ?? new Set();
          set.add(cb);
          this.listeners.set(type, set);
        }
        removeEventListener(type: string, cb: EventListener) {
          this.listeners.get(type)?.delete(cb);
        }
        play = vi.fn(async () => {
          this.paused = false;
          playedIntroSrcs.push(this.src);
          queueMicrotask(() => {
            this.paused = true;
            for (const cb of this.listeners.get("ended") ?? []) {
              cb(new Event("ended"));
            }
          });
        });
        pause = vi.fn(() => {
          this.paused = true;
        });
      },
    );

    fireEvent.click(screen.getByRole("button", { name: /^Play$/i }));
    await waitFor(() => {
      expect(ttsCalls).toEqual([]);
      expect(screen.queryByTestId("voice-engine-detail")).toBeNull();
      expect(screen.getByRole("status").textContent).toContain("Ready to speak");
    });
    expect(playedIntroSrcs.some((src) => src.includes("/audio/TRAN.mp3"))).toBe(true);
    expect(startedBuffers).toHaveLength(3); // Tamil -> Hindi -> English
  });

  it("supports offline WAV export from cached clips, fails cleanly with missing languages when uncached offline, and exports TXT offline", async () => {
    const fakeIdb = createFakeIndexedDb();
    vi.stubGlobal("indexedDB", fakeIdb.factory);
    const MockOffline = createOfflineContextCtor();

    const form = {
      ...DEFAULT_FORM,
      trainNumber: "12635",
      trainName: "Vaigai Express",
      platform: 2,
      languages: ["ta", "hi", "en"] as Array<"ta" | "hi" | "en">,
      voice: "female" as const,
      playAd: false,
    };
    const entry: HistoryEntry = {
      id: "offline-export-entry",
      createdAt: Date.now(),
      form,
      script: generateAnnouncement(form),
    };

    // TXT export works completely offline with zero TTS cache
    setOnlineState(false);
    const txtBlob = createTextExportBlob(entry);
    expect(txtBlob.size).toBeGreaterThan(20);

    // Seed only Tamil in cache -> Single Tamil WAV succeeds offline, Full WAV fails naming Hindi, English
    setOnlineState(true);
    const taFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/audio/TRAN.mp3")) {
        return new Response(new Uint8Array([0xaa, 0xbb]).buffer, { status: 200 });
      }
      return new Response(new Uint8Array([0x11, 0x22, 0x33]).buffer, {
        status: 200,
        headers: { "X-TTS-Speaker": "simran", "X-TTS-Provider": "bulbul:v3" },
      });
    });

    await exportAnnouncementWav({
      entry,
      scope: "ta",
      introEnabled: false,
      volume: 80,
      ambienceEnabled: false,
      ambienceLevel: 0,
      paEffectsEnabled: false,
      auditionVoices: { ta: "simran", hi: "simran", en: "simran" },
      fetchImpl: taFetch as unknown as typeof fetch,
      offlineAudioContextCtor: MockOffline as unknown as typeof OfflineAudioContext,
    });

    setOnlineState(false);
    const offlineOnlyIntroFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/audio/TRAN.mp3")) {
        return new Response(new Uint8Array([0xaa, 0xbb]).buffer, { status: 200 });
      }
      throw new TypeError("Offline network unavailable");
    });

    // Single Tamil WAV succeeds offline from IndexedDB cache
    const offlineTaWav = await exportAnnouncementWav({
      entry,
      scope: "ta",
      introEnabled: true,
      volume: 80,
      ambienceEnabled: false,
      ambienceLevel: 0,
      paEffectsEnabled: true,
      auditionVoices: { ta: "simran", hi: "simran", en: "simran" },
      fetchImpl: offlineOnlyIntroFetch as unknown as typeof fetch,
      offlineAudioContextCtor: MockOffline as unknown as typeof OfflineAudioContext,
    });
    expect(offlineTaWav.filename).toBe("RailKural_12635_Tamil.wav");
    expect(offlineTaWav.blob.size).toBeGreaterThan(44);

    // Full WAV offline fails clearly listing Hindi and English (not producing silent WAV)
    await expect(
      exportAnnouncementWav({
        entry,
        scope: "full",
        introEnabled: true,
        volume: 80,
        ambienceEnabled: false,
        ambienceLevel: 0,
        paEffectsEnabled: true,
        auditionVoices: { ta: "simran", hi: "simran", en: "simran" },
        fetchImpl: offlineOnlyIntroFetch as unknown as typeof fetch,
        offlineAudioContextCtor: MockOffline as unknown as typeof OfflineAudioContext,
      }),
    ).rejects.toThrow(/Hindi, English/);

    // Now cache Hindi & English online, then export Full Announcement WAV completely offline
    setOnlineState(true);
    await exportAnnouncementWav({
      entry,
      scope: "full",
      introEnabled: true,
      volume: 80,
      ambienceEnabled: false,
      ambienceLevel: 0,
      paEffectsEnabled: true,
      auditionVoices: { ta: "simran", hi: "simran", en: "simran" },
      fetchImpl: taFetch as unknown as typeof fetch,
      offlineAudioContextCtor: MockOffline as unknown as typeof OfflineAudioContext,
    });

    setOnlineState(false);
    const offlineFullWav = await exportAnnouncementWav({
      entry,
      scope: "full",
      introEnabled: true,
      volume: 80,
      ambienceEnabled: true,
      ambienceLevel: 50,
      paEffectsEnabled: true,
      auditionVoices: { ta: "simran", hi: "simran", en: "simran" },
      fetchImpl: offlineOnlyIntroFetch as unknown as typeof fetch,
      offlineAudioContextCtor: MockOffline as unknown as typeof OfflineAudioContext,
    });
    expect(offlineFullWav.filename).toBe("RailKural_12635_Full_Announcement.wav");
    expect(offlineFullWav.blob.size).toBeGreaterThan(44);
  });

  it("displays network indicator, PWA install UI, audio cache stats/controls in Preferences, and clears cache without wiping saved user data", async () => {
    const fakeIdb = createFakeIndexedDb();
    vi.stubGlobal("indexedDB", fakeIdb.factory);

    window.localStorage.setItem(
      STORAGE_KEYS.templates,
      JSON.stringify([{ id: "tpl-keep", name: "Keep Template", demo: false, form: DEFAULT_FORM }]),
    );

    const taSettings = resolveCanonicalTtsSettings({
      languageCode: "ta-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
    });
    await putCachedAudio({
      key: "pref-test-clip",
      language: "ta",
      voicePersona: "simran",
      audioData: new Uint8Array(2048).fill(7).buffer,
      speaker: "simran",
      provider: "bulbul:v3",
      settings: taSettings,
    });

    const promptSpy = vi.fn(async () => {});
    const fakeInstallEvent = Object.assign(new Event("beforeinstallprompt"), {
      prompt: promptSpy,
      userChoice: Promise.resolve({ outcome: "accepted" as const, platform: "web" }),
    });

    render(
      <RailKuralProvider>
        <AppShell>
          <PreferencesPage />
        </AppShell>
      </RailKuralProvider>,
    );

    // Offline/Online status updates reactively
    expect(screen.getByTestId("pref-network-status").textContent?.toLowerCase()).toBe("online");
    act(() => {
      setOnlineState(false);
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByTestId("pref-network-status").textContent?.toLowerCase()).toBe("offline");
    expect(
      screen
        .getAllByTestId("network-status-indicator")
        .some((el) => /offline/i.test(el.textContent ?? "")),
    ).toBe(true);

    act(() => {
      setOnlineState(true);
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.getByTestId("pref-network-status").textContent?.toLowerCase()).toBe("online");

    // beforeinstallprompt shows Install UI and triggers prompt
    act(() => {
      window.dispatchEvent(fakeInstallEvent);
    });
    await waitFor(() => expect(screen.getByTestId("pref-pwa-install")).toBeTruthy());
    fireEvent.click(screen.getByTestId("pref-pwa-install"));
    await waitFor(() => expect(promptSpy).toHaveBeenCalledTimes(1));

    // Cache stats & limit selector
    await waitFor(() => {
      expect(screen.getByTestId("pref-cache-count").textContent).toContain("1 clip");
    });
    fireEvent.click(screen.getByTestId("pref-cache-limit-200"));
    await waitFor(() => {
      expect(screen.getByTestId("pref-cache-usage").textContent).toContain("200 MB");
    });

    // Clear Audio Cache clears IndexedDB but preserves localStorage saved templates
    fireEvent.click(screen.getByTestId("pref-clear-cache-btn"));
    fireEvent.click(screen.getByTestId("pref-clear-cache-confirm"));

    await waitFor(() => {
      expect(screen.getByTestId("pref-cache-count").textContent).toContain("0 clips");
    });
    expect(window.localStorage.getItem(STORAGE_KEYS.templates)).toContain("Keep Template");
  });

  it("Phase 8 – builds precache manifest including JS/CSS, logo, and favicon while excluding admin bundles", () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rk-precache-"));
    try {
      const writeAsset = (rel: string, content = "ok") => {
        const full = path.join(tmpRoot, rel);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, content, "utf8");
      };
      writeAsset("assets/index-aaa111.js", "console.log('index')");
      writeAsset("assets/styles-bbb222.css", "body{}");
      writeAsset("assets/admin-zzz999.js", "console.log('admin')");
      writeAsset("assets/aistudio/RailKural__Voice_of_Every_Station_eceaa4a9.png", "png");
      writeAsset("favicon.png", "png");
      writeAsset("favicon.svg", "<svg/>");
      writeAsset("manifest.webmanifest", "{}");
      writeAsset("pwa-192x192.png", "png");
      writeAsset("pwa-512x512.png", "png");
      writeAsset("pwa-maskable-512x512.png", "png");
      writeAsset("apple-touch-icon.png", "png");
      writeAsset("audio/TRAN.mp3", "mp3data");
      writeAsset("fonts/IBMPlexMono-Regular.woff2", "font");

      const manifest = collectProductionPrecacheAssets(tmpRoot);
      expect(manifest.buildId).toMatch(/^[a-f0-9]{12}$/);
      expect(manifest.missingRequired).toEqual([]);
      expect(manifest.buildAssets).toContain("/assets/index-aaa111.js");
      expect(manifest.buildAssets).toContain("/assets/styles-bbb222.css");
      expect(manifest.buildAssets).toContain(
        "/assets/aistudio/RailKural__Voice_of_Every_Station_eceaa4a9.png",
      );
      expect(manifest.buildAssets).toContain("/favicon.png");
      expect(manifest.buildAssets).toContain("/audio/TRAN.mp3");
      expect(manifest.buildAssets).toContain("/fonts/IBMPlexMono-Regular.woff2");
      expect(manifest.buildAssets.some((a) => a.includes("admin-"))).toBe(false);

      const template = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
      const builtSw = injectPrecacheManifestIntoSwSource(template, manifest);
      expect(builtSw).toContain(`const BUILD_ID = "${manifest.buildId}"`);
      expect(builtSw).toContain('"/assets/index-aaa111.js"');
      expect(builtSw).toContain('"/assets/styles-bbb222.css"');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("Phase 8 – handles safe v4 updates, visible precache/registration errors, trailing slashes, 5xx fallback, and TRAN.mp3 byte-range synthesis", async () => {
    const templateSw = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
    const builtSw = injectPrecacheManifestIntoSwSource(templateSw, {
      buildId: "test12345678",
      buildAssets: [
        "/assets/index-test123.js",
        "/assets/styles-test123.css",
        "/assets/aistudio/RailKural__Voice_of_Every_Station_eceaa4a9.png",
        "/favicon.png",
        "/audio/TRAN.mp3",
      ],
    });

    // 1. Verify registration error is logged visibly and recorded in diagnostics
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        controller: null,
        register: vi.fn(async () => {
          throw new DOMException("SecurityError: blocked", "SecurityError");
        }),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
    const { registerRailKuralServiceWorker, getOfflineRuntimeDiagnostics } =
      await import("@/lib/railkural/pwa");
    const failedReg = await registerRailKuralServiceWorker();
    expect(failedReg).toBeNull();
    expect(warnSpy).toHaveBeenCalled();
    expect(getOfflineRuntimeDiagnostics().lastRegistrationError).toContain("SecurityError");

    // 2. Build simulated SW v4 environment with previous v3 asset cache and 2 open windows
    const mp3Bytes = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const cacheStore = new Map<string, Map<string, Response>>([
      [
        "railkural-assets-v3",
        new Map([["/assets/legacy-prev.js", new Response("legacy-ok", { status: 200 })]]),
      ],
      ["railkural-shell-v3", new Map([["/", new Response("old-shell", { status: 200 })]])],
    ]);
    const mockCaches = {
      open: vi.fn(async (name: string) => {
        let m = cacheStore.get(name);
        if (!m) {
          m = new Map();
          cacheStore.set(name, m);
        }
        return {
          put: vi.fn(async (req: RequestInfo, res: Response) => {
            const key = typeof req === "string" ? req : req.url;
            m!.set(key, res);
          }),
          match: vi.fn(async (req: RequestInfo) => {
            const key = typeof req === "string" ? req : req.url;
            const hit =
              m!.get(key) ?? (key.startsWith("http") ? m!.get(new URL(key).pathname) : undefined);
            return hit ? hit.clone() : undefined;
          }),
          keys: vi.fn(async () => Array.from(m!.keys())),
          delete: vi.fn(async (key: string) => m!.delete(key)),
        };
      }),
      keys: vi.fn(async () => Array.from(cacheStore.keys())),
      delete: vi.fn(async (name: string) => cacheStore.delete(name)),
    };

    const swListeners = new Map<string, (ev: unknown) => void>();
    const skipWaiting = vi.fn(async () => {});
    const claim = vi.fn(async () => {});
    const swFetch = vi.fn(async (input: RequestInfo | URL) => {
      const urlStr = typeof input === "string" ? input : input.toString();
      if (urlStr === "/audio/TRAN.mp3") {
        return new Response(mp3Bytes.slice(0).buffer, {
          status: 200,
          headers: { "Content-Type": "audio/mpeg" },
        });
      }
      if (urlStr === "/contact") {
        return new Response("<html><body>Contact Cached Page</body></html>", {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      }
      if (urlStr === "/assets/index-test123.js") {
        return new Response("console.log('ok')", { status: 200 });
      }
      if (urlStr === "/assets/styles-test123.css") {
        return new Response("body{color:white}", { status: 200 });
      }
      return new Response(`ok:${urlStr}`, { status: 200 });
    });

    const swSelf = {
      location: { origin: "http://localhost:3000" },
      registration: { active: null },
      caches: mockCaches,
      clients: {
        claim,
        matchAll: vi.fn(async () => [{ id: "win-1" }, { id: "win-2" }]),
      },
      skipWaiting,
      addEventListener: (t: string, cb: (ev: unknown) => void) => swListeners.set(t, cb),
    };
    new Function("self", "caches", "fetch", "Response", "URL", builtSw)(
      swSelf,
      mockCaches,
      swFetch,
      Response,
      URL,
    );

    // Install succeeds, caches all build assets + routes, and calls skipWaiting on first install
    let installP: Promise<void> = Promise.resolve();
    swListeners.get("install")?.({
      waitUntil: (p: Promise<void>) => {
        installP = p;
      },
    });
    await installP;
    expect(skipWaiting).toHaveBeenCalledTimes(1);
    expect(cacheStore.get("railkural-assets-v4")?.has("/assets/index-test123.js")).toBe(true);
    expect(cacheStore.get("railkural-assets-v4")?.has("/assets/styles-test123.css")).toBe(true);
    expect(cacheStore.get("railkural-assets-v4")?.has("/favicon.png")).toBe(true);

    // Activate deletes obsolete shell-v4 but retains railkural-assets-v4 while 2 windows are open
    let activateP: Promise<void> = Promise.resolve();
    swListeners.get("activate")?.({
      waitUntil: (p: Promise<void>) => {
        activateP = p;
      },
    });
    await activateP;
    expect(claim).toHaveBeenCalledTimes(1);
    expect(cacheStore.has("railkural-shell-v3")).toBe(false);
    expect(cacheStore.has("railkural-assets-v3")).toBe(true);

    // Legacy hashed asset from v3 remains readable during transition
    let legacyAssetP: Promise<Response> | null = null;
    swListeners.get("fetch")?.({
      request: {
        method: "GET",
        mode: "cors",
        url: "http://localhost:3000/assets/legacy-prev.js",
        headers: new Headers(),
      },
      respondWith: (p: Promise<Response>) => {
        legacyAssetP = p;
      },
    });
    expect(await (await legacyAssetP!).text()).toBe("legacy-ok");

    // CLEANUP_LEGACY_CACHES removes railkural-assets-v4 safely when requested
    let cleanupP: Promise<void> = Promise.resolve();
    swListeners.get("message")?.({
      data: { type: "CLEANUP_LEGACY_CACHES" },
      waitUntil: (p: Promise<void>) => {
        cleanupP = p;
      },
    });
    await cleanupP;
    expect(cacheStore.has("railkural-assets-v3")).toBe(false);

    // Trailing slash /contact/ resolves to cached /contact offline
    setOnlineState(false);
    let slashP: Promise<Response> | null = null;
    swListeners.get("fetch")?.({
      request: {
        method: "GET",
        mode: "navigate",
        url: "http://localhost:3000/contact/",
        headers: new Headers(),
      },
      respondWith: (p: Promise<Response>) => {
        slashP = p;
      },
    });
    expect(await (await slashP!).text()).toContain("Contact Cached Page");

    // Online HTTP 502 error falls back to cached page
    setOnlineState(true);
    swFetch.mockResolvedValueOnce(new Response("Bad Gateway", { status: 502 }));
    let err5xxP: Promise<Response> | null = null;
    swListeners.get("fetch")?.({
      request: {
        method: "GET",
        mode: "navigate",
        url: "http://localhost:3000/contact",
        headers: new Headers(),
      },
      respondWith: (p: Promise<Response>) => {
        err5xxP = p;
      },
    });
    const res5xx = await err5xxP!;
    expect(res5xx.status).toBe(200);
    expect(await res5xx.text()).toContain("Contact Cached Page");

    // Offline TRAN.mp3 single-byte Range request returns valid 206 Partial Content
    setOnlineState(false);
    let range206P: Promise<Response> | null = null;
    swListeners.get("fetch")?.({
      request: {
        method: "GET",
        mode: "no-cors",
        url: "http://localhost:3000/audio/TRAN.mp3",
        headers: new Headers({ Range: "bytes=2-5" }),
      },
      respondWith: (p: Promise<Response>) => {
        range206P = p;
      },
    });
    const range206 = await range206P!;
    expect(range206.status).toBe(206);
    expect(range206.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(range206.headers.get("content-length")).toBe("4");
    expect(range206.headers.get("accept-ranges")).toBe("bytes");
    expect(Array.from(new Uint8Array(await range206.arrayBuffer()))).toEqual([2, 3, 4, 5]);

    // Offline TRAN.mp3 unsatisfiable Range returns 416
    let range416P: Promise<Response> | null = null;
    swListeners.get("fetch")?.({
      request: {
        method: "GET",
        mode: "no-cors",
        url: "http://localhost:3000/audio/TRAN.mp3",
        headers: new Headers({ Range: "bytes=99-120" }),
      },
      respondWith: (p: Promise<Response>) => {
        range416P = p;
      },
    });
    const range416 = await range416P!;
    expect(range416.status).toBe(416);
    expect(range416.headers.get("content-range")).toBe("bytes */10");

    // Shared parser edge cases
    expect(parseSingleByteRange("bytes=-3", 10)).toEqual({
      kind: "partial",
      start: 7,
      end: 9,
      length: 3,
      totalLength: 10,
    });
    expect(parseSingleByteRange("bytes=0-1, 4-5", 10)).toEqual({ kind: "ignore" });
    expect(parseSingleByteRange("bytes=5-2", 10)).toEqual({
      kind: "unsatisfiable",
      totalLength: 10,
    });

    // Essential precache failure logs visibly, reports via GET_PRECACHE_STATUS, and fails install
    const failSwListeners = new Map<string, (ev: unknown) => void>();
    const failFetch = vi.fn(async (input: RequestInfo | URL) => {
      const urlStr = typeof input === "string" ? input : input.toString();
      if (urlStr === "/assets/index-test123.js") {
        return new Response("Not Found", { status: 404 });
      }
      return new Response("ok", { status: 200 });
    });
    new Function("self", "caches", "fetch", "Response", "URL", builtSw)(
      {
        location: { origin: "http://localhost:3000" },
        registration: { active: null },
        caches: mockCaches,
        clients: { claim: vi.fn(async () => {}) },
        skipWaiting: vi.fn(async () => {}),
        addEventListener: (t: string, cb: (ev: unknown) => void) => failSwListeners.set(t, cb),
      },
      mockCaches,
      failFetch,
      Response,
      URL,
    );
    let failInstallP: Promise<void> = Promise.resolve();
    failSwListeners.get("install")?.({
      waitUntil: (p: Promise<void>) => {
        failInstallP = p;
      },
    });
    await expect(failInstallP).rejects.toThrow(/Essential precache failed/);
    expect(errSpy).toHaveBeenCalled();

    const statusReplies: Array<{
      report: { failed: Array<{ url: string; status: number | null }> };
    }> = [];
    failSwListeners.get("message")?.({
      data: { type: "GET_PRECACHE_STATUS" },
      ports: [
        {
          postMessage: (msg: (typeof statusReplies)[number]) => {
            statusReplies.push(msg);
          },
        },
      ],
    });
    expect(
      statusReplies[0]?.report.failed.some(
        (f) => f.url === "/assets/index-test123.js" && f.status === 404,
      ),
    ).toBe(true);
  });

  it("Phase 8 – caches published train catalogue under railkural.public-config.v1 and respects pwaOfflineEnabled=false", async () => {
    // Existing user data must remain completely untouched
    window.localStorage.setItem(STORAGE_KEYS.customTrains, JSON.stringify([{ number: "09999" }]));
    window.localStorage.setItem(STORAGE_KEYS.favouriteTrains, JSON.stringify(["12637"]));

    // Pre-seed cached snapshot with pwaOfflineEnabled=false -> must NOT be used offline
    window.localStorage.setItem(
      PUBLIC_CONFIG_CACHE_KEY,
      JSON.stringify({
        configured: true,
        adsEnabled: false,
        settings: {
          websiteName: "RailKural",
          websiteTagline: "The Voice of Every Station",
          maintenanceMode: false,
          publicWebsiteNotice: "",
          defaultDisplayMode: "3d",
          publicWebsiteStatus: "operational",
          features: {
            station3dEnabled: true,
            station2dEnabled: true,
            autoCameraEnabled: true,
            ledBoardsEnabled: true,
            platformAmbienceEnabled: true,
            introChimeEnabled: true,
            publicTrainFinderEnabled: true,
            publicConsoleEnabled: true,
            pwaOfflineEnabled: false,
          },
          updatedAt: null,
        },
        trains: [
          {
            number: "22999",
            name: "Should Stay Hidden Offline",
            origin: "Chennai",
            destination: "Erode",
            via: [],
            departs: "--:--",
            arrives: "--:--",
            platform: null,
            coaches: [],
          },
        ],
        announcements: [],
        fetchedAt: new Date().toISOString(),
      }),
    );

    setOnlineState(false);
    const { usePublicConfig } = await import("@/lib/railkural/public-config");
    function Probe() {
      const cfg = usePublicConfig();
      return (
        <div data-testid="cfg-probe">
          {cfg.isUsingCachedData ? "cached" : "live"}|{cfg.publishedTrains.length}
        </div>
      );
    }

    render(
      <PublicConfigProvider>
        <Probe />
      </PublicConfigProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("cfg-probe").textContent).toBe("live|0");
    });
    expect(window.localStorage.getItem(STORAGE_KEYS.customTrains)).toContain("09999");
    expect(window.localStorage.getItem(STORAGE_KEYS.favouriteTrains)).toContain("12637");
  });
});
