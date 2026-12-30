import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_FORM } from "@/lib/railkural/sample-data";

interface MockRendererInstance {
  domElement: HTMLCanvasElement;
  render: ReturnType<typeof vi.fn>;
  compile: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
  setSize: ReturnType<typeof vi.fn>;
  setPixelRatio: ReturnType<typeof vi.fn>;
  setClearColor: ReturnType<typeof vi.fn>;
  getContext: ReturnType<typeof vi.fn>;
  capabilities: { getMaxAnisotropy: () => number };
  outputColorSpace: string;
  toneMapping: number;
  toneMappingExposure: number;
  shadowMap: { enabled: boolean; type: number };
}

// Shared WebGL mock tracking to assert single renderer, single loop, context loss/restore & cleanup
const mockTracker = vi.hoisted(() => ({
  rendererInstances: [] as MockRendererInstance[],
  envTargets: [] as Array<{ dispose: ReturnType<typeof vi.fn>; texture: object }>,
  pmremInstances: 0,
  trainRigDisposes: 0,
  stationRigDisposes: 0,
  ledRendererDisposes: 0,
  reset() {
    this.rendererInstances = [];
    this.envTargets = [];
    this.pmremInstances = 0;
    this.trainRigDisposes = 0;
    this.stationRigDisposes = 0;
    this.ledRendererDisposes = 0;
  },
}));

vi.mock("three", () => {
  class MockVec3 {
    x = 0;
    y = 0;
    z = 0;
    constructor(x = 0, y = 0, z = 0) {
      this.x = x;
      this.y = y;
      this.z = z;
    }
    set(x: number, y: number, z: number) {
      this.x = x;
      this.y = y;
      this.z = z;
      return this;
    }
    copy(other: { x: number; y: number; z: number }) {
      this.x = other.x;
      this.y = other.y;
      this.z = other.z;
      return this;
    }
  }

  class MockScene {
    background: unknown = null;
    fog: unknown = null;
    environment: unknown = null;
    children: unknown[] = [];
    add(obj: unknown) {
      this.children.push(obj);
    }
    remove(obj: unknown) {
      this.children = this.children.filter((c) => c !== obj);
    }
    traverse() {}
  }

  class MockPerspectiveCamera {
    fov: number;
    aspect: number;
    position = new MockVec3();
    constructor(fov = 50, aspect = 1) {
      this.fov = fov;
      this.aspect = aspect;
    }
    lookAt() {}
    updateProjectionMatrix() {}
  }

  class MockWebGLRenderer {
    domElement = document.createElement("canvas");
    outputColorSpace = "srgb";
    toneMapping = 0;
    toneMappingExposure = 1;
    shadowMap = { enabled: false, type: 0 };
    capabilities = { getMaxAnisotropy: () => 4 };
    setPixelRatio = vi.fn();
    setClearColor = vi.fn();
    setSize = vi.fn();
    compile = vi.fn();
    render = vi.fn();
    dispose = vi.fn();
    getContext = vi.fn(() => ({ isContextLost: () => false }));
    constructor() {
      mockTracker.rendererInstances.push(this);
    }
  }

  class MockPMREMGenerator {
    constructor() {
      mockTracker.pmremInstances += 1;
    }
    fromScene() {
      const target = { texture: {}, dispose: vi.fn() };
      mockTracker.envTargets.push(target);
      return target;
    }
    dispose() {}
  }

  return {
    WebGLRenderer: MockWebGLRenderer,
    Scene: MockScene,
    PerspectiveCamera: MockPerspectiveCamera,
    PMREMGenerator: MockPMREMGenerator,
    Color: class {
      setHex() {}
    },
    FogExp2: class {},
    Vector3: MockVec3,
    Clock: class {
      getDelta() {
        return 0.016;
      }
    },
    MathUtils: {
      damp: (_a: number, b: number) => b,
    },
    SRGBColorSpace: "srgb",
    ACESFilmicToneMapping: 1,
    PCFSoftShadowMap: 2,
  };
});

vi.mock("three/addons/environments/RoomEnvironment.js", () => ({
  RoomEnvironment: class {
    dispose() {}
  },
}));

vi.mock("@/components/railkural/scene3d/buildStationEnvironment", () => ({
  STATION_SKY_COLOR: 0x101a33,
  buildStationEnvironment: () => ({
    root: {},
    trilingualBoardMaterial: { map: null, color: { setHex: vi.fn() }, needsUpdate: false },
    platformLedMaterial: {
      map: null,
      emissiveMap: null,
      emissiveIntensity: 1,
      needsUpdate: false,
    },
    ledGlowMaterial: { opacity: 0.1 },
    ledSpillLight: { intensity: 1 },
    setSignalTone: vi.fn(),
    updateClock: vi.fn(),
    dispose: () => {
      mockTracker.stationRigDisposes += 1;
    },
  }),
}));

vi.mock("@/components/railkural/scene3d/buildTrainRake", () => ({
  buildTrainRake: () => ({
    root: { visible: true, position: { x: 0 } },
    wheels: [],
    coachCodes: ["SLR"],
    locoNumberMaterial: { map: null, color: { setHex: vi.fn() }, needsUpdate: false },
    coachBadgeMaterials: [],
    headlightBeamMat: { opacity: 0.1 },
    headlightLampMat: { emissiveIntensity: 1 },
    tailLampMat: { emissiveIntensity: 1 },
    dispose: () => {
      mockTracker.trainRigDisposes += 1;
    },
  }),
}));

vi.mock("@/components/railkural/scene3d/LedSignTextures", async () => {
  const actual = await vi.importActual<
    typeof import("@/components/railkural/scene3d/LedSignTextures")
  >("@/components/railkural/scene3d/LedSignTextures");
  return {
    ...actual,
    createTrilingualBoardTexture: () => ({ dispose: vi.fn() }),
    createLocoNumberplateTexture: () => ({ dispose: vi.fn() }),
    createCoachBadgeTexture: () => ({ dispose: vi.fn() }),
    createPlatformLedRenderer: () => ({
      texture: { dispose: vi.fn() },
      renderFrame: () => 1,
      dispose: () => {
        mockTracker.ledRendererDisposes += 1;
      },
    }),
  };
});

vi.mock("@/components/railkural/scene3d/ledFonts", () => ({
  ensureLedFontsLoaded: () => Promise.resolve({ status: "ready", error: null }),
  getLedFontState: () => ({ status: "ready", error: null }),
}));

import { StationScene } from "@/components/railkural/StationScene";
import {
  StationWorld3D,
  WEBGL_CONTEXT_RESTORE_TIMEOUT_MS,
} from "@/components/railkural/scene3d/StationWorld3D";

function makeSameOriginResponse(
  body: string,
  init: ResponseInit = { status: 200 },
  type: ResponseType = "basic",
): Response {
  const res = new Response(body, init);
  Object.defineProperty(res, "type", { value: type, configurable: true });
  return res;
}

function createSwHarness(
  initialCaches: Record<string, Record<string, Response>> = {},
  fetchImpl: typeof fetch = vi.fn(async () =>
    makeSameOriginResponse("network-ok", { status: 200 }),
  ),
) {
  const storeMap = new Map<string, Map<string, Response>>();
  for (const [cacheName, entries] of Object.entries(initialCaches)) {
    const m = new Map<string, Response>();
    for (const [key, res] of Object.entries(entries)) {
      m.set(key, res);
    }
    storeMap.set(cacheName, m);
  }

  const keyFor = (req: Request | string) => {
    const raw = typeof req === "string" ? req : req.url;
    try {
      return new URL(raw, "https://railkural.test").pathname;
    } catch {
      return raw;
    }
  };

  const fakeCaches = {
    open: vi.fn(async (name: string) => {
      let map = storeMap.get(name);
      if (!map) {
        map = new Map<string, Response>();
        storeMap.set(name, map);
      }
      return {
        match: vi.fn(async (req: Request | string) => {
          const hit = map.get(keyFor(req)) ?? map.get(typeof req === "string" ? req : req.url);
          return hit ? hit.clone() : undefined;
        }),
        put: vi.fn(async (req: Request | string, res: Response) => {
          map.set(keyFor(req), res);
        }),
        delete: vi.fn(async (req: Request | string) => map.delete(keyFor(req))),
        keys: vi.fn(async () => Array.from(map.keys())),
      };
    }),
    keys: vi.fn(async () => Array.from(storeMap.keys())),
    delete: vi.fn(async (name: string) => storeMap.delete(name)),
  };

  const listeners = new Map<string, (event: unknown) => void>();
  const swGlobal = {
    location: { origin: "https://railkural.test" },
    addEventListener: (type: string, cb: (event: unknown) => void) => {
      listeners.set(type, cb);
    },
    skipWaiting: vi.fn(async () => undefined),
    clients: { claim: vi.fn(async () => undefined) },
  };

  const swSource = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
  const swVersion = /const SW_VERSION = "([^"]+)"/.exec(swSource)?.[1] ?? "v2";
  const runner = new Function("self", "caches", "fetch", swSource);
  runner(swGlobal, fakeCaches, fetchImpl);

  return { listeners, fakeCaches, storeMap, swGlobal, swVersion };
}

describe("Phase 7 Step 7 Step 2 — WebGL Context-Loss Recovery & SW Refinement", () => {
  const originalUserAgentDescriptor = Object.getOwnPropertyDescriptor(navigator, "userAgent");
  const originalGetContext = HTMLCanvasElement.prototype.getContext;
  const originalRaf = window.requestAnimationFrame;
  const originalCancelRaf = window.cancelAnimationFrame;
  const originalResizeObserver = globalThis.ResizeObserver;

  let queuedFrames: Array<{ id: number; cb: FrameRequestCallback }> = [];
  let nextRafId = 1;

  beforeEach(() => {
    mockTracker.reset();
    queuedFrames = [];
    nextRafId = 1;

    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      get: () => "Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36",
    });

    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      RENDERER: 0x1f01,
      getExtension: (name: string) =>
        name === "WEBGL_lose_context" ? { loseContext: vi.fn() } : null,
      getParameter: () => "ANGLE (NVIDIA Test GPU)",
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext;

    window.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      queuedFrames.push({ id, cb });
      return id;
    });
    window.cancelAnimationFrame = vi.fn((id: number) => {
      queuedFrames = queuedFrames.filter((entry) => entry.id !== id);
    });

    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    if (originalUserAgentDescriptor) {
      Object.defineProperty(navigator, "userAgent", originalUserAgentDescriptor);
    }
    HTMLCanvasElement.prototype.getContext = originalGetContext;
    window.requestAnimationFrame = originalRaf;
    window.cancelAnimationFrame = originalCancelRaf;
    globalThis.ResizeObserver = originalResizeObserver;
  });

  it("pauses rendering cleanly on webglcontextlost, calls preventDefault(), and falls back to 2.5D SVG if unrecovered", async () => {
    render(<StationScene form={DEFAULT_FORM} />);

    await waitFor(() => {
      expect(mockTracker.rendererInstances).toHaveLength(1);
    });

    const renderer = mockTracker.rendererInstances[0]!;
    expect(screen.getByText(/3D station simulation · not a live feed/i)).toBeInTheDocument();
    expect(renderer.render).toHaveBeenCalled();

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const lostEvent = new Event("webglcontextlost", { cancelable: true });
    act(() => {
      renderer.domElement.dispatchEvent(lostEvent);
    });

    const rendersAtLoss = renderer.render.mock.calls.length;
    expect(lostEvent.defaultPrevented).toBe(true);
    expect(queuedFrames).toHaveLength(0);

    // Confirm rendering stays paused while context is lost before timeout
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(renderer.render).toHaveBeenCalledTimes(rendersAtLoss);

    // Advance past restore timeout -> falls back cleanly to 2.5D SVG illustration
    act(() => {
      vi.advanceTimersByTime(WEBGL_CONTEXT_RESTORE_TIMEOUT_MS);
    });

    expect(screen.getByText(/Illustration · not a live feed/i)).toBeInTheDocument();
    expect(screen.queryByTestId("station-world-3d")).not.toBeInTheDocument();
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
  });

  it("restores rendering seamlessly on webglcontextrestored without duplicate renderers or animation loops", async () => {
    render(<StationScene form={DEFAULT_FORM} />);

    await waitFor(() => {
      expect(mockTracker.rendererInstances).toHaveLength(1);
    });

    const renderer = mockTracker.rendererInstances[0]!;
    const canvas = renderer.domElement;
    expect(renderer.render).toHaveBeenCalled();

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const lostEvent = new Event("webglcontextlost", { cancelable: true });
    act(() => {
      canvas.dispatchEvent(lostEvent);
    });
    const rendersAtLoss = renderer.render.mock.calls.length;
    expect(queuedFrames).toHaveLength(0);

    // Restore before timeout elapses
    act(() => {
      vi.advanceTimersByTime(800);
      canvas.dispatchEvent(new Event("webglcontextrestored"));
    });

    expect(renderer.render).toHaveBeenCalledTimes(rendersAtLoss + 1);

    // Advance past original timeout window -> must remain in 3D, NOT fallback
    act(() => {
      vi.advanceTimersByTime(WEBGL_CONTEXT_RESTORE_TIMEOUT_MS + 500);
    });

    expect(screen.getByText(/3D station simulation · not a live feed/i)).toBeInTheDocument();
    expect(mockTracker.rendererInstances).toHaveLength(1);
    // Single active animation frame queued after restore (no duplicate loop)
    expect(queuedFrames).toHaveLength(1);
    // Previous envRenderTarget disposed before recreating on restore
    expect(mockTracker.envTargets[0]?.dispose).toHaveBeenCalledTimes(1);
    expect(mockTracker.pmremInstances).toBe(2);
  });

  it("removes webglcontextlost/webglcontextrestored listeners and disposes GPU resources on unmount", async () => {
    const onUnsupported = vi.fn();
    const { unmount } = render(
      <StationWorld3D
        form={DEFAULT_FORM}
        activeCamera="front_3q"
        paused={false}
        replayKey={0}
        onUnsupported={onUnsupported}
      />,
    );

    await waitFor(() => {
      expect(mockTracker.rendererInstances).toHaveLength(1);
    });

    const renderer = mockTracker.rendererInstances[0]!;
    const removeSpy = vi.spyOn(renderer.domElement, "removeEventListener");

    unmount();

    const removedTypes = removeSpy.mock.calls.map((c) => c[0]);
    expect(removedTypes).toContain("webglcontextlost");
    expect(removedTypes).toContain("webglcontextrestored");
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
    expect(mockTracker.ledRendererDisposes).toBe(1);
    expect(mockTracker.stationRigDisposes).toBe(1);
    expect(mockTracker.trainRigDisposes).toBe(1);
    expect(onUnsupported).not.toHaveBeenCalled();
  });

  it("refines Service Worker caching: migrates v1 caches, applies stale-while-revalidate for unhashed assets, preserves hashed cache-first, and excludes /api/* & HTTP 206", async () => {
    let manifestVersion = "v2-fresh";
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const urlStr =
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (urlStr.includes("/audio/partial.mp3")) {
        return makeSameOriginResponse("partial", { status: 206 });
      }
      if (urlStr.includes("/manifest.webmanifest")) {
        return makeSameOriginResponse(
          JSON.stringify({ name: `RailKural-${manifestVersion}` }),
          {
            status: 200,
            headers: { "Content-Type": "application/manifest+json" },
          },
          "basic",
        );
      }
      return makeSameOriginResponse("network-body", { status: 200 });
    });

    const { listeners, storeMap, fakeCaches, swVersion } = createSwHarness(
      {
        "railkural-shell-v1": { "/": makeSameOriginResponse("old-shell", { status: 200 }) },
        "railkural-shell-v2": { "/": makeSameOriginResponse("prev-shell", { status: 200 }) },
        "railkural-assets-v1": { "/old.js": makeSameOriginResponse("old-js", { status: 200 }) },
        "railkural-fonts-v1": { "/old.woff2": makeSameOriginResponse("old-font", { status: 200 }) },
      },
      fetchMock as unknown as typeof fetch,
    );

    expect(swVersion).toBe("v4");

    // 1. Activate cleans up legacy v1/v2 caches safely
    const waitUntilPromises: Array<Promise<unknown>> = [];
    const activateListener = listeners.get("activate")!;
    activateListener({
      waitUntil: (p: Promise<unknown>) => waitUntilPromises.push(p),
    });
    await Promise.all(waitUntilPromises);

    expect(storeMap.has("railkural-shell-v1")).toBe(false);
    expect(storeMap.has("railkural-shell-v2")).toBe(false);
    expect(storeMap.has("railkural-assets-v1")).toBe(false);
    expect(storeMap.has("railkural-fonts-v1")).toBe(false);

    // Seed v2 asset cache with stale manifest and hashed bundle
    const assetCache = await fakeCaches.open(`railkural-assets-${swVersion}`);
    await assetCache.put(
      "/manifest.webmanifest",
      makeSameOriginResponse(JSON.stringify({ name: "RailKural-v1-stale" }), { status: 200 }),
    );
    await assetCache.put(
      "/assets/main-abc123.js",
      makeSameOriginResponse("console.log('cached-bundle')", { status: 200 }),
    );

    const fetchListener = listeners.get("fetch")!;

    // 2. /api/* requests are never intercepted or cached
    let apiIntercepted = false;
    fetchListener({
      request: {
        method: "POST",
        mode: "cors",
        url: "https://railkural.test/api/tts",
        headers: new Headers(),
      },
      respondWith: () => {
        apiIntercepted = true;
      },
    });
    fetchListener({
      request: {
        method: "GET",
        mode: "cors",
        url: "https://railkural.test/api/tts",
        headers: new Headers(),
      },
      respondWith: () => {
        apiIntercepted = true;
      },
    });
    expect(apiIntercepted).toBe(false);

    // 3. Hashed /assets/* stays cache-first without hitting network
    fetchMock.mockClear();
    let hashedResPromise: Promise<Response> | undefined;
    fetchListener({
      request: {
        method: "GET",
        mode: "cors",
        url: "https://railkural.test/assets/main-abc123.js",
        headers: new Headers(),
      },
      respondWith: (p: Promise<Response>) => {
        hashedResPromise = p;
      },
    });
    const hashedRes = await hashedResPromise!;
    expect(await hashedRes.text()).toBe("console.log('cached-bundle')");
    expect(fetchMock).not.toHaveBeenCalled();

    // 4. Unhashed static asset returns cached response immediately and updates cache via waitUntil (SWR)
    const bgTasks: Array<Promise<unknown>> = [];
    let swrRes1Promise: Promise<Response> | undefined;
    fetchListener({
      request: {
        method: "GET",
        mode: "cors",
        url: "https://railkural.test/manifest.webmanifest",
        headers: new Headers(),
      },
      respondWith: (p: Promise<Response>) => {
        swrRes1Promise = p;
      },
      waitUntil: (p: Promise<unknown>) => {
        bgTasks.push(p);
      },
    });

    const swrRes1 = await swrRes1Promise!;
    expect(await swrRes1.json()).toEqual({ name: "RailKural-v1-stale" });
    await Promise.all(bgTasks);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Subsequent read serves refreshed HTTP 200 content
    manifestVersion = "v3-updated";
    let swrRes2Promise: Promise<Response> | undefined;
    fetchListener({
      request: {
        method: "GET",
        mode: "cors",
        url: "https://railkural.test/manifest.webmanifest",
        headers: new Headers(),
      },
      respondWith: (p: Promise<Response>) => {
        swrRes2Promise = p;
      },
      waitUntil: (p: Promise<unknown>) => {
        bgTasks.push(p);
      },
    });
    const swrRes2 = await swrRes2Promise!;
    expect(await swrRes2.json()).toEqual({ name: "RailKural-v2-fresh" });
    await Promise.all(bgTasks);

    // 5. HTTP 206 partial content is returned but never cached
    let rangePromise: Promise<Response> | undefined;
    fetchListener({
      request: {
        method: "GET",
        mode: "cors",
        url: "https://railkural.test/audio/partial.mp3",
        headers: new Headers({ range: "bytes=0-10" }),
      },
      respondWith: (p: Promise<Response>) => {
        rangePromise = p;
      },
    });
    const rangeRes = await rangePromise!;
    expect(rangeRes.status).toBe(206);
    expect(await assetCache.match("/audio/partial.mp3")).toBeUndefined();

    // 6. Offline fallback: cached `/` shell -> 200; completely uncached offline navigation -> 503 HTML
    fetchMock.mockRejectedValueOnce(new Error("Network offline"));
    let uncachedNavPromise: Promise<Response> | undefined;
    fetchListener({
      request: {
        method: "GET",
        mode: "navigate",
        url: "https://railkural.test/queue",
        headers: new Headers(),
      },
      respondWith: (p: Promise<Response>) => {
        uncachedNavPromise = p;
      },
    });
    const offline503Res = await uncachedNavPromise!;
    expect(offline503Res.status).toBe(503);
    expect(await offline503Res.text()).toContain("RailKural is Offline");

    const shellCache = await fakeCaches.open(`railkural-shell-${swVersion}`);
    await shellCache.put("/", makeSameOriginResponse("<html><body>Cached Shell</body></html>"));
    fetchMock.mockRejectedValueOnce(new Error("Network offline"));
    let cachedNavPromise: Promise<Response> | undefined;
    fetchListener({
      request: {
        method: "GET",
        mode: "navigate",
        url: "https://railkural.test/queue",
        headers: new Headers(),
      },
      respondWith: (p: Promise<Response>) => {
        cachedNavPromise = p;
      },
    });
    const offlineShellRes = await cachedNavPromise!;
    expect(offlineShellRes.status).toBe(200);
    expect(await offlineShellRes.text()).toContain("Cached Shell");
  });
});
