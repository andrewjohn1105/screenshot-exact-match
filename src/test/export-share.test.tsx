import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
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
import { SharedPresetBanner } from "@/components/railkural/SharedPresetBanner";
import { generateAnnouncement } from "@/lib/railkural/announcements";
import {
  buildTextFilename,
  buildWavFilename,
  createTextExportBlob,
  encodeWavPcm16,
  exportAnnouncementWav,
  formatAnnouncementTextExport,
  preventAudioClipping,
  trimExcessiveSilence,
} from "@/lib/railkural/export";
import { DEFAULT_FORM } from "@/lib/railkural/sample-data";
import {
  MAX_SHARE_PARAM_LENGTH,
  SHARE_QUERY_PARAM,
  buildSharePresetUrl,
  encodeSharePreset,
  parseSharePresetParam,
} from "@/lib/railkural/share";
import { STORAGE_KEYS } from "@/lib/railkural/storage";
import { __resetSarvamAvailabilityForTests } from "@/lib/railkural/speech-engine";
import { RailKuralProvider, useRailKural } from "@/lib/railkural/store";
import type { AnnouncementForm, HistoryEntry } from "@/lib/railkural/types";
import { PreferencesPage } from "@/routes/preferences";
import { TemplatesPage } from "@/routes/templates";

function makeAudioParam(initial = 0) {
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

function makeFakeAudioBuffer(
  sampleRate: number,
  lengthFrames: number,
  amplitude = 0.25,
): AudioBuffer {
  const left = new Float32Array(lengthFrames);
  const right = new Float32Array(lengthFrames);
  for (let i = 0; i < lengthFrames; i++) {
    const val = Math.sin((i / sampleRate) * 440 * Math.PI * 2) * amplitude;
    left[i] = val;
    right[i] = val;
  }
  return {
    sampleRate,
    length: lengthFrames,
    duration: lengthFrames / sampleRate,
    numberOfChannels: 2,
    getChannelData: (ch: number) => (ch === 0 ? left : right),
    copyFromChannel: vi.fn(),
    copyToChannel: vi.fn(),
  } as unknown as AudioBuffer;
}

interface ScheduledSourceRecord {
  buffer: AudioBuffer | null;
  startTime: number;
  loop: boolean;
  connectedTargets: unknown[];
}

function createMockOfflineContextTracker() {
  const renderCalls: Array<{
    channels: number;
    length: number;
    sampleRate: number;
    scheduledSources: ScheduledSourceRecord[];
    convolverConnected: boolean;
    waveShaperConnected: boolean;
    ambienceGainTargets: number[];
  }> = [];

  class MockOfflineAudioContext {
    sampleRate: number;
    length: number;
    numberOfChannels: number;
    destination = { connect: vi.fn(), disconnect: vi.fn() };
    private scheduledSources: ScheduledSourceRecord[] = [];
    private convolverConnected = false;
    private waveShaperConnected = false;
    private ambienceGainTargets: number[] = [];

    constructor(channels: number, length: number, sampleRate: number) {
      this.numberOfChannels = channels;
      this.length = length;
      this.sampleRate = sampleRate;
    }

    createGain() {
      const param = makeAudioParam(1);
      const gainObj = {
        gain: {
          ...param,
          linearRampToValueAtTime: vi.fn((next: number) => {
            param.value = next;
            if (next > 0 && next < 0.2) {
              this.ambienceGainTargets.push(next);
            }
          }),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      return gainObj;
    }

    createBiquadFilter() {
      return {
        type: "highpass",
        frequency: makeAudioParam(300),
        Q: makeAudioParam(1),
        gain: makeAudioParam(0),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }

    createDynamicsCompressor() {
      return {
        threshold: makeAudioParam(-18),
        knee: makeAudioParam(12),
        ratio: makeAudioParam(3),
        attack: makeAudioParam(0.01),
        release: makeAudioParam(0.18),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }

    createWaveShaper() {
      this.waveShaperConnected = true;
      return {
        curve: null,
        oversample: "none",
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }

    createConvolver() {
      this.convolverConnected = true;
      return {
        buffer: null,
        normalize: true,
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }

    createDelay() {
      return {
        delayTime: makeAudioParam(0.1),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }

    createBuffer(channels: number, length: number, sampleRate: number) {
      return makeFakeAudioBuffer(sampleRate, length, 0);
    }

    createOscillator() {
      return {
        type: "sine",
        frequency: makeAudioParam(60),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
    }

    createBufferSource() {
      const record: ScheduledSourceRecord = {
        buffer: null,
        startTime: 0,
        loop: false,
        connectedTargets: [],
      };
      const node = {
        get buffer() {
          return record.buffer;
        },
        set buffer(buf: AudioBuffer | null) {
          record.buffer = buf;
        },
        get loop() {
          return record.loop;
        },
        set loop(val: boolean) {
          record.loop = val;
        },
        connect: vi.fn((target: unknown) => {
          record.connectedTargets.push(target);
        }),
        disconnect: vi.fn(),
        start: vi.fn((when = 0) => {
          record.startTime = when;
          if (!record.loop && record.buffer && record.buffer.duration >= 0.3) {
            this.scheduledSources.push(record);
          }
        }),
        stop: vi.fn(),
      };
      return node;
    }

    decodeAudioData = vi.fn(async (data: ArrayBuffer) => {
      const view = new Uint8Array(data);
      // Tag amplitude from first byte so tests can distinguish intro vs TTS
      const tagAmp = view[0] === 0xaa ? 0.45 : 0.25;
      const frames = view[0] === 0xaa ? this.sampleRate * 2 : this.sampleRate * 1;
      return makeFakeAudioBuffer(this.sampleRate, frames, tagAmp);
    });

    startRendering = vi.fn(async () => {
      renderCalls.push({
        channels: this.numberOfChannels,
        length: this.length,
        sampleRate: this.sampleRate,
        scheduledSources: this.scheduledSources,
        convolverConnected: this.convolverConnected,
        waveShaperConnected: this.waveShaperConnected,
        ambienceGainTargets: this.ambienceGainTargets,
      });
      return makeFakeAudioBuffer(this.sampleRate, this.length, 0.3);
    });
  }

  return { MockOfflineAudioContext, renderCalls };
}

function createMockLiveAudioContext() {
  let state: AudioContextState = "running";
  const activeSources: Array<{
    buffer: AudioBuffer | null;
    loop: boolean;
    onended: (() => void) | null;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }> = [];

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
    resume: vi.fn(async () => {
      state = "running";
    }),
    suspend: vi.fn(async () => {
      state = "suspended";
    }),
    close: vi.fn(async () => {
      state = "closed";
    }),
    createGain: vi.fn(() => makeNode({ gain: makeAudioParam(1) })),
    createBiquadFilter: vi.fn(() =>
      makeNode({
        type: "highpass",
        frequency: makeAudioParam(300),
        Q: makeAudioParam(1),
        gain: makeAudioParam(0),
      }),
    ),
    createDynamicsCompressor: vi.fn(() =>
      makeNode({
        threshold: makeAudioParam(-18),
        knee: makeAudioParam(12),
        ratio: makeAudioParam(3),
        attack: makeAudioParam(0.01),
        release: makeAudioParam(0.18),
      }),
    ),
    createWaveShaper: vi.fn(() => makeNode({ curve: null, oversample: "none" })),
    createConvolver: vi.fn(() => makeNode({ buffer: null, normalize: true })),
    createDelay: vi.fn(() => makeNode({ delayTime: makeAudioParam(0.1) })),
    createOscillator: vi.fn(() =>
      makeNode({ type: "sine", frequency: makeAudioParam(60), start: vi.fn(), stop: vi.fn() }),
    ),
    createBuffer: vi.fn((_ch: number, len: number, sr: number) => makeFakeAudioBuffer(sr, len, 0)),
    createBufferSource: vi.fn(() => {
      const src = {
        buffer: null as AudioBuffer | null,
        loop: false,
        onended: null as (() => void) | null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      activeSources.push(src);
      return src;
    }),
    decodeAudioData: vi.fn(async () => makeFakeAudioBuffer(44100, 44100, 0.2)),
  };

  return { ctx, activeSources };
}

function makeSampleEntry(overrides: Partial<AnnouncementForm> = {}): HistoryEntry {
  const form: AnnouncementForm = {
    ...DEFAULT_FORM,
    trainNumber: "12634",
    trainName: "Kanyakumari Express",
    type: "arriving",
    platform: 2,
    station: "Chennai Egmore",
    destination: "Kanniyakumari",
    via: "Tambaram, Villupuram, Tiruchirappalli",
    languages: ["ta", "hi", "en"],
    voice: "female",
    playAd: false,
    ...overrides,
  };
  return {
    id: "entry-test-1",
    createdAt: Date.UTC(2026, 11, 14, 10, 30, 0),
    form,
    script: generateAnnouncement(form),
  };
}

function makeMockFetchForTts(options: { sarvamUnconfigured?: boolean; delayMs?: number } = {}) {
  const calls: Array<{ url: string; body?: Record<string, unknown> }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    let parsedBody: Record<string, unknown> | undefined;
    if (typeof init?.body === "string") {
      parsedBody = JSON.parse(init.body) as Record<string, unknown>;
    }
    calls.push({ url, ...(parsedBody ? { body: parsedBody } : {}) });

    if (options.delayMs) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, options.delayMs);
        init?.signal?.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
          },
          { once: true },
        );
      });
    }

    if (url.includes("/audio/TRAN.mp3")) {
      const bytes = new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd]);
      return new Response(bytes.buffer, {
        status: 200,
        headers: { "Content-Type": "audio/mpeg" },
      });
    }

    if (url.includes("/api/tts")) {
      if (options.sarvamUnconfigured) {
        return new Response(
          JSON.stringify({
            error: "SARVAM_API_KEY is not configured on the server.",
            code: "SARVAM_UNCONFIGURED",
          }),
          { status: 503, headers: { "Content-Type": "application/json" } },
        );
      }
      const bytes = new Uint8Array([0x11, 0x22, 0x33, 0x44]);
      return new Response(bytes.buffer, {
        status: 200,
        headers: {
          "Content-Type": "audio/wav",
          "X-RailKural-TTS-Provider":
            parsedBody?.["model"] === "bulbul:v4-flash" ? "bulbul:v4-flash" : "bulbul:v3",
          "X-RailKural-TTS-Speaker": String(parsedBody?.["speaker"] ?? "simran"),
        },
      });
    }

    return new Response("Not found", { status: 404 });
  });

  return { fetchMock, calls };
}

function StoreStateProbe() {
  const { form, templates, favouriteTrains, customTrains, pendingPlayRequest, auditionVoices } =
    useRailKural();
  return (
    <div
      data-testid="store-probe"
      data-train={form.trainNumber}
      data-type={form.type}
      data-delay={form.delayMinutes}
      data-station={form.station}
      data-ad-text={form.customAdText ?? ""}
      data-pending-play={pendingPlayRequest ? "yes" : "no"}
      data-template-count={templates.length}
      data-fav-count={favouriteTrains.length}
      data-custom-count={customTrains.length}
      data-ta-persona={auditionVoices.ta}
    />
  );
}

describe("Phase 6 Step 5 — WAV Export, TXT Export & Shareable Preset URLs", () => {
  beforeEach(() => {
    __resetSarvamAvailabilityForTests();
    window.localStorage.clear();
    window.history.replaceState(null, "", "/");
    mockNavigate.mockClear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    __resetSarvamAvailabilityForTests();
    cleanup();
    vi.unstubAllGlobals();
  });

  it("generates dynamic filenames and encodes valid 44.1 kHz 16-bit PCM WAV headers with clipping protection and silence trimming", () => {
    expect(buildWavFilename("12634", "full")).toBe("RailKural_12634_Full_Announcement.wav");
    expect(buildWavFilename("12634", "ta")).toBe("RailKural_12634_Tamil.wav");
    expect(buildWavFilename("12634", "hi")).toBe("RailKural_12634_Hindi.wav");
    expect(buildWavFilename("12634", "en")).toBe("RailKural_12634_English.wav");
    expect(buildTextFilename("12634")).toBe("RailKural_12634_Scripts.txt");

    // Clipping protection scales peaks > 1.0 safely under 0.96
    const hotLeft = new Float32Array([2.5, -2.5, 0.5]);
    const hotRight = new Float32Array([-1.25, 1.25, -0.5]);
    const safe = preventAudioClipping([hotLeft, hotRight], 0.96);
    expect(Math.max(...Array.from(safe[0] ?? []).map(Math.abs))).toBeCloseTo(0.96, 4);

    // Silence trimming strips long zero lead/tail padding while preserving active audio
    const padded = new Float32Array(44100 * 3);
    for (let i = 44100; i < 44100 + 22050; i++) {
      padded[i] = 0.25;
    }
    const trimmed = trimExcessiveSilence([padded, padded], 44100, {
      leadPadSec: 0.03,
      tailPadSec: 0.1,
    });
    expect(trimmed[0]!.length).toBeLessThan(44100);
    expect(trimmed[0]!.length).toBeGreaterThan(22050);

    // Valid WAV header inspection
    const wav = encodeWavPcm16([hotLeft, hotRight], 44100);
    const view = new DataView(wav);
    const ascii = (offset: number, len: number) =>
      String.fromCharCode(...new Uint8Array(wav, offset, len));

    expect(ascii(0, 4)).toBe("RIFF");
    expect(ascii(8, 4)).toBe("WAVE");
    expect(ascii(12, 4)).toBe("fmt ");
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(2); // Stereo
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint16(34, true)).toBe(16); // 16-bit
    expect(ascii(36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(wav.byteLength - 44);
  });

  it("exports full announcement WAV in exact Intro -> Tamil -> Hindi -> English sequence without overlap and respects intro toggle & PA mode", async () => {
    const entry = makeSampleEntry({ playAd: false, languages: ["en", "ta", "hi"] });
    const { MockOfflineAudioContext, renderCalls } = createMockOfflineContextTracker();
    const { fetchMock, calls } = makeMockFetchForTts();

    const fullWithIntro = await exportAnnouncementWav({
      entry,
      scope: "full",
      introEnabled: true,
      volume: 85,
      ambienceEnabled: true,
      ambienceLevel: 40,
      paEffectsEnabled: true,
      auditionVoices: { ta: "simran", hi: "simran", en: "simran" },
      fetchImpl: fetchMock as unknown as typeof fetch,
      offlineAudioContextCtor: MockOfflineAudioContext as unknown as typeof OfflineAudioContext,
    });

    expect(fullWithIntro.filename).toBe("RailKural_12634_Full_Announcement.wav");
    expect(calls.map((c) => c.url)).toEqual([
      "/audio/TRAN.mp3",
      "/api/tts",
      "/api/tts",
      "/api/tts",
    ]);
    expect(calls[1]?.body?.["languageCode"]).toBe("ta-IN");
    expect(calls[2]?.body?.["languageCode"]).toBe("hi-IN");
    expect(calls[3]?.body?.["languageCode"]).toBe("en-IN");
    expect(calls[1]?.body?.["speaker"]).toBeUndefined();
    expect(calls[1]?.body?.["model"]).toBeUndefined();

    const render1 = renderCalls[0]!;
    expect(render1.convolverConnected).toBe(true);
    expect(render1.waveShaperConnected).toBe(true);
    expect(render1.scheduledSources).toHaveLength(4);
    for (let i = 0; i < render1.scheduledSources.length - 1; i++) {
      const curr = render1.scheduledSources[i]!;
      const next = render1.scheduledSources[i + 1]!;
      expect(next.startTime).toBeGreaterThanOrEqual(curr.startTime + (curr.buffer?.duration ?? 0));
    }

    // Export with intro OFF and Clean Studio mode (paEffectsEnabled = false)
    calls.length = 0;
    const fullNoIntroClean = await exportAnnouncementWav({
      entry,
      scope: "full",
      introEnabled: false,
      volume: 85,
      ambienceEnabled: false,
      ambienceLevel: 0,
      paEffectsEnabled: false,
      auditionVoices: { ta: "simran", hi: "simran", en: "simran" },
      fetchImpl: fetchMock as unknown as typeof fetch,
      offlineAudioContextCtor: MockOfflineAudioContext as unknown as typeof OfflineAudioContext,
    });

    expect(fullNoIntroClean.filename).toBe("RailKural_12634_Full_Announcement.wav");
    expect(calls.some((c) => c.url.includes("TRAN.mp3"))).toBe(false);
    expect(renderCalls[1]!.scheduledSources).toHaveLength(3);
    expect(renderCalls[1]!.scheduledSources[0]!.startTime).toBe(0);
    expect(renderCalls[1]!.ambienceGainTargets).toHaveLength(0);
  });

  it("exports individual Tamil, Hindi, and English WAV files separately without intro chime", async () => {
    const entry = makeSampleEntry();
    const { MockOfflineAudioContext, renderCalls } = createMockOfflineContextTracker();
    const { fetchMock, calls } = makeMockFetchForTts();

    const taRes = await exportAnnouncementWav({
      entry,
      scope: "ta",
      introEnabled: true,
      volume: 80,
      ambienceEnabled: false,
      ambienceLevel: 0,
      paEffectsEnabled: false,
      auditionVoices: { ta: "kavitha", hi: "simran", en: "simran" },
      fetchImpl: fetchMock as unknown as typeof fetch,
      offlineAudioContextCtor: MockOfflineAudioContext as unknown as typeof OfflineAudioContext,
    });

    expect(taRes.filename).toBe("RailKural_12634_Tamil.wav");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body?.["languageCode"]).toBe("ta-IN");
    expect(calls[0]?.body?.["speaker"]).toBeUndefined();
    expect(calls[0]?.body?.["model"]).toBeUndefined();
    expect(renderCalls[0]?.scheduledSources).toHaveLength(1);

    calls.length = 0;
    const hiRes = await exportAnnouncementWav({
      entry,
      scope: "hi",
      introEnabled: true,
      volume: 80,
      ambienceEnabled: false,
      ambienceLevel: 0,
      paEffectsEnabled: false,
      auditionVoices: { ta: "kavitha", hi: "roopa", en: "simran" },
      fetchImpl: fetchMock as unknown as typeof fetch,
      offlineAudioContextCtor: MockOfflineAudioContext as unknown as typeof OfflineAudioContext,
    });

    expect(hiRes.filename).toBe("RailKural_12634_Hindi.wav");
    expect(calls[0]?.body?.["languageCode"]).toBe("hi-IN");
    expect(calls[0]?.body?.["speaker"]).toBeUndefined();
    expect(calls[0]?.body?.["model"]).toBeUndefined();
  });

  it("reports a clear error on WAV export when Sarvam TTS is unavailable instead of silently falling back to browser SpeechSynthesis", async () => {
    const entry = makeSampleEntry();
    const { MockOfflineAudioContext } = createMockOfflineContextTracker();
    const { fetchMock } = makeMockFetchForTts({ sarvamUnconfigured: true });

    await expect(
      exportAnnouncementWav({
        entry,
        scope: "full",
        introEnabled: false,
        volume: 80,
        ambienceEnabled: false,
        ambienceLevel: 0,
        paEffectsEnabled: true,
        auditionVoices: { ta: "simran", hi: "simran", en: "simran" },
        fetchImpl: fetchMock as unknown as typeof fetch,
        offlineAudioContextCtor: MockOfflineAudioContext as unknown as typeof OfflineAudioContext,
      }),
    ).rejects.toThrow(/Sarvam TTS.*SpeechSynthesis fallback cannot be captured/i);
  });

  it("formats UTF-8 text script exports preserving Tamil, Hindi, and English characters plus full metadata", async () => {
    const arrivingEntry = makeSampleEntry({ type: "arriving", platform: 4 });
    const arrivingText = formatAnnouncementTextExport(arrivingEntry);
    expect(arrivingText).toContain("12634 Kanyakumari Express");
    expect(arrivingText).toContain("Platform: 4");
    expect(arrivingText).toContain("Chennai Egmore -> Kanniyakumari");
    expect(arrivingText).toContain("Via: Tambaram, Villupuram, Tiruchirappalli");
    expect(arrivingText).toContain("பயணிகளின் கனிவான கவனத்திற்கு");
    expect(arrivingText).toContain("यात्रीगण कृपया ध्यान दें");

    const lateEntry = makeSampleEntry({ type: "late", delayMinutes: "40" });
    const lateText = formatAnnouncementTextExport(lateEntry);
    expect(lateText).toContain("40 minutes late");

    const blob = createTextExportBlob(arrivingEntry);
    expect(blob.type).toContain("text/plain");
    const decodedText = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob, "utf-8");
    });
    expect(decodedText).toBe(arrivingText);
  });

  it("builds compact share URLs without private data and strictly rejects malformed, oversized, or prototype-polluting tokens", () => {
    const form: AnnouncementForm = {
      ...DEFAULT_FORM,
      trainNumber: "12635",
      trainName: "Vaigai Superfast Express",
      type: "late",
      delayMinutes: "25",
      platform: 3,
      station: "Chennai Egmore",
      destination: "Madurai Junction",
      via: "Villupuram, Tiruchirappalli",
      languages: ["en", "ta", "hi"],
      voice: "female",
      playAd: true,
      customAdText: "Visit IRCTC catering stall on platform 3.",
    };

    const url = buildSharePresetUrl(form, "https://railkural.example", {
      ta: "kavitha",
      hi: "simran",
      en: "simran",
    });
    const parsedUrl = new URL(url);
    const param = parsedUrl.searchParams.get(SHARE_QUERY_PARAM)!;
    expect(param.length).toBeLessThan(MAX_SHARE_PARAM_LENGTH);
    expect(url).not.toMatch(/API_KEY|SARVAM|history|customTrains|favouriteTrains/i);

    const decoded = parseSharePresetParam(param);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.preset.form.trainNumber).toBe("12635");
      expect(decoded.preset.form.type).toBe("late");
      expect(decoded.preset.form.delayMinutes).toBe("25");
      expect(decoded.preset.form.languages).toEqual(["ta", "hi", "en"]);
      expect(decoded.preset.form.customAdText).toBe("Visit IRCTC catering stall on platform 3.");
      expect(decoded.preset.form.voice).toBe("female");
      expect(decoded.preset.auditionVoices).toBeUndefined();
    }

    expect(parseSharePresetParam("not!valid@base64").ok).toBe(false);
    expect(parseSharePresetParam("a".repeat(MAX_SHARE_PARAM_LENGTH + 5)).ok).toBe(false);

    // Prototype pollution payload
    const pollutedBytes = new TextEncoder().encode(
      '{"ver":1,"__proto__":{"polluted":true},"n":"12635","nm":"Vaigai","t":"arriving","pf":1,"st":"Chennai","ds":"Madurai","l":["ta"],"vc":"female","ad":false}',
    );
    const pollutedToken = btoa(String.fromCharCode(...pollutedBytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    expect(parseSharePresetParam(pollutedToken).ok).toBe(false);

    // Invalid form fields (bad train number)
    const badFormBytes = new TextEncoder().encode(
      JSON.stringify({
        ver: 1,
        n: "12",
        nm: "Test",
        t: "arriving",
        pf: 1,
        st: "A",
        ds: "B",
        l: ["ta"],
        vc: "female",
        ad: false,
      }),
    );
    const badToken = btoa(String.fromCharCode(...badFormBytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    expect(parseSharePresetParam(badToken).ok).toBe(false);

    // All-zero train number rejected in share preset
    const allZeroBytes = new TextEncoder().encode(
      JSON.stringify({
        ver: 1,
        n: "00000",
        nm: "Zero Express",
        t: "arriving",
        pf: 1,
        st: "Chennai Egmore",
        ds: "Madurai",
        l: ["ta"],
        vc: "female",
        ad: false,
      }),
    );
    const allZeroToken = btoa(String.fromCharCode(...allZeroBytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    expect(parseSharePresetParam(allZeroToken).ok).toBe(false);

    // Leading-zero train number round-trips intact through share URL & filenames
    const leadingZeroUrl = buildSharePresetUrl(
      { ...form, trainNumber: "06001" },
      "https://railkural.example",
    );
    const leadingParam = new URL(leadingZeroUrl).searchParams.get(SHARE_QUERY_PARAM)!;
    const decodedLeading = parseSharePresetParam(leadingParam);
    expect(decodedLeading.ok).toBe(true);
    if (decodedLeading.ok) {
      expect(decodedLeading.preset.form.trainNumber).toBe("06001");
    }
    expect(buildWavFilename("06001", "full")).toBe("RailKural_06001_Full_Announcement.wav");
    expect(buildTextFilename("06001")).toBe("RailKural_06001_Scripts.txt");
  });

  it("keeps live playback completely unaffected during WAV export and disables only the active export button", async () => {
    const liveAudio = createMockLiveAudioContext();
    const { MockOfflineAudioContext } = createMockOfflineContextTracker();
    const { fetchMock } = makeMockFetchForTts({ delayMs: 40 });

    vi.stubGlobal("AudioContext", vi.fn(() => liveAudio.ctx) as unknown as typeof AudioContext);
    vi.stubGlobal("OfflineAudioContext", MockOfflineAudioContext);
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "Audio",
      class MockHtmlAudio {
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
        });
        pause = vi.fn(() => {
          this.paused = true;
        });
      },
    );

    const createObjectURL = vi.fn(() => "blob:railkural-test");
    const revokeObjectURL = vi.fn();
    vi.spyOn(URL, "createObjectURL").mockImplementation(createObjectURL);
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(revokeObjectURL);
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const clipboardWrite = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: clipboardWrite },
    });

    render(
      <RailKuralProvider>
        <ControlPanel />
        <OutputPanel />
      </RailKuralProvider>,
    );

    // Generate script first
    fireEvent.click(screen.getByRole("button", { name: /^Generate Announcement$/i }));
    await waitFor(() => {
      expect(screen.getByTestId("script-preview")).toBeTruthy();
    });

    // Start live playback
    fireEvent.click(screen.getByRole("button", { name: /^Play$/i }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /^Pause$/i }).hasAttribute("disabled")).toBe(false);
    });

    // Trigger Tamil WAV export concurrently while live audio plays
    const exportTaBtn = screen.getByTestId("export-wav-ta");
    const exportFullBtn = screen.getByTestId("export-full-wav");
    fireEvent.click(exportTaBtn);

    // Only Tamil WAV export button disables; Full export, Pause, Stop remain enabled!
    expect(exportTaBtn.hasAttribute("disabled")).toBe(true);
    expect(exportFullBtn.hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: /^Pause$/i }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: /^Stop$/i }).hasAttribute("disabled")).toBe(false);

    await waitFor(() => {
      expect(exportTaBtn.hasAttribute("disabled")).toBe(false);
    });
    expect(createObjectURL).toHaveBeenCalledTimes(1);

    // Live playback is still running (Pause enabled, Play disabled)
    expect(screen.getByRole("button", { name: /^Pause$/i }).hasAttribute("disabled")).toBe(false);

    // Text export & Copy Share Link also work cleanly
    fireEvent.click(screen.getByTestId("export-scripts-txt"));
    expect(createObjectURL).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByTestId("copy-share-link"));
    await waitFor(() => {
      expect(clipboardWrite).toHaveBeenCalledTimes(1);
    });
    expect(clipboardWrite.mock.calls[0]?.[0]).toContain(`?${SHARE_QUERY_PARAM}=`);
  });

  it("shows export error cleanly when Sarvam TTS fails in OutputPanel and preserves controls", async () => {
    const { MockOfflineAudioContext } = createMockOfflineContextTracker();
    const { fetchMock } = makeMockFetchForTts({ sarvamUnconfigured: true });
    vi.stubGlobal("OfflineAudioContext", MockOfflineAudioContext);
    vi.stubGlobal("fetch", fetchMock);

    render(
      <RailKuralProvider>
        <ControlPanel />
        <OutputPanel />
      </RailKuralProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Generate Announcement$/i }));
    await waitFor(() => {
      expect(screen.getByTestId("script-preview")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("export-full-wav"));

    const errorAlert = await screen.findByTestId("export-error");
    expect(errorAlert.textContent).toMatch(/Sarvam TTS/i);
    expect(screen.getByTestId("script-preview")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Play$/i }).hasAttribute("disabled")).toBe(false);
  });

  it("supports Copy Share Link on Saved Templates page", async () => {
    const clipboardWrite = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: clipboardWrite },
    });

    render(
      <RailKuralProvider>
        <TemplatesPage />
      </RailKuralProvider>,
    );

    const card = await screen.findByTestId("template-card-demo-vaigai-departing");
    const shareBtn = within(card).getByRole("button", {
      name: /Copy share link for Vaigai Express departure/i,
    });
    fireEvent.click(shareBtn);

    await waitFor(() => {
      expect(clipboardWrite).toHaveBeenCalledTimes(1);
    });
    const sharedUrl = new URL(clipboardWrite.mock.calls[0]?.[0] ?? "");
    const decoded = parseSharePresetParam(sharedUrl.searchParams.get(SHARE_QUERY_PARAM)!);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.preset.form.trainNumber).toBe("12635");
      expect(decoded.preset.form.type).toBe("departing");
    }
  });

  it("previews shared preset URL, handles Cancel cleanly, applies without auto-play or overwriting personal data, and rejects bad links", async () => {
    window.localStorage.setItem(STORAGE_KEYS.favouriteTrains, JSON.stringify(["12634"]));
    window.localStorage.setItem(
      STORAGE_KEYS.customTrains,
      JSON.stringify([
        {
          number: "19999",
          name: "Custom Local",
          origin: "Egmore",
          destination: "Tambaram",
          via: [],
          departs: "08:00",
          arrives: "08:45",
          platform: 1,
          coaches: [],
        },
      ]),
    );

    const sharedForm: AnnouncementForm = {
      ...DEFAULT_FORM,
      trainNumber: "12622",
      trainName: "Tamil Nadu Express",
      type: "late",
      delayMinutes: "50",
      platform: 5,
      station: "New Delhi",
      destination: "MGR Chennai Central",
      via: "Agra, Bhopal, Vijayawada",
      languages: ["ta", "hi", "en"],
      voice: "female",
      playAd: true,
      customAdText: "Sponsored by Rail Heritage Museum.",
    };

    const token = encodeSharePreset(sharedForm, { ta: "kavitha", hi: "simran", en: "simran" });
    window.history.replaceState(null, "", `/?${SHARE_QUERY_PARAM}=${token}`);

    // First test Cancel leaves form unchanged and cleans URL
    const { unmount } = render(
      <RailKuralProvider>
        <SharedPresetBanner />
        <StoreStateProbe />
      </RailKuralProvider>,
    );

    const preview = await screen.findByTestId("shared-preset-preview");
    expect(preview.textContent).toContain("12622 Tamil Nadu Express");
    expect(preview.textContent).toContain("50 min delay");
    expect(preview.textContent).toContain("Sponsored by Rail Heritage Museum.");

    fireEvent.click(screen.getByTestId("dismiss-shared-preset"));
    await waitFor(() => {
      expect(screen.queryByTestId("shared-preset-preview")).toBeNull();
    });
    expect(new URLSearchParams(window.location.search).has(SHARE_QUERY_PARAM)).toBe(false);
    expect(screen.getByTestId("store-probe").getAttribute("data-train")).toBe(
      DEFAULT_FORM.trainNumber,
    );

    unmount();

    // Now test Apply populates console & persona without auto-play or wiping personal data
    window.history.replaceState(null, "", `/?${SHARE_QUERY_PARAM}=${token}`);
    render(
      <RailKuralProvider>
        <SharedPresetBanner />
        <StoreStateProbe />
      </RailKuralProvider>,
    );

    await screen.findByTestId("shared-preset-preview");
    fireEvent.click(screen.getByTestId("apply-shared-preset"));

    await waitFor(() => {
      expect(screen.queryByTestId("shared-preset-preview")).toBeNull();
    });

    const probe = screen.getByTestId("store-probe");
    expect(probe.getAttribute("data-train")).toBe("12622");
    expect(probe.getAttribute("data-type")).toBe("late");
    expect(probe.getAttribute("data-delay")).toBe("50");
    expect(probe.getAttribute("data-station")).toBe("New Delhi");
    expect(probe.getAttribute("data-ad-text")).toBe("Sponsored by Rail Heritage Museum.");
    expect(probe.getAttribute("data-ta-persona")).toBe("simran");
    expect(probe.getAttribute("data-pending-play")).toBe("no");
    expect(probe.getAttribute("data-fav-count")).toBe("1");
    expect(probe.getAttribute("data-custom-count")).toBe("1");
    expect(new URLSearchParams(window.location.search).has(SHARE_QUERY_PARAM)).toBe(false);

    cleanup();

    // Finally verify malformed preset URL renders accessible error banner
    window.history.replaceState(null, "", `/?${SHARE_QUERY_PARAM}=corrupted_token_!@#`);
    render(
      <RailKuralProvider>
        <SharedPresetBanner />
      </RailKuralProvider>,
    );
    const errBanner = await screen.findByTestId("shared-preset-error");
    expect(errBanner.textContent).toMatch(/malformed|corrupted/i);
    fireEvent.click(within(errBanner).getByRole("button", { name: /Dismiss/i }));
    await waitFor(() => {
      expect(screen.queryByTestId("shared-preset-error")).toBeNull();
    });
    expect(new URLSearchParams(window.location.search).has(SHARE_QUERY_PARAM)).toBe(false);
  });

  it("renders and hydrates OutputPanel, SharedPresetBanner, TemplatesPage, and PreferencesPage without SSR hydration mismatch", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const ui = (
      <RailKuralProvider>
        <SharedPresetBanner />
        <OutputPanel />
        <TemplatesPage />
        <PreferencesPage />
      </RailKuralProvider>
    );

    const html = renderToString(ui);
    const container = document.createElement("div");
    container.innerHTML = html;
    document.body.appendChild(container);

    let root: ReturnType<typeof hydrateRoot> | null = null;
    await act(async () => {
      root = hydrateRoot(container, ui);
    });

    await waitFor(() => {
      expect(container.querySelector('[data-testid="export-share-section"]')).toBeTruthy();
    });

    const hydrationWarnings = consoleErrorSpy.mock.calls.filter((call) =>
      call.some((arg) => typeof arg === "string" && /hydrat/i.test(arg)),
    );
    expect(hydrationWarnings).toHaveLength(0);

    await act(async () => {
      root?.unmount();
    });
    container.remove();
  });
});
