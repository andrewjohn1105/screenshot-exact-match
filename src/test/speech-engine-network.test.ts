import { afterEach, describe, expect, it, vi } from "vitest";

import {
  fetchSarvamSpeech,
  OFFLINE_CACHE_MISS_MESSAGE,
  SarvamClientError,
} from "@/lib/railkural/speech-engine";

function setOnlineState(online: boolean) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: online,
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Sarvam client network error classification", () => {
  it("reports a failed online connection as a retryable network error, not an offline cache miss", async () => {
    vi.stubGlobal("indexedDB", undefined);
    setOnlineState(true);

    const fetchMock = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });

    let caught: unknown;
    try {
      await fetchSarvamSpeech({
        text: "பயணிகளின் கனிவான கவனத்திற்கு.",
        languageCode: "ta-IN",
        voice: "female",
        model: "bulbul:v3",
        speaker: "simran",
        fetchImpl: fetchMock as unknown as typeof fetch,
      });
    } catch (error) {
      caught = error;
    }

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(caught).toBeInstanceOf(SarvamClientError);
    expect(caught).toMatchObject({
      code: "TTS_NETWORK_ERROR",
      status: 503,
    });
    expect((caught as Error).message).toContain("Check your internet connection");
    expect((caught as Error).message).not.toBe(OFFLINE_CACHE_MISS_MESSAGE);
  });

  it("keeps the explicit offline cache-miss response when the browser reports offline", async () => {
    vi.stubGlobal("indexedDB", undefined);
    setOnlineState(false);
    const fetchMock = vi.fn();

    await expect(
      fetchSarvamSpeech({
        text: "Train number one two six three one.",
        languageCode: "en-IN",
        voice: "female",
        model: "bulbul:v3",
        speaker: "simran",
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({
      code: "OFFLINE_CACHE_MISS",
      message: OFFLINE_CACHE_MISS_MESSAGE,
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
