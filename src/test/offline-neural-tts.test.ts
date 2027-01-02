import { afterEach, describe, expect, it, vi } from "vitest";
import {
  __resetOfflineNeuralTtsForTests,
  __setOfflineNeuralRuntimeForTests,
  fetchOfflineNeuralSpeech,
  OFFLINE_NEURAL_VOICES,
} from "@/lib/railkural/offline-neural-tts";
const wav = new Uint8Array(48);
wav.set([82, 73, 70, 70], 0);
wav.set([87, 65, 86, 69], 8);
const originalStorage = Object.getOwnPropertyDescriptor(navigator, "storage");
afterEach(() => {
  __resetOfflineNeuralTtsForTests();
  vi.restoreAllMocks();
  if (originalStorage) Object.defineProperty(navigator, "storage", originalStorage);
  else Reflect.deleteProperty(navigator, "storage");
});
describe("offline neural TTS", () => {
  it("selects local female models for all three announcement languages", () => {
    expect(OFFLINE_NEURAL_VOICES.ta.id).toBe("ta_IN-google-medium");
    expect(OFFLINE_NEURAL_VOICES.hi.id).toBe("hi_IN-rasa_female-medium");
    expect(OFFLINE_NEURAL_VOICES.en.id).toBe("en_US-ljspeech-medium");
  });
  it("generates a local WAV and disposes the ONNX session", async () => {
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: { getDirectory: vi.fn(async () => ({})), persist: vi.fn(async () => true) },
    });
    let seen: Record<string, unknown> | undefined;
    class Reader {
      constructor(options: Record<string, unknown>) {
        seen = options;
      }
      loadVoice = vi.fn(
        async (_id: string, json?: boolean) =>
          ({ size: json ? 7036 : OFFLINE_NEURAL_VOICES.ta.modelBytes }) as Blob,
      );
      list = vi.fn(async () => ["ta_IN-google-medium"]);
      remove = vi.fn(async () => undefined);
    }
    const session = {
      predict: vi.fn(async () => new Blob([wav.buffer], { type: "audio/x-wav" })),
      dispose: vi.fn(async () => undefined),
    };
    const tts = { _instance: null as unknown, create: vi.fn(async () => session) };
    __setOfflineNeuralRuntimeForTests({
      CachedFileReader: Reader as never,
      TtsSession: tts,
      ONNX_BASE: "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/",
      WASM_BASE:
        "https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize",
    });
    const result = await fetchOfflineNeuralSpeech({
      text: "பயணிகளின் கனிவான கவனத்திற்கு.",
      languageCode: "ta-IN",
      useCache: false,
    });
    expect(result.provider).toBe("piper:vits");
    expect(result.modelCached).toBe(true);
    expect(session.predict).toHaveBeenCalledOnce();
    expect(session.dispose).toHaveBeenCalledOnce();
    expect(tts._instance).toBeNull();
    expect(seen?.["modelPathPrefix"]).toBe("rhasspy/piper-voices/resolve/main");
  });
  it("does not load a model after cancellation", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchOfflineNeuralSpeech({
        text: "hello",
        languageCode: "en-IN",
        signal: controller.signal,
        useCache: false,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
