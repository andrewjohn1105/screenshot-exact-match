import { afterEach, describe, expect, it, vi } from "vitest";

import {
  __resetOfflineNeuralTtsForTests,
  __setOfflineNeuralFactoryForTests,
  synthesizeOfflineNeuralSpeech,
} from "@/lib/railkural/offline-neural-tts";

describe("RailKural offline neural voice adapter", () => {
  afterEach(async () => {
    await __resetOfflineNeuralTtsForTests();
  });

  it("uses one cached Ninada runtime for Tamil, Hindi, and English female synthesis", async () => {
    const calls: Array<{ text: string; options: { lang: string; voice: string } }> = [];
    const factory = vi.fn(
      async () => ({
        synthesize: vi.fn(
          async (text: string, options: { lang: "ta" | "hi" | "en"; voice: "female" }) => {
            calls.push({ text, options });
            return {
              wav: Uint8Array.from([
                82, 73, 70, 70, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
                19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38,
                39, 40, 41, 42, 43, 44,
              ]).buffer,
              meta: { tier: "neural_onnx", sampleRate: 24000 },
            };
          },
        ),
      }),
    );
    __setOfflineNeuralFactoryForTests(factory);

    const tamil = await synthesizeOfflineNeuralSpeech({
      text: "சென்னை செல்லும் ரயில்",
      languageCode: "ta-IN",
    });
    const hindi = await synthesizeOfflineNeuralSpeech({
      text: "चेन्नई जाने वाली रेलगाड़ी",
      languageCode: "hi-IN",
    });
    const english = await synthesizeOfflineNeuralSpeech({
      text: "Train to Chennai",
      languageCode: "en-IN",
    });

    expect(factory).toHaveBeenCalledTimes(1);
    expect(calls.map((call) => call.options.lang)).toEqual(["ta", "hi", "en"]);
    expect(calls.every((call) => call.options.voice === "female")).toBe(true);
    expect([tamil.provider, hindi.provider, english.provider]).toEqual([
      "ninada:onnx",
      "ninada:onnx",
      "ninada:onnx",
    ]);
    expect(tamil.audioData.byteLength).toBeGreaterThanOrEqual(44);
    expect(tamil.sampleRate).toBe(24000);
  });

  it("identifies Ninada's zero-dependency tier separately from neural ONNX", async () => {
    __setOfflineNeuralFactoryForTests(async () => ({
      synthesize: async () => ({
        wav: new Uint8Array(48).buffer,
        meta: { tier: "klatt_zero_dep", sampleRate: 24000 },
      }),
    }));

    const result = await synthesizeOfflineNeuralSpeech({
      text: "வணக்கம்",
      languageCode: "ta",
    });

    expect(result.provider).toBe("ninada:klatt");
    expect(result.modelTier).toBe("klatt_zero_dep");
  });

  it("rejects unsupported languages rather than silently speaking them with the wrong voice", async () => {
    __setOfflineNeuralFactoryForTests(async () => ({
      synthesize: async () => ({
        wav: new Uint8Array(48).buffer,
        meta: { tier: "neural_onnx", sampleRate: 24000 },
      }),
    }));

    await expect(
      synthesizeOfflineNeuralSpeech({
        text: "ನಮಸ್ಕಾರ",
        languageCode: "kn-IN",
      }),
    ).rejects.toThrow("does not support");
  });

  it("honours an already-aborted playback before loading a model", async () => {
    const factory = vi.fn();
    __setOfflineNeuralFactoryForTests(factory);
    const controller = new AbortController();
    controller.abort();

    await expect(
      synthesizeOfflineNeuralSpeech({
        text: "வணக்கம்",
        languageCode: "ta-IN",
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(factory).not.toHaveBeenCalled();
  });
});
