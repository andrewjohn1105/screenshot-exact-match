import type { Voice } from "./types";

export type VoiceEngineMode = "idle" | "sarvam" | "browser-fallback";

export interface SarvamFetchParams {
  text: string;
  languageCode: string;
  voice: Voice;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface SarvamFetchSuccess {
  audioData: ArrayBuffer;
  speaker: string;
  provider: string;
}

export class SarvamClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code = "SARVAM_REQUEST_FAILED") {
    super(message);
    this.name = "SarvamClientError";
    this.status = status;
    this.code = code;
  }
}

export async function fetchSarvamSpeech({
  text,
  languageCode,
  voice,
  signal,
  fetchImpl = fetch,
}: SarvamFetchParams): Promise<SarvamFetchSuccess> {
  const init: RequestInit = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      text,
      languageCode,
      voice,
    }),
  };
  if (signal) init.signal = signal;

  const response = await fetchImpl("/api/tts", init);

  if (!response.ok) {
    let message = `Voice server returned ${response.status}.`;
    let code = response.status === 503 ? "SARVAM_UNCONFIGURED" : "SARVAM_UPSTREAM_ERROR";
    try {
      const payload = (await response.json()) as { error?: unknown; code?: unknown };
      if (typeof payload.error === "string" && payload.error.length > 0) {
        message = payload.error;
      }
      if (typeof payload.code === "string" && payload.code.length > 0) {
        code = payload.code;
      }
    } catch {
      // Non-JSON error response
    }
    throw new SarvamClientError(message, response.status, code);
  }

  const audioData = await response.arrayBuffer();
  if (audioData.byteLength === 0) {
    throw new SarvamClientError("Voice server returned empty audio.", 502, "SARVAM_EMPTY_AUDIO");
  }

  return {
    audioData,
    speaker: response.headers.get("X-TTS-Speaker") ?? "sarvam-default",
    provider: response.headers.get("X-TTS-Provider") ?? "bulbul:v4-flash",
  };
}
