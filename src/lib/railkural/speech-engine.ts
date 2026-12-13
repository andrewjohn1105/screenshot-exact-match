import type { Language, Voice } from "./types";

export type VoiceEngineMode = "idle" | "sarvam" | "browser-fallback";
export type SarvamModelId = "bulbul:v4-flash" | "bulbul:v3";

export interface FemaleAuditionOption {
  id: string;
  label: string;
  styleHint: string;
}

export const FEMALE_AUDITION_CATALOG: Record<Language, readonly FemaleAuditionOption[]> = {
  ta: [
    { id: "simran", label: "Simran", styleHint: "Rich & Mature" },
    { id: "kavitha", label: "Kavitha", styleHint: "Graceful & Articulate" },
    { id: "ishita", label: "Ishita", styleHint: "Polished & Articulate" },
    { id: "roopa", label: "Roopa", styleHint: "Gentle & Soothing" },
  ],
  en: [
    { id: "simran", label: "Simran", styleHint: "Rich & Mature" },
    { id: "ishita", label: "Ishita", styleHint: "Polished & Articulate" },
    { id: "kavitha", label: "Kavitha", styleHint: "Graceful & Articulate" },
  ],
  hi: [
    { id: "simran", label: "Simran", styleHint: "Rich & Mature" },
    { id: "kavitha", label: "Kavitha", styleHint: "Graceful & Articulate" },
    { id: "roopa", label: "Roopa", styleHint: "Gentle & Soothing" },
  ],
};

export const BULBUL_V3_FEMALE_SPEAKERS = [
  "kavitha",
  "simran",
  "ishita",
  "roopa",
  "kavya",
  "shruti",
  "rupali",
  "suhani",
  "priya",
  "pooja",
  "ritu",
  "neha",
  "shreya",
  "tanya",
] as const;

export const BULBUL_V3_MALE_SPEAKERS = [
  "shubh",
  "aditya",
  "rahul",
  "rohan",
  "amit",
  "dev",
  "ratan",
  "varun",
  "manan",
  "sumit",
  "kabir",
  "aayan",
  "ashutosh",
  "advait",
  "anand",
  "tarun",
  "sunny",
  "mani",
  "gokul",
  "vijay",
  "mohit",
  "rehan",
  "soham",
] as const;

export interface SarvamFetchParams {
  text: string;
  languageCode: string;
  voice: Voice;
  model?: SarvamModelId;
  speaker?: string;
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
  model,
  speaker,
  signal,
  fetchImpl = fetch,
}: SarvamFetchParams): Promise<SarvamFetchSuccess> {
  const payload: {
    text: string;
    languageCode: string;
    voice: Voice;
    model?: SarvamModelId;
    speaker?: string;
  } = {
    text,
    languageCode,
    voice,
  };
  if (model) payload.model = model;
  if (speaker) payload.speaker = speaker;

  const init: RequestInit = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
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
