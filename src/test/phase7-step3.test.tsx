import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockNavigate = vi.fn(async () => {});
let activeMockPathname = "/";

vi.mock("@tanstack/react-router", async () => {
  const actual =
    await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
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
    }) => (
      <a
        href={to}
        data-status={activeMockPathname === to ? "active" : undefined}
        onClick={(event) => {
          event.preventDefault();
          activeMockPathname = to;
        }}
        {...rest}
      >
        {children}
      </a>
    ),
  };
});

import { AppShell } from "@/components/railkural/AppShell";
import { ControlPanel } from "@/components/railkural/ControlPanel";
import { OutputPanel } from "@/components/railkural/OutputPanel";
import { QueuePanel } from "@/components/railkural/QueuePanel";
import { TrainDatabase } from "@/components/railkural/TrainDatabase";
import { INTRO_SOUND_PATH } from "@/lib/railkural/audio-engine";
import { DEFAULT_FORM, SAMPLE_TRAINS, applySampleTrain } from "@/lib/railkural/sample-data";
import { loadPersistedPreferences, loadPersistedQueue } from "@/lib/railkural/storage";
import { RailKuralProvider, useRailKural } from "@/lib/railkural/store";
import { HistoryPage } from "@/routes/history";
import { PreferencesPage } from "@/routes/preferences";

interface MockBufferSource {
  buffer: AudioBuffer | null;
  loop: boolean;
  onended: (() => void) | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

function createMockAudioContextHarness() {
  const sources: MockBufferSource[] = [];
  const gainValues: Array<{ value: number }> = [];
  const instances: Array<{
    close: ReturnType<typeof vi.fn>;
    suspend: ReturnType<typeof vi.fn>;
    resume: ReturnType<typeof vi.fn>;
  }> = [];
  let state: AudioContextState = "running";
  let constructorCount = 0;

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

  const MockAudioContext = vi.fn(function MockAudioContextImpl() {
    constructorCount += 1;
    const suspendFn = vi.fn(async () => {
      state = "suspended";
    });
    const resumeFn = vi.fn(async () => {
      state = "running";
    });
    const closeFn = vi.fn(async () => {
      state = "closed";
    });
    instances.push({ close: closeFn, suspend: suspendFn, resume: resumeFn });

    return {
      get state() {
        return state;
      },
      sampleRate: 44100,
      currentTime: 0,
      destination: makeNode(),
      resume: resumeFn,
      suspend: suspendFn,
      close: closeFn,
      createGain: vi.fn(() => {
        const gain = makeAudioParam(1);
        gainValues.push(gain);
        return makeNode({ gain });
      }),
      createBiquadFilter: vi.fn(() =>
        makeNode({
          type: "lowpass",
          frequency: makeAudioParam(1000),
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
      createConvolver: vi.fn(() => makeNode({ buffer: null })),
      createDelay: vi.fn(() => makeNode({ delayTime: makeAudioParam(0) })),
      createWaveShaper: vi.fn(() => makeNode({ curve: null, oversample: "none" })),
      createOscillator: vi.fn(() =>
        makeNode({
          type: "sine",
          frequency: makeAudioParam(120),
          start: vi.fn(),
          stop: vi.fn(),
        }),
      ),
      createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => ({
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: vi.fn(() => new Float32Array(length)),
      })),
      decodeAudioData: vi.fn(async () => ({
        numberOfChannels: 1,
        length: 22050,
        sampleRate: 44100,
        duration: 0.5,
        getChannelData: vi.fn(() => new Float32Array(22050)),
      })),
      createBufferSource: vi.fn(() => {
        const source: MockBufferSource = {
          buffer: null,
          loop: false,
          onended: null,
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
        sources.push(source);
        return source;
      }),
    };
  });

  return {
    MockAudioContext,
    sources,
    gainValues,
    instances,
    getConstructorCount: () => constructorCount,
    getState: () => state,
  };
}

function createMockSynthesis(voices: SpeechSynthesisVoice[] = []) {
  const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
  return {
    speaking: false,
    pending: false,
    paused: false,
    getVoices: vi.fn(() => voices),
    speak: vi.fn(),
    cancel: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)?.add(listener);
    }),
    removeEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
      listeners.get(type)?.delete(listener);
    }),
    dispatchEvent: vi.fn(() => true),
    getListenerCount: (type: string) => listeners.get(type)?.size ?? 0,
  } as unknown as SpeechSynthesis & { getListenerCount: (type: string) => number };
}

function createMockAudioElementHarness() {
  const instances: Array<{
    src: string;
    volume: number;
    paused: boolean;
    ended: boolean;
    play: ReturnType<typeof vi.fn>;
    pause: ReturnType<typeof vi.fn>;
    dispatch: (type: string) => void;
  }> = [];

  class MockAudio {
    src: string;
    volume = 1;
    currentTime = 0;
    paused = true;
    ended = false;
    preload = "auto";
    private listeners = new Map<string, Set<() => void>>();

    constructor(src = "") {
      this.src = src;
      const record = {
        src,
        volume: 1,
        paused: true,
        ended: false,
        play: vi.fn(async () => {
          this.paused = false;
          record.paused = false;
        }),
        pause: vi.fn(() => {
          this.paused = true;
          record.paused = true;
        }),
        dispatch: (type: string) => {
          if (type === "ended") {
            this.ended = true;
            this.paused = true;
            record.ended = true;
            record.paused = true;
          }
          for (const cb of this.listeners.get(type) ?? []) cb();
        },
      };
      this.play = record.play;
      this.pause = record.pause;
      instances.push(record);
    }

    play: ReturnType<typeof vi.fn>;
    pause: ReturnType<typeof vi.fn>;

    addEventListener(type: string, cb: () => void) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type)?.add(cb);
    }

    removeEventListener(type: string, cb: () => void) {
      this.listeners.get(type)?.delete(cb);
    }
  }

  return { MockAudio, instances };
}

function okSarvamFetchMock() {
  const requests: Array<{ languageCode: string; model?: string; speaker?: string; text: string }> =
    [];
  const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes(INTRO_SOUND_PATH)) {
      return new Response(new Uint8Array([8, 9, 10]), {
        status: 200,
        headers: { "Content-Type": "audio/mpeg" },
      });
    }
    const payload = JSON.parse(String(init?.body ?? "{}")) as {
      languageCode: string;
      model?: string;
      speaker?: string;
      text: string;
    };
    requests.push(payload);
    return new Response(new Uint8Array([1, 2, 3, 4]), {
      status: 200,
      headers: {
        "Content-Type": "audio/wav",
        "X-TTS-Provider": payload.model ?? "bulbul:v3",
        "X-TTS-Speaker": payload.speaker ?? "simran",
      },
    });
  });
  return { fetchSpy, requests };
}

type TestRoute = "/" | "/queue" | "/train-finder" | "/preferences" | "/history";

function PersistentHarness({
  initialRoute = "/",
  onStore,
}: {
  initialRoute?: TestRoute;
  onStore?: (api: ReturnType<typeof useRailKural>) => void;
}) {
  const [route, setRoute] = useState<TestRoute>(initialRoute);
  activeMockPathname = route;

  return (
    <RailKuralProvider>
      {onStore ? <StoreProbe onReady={onStore} /> : null}
      <AppShell>
        <div className="mb-4 flex flex-wrap gap-2" data-testid="test-route-switcher">
          {(
            [
              { id: "/", label: "Go Console" },
              { id: "/queue", label: "Go Queue" },
              { id: "/train-finder", label: "Go Train Finder" },
              { id: "/preferences", label: "Go Preferences" },
              { id: "/history", label: "Go History" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`nav-${item.id}`}
              onClick={() => setRoute(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div data-testid={`active-route-${route}`}>
          {route === "/" ? (
            <>
              <ControlPanel />
              <OutputPanel />
              <QueuePanel />
            </>
          ) : route === "/queue" ? (
            <QueuePanel />
          ) : route === "/train-finder" ? (
            <TrainDatabase />
          ) : route === "/preferences" ? (
            <PreferencesPage />
          ) : (
            <HistoryPage />
          )}
        </div>
      </AppShell>
    </RailKuralProvider>
  );
}

function StoreProbe({ onReady }: { onReady: (api: ReturnType<typeof useRailKural>) => void }) {
  const api = useRailKural();
  onReady(api);
  return null;
}

describe("Phase 7 Step 3: Persistent Audio Engine", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockNavigate.mockClear();
    activeMockPathname = "/";
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("keeps TRAN.mp3 intro, Tamil preload, AudioContext, and ta -> hi -> en sequence alive across route navigation and reconnects on Console return", async () => {
    const audioHarness = createMockAudioContextHarness();
    const audioElHarness = createMockAudioElementHarness();
    const synthesis = createMockSynthesis();
    const { fetchSpy, requests } = okSarvamFetchMock();

    vi.stubGlobal("AudioContext", audioHarness.MockAudioContext);
    vi.stubGlobal("Audio", audioElHarness.MockAudio);
    vi.stubGlobal("speechSynthesis", synthesis);
    vi.stubGlobal("fetch", fetchSpy);

    render(<PersistentHarness initialRoute="/" />);

    // Generate script on Console
    fireEvent.click(screen.getByRole("button", { name: "Generate Announcement" }));
    await waitFor(() => expect(screen.getByTestId("script-preview")).toBeTruthy());

    // Start playback on Console
    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    // Intro starts and concurrently preloads Tamil while still on /
    await waitFor(() => expect(audioElHarness.instances.length).toBe(1));
    await waitFor(() => expect(requests.map((r) => r.languageCode)).toContain("ta-IN"));
    expect(screen.getByTestId("persistent-audio-phase").textContent).toContain("Playing intro");
    expect(audioHarness.getConstructorCount()).toBe(1);

    // Navigate away from Console to /train-finder MID-INTRO (OutputPanel unmounts!)
    fireEvent.click(screen.getByTestId("nav-/train-finder"));
    expect(screen.queryByTestId("script-preview")).toBeNull();
    expect(screen.getByTestId("active-route-/train-finder")).toBeTruthy();

    // AudioContext must NOT close and playback continues uninterrupted
    expect(audioHarness.instances[0]?.close).not.toHaveBeenCalled();
    expect(screen.getByTestId("persistent-audio-phase").textContent).toContain("Playing intro");

    // Finish TRAN.mp3 intro while on /train-finder -> transitions seamlessly into Tamil
    await act(async () => {
      audioElHarness.instances[0]?.dispatch("ended");
    });

    await waitFor(() => {
      expect(screen.getByTestId("persistent-audio-phase").textContent).toBe("Playing · Tamil");
    });
    expect(audioHarness.getConstructorCount()).toBe(1);

    // Advance Tamil -> Hindi while navigating to /preferences
    fireEvent.click(screen.getByTestId("nav-/preferences"));

    await act(async () => {
      const voiceSources = audioHarness.sources.filter((s) => !s.loop);
      voiceSources[0]?.onended?.();
    });

    await waitFor(() => {
      expect(requests.some((r) => r.languageCode === "hi-IN")).toBe(true);
      expect(screen.getByTestId("persistent-audio-phase").textContent).toBe("Playing · Hindi");
    });

    // Return to Console (/) during active Hindi speech — OutputPanel reconnects without duplicate session
    fireEvent.click(screen.getByTestId("nav-/"));
    await waitFor(() => expect(screen.getByTestId("script-preview")).toBeTruthy());

    const activeSection = document.querySelector('[data-speaking="true"]');
    expect(activeSection?.textContent).toContain("Hindi");
    expect(activeSection?.textContent).toContain("NOW SPEAKING");
    expect(audioHarness.getConstructorCount()).toBe(1);

    // Advance Hindi -> English -> Completed
    await act(async () => {
      const voiceSources = audioHarness.sources.filter((s) => !s.loop);
      voiceSources[1]?.onended?.();
    });

    await waitFor(() => {
      expect(requests.some((r) => r.languageCode === "en-IN")).toBe(true);
      expect(screen.getByTestId("persistent-audio-phase").textContent).toBe("Playing · English");
    });

    await act(async () => {
      const voiceSources = audioHarness.sources.filter((s) => !s.loop);
      voiceSources[2]?.onended?.();
    });

    await waitFor(() => {
      expect(screen.getByTestId("persistent-audio-phase").textContent).toBe("Completed");
    });
    expect(screen.getByText("Ready to speak")).toBeTruthy();
    expect(requests.map((r) => r.languageCode)).toEqual(["ta-IN", "hi-IN", "en-IN"]);
  });

  it("supports remote Pause, Resume, Stop, Dismiss, and synced Global Volume across routes", async () => {
    const audioHarness = createMockAudioContextHarness();
    const audioElHarness = createMockAudioElementHarness();
    const synthesis = createMockSynthesis();
    const { fetchSpy } = okSarvamFetchMock();

    vi.stubGlobal("AudioContext", audioHarness.MockAudioContext);
    vi.stubGlobal("Audio", audioElHarness.MockAudio);
    vi.stubGlobal("speechSynthesis", synthesis);
    vi.stubGlobal("fetch", fetchSpy);

    let storeApi!: ReturnType<typeof useRailKural>;
    render(
      <PersistentHarness
        initialRoute="/"
        onStore={(api) => {
          storeApi = api;
        }}
      />,
    );

    await act(async () => {
      storeApi.setIntroEnabled(false);
    });

    fireEvent.click(screen.getByRole("button", { name: "Generate Announcement" }));
    await waitFor(() => expect(screen.getByTestId("script-preview")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    await waitFor(() => {
      expect(screen.getByTestId("persistent-audio-phase").textContent).toBe("Playing · Tamil");
    });

    // Navigate to /train-finder and pause via persistent bar
    fireEvent.click(screen.getByTestId("nav-/train-finder"));
    fireEvent.click(screen.getByTestId("persistent-pause-btn"));

    await waitFor(() => {
      expect(audioHarness.instances[0]?.suspend).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("persistent-audio-phase").textContent).toBe("Paused · Tamil");
    });

    // Navigate to /history and resume via persistent bar
    fireEvent.click(screen.getByTestId("nav-/history"));
    fireEvent.click(screen.getByTestId("persistent-resume-btn"));

    await waitFor(() => {
      expect(audioHarness.instances[0]?.resume).toHaveBeenCalled();
      expect(screen.getByTestId("persistent-audio-phase").textContent).toBe("Playing · Tamil");
    });

    // Adjust volume through persistent bar slider and verify store + persisted prefs sync
    const bar = screen.getByTestId("persistent-audio-bar");
    const globalSlider = within(bar).getByRole("slider");
    expect(within(bar).getByLabelText("Global volume")).toBeTruthy();
    fireEvent.keyDown(globalSlider, { key: "ArrowRight" });
    expect(storeApi.volume).toBe(81);
    expect(loadPersistedPreferences()?.volume).toBe(81);

    // Stop via persistent bar and dismiss bar
    fireEvent.click(screen.getByTestId("persistent-stop-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("persistent-audio-phase").textContent).toBe("Stopped");
    });

    fireEvent.click(screen.getByTestId("persistent-dismiss-btn"));
    await waitFor(() => {
      expect(storeApi.audioSession.phase).toBe("idle");
    });
  });

  it("plays multi-item Queue directly on /queue with auto-advance and skip using the single persistent AudioContext", async () => {
    const audioHarness = createMockAudioContextHarness();
    const audioElHarness = createMockAudioElementHarness();
    const synthesis = createMockSynthesis();
    const { fetchSpy } = okSarvamFetchMock();

    vi.stubGlobal("AudioContext", audioHarness.MockAudioContext);
    vi.stubGlobal("Audio", audioElHarness.MockAudio);
    vi.stubGlobal("speechSynthesis", synthesis);
    vi.stubGlobal("fetch", fetchSpy);

    let storeApi!: ReturnType<typeof useRailKural>;
    render(
      <PersistentHarness
        initialRoute="/queue"
        onStore={(api) => {
          storeApi = api;
        }}
      />,
    );

    const trainA = SAMPLE_TRAINS[0]!;
    const trainB = SAMPLE_TRAINS[1]!;

    await act(async () => {
      storeApi.setIntroEnabled(false);
      storeApi.enqueueForm({
        ...applySampleTrain(DEFAULT_FORM, trainA),
        languages: ["ta"],
      });
      storeApi.enqueueForm({
        ...applySampleTrain(DEFAULT_FORM, trainB),
        languages: ["ta"],
      });
    });

    expect(storeApi.hasPlaybackController()).toBe(true);

    // Start Queue right from /queue without being redirected away to /
    fireEvent.click(screen.getByTestId("queue-play-btn"));
    expect(mockNavigate).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(screen.getByTestId("persistent-audio-train").textContent).toContain(trainA.number);
      expect(screen.getByTestId("persistent-audio-phase").textContent).toBe("Playing · Tamil");
    });
    expect(audioHarness.getConstructorCount()).toBe(1);

    // Finish Item 1 -> Item 2 auto-advances using the exact same persistent AudioContext
    await act(async () => {
      const voiceSources = audioHarness.sources.filter((s) => !s.loop);
      voiceSources[0]?.onended?.();
    });

    await waitFor(() => {
      expect(screen.getByTestId("persistent-audio-train").textContent).toContain(trainB.number);
      expect(screen.getByTestId("persistent-audio-phase").textContent).toBe("Playing · Tamil");
    });
    expect(audioHarness.getConstructorCount()).toBe(1);

    // Skip active queue item from PersistentAudioBar while navigating to /train-finder
    fireEvent.click(screen.getByTestId("nav-/train-finder"));
    fireEvent.click(screen.getByTestId("persistent-skip-btn"));

    await waitFor(() => {
      expect(storeApi.activeQueueItemId).toBeNull();
      expect(storeApi.queue[0]?.status).toBe("completed");
      expect(storeApi.queue[1]?.status).toBe("cancelled");
    });
  });

  it("prevents duplicate listeners, guards rapid double-Play, reconciles queue on pagehide, and disposes cleanly on full provider unmount", async () => {
    const audioHarness = createMockAudioContextHarness();
    const audioElHarness = createMockAudioElementHarness();
    const synthesis = createMockSynthesis();
    const { fetchSpy } = okSarvamFetchMock();

    vi.stubGlobal("AudioContext", audioHarness.MockAudioContext);
    vi.stubGlobal("Audio", audioElHarness.MockAudio);
    vi.stubGlobal("speechSynthesis", synthesis);
    vi.stubGlobal("fetch", fetchSpy);

    const addWinSpy = vi.spyOn(window, "addEventListener");
    const removeWinSpy = vi.spyOn(window, "removeEventListener");

    let storeApi!: ReturnType<typeof useRailKural>;
    const { unmount } = render(
      <PersistentHarness
        initialRoute="/"
        onStore={(api) => {
          storeApi = api;
        }}
      />,
    );

    // Registered once on RailKuralProvider mount
    expect(synthesis.getListenerCount("voiceschanged")).toBe(1);

    // Navigate back and forth repeatedly — zero extra voiceschanged / pagehide listeners
    fireEvent.click(screen.getByTestId("nav-/queue"));
    fireEvent.click(screen.getByTestId("nav-/"));
    fireEvent.click(screen.getByTestId("nav-/preferences"));
    fireEvent.click(screen.getByTestId("nav-/"));
    expect(synthesis.getListenerCount("voiceschanged")).toBe(1);
    expect(audioHarness.getConstructorCount()).toBe(0);

    // Enqueue and start a queue item
    await act(async () => {
      storeApi.setIntroEnabled(false);
      storeApi.enqueueForm({
        ...DEFAULT_FORM,
        languages: ["ta"],
      });
    });

    // Guard against rapid duplicate generateAndPlay / playAudio calls
    fireEvent.click(screen.getByRole("button", { name: "Generate Announcement" }));
    await waitFor(() => expect(screen.getByTestId("script-preview")).toBeTruthy());

    await act(async () => {
      void storeApi.playAudio();
      void storeApi.playAudio();
    });
    expect(audioHarness.getConstructorCount()).toBe(1);

    await act(async () => {
      storeApi.stopAudio();
      storeApi.playQueue();
    });

    await waitFor(() => {
      expect(storeApi.activeQueueItemId).not.toBeNull();
    });

    // Simulate browser tab close / page refresh (pagehide)
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
    });

    const savedQueueAfterUnload = loadPersistedQueue();
    expect(savedQueueAfterUnload?.every((item) => item.status !== "playing")).toBe(true);
    expect(synthesis.cancel).toHaveBeenCalled();

    // Unmount entire application provider -> AudioContext closes & listeners detach
    unmount();
    expect(audioHarness.instances[0]?.close).toHaveBeenCalledTimes(1);
    expect(synthesis.getListenerCount("voiceschanged")).toBe(0);
    expect(addWinSpy.mock.calls.some(([type]) => type === "pagehide")).toBe(true);
    expect(removeWinSpy.mock.calls.some(([type]) => type === "pagehide")).toBe(true);
  });

  it("renders a compact persistent bar with single-line controls, zero pulsing status dots, and clean non-overlapping placement", async () => {
    const audioHarness = createMockAudioContextHarness();
    const audioElHarness = createMockAudioElementHarness();
    const synthesis = createMockSynthesis();
    const { fetchSpy } = okSarvamFetchMock();

    vi.stubGlobal("AudioContext", audioHarness.MockAudioContext);
    vi.stubGlobal("Audio", audioElHarness.MockAudio);
    vi.stubGlobal("speechSynthesis", synthesis);
    vi.stubGlobal("fetch", fetchSpy);

    render(<PersistentHarness initialRoute="/" />);

    // Initially hidden when no script is generated and audio session is idle
    expect(screen.queryByTestId("persistent-audio-bar")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Generate Announcement" }));
    await waitFor(() => expect(screen.getByTestId("persistent-audio-bar")).toBeTruthy());

    const bar = screen.getByTestId("persistent-audio-bar");
    expect(bar.querySelectorAll(".animate-pulse").length).toBe(0);
    expect(screen.getByTestId("persistent-play-btn").className).toContain("whitespace-nowrap");
    expect(screen.getByTestId("persistent-stop-btn").className).toContain("whitespace-nowrap");

    // Verify persistent bar sits outside <main> inside AppShell flow so it never covers canvas content
    const mainEl = document.querySelector("main");
    expect(mainEl?.contains(bar)).toBe(false);
  });
});
