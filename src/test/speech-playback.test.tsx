import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OutputPanel } from "@/components/railkural/OutputPanel";
import { DEFAULT_FORM } from "@/lib/railkural/sample-data";
import {
  chooseVoice,
  getTamilVoices,
  languageTag,
  refreshBrowserVoices,
  TAMIL_UNAVAILABLE_MESSAGE,
} from "@/lib/railkural/speech";
import { RailKuralProvider, useRailKural } from "@/lib/railkural/store";
import type { AnnouncementForm, Language, Voice } from "@/lib/railkural/types";

function makeVoice(
  name: string,
  lang: string,
  options: { default?: boolean; localService?: boolean; voiceURI?: string } = {},
): SpeechSynthesisVoice {
  return {
    name,
    lang,
    default: options.default ?? false,
    localService: options.localService ?? true,
    voiceURI: options.voiceURI ?? `${name}-${lang}`,
  };
}

class MockUtterance {
  text: string;
  lang = "";
  voice: SpeechSynthesisVoice | null = null;
  volume = 1;
  rate = 1;
  pitch = 1;
  onstart: ((event: SpeechSynthesisEvent) => void) | null = null;
  onend: ((event: SpeechSynthesisEvent) => void) | null = null;
  onerror: ((event: SpeechSynthesisErrorEvent) => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

function createMockSynthesis(initialVoices: SpeechSynthesisVoice[]) {
  let voices = initialVoices;
  const listeners = new Set<EventListenerOrEventListenerObject>();
  const spoken: MockUtterance[] = [];

  let speaking = false;
  let paused = false;

  const synthesis = {
    get speaking() {
      return speaking;
    },
    pending: false,
    get paused() {
      return paused;
    },
    getVoices: vi.fn(() => voices),
    speak: vi.fn((utterance: SpeechSynthesisUtterance) => {
      speaking = true;
      spoken.push(utterance as unknown as MockUtterance);
    }),
    cancel: vi.fn(() => {
      speaking = false;
      paused = false;
    }),
    pause: vi.fn(() => {
      paused = true;
    }),
    resume: vi.fn(() => {
      paused = false;
    }),
    addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === "voiceschanged") listeners.add(listener);
    }),
    removeEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === "voiceschanged") listeners.delete(listener);
    }),
    dispatchEvent: vi.fn(() => true),
  } as unknown as SpeechSynthesis;

  const setMockVoices = (next: SpeechSynthesisVoice[]) => {
    voices = next;
    for (const listener of listeners) {
      if (typeof listener === "function") {
        listener(new Event("voiceschanged"));
      } else {
        listener.handleEvent(new Event("voiceschanged"));
      }
    }
  };

  return { synthesis, spoken, setMockVoices };
}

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
  const gainNodes: Array<{ gain: { value: number } }> = [];
  const filterNodes: Array<{
    type: string;
    frequency: { value: number };
    Q: { value: number };
    gain: { value: number };
  }> = [];
  const compressors: unknown[] = [];
  const convolvers: unknown[] = [];
  const delays: unknown[] = [];
  const waveShapers: unknown[] = [];
  const oscillators: Array<{
    stop: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];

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
    createGain: vi.fn(() => {
      const node = makeNode({ gain: makeAudioParam(1) }) as unknown as { gain: { value: number } };
      gainNodes.push(node);
      return node;
    }),
    createBiquadFilter: vi.fn(() => {
      const node = makeNode({
        type: "lowpass",
        frequency: makeAudioParam(350),
        Q: makeAudioParam(1),
        gain: makeAudioParam(0),
      }) as unknown as {
        type: string;
        frequency: { value: number };
        Q: { value: number };
        gain: { value: number };
      };
      filterNodes.push(node);
      return node;
    }),
    createDynamicsCompressor: vi.fn(() => {
      const node = makeNode({
        threshold: makeAudioParam(-24),
        knee: makeAudioParam(30),
        ratio: makeAudioParam(12),
        attack: makeAudioParam(0.003),
        release: makeAudioParam(0.25),
      });
      compressors.push(node);
      return node;
    }),
    createWaveShaper: vi.fn(() => {
      const node = makeNode({ curve: null, oversample: "none" });
      waveShapers.push(node);
      return node;
    }),
    createConvolver: vi.fn(() => {
      const node = makeNode({ buffer: null });
      convolvers.push(node);
      return node;
    }),
    createDelay: vi.fn(() => {
      const node = makeNode({ delayTime: makeAudioParam(0) }) as unknown as {
        delayTime: { value: number };
      };
      delays.push(node);
      return node;
    }),
    createOscillator: vi.fn(() => {
      const node = makeNode({
        type: "sine",
        frequency: makeAudioParam(440),
        start: vi.fn(),
        stop: vi.fn(),
      }) as unknown as {
        stop: ReturnType<typeof vi.fn>;
        start: ReturnType<typeof vi.fn>;
        disconnect: ReturnType<typeof vi.fn>;
      };
      oscillators.push(node);
      return node;
    }),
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

  return {
    Ctor,
    ctx,
    sources,
    gainNodes,
    filterNodes,
    compressors,
    convolvers,
    delays,
    waveShapers,
    oscillators,
  };
}

function AutoGenerate({ form }: { form: AnnouncementForm }) {
  const { generate } = useRailKural();
  const didInit = useRef(false);
  useEffect(() => {
    if (didInit.current) return;
    didInit.current = true;
    generate(form);
  }, [form, generate]);
  return null;
}

function TestController({ initialForm }: { initialForm: AnnouncementForm }) {
  const { updateForm, setVolume, generate } = useRailKural();
  const didInit = useRef(false);
  useEffect(() => {
    if (didInit.current) return;
    didInit.current = true;
    generate(initialForm);
  }, [initialForm, generate]);

  return (
    <div>
      <button type="button" onClick={() => updateForm({ languages: ["en"] })}>
        Switch To English Only
      </button>
      <button type="button" onClick={() => setVolume(35)}>
        Set Volume 35
      </button>
      <OutputPanel />
    </div>
  );
}

function renderOutput(form: AnnouncementForm) {
  return render(
    <RailKuralProvider>
      <AutoGenerate form={form} />
      <OutputPanel />
    </RailKuralProvider>,
  );
}

const formWith = (languages: Language[], voice: Voice = "female"): AnnouncementForm => ({
  ...DEFAULT_FORM,
  languages,
  voice,
  playAd: false,
});

describe("speech helpers", () => {
  it("maps Tamil section ID to exact ta-IN locale alongside English and Hindi", () => {
    expect(languageTag("ta")).toBe("ta-IN");
    expect(languageTag("en")).toBe("en-IN");
    expect(languageTag("hi")).toBe("hi-IN");
    expect(languageTag("ad")).toBe("en-IN");
  });

  it("matches Tamil voices starting with ta including ta-IN and ta_IN", () => {
    const enDefault = makeVoice("Google US English", "en-US", { default: true });
    const taInFemale = makeVoice("Microsoft Pallavi - Tamil (India)", "ta-IN");
    const taInMale = makeVoice("Microsoft Valluvar - Tamil (India)", "ta-IN");
    const taLk = makeVoice("Tamil Lanka", "ta_LK");
    const unrelated = makeVoice("Tahitian Test", "tah-PF");
    const hiFemale = makeVoice("Microsoft Heera", "hi-IN");

    const all = [enDefault, taInFemale, taInMale, taLk, unrelated, hiFemale];
    expect(getTamilVoices(all).map((v) => v.lang)).toEqual(["ta-IN", "ta-IN", "ta_LK"]);
    expect(chooseVoice(all, "ta-IN", "female")?.name).toBe("Microsoft Pallavi - Tamil (India)");
    expect(chooseVoice(all, "ta-IN", "male")?.name).toBe("Microsoft Valluvar - Tamil (India)");
    expect(chooseVoice([enDefault, taLk], "ta-IN", "male")?.name).toBe("Tamil Lanka");
  });

  it("never falls back to English or default voice when no Tamil voice exists", () => {
    const enDefault = makeVoice("Google US English", "en-US", { default: true });
    const hiVoice = makeVoice("Google हिन्दी", "hi-IN");

    expect(chooseVoice([enDefault, hiVoice], "ta-IN", "female")).toBeUndefined();
    expect(chooseVoice([enDefault, hiVoice], "ta-IN", "male")).toBeUndefined();
    expect(chooseVoice([enDefault, hiVoice], "en-IN", "female")?.name).toBe("Google US English");
    expect(chooseVoice([enDefault, hiVoice], "hi-IN", "male")?.name).toBe("Google हिन्दी");
  });

  it("refreshes empty voices by listening for voiceschanged before playback", async () => {
    const { synthesis, setMockVoices } = createMockSynthesis([]);
    const pending = refreshBrowserVoices(synthesis, 200);
    setMockVoices([makeVoice("Google தமிழ்", "ta-IN")]);
    const refreshed = await pending;
    expect(refreshed).toHaveLength(1);
    expect(refreshed[0]?.lang).toBe("ta-IN");
  });
});

describe("OutputPanel speech playback (browser fallback & Tamil checks)", () => {
  const originalSpeechSynthesis = window.speechSynthesis;
  const originalUtterance = window.SpeechSynthesisUtterance;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.spyOn(toast, "error").mockImplementation(() => "");
    vi.spyOn(toast, "success").mockImplementation(() => "");
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      writable: true,
      value: MockUtterance,
    });
    // Default fetch returns 503 SARVAM_UNCONFIGURED so browser fallback tests run cleanly
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: "Sarvam TTS is not configured.", code: "SARVAM_UNCONFIGURED" }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      writable: true,
      value: originalSpeechSynthesis,
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      writable: true,
      value: originalUtterance,
    });
  });

  it("shows Tamil voice diagnostics and plays Tamil with ta-IN locale without breaking male/female preference", async () => {
    const taFemale = makeVoice("Microsoft Pallavi Female", "ta-IN");
    const taMale = makeVoice("Microsoft Valluvar Male", "ta-IN");
    const enVoice = makeVoice("Google UK English Female", "en-GB", { default: true });
    const { synthesis, spoken } = createMockSynthesis([enVoice, taFemale, taMale]);

    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      writable: true,
      value: synthesis,
    });

    renderOutput(formWith(["ta"], "male"));

    const diagnostics = screen.getByTestId("tamil-voice-diagnostics");
    expect(diagnostics).toHaveTextContent("Available Tamil voices (2)");
    expect(diagnostics).toHaveTextContent("Microsoft Pallavi Female");
    expect(diagnostics).toHaveTextContent("Microsoft Valluvar Male");
    expect(diagnostics).toHaveTextContent("ta-IN");

    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    await waitFor(() => expect(spoken).toHaveLength(1));
    expect(spoken[0]?.lang).toBe("ta-IN");
    expect(spoken[0]?.voice?.name).toBe("Microsoft Valluvar Male");

    act(() => {
      spoken[0]?.onstart?.({} as SpeechSynthesisEvent);
    });
    expect(screen.getByText(/Tamil · NOW SPEAKING/)).toBeInTheDocument();
  });

  it("refreshes voices before playback and plays Tamil, Hindi and English in sequence with pause/resume/stop", async () => {
    const taVoice = makeVoice("Google தமிழ்", "ta-IN");
    const hiVoice = makeVoice("Microsoft Hemant", "hi-IN");
    const enVoice = makeVoice("Microsoft Ravi", "en-IN");
    const { synthesis, spoken, setMockVoices } = createMockSynthesis([]);

    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      writable: true,
      value: synthesis,
    });

    renderOutput(formWith(["en", "hi", "ta"], "male"));
    expect(screen.getByTestId("tamil-voice-diagnostics")).toHaveTextContent(
      "Available Tamil voices (0)",
    );

    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    act(() => {
      setMockVoices([taVoice, hiVoice, enVoice]);
    });

    await waitFor(() => expect(spoken).toHaveLength(1));
    expect(spoken[0]?.lang).toBe("ta-IN");
    expect(spoken[0]?.voice?.name).toBe("Google தமிழ்");

    act(() => {
      spoken[0]?.onstart?.({} as SpeechSynthesisEvent);
    });
    expect(screen.getByText(/Tamil · NOW SPEAKING/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(synthesis.pause).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Playback paused")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(synthesis.resume).toHaveBeenCalledTimes(1);

    act(() => {
      spoken[0]?.onend?.({} as SpeechSynthesisEvent);
    });
    expect(spoken).toHaveLength(2);
    expect(spoken[1]?.lang).toBe("hi-IN");
    expect(spoken[1]?.voice?.name).toBe("Microsoft Hemant");

    act(() => {
      spoken[1]?.onstart?.({} as SpeechSynthesisEvent);
    });
    expect(screen.getByText(/Hindi · NOW SPEAKING/)).toBeInTheDocument();

    act(() => {
      spoken[1]?.onend?.({} as SpeechSynthesisEvent);
    });
    expect(spoken).toHaveLength(3);
    expect(spoken[2]?.lang).toBe("en-IN");
    expect(spoken[2]?.voice?.name).toBe("Microsoft Ravi");

    act(() => {
      spoken[2]?.onstart?.({} as SpeechSynthesisEvent);
    });
    expect(screen.getByText(/English · NOW SPEAKING/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(synthesis.cancel).toHaveBeenCalled();
    expect(screen.getByText("Ready to speak")).toBeInTheDocument();
  });

  it("shows exact unavailable message without falling back to English when Tamil voice is missing", async () => {
    const enDefault = makeVoice("Google US English", "en-US", { default: true });
    const { synthesis, spoken } = createMockSynthesis([enDefault]);

    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      writable: true,
      value: synthesis,
    });

    renderOutput(formWith(["ta"]));

    expect(screen.getByTestId("tamil-voice-diagnostics")).toHaveTextContent(
      TAMIL_UNAVAILABLE_MESSAGE,
    );

    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    await waitFor(() =>
      expect(screen.getByTestId("speech-error")).toHaveTextContent(TAMIL_UNAVAILABLE_MESSAGE),
    );
    expect(toast.error).toHaveBeenCalledWith(TAMIL_UNAVAILABLE_MESSAGE);
    expect(spoken).toHaveLength(0);
    expect(screen.getByText("Ready to speak")).toBeInTheDocument();
  });

  it("skips unavailable Tamil voice while still speaking Hindi then English and highlighting exact cards", async () => {
    const enVoice = makeVoice("Microsoft Heera", "en-IN");
    const hiVoice = makeVoice("Microsoft Lekha", "hi-IN");
    const { synthesis, spoken } = createMockSynthesis([enVoice, hiVoice]);

    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      writable: true,
      value: synthesis,
    });

    renderOutput(formWith(["ta", "en", "hi"], "female"));

    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    await waitFor(() => expect(spoken).toHaveLength(1));
    expect(screen.getByTestId("speech-error")).toHaveTextContent(TAMIL_UNAVAILABLE_MESSAGE);
    expect(spoken[0]?.lang).toBe("hi-IN");
    expect(spoken[0]?.voice?.name).toBe("Microsoft Lekha");

    act(() => {
      spoken[0]?.onstart?.({} as SpeechSynthesisEvent);
    });
    expect(screen.getByText(/Hindi · NOW SPEAKING/)).toBeInTheDocument();
    expect(screen.queryByText(/Tamil · NOW SPEAKING/)).not.toBeInTheDocument();

    act(() => {
      spoken[0]?.onend?.({} as SpeechSynthesisEvent);
    });
    expect(spoken).toHaveLength(2);
    expect(spoken[1]?.lang).toBe("en-IN");
    expect(spoken[1]?.voice?.name).toBe("Microsoft Heera");

    act(() => {
      spoken[1]?.onstart?.({} as SpeechSynthesisEvent);
    });
    expect(screen.getByText(/English · NOW SPEAKING/)).toBeInTheDocument();
  });

  it("surfaces actual speech synthesis errors and resets active playback state", async () => {
    const taVoice = makeVoice("Google தமிழ்", "ta-IN");
    const { synthesis, spoken } = createMockSynthesis([taVoice]);

    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      writable: true,
      value: synthesis,
    });

    renderOutput(formWith(["ta"]));
    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    await waitFor(() => expect(spoken).toHaveLength(1));

    act(() => {
      spoken[0]?.onerror?.({ error: "synthesis-failed" } as SpeechSynthesisErrorEvent);
    });

    expect(screen.getByTestId("speech-error")).toHaveTextContent("synthesis-failed");
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("synthesis-failed"));
    expect(screen.queryByText(/NOW SPEAKING/)).not.toBeInTheDocument();
    expect(screen.getByText("Ready to speak")).toBeInTheDocument();
  });
});

describe("Sarvam + Web Audio PA & ambience synchronization", () => {
  const originalAudioContext = window.AudioContext;
  const originalSpeechSynthesis = window.speechSynthesis;
  const originalUtterance = window.SpeechSynthesisUtterance;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.spyOn(toast, "error").mockImplementation(() => "");
    vi.spyOn(toast, "success").mockImplementation(() => "");
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      writable: true,
      value: MockUtterance,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: originalAudioContext,
    });
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      writable: true,
      value: originalSpeechSynthesis,
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      writable: true,
      value: originalUtterance,
    });
  });

  it("plays Sarvam audio through Web Audio PA chain + ambience, syncs pause/resume, live volume, and stops ambience on completion", async () => {
    const mockAudio = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: mockAudio.Ctor,
    });

    const fetchedRequests: Array<{ languageCode: string; model?: string; speaker?: string }> = [];
    globalThis.fetch = vi.fn(async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        languageCode: string;
        model?: string;
        speaker?: string;
      };
      fetchedRequests.push(payload);
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: {
          "Content-Type": "audio/wav",
          "X-TTS-Provider": payload.model ?? "bulbul:v3",
          "X-TTS-Speaker": payload.speaker ?? "simran",
        },
      });
    }) as unknown as typeof fetch;

    render(
      <RailKuralProvider>
        <TestController initialForm={formWith(["ta", "en"], "female")} />
      </RailKuralProvider>,
    );

    // Ambience has NOT started before Play
    expect(mockAudio.sources).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    // Wait for 3 ambience loop sources (crowd, train, hiss) + 1st voice source
    await waitFor(() => expect(mockAudio.sources.length).toBeGreaterThanOrEqual(4));

    expect(fetchedRequests).toEqual([
      expect.objectContaining({ languageCode: "ta-IN", model: "bulbul:v3", speaker: "simran" }),
    ]);
    expect(screen.getByTestId("voice-engine-mode")).toHaveTextContent("Sarvam Bulbul v3");
    expect(screen.getByText(/Tamil · NOW SPEAKING/)).toBeInTheDocument();

    // Verify PA DSP chain nodes created (filters, compressor, convolver, waveshaper, delay)
    expect(mockAudio.filterNodes.length).toBeGreaterThanOrEqual(3);
    expect(mockAudio.compressors.length).toBeGreaterThanOrEqual(1);
    expect(mockAudio.convolvers.length).toBeGreaterThanOrEqual(1);
    expect(mockAudio.waveShapers.length).toBeGreaterThanOrEqual(1);
    expect(mockAudio.delays.length).toBeGreaterThanOrEqual(1);

    // Live volume update while playing adjusts masterGain immediately
    fireEvent.click(screen.getByRole("button", { name: "Set Volume 35" }));
    expect(mockAudio.gainNodes[0]?.gain.value).toBeCloseTo(0.35, 2);

    // Pause suspends AudioContext (pausing voice + ambience together)
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(mockAudio.ctx.suspend).toHaveBeenCalledTimes(1));
    expect(screen.getByText("Playback paused")).toBeInTheDocument();

    // Resume resumes AudioContext
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(mockAudio.ctx.resume).toHaveBeenCalled());

    // Finish Tamil section -> advances to English section reusing ambience
    const firstVoiceSource = mockAudio.sources[3];
    act(() => {
      firstVoiceSource?.onended?.();
    });

    await waitFor(() =>
      expect(fetchedRequests.map((r) => r.languageCode)).toEqual(["ta-IN", "en-IN"]),
    );
    await waitFor(() => expect(screen.getByText(/English · NOW SPEAKING/)).toBeInTheDocument());

    // Finish English section -> ambience stops when announcement finishes
    const secondVoiceSource = mockAudio.sources[4];
    act(() => {
      secondVoiceSource?.onended?.();
    });

    await waitFor(() => expect(screen.getByText("Ready to speak")).toBeInTheDocument());
    expect(mockAudio.sources[0]?.stop).toHaveBeenCalled();
    expect(mockAudio.sources[1]?.stop).toHaveBeenCalled();
    expect(mockAudio.sources[2]?.stop).toHaveBeenCalled();
  });

  it("falls back automatically to browser SpeechSynthesis + Web Audio ambience when /api/tts returns 503", async () => {
    const mockAudio = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: mockAudio.Ctor,
    });

    const enVoice = makeVoice("Microsoft Ravi", "en-IN");
    const { synthesis, spoken } = createMockSynthesis([enVoice]);
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      writable: true,
      value: synthesis,
    });

    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: "SARVAM_API_KEY missing", code: "SARVAM_UNCONFIGURED" }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    renderOutput(formWith(["en"], "male"));
    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    await waitFor(() => expect(spoken).toHaveLength(1));
    expect(screen.getByTestId("voice-engine-mode")).toHaveTextContent(
      "Browser SpeechSynthesis fallback",
    );

    act(() => {
      spoken[0]?.onstart?.({} as SpeechSynthesisEvent);
    });
    // Ambience starts in sync with SpeechSynthesis playback
    await waitFor(() => expect(mockAudio.sources.length).toBeGreaterThanOrEqual(3));

    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(synthesis.cancel).toHaveBeenCalled();
    expect(mockAudio.sources[0]?.stop).toHaveBeenCalled();
  });

  it("aborts in-flight Sarvam request and stops audio immediately when languages change", async () => {
    const mockAudio = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: mockAudio.Ctor,
    });

    let capturedSignal: AbortSignal | undefined;
    globalThis.fetch = vi.fn((_url, init) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    }) as unknown as typeof fetch;

    render(
      <RailKuralProvider>
        <TestController initialForm={formWith(["ta", "en"], "female")} />
      </RailKuralProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    await waitFor(() => expect(capturedSignal).toBeDefined());
    expect(capturedSignal?.aborted).toBe(false);

    // Changing language mid-request must abort pending synthesis and return to idle
    fireEvent.click(screen.getByRole("button", { name: "Switch To English Only" }));

    expect(capturedSignal?.aborted).toBe(true);
    expect(screen.getByText("Details changed")).toBeInTheDocument();
  });

  it("configures target ambience RMS levels, cascaded PA filters, and stable slapback feedback", async () => {
    const mockAudio = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: mockAudio.Ctor,
    });

    globalThis.fetch = vi.fn(async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as { model?: string; speaker?: string };
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: {
          "Content-Type": "audio/wav",
          "X-TTS-Provider": payload.model ?? "bulbul:v3",
          "X-TTS-Speaker": payload.speaker ?? "simran",
        },
      });
    }) as unknown as typeof fetch;

    renderOutput(formWith(["en"], "female"));
    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    await waitFor(() => expect(mockAudio.sources.length).toBeGreaterThanOrEqual(4));

    const computeRms = (buf: AudioBuffer | null) => {
      if (!buf) return 0;
      const ch = buf.getChannelData(0);
      let sumSq = 0;
      for (let i = 0; i < ch.length; i++) {
        sumSq += (ch[i] ?? 0) * (ch[i] ?? 0);
      }
      return Math.sqrt(sumSq / ch.length);
    };

    // Crowd (~0.27 RMS), distant train (~0.26 RMS), and PA hiss (~0.22 RMS)
    expect(computeRms(mockAudio.sources[0]?.buffer ?? null)).toBeCloseTo(0.27, 2);
    expect(computeRms(mockAudio.sources[1]?.buffer ?? null)).toBeCloseTo(0.26, 2);
    expect(computeRms(mockAudio.sources[2]?.buffer ?? null)).toBeCloseTo(0.22, 2);

    // Cascaded HP (2x 440 Hz), box cut (380 Hz -2.5 dB), presence (1650 Hz +7.5 dB Q 1.5), LP (2x 2750 Hz)
    const highpasses = mockAudio.filterNodes.filter(
      (f) => f.type === "highpass" && f.frequency.value === 440,
    );
    const lowpasses = mockAudio.filterNodes.filter(
      (f) => f.type === "lowpass" && f.frequency.value === 2750,
    );
    const boxCut = mockAudio.filterNodes.find(
      (f) => f.type === "peaking" && f.frequency.value === 380,
    );
    const presence = mockAudio.filterNodes.find(
      (f) => f.type === "peaking" && f.frequency.value === 1650,
    );
    expect(highpasses).toHaveLength(2);
    expect(lowpasses).toHaveLength(2);
    expect(boxCut?.gain.value).toBe(-2.5);
    expect(presence?.gain.value).toBe(7.5);
    expect(presence?.Q.value).toBe(1.5);

    // Ambience filters & gains (crowd 750 Hz / 0.55, train 420 Hz / 0.55, hiss 2600 Hz / 0.20, bus 0.26)
    const crowdFilter = mockAudio.filterNodes.find(
      (f) => f.type === "bandpass" && f.frequency.value === 750,
    );
    const trainFilter = mockAudio.filterNodes.find(
      (f) => f.type === "lowpass" && f.frequency.value === 420,
    );
    const hissFilter = mockAudio.filterNodes.find(
      (f) => f.type === "bandpass" && f.frequency.value === 2600,
    );
    expect(crowdFilter?.Q.value).toBe(0.65);
    expect(trainFilter).toBeDefined();
    expect(hissFilter?.Q.value).toBe(0.65);

    const gainValues = mockAudio.gainNodes.map((g) => g.gain.value);
    expect(gainValues).toContain(0.26);
    expect(gainValues).toContain(0.55);
    expect(gainValues).toContain(0.2);

    // 135 ms slapback with stable feedback (< 0.25)
    const delayNode = mockAudio.delays[0] as { delayTime: { value: number } };
    expect(delayNode.delayTime.value).toBeCloseTo(0.135, 3);
    const slapFeedback = mockAudio.gainNodes.find((g) => Math.abs(g.gain.value - 0.18) < 1e-4);
    expect(slapFeedback).toBeDefined();
    expect(slapFeedback!.gain.value).toBeLessThan(0.25);
  });

  it("logs diagnostics and falls back to browser speech when AudioContext resume fails", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const mockAudio = createMockAudioContext();
    await mockAudio.ctx.suspend();
    mockAudio.ctx.resume = vi.fn(async () => {
      throw new Error("Autoplay blocked");
    });

    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: mockAudio.Ctor,
    });

    const enVoice = makeVoice("Microsoft Ravi", "en-IN");
    const { synthesis, spoken } = createMockSynthesis([enVoice]);
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      writable: true,
      value: synthesis,
    });

    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    renderOutput(formWith(["en"], "male"));
    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    await waitFor(() => expect(spoken).toHaveLength(1));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      "[RailKural Audio] AudioContext resume failed:",
      "Autoplay blocked",
    );
    expect(screen.getByTestId("voice-engine-detail")).toHaveTextContent("Autoplay blocked");
  });

  it("auditions Bulbul v3 female speakers across Tamil, English, and Hindi with identical standardized text", async () => {
    const mockAudio = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: mockAudio.Ctor,
    });

    const sentRequests: Array<{
      text: string;
      languageCode: string;
      voice: string;
      model?: string;
      speaker?: string;
    }> = [];

    globalThis.fetch = vi.fn(async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        text: string;
        languageCode: string;
        voice: string;
        model?: string;
        speaker?: string;
      };
      sentRequests.push(payload);
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: {
          "Content-Type": "audio/wav",
          "X-TTS-Provider": payload.model ?? "bulbul:v3",
          "X-TTS-Speaker": payload.speaker ?? "simran",
        },
      });
    }) as unknown as typeof fetch;

    renderOutput(formWith(["ta", "en", "hi"], "female"));

    // Verify all requested female audition options exist
    expect(screen.getByTestId("audition-ta-kavitha")).toBeInTheDocument();
    expect(screen.getByTestId("audition-ta-simran")).toBeInTheDocument();
    expect(screen.getByTestId("audition-ta-ishita")).toBeInTheDocument();
    expect(screen.getByTestId("audition-ta-roopa")).toBeInTheDocument();
    expect(screen.getByTestId("audition-en-simran")).toBeInTheDocument();
    expect(screen.getByTestId("audition-en-ishita")).toBeInTheDocument();
    expect(screen.getByTestId("audition-en-kavitha")).toBeInTheDocument();
    expect(screen.getByTestId("audition-hi-simran")).toBeInTheDocument();
    expect(screen.getByTestId("audition-hi-kavitha")).toBeInTheDocument();
    expect(screen.getByTestId("audition-hi-roopa")).toBeInTheDocument();

    // Select Kavitha (Tamil), Ishita (English), Roopa (Hindi)
    fireEvent.click(screen.getByTestId("audition-ta-kavitha"));
    fireEvent.click(screen.getByTestId("audition-en-ishita"));
    fireEvent.click(screen.getByTestId("audition-hi-roopa"));

    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    await waitFor(() => expect(sentRequests).toHaveLength(1));
    expect(sentRequests[0]?.languageCode).toBe("ta-IN");
    expect(sentRequests[0]?.model).toBe("bulbul:v3");
    expect(sentRequests[0]?.speaker).toBe("kavitha");
    expect(screen.getByTestId("voice-engine-mode")).toHaveTextContent("Sarvam Bulbul v3");
    expect(screen.getByTestId("voice-engine-detail")).toHaveTextContent("pace 0.90 · temp 0.40");

    // Finish Tamil -> verify Hindi uses Roopa on Bulbul v3
    await waitFor(() => expect(mockAudio.sources.length).toBeGreaterThanOrEqual(4));
    act(() => {
      mockAudio.sources[3]?.onended?.();
    });
    await waitFor(() => expect(sentRequests).toHaveLength(2));
    expect(sentRequests[1]?.languageCode).toBe("hi-IN");
    expect(sentRequests[1]?.model).toBe("bulbul:v3");
    expect(sentRequests[1]?.speaker).toBe("roopa");

    // Finish Hindi -> verify English uses Ishita on Bulbul v3
    await waitFor(() => expect(mockAudio.sources.length).toBeGreaterThanOrEqual(5));
    act(() => {
      mockAudio.sources[4]?.onended?.();
    });
    await waitFor(() => expect(sentRequests).toHaveLength(3));
    expect(sentRequests[2]?.languageCode).toBe("en-IN");
    expect(sentRequests[2]?.model).toBe("bulbul:v3");
    expect(sentRequests[2]?.speaker).toBe("ishita");

    // Switch Tamil to Simran and replay -> uses exact same Tamil text
    await waitFor(() => expect(mockAudio.sources.length).toBeGreaterThanOrEqual(6));
    act(() => {
      mockAudio.sources[5]?.onended?.();
    });
    await waitFor(() => expect(screen.getByText("Ready to speak")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("audition-ta-simran"));
    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    await waitFor(() => expect(sentRequests).toHaveLength(4));
    expect(sentRequests[3]?.speaker).toBe("simran");
    expect(sentRequests[3]?.text).toBe(sentRequests[0]?.text);
  });

  it("preserves male voice mode and surfaces UNSUPPORTED_SPEAKER errors clearly", async () => {
    const mockAudio = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: mockAudio.Ctor,
    });

    // 1. Male voice hides female audition selectors and preserves male voice config
    const { unmount } = renderOutput(formWith(["ta"], "male"));
    expect(screen.getByTestId("female-voice-audition")).toHaveTextContent(
      "Male voice is active — existing Sarvam male configuration is preserved",
    );
    expect(screen.queryByTestId("audition-ta-kavitha")).not.toBeInTheDocument();
    unmount();

    // 2. Unsupported speaker error stops cleanly and surfaces the error message
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          error: 'Speaker "invalid" is not supported for model "bulbul:v3".',
          code: "UNSUPPORTED_SPEAKER",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    renderOutput(formWith(["ta"], "female"));
    fireEvent.click(screen.getByTestId("audition-ta-kavitha"));
    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    await waitFor(() =>
      expect(screen.getByTestId("speech-error")).toHaveTextContent("not supported"),
    );
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("not supported"));
    expect(screen.getByText("Ready to speak")).toBeInTheDocument();
  });

  it("selects Simran (Bulbul v3) automatically as default female voice across Tamil, English, and Hindi", async () => {
    const requests: Array<{
      languageCode: string;
      voice: string;
      model?: string;
      speaker?: string;
    }> = [];
    globalThis.fetch = vi.fn(async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        languageCode: string;
        voice: string;
        model?: string;
        speaker?: string;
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
    }) as unknown as typeof fetch;

    for (const [lang, expectedCode] of [
      ["ta", "ta-IN"],
      ["en", "en-IN"],
      ["hi", "hi-IN"],
    ] as const) {
      const mockAudio = createMockAudioContext();
      Object.defineProperty(window, "AudioContext", {
        configurable: true,
        writable: true,
        value: mockAudio.Ctor,
      });

      const { unmount } = renderOutput(formWith([lang], "female"));

      expect(screen.getByTestId("female-voice-audition")).toHaveTextContent(
        "SIMRAN – DEFAULT FEMALE VOICE",
      );
      expect(screen.getByTestId(`audition-${lang}-simran`)).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByTestId("active-speaker-diagnostics")).toHaveTextContent(
        `${expectedCode}: simran (bulbul:v3)`,
      );

      fireEvent.click(screen.getByRole("button", { name: "Play" }));

      await waitFor(() =>
        expect(requests).toContainEqual(
          expect.objectContaining({
            languageCode: expectedCode,
            voice: "female",
            model: "bulbul:v3",
            speaker: "simran",
          }),
        ),
      );
      expect(screen.getByTestId("voice-engine-detail")).toHaveTextContent(
        `Sarvam Bulbul v3 · ${expectedCode} · speaker: simran · pace 0.90 · temp 0.40`,
      );
      unmount();
    }
  });

  it("allows switching to Default (v4) alternative and cancels playback cleanly without overlap when switching voices", async () => {
    const mockAudio = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: mockAudio.Ctor,
    });

    const requests: Array<{ languageCode: string; model?: string; speaker?: string }> = [];
    globalThis.fetch = vi.fn(async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        languageCode: string;
        model?: string;
        speaker?: string;
      };
      requests.push(payload);
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: {
          "Content-Type": "audio/wav",
          "X-TTS-Provider": payload.model ?? "bulbul:v3",
          "X-TTS-Speaker":
            payload.model === "bulbul:v4-flash"
              ? "simran_en_customer"
              : (payload.speaker ?? "simran"),
        },
      });
    }) as unknown as typeof fetch;

    renderOutput(formWith(["ta", "en"], "female"));

    // Start playing Simran (default)
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    await waitFor(() => expect(mockAudio.sources.length).toBeGreaterThanOrEqual(4));
    expect(requests[0]).toEqual(
      expect.objectContaining({ languageCode: "ta-IN", model: "bulbul:v3", speaker: "simran" }),
    );

    // Switch Tamil to Default (v4) mid-playback -> stops active audio cleanly without overlap
    fireEvent.click(screen.getByTestId("audition-ta-default"));
    expect(mockAudio.sources[0]?.stop).toHaveBeenCalled();
    expect(screen.getByText("Ready to speak")).toBeInTheDocument();
    expect(screen.getByTestId("active-speaker-diagnostics")).toHaveTextContent(
      "ta-IN: default (bulbul:v4-flash) · en-IN: simran (bulbul:v3)",
    );

    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1]?.languageCode).toBe("ta-IN");
    expect(requests[1]?.model).toBe("bulbul:v4-flash");
    expect(requests[1]?.speaker).toBeUndefined();
    expect(screen.getByTestId("voice-engine-mode")).toHaveTextContent("Sarvam Bulbul V4 Flash");
  });

  it("displays TAMIL -> HINDI -> ENGLISH sequence and plays Sarvam audio sequentially without overlapping languages", async () => {
    const mockAudio = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: mockAudio.Ctor,
    });

    const requests: Array<{ languageCode: string; model?: string; speaker?: string }> = [];
    globalThis.fetch = vi.fn(async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as {
        languageCode: string;
        model?: string;
        speaker?: string;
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
    }) as unknown as typeof fetch;

    const { unmount } = renderOutput(formWith(["en", "hi", "ta"], "female"));

    expect(screen.getByTestId("language-sequence")).toHaveTextContent("TAMIL → HINDI → ENGLISH");

    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    // 1. Tamil fetched and playing alone (no second request yet)
    await waitFor(() => expect(mockAudio.sources.length).toBeGreaterThanOrEqual(4));
    expect(requests.map((r) => r.languageCode)).toEqual(["ta-IN"]);
    expect(screen.getByText(/Tamil · NOW SPEAKING/)).toBeInTheDocument();
    expect(screen.queryByText(/Hindi · NOW SPEAKING/)).not.toBeInTheDocument();

    // 2. Finish Tamil -> Hindi fetched and playing
    act(() => {
      mockAudio.sources[3]?.onended?.();
    });
    await waitFor(() => expect(requests.map((r) => r.languageCode)).toEqual(["ta-IN", "hi-IN"]));
    await waitFor(() => expect(screen.getByText(/Hindi · NOW SPEAKING/)).toBeInTheDocument());

    // 3. Finish Hindi -> English fetched and playing
    await waitFor(() => expect(mockAudio.sources.length).toBeGreaterThanOrEqual(5));
    act(() => {
      mockAudio.sources[4]?.onended?.();
    });
    await waitFor(() =>
      expect(requests.map((r) => r.languageCode)).toEqual(["ta-IN", "hi-IN", "en-IN"]),
    );
    await waitFor(() => expect(screen.getByText(/English · NOW SPEAKING/)).toBeInTheDocument());

    // 4. Finish English -> playback completes cleanly
    await waitFor(() => expect(mockAudio.sources.length).toBeGreaterThanOrEqual(6));
    act(() => {
      mockAudio.sources[5]?.onended?.();
    });
    await waitFor(() => expect(screen.getByText("Ready to speak")).toBeInTheDocument());
    expect(requests.every((r) => r.model === "bulbul:v3" && r.speaker === "simran")).toBe(true);
    unmount();

    // Partial selection preserves relative order: ["en", "hi"] -> HINDI -> ENGLISH
    const mockPartial = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: mockPartial.Ctor,
    });
    renderOutput(formWith(["en", "hi"], "female"));
    expect(screen.getByTestId("language-sequence")).toHaveTextContent("HINDI → ENGLISH");
  });
});

interface MockIntroInstance {
  src: string;
  preload: string;
  currentTime: number;
  volume: number;
  paused: boolean;
  ended: boolean;
  playCalls: number;
  pauseCalls: number;
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  emit: (type: "ended" | "error" | "playing") => void;
}

function createMockIntroAudio(mode: "ok" | "error" | "reject" = "ok") {
  const instances: MockIntroInstance[] = [];

  const AudioMock = vi.fn(function (src = "") {
    const listeners = new Map<string, Set<() => void>>();
    const inst: MockIntroInstance = {
      src,
      preload: "auto",
      currentTime: 0,
      volume: 1,
      paused: true,
      ended: false,
      playCalls: 0,
      pauseCalls: 0,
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
      play: vi.fn(async () => {
        inst.playCalls += 1;
        if (mode === "reject") {
          throw new Error("Blocked intro playback");
        }
        if (mode === "error") {
          inst.emit("error");
          return;
        }
        inst.paused = false;
        inst.ended = false;
        inst.emit("playing");
      }),
      pause: vi.fn(() => {
        inst.pauseCalls += 1;
        inst.paused = true;
      }),
    };

    const element = Object.assign(inst, {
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

describe("Announcement Intro Sound (TRAN.mp3)", () => {
  const originalAudio = globalThis.Audio;
  const originalAudioContext = window.AudioContext;
  const originalSpeechSynthesis = window.speechSynthesis;
  const originalUtterance = window.SpeechSynthesisUtterance;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.spyOn(toast, "error").mockImplementation(() => "");
    vi.spyOn(toast, "success").mockImplementation(() => "");
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      writable: true,
      value: MockUtterance,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    globalThis.Audio = originalAudio;
    globalThis.fetch = originalFetch;
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: originalAudioContext,
    });
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      writable: true,
      value: originalSpeechSynthesis,
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      writable: true,
      value: originalUtterance,
    });
  });

  function setupSarvamAndAudio(introMode: "ok" | "error" | "reject" = "ok") {
    const mockAudio = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: mockAudio.Ctor,
    });

    const introMock = createMockIntroAudio(introMode);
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

  it("preloads and decodes Tamil TTS during TRAN.mp3, starts immediately on ended without duplicate requests, and replays cleanly", async () => {
    const { mockAudio, introMock, ttsRequests } = setupSarvamAndAudio("ok");

    renderOutput(formWith(["en", "hi", "ta"], "female"));

    const toggle = screen.getByRole("switch", { name: /Announcement Intro Sound/i });
    expect(toggle).toHaveAttribute("aria-checked", "true");

    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    // 1. Ambience starts, TRAN.mp3 plays from 0, and Tamil TTS request + decode complete WHILE intro is playing
    await waitFor(() => expect(introMock.instances).toHaveLength(1));
    await waitFor(() => expect(ttsRequests.map((r) => r.languageCode)).toEqual(["ta-IN"]));
    await waitFor(() => expect(mockAudio.ctx.decodeAudioData).toHaveBeenCalledTimes(1));

    const intro = introMock.instances[0]!;
    expect(intro.src).toBe("/audio/TRAN.mp3");
    expect(intro.currentTime).toBe(0);
    expect(intro.volume).toBeCloseTo(0.8 * 0.62, 2);
    // Voice AudioBufferSourceNode must NOT be created or played until TRAN.mp3 ends
    expect(mockAudio.sources).toHaveLength(3);
    expect(screen.getByText("Playing announcement intro")).toBeInTheDocument();

    // 2. TRAN.mp3 fires ended -> prepared Tamil audio plays IMMEDIATELY with NO second Tamil request
    act(() => {
      intro.emit("ended");
    });

    await waitFor(() => expect(mockAudio.sources.length).toBe(4));
    expect(ttsRequests.map((r) => r.languageCode)).toEqual(["ta-IN"]);
    expect(ttsRequests[0]).toEqual(
      expect.objectContaining({ languageCode: "ta-IN", model: "bulbul:v3", speaker: "simran" }),
    );
    expect(mockAudio.sources[3]?.start).toHaveBeenCalledWith(0);
    await waitFor(() => expect(screen.getByText(/Tamil · NOW SPEAKING/)).toBeInTheDocument());

    // 3. Finish Tamil -> Hindi begins WITHOUT replaying intro
    act(() => {
      mockAudio.sources[3]?.onended?.();
    });
    await waitFor(() => expect(ttsRequests.map((r) => r.languageCode)).toEqual(["ta-IN", "hi-IN"]));
    expect(introMock.instances).toHaveLength(1);

    // 4. Finish Hindi -> English begins WITHOUT replaying intro
    await waitFor(() => expect(mockAudio.sources.length).toBeGreaterThanOrEqual(5));
    act(() => {
      mockAudio.sources[4]?.onended?.();
    });
    await waitFor(() =>
      expect(ttsRequests.map((r) => r.languageCode)).toEqual(["ta-IN", "hi-IN", "en-IN"]),
    );
    expect(introMock.instances).toHaveLength(1);

    // 5. Finish English -> returns cleanly to idle and stops ambience
    await waitFor(() => expect(mockAudio.sources.length).toBeGreaterThanOrEqual(6));
    act(() => {
      mockAudio.sources[5]?.onended?.();
    });
    await waitFor(() => expect(screen.getByText("Ready to speak")).toBeInTheDocument());
    expect(mockAudio.sources[0]?.stop).toHaveBeenCalled();

    // 6. Replay restarts TRAN.mp3 from 0 and prepares fresh Tamil audio while intro plays
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    await waitFor(() => expect(introMock.instances).toHaveLength(2));
    await waitFor(() => expect(ttsRequests).toHaveLength(4));
    expect(introMock.instances[1]?.src).toBe("/audio/TRAN.mp3");
    expect(introMock.instances[1]?.currentTime).toBe(0);
    expect(mockAudio.sources).toHaveLength(9); // 3 fresh ambience sources only; voice waits for replay intro end
  });

  it("starts Tamil voice immediately once delayed preloaded TTS settles after TRAN.mp3 ends, without duplicate calls", async () => {
    const mockAudio = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: mockAudio.Ctor,
    });

    const introMock = createMockIntroAudio("ok");
    globalThis.Audio = introMock.AudioMock as unknown as typeof Audio;

    let resolveSlowTts!: (value: Response) => void;
    const ttsRequests: string[] = [];
    globalThis.fetch = vi.fn((_url, init) => {
      const payload = JSON.parse(String(init?.body)) as { languageCode: string };
      ttsRequests.push(payload.languageCode);
      return new Promise<Response>((resolve) => {
        resolveSlowTts = resolve;
      });
    }) as unknown as typeof fetch;

    renderOutput(formWith(["ta"], "female"));
    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    await waitFor(() => expect(introMock.instances).toHaveLength(1));
    await waitFor(() => expect(ttsRequests).toEqual(["ta-IN"]));

    // Intro finishes BEFORE slow TTS returns -> shows preparing status and does NOT fire a duplicate request
    act(() => {
      introMock.instances[0]?.emit("ended");
    });
    await waitFor(() =>
      expect(screen.getByText("Preparing announcement voice")).toBeInTheDocument(),
    );
    expect(ttsRequests).toEqual(["ta-IN"]);
    expect(mockAudio.sources).toHaveLength(3);

    // Slow TTS finally resolves -> plays immediately without extra delay or extra request
    act(() => {
      resolveSlowTts(
        new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: {
            "Content-Type": "audio/wav",
            "X-TTS-Provider": "bulbul:v3",
            "X-TTS-Speaker": "simran",
          },
        }),
      );
    });

    await waitFor(() => expect(mockAudio.sources.length).toBe(4));
    expect(ttsRequests).toEqual(["ta-IN"]);
    await waitFor(() => expect(screen.getByText(/Tamil · NOW SPEAKING/)).toBeInTheDocument());
  });

  it("starts announcement voice immediately without intro when Announcement Intro Sound is switched OFF", async () => {
    const { mockAudio, introMock, ttsRequests } = setupSarvamAndAudio("ok");

    renderOutput(formWith(["ta", "en"], "female"));

    const toggle = screen.getByRole("switch", { name: /Announcement Intro Sound/i });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "false");

    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    await waitFor(() => expect(ttsRequests.map((r) => r.languageCode)).toEqual(["ta-IN"]));
    await waitFor(() => expect(mockAudio.sources.length).toBeGreaterThanOrEqual(4));
    expect(introMock.instances).toHaveLength(0);
    expect(screen.getByText(/Tamil · NOW SPEAKING/)).toBeInTheDocument();
  });

  it("pauses and resumes during the intro without restarting or un-suspending AudioContext, and Stop aborts pending TTS + intro", async () => {
    const mockAudio = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: mockAudio.Ctor,
    });

    const introMock = createMockIntroAudio("ok");
    globalThis.Audio = introMock.AudioMock as unknown as typeof Audio;

    let capturedSignal: AbortSignal | undefined;
    const ttsRequests: string[] = [];
    globalThis.fetch = vi.fn(async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as { languageCode: string };
      ttsRequests.push(payload.languageCode);
      capturedSignal = init?.signal ?? undefined;
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: {
          "Content-Type": "audio/wav",
          "X-TTS-Provider": "bulbul:v3",
          "X-TTS-Speaker": "simran",
        },
      });
    }) as unknown as typeof fetch;

    renderOutput(formWith(["ta", "en"], "female"));

    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    await waitFor(() => expect(introMock.instances).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Pause" })).toBeEnabled());

    const intro = introMock.instances[0]!;
    intro.currentTime = 0.95;

    // Pause during intro: suspends AudioContext cleanly and preserves paused timestamp
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(mockAudio.ctx.suspend).toHaveBeenCalledTimes(1));
    expect(intro.pause).toHaveBeenCalledTimes(1);
    expect(intro.currentTime).toBeCloseTo(0.95, 2);
    expect(screen.getByText("Playback paused")).toBeInTheDocument();
    // Preloaded decodeAudio must NOT un-suspend a paused AudioContext
    expect(mockAudio.ctx.state).toBe("suspended");

    // Resume continues from paused position without restarting intro or creating a second Audio instance
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(mockAudio.ctx.resume).toHaveBeenCalled());
    expect(intro.play).toHaveBeenCalledTimes(2);
    expect(intro.currentTime).toBeCloseTo(0.95, 2);
    expect(introMock.instances).toHaveLength(1);

    // Stop while intro is playing stops intro + ambience, aborts session signal, and never plays Tamil voice
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(intro.pause).toHaveBeenCalledTimes(2);
    expect(intro.currentTime).toBe(0);
    expect(capturedSignal?.aborted).toBe(true);
    expect(mockAudio.sources).toHaveLength(3);
    expect(mockAudio.sources[0]?.stop).toHaveBeenCalled();
    expect(screen.getByText("Ready to speak")).toBeInTheDocument();
    expect(ttsRequests).toEqual(["ta-IN"]);
  });

  it("prevents duplicate intro and duplicate TTS requests on rapid Play clicks and stops cleanly on language change", async () => {
    const { introMock, ttsRequests } = setupSarvamAndAudio("ok");

    render(
      <RailKuralProvider>
        <TestController initialForm={formWith(["ta", "en"], "female")} />
      </RailKuralProvider>,
    );

    const playBtn = screen.getByRole("button", { name: "Play" });
    fireEvent.click(playBtn);
    fireEvent.click(playBtn);
    fireEvent.click(playBtn);

    await waitFor(() => expect(introMock.instances).toHaveLength(1));
    await waitFor(() => expect(ttsRequests).toHaveLength(1));
    expect(introMock.instances[0]?.playCalls).toBe(1);

    // Switching language while playing stops gracefully without triggering a new intro
    fireEvent.click(screen.getByRole("button", { name: "Switch To English Only" }));
    expect(introMock.instances).toHaveLength(1);
    expect(introMock.instances[0]?.pause).toHaveBeenCalled();
    expect(screen.getByText("Details changed")).toBeInTheDocument();
  });

  it("continues into announcement gracefully if TRAN.mp3 fails to load", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { mockAudio, introMock, ttsRequests } = setupSarvamAndAudio("error");

    renderOutput(formWith(["ta"], "female"));

    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    await waitFor(() => expect(introMock.instances).toHaveLength(1));
    await waitFor(() => expect(ttsRequests.map((r) => r.languageCode)).toEqual(["ta-IN"]));
    await waitFor(() => expect(mockAudio.sources.length).toBeGreaterThanOrEqual(4));
    expect(screen.getByText(/Tamil · NOW SPEAKING/)).toBeInTheDocument();
    expect(warnSpy).toHaveBeenCalledWith(
      "[RailKural Audio] Intro sound could not be loaded; continuing announcement.",
    );
  });
});
