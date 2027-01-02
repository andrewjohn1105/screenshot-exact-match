import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { cache, neuralSynthesis } = vi.hoisted(() => ({
  cache: new Map<string, { audioData: ArrayBuffer; speaker: string; provider: string }>(),
  neuralSynthesis: vi.fn(async () => ({
    audioData: new Uint8Array(64).buffer,
    provider: "ninada:onnx" as const,
    speaker: "ninada-female" as const,
    sampleRate: 24000 as const,
    modelTier: "neural_onnx",
  })),
}));

vi.mock("@/lib/railkural/audio-cache", () => ({
  computeTtsCacheKey: vi.fn(
    async ({ text, settings }: { text: string; settings: { model: string } }) =>
      `${settings.model}:${text}`,
  ),
  getCachedAudio: vi.fn(async (key: string) => {
    const item = cache.get(key);
    return item
      ? {
          key,
          audioData: item.audioData,
          speaker: item.speaker,
          provider: item.provider,
          entry: {},
        }
      : null;
  }),
  isTtsCacheSupported: vi.fn(() => true),
  LOCKED_TTS_CONFIG: {
    model: "bulbul:v3",
    speaker: "simran",
    voice: "female",
    pace: 0.9,
    temperature: 0.4,
    speechSampleRate: 24000,
    outputAudioCodec: "wav",
    enablePreprocessing: true,
  },
  putCachedAudio: vi.fn(
    async (params: { key: string; audioData: ArrayBuffer; speaker: string; provider: string }) => {
      cache.set(params.key, {
        audioData: params.audioData,
        speaker: params.speaker,
        provider: params.provider,
      });
      return { cached: true, evictedCount: 0 };
    },
  ),
  resolveCanonicalTtsSettings: vi.fn((input: Record<string, unknown>) => ({
    languageCode: input.languageCode,
    voice: input.voice ?? "female",
    model: input.model ?? "bulbul:v3",
    speaker: input.speaker ?? "simran",
    pace: input.pace ?? 0.9,
    temperature: input.temperature ?? 0.4,
    speechSampleRate: input.speechSampleRate ?? 24000,
    outputAudioCodec: input.outputAudioCodec ?? "wav",
    enablePreprocessing: input.enablePreprocessing ?? true,
  })),
  shortLanguageFromCode: vi.fn((languageCode: string) => languageCode.slice(0, 2)),
}));

vi.mock("@/lib/railkural/offline-neural-tts", () => ({
  synthesizeOfflineNeuralSpeech: neuralSynthesis,
}));

vi.mock("@/lib/railkural/pronunciation", () => ({
  prepareSpeechTextForTts: (text: string) => text,
}));

vi.mock("@/lib/railkural/pwa", () => ({
  isNavigatorOffline: () => false,
  reportNetworkFailure: vi.fn(),
  reportNetworkSuccess: vi.fn(),
}));

import { fetchOfflineNeuralSpeech } from "@/lib/railkural/speech-engine";

describe("RailKural local speech audio cache", () => {
  beforeEach(() => {
    cache.clear();
    neuralSynthesis.mockClear();
  });

  it("preserves the Ninada model cache and caches the pinned runtime assets across PWA updates", () => {
    const serviceWorker = readFileSync("public/sw.js", "utf8");
    expect(serviceWorker).toContain('const NINADA_MODEL_CACHE = "ninada-onnx-v5.1.2"');
    expect(serviceWorker).toContain("NEURAL_RUNTIME_CACHE");
    expect(serviceWorker).toContain("isNeuralRuntimeRequest(url)");
    expect(serviceWorker).toContain("/npm/ninada@5.1.2/dist/index.mjs");
    expect(serviceWorker).toContain("/npm/onnxruntime-web@1.31.1/dist/ort.web.min.js");
  });

  it("stores generated neural WAV clips under a provider-specific IndexedDB cache key", async () => {
    const result = await fetchOfflineNeuralSpeech({
      text: "சென்னை செல்லும் ரயில்",
      languageCode: "ta-IN",
    });

    expect(result.provider).toBe("ninada:onnx");
    expect(result.cacheStatus).toBe("miss");
    expect(result.cacheKey).toBe("ninada:onnx:சென்னை செல்லும் ரயில்");
    expect(cache.has(result.cacheKey!)).toBe(true);
    expect(neuralSynthesis).toHaveBeenCalledTimes(1);
  });

  it("reuses a previously cached local neural clip without synthesizing again", async () => {
    const first = await fetchOfflineNeuralSpeech({
      text: "Train to Chennai",
      languageCode: "en-IN",
    });
    neuralSynthesis.mockClear();

    const second = await fetchOfflineNeuralSpeech({
      text: "Train to Chennai",
      languageCode: "en-IN",
    });

    expect(second.cacheStatus).toBe("hit");
    expect(second.cacheKey).toBe(first.cacheKey);
    expect(second.provider).toBe("ninada:onnx");
    expect(neuralSynthesis).not.toHaveBeenCalled();
  });
});
