import { afterEach, describe, expect, it, vi } from "vitest";

import {
  __resetSarvamAvailabilityForTests,
  fetchSarvamSpeech,
  type SarvamFetchParams,
} from "@/lib/railkural/speech-engine";

describe("Sarvam optional-provider circuit breaker", () => {
  afterEach(() => {
    __resetSarvamAvailabilityForTests();
    vi.unstubAllGlobals();
  });

  it("stops repeating paid-provider calls after a credits-exhausted response", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: "Voice service quota or credits are exhausted.",
            code: "SARVAM_QUOTA_EXCEEDED",
          }),
          {
            status: 402,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );
    const params: SarvamFetchParams = {
      text: "சென்னை செல்லும் ரயில்",
      languageCode: "ta-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      useCache: false,
    };

    await expect(fetchSarvamSpeech(params)).rejects.toMatchObject({
      code: "SARVAM_QUOTA_EXCEEDED",
      status: 402,
    });
    await expect(fetchSarvamSpeech(params)).rejects.toMatchObject({
      code: "SARVAM_QUOTA_EXCEEDED",
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
