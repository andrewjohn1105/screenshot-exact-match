import { act, cleanup, render, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { generateAnnouncement } from "@/lib/railkural/announcements";
import { __resetAudioCacheForTests, getCachedAudio } from "@/lib/railkural/audio-cache";
import {
  createTextExportBlob,
  exportAnnouncementWav,
  formatAnnouncementTextExport,
} from "@/lib/railkural/export";
import {
  INDIAN_STATION_PRONUNCIATIONS,
  lookupStationPronunciation,
  prepareSpeechTextForTts,
  prepareStationForSpeech,
} from "@/lib/railkural/pronunciation";
import { DEFAULT_FORM, localizeName } from "@/lib/railkural/sample-data";
import {
  __clearInFlightTtsRequestsForTests,
  fetchSarvamSpeech,
} from "@/lib/railkural/speech-engine";
import { RailKuralProvider, useRailKural } from "@/lib/railkural/store";
import type { AnnouncementForm, AnnouncementType, HistoryEntry } from "@/lib/railkural/types";

function makeFakeIdb(onReadTransactionComplete?: () => void): IDBFactory {
  const storeMap = new Map<string, unknown>();
  return {
    cmp: (a: unknown, b: unknown) => (a === b ? 0 : String(a) < String(b) ? -1 : 1),
    databases: async () => [],
    deleteDatabase: vi.fn(),
    open: () => {
      const db = {
        objectStoreNames: { contains: () => true },
        close: vi.fn(),
        transaction: () => {
          let hasRead = false;
          const tx = {
            oncomplete: null as (() => void) | null,
            objectStore: () => ({
              indexNames: { contains: () => false },
              openCursor: () => {
                const req = {
                  result: null,
                  onsuccess: null as (() => void) | null,
                  onerror: null,
                };
                queueMicrotask(() => req.onsuccess?.());
                return req;
              },
              get: (k: string) => {
                hasRead = true;
                const req = {
                  result: undefined as unknown,
                  onsuccess: null as (() => void) | null,
                };
                queueMicrotask(() => {
                  req.result = storeMap.get(k);
                  req.onsuccess?.();
                });
                return req;
              },
              put: (v: { key: string }) => {
                const req = { result: v.key, onsuccess: null as (() => void) | null };
                queueMicrotask(() => {
                  storeMap.set(v.key, v);
                  req.onsuccess?.();
                });
                return req;
              },
              delete: (k: string) => {
                const req = { result: undefined, onsuccess: null as (() => void) | null };
                queueMicrotask(() => {
                  storeMap.delete(k);
                  req.onsuccess?.();
                });
                return req;
              },
            }),
          };
          setTimeout(() => {
            tx.oncomplete?.();
            if (hasRead) onReadTransactionComplete?.();
          }, 5);
          return tx as unknown as IDBTransaction;
        },
      };
      const req = {
        result: db,
        onsuccess: null as (() => void) | null,
        onupgradeneeded: null,
        onerror: null,
      };
      queueMicrotask(() => req.onsuccess?.());
      return req as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;
}

function makeFakeWavArrayBuffer(): ArrayBuffer {
  const buffer = new ArrayBuffer(64);
  const view = new DataView(buffer);
  view.setUint32(0, 0x52494646, false); // RIFF
  view.setUint32(4, 56, true);
  view.setUint32(8, 0x57415645, false); // WAVE
  return buffer;
}

function makeFakeAudioResponse(): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers({
      "Content-Type": "audio/wav",
      "X-TTS-Speaker": "simran",
      "X-TTS-Provider": "bulbul:v3",
    }),
    arrayBuffer: async () => makeFakeWavArrayBuffer(),
  } as unknown as Response;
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

describe("Phase 7 Step 6 – Indian Station Pronunciation Engine", () => {
  beforeEach(() => {
    __clearInFlightTtsRequestsForTests();
    __resetAudioCacheForTests();
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    __clearInFlightTtsRequestsForTests();
    __resetAudioCacheForTests();
  });

  it("1. Normalizes Tamil station names and 'நிலையத்தில் இருந்து' inflections cleanly for speech", () => {
    expect(prepareStationForSpeech("Coimbatore", "ta")).toBe("கோயம்புத்தூர்");
    expect(prepareStationForSpeech("Trichy", "ta")).toBe("திருச்சிராப்பள்ளி");
    expect(prepareStationForSpeech("Chennai Central", "ta")).toBe("சென்னை சென்ட்ரல்");
    expect(prepareStationForSpeech("Thiruvananthapuram Central", "ta")).toBe("திருவனந்தபுரம் சென்ட்ரல்");
    expect(prepareStationForSpeech("Vellore Cantt.", "ta")).toBe("வேலூர் கன்டோன்மென்ட்");

    const customForm: AnnouncementForm = {
      ...DEFAULT_FORM,
      trainNumber: "12674",
      trainName: "Cheran Express",
      type: "arriving",
      station: "Coimbatore",
      destination: "Trichy",
      via: "Erode, Karur",
      languages: ["ta"],
    };
    const script = generateAnnouncement(customForm);
    const tamilDisplay = script.sections[0]?.text ?? "";
    expect(tamilDisplay).toContain("Coimbatore");
    expect(tamilDisplay).toContain("Trichy");

    const spokenTa = prepareSpeechTextForTts(tamilDisplay, "ta-IN");
    expect(spokenTa).toContain("கோயம்புத்தூரில் இருந்து");
    expect(spokenTa).toContain("ஈரோடு, கரூர் வழியாக");
    expect(spokenTa).toContain("திருச்சிராப்பள்ளி வரை செல்லும்");
  });

  it("2. Normalizes Hindi station names to natural Devanagari for speech across templates", () => {
    expect(prepareStationForSpeech("Coimbatore", "hi")).toBe("कोयम्बटूर");
    expect(prepareStationForSpeech("Trichy", "hi")).toBe("तिरुच्चिराप्पल्ली");
    expect(prepareStationForSpeech("Agra Cantt", "hi")).toBe("आगरा कैंटोनमेंट");
    expect(prepareStationForSpeech("Mumbai CSMT", "hi")).toBe("छत्रपति शिवाजी महाराज टर्मिनस");

    const form: AnnouncementForm = {
      ...DEFAULT_FORM,
      trainNumber: "12164",
      trainName: "LTT Superfast",
      type: "departing",
      station: "Coimbatore",
      destination: "Mumbai CSMT",
      via: "Pune",
      languages: ["hi"],
    };
    const script = generateAnnouncement(form);
    const hindiDisplay = script.sections[0]?.text ?? "";
    expect(hindiDisplay).toContain("Coimbatore से");
    expect(hindiDisplay).toContain("Mumbai CSMT जाने वाली");

    const spokenHi = prepareSpeechTextForTts(hindiDisplay, "hi-IN");
    expect(spokenHi).toContain("कोयम्बटूर से");
    expect(spokenHi).toContain("पुणे होते हुए");
    expect(spokenHi).toContain("छत्रपति शिवाजी महाराज टर्मिनस जाने वाली");
  });

  it("3. Normalizes English station aliases, abbreviations, and terminals consistently", () => {
    expect(prepareStationForSpeech("Tiruchchirappalli", "en")).toBe("Tiruchirappalli");
    expect(prepareStationForSpeech("Trichy", "en")).toBe("Tiruchirappalli");
    expect(prepareStationForSpeech("Mumbai CSMT", "en")).toBe(
      "Chhatrapati Shivaji Maharaj Terminus",
    );
    expect(prepareStationForSpeech("Agra Cantt", "en")).toBe("Agra Cantonment");
    expect(prepareStationForSpeech("St. Thomas Mount", "en")).toBe("Saint Thomas Mount");
    expect(prepareStationForSpeech("Pt. Deen Dayal Upadhyaya Jn", "en")).toBe(
      "Pandit Deen Dayal Upadhyaya Junction",
    );

    const sentence = prepareSpeechTextForTts(
      "Train from Mumbai CSMT to Agra Cantt via St. Thomas Mount is arriving.",
      "en-IN",
    );
    expect(sentence).toBe(
      "Train from Chhatrapati Shivaji Maharaj Terminus to Agra Cantonment via Saint Thomas Mount is arriving.",
    );
  });

  it("4. Keeps distinct physical terminals strictly separate and never merges similar city stations", () => {
    const distinctPairs: Array<[string, string]> = [
      ["Chennai Central", "Chennai Egmore"],
      ["Chennai Egmore", "Chennai Beach"],
      ["Ernakulam Junction", "Ernakulam Town"],
      ["Mumbai CSMT", "Mumbai Central"],
      ["Mumbai Central", "Lokmanya Tilak Terminus"],
      ["New Delhi", "Hazrat Nizamuddin"],
      ["KSR Bengaluru", "Yesvantpur"],
      ["Secunderabad", "Hyderabad Deccan"],
      ["Kanyakumari", "Nagercoil"],
    ];

    for (const [a, b] of distinctPairs) {
      const entryA = lookupStationPronunciation(a);
      const entryB = lookupStationPronunciation(b);
      expect(entryA).toBeDefined();
      expect(entryB).toBeDefined();
      expect(entryA?.id).not.toBe(entryB?.id);
      expect(prepareStationForSpeech(a, "en")).not.toBe(prepareStationForSpeech(b, "en"));
      expect(prepareStationForSpeech(a, "ta")).not.toBe(prepareStationForSpeech(b, "ta"));
      expect(prepareStationForSpeech(a, "hi")).not.toBe(prepareStationForSpeech(b, "hi"));
    }

    // Bare city aliases must not hijack qualified stations or train names
    expect(prepareStationForSpeech("Bengaluru Cantt", "en")).toBe("Bengaluru Cantonment");
    expect(prepareStationForSpeech("Mangaluru Junction", "en")).toBe("Mangaluru Junction");
    expect(
      prepareSpeechTextForTts(
        "Train 16332, Trivandrum Express, from Bengaluru Cantt to Mangaluru Junction.",
        "en-IN",
      ),
    ).toBe("Train 16332, Trivandrum Express, from Bengaluru Cantonment to Mangaluru Junction.");

    expect(INDIAN_STATION_PRONUNCIATIONS.length).toBeGreaterThanOrEqual(70);
  });

  it("5. Handles ambiguous tokens (St., T., Dr.) contextually while expanding only unambiguous railway suffixes", () => {
    // Unknown stations containing St., T., or Dr. must NOT blindly mutate into Street / Terminus / etc.
    expect(prepareStationForSpeech("St. Xavier Halt", "en")).toBe("St. Xavier Halt");
    expect(prepareStationForSpeech("T. Kallupatti", "en")).toBe("T. Kallupatti");
    expect(prepareStationForSpeech("Dr. Ambedkar Nagar", "en")).toBe("Dr. Ambedkar Nagar");
    expect(prepareStationForSpeech("St. Xavier Halt", "ta")).toBe("St. Xavier Halt");
    expect(prepareStationForSpeech("T. Kallupatti", "hi")).toBe("T. Kallupatti");

    // Known curated exceptions still use exact curated forms
    expect(prepareStationForSpeech("St. Thomas Mount", "en")).toBe("Saint Thomas Mount");
    expect(prepareStationForSpeech("T. Nagar", "ta")).toBe("தி நகர்");

    // Unambiguous railway suffixes expand cleanly in each language
    expect(prepareStationForSpeech("Kovvur Jn", "en")).toBe("Kovvur Junction");
    expect(prepareStationForSpeech("Kovvur Jn", "ta")).toBe("Kovvur ஜங்ஷன்");
    expect(prepareStationForSpeech("Mhow Cantt", "hi")).toBe("Mhow कैंटोनमेंट");
    expect(prepareStationForSpeech("Arni Rd", "en")).toBe("Arni Road");
    expect(prepareStationForSpeech("Pettah Stn", "ta")).toBe("Pettah நிலையம்");
  });

  it("6. Preserves conservative fallback for unknown custom station names across Tamil, Hindi, and English", () => {
    expect(prepareStationForSpeech("Sathankulam", "en")).toBe("Sathankulam");
    expect(prepareStationForSpeech("Sathankulam", "ta")).toBe("Sathankulam");
    expect(prepareStationForSpeech("Sathankulam", "hi")).toBe("Sathankulam");

    const form: AnnouncementForm = {
      ...DEFAULT_FORM,
      station: "Sathankulam",
      destination: "Tiruchendur",
      via: "",
      languages: ["ta", "hi", "en"],
    };
    const script = generateAnnouncement(form);
    expect(prepareSpeechTextForTts(script.sections[0]?.text ?? "", "ta-IN")).toContain(
      "Sathankulam நிலையத்தில் இருந்து",
    );
    expect(prepareSpeechTextForTts(script.sections[1]?.text ?? "", "hi-IN")).toContain(
      "Sathankulam से",
    );
    expect(prepareSpeechTextForTts(script.sections[2]?.text ?? "", "en-IN")).toContain(
      "from Sathankulam to Tiruchendur",
    );
  });

  it("7. Keeps official display text, localizeName, LED labels, and .txt exports untouched while normalizing TTS and Browser Fallback", async () => {
    const customForm: AnnouncementForm = {
      ...DEFAULT_FORM,
      trainNumber: "12679",
      trainName: "Intercity Express",
      station: "Trichy",
      destination: "Coimbatore",
      via: "Agra Cantt",
      languages: ["ta", "hi", "en"],
      voice: "female",
    };

    const generated = generateAnnouncement(customForm);
    // Display scripts & TXT export retain user's original display spellings
    expect(generated.fullText).toContain("Trichy");
    expect(generated.fullText).toContain("Coimbatore");
    expect(generated.fullText).toContain("Agra Cantt");
    expect(localizeName("Trichy", "ta")).toBe("Trichy");

    const displayEntry: HistoryEntry = {
      id: "display-entry-1",
      createdAt: Date.now(),
      form: customForm,
      script: generated,
    };
    const txtContent = formatAnnouncementTextExport(displayEntry);
    const txtBlob = createTextExportBlob(displayEntry);
    expect(txtBlob.size).toBeGreaterThan(20);
    expect(txtContent).toContain("Trichy");
    expect(txtContent).toContain("Coimbatore");

    // 7a. Sarvam TTS receives normalized pronunciation while display text stays intact
    (globalThis as { indexedDB?: IDBFactory }).indexedDB = makeFakeIdb();
    const sentPayloads: Array<{ text: string; languageCode: string }> = [];
    const mockFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      sentPayloads.push(
        JSON.parse(String(init?.body ?? "{}")) as { text: string; languageCode: string },
      );
      return makeFakeAudioResponse();
    }) as unknown as typeof fetch;

    for (const sec of generated.sections) {
      await fetchSarvamSpeech({
        text: sec.text,
        languageCode: sec.id === "ta" ? "ta-IN" : sec.id === "hi" ? "hi-IN" : "en-IN",
        voice: "female",
        model: "bulbul:v3",
        speaker: "simran",
        fetchImpl: mockFetch,
      });
    }

    expect(sentPayloads).toHaveLength(3);
    expect(sentPayloads[0]?.text).toContain("திருச்சிராப்பள்ளியில் இருந்து");
    expect(sentPayloads[0]?.text).toContain("கோயம்புத்தூர் வரை செல்லும்");
    expect(sentPayloads[1]?.text).toContain("तिरुच्चिराप्पल्ली से");
    expect(sentPayloads[1]?.text).toContain("आगरा कैंटोनमेंट होते हुए");
    expect(sentPayloads[2]?.text).toContain(
      "from Tiruchirappalli to Coimbatore via Agra Cantonment",
    );

    // Original script object was never mutated
    expect(generated.fullText).toContain("Trichy");
    expect(generated.fullText).not.toContain("Tiruchirappalli");

    // 7b. Browser SpeechSynthesis fallback inside store.tsx uses the same normalized pronunciation
    const spokenTexts: string[] = [];
    vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
    const mockSynthesis = {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: vi.fn(() => [
        { name: "Google தமிழ்", lang: "ta-IN", default: false, localService: true, voiceURI: "ta" },
        { name: "Google हिन्दी", lang: "hi-IN", default: false, localService: true, voiceURI: "hi" },
        {
          name: "Google English",
          lang: "en-IN",
          default: true,
          localService: true,
          voiceURI: "en",
        },
      ]),
      speak: vi.fn((u: SpeechSynthesisUtterance) => {
        spokenTexts.push(u.text);
        u.onend?.(new Event("end") as unknown as SpeechSynthesisEvent);
      }),
      cancel: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => true),
    } as unknown as SpeechSynthesis;
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      writable: true,
      value: mockSynthesis,
    });

    // Force browser fallback by returning 503 SARVAM_UNCONFIGURED
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/tts")) {
          return new Response(JSON.stringify({ code: "SARVAM_UNCONFIGURED", error: "No key" }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(new ArrayBuffer(8), { status: 404 });
      }),
    );

    let api: ReturnType<typeof useRailKural> | null = null;
    function Harness() {
      const ctx = useRailKural();
      useEffect(() => {
        api = ctx;
      }, [ctx]);
      return null;
    }

    render(
      <RailKuralProvider>
        <Harness />
      </RailKuralProvider>,
    );

    await waitFor(() => expect(api).not.toBeNull());
    act(() => {
      api!.replaceForm(customForm);
    });
    await act(async () => {
      api!.generateAndPlay(customForm);
      await new Promise((r) => setTimeout(r, 40));
    });

    await waitFor(() => expect(spokenTexts.length).toBeGreaterThanOrEqual(2));
    expect(
      spokenTexts.some(
        (t) => t.includes("திருச்சிராப்பள்ளியில் இருந்து") || t.includes("Tiruchirapalli"),
      ),
    ).toBe(true);
    expect(api!.generated?.script.fullText).toContain("Trichy");
  });

  it("8. Normalizes aliases across all 6 announcement types and WAV exports cleanly", async () => {
    (globalThis as { indexedDB?: IDBFactory }).indexedDB = makeFakeIdb();
    const sentPayloads: string[] = [];
    const mockFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as { text: string };
      sentPayloads.push(parsed.text);
      return new Response(makeFakeWavArrayBuffer(), {
        status: 200,
        headers: {
          "Content-Type": "audio/wav",
          "X-TTS-Speaker": "simran",
          "X-TTS-Provider": "bulbul:v3",
        },
      });
    }) as unknown as typeof fetch;

    const types: AnnouncementType[] = [
      "on_platform",
      "arriving",
      "departing",
      "late",
      "cancelled",
      "coach_position",
    ];

    for (const type of types) {
      const script = generateAnnouncement({
        ...DEFAULT_FORM,
        type,
        station: "Mumbai CSMT",
        destination: "Trichy",
        via: "",
        languages: ["en"],
      });
      await fetchSarvamSpeech({
        text: script.sections[0]!.text,
        languageCode: "en-IN",
        voice: "female",
        model: "bulbul:v3",
        speaker: "simran",
        fetchImpl: mockFetch,
      });
    }

    expect(sentPayloads).toHaveLength(6);
    for (const text of sentPayloads) {
      expect(text).toContain("from Chhatrapati Shivaji Maharaj Terminus to Tiruchirappalli");
    }

    // Verify WAV export helper passes normalized station pronunciations into fetchSarvamSpeech
    const exportRequests: string[] = [];
    const mockExportFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/tts")) {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as { text: string };
        exportRequests.push(parsed.text);
        return new Response(makeFakeWavArrayBuffer(), {
          status: 200,
          headers: {
            "Content-Type": "audio/wav",
            "X-TTS-Speaker": "simran",
            "X-TTS-Provider": "bulbul:v3",
          },
        });
      }
      return new Response(makeFakeWavArrayBuffer(), { status: 200 });
    }) as unknown as typeof fetch;

    vi.stubGlobal(
      "AudioContext",
      class MockAudioContext {
        sampleRate = 24000;
        decodeAudioData = vi.fn(async () => ({
          duration: 0.25,
          length: 6000,
          numberOfChannels: 1,
          sampleRate: 24000,
          getChannelData: () => new Float32Array(6000),
          copyFromChannel: vi.fn(),
          copyToChannel: vi.fn(),
        }));
        close = vi.fn(async () => undefined);
      },
    );

    const exportForm: AnnouncementForm = {
      ...DEFAULT_FORM,
      station: "Mumbai CSMT",
      destination: "Agra Cantt",
      via: "",
      languages: ["en"],
      playAd: false,
    };
    const exportEntry: HistoryEntry = {
      id: "export-pronunciation-test",
      createdAt: Date.now(),
      form: exportForm,
      script: generateAnnouncement(exportForm),
    };

    const wavResult = await exportAnnouncementWav({
      entry: exportEntry,
      scope: "full",
      introEnabled: false,
      volume: 90,
      ambienceEnabled: false,
      ambienceLevel: 20,
      paEffectsEnabled: false,
      auditionVoices: { ta: "simran", hi: "simran", en: "simran" },
      fetchImpl: mockExportFetch,
      decodeAudio: async () =>
        ({
          duration: 0.25,
          length: 6000,
          numberOfChannels: 1,
          sampleRate: 24000,
          getChannelData: () => new Float32Array(6000),
          copyFromChannel: vi.fn(),
          copyToChannel: vi.fn(),
        }) as unknown as AudioBuffer,
      offlineAudioContextCtor: class MockOfflineAudioContext {
        destination = { connect: vi.fn(), disconnect: vi.fn() };
        createGain = () => ({
          gain: {
            value: 1,
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        });
        createBiquadFilter = () => ({
          type: "highpass",
          frequency: { value: 300, setValueAtTime: vi.fn() },
          Q: { value: 1, setValueAtTime: vi.fn() },
          gain: { value: 0, setValueAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
        });
        createDynamicsCompressor = () => ({
          threshold: { value: -18, setValueAtTime: vi.fn() },
          knee: { value: 12, setValueAtTime: vi.fn() },
          ratio: { value: 3, setValueAtTime: vi.fn() },
          attack: { value: 0.01, setValueAtTime: vi.fn() },
          release: { value: 0.18, setValueAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
        });
        createWaveShaper = () => ({
          curve: null,
          oversample: "none",
          connect: vi.fn(),
          disconnect: vi.fn(),
        });
        createConvolver = () => ({
          buffer: null,
          normalize: true,
          connect: vi.fn(),
          disconnect: vi.fn(),
        });
        createDelay = () => ({
          delayTime: { value: 0.1, setValueAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
        });
        createBuffer = (channels: number, length: number, sampleRate: number) =>
          ({
            duration: length / sampleRate,
            length,
            numberOfChannels: channels,
            sampleRate,
            getChannelData: () => new Float32Array(length),
            copyFromChannel: vi.fn(),
            copyToChannel: vi.fn(),
          }) as unknown as AudioBuffer;
        createBufferSource = () => ({
          buffer: null,
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
        });
        startRendering = vi.fn(async () => ({
          duration: 0.25,
          length: 6000,
          numberOfChannels: 2,
          sampleRate: 44100,
          getChannelData: () => new Float32Array(6000),
          copyFromChannel: vi.fn(),
          copyToChannel: vi.fn(),
        }));
      } as unknown as typeof OfflineAudioContext,
    });
    expect(wavResult.blob.size).toBeGreaterThan(44);
    expect(exportRequests[0]).toContain(
      "from Chhatrapati Shivaji Maharaj Terminus to Agra Cantonment",
    );
  });

  it("9. Produces identical cache keys for equivalent aliases, reuses IndexedDB cache, and preserves shared cancellation", async () => {
    let completedCacheReads = 0;
    (globalThis as { indexedDB?: IDBFactory }).indexedDB = makeFakeIdb(() => {
      completedCacheReads += 1;
    });
    const networkMock = vi.fn(async () => makeFakeAudioResponse()) as unknown as typeof fetch;

    const first = await fetchSarvamSpeech({
      text: "Train from Trichy to Chennai Egmore Jn.",
      languageCode: "en-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
      fetchImpl: networkMock,
    });
    expect(first.cacheStatus).toBe("miss");
    expect(networkMock).toHaveBeenCalledTimes(1);

    const second = await fetchSarvamSpeech({
      text: "Train from Tiruchchirappalli to Chennai Egmore Junction",
      languageCode: "en-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
      fetchImpl: networkMock,
    });
    expect(second.cacheStatus).toBe("hit");
    expect(second.cacheKey).toBe(first.cacheKey);
    expect(networkMock).toHaveBeenCalledTimes(1);

    // Distinct terminals (Chennai Central vs Chennai Egmore) must NOT share a cache key
    const central = await fetchSarvamSpeech({
      text: "Train from Trichy to Chennai Central.",
      languageCode: "en-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
      fetchImpl: networkMock,
    });
    expect(central.cacheStatus).toBe("miss");
    expect(central.cacheKey).not.toBe(first.cacheKey);
    expect(await getCachedAudio(central.cacheKey!)).not.toBeNull();

    // Shared in-flight cancellation: wait for both IndexedDB reads to finish so
    // caller B has reached the in-flight request before caller A is aborted.
    const cacheReadBaseline = completedCacheReads;
    const controllerA = new AbortController();
    let callCount = 0;
    let resolveSecond!: (res: Response) => void;
    const slowFetch = vi.fn((_url: string, init?: RequestInit) => {
      callCount += 1;
      if (callCount === 1) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }
      return new Promise<Response>((resolve) => {
        resolveSecond = resolve;
      });
    }) as unknown as typeof fetch;

    const callA = fetchSarvamSpeech({
      text: "Train from Vellore Cantt to Katpadi.",
      languageCode: "en-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
      signal: controllerA.signal,
      fetchImpl: slowFetch,
    });
    const callB = fetchSarvamSpeech({
      text: "Train from Vellore Cantonment to Katpadi.",
      languageCode: "en-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
      fetchImpl: slowFetch,
    });

    await waitFor(() => expect(slowFetch).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(completedCacheReads).toBe(cacheReadBaseline + 2));
    controllerA.abort();
    await expect(callA).rejects.toMatchObject({ name: "AbortError" });

    await waitFor(() => expect(slowFetch).toHaveBeenCalledTimes(2));
    resolveSecond(makeFakeAudioResponse());
    const resultB = await callB;
    expect(resultB.audioData.byteLength).toBe(64);
  });
});
