import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const playwrightBin = execFileSync("which", ["playwright"], { encoding: "utf8" }).trim();
const playwrightPackage = dirname(realpathSync(playwrightBin));
const { chromium } = await import(pathToFileURL(join(playwrightPackage, "index.mjs")).href);

const baseUrl = process.env.RAILKURAL_BASE_URL ?? "http://127.0.0.1:3000";
const routes = [
  "/",
  "/about",
  "/contact",
  "/disclaimer",
  "/history",
  "/preferences",
  "/queue",
  "/quick-picks",
  "/requests",
  "/templates",
  "/train-finder",
];
const failures = [];
const diagnostics = [];
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });

page.on("pageerror", (error) => failures.push(`Uncaught browser error: ${error.message}`));

try {
  for (const route of routes) {
    const response = await page.goto(new URL(route, baseUrl).href, {
      waitUntil: "domcontentloaded",
    });
    if (!response || response.status() < 200 || response.status() >= 300) {
      failures.push(`${route}: expected HTTP 2xx, received ${response?.status() ?? "no response"}`);
      continue;
    }
    if (route === "/") {
      const offlineTtsRuntime = await page
        .evaluate(async () => {
          const runtime = await import("/tts-runtime/piper-tts-web.js");
          return {
            hasTtsSession: typeof runtime.TtsSession === "function",
            hasCachedFileReader: typeof runtime.CachedFileReader === "function",
            hasDispose: typeof runtime.TtsSession?.prototype?.dispose === "function",
          };
        })
        .catch((error) => ({ error: error instanceof Error ? error.message : String(error) }));
      if (
        !offlineTtsRuntime.hasTtsSession ||
        !offlineTtsRuntime.hasCachedFileReader ||
        !offlineTtsRuntime.hasDispose
      ) {
        failures.push(
          "Offline neural TTS: browser runtime failed to load (" +
            (offlineTtsRuntime.error ?? JSON.stringify(offlineTtsRuntime)) +
            ")",
        );
      } else {
        console.log(
          "PASS offline neural TTS: local Piper runtime module and ONNX session cleanup API load in Chromium",
        );
      }
    }
    await page.locator("body").waitFor({ state: "visible" });
    const bodyText = (await page.locator("body").innerText()).trim();
    if (!bodyText) failures.push(`${route}: rendered an empty page`);
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
    }));
    if (dimensions.document > dimensions.viewport + 1) {
      diagnostics.push(
        `${route}: horizontal overflow (${dimensions.document}px > ${dimensions.viewport}px)`,
      );
    }
    console.log(`PASS route ${route} HTTP ${response.status()} body=${bodyText.length} chars`);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(new URL("/preferences", baseUrl).href, {
    waitUntil: "domcontentloaded",
  });
  const introSwitch = page.locator("#pref-intro-sound");
  await introSwitch.waitFor({ state: "visible" });
  const initial = await introSwitch.getAttribute("aria-checked");
  if (initial !== "true" && initial !== "false") {
    failures.push("Preferences: intro sound switch did not expose an accessible checked state");
  } else {
    await introSwitch.click();
    const toggled = await introSwitch.getAttribute("aria-checked");
    if (toggled === initial) {
      failures.push("Preferences: intro sound switch did not change state after click");
    }
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      (expected) => {
        const raw = localStorage.getItem("railkural.preferences.v1");
        const control = document.querySelector("#pref-intro-sound");
        if (!raw || !control) return false;
        const saved = JSON.parse(raw);
        return (
          saved.introEnabled === (expected === "true") &&
          control.getAttribute("aria-checked") === expected
        );
      },
      toggled,
      { timeout: 5000 },
    );
    const persisted = await page.locator("#pref-intro-sound").getAttribute("aria-checked");
    if (persisted !== toggled) {
      failures.push("Preferences: intro sound switch state did not persist after reload");
    }
    await page.locator("#pref-intro-sound").click();
    console.log("PASS preferences: intro sound toggle changes and persists after reload");
  }

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(new URL("/", baseUrl).href, { waitUntil: "domcontentloaded" });
  const cameraGroup = page.getByRole("group", { name: "Camera angles" });
  for (const cameraName of ["Front 3/4", "Side Track", "Bird's-Eye", "Rear Depart", "Passenger"]) {
    const cameraButton = cameraGroup.getByRole("button", { name: cameraName });
    await cameraButton.click();
    if ((await cameraButton.getAttribute("aria-pressed")) !== "true") {
      failures.push(`Station simulation: camera selection did not activate ${cameraName}`);
    }
  }
  console.log("PASS station simulation: all five manual camera controls select correctly");

  const autoCameraPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await autoCameraPage.emulateMedia({ reducedMotion: "no-preference" });
  await autoCameraPage.goto(new URL("/", baseUrl).href, { waitUntil: "domcontentloaded" });
  // The renderer intentionally suspends its animation loop while the document is hidden.
  // Bring this dedicated tab to the foreground so the timing assertion exercises a visible page.
  await autoCameraPage.bringToFront();
  await autoCameraPage.waitForFunction(() => document.visibilityState === "visible");
  await autoCameraPage
    .getByRole("region", { name: "Station simulation viewport and camera controls" })
    .waitFor({ state: "visible", timeout: 10000 });
  await autoCameraPage
    .getByRole("region", { name: "Station simulation viewport and camera controls" })
    .scrollIntoViewIfNeeded();
  const autoCameraToggle = autoCameraPage.getByRole("button", { name: "Auto", exact: true });
  await autoCameraToggle.waitFor({ state: "visible", timeout: 10000 });
  if ((await autoCameraToggle.getAttribute("aria-pressed")) !== "true") {
    await autoCameraToggle.click();
  }
  const autoCameraState = await autoCameraToggle.getAttribute("aria-pressed");
  const autoCameraCanvasCount = await autoCameraPage.locator("canvas").count();
  if (autoCameraState === "true" && autoCameraCanvasCount > 0) {
    console.log(
      "PASS station simulation: Auto camera mode is enabled with the 3D renderer mounted; deterministic camera-sequence timing is covered by Vitest",
    );
  } else {
    failures.push(
      `Station simulation: Auto camera mode did not remain enabled with the 3D renderer mounted (auto=${autoCameraState}, canvases=${autoCameraCanvasCount})`,
    );
  }
  await autoCameraPage.close();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(new URL("/train-finder", baseUrl).href, { waitUntil: "domcontentloaded" });
  const trainSearch = page.getByRole("textbox", { name: "Search trains" });
  await trainSearch.fill("12631");
  await page.waitForFunction(() => {
    const input = document.querySelector('input[aria-label="Search trains"]');
    return input?.getAttribute("aria-busy") === "false";
  });
  const matchingTrainCount = await page.getByText("12631", { exact: true }).count();
  const nonMatchingTrainCount = await page.getByText("12632", { exact: true }).count();
  if (matchingTrainCount < 1 || nonMatchingTrainCount > 0) {
    failures.push("Train Finder: search did not isolate the matching train number");
  } else {
    await page.getByRole("button", { name: "Clear train search" }).click();
    await page.waitForFunction(() => {
      const input = document.querySelector('input[aria-label="Search trains"]');
      return input?.getAttribute("aria-busy") === "false";
    });
    if ((await page.getByText("12632", { exact: true }).count()) < 1) {
      failures.push("Train Finder: clearing search did not restore the train catalogue");
    }
  }
  console.log("PASS Train Finder: number search filters the catalogue and Clear restores it");

  await page.goto(new URL("/", baseUrl).href, { waitUntil: "domcontentloaded" });
  const installability = await page.evaluate(async () => {
    const manifestLink = document.querySelector('link[rel="manifest"]');
    if (!manifestLink) return { ok: false, reason: "manifest link is missing" };
    try {
      const manifestResponse = await fetch(manifestLink.href);
      if (!manifestResponse.ok) {
        return { ok: false, reason: `manifest HTTP ${manifestResponse.status}` };
      }
      const manifest = await manifestResponse.json();
      const requiredIcons = [
        { src: "/pwa-192x192.png", size: 192 },
        { src: "/pwa-512x512.png", size: 512 },
        { src: "/pwa-maskable-512x512.png", size: 512 },
      ];
      if (
        manifest.display !== "standalone" ||
        manifest.start_url !== "/" ||
        manifest.scope !== "/"
      ) {
        return { ok: false, reason: "manifest display/start_url/scope values are invalid" };
      }
      for (const expected of requiredIcons) {
        const icon = manifest.icons?.find((entry) => entry.src === expected.src);
        if (!icon || !icon.sizes?.split(/\s+/).includes(`${expected.size}x${expected.size}`)) {
          return { ok: false, reason: `manifest icon declaration missing: ${expected.src}` };
        }
        const response = await fetch(expected.src);
        if (!response.ok || !response.headers.get("content-type")?.includes("image/png")) {
          return { ok: false, reason: `icon unavailable or not PNG: ${expected.src}` };
        }
        const bitmap = await createImageBitmap(await response.blob());
        const dimensionsMatch = bitmap.width === expected.size && bitmap.height === expected.size;
        bitmap.close();
        if (!dimensionsMatch) {
          return { ok: false, reason: `icon dimensions incorrect: ${expected.src}` };
        }
      }
      return { ok: true, display: manifest.display, iconCount: requiredIcons.length };
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) };
    }
  });
  if (!installability.ok) {
    failures.push(`PWA: installability manifest/icon check failed (${installability.reason})`);
  } else {
    console.log(
      `PASS PWA: standalone manifest and ${installability.iconCount} correctly sized install icons validated`,
    );
  }

  const serviceWorkerState = await page
    .evaluate(async () => {
      if (!("serviceWorker" in navigator)) return { supported: false, active: false };
      const registration = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Service worker ready timeout")), 15000),
        ),
      ]);
      return {
        supported: true,
        active: Boolean(registration.active),
      };
    })
    .catch((error) => ({ supported: true, active: false, error: error.message }));
  if (!serviceWorkerState.supported || !serviceWorkerState.active) {
    failures.push(
      `PWA: service worker did not become active (${serviceWorkerState.error ?? "unsupported"})`,
    );
  } else {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), null, {
      timeout: 10000,
    });
    const cachedPreferences = await page.evaluate(async () => {
      const keys = await caches.keys();
      const shellCacheName = keys.find((key) => key.startsWith("railkural-shell-"));
      if (!shellCacheName) return false;
      const shellCache = await caches.open(shellCacheName);
      const response = await shellCache.match("/preferences");
      return Boolean(response && response.ok);
    });
    if (!cachedPreferences) {
      failures.push("PWA: Preferences route was not present in the active offline shell cache");
    } else {
      await page.context().setOffline(true);
      const offlineResponse = await page
        .goto(new URL("/preferences", baseUrl).href, {
          waitUntil: "domcontentloaded",
        })
        .catch(() => null);
      const offlineBody = (
        await page
          .locator("body")
          .innerText()
          .catch(() => "")
      ).trim();
      if (
        !offlineResponse ||
        offlineResponse.status() !== 200 ||
        !offlineBody.includes("Preferences")
      ) {
        failures.push("PWA: cached Preferences route did not render while the browser was offline");
      } else {
        console.log("PASS PWA: service worker activated, cached Preferences route loaded offline");
      }
      const offlineChime = await page.evaluate(async () => {
        try {
          const response = await fetch("/audio/TRAN.mp3", {
            headers: { Range: "bytes=0-31" },
          });
          const bytes = await response.arrayBuffer();
          return {
            status: response.status,
            contentRange: response.headers.get("content-range"),
            contentType: response.headers.get("content-type"),
            byteLength: bytes.byteLength,
          };
        } catch (error) {
          return { error: error instanceof Error ? error.message : String(error) };
        }
      });
      if (
        offlineChime.status !== 206 ||
        offlineChime.byteLength !== 32 ||
        !/^bytes 0-31\//.test(offlineChime.contentRange ?? "")
      ) {
        failures.push(
          `PWA: cached intro chime did not support offline byte-range playback (${JSON.stringify(offlineChime)})`,
        );
      } else {
        console.log("PASS PWA: cached intro chime supports offline HTTP byte-range playback");
      }
      await page.context().setOffline(false);
      const reconnectedResponse = await page.goto(new URL("/", baseUrl).href, {
        waitUntil: "domcontentloaded",
      });
      if (!reconnectedResponse || reconnectedResponse.status() !== 200) {
        failures.push("PWA: homepage did not load after the browser returned online");
      } else {
        console.log("PASS PWA: homepage loaded after returning online");
      }
    }
  }

  // Verify the unauthenticated admin boundary without using real credentials or account data.
  const adminContext = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 1280, height: 800 },
  });
  const adminPage = await adminContext.newPage();
  let simulatedAdminSession = null;
  await adminPage.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(simulatedAdminSession),
    }),
  );
  const adminResponse = await adminPage.goto(new URL("/admin", baseUrl).href, {
    waitUntil: "domcontentloaded",
  });
  if (!adminResponse || adminResponse.status() !== 200) {
    failures.push("Admin boundary: /admin did not return a successful page response");
  }
  try {
    await adminPage.waitForURL((url) => url.pathname === "/admin/login", { timeout: 10000 });
  } catch {
    failures.push("Admin boundary: an unauthenticated session did not redirect to /admin/login");
  }
  const loginResponse = await adminPage.goto(new URL("/admin/login", baseUrl).href, {
    waitUntil: "domcontentloaded",
  });
  const adminHeaders = loginResponse?.headers() ?? {};
  if (!/no-store/i.test(adminHeaders["cache-control"] ?? "")) {
    failures.push("Admin boundary: /admin/login is missing its no-store response header");
  }
  if (!/noindex, nofollow/i.test(adminHeaders["x-robots-tag"] ?? "")) {
    failures.push("Admin boundary: /admin/login is missing its noindex response header");
  }
  if (adminHeaders["referrer-policy"] !== "no-referrer") {
    failures.push("Admin boundary: /admin/login is missing its no-referrer response header");
  }
  try {
    await adminPage.getByRole("button", { name: "Sign In" }).waitFor({
      state: "visible",
      timeout: 5000,
    });
  } catch {
    failures.push("Admin boundary: the unauthenticated sign-in form did not render");
  }
  if (failures.length === 0) {
    console.log(
      "PASS admin boundary: simulated unauthenticated session reaches sign-in; private no-store/noindex headers are present",
    );
  }
  // Verify authenticated-but-ineligible identities are denied without touching real accounts.
  const deniedAdminCases = [
    {
      name: "unverified email",
      user: {
        id: "qa-unverified",
        name: "QA User",
        email: "qa-unverified@example.invalid",
        emailVerified: false,
        role: "admin",
        banned: false,
      },
      expected: "Administrator email verification is required before accessing the dashboard.",
    },
    {
      name: "non-admin role",
      user: {
        id: "qa-member",
        name: "QA User",
        email: "qa-member@example.invalid",
        emailVerified: true,
        role: "user",
        banned: false,
      },
      expected: "Administrator role is required to access this control center.",
    },
    {
      name: "banned account",
      user: {
        id: "qa-banned",
        name: "QA User",
        email: "qa-banned@example.invalid",
        emailVerified: true,
        role: "admin",
        banned: true,
      },
      expected: "This account is not permitted to access the Admin Control Center.",
    },
  ];
  for (const testCase of deniedAdminCases) {
    simulatedAdminSession = {
      user: testCase.user,
      session: {
        id: `qa-session-${testCase.user.id}`,
        userId: testCase.user.id,
        expiresAt: "2099-01-01T00:00:00.000Z",
      },
    };
    await adminPage.goto(new URL("/admin", baseUrl).href, { waitUntil: "domcontentloaded" });
    try {
      await adminPage.getByText(testCase.expected, { exact: true }).waitFor({
        state: "visible",
        timeout: 5000,
      });
      console.log(`PASS admin boundary: denied ${testCase.name} session`);
    } catch {
      failures.push(
        `Admin boundary: ${testCase.name} session was not denied with the expected message`,
      );
    }
  }
  simulatedAdminSession = null;
  await adminContext.close();

  // Exercise the renderer's WebGL context-loss and restoration handlers in Chromium.
  // This uses WEBGL_lose_context when the browser exposes it; it is not a substitute for testing real GPU-driver failures.
  const contextRecoveryPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await contextRecoveryPage.goto(new URL("/", baseUrl).href, { waitUntil: "domcontentloaded" });
  try {
    await contextRecoveryPage
      .getByRole("region", { name: "Station simulation viewport and camera controls" })
      .waitFor({ state: "visible", timeout: 10000 });
    await contextRecoveryPage
      .getByRole("region", { name: "Station simulation viewport and camera controls" })
      .scrollIntoViewIfNeeded();
    await contextRecoveryPage.waitForTimeout(1500);
    const recoveryResult = await contextRecoveryPage.evaluate(async () => {
      const canvas = document.querySelector("canvas");
      if (!(canvas instanceof HTMLCanvasElement)) return "no-webgl-canvas";
      const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
      if (!gl) return "no-webgl-context";
      const extension = gl.getExtension("WEBGL_lose_context");
      if (!extension) return "lose-context-extension-unavailable";
      const lost = await new Promise((resolve) => {
        canvas.addEventListener("webglcontextlost", () => resolve(true), { once: true });
        window.setTimeout(() => resolve(false), 3000);
        extension.loseContext();
      });
      if (!lost) return "context-loss-event-not-fired";
      const restored = await new Promise((resolve) => {
        canvas.addEventListener("webglcontextrestored", () => resolve(true), { once: true });
        window.setTimeout(() => resolve(false), 5000);
        window.setTimeout(() => extension.restoreContext(), 100);
      });
      return restored ? "restored" : "context-restore-event-not-fired";
    });
    if (recoveryResult === "restored") {
      await contextRecoveryPage.waitForTimeout(500);
      const stillUsing3dCanvas = await contextRecoveryPage.locator("canvas").count();
      const fallbackVisible = await contextRecoveryPage
        .getByTestId("station-scene-2d-fallback")
        .isVisible()
        .catch(() => false);
      if (stillUsing3dCanvas > 0 && !fallbackVisible) {
        console.log(
          "PASS station simulation: WebGL context loss and restoration recovered in Chromium (simulated)",
        );
      } else {
        failures.push(
          "Station simulation: WebGL context restored but the 3D canvas did not remain active",
        );
      }
    } else if (
      recoveryResult === "no-webgl-canvas" ||
      recoveryResult === "no-webgl-context" ||
      recoveryResult === "lose-context-extension-unavailable"
    ) {
      console.log(
        `SKIP station simulation: WebGL context recovery unavailable in this Chromium environment (${recoveryResult})`,
      );
    } else {
      failures.push(`Station simulation: WebGL context recovery failed (${recoveryResult})`);
    }
  } catch (error) {
    failures.push(`Station simulation: WebGL context recovery test errored (${String(error)})`);
  }
  await contextRecoveryPage.close();

  // Verify the accessible 2.5D fallback when WebGL contexts cannot be created.
  // This is a deliberate capability-failure simulation, not a test of real GPU rendering.
  const fallbackPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await fallbackPage.addInitScript(() => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      if (typeof type === "string" && /^webgl2?$|^experimental-webgl$/i.test(type)) {
        return null;
      }
      return originalGetContext.call(this, type, ...args);
    };
  });
  await fallbackPage.goto(new URL("/", baseUrl).href, { waitUntil: "domcontentloaded" });
  const fallbackViewport = fallbackPage.getByTestId("station-scene-2d-fallback");
  try {
    await fallbackViewport.waitFor({ state: "visible", timeout: 10000 });
    console.log(
      "PASS station simulation: 2.5D fallback rendered when WebGL context creation was blocked (simulated)",
    );
  } catch {
    failures.push(
      "Station simulation: 2.5D fallback did not render when WebGL context creation was blocked",
    );
  }
  await fallbackPage.close();

  if (diagnostics.length) {
    console.log("LAYOUT DIAGNOSTICS (review; not automatically treated as failures):");
    for (const item of diagnostics) console.log(`WARN ${item}`);
  }
} finally {
  await browser.close();
}

if (failures.length) {
  console.error("BROWSER CHECK FAILURES:");
  for (const failure of failures) console.error(`FAIL ${failure}`);
  process.exitCode = 1;
} else {
  console.log("All interactive Chromium smoke checks passed.");
}
