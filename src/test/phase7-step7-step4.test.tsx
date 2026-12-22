import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockNavigate = vi.fn(async () => {});
const mockInvalidate = vi.fn(async () => {});

vi.mock("@tanstack/react-router", async () => {
  const actual =
    await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    useRouter: () => ({ invalidate: mockInvalidate }),
    Link: ({
      to,
      children,
      activeOptions: _activeOptions,
      ...rest
    }: {
      to: string;
      children: ReactNode;
      activeOptions?: unknown;
      [key: string]: unknown;
    }) => {
      void _activeOptions;
      return (
        <a href={to} {...rest}>
          {children}
        </a>
      );
    },
  };
});

import { ControlPanel } from "@/components/railkural/ControlPanel";
import { OutputPanel } from "@/components/railkural/OutputPanel";
import { QueuePanel } from "@/components/railkural/QueuePanel";
import { StationScene } from "@/components/railkural/StationScene";
import { generateAnnouncement } from "@/lib/railkural/announcements";
import {
  __resetAudioCacheForTests,
  putCachedAudio,
  resolveCanonicalTtsSettings,
} from "@/lib/railkural/audio-cache";
import { formatAnnouncementTextExport } from "@/lib/railkural/export";
import { prepareSpeechTextForTts } from "@/lib/railkural/pronunciation";
import {
  __resetPwaForTests,
  detectIosSafari,
  detectStandaloneMode,
  dismissPwaInstallBanner,
  getPwaSnapshot,
  initializePwaLifecycle,
  promptPwaInstall,
  reportNetworkFailure,
  reportNetworkSuccess,
} from "@/lib/railkural/pwa";
import { DEFAULT_FORM } from "@/lib/railkural/sample-data";
import {
  MAX_SHARE_PARAM_LENGTH,
  encodeSharePreset,
  parseSharePresetParam,
} from "@/lib/railkural/share";
import { evaluateTrainKinematics } from "@/lib/railkural/simulation";
import {
  STORAGE_KEYS,
  safeWriteJson,
  sanitizeCustomTrains,
  sanitizeHistoryEntries,
  sanitizePreferences,
  sanitizeRequests,
  sanitizeTemplates,
  sanitizeTrainNumberList,
} from "@/lib/railkural/storage";
import { RailKuralProvider, useRailKural } from "@/lib/railkural/store";
import type { AnnouncementForm, HistoryEntry } from "@/lib/railkural/types";
import { Route as RootRoute } from "@/routes/__root";
import { Route as DisclaimerRoute } from "@/routes/disclaimer";
import { Route as IndexRoute } from "@/routes/index";
import { QueuePage } from "@/routes/queue";
import { RequestsPage } from "@/routes/requests";

describe("Phase 7 Step 7 Step 4 — Missing Test Coverage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockNavigate.mockClear();
    mockInvalidate.mockClear();
    __resetPwaForTests();
    __resetAudioCacheForTests();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    __resetPwaForTests();
    __resetAudioCacheForTests();
  });

  it("validates, adds, persists, and removes train requests in RequestsPage and supports SSR hydration", async () => {
    const ui = (
      <RailKuralProvider>
        <RequestsPage />
      </RailKuralProvider>
    );

    const html = renderToString(ui);
    const container = document.createElement("div");
    container.innerHTML = html;
    document.body.appendChild(container);

    const consoleErrors: unknown[] = [];
    const errSpy = vi.spyOn(console, "error").mockImplementation((...args) => {
      consoleErrors.push(args);
    });

    const root = hydrateRoot(container, ui);
    try {
      await waitFor(() => expect(screen.getByText("No requests yet")).toBeInTheDocument());
      expect(consoleErrors).toEqual([]);

      const numInput = screen.getByLabelText("Train number");
      const nameInput = screen.getByLabelText("Train name");
      const noteInput = screen.getByLabelText(/What would you like/i);
      const submitBtn = screen.getByRole("button", { name: "Add request" });

      // Invalid short train number
      fireEvent.change(numInput, { target: { value: "12" } });
      fireEvent.click(submitBtn);
      expect(screen.getByRole("alert")).toHaveTextContent(/4 to 6 digits/i);

      // Invalid short train name
      fireEvent.change(numInput, { target: { value: "06001" } });
      fireEvent.change(nameInput, { target: { value: "A" } });
      fireEvent.click(submitBtn);
      expect(screen.getByRole("alert")).toHaveTextContent(/Enter the train name/i);

      // Overly long note (> 500 chars)
      fireEvent.change(nameInput, { target: { value: "Cholan Special" } });
      fireEvent.change(noteInput, { target: { value: "x".repeat(501) } });
      fireEvent.click(submitBtn);
      expect(screen.getByRole("alert")).toHaveTextContent(/under 500 characters/i);

      // Valid submission clears inputs, renders card, and persists to localStorage
      fireEvent.change(noteInput, { target: { value: "Include Platform 4 announcement." } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(screen.getByText("Cholan Special")).toBeInTheDocument();
      });
      expect(screen.getByText("06001")).toBeInTheDocument();
      expect(screen.getByText("Include Platform 4 announcement.")).toBeInTheDocument();
      expect(numInput).toHaveValue("");
      expect(nameInput).toHaveValue("");
      expect(noteInput).toHaveValue("");

      const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.requests) ?? "[]");
      expect(stored).toHaveLength(1);
      expect(stored[0].trainNumber).toBe("06001");

      // Remove restores empty state
      fireEvent.click(screen.getByRole("button", { name: "Remove" }));
      expect(screen.getByText("No requests yet")).toBeInTheDocument();
    } finally {
      errSpy.mockRestore();
      act(() => root.unmount());
      container.remove();
    }
  });

  it("renders DisclaimerPage, QueuePage, Dashboard, NotFoundComponent, and ErrorComponent cleanly with SSR/hydration on QueuePage", async () => {
    const DisclaimerComponent = DisclaimerRoute.options.component!;
    const DashboardComponent = IndexRoute.options.component!;
    const NotFound = RootRoute.options.notFoundComponent;
    const ErrorView = RootRoute.options.errorComponent;
    if (!NotFound || typeof ErrorView !== "function") {
      throw new Error("Root boundary components are missing");
    }

    render(
      <RailKuralProvider>
        <DisclaimerComponent />
        <DashboardComponent />
        <NotFound isNotFound routeId="__root__" />
        <ErrorView
          error={new Error("Simulated route failure")}
          info={{ componentStack: "" }}
          reset={() => {}}
        />
      </RailKuralProvider>,
    );

    expect(screen.getByText("Please read")).toBeInTheDocument();
    expect(
      screen.getByText(/not affiliated with, endorsed by or operated by Indian Railways/i),
    ).toBeInTheDocument();
    expect(screen.getByText("Announcement Console")).toBeInTheDocument();
    expect(screen.getByText("Page not found")).toBeInTheDocument();
    expect(screen.getByText("This page didn't load")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(mockInvalidate).toHaveBeenCalledTimes(1);

    cleanup();

    // QueuePage SSR hydration check
    const queueUi = (
      <RailKuralProvider>
        <QueuePage />
      </RailKuralProvider>
    );
    const html = renderToString(queueUi);
    const container = document.createElement("div");
    container.innerHTML = html;
    document.body.appendChild(container);
    const consoleErrors: unknown[][] = [];
    const errSpy = vi.spyOn(console, "error").mockImplementation((...args) => {
      consoleErrors.push(args);
    });
    let root!: ReturnType<typeof hydrateRoot>;
    try {
      await act(async () => {
        root = hydrateRoot(container, queueUi);
      });
      await waitFor(() =>
        expect(
          screen.getByRole("heading", { level: 1, name: "Announcement Queue & Scheduler" }),
        ).toBeInTheDocument(),
      );
      const hydrationErrors = consoleErrors.filter((args) =>
        args.some((arg) => typeof arg === "string" && /hydrat/i.test(arg)),
      );
      expect(hydrationErrors).toEqual([]);
    } finally {
      errSpy.mockRestore();
      act(() => root.unmount());
      container.remove();
    }
  });

  it("handles ControlPanel coach_position validation, custom advertisement input, and template saving via Enter key", () => {
    render(
      <RailKuralProvider>
        <ControlPanel />
        <OutputPanel />
      </RailKuralProvider>,
    );

    // 1. coach_position requires non-empty coaches
    fireEvent.click(screen.getByRole("radio", { name: "Coach Position" }));
    const coachesInput = screen.getByLabelText(/Coaches from the engine/i);
    fireEvent.change(coachesInput, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: /^Generate Announcement$/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/List at least two coaches/i);

    fireEvent.change(coachesInput, { target: { value: "SLR, GS, S1, B1, A1" } });

    // 2. Enabling Play an advertisement first reveals custom ad text input & propagates into generated script
    fireEvent.click(screen.getByRole("switch", { name: /Play an advertisement first/i }));
    const customAdInput = screen.getByLabelText(/Custom advertisement text/i);
    fireEvent.change(customAdInput, {
      target: { value: "Drink potable water from station kiosks." },
    });

    fireEvent.click(screen.getByRole("button", { name: /^Generate Announcement$/i }));
    expect(screen.getByTestId("script-preview")).toHaveTextContent(
      "Drink potable water from station kiosks.",
    );

    // 3. Inline "Save these details as a template" drawer supports Category, Tags & Enter submit
    fireEvent.click(screen.getByRole("button", { name: /Save these details as a template/i }));
    fireEvent.change(screen.getByLabelText("Template category"), { target: { value: "Coaches" } });
    fireEvent.change(screen.getByLabelText("Template tags"), {
      target: { value: "coach, afternoon" },
    });
    const templateNameInput = screen.getByLabelText("Template name");
    fireEvent.change(templateNameInput, { target: { value: "Nellai Coach Lineup" } });
    fireEvent.keyDown(templateNameInput, { key: "Enter" });

    const savedTemplates = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.templates) ?? "[]",
    ) as Array<{ name: string; category?: string; tags?: string[] }>;
    const match = savedTemplates.find((t) => t.name === "Nellai Coach Lineup");
    expect(match).toBeDefined();
    expect(match?.category).toBe("Coaches");
    expect(match?.tags).toEqual(["coach", "afternoon"]);
  });

  it("stops active browser SpeechSynthesis fallback cleanly and resets state if the active queue item is deleted mid-playback", async () => {
    const cancelSpy = vi.fn();
    const speakSpy = vi.fn();
    vi.stubGlobal("speechSynthesis", {
      cancel: cancelSpy,
      speak: speakSpy,
      pause: vi.fn(),
      resume: vi.fn(),
      getVoices: () => [],
      speaking: true,
      paused: false,
      pending: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class MockUtterance {
        text: string;
        lang = "";
        rate = 1;
        volume = 1;
        voice: SpeechSynthesisVoice | null = null;
        onstart: (() => void) | null = null;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      },
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/audio/TRAN.mp3")) {
          return new Response("Missing", { status: 404 });
        }
        return new Response(
          JSON.stringify({ error: "Not configured", code: "SARVAM_UNCONFIGURED" }),
          { status: 503, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    let storeApi!: ReturnType<typeof useRailKural>;
    function Probe() {
      storeApi = useRailKural();
      return null;
    }

    render(
      <RailKuralProvider>
        <Probe />
        <OutputPanel />
        <QueuePanel />
      </RailKuralProvider>,
    );

    act(() => {
      storeApi.enqueueForm(DEFAULT_FORM, { sourceLabel: "Step4Test" });
    });

    const queueId = storeApi.queue[0]!.id;
    act(() => {
      storeApi.playQueueItemNow(queueId);
    });

    await waitFor(() => expect(speakSpy).toHaveBeenCalled());

    // Removing the currently active queued item stops SpeechSynthesis cleanly and avoids stuck playing state
    act(() => {
      storeApi.removeQueueItem(queueId);
    });

    await waitFor(() => {
      expect(storeApi.queue).toHaveLength(0);
      expect(cancelSpy).toHaveBeenCalled();
      expect(storeApi.playbackState.status).toBe("idle");
      expect(storeApi.activeQueueItemId).toBeNull();
    });
  });

  it("tests PWA device detection, standalone detection, reconnecting auto-recovery timer, banner dismissal, and prompt states", async () => {
    vi.useFakeTimers();

    // Desktop non-iOS browser initially
    expect(detectIosSafari()).toBe(false);
    expect(detectStandaloneMode()).toBe(false);
    expect(await promptPwaInstall()).toBe("unavailable");

    // iOS Safari user-agent detection
    const origUa = navigator.userAgent;
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    });
    expect(detectIosSafari()).toBe(true);

    // Chrome on iOS is excluded from iOS Safari helper
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/120.0 Mobile/15E148 Safari/604.1",
    });
    expect(detectIosSafari()).toBe(false);

    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: origUa,
    });

    // Standalone matchMedia detection
    const matchMediaSpy = vi.fn(() => ({
      matches: true,
      media: "(display-mode: standalone)",
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    vi.stubGlobal("matchMedia", matchMediaSpy);
    expect(detectStandaloneMode()).toBe(true);
    matchMediaSpy.mockImplementation(() => ({
      matches: false,
      media: "(display-mode: standalone)",
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    const cleanupPwa = initializePwaLifecycle();

    // reportNetworkFailure enters reconnecting and auto-recovers after 8000ms if online
    reportNetworkFailure();
    expect(getPwaSnapshot().networkStatus).toBe("reconnecting");
    vi.advanceTimersByTime(8000);
    expect(getPwaSnapshot().networkStatus).toBe("online");

    // reportNetworkSuccess cancels pending reconnecting state immediately
    reportNetworkFailure();
    expect(getPwaSnapshot().networkStatus).toBe("reconnecting");
    reportNetworkSuccess();
    expect(getPwaSnapshot().networkStatus).toBe("online");

    // Banner dismissal persists
    dismissPwaInstallBanner();
    expect(getPwaSnapshot().installDismissed).toBe(true);
    expect(window.localStorage.getItem("railkural.pwa-install-dismissed.v1")).toBe("1");

    // beforeinstallprompt -> accepted outcome sets standalone & clears canInstallPrompt
    const acceptedEvent = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(acceptedEvent, {
      prompt: vi.fn(async () => {}),
      userChoice: Promise.resolve({ outcome: "accepted" as const, platform: "web" }),
    });
    window.dispatchEvent(acceptedEvent);
    expect(getPwaSnapshot().canInstallPrompt).toBe(true);

    vi.useRealTimers();
    const outcome = await promptPwaInstall();
    expect(outcome).toBe("accepted");
    expect(getPwaSnapshot().isStandalone).toBe(true);
    expect(getPwaSnapshot().canInstallPrompt).toBe(false);

    cleanupPwa();
  });

  it("sanitizes per-field malformed LocalStorage data safely and handles storage quota write failures", () => {
    const validForm: AnnouncementForm = { ...DEFAULT_FORM };
    const validScript = generateAnnouncement(validForm);

    const historySanitized = sanitizeHistoryEntries([
      "not-an-object",
      { id: "dup", createdAt: 1000, form: validForm, script: validScript },
      { id: "dup", createdAt: 2000, form: validForm, script: validScript },
      { id: "bad-time", createdAt: Number.NaN, form: validForm, script: validScript },
      {
        id: "bad-section",
        createdAt: 3000,
        form: validForm,
        script: { sections: [{ id: "fr", label: "French", text: "Bonjour" }], fullText: "Bonjour" },
      },
    ]);
    expect(historySanitized).toHaveLength(1);
    expect(historySanitized?.[0]?.id).toBe("dup");

    const templatesSanitized = sanitizeTemplates([
      { id: "demo-1", name: "Built-in", demo: true, form: validForm },
      { id: "blank-name", name: "   ", demo: false, form: validForm },
      {
        id: "user-1",
        name: "My Morning",
        demo: false,
        category: "C".repeat(60),
        tags: Array.from({ length: 15 }, (_, i) => `tag-${i}-${"x".repeat(30)}`),
        form: { ...validForm, voice: "invalid" as "female", platform: 99 },
      },
    ]);
    expect(templatesSanitized).toHaveLength(1);
    expect(templatesSanitized?.[0]?.category).toHaveLength(40);
    expect(templatesSanitized?.[0]?.tags).toHaveLength(10);
    expect(templatesSanitized?.[0]?.tags?.[0]).toHaveLength(24);
    expect(templatesSanitized?.[0]?.form.platform).toBeNull();
    expect(templatesSanitized?.[0]?.form.voice).toBe("female");

    const requestsSanitized = sanitizeRequests([
      { id: "bad-num", createdAt: 100, trainNumber: "00000", trainName: "Zero", note: "" },
      { id: "ok-1", createdAt: 100, trainNumber: " 06001 ", trainName: "Special", note: "Note" },
    ]);
    expect(requestsSanitized?.map((r) => r.trainNumber)).toEqual(["06001"]);

    const customTrainsSanitized = sanitizeCustomTrains([
      {
        number: "22675",
        name: "Cholan",
        origin: "Egmore",
        destination: "Trichy",
        platform: 99,
      },
      {
        number: "12631",
        name: "Nellai",
        origin: "Egmore",
        destination: "Tirunelveli",
        platform: -3,
      },
    ]);
    expect(customTrainsSanitized?.map((t) => [t.number, t.platform, t.departs])).toEqual([
      ["12631", 1, "--:--"],
      ["22675", 12, "--:--"],
    ]);

    const numList = sanitizeTrainNumberList(
      [" 06001 ", { number: "12634" }, "00000", "06001", "123", "12631"],
      2,
    );
    expect(numList).toEqual(["06001", "12634"]);

    const prefsSanitized = sanitizePreferences({
      volume: -25,
      ambienceLevel: 250,
      audioCacheMaxMb: 9999,
      auditionVoices: { ta: "not-a-speaker", en: "kavitha", hi: "simran" },
      simulation: { platformWaitSec: 1, cameraStepSec: 99, ledCycleSec: 6.2 },
    });
    expect(prefsSanitized?.volume).toBe(0);
    expect(prefsSanitized?.ambienceLevel).toBe(100);
    expect(prefsSanitized?.audioCacheMaxMb).toBe(500);
    expect(prefsSanitized?.auditionVoices).toEqual({
      ta: "simran",
      en: "kavitha",
      hi: "simran",
    });
    expect(prefsSanitized?.simulation).toEqual({
      platformWaitSec: 2,
      autoCameraDefault: true,
      cameraStepSec: 15,
      ledCycleSec: 6,
    });

    // Storage QuotaExceededError on setItem returns false safely without crashing
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError", "QuotaExceededError");
    });
    expect(safeWriteJson(STORAGE_KEYS.history, [])).toBe(false);
    expect(warnSpy).toHaveBeenCalled();
  });

  it("handles StationScene 2.5D fallback, empty coaches kinematics, empty cache write rejection, pronunciation ad safety, share validation & coach/cancelled TXT exports", async () => {
    // 1. StationScene renders 2.5D illustration fallback cleanly when WebGL fails/is unsupported and preserves camera/replay controls
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as unknown as typeof origGetContext;

    render(<StationScene form={{ ...DEFAULT_FORM, coaches: "" }} />);
    await waitFor(() =>
      expect(screen.getByText(/Illustration · not a live feed/i)).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: /Bird's-Eye/i }));
    expect(screen.getByText("Manual lock")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Replay/i }));

    HTMLCanvasElement.prototype.getContext = origGetContext;

    // 2. Simulation kinematics returns finite scan coordinates even when coaches list is empty
    const kin = evaluateTrainKinematics(
      { ...DEFAULT_FORM, type: "coach_position", coaches: "   " },
      12,
    );
    expect(Number.isFinite(kin.coachScanTargetX)).toBe(true);
    expect(kin.coachCodes.length).toBeGreaterThan(0);

    // 3. IndexedDB audio cache rejects 0-byte audio buffers cleanly with EMPTY_AUDIO
    const emptyResult = await putCachedAudio({
      key: "empty-audio-key",
      language: "en",
      voicePersona: "simran",
      audioData: new ArrayBuffer(0),
      speaker: "simran",
      provider: "bulbul:v3",
      settings: resolveCanonicalTtsSettings({ languageCode: "en-IN", voice: "female" }),
    });
    expect(emptyResult).toEqual({ cached: false, reason: "EMPTY_AUDIO", evictedCount: 0 });

    // 4. Pronunciation normalization does not alter literal custom ad text containing station-like abbreviations
    const literalAd = "Visit Chennai St. Thomas bookstall on T. Nagar side.";
    expect(prepareSpeechTextForTts(literalAd, "en-IN")).toBe(literalAd);

    // 5. Share URL strict field-level validation & oversized payload guard
    const makeRawToken = (obj: Record<string, unknown>) =>
      btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(obj))))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/g, "");

    expect(
      parseSharePresetParam(
        makeRawToken({
          ver: 1,
          n: "12635",
          nm: "Vaigai",
          t: "unknown_type",
          pf: 2,
          st: "Chennai Egmore",
          ds: "Madurai",
          l: ["ta"],
          vc: "female",
          ad: false,
        }),
      ).ok,
    ).toBe(false);

    expect(
      parseSharePresetParam(
        makeRawToken({
          ver: 1,
          n: "12635",
          nm: "Vaigai",
          t: "arriving",
          pf: 13,
          st: "Chennai Egmore",
          ds: "Madurai",
          l: ["ta"],
          vc: "female",
          ad: false,
        }),
      ).ok,
    ).toBe(false);

    expect(() =>
      encodeSharePreset({
        ...DEFAULT_FORM,
        via: "S".repeat(200),
        customAdText: "A".repeat(300),
      }),
    ).not.toThrow();
    expect(MAX_SHARE_PARAM_LENGTH).toBe(2048);

    // 6. Text export handles cancelled (Platform: None) and coach_position announcements cleanly
    const cancelledEntry: HistoryEntry = {
      id: "hist-cancelled",
      createdAt: Date.UTC(2026, 11, 15, 8, 0, 0),
      form: { ...DEFAULT_FORM, type: "cancelled", platform: null },
      script: generateAnnouncement({ ...DEFAULT_FORM, type: "cancelled", platform: null }),
    };
    const cancelledTxt = formatAnnouncementTextExport(cancelledEntry);
    expect(cancelledTxt).toContain("Platform: Not applicable for this announcement type");
    expect(cancelledTxt).toContain("Announcement Type: Cancelled");

    const coachEntry: HistoryEntry = {
      id: "hist-coach",
      createdAt: Date.UTC(2026, 11, 15, 8, 5, 0),
      form: { ...DEFAULT_FORM, type: "coach_position", platform: 6, coaches: "SLR, S1, B1, A1" },
      script: generateAnnouncement({
        ...DEFAULT_FORM,
        type: "coach_position",
        platform: 6,
        coaches: "SLR, S1, B1, A1",
      }),
    };
    const coachTxt = formatAnnouncementTextExport(coachEntry);
    expect(coachTxt).toContain("Announcement Type: Coach Position");
    expect(coachTxt).toContain("Platform: 6");
    expect(coachTxt).toContain("SLR, S1, B1, A1");
  });
});
