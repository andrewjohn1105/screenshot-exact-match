import { describe, expect, it, vi } from "vitest";

import {
  handleTtsPostRequest,
  resolveSarvamSpeaker,
  SARVAM_AUDITION_MODEL,
  SARVAM_TTS_ENDPOINT,
  SARVAM_TTS_MODEL,
} from "@/lib/railkural/sarvam.server";

function makeTtsRequest(body: unknown) {
  return new Request("http://localhost:3000/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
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

  it("defaults female requests to Simran (Bulbul v3) across ta-IN, en-IN and hi-IN, and preserves Male & Bulbul v4 Flash", async () => {
    const sampleWavBytes = Uint8Array.from([82, 73, 70, 70, 1, 2, 3, 4]);
    const base64Audio = Buffer.from(sampleWavBytes).toString("base64");

    const defaultFemaleCases = [
      { languageCode: "ta-IN", text: "வண்டி எண் ஒன்று இரண்டு ஆறு மூன்று ஒன்று." },
      { languageCode: "en-IN", text: "Train number one two six three one." },
      { languageCode: "hi-IN", text: "गाड़ी संख्या एक दो छह तीन एक।" },
    ] as const;

    for (const testCase of defaultFemaleCases) {
      const fetchMock = vi.fn(async () => {
        return new Response(JSON.stringify({ request_id: "req-simran", audios: [base64Audio] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as unknown as typeof fetch;

      const response = await handleTtsPostRequest(
        makeTtsRequest({
          text: testCase.text,
          languageCode: testCase.languageCode,
          voice: "female",
        }),
        {
          env: { SARVAM_API_KEY: "sarvam-secret-value" },
          fetchImpl: fetchMock,
        },
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("audio/wav");
      expect(response.headers.get("X-TTS-Provider")).toBe(SARVAM_AUDITION_MODEL);
      expect(response.headers.get("X-TTS-Speaker")).toBe("simran");
      expect(resolveSarvamSpeaker(testCase.languageCode, "female", {})).toBe("simran");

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
    }

    const v4Cases = [
      {
        languageCode: "en-IN",
        voice: "male",
        text: "Train number one two six three one.",
        expectedSpeaker: "rohan_en_recovery",
      },
      {
        languageCode: "ta-IN",
        voice: "female",
        model: "bulbul:v4-flash",
        text: "பயணிகளின் கனிவான கவனத்திற்கு.",
        expectedSpeaker: "simran_en_customer",
      },
      {
        languageCode: "hi-IN",
        voice: "female",
        model: "bulbul:v4-flash",
        text: "यात्रीगण कृपया ध्यान दें।",
        expectedSpeaker: "aparna_hi_customer",
      },
    ] as const;

    for (const v4Case of v4Cases) {
      const fetchMock = vi.fn(async () => {
        return new Response(JSON.stringify({ request_id: "req-v4", audios: [base64Audio] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as unknown as typeof fetch;

      const response = await handleTtsPostRequest(makeTtsRequest(v4Case), {
        env: { SARVAM_API_KEY: "sarvam-secret-value" },
        fetchImpl: fetchMock,
      });

      expect(response.status).toBe(200);
      expect(response.headers.get("X-TTS-Provider")).toBe(SARVAM_TTS_MODEL);
      expect(response.headers.get("X-TTS-Speaker")).toBe(v4Case.expectedSpeaker);

      const [, init] = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
        string,
        RequestInit,
      ];
      const sentPayload = JSON.parse(String(init.body)) as Record<string, unknown>;
      expect(sentPayload["model"]).toBe(SARVAM_TTS_MODEL);
      expect(sentPayload["speaker"]).toBe(v4Case.expectedSpeaker);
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

  it("supports Bulbul v3 female audition speakers for Tamil, English, and Hindi with pace 0.90 and temperature 0.40", async () => {
    const sampleWavBytes = Uint8Array.from([82, 73, 70, 70, 9, 8, 7, 6]);
    const base64Audio = Buffer.from(sampleWavBytes).toString("base64");

    const auditionMatrix = [
      { languageCode: "ta-IN", speaker: "kavitha", text: "பயணிகளின் கனிவான கவனத்திற்கு." },
      { languageCode: "ta-IN", speaker: "simran", text: "பயணிகளின் கனிவான கவனத்திற்கு." },
      { languageCode: "ta-IN", speaker: "ishita", text: "பயணிகளின் கனிவான கவனத்திற்கு." },
      { languageCode: "ta-IN", speaker: "roopa", text: "பயணிகளின் கனிவான கவனத்திற்கு." },
      { languageCode: "en-IN", speaker: "simran", text: "May I have your attention please." },
      { languageCode: "en-IN", speaker: "ishita", text: "May I have your attention please." },
      { languageCode: "en-IN", speaker: "kavitha", text: "May I have your attention please." },
      { languageCode: "hi-IN", speaker: "simran", text: "यात्रीगण कृपया ध्यान दें।" },
      { languageCode: "hi-IN", speaker: "kavitha", text: "यात्रीगण कृपया ध्यान दें।" },
      { languageCode: "hi-IN", speaker: "roopa", text: "यात्रीगण कृपया ध्यान दें।" },
    ] as const;

    for (const item of auditionMatrix) {
      const fetchMock = vi.fn(async () => {
        return new Response(JSON.stringify({ request_id: "aud-1", audios: [base64Audio] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as unknown as typeof fetch;

      const response = await handleTtsPostRequest(
        makeTtsRequest({
          text: item.text,
          languageCode: item.languageCode,
          voice: "female",
          model: "bulbul:v3",
          speaker: item.speaker,
        }),
        { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock },
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("X-TTS-Provider")).toBe("bulbul:v3");
      expect(response.headers.get("X-TTS-Speaker")).toBe(item.speaker);

      const [, init] = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
        string,
        RequestInit,
      ];
      const sentPayload = JSON.parse(String(init.body)) as Record<string, unknown>;
      expect(sentPayload["model"]).toBe("bulbul:v3");
      expect(sentPayload["speaker"]).toBe(item.speaker);
      expect(sentPayload["pace"]).toBe(0.9);
      expect(sentPayload["temperature"]).toBe(0.4);
      expect(sentPayload["pitch"]).toBeUndefined();
      expect(sentPayload["loudness"]).toBeUndefined();
    }
  });

  it("rejects unsupported speakers for model/language/gender with 400 UNSUPPORTED_SPEAKER before calling Sarvam", async () => {
    const fetchMock = vi.fn();

    const invalidCases = [
      { languageCode: "ta-IN", voice: "female", model: "bulbul:v4-flash", speaker: "kavitha" },
      {
        languageCode: "ta-IN",
        voice: "female",
        model: "bulbul:v3",
        speaker: "simran_en_customer",
      },
      { languageCode: "en-IN", voice: "female", model: "bulbul:v3", speaker: "roopa" },
      { languageCode: "hi-IN", voice: "female", model: "bulbul:v3", speaker: "ishita" },
      { languageCode: "ta-IN", voice: "female", model: "bulbul:v3", speaker: "vijay" },
      { languageCode: "ta-IN", voice: "female", model: "bulbul:v3", speaker: "unknown_persona" },
    ] as const;

    for (const invalid of invalidCases) {
      const response = await handleTtsPostRequest(
        makeTtsRequest({
          text: "Test announcement",
          ...invalid,
        }),
        { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock as unknown as typeof fetch },
      );

      expect(response.status).toBe(400);
      const json = (await response.json()) as { code: string; error: string };
      expect(json.code).toBe("UNSUPPORTED_SPEAKER");
      expect(json.error).toContain("not supported");
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("preserves compatible SARVAM_SPEAKER_* overrides and ignores incompatible cross-model overrides", async () => {
    const sampleWavBytes = Uint8Array.from([82, 73, 70, 70, 1, 2, 3, 4]);
    const base64Audio = Buffer.from(sampleWavBytes).toString("base64");

    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ audios: [base64Audio] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    // Compatible v3 env override used when model=bulbul:v3 and speaker omitted
    const compatResponse = await handleTtsPostRequest(
      makeTtsRequest({
        text: "பயணிகளின் கனிவான கவனத்திற்கு.",
        languageCode: "ta-IN",
        voice: "female",
        model: "bulbul:v3",
      }),
      {
        env: { SARVAM_API_KEY: "secret", SARVAM_SPEAKER_TA_FEMALE: "priya" },
        fetchImpl: fetchMock,
      },
    );
    expect(compatResponse.status).toBe(200);
    expect(compatResponse.headers.get("X-TTS-Speaker")).toBe("priya");

    // Incompatible v4 env override falls back safely to Bulbul v3 default for ta-IN (simran)
    const fallbackResponse = await handleTtsPostRequest(
      makeTtsRequest({
        text: "பயணிகளின் கனிவான கவனத்திற்கு.",
        languageCode: "ta-IN",
        voice: "female",
        model: "bulbul:v3",
      }),
      {
        env: { SARVAM_API_KEY: "secret", SARVAM_SPEAKER_TA_FEMALE: "simran_en_customer" },
        fetchImpl: fetchMock,
      },
    );
    expect(fallbackResponse.status).toBe(200);
    expect(fallbackResponse.headers.get("X-TTS-Speaker")).toBe("simran");
  });
});
