import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OutputPanel } from "@/components/railkural/OutputPanel";
import { StationScene } from "@/components/railkural/StationScene";
import { StationAudioEngine } from "@/lib/railkural/audio-engine";
import { DEFAULT_FORM } from "@/lib/railkural/sample-data";
import {
  DEFAULT_AMBIENCE_ENABLED,
  DEFAULT_AMBIENCE_LEVEL,
  DEFAULT_AUDITION_VOICES,
  DEFAULT_INTRO_ENABLED,
  DEFAULT_LED_CYCLE_SEC,
  DEFAULT_PA_EFFECTS_ENABLED,
  DEFAULT_VOLUME,
  MAX_HISTORY_ENTRIES,
  STORAGE_KEYS,
  loadPersistedRailKuralState,
  sanitizeCustomTrains,
  sanitizeHistoryEntries,
} from "@/lib/railkural/storage";
import { RailKuralProvider, useRailKural } from "@/lib/railkural/store";
import type { SampleTrain } from "@/lib/railkural/types";
import { PreferencesPage } from "@/routes/preferences";

function StoreProbe() {
  const store = useRailKural();
  return (
    <div>
      <span data-testid="history-count">{store.history.length}</span>
      <span data-testid="history-first">{store.history[0]?.form.trainNumber ?? "none"}</span>
      <span data-testid="templates-count">{store.templates.length}</span>
      <span data-testid="user-templates">
        {store.templates
          .filter((t) => !t.demo)
          .map((t) => t.name)
          .join(",")}
      </span>
      <span data-testid="requests-count">{store.requests.length}</span>
      <span data-testid="requests-first">{store.requests[0]?.trainNumber ?? "none"}</span>
      <span data-testid="custom-trains-count">{store.customTrains.length}</span>
      <span data-testid="custom-trains-first">{store.customTrains[0]?.number ?? "none"}</span>
      <span data-testid="favourite-trains">{store.favouriteTrains.join(",")}</span>
      <span data-testid="recent-trains">{store.recentTrains.join(",")}</span>
      <span data-testid="volume">{store.volume}</span>
      <span data-testid="intro-enabled">{String(store.introEnabled)}</span>
      <span data-testid="audition-ta">{store.auditionVoices.ta}</span>
      <span data-testid="audition-hi">{store.auditionVoices.hi}</span>
      <span data-testid="audition-en">{store.auditionVoices.en}</span>
      <span data-testid="form-languages">{store.form.languages.join(",")}</span>
      <span data-testid="form-voice">{store.form.voice}</span>
      <span data-testid="form-play-ad">{String(store.form.playAd)}</span>

      <button
        type="button"
        onClick={() =>
          store.generate({
            ...DEFAULT_FORM,
            trainNumber: "22675",
            trainName: "Cholan Express",
            station: "Chennai Egmore",
            destination: "Tiruchchirappalli",
          })
        }
      >
        Generate Sample
      </button>
      <button type="button" onClick={() => store.saveTemplate("Evening Cholan")}>
        Save Template
      </button>
      <button
        type="button"
        onClick={() =>
          store.addRequest({
            trainNumber: "16101",
            trainName: "Rameswaram Express",
            note: "Add platform announcements",
          })
        }
      >
        Add Request
      </button>
      <button
        type="button"
        onClick={() =>
          store.saveCustomTrain({
            number: "16901",
            name: "Boat Mail",
            origin: "Chennai Egmore",
            destination: "Rameswaram",
            via: ["Villupuram", "Madurai"],
            departs: "21:40",
            arrives: "09:15",
            platform: 7,
            coaches: ["SLR", "GS", "S1", "B1"],
          })
        }
      >
        Save Custom Train
      </button>
      <button
        type="button"
        onClick={() =>
          store.saveCustomTrain({
            number: "16902",
            name: "Storage Failure Special",
            origin: "Chennai Egmore",
            destination: "Rameswaram",
            via: [],
            departs: "--:--",
            arrives: "--:--",
            platform: null,
            coaches: [],
          })
        }
      >
        Save Custom Train With Storage Failure
      </button>
      <button type="button" onClick={() => store.toggleFavouriteTrain("12635")}>
        Toggle Favourite
      </button>
      <button type="button" onClick={() => store.recordRecentTrain("12634")}>
        Record Recent
      </button>
      <button type="button" onClick={() => store.setVolume(45)}>
        Set Volume 45
      </button>
      <button type="button" onClick={() => store.setIntroEnabled(false)}>
        Disable Intro
      </button>
      <button type="button" onClick={() => store.setAuditionVoice("ta", "kavitha")}>
        Set Tamil Kavitha
      </button>
      <button
        type="button"
        onClick={() => store.updateForm({ languages: ["en", "ta"], voice: "male", playAd: true })}
      >
        Update Form Prefs
      </button>
    </div>
  );
}

describe("Phase 6 Step 1: Persistent local storage", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("persists history (max 50), templates, requests, custom trains, favourites, recents, volume, intro, audition voices, and form preferences across refreshes", async () => {
    const { unmount } = render(
      <RailKuralProvider>
        <StoreProbe />
      </RailKuralProvider>,
    );

    expect(screen.getByTestId("volume")).toHaveTextContent(String(DEFAULT_VOLUME));
    expect(screen.getByTestId("intro-enabled")).toHaveTextContent(String(DEFAULT_INTRO_ENABLED));
    expect(screen.getByTestId("audition-ta")).toHaveTextContent(DEFAULT_AUDITION_VOICES.ta);
    expect(screen.getByTestId("form-languages")).toHaveTextContent("ta,hi,en");

    fireEvent.click(screen.getByRole("button", { name: "Generate Sample" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Template" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Request" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Custom Train" }));
    fireEvent.click(screen.getByRole("button", { name: "Toggle Favourite" }));
    fireEvent.click(screen.getByRole("button", { name: "Record Recent" }));
    fireEvent.click(screen.getByRole("button", { name: "Set Volume 45" }));
    fireEvent.click(screen.getByRole("button", { name: "Disable Intro" }));
    fireEvent.click(screen.getByRole("button", { name: "Set Tamil Kavitha" }));
    fireEvent.click(screen.getByRole("button", { name: "Update Form Prefs" }));

    // Verify existing custom train storage key is preserved
    const rawCustomTrains = window.localStorage.getItem("railkural.custom-trains.v1");
    expect(rawCustomTrains).not.toBeNull();
    expect(JSON.parse(rawCustomTrains!)[0]?.number).toBe("16901");

    // Simulate full browser reload by unmounting and mounting a fresh RailKuralProvider
    unmount();

    render(
      <RailKuralProvider>
        <StoreProbe />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("history-count")).toHaveTextContent("1");
    });
    expect(screen.getByTestId("history-first")).toHaveTextContent("22675");
    expect(screen.getByTestId("user-templates")).toHaveTextContent("Evening Cholan");
    // Demo templates are preserved without duplication
    expect(screen.getByTestId("templates-count")).toHaveTextContent("3");
    expect(screen.getByTestId("requests-count")).toHaveTextContent("1");
    expect(screen.getByTestId("requests-first")).toHaveTextContent("16101");
    expect(screen.getByTestId("custom-trains-count")).toHaveTextContent("1");
    expect(screen.getByTestId("custom-trains-first")).toHaveTextContent("16901");
    expect(screen.getByTestId("favourite-trains")).toHaveTextContent("12635");
    expect(screen.getByTestId("recent-trains")).toHaveTextContent("12634");
    expect(screen.getByTestId("volume")).toHaveTextContent("45");
    expect(screen.getByTestId("intro-enabled")).toHaveTextContent("false");
    expect(screen.getByTestId("audition-ta")).toHaveTextContent("simran");
    expect(screen.getByTestId("audition-hi")).toHaveTextContent("simran");
    expect(screen.getByTestId("audition-en")).toHaveTextContent("simran");
    // Enforces Tamil -> Hindi -> English relative order
    expect(screen.getByTestId("form-languages")).toHaveTextContent("ta,en");
    expect(screen.getByTestId("form-voice")).toHaveTextContent("female");
    expect(screen.getByTestId("form-play-ad")).toHaveTextContent("true");
  });

  it("does not add a custom train to live state when browser storage rejects the save", () => {
    const originalSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
      if (key === STORAGE_KEYS.customTrains) {
        throw new DOMException("Storage quota exceeded", "QuotaExceededError");
      }
      return originalSetItem.call(this, key, value);
    });

    render(
      <RailKuralProvider>
        <StoreProbe />
      </RailKuralProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Save Custom Train With Storage Failure" }));

    expect(screen.getByTestId("custom-trains-count")).toHaveTextContent("0");
    expect(window.localStorage.getItem(STORAGE_KEYS.customTrains)).toBeNull();
  });

  it("caps persisted announcement history at 50 entries", () => {
    const many = Array.from({ length: 65 }, (_, index) => ({
      id: `entry-${index}`,
      createdAt: 1700000000000 + index,
      form: { ...DEFAULT_FORM, trainNumber: String(12000 + index) },
      script: {
        sections: [{ id: "en" as const, label: "English", text: `Script ${index}` }],
        fullText: `Script ${index}`,
      },
    }));

    const sanitized = sanitizeHistoryEntries(many);
    expect(sanitized).toHaveLength(MAX_HISTORY_ENTRIES);
    expect(sanitized?.[0]?.id).toBe("entry-0");
    expect(sanitized?.[49]?.id).toBe("entry-49");
  });

  it("persists OutputPanel intro toggle across reloads and hides public voice selection controls", async () => {
    const first = render(
      <RailKuralProvider>
        <OutputPanel />
      </RailKuralProvider>,
    );

    const introSwitch = screen.getByRole("switch", { name: /Announcement Intro Sound/i });
    expect(introSwitch).toBeChecked();
    fireEvent.click(introSwitch);
    expect(introSwitch).not.toBeChecked();

    expect(screen.queryByTestId("audition-hi-roopa")).not.toBeInTheDocument();
    expect(screen.queryByTestId("audition-ta-simran")).not.toBeInTheDocument();
    expect(screen.queryByTestId("female-voice-audition")).not.toBeInTheDocument();

    first.unmount();

    render(
      <RailKuralProvider>
        <OutputPanel />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole("switch", { name: /Announcement Intro Sound/i })).not.toBeChecked();
    });
    expect(screen.queryByTestId("audition-hi-roopa")).not.toBeInTheDocument();
    expect(screen.queryByTestId("audition-ta-simran")).not.toBeInTheDocument();
  });

  it("does not overwrite existing saved user data with defaults during hydration", async () => {
    const existingTrain: SampleTrain = {
      number: "22637",
      name: "West Coast Express",
      origin: "Chennai Central",
      destination: "Mangalore",
      via: ["Katpadi", "Salem"],
      departs: "13:15",
      arrives: "05:30",
      platform: 2,
      coaches: ["SLR", "GS", "S1"],
    };

    window.localStorage.setItem(STORAGE_KEYS.customTrains, JSON.stringify([existingTrain]));
    window.localStorage.setItem(
      STORAGE_KEYS.preferences,
      JSON.stringify({
        volume: 30,
        introEnabled: false,
        auditionVoices: { ta: "ishita", en: "simran", hi: "kavitha" },
        formPreferences: { languages: ["ta", "hi"], voice: "male", playAd: true },
      }),
    );
    window.localStorage.setItem(STORAGE_KEYS.favouriteTrains, JSON.stringify(["12633", "22637"]));
    window.localStorage.setItem(STORAGE_KEYS.recentTrains, JSON.stringify(["22637"]));

    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    render(
      <RailKuralProvider>
        <StoreProbe />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("volume")).toHaveTextContent("30");
    });

    // Hydration must not clobber or rewrite storage with defaults on mount
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId("custom-trains-first")).toHaveTextContent("22637");
    expect(screen.getByTestId("intro-enabled")).toHaveTextContent("false");
    expect(screen.getByTestId("audition-ta")).toHaveTextContent("simran");
    expect(screen.getByTestId("audition-hi")).toHaveTextContent("simran");
    expect(screen.getByTestId("form-languages")).toHaveTextContent("ta,hi");
    expect(screen.getByTestId("form-voice")).toHaveTextContent("female");
    expect(screen.getByTestId("form-play-ad")).toHaveTextContent("true");
    expect(screen.getByTestId("favourite-trains")).toHaveTextContent("12633,22637");
    expect(screen.getByTestId("recent-trains")).toHaveTextContent("22637");
  });

  it("handles corrupted JSON and restricted localStorage gracefully without crashing", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    window.localStorage.setItem(STORAGE_KEYS.history, "{broken-json");
    window.localStorage.setItem(STORAGE_KEYS.templates, "not-an-array");
    window.localStorage.setItem(STORAGE_KEYS.requests, '[42, null, {"bad":true}]');
    window.localStorage.setItem(STORAGE_KEYS.customTrains, "corrupted!");
    window.localStorage.setItem(
      STORAGE_KEYS.preferences,
      JSON.stringify({
        volume: "louder",
        introEnabled: "yes",
        auditionVoices: { ta: "unknown-speaker", en: "simran" },
      }),
    );

    render(
      <RailKuralProvider>
        <StoreProbe />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("audition-en")).toHaveTextContent("simran");
    });

    // Factory defaults survive intact and corrupted storage does not crash or get overwritten on mount
    expect(screen.getByTestId("volume")).toHaveTextContent(String(DEFAULT_VOLUME));
    expect(screen.getByTestId("intro-enabled")).toHaveTextContent(String(DEFAULT_INTRO_ENABLED));
    expect(screen.getByTestId("audition-ta")).toHaveTextContent("simran");
    expect(screen.getByTestId("history-count")).toHaveTextContent("0");
    expect(screen.getByTestId("templates-count")).toHaveTextContent("2");
    expect(window.localStorage.getItem(STORAGE_KEYS.history)).toBe("{broken-json");
    expect(warnSpy).toHaveBeenCalled();

    // Unavailable/throwing localStorage must also never throw
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Access denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });

    expect(() => loadPersistedRailKuralState()).not.toThrow();
    expect(() => sanitizeCustomTrains("bad")).not.toThrow();
    fireEvent.click(screen.getByRole("button", { name: "Set Volume 45" }));
    expect(screen.getByTestId("volume")).toHaveTextContent("45");
  });

  it("renders SSR HTML cleanly and hydrates on the client without hydration mismatches", async () => {
    // Seed persisted user settings that differ from factory defaults
    window.localStorage.setItem(
      STORAGE_KEYS.preferences,
      JSON.stringify({
        volume: 55,
        introEnabled: false,
        auditionVoices: { ta: "kavitha", en: "ishita", hi: "roopa" },
        formPreferences: { languages: ["ta", "en"], voice: "male", playAd: true },
      }),
    );

    // Simulate SSR pass where window is undefined during renderToString
    const realWindow = globalThis.window;
    let ssrHtml = "";
    try {
      // @ts-expect-error Simulate server environment without window
      delete globalThis.window;
      ssrHtml = renderToString(
        <RailKuralProvider>
          <StoreProbe />
        </RailKuralProvider>,
      );
    } finally {
      globalThis.window = realWindow;
    }

    // SSR output uses factory defaults deterministically
    expect(ssrHtml).toContain(`data-testid="volume">${DEFAULT_VOLUME}<`);
    expect(ssrHtml).toContain(`data-testid="intro-enabled">true<`);

    const container = document.createElement("div");
    container.innerHTML = ssrHtml;
    document.body.appendChild(container);

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const root = hydrateRoot(
      container,
      <RailKuralProvider>
        <StoreProbe />
      </RailKuralProvider>,
    );

    try {
      // Wait for post-mount client hydration effect to apply persisted preferences
      await waitFor(() => {
        expect(container.querySelector('[data-testid="volume"]')?.textContent).toBe("55");
      });
      expect(container.querySelector('[data-testid="intro-enabled"]')?.textContent).toBe("false");
      expect(container.querySelector('[data-testid="audition-ta"]')?.textContent).toBe("simran");
      expect(container.querySelector('[data-testid="form-languages"]')?.textContent).toBe("ta,en");
      expect(container.querySelector('[data-testid="form-voice"]')?.textContent).toBe("female");
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});

describe("Phase 6 Step 2: User preferences & simulation customisation", () => {
  const originalAudioContext = window.AudioContext;

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: originalAudioContext,
    });
  });

  it("persists audio, simulation, and console default preferences via PreferencesPage and restores factory defaults", async () => {
    const first = render(
      <RailKuralProvider>
        <PreferencesPage />
      </RailKuralProvider>,
    );

    expect(screen.getByTestId("pref-volume-value")).toHaveTextContent(`${DEFAULT_VOLUME}%`);
    expect(screen.getByTestId("pref-ambience-level-value")).toHaveTextContent(
      `${DEFAULT_AMBIENCE_LEVEL}%`,
    );
    expect(screen.getByTestId("pref-led-cycle-value")).toHaveTextContent(
      `${DEFAULT_LED_CYCLE_SEC.toFixed(1)} s`,
    );
    expect(screen.getByRole("switch", { name: /Station Ambience/i })).toBeChecked();
    expect(screen.getByRole("switch", { name: /Classic Railway PA Processing/i })).toBeChecked();
    expect(screen.getByRole("switch", { name: /Auto Camera Cycle by Default/i })).toBeChecked();

    fireEvent.click(screen.getByRole("switch", { name: /Announcement Intro Sound/i }));
    fireEvent.click(screen.getByRole("switch", { name: /Station Ambience/i }));
    fireEvent.click(screen.getByRole("switch", { name: /Classic Railway PA Processing/i }));
    fireEvent.click(screen.getByRole("switch", { name: /Auto Camera Cycle by Default/i }));
    fireEvent.click(screen.getByRole("switch", { name: /Include demo advertisement/i }));
    expect(screen.queryByTestId("pref-voice-ta-kavitha")).not.toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Default voice Male" })).not.toBeInTheDocument();

    const stationInput = screen.getByLabelText("Default origin station");
    fireEvent.change(stationInput, { target: { value: "Madurai Junction" } });

    first.unmount();

    render(
      <RailKuralProvider>
        <PreferencesPage />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole("switch", { name: /Station Ambience/i })).not.toBeChecked();
    });
    expect(screen.getByRole("switch", { name: /Announcement Intro Sound/i })).not.toBeChecked();
    expect(
      screen.getByRole("switch", { name: /Classic Railway PA Processing/i }),
    ).not.toBeChecked();
    expect(screen.getByRole("switch", { name: /Auto Camera Cycle by Default/i })).not.toBeChecked();
    expect(screen.getByRole("switch", { name: /Include demo advertisement/i })).toBeChecked();
    expect(screen.getByLabelText("Default origin station")).toHaveValue("Madurai Junction");

    fireEvent.click(screen.getByRole("button", { name: /Reset to factory defaults/i }));

    expect(screen.getByTestId("pref-volume-value")).toHaveTextContent(`${DEFAULT_VOLUME}%`);
    expect(screen.getByRole("switch", { name: /Announcement Intro Sound/i })).toBeChecked();
    expect(screen.getByRole("switch", { name: /Station Ambience/i })).toBeChecked();
    expect(screen.getByRole("switch", { name: /Classic Railway PA Processing/i })).toBeChecked();
    expect(screen.getByRole("switch", { name: /Auto Camera Cycle by Default/i })).toBeChecked();
    expect(screen.getByRole("switch", { name: /Include demo advertisement/i })).not.toBeChecked();
    expect(screen.getByLabelText("Default origin station")).toHaveValue("");
  });

  it("applies persisted simulation preferences (autoCameraDefault) in StationScene", async () => {
    window.localStorage.setItem(
      STORAGE_KEYS.preferences,
      JSON.stringify({
        simulation: {
          platformWaitSec: 9.5,
          autoCameraDefault: false,
          cameraStepSec: 8.0,
          ledCycleSec: 7.0,
        },
      }),
    );

    render(
      <RailKuralProvider>
        <StationScene form={DEFAULT_FORM} />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Auto" })).toHaveAttribute("aria-pressed", "false");
    });
  });

  it("honours ambience enable/level and PA effects bypass in StationAudioEngine while preserving defaults", async () => {
    const connectedTargets: unknown[] = [];
    const gainNodes: Array<{ gain: { value: number } }> = [];

    const makeParam = (initial = 0) => {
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
      state: "running" as AudioContextState,
      destination: makeNode(),
      resume: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => {
        const channelBuffers = Array.from({ length: channels }, () => new Float32Array(length));
        return {
          numberOfChannels: channels,
          length,
          sampleRate,
          getChannelData: (c: number) => channelBuffers[c] ?? new Float32Array(length),
        };
      }),
      createGain: vi.fn(() => {
        const node = makeNode({ gain: makeParam(1) }) as unknown as { gain: { value: number } };
        gainNodes.push(node);
        return node;
      }),
      createBiquadFilter: vi.fn(() =>
        makeNode({
          type: "lowpass",
          frequency: makeParam(350),
          Q: makeParam(1),
          gain: makeParam(0),
        }),
      ),
      createDynamicsCompressor: vi.fn(() =>
        makeNode({
          threshold: makeParam(-24),
          knee: makeParam(30),
          ratio: makeParam(12),
          attack: makeParam(0.003),
          release: makeParam(0.25),
        }),
      ),
      createOscillator: vi.fn(() =>
        makeNode({ type: "sine", frequency: makeParam(100), start: vi.fn(), stop: vi.fn() }),
      ),
      createBufferSource: vi.fn(() => {
        const src = {
          buffer: null as AudioBuffer | null,
          loop: false,
          onended: null as (() => void) | null,
          connect: vi.fn((target: unknown) => {
            connectedTargets.push(target);
          }),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
        return src;
      }),
    };

    const bufferSources: Array<{ onended: (() => void) | null }> = [];
    const ctxWithSources = {
      ...ctx,
      createBufferSource: vi.fn(() => {
        const src = {
          buffer: null as AudioBuffer | null,
          loop: false,
          onended: null as (() => void) | null,
          connect: vi.fn((target: unknown) => {
            connectedTargets.push(target);
          }),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
        bufferSources.push(src);
        return src;
      }),
    };

    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: vi.fn(function () {
        return ctxWithSources;
      }),
    });

    const engine = new StationAudioEngine();
    expect(DEFAULT_AMBIENCE_ENABLED).toBe(true);
    expect(DEFAULT_PA_EFFECTS_ENABLED).toBe(true);

    engine.setAmbienceSettings({ enabled: false, level: 0.4 });
    engine.setPaEffectsEnabled(false);

    await engine.startAmbience();
    // ambienceBus is the 5th GainNode (index 4: master, voiceInput, voiceBus, dryGain, ambienceBus)
    const ambienceBus = gainNodes[4];
    expect(ambienceBus?.gain.value).toBe(0);

    engine.setAmbienceSettings({ enabled: true, level: 0.5 });
    expect(ambienceBus?.gain.value).toBeCloseTo(0.13, 3);

    const dummyBuf = ctx.createBuffer(1, 100, 24000) as unknown as AudioBuffer;
    const playPromise = engine.playVoiceBuffer(dummyBuf);
    await waitFor(() => expect(connectedTargets.length).toBeGreaterThanOrEqual(4));
    // With PA effects disabled, voice buffer connects directly to voiceBus (gainNodes[2], value 0.88)
    // instead of voiceInput (gainNodes[1], value 1.0)
    expect(connectedTargets.at(-1)).toBe(gainNodes[2]);

    bufferSources.at(-1)?.onended?.();
    await playPromise;
    engine.stopAll();
  });
});
