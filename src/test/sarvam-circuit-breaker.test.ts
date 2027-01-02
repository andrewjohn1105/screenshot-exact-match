import { afterEach, describe, expect, it, vi } from "vitest";
import {
  __resetSarvamAvailabilityForTests,
  fetchSarvamSpeech,
  SarvamClientError,
} from "@/lib/railkural/speech-engine";
afterEach(() => {
  __resetSarvamAvailabilityForTests();
  vi.restoreAllMocks();
});
describe("Sarvam optional-provider circuit breaker", () => {
  it("stops repeated requests after quota exhaustion", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            code: "SARVAM_QUOTA_EXCEEDED",
            error: "Voice service quota or credits are exhausted.",
          }),
          { status: 402, headers: { "Content-Type": "application/json" } },
        ),
    );
    const request = {
      text: "பயணிகளின் கனிவான கவனத்திற்கு.",
      languageCode: "ta-IN",
      voice: "female" as const,
      useCache: false,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    };
    await expect(fetchSarvamSpeech(request)).rejects.toMatchObject({
      code: "SARVAM_QUOTA_EXCEEDED",
    });
    await expect(fetchSarvamSpeech(request)).rejects.toBeInstanceOf(SarvamClientError);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});
