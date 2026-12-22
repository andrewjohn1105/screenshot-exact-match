import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { toast } from "sonner";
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

import { ControlPanel } from "@/components/railkural/ControlPanel";
import { OutputPanel } from "@/components/railkural/OutputPanel";
import { StatusBoard } from "@/components/railkural/StatusBoard";
import { DEMO_ADVERTISEMENT, generateAnnouncement } from "@/lib/railkural/announcements";
import { DEFAULT_FORM } from "@/lib/railkural/sample-data";
import { MAX_HISTORY_ENTRIES, STORAGE_KEYS } from "@/lib/railkural/storage";
import { RailKuralProvider, useRailKural } from "@/lib/railkural/store";
import type { HistoryEntry, SampleTrain, SavedTemplate } from "@/lib/railkural/types";
import { AboutPage } from "@/routes/about";
import { HistoryPage } from "@/routes/history";
import { PreferencesPage } from "@/routes/preferences";
import { TemplatesPage } from "@/routes/templates";

interface MockBufferSource {
  buffer: AudioBuffer | null;
  loop: boolean;
  onended: (() => void) | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

function createMockAudioContext() {
  const sources: MockBufferSource[] = [];
  let state: AudioContextState = "running";

  const makeAudioParam = (initial = 0) => {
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
  };

  const makeNode = (extra: Record<string, unknown> = {}) => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
    ...extra,
  });

  const ctx = {
    sampleRate: 44100,
    currentTime: 0,
    destination: makeNode(),
    get state() {
      return state;
    },
    suspend: vi.fn(async () => {
      state = "suspended";
    }),
    resume: vi.fn(async () => {
      state = "running";
    }),
    close: vi.fn(async () => {
      state = "closed";
    }),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => {
      const channelBuffers = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData: (channel: number) => channelBuffers[channel] ?? new Float32Array(length),
      };
    }),
    decodeAudioData: vi.fn(async () => ({
      duration: 1.5,
      numberOfChannels: 1,
      length: 36000,
      sampleRate: 24000,
      getChannelData: () => new Float32Array(36000),
    })),
    createGain: vi.fn(() => makeNode({ gain: makeAudioParam(1) })),
    createBiquadFilter: vi.fn(() =>
      makeNode({
        type: "lowpass",
        frequency: makeAudioParam(350),
        Q: makeAudioParam(1),
        gain: makeAudioParam(0),
      }),
    ),
    createDynamicsCompressor: vi.fn(() =>
      makeNode({
        threshold: makeAudioParam(-24),
        knee: makeAudioParam(30),
        ratio: makeAudioParam(12),
        attack: makeAudioParam(0.003),
        release: makeAudioParam(0.25),
      }),
    ),
    createWaveShaper: vi.fn(() => makeNode({ curve: null, oversample: "none" })),
    createConvolver: vi.fn(() => makeNode({ buffer: null })),
    createDelay: vi.fn(() => makeNode({ delayTime: makeAudioParam(0) })),
    createOscillator: vi.fn(() =>
      makeNode({
        type: "sine",
        frequency: makeAudioParam(440),
        start: vi.fn(),
        stop: vi.fn(),
      }),
    ),
    createBufferSource: vi.fn(() => {
      const src: MockBufferSource = {
        buffer: null,
        loop: false,
        onended: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      sources.push(src);
      return src;
    }),
  };

  const Ctor = vi.fn(function () {
    return ctx;
  }) as unknown as typeof AudioContext;

  return { Ctor, ctx, sources };
}

interface MockIntroAudioInstance {
  src: string;
  volume: number;
  currentTime: number;
  paused: boolean;
  ended: boolean;
  playCalls: number;
  emit: (type: string) => void;
}

function createMockIntroAudio() {
  const instances: MockIntroAudioInstance[] = [];

  const AudioMock = vi.fn(function (src?: string) {
    const listeners = new Map<string, Set<() => void>>();
    const inst: MockIntroAudioInstance = {
      src: src ?? "",
      volume: 1,
      currentTime: 0,
      paused: true,
      ended: false,
      playCalls: 0,
      emit(type) {
        if (type === "ended") {
          inst.ended = true;
          inst.paused = true;
        }
        const set = listeners.get(type);
        if (!set) return;
        for (const fn of Array.from(set)) {
          fn();
        }
      },
    };

    const element = Object.assign(inst, {
      play: vi.fn(async () => {
        inst.playCalls += 1;
        inst.paused = false;
        inst.ended = false;
        inst.emit("playing");
      }),
      pause: vi.fn(() => {
        inst.paused = true;
      }),
      addEventListener: vi.fn((type: string, fn: () => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      }),
      removeEventListener: vi.fn((type: string, fn: () => void) => {
        listeners.get(type)?.delete(fn);
      }),
    });

    instances.push(inst);
    return element;
  });

  return { AudioMock, instances };
}

function StatusBoardHarness() {
  const { form, addCustomTrain } = useRailKural();
  const customTrain: SampleTrain = {
    number: "22675",
    name: "Cholan Express",
    origin: "Chennai Egmore",
    destination: "Tiruchchirappalli",
    via: ["Villupuram", "Thanjavur"],
    departs: "07:45",
    arrives: "13:15",
    platform: 4,
    coaches: ["SLR", "GS", "C1", "D1"],
  };

  return (
    <div>
      <button type="button" onClick={() => addCustomTrain(customTrain)}>
        Add Cholan Custom Train
      </button>
      <StatusBoard form={form} />
    </div>
  );
}

describe("Phase 6 Step 4: Operator workflows and advanced templates", () => {
  const originalAudio = globalThis.Audio;
  const originalAudioContext = window.AudioContext;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    window.localStorage.clear();
    mockNavigate.mockClear();
    vi.spyOn(toast, "error").mockImplementation(() => "");
    vi.spyOn(toast, "success").mockImplementation(() => "");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.localStorage.clear();
    globalThis.Audio = originalAudio;
    globalThis.fetch = originalFetch;
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: originalAudioContext,
    });
  });

  function setupPlaybackMocks() {
    const mockAudio = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: mockAudio.Ctor,
    });

    const introMock = createMockIntroAudio();
    globalThis.Audio = introMock.AudioMock as unknown as typeof Audio;

    const ttsRequests: Array<{ languageCode: string; model?: string; speaker?: string }> = [];
    globalThis.fetch = vi.fn(async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        languageCode: string;
        model?: string;
        speaker?: string;
      };
      ttsRequests.push(payload);
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: {
          "Content-Type": "audio/wav",
          "X-TTS-Provider": payload.model ?? "bulbul:v3",
          "X-TTS-Speaker": payload.speaker ?? "simran",
        },
      });
    }) as unknown as typeof fetch;

    return { mockAudio, introMock, ttsRequests };
  }

  it("executes one-click Generate & Play with validation, TRAN.mp3 intro, concurrent Tamil preload, and duplicate-click guard", async () => {
    const { mockAudio, introMock, ttsRequests } = setupPlaybackMocks();

    render(
      <RailKuralProvider>
        <ControlPanel />
        <OutputPanel />
      </RailKuralProvider>,
    );

    const genPlayBtn = screen.getByTestId("generate-and-play-btn");

    // 1. Validation blocks Generate & Play when train number is incomplete
    fireEvent.change(screen.getByLabelText("Train number"), { target: { value: "12" } });
    fireEvent.click(genPlayBtn);
    expect(screen.getByText(/4 to 6 digits/i)).toBeInTheDocument();
    expect(introMock.instances).toHaveLength(0);

    // Restore valid train number and click Generate & Play rapidly twice
    fireEvent.change(screen.getByLabelText("Train number"), { target: { value: "12631" } });
    fireEvent.click(genPlayBtn);
    fireEvent.click(genPlayBtn);

    // 2. Script generated & intro plays once, Tamil TTS preloaded concurrently
    await waitFor(() => expect(screen.getByTestId("script-preview")).toBeInTheDocument());
    await waitFor(() => expect(introMock.instances).toHaveLength(1));
    await waitFor(() => expect(ttsRequests.map((r) => r.languageCode)).toEqual(["ta-IN"]));
    expect(introMock.instances[0]?.src).toBe("/audio/TRAN.mp3");
    expect(genPlayBtn).toBeDisabled();

    // 3. Intro completes -> plays Tamil -> Hindi -> English in exact sequence
    act(() => {
      introMock.instances[0]?.emit("ended");
    });
    await waitFor(() => expect(screen.getByText(/Tamil · NOW SPEAKING/)).toBeInTheDocument());

    act(() => {
      mockAudio.sources[3]?.onended?.();
    });
    await waitFor(() => expect(ttsRequests.map((r) => r.languageCode)).toEqual(["ta-IN", "hi-IN"]));

    await waitFor(() => expect(mockAudio.sources.length).toBeGreaterThanOrEqual(5));
    act(() => {
      mockAudio.sources[4]?.onended?.();
    });
    await waitFor(() =>
      expect(ttsRequests.map((r) => r.languageCode)).toEqual(["ta-IN", "hi-IN", "en-IN"]),
    );

    // Traditional Generate & Play buttons remain present
    expect(screen.getByRole("button", { name: /Generate Announcement/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
  });

  it("makes StatusBoard rows clickable to load trains and runs quick announcement actions", async () => {
    const { introMock, ttsRequests } = setupPlaybackMocks();

    render(
      <RailKuralProvider>
        <ControlPanel />
        <StatusBoardHarness />
        <OutputPanel />
      </RailKuralProvider>,
    );

    // Add a custom train so StatusBoard displays it too
    fireEvent.click(screen.getByRole("button", { name: "Add Cholan Custom Train" }));
    expect(screen.getByTestId("status-row-22675")).toBeInTheDocument();

    // Click row 12635 (Vaigai Express) -> loads into console form
    fireEvent.click(screen.getByTestId("status-row-12635"));
    expect(screen.getByLabelText("Train number")).toHaveValue("12635");
    expect(screen.getByLabelText("Train name")).toHaveValue("Vaigai Express");
    expect(screen.getByLabelText("Destination")).toHaveValue("Madurai");

    // Click quick "Arr." action on custom train 22675 -> loads & plays arriving announcement
    fireEvent.click(screen.getByTestId("status-arriving-22675"));
    expect(screen.getByLabelText("Train number")).toHaveValue("22675");
    expect(screen.getByRole("radio", { name: "Arriving" })).toHaveAttribute("aria-checked", "true");
    await waitFor(() => expect(introMock.instances).toHaveLength(1));
    await waitFor(() => expect(ttsRequests[0]?.languageCode).toBe("ta-IN"));
  });

  it("swaps origin and destination while preserving via and other fields, and handles empty values", () => {
    render(
      <RailKuralProvider>
        <ControlPanel />
        <OutputPanel />
      </RailKuralProvider>,
    );

    const originInput = screen.getByLabelText("Origin station") as HTMLInputElement;
    const destInput = screen.getByLabelText("Destination") as HTMLInputElement;
    const viaInput = screen.getByLabelText(/Intermediate stations/i) as HTMLInputElement;

    const beforeOrigin = originInput.value;
    const beforeDest = destInput.value;
    const beforeVia = viaInput.value;

    fireEvent.click(screen.getByTestId("swap-origin-destination"));
    expect(originInput.value).toBe(beforeDest);
    expect(destInput.value).toBe(beforeOrigin);
    expect(viaInput.value).toBe(beforeVia);

    // Generate with swapped route -> English text reflects reversed direction
    fireEvent.click(screen.getByRole("button", { name: /Generate Announcement/i }));
    expect(screen.getByTestId("script-preview")).toHaveTextContent(
      `from ${beforeDest} to ${beforeOrigin}`,
    );

    // Swap when destination is empty
    fireEvent.change(destInput, { target: { value: "" } });
    const currentOrigin = originInput.value;
    fireEvent.click(screen.getByTestId("swap-origin-destination"));
    expect(originInput.value).toBe("");
    expect(destInput.value).toBe(currentOrigin);
  });

  it("applies quick platform stepper and delay shortcuts directly to form state", () => {
    render(
      <RailKuralProvider>
        <ControlPanel />
      </RailKuralProvider>,
    );

    // Initial DEFAULT_FORM platform is 5
    expect(screen.getByRole("radio", { name: "Platform 5" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    fireEvent.click(screen.getByTestId("platform-step-up"));
    expect(screen.getByRole("radio", { name: "Platform 6" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    fireEvent.click(screen.getByTestId("platform-step-down"));
    expect(screen.getByRole("radio", { name: "Platform 5" })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    // Delay preset switches type to Running Late and updates delayMinutes
    fireEvent.click(screen.getByTestId("delay-preset-30"));
    expect(screen.getByRole("radio", { name: "Running Late" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("textbox", { name: /Delay/i })).toHaveValue("30");

    // +15m increments delay by 15 minutes
    fireEvent.click(screen.getByTestId("delay-increment-15"));
    expect(screen.getByRole("textbox", { name: /Delay/i })).toHaveValue("45");
  });

  it("generates custom advertisement text when enabled and preserves default demo ad fallback", () => {
    const withDefaultAd = generateAnnouncement({
      ...DEFAULT_FORM,
      playAd: true,
      customAdText: "   ",
    });
    expect(withDefaultAd.sections[0]?.text).toBe(DEMO_ADVERTISEMENT);

    const withCustomAd = generateAnnouncement({
      ...DEFAULT_FORM,
      playAd: true,
      customAdText: "Use QR counters at Platform 2 for suburban tickets.",
    });
    expect(withCustomAd.sections[0]?.id).toBe("ad");
    expect(withCustomAd.sections[0]?.text).toBe(
      "Use QR counters at Platform 2 for suburban tickets.",
    );

    const withoutAd = generateAnnouncement({
      ...DEFAULT_FORM,
      playAd: false,
      customAdText: "Should not appear when playAd is off",
    });
    expect(withoutAd.sections.some((s) => s.id === "ad")).toBe(false);
  });

  it("supports template editing, duplication, categories, tags, custom ad text, delete confirmation, and demo protection", () => {
    const initialUserTemplate: SavedTemplate = {
      id: "user-morning-1",
      name: "Morning Cholan",
      demo: false,
      category: "Morning",
      tags: ["peak", "daytime"],
      form: {
        ...DEFAULT_FORM,
        trainNumber: "22675",
        trainName: "Cholan Express",
        playAd: true,
        customAdText: "Book water bottles at stall 3.",
      },
    };
    window.localStorage.setItem(STORAGE_KEYS.templates, JSON.stringify([initialUserTemplate]));

    render(
      <RailKuralProvider>
        <TemplatesPage />
      </RailKuralProvider>,
    );

    // Built-in demo template has no Edit or Delete buttons, but DOES allow Duplicate
    const demoCard = screen.getByTestId("template-card-demo-vaigai-departing");
    expect(within(demoCard).queryByRole("button", { name: /^Edit$/i })).toBeNull();
    expect(within(demoCard).queryByRole("button", { name: /^Delete$/i })).toBeNull();
    fireEvent.click(within(demoCard).getByRole("button", { name: /Duplicate/i }));
    expect(screen.getByText("Vaigai Express departure (Copy)")).toBeInTheDocument();

    // Category filter filters down cleanly
    fireEvent.click(screen.getByRole("button", { name: "Morning" }));
    expect(screen.getByTestId("template-card-user-morning-1")).toBeInTheDocument();
    expect(screen.queryByTestId("template-card-demo-vaigai-departing")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^All/i }));

    // Edit user template: rename, category, tags, custom ad text
    const userCard = screen.getByTestId("template-card-user-morning-1");
    fireEvent.click(within(userCard).getByRole("button", { name: /^Edit$/i }));

    fireEvent.change(screen.getByLabelText("Edit template name"), {
      target: { value: "Updated Morning Cholan" },
    });
    fireEvent.change(screen.getByLabelText("Edit template category"), {
      target: { value: "Weekday" },
    });
    fireEvent.change(screen.getByLabelText("Edit template tags"), {
      target: { value: "express, morning" },
    });
    fireEvent.change(screen.getByLabelText("Edit custom advertisement text"), {
      target: { value: "Custom platform digital kiosk sponsor message." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    const updatedUserCard = screen.getByTestId("template-card-user-morning-1");
    expect(within(updatedUserCard).getByText("Updated Morning Cholan")).toBeInTheDocument();
    expect(
      within(updatedUserCard).getByText(/Custom platform digital kiosk sponsor message/),
    ).toBeInTheDocument();
    expect(within(updatedUserCard).getByText("#express")).toBeInTheDocument();

    // Persisted in localStorage without saving demo templates
    const persistedRaw = window.localStorage.getItem(STORAGE_KEYS.templates);
    const persisted = JSON.parse(persistedRaw ?? "[]") as SavedTemplate[];
    expect(persisted.some((t) => t.name === "Updated Morning Cholan")).toBe(true);
    expect(persisted.some((t) => t.name === "Vaigai Express departure (Copy)")).toBe(true);
    expect(persisted.every((t) => !t.demo)).toBe(true);

    // Delete requires confirmation
    fireEvent.click(
      within(screen.getByTestId("template-card-user-morning-1")).getByRole("button", {
        name: /^Delete$/i,
      }),
    );
    expect(screen.getByRole("button", { name: "Confirm delete" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
    expect(screen.queryByTestId("template-card-user-morning-1")).toBeNull();

    // Generate & Play from duplicated copy navigates to dashboard
    const copyTitle = screen.getByText("Vaigai Express departure (Copy)");
    const copyPanel = copyTitle.closest("[data-testid^='template-card-']") as HTMLElement;
    fireEvent.click(within(copyPanel).getByRole("button", { name: /Generate & Play/i }));
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/" });
  });

  it("protects built-in demo templates at the store level", () => {
    let storeApi!: ReturnType<typeof useRailKural>;
    function Probe() {
      storeApi = useRailKural();
      return null;
    }

    render(
      <RailKuralProvider>
        <Probe />
      </RailKuralProvider>,
    );

    const res = storeApi.updateTemplate("demo-vaigai-departing", { name: "Hacked" });
    expect(res.ok).toBe(false);
    expect(storeApi.deleteTemplate("demo-vaigai-departing")).toBe(false);
    expect(storeApi.templates.some((t) => t.id === "demo-vaigai-departing")).toBe(true);
  });

  it("supports history open, clone & edit without overwriting original, Generate & Play, single delete, clear confirmation, and 50-entry cap", () => {
    const seededEntries: HistoryEntry[] = Array.from({ length: 50 }, (_, idx) => {
      const form = {
        ...DEFAULT_FORM,
        trainNumber: String(12000 + idx),
        trainName: `Train ${idx}`,
      };
      return {
        id: `hist-${idx}`,
        createdAt: 1700000000000 - idx * 1000,
        form,
        script: generateAnnouncement(form),
      };
    });
    window.localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(seededEntries));

    render(
      <RailKuralProvider>
        <HistoryPage />
      </RailKuralProvider>,
    );

    expect(screen.getByText(/Showing 50 of 50 maximum saved entries/i)).toBeInTheDocument();

    // Clone & edit first entry without overwriting hist-0, enforcing 50-entry cap
    const firstCard = screen.getByTestId("history-card-hist-0");
    fireEvent.click(within(firstCard).getByText(/Clone & edit/i));
    const cloneEditor = screen.getByTestId("history-clone-editor-hist-0");
    fireEvent.change(within(cloneEditor).getByLabelText("Clone train number"), {
      target: { value: "12699" },
    });
    fireEvent.change(within(cloneEditor).getByLabelText("Clone train name"), {
      target: { value: "Cloned Express" },
    });
    fireEvent.click(within(cloneEditor).getByText("Generate copy"));

    // Original hist-0 still untouched, new entry prepended, total capped at 50
    expect(screen.getByText("12699 Cloned Express")).toBeInTheDocument();
    expect(screen.getByTestId("history-card-hist-0")).toHaveTextContent("12000 Train 0");
    expect(screen.getByText(/Showing 50 of 50 maximum saved entries/i)).toBeInTheDocument();

    // Open in console & Generate & Play from history card navigate to console
    fireEvent.click(within(screen.getByTestId("history-card-hist-0")).getByText("Open in console"));
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/" });
    mockNavigate.mockClear();
    fireEvent.click(within(screen.getByTestId("history-card-hist-0")).getByText("Generate & Play"));
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/" });

    // Individual delete with confirmation
    fireEvent.click(within(screen.getByTestId("history-card-hist-0")).getByText("Delete"));
    fireEvent.click(within(screen.getByTestId("history-card-hist-0")).getByText("Confirm delete"));
    expect(screen.queryByTestId("history-card-hist-0")).toBeNull();
    expect(screen.getByText(/Showing 49 of 50 maximum saved entries/i)).toBeInTheDocument();

    // Clear history requires confirmation
    fireEvent.click(screen.getByText("Clear history"));
    expect(screen.getByText("Confirm clear all")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Confirm clear all"));
    expect(screen.getByText("Nothing generated yet")).toBeInTheDocument();
  });

  it("renders cleanly through SSR and React hydration without mismatch, and keeps templates/history on preferences reset", async () => {
    const savedTemplate: SavedTemplate = {
      id: "user-ssr-1",
      name: "Night Mail",
      demo: false,
      category: "Night",
      tags: ["sleeper"],
      form: DEFAULT_FORM,
    };
    window.localStorage.setItem(STORAGE_KEYS.templates, JSON.stringify([savedTemplate]));
    window.localStorage.setItem(
      STORAGE_KEYS.history,
      JSON.stringify([
        {
          id: "hist-ssr-1",
          createdAt: 1700000000000,
          form: DEFAULT_FORM,
          script: generateAnnouncement(DEFAULT_FORM),
        },
      ]),
    );

    const ui = (
      <RailKuralProvider>
        <ControlPanel />
        <StatusBoard form={DEFAULT_FORM} />
        <TemplatesPage />
        <HistoryPage />
        <PreferencesPage />
      </RailKuralProvider>
    );

    const serverHtml = renderToString(ui);
    const container = document.createElement("div");
    container.innerHTML = serverHtml;
    document.body.appendChild(container);

    const consoleErrors: unknown[] = [];
    const errSpy = vi.spyOn(console, "error").mockImplementation((...args) => {
      consoleErrors.push(args);
    });

    const root = hydrateRoot(container, ui);
    try {
      await waitFor(() => expect(screen.getByText("Night Mail")).toBeInTheDocument());
      expect(screen.getByTestId("history-card-hist-ssr-1")).toBeInTheDocument();
      expect(consoleErrors).toEqual([]);

      // Preferences reset leaves templates & history intact
      fireEvent.click(screen.getByRole("button", { name: /Reset to factory defaults/i }));
      expect(screen.getByText("Night Mail")).toBeInTheDocument();
      expect(screen.getByTestId("history-card-hist-ssr-1")).toBeInTheDocument();
      expect(MAX_HISTORY_ENTRIES).toBe(50);
    } finally {
      errSpy.mockRestore();
      act(() => root.unmount());
      container.remove();
    }
  });

  it("enforces train-number validation when editing templates and renders up-to-date About copy", () => {
    let storeApi!: ReturnType<typeof useRailKural>;
    function Probe() {
      storeApi = useRailKural();
      return null;
    }

    render(
      <RailKuralProvider>
        <Probe />
        <AboutPage />
      </RailKuralProvider>,
    );

    let created: SavedTemplate | null = null;
    act(() => {
      created = storeApi.saveTemplate("Special Service", {
        form: { ...DEFAULT_FORM, trainNumber: "06001" },
      });
    });
    expect(created).not.toBeNull();
    expect(created!.form.trainNumber).toBe("06001");

    let invalidShort!: ReturnType<typeof storeApi.updateTemplate>;
    act(() => {
      invalidShort = storeApi.updateTemplate(created!.id, {
        form: { ...created!.form, trainNumber: "12" },
      });
    });
    expect(invalidShort.ok).toBe(false);
    expect(invalidShort.error).toMatch(/4 to 6 digits/i);

    let invalidZeros!: ReturnType<typeof storeApi.updateTemplate>;
    act(() => {
      invalidZeros = storeApi.updateTemplate(created!.id, {
        form: { ...created!.form, trainNumber: "00000" },
      });
    });
    expect(invalidZeros.ok).toBe(false);
    expect(invalidZeros.error).toMatch(/all zeros/i);

    let validUpdate!: ReturnType<typeof storeApi.updateTemplate>;
    act(() => {
      validUpdate = storeApi.updateTemplate(created!.id, {
        form: { ...created!.form, trainNumber: "02631" },
      });
    });
    expect(validUpdate.ok).toBe(true);
    expect(storeApi.templates.find((t) => t.id === created!.id)?.form.trainNumber).toBe("02631");

    expect(screen.queryByText(/Phase 1/i)).toBeNull();
    expect(screen.queryByText(/MP3 download/i)).toBeNull();
    expect(screen.getByText(/WAV or TXT exports/i)).toBeInTheDocument();
  });
});
