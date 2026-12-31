import { describe, expect, it, vi } from "vitest";

import {
  __resetSarvamServerStateForTests,
  handleTtsPostRequest,
  resolveSarvamSpeaker,
  SARVAM_AUDITION_MODEL,
  SARVAM_TTS_ENDPOINT,
  SARVAM_TTS_MODEL,
} from "@/lib/railkural/sarvam.server";

function makeTtsRequest(body: unknown) {
  return new Request("http://localhost:3000/api/tts", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:3000",
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("Sarvam server TTS endpoint", () => {
  it("returns 503 when SARVAM_API_KEY is missing", async () => {
    const response = await handleTtsPostRequest(
      makeTtsRequest({
        text: "பயணிகளின் கனிவான கவனத்திற்கு.",
        languageCode: "ta-IN",
        voice: "female",
      }),
      { env: {} },
    );

    expect(response.status).toBe(503);
    const json = (await response.json()) as { code: string; error: string };
    expect(json.code).toBe("SARVAM_UNCONFIGURED");
    expect(json.error).toContain("SARVAM_API_KEY");
  });

  it("validates request JSON and returns 400 on malformed or unsupported inputs", async () => {
    const badJson = await handleTtsPostRequest(makeTtsRequest("{bad"), {
      env: { SARVAM_API_KEY: "test-secret" },
    });
    expect(badJson.status).toBe(400);

    const badLang = await handleTtsPostRequest(
      makeTtsRequest({ text: "Hello", languageCode: "fr-FR", voice: "male" }),
      { env: { SARVAM_API_KEY: "test-secret" } },
    );
    expect(badLang.status).toBe(400);

    const emptyText = await handleTtsPostRequest(
      makeTtsRequest({ text: "   ", languageCode: "en-IN", voice: "female" }),
      { env: { SARVAM_API_KEY: "test-secret" } },
    );
    expect(emptyText.status).toBe(400);
  });

  it("locks all requests to Simran (Bulbul v3) across ta-IN, en-IN and hi-IN and ignores client voice/model/speaker overrides", async () => {
    const sampleWavBytes = Uint8Array.from([82, 73, 70, 70, 1, 2, 3, 4]);
    const base64Audio = Buffer.from(sampleWavBytes).toString("base64");

    const cases = [
      { languageCode: "ta-IN", text: "வண்டி எண் ஒன்று இரண்டு ஆறு மூன்று ஒன்று." },
      { languageCode: "en-IN", text: "Train number one two six three one." },
      { languageCode: "hi-IN", text: "गाड़ी संख्या एक दो छह तीन एक।" },
      {
        languageCode: "en-IN",
        voice: "male",
        model: "bulbul:v4-flash",
        speaker: "rohan_en_recovery",
        text: "Train number one two six three one.",
      },
      {
        languageCode: "ta-IN",
        voice: "female",
        model: "bulbul:v4-flash",
        speaker: "kavitha",
        text: "பயணிகளின் கனிவான கவனத்திற்கு.",
      },
      {
        languageCode: "hi-IN",
        voice: "female",
        model: "bulbul:v3",
        speaker: "roopa",
        text: "यात्रीगण कृपया ध्यान दें।",
      },
    ] as const;

    for (const testCase of cases) {
      const fetchMock = vi.fn(async () => {
        return new Response(JSON.stringify({ request_id: "req-simran", audios: [base64Audio] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as unknown as typeof fetch;

      const response = await handleTtsPostRequest(makeTtsRequest(testCase), {
        env: { SARVAM_API_KEY: "sarvam-secret-value" },
        fetchImpl: fetchMock,
      });

      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("audio/wav");
      expect(response.headers.get("X-TTS-Provider")).toBeNull();
      expect(response.headers.get("X-TTS-Speaker")).toBeNull();
      expect(resolveSarvamSpeaker(testCase.languageCode, "female", {})).toBe("simran");
      expect(resolveSarvamSpeaker(testCase.languageCode, "male", {})).toBe("simran");

      const bytes = new Uint8Array(await response.arrayBuffer());
      expect(Array.from(bytes)).toEqual(Array.from(sampleWavBytes));

      const [calledUrl, init] = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock
        .calls[0] as [string, RequestInit];
      expect(calledUrl).toBe(SARVAM_TTS_ENDPOINT);
      expect((init.headers as Record<string, string>)["api-subscription-key"]).toBe(
        "sarvam-secret-value",
      );

      const sentPayload = JSON.parse(String(init.body)) as Record<string, unknown>;
      expect(sentPayload["text"]).toBe(testCase.text);
      expect(sentPayload["target_language_code"]).toBe(testCase.languageCode);
      expect(sentPayload["model"]).toBe("bulbul:v3");
      expect(sentPayload["speaker"]).toBe("simran");
      expect(sentPayload["pace"]).toBe(0.9);
      expect(sentPayload["temperature"]).toBe(0.4);
      expect(sentPayload["output_audio_codec"]).toBe("wav");
      expect(sentPayload["pitch"]).toBeUndefined();
      expect(sentPayload["loudness"]).toBeUndefined();
    }
  });

  it("maps upstream Sarvam errors cleanly to 502 without leaking the API key", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ error: { message: "Invalid speaker ID" } }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const response = await handleTtsPostRequest(
      makeTtsRequest({ text: "Attention please.", languageCode: "en-IN", voice: "male" }),
      { env: { SARVAM_API_KEY: "super-secret-do-not-leak" }, fetchImpl: fetchMock },
    );

    expect(response.status).toBe(502);
    const bodyText = await response.text();
    expect(bodyText).toContain("Invalid speaker ID");
    expect(bodyText).not.toContain("super-secret-do-not-leak");
  });

  it("ignores arbitrary client model/speaker values and SARVAM_SPEAKER_* env overrides in favor of locked Simran Bulbul v3", async () => {
    const sampleWavBytes = Uint8Array.from([82, 73, 70, 70, 9, 8, 7, 6]);
    const base64Audio = Buffer.from(sampleWavBytes).toString("base64");

    const overrideCases = [
      {
        payload: {
          text: "பயணிகளின் கனிவான கவனத்திற்கு.",
          languageCode: "ta-IN",
          voice: "female",
          model: "bulbul:v99",
          speaker: "unknown_persona",
        },
        env: { SARVAM_API_KEY: "secret", SARVAM_SPEAKER_TA_FEMALE: "priya" },
      },
      {
        payload: {
          text: "May I have your attention please.",
          languageCode: "en-IN",
          voice: "male",
          model: "bulbul:v3",
          speaker: "rohan",
        },
        env: { SARVAM_API_KEY: "secret", SARVAM_SPEAKER_EN_MALE: "vijay" },
      },
      {
        payload: {
          text: "यात्रीगण कृपया ध्यान दें।",
          languageCode: "hi-IN",
          voice: "female",
          model: "bulbul:v4-flash",
          speaker: "simran_en_customer",
        },
        env: { SARVAM_API_KEY: "secret", SARVAM_SPEAKER_HI_FEMALE: "roopa" },
      },
    ];

    for (const testCase of overrideCases) {
      const fetchMock = vi.fn(async () => {
        return new Response(JSON.stringify({ audios: [base64Audio] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as unknown as typeof fetch;

      const response = await handleTtsPostRequest(makeTtsRequest(testCase.payload), {
        env: testCase.env,
        fetchImpl: fetchMock,
      });

      expect(response.status).toBe(200);
      expect(response.headers.get("X-TTS-Provider")).toBeNull();
      expect(response.headers.get("X-TTS-Speaker")).toBeNull();
      const [, init] = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
        string,
        RequestInit,
      ];
      const sentPayload = JSON.parse(String(init.body)) as Record<string, unknown>;
      expect(sentPayload["model"]).toBe("bulbul:v3");
      expect(sentPayload["speaker"]).toBe("simran");
      expect(sentPayload["pace"]).toBe(0.9);
      expect(sentPayload["temperature"]).toBe(0.4);
    }
  });
  it("rejects malformed or non-canonical upstream base64 instead of returning silently corrupted audio", async () => {
    for (const malformedAudio of ["%%%not-base64%%%", "QUJD$", "QUJD=", "A", ""]) {
      const fetchMock = vi.fn(
        async () =>
          new Response(JSON.stringify({ audios: [malformedAudio] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      ) as unknown as typeof fetch;

      const response = await handleTtsPostRequest(
        makeTtsRequest({ text: "Test announcement", languageCode: "en-IN" }),
        { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock },
      );

      expect(response.status).toBe(502);
      expect(await response.json()).toMatchObject({
        code: "SARVAM_UPSTREAM_ERROR",
        error:
          malformedAudio.length === 0
            ? "Sarvam TTS returned an invalid or empty audio payload."
            : "Sarvam TTS returned invalid base64 audio.",
      });
    }
  });

  it("rejects an oversized upstream JSON response before decoding its audio", async () => {
    const oversized = " ".repeat(16 * 1024 * 1024 + 1);
    const fetchMock = vi.fn(
      async () =>
        new Response(oversized, {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    ) as unknown as typeof fetch;

    const response = await handleTtsPostRequest(
      makeTtsRequest({ text: "Test announcement", languageCode: "en-IN" }),
      { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock },
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      code: "SARVAM_UPSTREAM_ERROR",
      error: "Voice synthesis service response was too large.",
    });
  });

  it("returns a timeout when the upstream response body stalls after headers", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              init?.signal?.addEventListener(
                "abort",
                () => {
                  controller.error(new DOMException("Aborted", "AbortError"));
                },
                { once: true },
              );
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    ) as unknown as typeof fetch;

    const response = await handleTtsPostRequest(
      makeTtsRequest({ text: "Test announcement", languageCode: "en-IN" }),
      {
        env: { SARVAM_API_KEY: "test-secret" },
        fetchImpl: fetchMock,
        timeoutMs: 10,
      },
    );

    expect(response.status).toBe(504);
    expect(await response.json()).toMatchObject({
      code: "SARVAM_TIMEOUT",
      error: "Voice synthesis service response timed out. Please retry in a moment.",
    });
  });

  it("returns a numeric Retry-After header when Sarvam responds with an HTTP-date rate limit", async () => {
    __resetSarvamServerStateForTests();
    const retryAt = new Date(Date.now() + 60_000).toUTCString();
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ error: "Too many requests" }), {
        status: 429,
        headers: {
          "Content-Type": "application/json",
          "Retry-After": retryAt,
        },
      });
    }) as unknown as typeof fetch;

    const response = await handleTtsPostRequest(
      makeTtsRequest({
        text: "பயணிகளின் கனிவான கவனத்திற்கு.",
        languageCode: "ta-IN",
      }),
      { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock },
    );

    expect(response.status).toBe(429);
    const retryAfter = Number(response.headers.get("Retry-After"));
    expect(Number.isFinite(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThanOrEqual(58);
    expect(retryAfter).toBeLessThanOrEqual(60);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    __resetSarvamServerStateForTests();
  });
});
