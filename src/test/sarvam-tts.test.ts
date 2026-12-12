import { describe, expect, it, vi } from "vitest";

import {
  handleTtsPostRequest,
  resolveSarvamSpeaker,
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

  it("calls Sarvam Bulbul V4 Flash for ta-IN, en-IN and hi-IN with male/female speakers and decodes WAV audio", async () => {
    const sampleWavBytes = Uint8Array.from([82, 73, 70, 70, 1, 2, 3, 4]);
    const base64Audio = Buffer.from(sampleWavBytes).toString("base64");

    const cases = [
      { languageCode: "ta-IN", voice: "female", text: "வண்டி எண் ஒன்று இரண்டு ஆறு மூன்று ஒன்று." },
      { languageCode: "en-IN", voice: "male", text: "Train number one two six three one." },
      { languageCode: "hi-IN", voice: "female", text: "गाड़ी संख्या एक दो छह तीन एक।" },
    ] as const;

    for (const testCase of cases) {
      const fetchMock = vi.fn(async () => {
        return new Response(JSON.stringify({ request_id: "req-123", audios: [base64Audio] }), {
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
      expect(response.headers.get("X-TTS-Provider")).toBe(SARVAM_TTS_MODEL);
      expect(response.headers.get("X-TTS-Speaker")).toBe(
        resolveSarvamSpeaker(testCase.languageCode, testCase.voice, {}),
      );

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
      expect(sentPayload["model"]).toBe(SARVAM_TTS_MODEL);
      expect(sentPayload["output_audio_codec"]).toBe("wav");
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
});
