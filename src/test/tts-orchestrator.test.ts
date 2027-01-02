import { describe, expect, it, vi } from "vitest";
import { fetchHybridSpeech, HybridTtsFallbackError } from "@/lib/railkural/tts-orchestrator";
const sample = {
  audioData: new ArrayBuffer(8),
  speaker: "simran",
  provider: "bulbul:v3",
  cacheStatus: "miss" as const,
};
describe("hybrid TTS provider orchestration", () => {
  it("uses Sarvam first when it succeeds", async () => {
    const primary = vi.fn(async () => sample);
    const fallback = vi.fn(async () => ({ ...sample, provider: "piper:vits" }));
    const result = await fetchHybridSpeech({ primary, fallback });
    expect(result.provider).toBe("sarvam");
    expect(fallback).not.toHaveBeenCalled();
  });
  it("uses offline neural TTS when Sarvam fails", async () => {
    const primary = vi.fn(async () => {
      throw new Error("credits exhausted");
    });
    const fallback = vi.fn(async () => ({ ...sample, provider: "piper:vits" }));
    const result = await fetchHybridSpeech({ primary, fallback });
    expect(result.provider).toBe("offline-neural");
    expect(result.result.provider).toBe("piper:vits");
  });
  it("preserves both provider errors when both fail", async () => {
    const primary = vi.fn(async () => {
      throw new Error("Sarvam credits exhausted");
    });
    const fallback = vi.fn(async () => {
      throw new Error("model missing");
    });
    await expect(fetchHybridSpeech({ primary, fallback })).rejects.toBeInstanceOf(
      HybridTtsFallbackError,
    );
  });
  it("does not invoke providers after cancellation", async () => {
    const controller = new AbortController();
    controller.abort();
    const primary = vi.fn(async () => sample);
    const fallback = vi.fn(async () => sample);
    await expect(
      fetchHybridSpeech({ primary, fallback, signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(primary).not.toHaveBeenCalled();
    expect(fallback).not.toHaveBeenCalled();
  });
});
