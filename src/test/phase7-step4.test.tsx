import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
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

import {
  __resetAudioCacheForTests,
  clearAudioCache,
  computeTtsCacheKey,
  enforceAudioCacheBudget,
  getAudioCacheDiagnostics,
  getAudioCacheStats,
  getCachedAudio,
  getProtectedCacheKeys,
  getSafeStorageEstimate,
  putCachedAudio,
  releaseActiveCacheKey,
  resolveCanonicalTtsSettings,
  retainActiveCacheKey,
  setConfiguredAudioCacheMaxMb,
} from "@/lib/railkural/audio-cache";
import {
  __resetPwaForTests,
  checkForServiceWorkerUpdate,
  getOfflineRuntimeDiagnostics,
  getPwaSnapshot,
  initializePwaLifecycle,
  markUpdateDeferredForActivePlayback,
  restoreDeferredUpdateToAvailable,
} from "@/lib/railkural/pwa";
import {
  __clearInFlightTtsRequestsForTests,
  fetchSarvamSpeech,
} from "@/lib/railkural/speech-engine";
import { STORAGE_KEYS } from "@/lib/railkural/storage";
import { RailKuralProvider, useRailKural } from "@/lib/railkural/store";
import { PreferencesPage } from "@/routes/preferences";

interface CursorFakeIdbOptions {
  quotaLimitBytes?: number;
  seedRawRecord?: { key: string; value: unknown };
}

function createCursorFakeIndexedDb(options: CursorFakeIdbOptions = {}) {
  const stores = new Map<string, Map<string, unknown>>();
  const initialStore = new Map<string, unknown>();
  if (options.seedRawRecord) {
    initialStore.set(options.seedRawRecord.key, options.seedRawRecord.value);
  }
  stores.set("tts-audio", initialStore);

  const getAllSpy = vi.fn();
  const openCursorSpy = vi.fn();
  let currentTotalBytes = 0;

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
  recomputeSize(initialStore);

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

  const makeCursorReq = (s: Map<string, unknown>, sortByLastUsedAt: boolean) => {
    openCursorSpy();
    const req = {
      result: null as unknown as IDBCursorWithValue | null,
      error: null as DOMException | null,
      onsuccess: null as ((ev: Event) => void) | null,
      onerror: null as ((ev: Event) => void) | null,
    };
    const entries = Array.from(s.entries());
    if (sortByLastUsedAt) {
      entries.sort((a, b) => {
        const la =
          typeof a[1] === "object" && a[1] !== null && "lastUsedAt" in a[1]
            ? Number((a[1] as { lastUsedAt: unknown }).lastUsedAt) || 0
            : 0;
        const lb =
          typeof b[1] === "object" && b[1] !== null && "lastUsedAt" in b[1]
            ? Number((b[1] as { lastUsedAt: unknown }).lastUsedAt) || 0
            : 0;
        return la - lb;
      });
    }
    let idx = 0;

    const advance = () => {
      queueMicrotask(() => {
        if (idx >= entries.length) {
          req.result = null;
          req.onsuccess?.(new Event("success"));
          return;
        }
        const [entryKey, entryValue] = entries[idx++]!;
        req.result = {
          key: entryKey,
          value: entryValue,
          delete: () => {
            s.delete(entryKey);
            recomputeSize(s);
          },
          continue: () => {
            advance();
          },
        } as unknown as IDBCursorWithValue;
        req.onsuccess?.(new Event("success"));
      });
    };
    advance();
    return req as unknown as IDBRequest<IDBCursorWithValue | null>;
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
              indexNames: {
                contains: (name: string) => name === "lastUsedAt",
              },
              index: () => ({
                openCursor: () => makeCursorReq(s, true),
              }),
              openCursor: () => makeCursorReq(s, false),
              get: (key: string) => makeReq(() => s.get(key)),
              getAll: () => {
                getAllSpy();
                return makeReq(() => Array.from(s.values()));
              },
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
          }, 12);
          return txObj as unknown as IDBTransaction;
        },
      };

      const openReq = {
        result: dbObj,
        error: null,
        onsuccess: null as ((ev: Event) => void) | null,
        onerror: null as ((ev: Event) => void) | null,
        onupgradeneeded: null as ((ev: IDBVersionChangeEvent) => void) | null,
      };
      queueMicrotask(() => {
        openReq.onupgradeneeded?.(new Event("upgradeneeded") as IDBVersionChangeEvent);
        openReq.onsuccess?.(new Event("success"));
      });
      return openReq as unknown as IDBOpenDBRequest;
    },
  };

  return { factory, stores, getAllSpy, openCursorSpy };
}

function makeFakeWavBuffer(byteLength: number, fillByte = 0x52): ArrayBuffer {
  const buf = new ArrayBuffer(byteLength);
  new Uint8Array(buf).fill(fillByte);
  return buf;
}

describe("Phase 7 Step 4 – Offline performance, cache resilience & SW hardening", () => {
  beforeEach(() => {
    window.localStorage.clear();
    __resetAudioCacheForTests();
    __clearInFlightTtsRequestsForTests();
    __resetPwaForTests();
    setConfiguredAudioCacheMaxMb(100);
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => true,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    delete (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    __resetAudioCacheForTests();
    __clearInFlightTtsRequestsForTests();
    __resetPwaForTests();
  });

  it("uses incremental cursor scanning instead of getAll() when reading/evicting and purges corrupt entries", async () => {
    const idb = createCursorFakeIndexedDb({
      seedRawRecord: {
        key: "corrupt-seed",
        value: { key: "corrupt-seed", sizeBytes: -5 },
      },
    });
    (globalThis as { indexedDB?: IDBFactory }).indexedDB = idb.factory;

    const settings = resolveCanonicalTtsSettings({
      languageCode: "ta-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
    });

    const writeRes = await putCachedAudio({
      key: "tts-v1:cursor-entry",
      language: "ta",
      voicePersona: "simran",
      audioData: makeFakeWavBuffer(4096),
      speaker: "simran",
      provider: "bulbul:v3",
      settings,
      now: 1000,
    });

    expect(writeRes.cached).toBe(true);
    expect(idb.openCursorSpy).toHaveBeenCalled();
    expect(idb.getAllSpy).not.toHaveBeenCalled();

    const stats = await getAudioCacheStats();
    expect(stats.entryCount).toBe(1);
    expect(stats.totalBytes).toBe(4096);
    expect(idb.getAllSpy).not.toHaveBeenCalled();
    expect(stats.diagnostics?.corruptedPurgedCount).toBeGreaterThanOrEqual(1);
  });

  it("recovers from initial QuotaExceededError by progressively evicting unprotected entries, and handles total quota exhaustion safely", async () => {
    // Allow 12000 bytes so writing a 10000 byte clip alongside 5000 byte existing clip succeeds ONLY after aggressive retry eviction
    const idb = createCursorFakeIndexedDb({ quotaLimitBytes: 12000 });
    (globalThis as { indexedDB?: IDBFactory }).indexedDB = idb.factory;

    const settings = resolveCanonicalTtsSettings({
      languageCode: "ta-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
    });

    await putCachedAudio({
      key: "tts-v1:old-a",
      language: "ta",
      voicePersona: "simran",
      audioData: makeFakeWavBuffer(5000),
      speaker: "simran",
      provider: "bulbul:v3",
      settings,
      maxTotalBytes: 20000,
      now: 100,
    });

    await putCachedAudio({
      key: "tts-v1:old-b",
      language: "ta",
      voicePersona: "simran",
      audioData: makeFakeWavBuffer(5000),
      speaker: "simran",
      provider: "bulbul:v3",
      settings,
      maxTotalBytes: 20000,
      now: 200,
    });

    // 5000 + 5000 + 9000 = 19000 <= maxTotalBytes(20000), so initial attempt hits IDB 12000 quota limit,
    // triggers retry 1 (target = 25% of 20000 = 5000 clamped to record.sizeBytes=9000), evicts old-a & old-b, and succeeds!
    const recoveryWrite = await putCachedAudio({
      key: "tts-v1:large-new",
      language: "ta",
      voicePersona: "simran",
      audioData: makeFakeWavBuffer(9000),
      speaker: "simran",
      provider: "bulbul:v3",
      settings,
      maxTotalBytes: 20000,
      now: 300,
    });

    expect(recoveryWrite.cached).toBe(true);
    expect(recoveryWrite.quotaRetried).toBe(true);
    expect(recoveryWrite.evictedCount).toBe(2);

    // Seed user localStorage data to prove quota failure & recovery never touches user data
    window.localStorage.setItem(STORAGE_KEYS.history, JSON.stringify([{ id: "hist-safe" }]));
    window.localStorage.setItem(STORAGE_KEYS.queue, JSON.stringify([{ id: "q-safe" }]));

    // Now test hard quota exhaustion (15000 > 12000 even after evicting everything) -> fails softly, live TTS continues!
    const exhaustedFetch = vi.fn(async () => {
      return new Response(makeFakeWavBuffer(15000), {
        status: 200,
        headers: { "X-TTS-Speaker": "simran", "X-TTS-Provider": "bulbul:v3" },
      });
    });

    const speechResult = await fetchSarvamSpeech({
      text: "Quota overflow test announcement",
      languageCode: "ta-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
      fetchImpl: exhaustedFetch as unknown as typeof fetch,
    });

    expect(speechResult.audioData.byteLength).toBe(15000);
    expect(speechResult.cacheStatus).toBe("miss");
    expect(speechResult.cacheWriteResult?.cached).toBe(false);
    expect(speechResult.cacheWriteResult?.reason).toBe("QUOTA_EXCEEDED");

    const diag = getAudioCacheDiagnostics();
    expect(diag.quotaFailures).toBeGreaterThanOrEqual(1);
    expect(diag.lastStatusMessage).toMatch(/storage quota/i);
    expect(window.localStorage.getItem(STORAGE_KEYS.history)).toContain("hist-safe");
    expect(window.localStorage.getItem(STORAGE_KEYS.queue)).toContain("q-safe");
  });

  it("serializes concurrent cache writes & evictions and protects active playback keys", async () => {
    const idb = createCursorFakeIndexedDb();
    (globalThis as { indexedDB?: IDBFactory }).indexedDB = idb.factory;

    const settings = resolveCanonicalTtsSettings({
      languageCode: "en-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
    });

    // Retain the oldest key as actively playing
    const activeKey = "tts-v1:active-playing";
    retainActiveCacheKey(activeKey);

    await Promise.all([
      putCachedAudio({
        key: activeKey,
        language: "en",
        voicePersona: "simran",
        audioData: makeFakeWavBuffer(4000),
        speaker: "simran",
        provider: "bulbul:v3",
        settings,
        maxTotalBytes: 10000,
        now: 100,
      }),
      putCachedAudio({
        key: "tts-v1:middle",
        language: "en",
        voicePersona: "simran",
        audioData: makeFakeWavBuffer(4000),
        speaker: "simran",
        provider: "bulbul:v3",
        settings,
        maxTotalBytes: 10000,
        now: 200,
      }),
      putCachedAudio({
        key: "tts-v1:newest",
        language: "en",
        voicePersona: "simran",
        audioData: makeFakeWavBuffer(4000),
        speaker: "simran",
        provider: "bulbul:v3",
        settings,
        maxTotalBytes: 10000,
        now: 300,
      }),
      enforceAudioCacheBudget(10000),
    ]);

    const statsDuringPlay = await getAudioCacheStats(10000);
    expect(statsDuringPlay.totalBytes).toBeLessThanOrEqual(10000);

    // Even though activeKey had the oldest timestamp (100), it must remain cached while retained
    const activeHit = await getCachedAudio(activeKey);
    expect(activeHit).not.toBeNull();
    expect(getProtectedCacheKeys()).toContain(activeKey);

    // Releasing protection allows normal LRU eviction again
    releaseActiveCacheKey(activeKey);
    expect(getProtectedCacheKeys()).toEqual([]);

    await enforceAudioCacheBudget(4000);
    const statsAfterRelease = await getAudioCacheStats(4000);
    expect(statsAfterRelease.totalBytes).toBeLessThanOrEqual(4000);
  });

  it("handles browser StorageManager API missing or throwing without assuming persistence", async () => {
    const originalStorage = navigator.storage;

    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: undefined,
    });
    const missingEst = await getSafeStorageEstimate();
    expect(missingEst.supported).toBe(false);
    expect(missingEst.persisted).toBeNull();

    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        estimate: vi.fn().mockRejectedValue(new Error("Restricted storage")),
        persisted: vi.fn().mockRejectedValue(new Error("Restricted persistence")),
      },
    });
    const throwingEst = await getSafeStorageEstimate();
    expect(throwingEst.supported).toBe(false);
    expect(throwingEst.quotaBytes).toBeNull();
    expect(throwingEst.persisted).toBeNull();

    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: originalStorage,
    });
  });

  it("protects active announcement cache keys during live RailKuralProvider playback and restores deferred SW updates once idle", async () => {
    const idb = createCursorFakeIndexedDb();
    (globalThis as { indexedDB?: IDBFactory }).indexedDB = idb.factory;

    const swWaiting = { postMessage: vi.fn(), state: "installed" } as unknown as ServiceWorker;
    const swUpdateSpy = vi.fn().mockResolvedValue(undefined);
    const fakeReg = {
      waiting: swWaiting,
      installing: null,
      update: swUpdateSpy,
      addEventListener: vi.fn(),
    } as unknown as ServiceWorkerRegistration;

    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        controller: {},
        register: vi.fn().mockResolvedValue(fakeReg),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    initializePwaLifecycle();
    await new Promise((r) => setTimeout(r, 20));
    expect(getPwaSnapshot().updateStatus).toBe("available");

    // Pre-populate cached Tamil entry for DEFAULT_FORM
    let observedProtectedWhilePlaying: string[] = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/tts")) {
        return new Response(makeFakeWavBuffer(4096), {
          status: 200,
          headers: { "X-TTS-Speaker": "simran", "X-TTS-Provider": "bulbul:v3" },
        });
      }
      return new Response(makeFakeWavBuffer(128), { status: 200 });
    });
    vi.stubGlobal("fetch", mockFetch);

    // Mock AudioContext minimally so Web Audio playVoiceBuffer finishes cleanly
    class FakeAudioContext {
      state: AudioContextState = "running";
      destination = {};
      sampleRate = 24000;
      currentTime = 0;
      resume = vi.fn().mockResolvedValue(undefined);
      close = vi.fn().mockResolvedValue(undefined);
      createGain = () => ({
        gain: {
          value: 1,
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          cancelScheduledValues: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      });
      createBiquadFilter = () => ({
        type: "bandpass",
        frequency: { value: 1000 },
        Q: { value: 1 },
        gain: { value: 0 },
        connect: vi.fn(),
        disconnect: vi.fn(),
      });
      createDynamicsCompressor = () => ({
        threshold: { value: -20 },
        knee: { value: 12 },
        ratio: { value: 4 },
        attack: { value: 0.01 },
        release: { value: 0.1 },
        connect: vi.fn(),
        disconnect: vi.fn(),
      });
      createBuffer = (_ch: number, len: number, sr: number) => ({
        numberOfChannels: 1,
        length: len,
        sampleRate: sr,
        duration: 0.01,
        getChannelData: () => new Float32Array(len),
      });
      createBufferSource = () => {
        const node = {
          buffer: null,
          loop: false,
          onended: null as (() => void) | null,
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(() => {
            observedProtectedWhilePlaying = [...getProtectedCacheKeys()];
            setTimeout(() => node.onended?.(), 5);
          }),
          stop: vi.fn(),
        };
        return node;
      };
      decodeAudioData = vi.fn(async () => ({
        numberOfChannels: 1,
        length: 240,
        sampleRate: 24000,
        duration: 0.01,
      }));
    }
    vi.stubGlobal("AudioContext", FakeAudioContext);

    let ctxRef: ReturnType<typeof useRailKural> | null = null;
    function Harness() {
      ctxRef = useRailKural();
      return <div data-testid="harness-status">{ctxRef.playbackState.status}</div>;
    }

    render(
      <RailKuralProvider>
        <Harness />
      </RailKuralProvider>,
    );

    await act(async () => {
      ctxRef!.updateForm({ languages: ["ta"], playAd: false });
      ctxRef!.setIntroEnabled(false);
    });
    await act(async () => {
      ctxRef!.generate();
    });
    await act(async () => {
      await ctxRef!.playAudio();
    });

    expect(observedProtectedWhilePlaying.length).toBeGreaterThanOrEqual(1);
    expect(getProtectedCacheKeys()).toEqual([]);

    // Deferred update restores to "available" automatically once playback finishes
    await waitFor(() => {
      expect(getPwaSnapshot().updateStatus).toBe("available");
    });

    // Offline update check skips swRegistration.update()
    swUpdateSpy.mockClear();
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => false,
    });
    const offlineCheckResult = await checkForServiceWorkerUpdate();
    expect(offlineCheckResult).toBe(false);
    expect(swUpdateSpy).not.toHaveBeenCalled();

    // Verify manual mark + restore cycle
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => true,
    });
    markUpdateDeferredForActivePlayback();
    expect(getPwaSnapshot().updateStatus).toBe("deferred");
    restoreDeferredUpdateToAvailable();
    expect(getPwaSnapshot().updateStatus).toBe("available");

    const swDiag = getOfflineRuntimeDiagnostics();
    expect(swDiag.deferredCount).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(swDiag)).not.toMatch(/sarvam|sk_|bearer|token/i);
  });

  it("hardens public/sw.js against HTTP 206 partial caching, bounds FONT_CACHE, and serves fallback shell offline", async () => {
    const swPath = path.resolve(process.cwd(), "public/sw.js");
    const swSource = fs.readFileSync(swPath, "utf8");

    const cacheStorage = new Map<string, Map<string, Response>>();
    const ensureCache = (name: string) => {
      let c = cacheStorage.get(name);
      if (!c) {
        c = new Map();
        cacheStorage.set(name, c);
      }
      return c;
    };

    const listeners = new Map<string, (ev: unknown) => void>();
    const fakeCaches = {
      open: async (name: string) => {
        const store = ensureCache(name);
        return {
          put: async (key: string | Request, res: Response) => {
            if (res.status === 206) {
              throw new TypeError("Partial response (status code 206) is unsupported");
            }
            const k = typeof key === "string" ? key : key.url;
            store.set(k, res);
          },
          match: async (key: string | Request) => {
            const k = typeof key === "string" ? key : key.url;
            return store.get(k);
          },
          keys: async () => Array.from(store.keys()),
          delete: async (key: string | Request) => {
            const k = typeof key === "string" ? key : key.url;
            return store.delete(k);
          },
        };
      },
      keys: async () => Array.from(cacheStorage.keys()),
      delete: async (name: string) => cacheStorage.delete(name),
    };

    const fakeFetch = vi.fn(async (input: string | Request) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.endsWith("/audio/TRAN.mp3")) {
        return {
          status: 206,
          ok: true,
          type: "basic",
          clone() {
            return this;
          },
        } as unknown as Response;
      }
      if (url.includes("fonts.gstatic.com")) {
        return {
          status: 200,
          ok: true,
          type: "cors",
          clone() {
            return this;
          },
        } as unknown as Response;
      }
      if (url === "https://railkural.test/") {
        return {
          status: 200,
          ok: true,
          type: "basic",
          clone() {
            return this;
          },
        } as unknown as Response;
      }
      throw new TypeError("Offline network failure");
    });

    const swGlobal = {
      location: { origin: "https://railkural.test" },
      addEventListener: (name: string, fn: (ev: unknown) => void) => listeners.set(name, fn),
      skipWaiting: vi.fn(),
      clients: { claim: vi.fn().mockResolvedValue(undefined) },
    };

    const runSw = new Function("self", "caches", "fetch", swSource);
    runSw(swGlobal, fakeCaches, fakeFetch);

    const swVersion = /const SW_VERSION = "([^"]+)"/.exec(swSource)?.[1] ?? "v2";

    // Pre-populate root shell `/` in SHELL_CACHE so uncached navigation fallback works offline
    const shellStore = await fakeCaches.open(`railkural-shell-${swVersion}`);
    await shellStore.put(
      "/",
      new Response("<html><body>RailKural Offline Shell</body></html>", { status: 200 }),
    );

    const fetchListener = listeners.get("fetch")!;
    expect(fetchListener).toBeTypeOf("function");

    // 1. Range 206 response on /audio/TRAN.mp3 must NOT fail or be passed to cache.put
    let tranPromise: Promise<Response> | undefined;
    fetchListener({
      request: {
        method: "GET",
        mode: "cors",
        url: "https://railkural.test/audio/TRAN.mp3",
        headers: new Headers({ range: "bytes=0-100" }),
      },
      respondWith: (p: Promise<Response>) => {
        tranPromise = p;
      },
    });
    const tranRes = await tranPromise!;
    expect(tranRes.status).toBe(206);
    await expect((await fakeCaches.open(`railkural-assets-${swVersion}`)).keys()).resolves.toEqual(
      [],
    );

    // 2. Navigation request while offline serves root shell `/` cleanly
    let navPromise: Promise<Response> | undefined;
    fetchListener({
      request: {
        method: "GET",
        mode: "navigate",
        url: "https://railkural.test/some-uncached-route",
        headers: new Headers(),
      },
      respondWith: (p: Promise<Response>) => {
        navPromise = p;
      },
    });
    const navRes = await navPromise!;
    expect(navRes.status).toBe(200);
    expect(await navRes.text()).toContain("RailKural Offline Shell");

    // 3. FONT_CACHE bounds growth cleanly at MAX_FONT_ENTRIES (24)
    for (let i = 0; i < 30; i++) {
      let fp: Promise<Response> | undefined;
      fetchListener({
        request: {
          method: "GET",
          mode: "cors",
          url: `https://fonts.gstatic.com/s/font-${i}.woff2`,
          headers: new Headers(),
        },
        respondWith: (p: Promise<Response>) => {
          fp = p;
        },
      });
      await fp;
    }
    const fontKeys = await (await fakeCaches.open(`railkural-fonts-${swVersion}`)).keys();
    expect(fontKeys.length).toBeLessThanOrEqual(24);
  });

  it("renders cache diagnostics and quota notice in Preferences without leaking secrets or touching user data", async () => {
    const idb = createCursorFakeIndexedDb({ quotaLimitBytes: 100 });
    (globalThis as { indexedDB?: IDBFactory }).indexedDB = idb.factory;

    const settings = resolveCanonicalTtsSettings({
      languageCode: "en-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
    });

    await putCachedAudio({
      key: "tts-v1:trigger-quota-notice",
      language: "en",
      voicePersona: "simran",
      audioData: makeFakeWavBuffer(1024),
      speaker: "simran",
      provider: "bulbul:v3",
      settings,
    });

    render(
      <RailKuralProvider>
        <PreferencesPage />
      </RailKuralProvider>,
    );

    const diagEl = await screen.findByTestId("pref-cache-diagnostics");
    expect(diagEl.textContent).toMatch(/Hits 0 · Misses 0 · Evicted 0/);

    const quotaNotice = await screen.findByTestId("pref-cache-quota-notice");
    expect(quotaNotice.textContent).toMatch(/quota is full/i);
    expect(quotaNotice.textContent).toMatch(
      /user trains, templates, history, and queue remain safe/i,
    );
    expect(quotaNotice.textContent).not.toMatch(/sk_|sarvam_api_key/i);

    await act(async () => {
      await clearAudioCache();
    });
  });
});
