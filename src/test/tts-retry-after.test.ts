import { afterEach, describe, expect, it, vi } from "vitest";

import { parseRetryAfterSeconds } from "@/lib/railkural/sarvam.server";
import {
  fetchSarvamSpeech,
  OFFLINE_CACHE_MISS_MESSAGE,
  parseRetryAfterHeader,
  SarvamClientError,
} from "@/lib/railkural/speech-engine";

const originalOnLineDescriptor = Object.getOwnPropertyDescriptor(navigator, "onLine");

function setOnlineState(online: boolean) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: online,
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (originalOnLineDescriptor) {
    Object.defineProperty(navigator, "onLine", originalOnLineDescriptor);
  } else {
    Reflect.deleteProperty(navigator, "onLine");
  }
});

describe("TTS Retry-After parsing", () => {
  const now = Date.parse("Wed, 21 Oct 2015 07:27:00 GMT");

  it("accepts numeric seconds and clamps the wait to 120 seconds", () => {
    expect(parseRetryAfterSeconds("12", now)).toBe(12);
    expect(parseRetryAfterSeconds("999", now)).toBe(120);
    expect(parseRetryAfterHeader("12", now)).toBe(12);
    expect(parseRetryAfterHeader("999", now)).toBe(120);
  });

  it("accepts HTTP-date values", () => {
    const retryAt = "Wed, 21 Oct 2015 07:27:30 GMT";
    expect(parseRetryAfterSeconds(retryAt, now)).toBe(30);
    expect(parseRetryAfterHeader(retryAt, now)).toBe(30);
  });

  it("uses a short safe default for missing or invalid server values", () => {
    expect(parseRetryAfterSeconds(null, now)).toBe(5);
    expect(parseRetryAfterSeconds("", now)).toBe(5);
    expect(parseRetryAfterSeconds("not-a-date", now)).toBe(5);
    expect(parseRetryAfterHeader(null, now)).toBeUndefined();
    expect(parseRetryAfterHeader("not-a-date", now)).toBeUndefined();
  });

  it("does not return a negative wait for dates in the past", () => {
    const past = "Wed, 21 Oct 2015 07:26:00 GMT";
    expect(parseRetryAfterSeconds(past, now)).toBe(1);
    expect(parseRetryAfterHeader(past, now)).toBe(1);
  });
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
    expect(caught).toMatchObject({ code: "TTS_NETWORK_ERROR", status: 503 });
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

describe("Sarvam client rate-limit response handling", () => {
  it("preserves an HTTP-date Retry-After value from the voice API", async () => {
    vi.stubGlobal("indexedDB", undefined);
    setOnlineState(true);

    const now = Date.now();
    const retryAt = new Date(now + 30_000).toUTCString();
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          error: "Voice service is temporarily busy. Please wait before trying again.",
          code: "SARVAM_RATE_LIMITED",
        }),
        {
          status: 429,
          headers: { "Content-Type": "application/json", "Retry-After": retryAt },
        },
      );
    });

    const rejected = await fetchSarvamSpeech({
      text: "பயணிகளின் கனிவான கவனத்திற்கு.",
      languageCode: "ta-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
      fetchImpl: fetchMock as unknown as typeof fetch,
    }).then(
      () => null,
      (error: unknown) => error,
    );
    expect(rejected).toMatchObject({ status: 429, code: "SARVAM_RATE_LIMITED" });
    const retryAfterSeconds = (rejected as { retryAfterSeconds: number }).retryAfterSeconds;
    expect(retryAfterSeconds).toBeGreaterThanOrEqual(29);
    expect(retryAfterSeconds).toBeLessThanOrEqual(30);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
