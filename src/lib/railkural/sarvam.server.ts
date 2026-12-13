import { z } from "zod";

import {
  BULBUL_V3_FEMALE_SPEAKERS,
  BULBUL_V3_MALE_SPEAKERS,
  FEMALE_AUDITION_CATALOG,
  type SarvamModelId,
} from "./speech-engine";
import type { Language, Voice } from "./types";

export const SARVAM_TTS_ENDPOINT = "https://api.sarvam.ai/text-to-speech";
export const SARVAM_TTS_MODEL: SarvamModelId = "bulbul:v4-flash";
export const SARVAM_AUDITION_MODEL: SarvamModelId = "bulbul:v3";
export const SARVAM_AUDITION_PACE = 0.9;
export const SARVAM_AUDITION_TEMPERATURE = 0.4;

export const ttsRequestSchema = z.object({
  text: z.string().trim().min(1, "Text is required.").max(2500, "Text exceeds 2500 characters."),
  languageCode: z.enum(["ta-IN", "en-IN", "hi-IN"]),
  voice: z.enum(["male", "female"]),
  model: z.enum(["bulbul:v4-flash", "bulbul:v3"]).optional(),
  speaker: z.string().trim().min(1, "Speaker ID cannot be empty.").max(64).optional(),
});

export type TtsLanguageCode = z.infer<typeof ttsRequestSchema>["languageCode"];
export type TtsRequestPayload = z.infer<typeof ttsRequestSchema>;

const LANGUAGE_SHORT_MAP: Record<TtsLanguageCode, Language> = {
  "ta-IN": "ta",
  "en-IN": "en",
  "hi-IN": "hi",
};

const DEFAULT_SPEAKERS: Record<TtsLanguageCode, Record<Voice, string>> = {
  "ta-IN": {
    male: "shubh_en_recovery",
    female: "simran_en_customer",
  },
  "en-IN": {
    male: "rohan_en_recovery",
    female: "simran_en_customer",
  },
  "hi-IN": {
    male: "shubh_hi_ecomm",
    female: "aparna_hi_customer",
  },
};

const BULBUL_V3_DEFAULT_SPEAKERS: Record<TtsLanguageCode, Record<Voice, string>> = {
  "ta-IN": {
    male: "vijay",
    female: "simran",
  },
  "en-IN": {
    male: "rohan",
    female: "simran",
  },
  "hi-IN": {
    male: "shubh",
    female: "simran",
  },
};

const BULBUL_V4_KNOWN_MALE_SPEAKERS = new Set([
  "aravind_ta_ads",
  "aravind_ta_suspense",
  "gokul_ta_narration",
  "vijay_ta_narration",
  "shubh_en_recovery",
  "rohan_en_recovery",
  "shubh_hi_ecomm",
  "shubh_enhi_ads",
  "shubh_enhi_customer",
  "shubh_enhi_banking",
]);

const BULBUL_V4_KNOWN_FEMALE_SPEAKERS = new Set([
  "simran_en_customer",
  "aparna_hi_customer",
  "ishita_hi_devotional",
  "simran_hi_conversation",
  "ritu_hi_customer",
  "shalini_enhi_customer",
  "shalini_enhi_companion",
  "simran_enhi_companion",
  "sanchita_enhi_companion",
]);

export function getSpeakerEnvOverride(
  languageCode: TtsLanguageCode,
  voice: Voice,
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  const shortLang = languageCode === "ta-IN" ? "TA" : languageCode === "hi-IN" ? "HI" : "EN";
  const envKey = `SARVAM_SPEAKER_${shortLang}_${voice.toUpperCase()}`;
  const override = env[envKey]?.trim();
  return override ? override : undefined;
}

export function resolveSarvamSpeaker(
  languageCode: TtsLanguageCode,
  voice: Voice,
  env: Record<string, string | undefined> = process.env,
): string {
  const override = getSpeakerEnvOverride(languageCode, voice, env);
  if (voice === "female") {
    if (
      override &&
      isSpeakerSupportedForModel(override, SARVAM_AUDITION_MODEL, languageCode, "female", {
        allowExtendedV3Female: true,
      })
    ) {
      return override.toLowerCase();
    }
    return BULBUL_V3_DEFAULT_SPEAKERS[languageCode].female;
  }
  return override || DEFAULT_SPEAKERS[languageCode].male;
}

export function isSpeakerSupportedForModel(
  speaker: string,
  model: SarvamModelId,
  languageCode: TtsLanguageCode,
  voice: Voice,
  options: { allowExtendedV3Female?: boolean } = {},
): boolean {
  const normalized = speaker.trim().toLowerCase();
  if (!normalized) return false;

  if (model === "bulbul:v3") {
    if (voice === "male") {
      return (BULBUL_V3_MALE_SPEAKERS as readonly string[]).includes(normalized);
    }
    const shortLang = LANGUAGE_SHORT_MAP[languageCode];
    const auditionIds = FEMALE_AUDITION_CATALOG[shortLang].map((item) => item.id);
    if (auditionIds.includes(normalized)) return true;
    if (options.allowExtendedV3Female) {
      return (BULBUL_V3_FEMALE_SPEAKERS as readonly string[]).includes(normalized);
    }
    return false;
  }

  // bulbul:v4-flash requires <name>_<lang>_<style> persona IDs
  if (!/^[a-z]+_[a-z]+_[a-z]+$/.test(normalized)) {
    return false;
  }
  if (voice === "female" && BULBUL_V4_KNOWN_MALE_SPEAKERS.has(normalized)) {
    return false;
  }
  if (voice === "male" && BULBUL_V4_KNOWN_FEMALE_SPEAKERS.has(normalized)) {
    return false;
  }
  return true;
}

export class SarvamConfigError extends Error {
  readonly status = 503;
  readonly code = "SARVAM_UNCONFIGURED";

  constructor(
    message = "Sarvam TTS is not configured on the server. Set SARVAM_API_KEY in the server environment.",
  ) {
    super(message);
    this.name = "SarvamConfigError";
  }
}

export class SarvamSpeakerError extends Error {
  readonly status = 400;
  readonly code = "UNSUPPORTED_SPEAKER";

  constructor(message: string) {
    super(message);
    this.name = "SarvamSpeakerError";
  }
}

export class SarvamUpstreamError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 502, code = "SARVAM_UPSTREAM_ERROR") {
    super(message);
    this.name = "SarvamUpstreamError";
    this.status = status;
    this.code = code;
  }
}

export interface SarvamSynthesisResult {
  audio: Uint8Array;
  contentType: string;
  speaker: string;
  model: SarvamModelId;
  requestId?: string;
}

export interface SynthesizeOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

function resolveModelAndSpeaker(
  input: TtsRequestPayload,
  env: Record<string, string | undefined>,
): { model: SarvamModelId; speaker: string } {
  const model: SarvamModelId =
    input.model ?? (input.voice === "female" ? SARVAM_AUDITION_MODEL : SARVAM_TTS_MODEL);

  if (input.speaker) {
    const requestedSpeaker = input.speaker.trim().toLowerCase();
    if (!isSpeakerSupportedForModel(requestedSpeaker, model, input.languageCode, input.voice)) {
      throw new SarvamSpeakerError(
        `Speaker "${input.speaker}" is not supported for model "${model}" (${input.languageCode}, ${input.voice}).`,
      );
    }
    return { model, speaker: requestedSpeaker };
  }

  if (model === "bulbul:v3") {
    const envOverride = getSpeakerEnvOverride(input.languageCode, input.voice, env);
    if (
      envOverride &&
      isSpeakerSupportedForModel(envOverride, model, input.languageCode, input.voice, {
        allowExtendedV3Female: true,
      })
    ) {
      return { model, speaker: envOverride.toLowerCase() };
    }
    return { model, speaker: BULBUL_V3_DEFAULT_SPEAKERS[input.languageCode][input.voice] };
  }

  // bulbul:v4-flash explicit alternative (or default male)
  const v4Override = getSpeakerEnvOverride(input.languageCode, input.voice, env);
  if (
    v4Override &&
    isSpeakerSupportedForModel(v4Override, model, input.languageCode, input.voice)
  ) {
    return { model, speaker: v4Override.toLowerCase() };
  }
  return {
    model,
    speaker: DEFAULT_SPEAKERS[input.languageCode][input.voice],
  };
}

function decodeBase64Audio(base64: string): Uint8Array {
  const cleaned = base64.includes(",") ? (base64.split(",").pop() ?? "") : base64;
  return Uint8Array.from(Buffer.from(cleaned.trim(), "base64"));
}

async function extractUpstreamErrorMessage(response: Response): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return `Sarvam TTS request failed (${response.status}).`;
    try {
      const json = JSON.parse(text) as {
        error?: { message?: string } | string;
        message?: string;
        detail?: string;
      };
      if (typeof json.error === "string") return json.error;
      if (json.error && typeof json.error === "object" && typeof json.error.message === "string") {
        return json.error.message;
      }
      if (typeof json.message === "string") return json.message;
      if (typeof json.detail === "string") return json.detail;
    } catch {
      return text.slice(0, 200);
    }
    return `Sarvam TTS request failed (${response.status}).`;
  } catch {
    return `Sarvam TTS request failed (${response.status}).`;
  }
}

export async function synthesizeSarvamSpeech(
  input: TtsRequestPayload,
  options: SynthesizeOptions = {},
): Promise<SarvamSynthesisResult> {
  const env = options.env ?? process.env;
  const apiKey = env["SARVAM_API_KEY"]?.trim();
  if (!apiKey) {
    throw new SarvamConfigError();
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const { model, speaker } = resolveModelAndSpeaker(input, env);
  const timeoutSignal = AbortSignal.timeout(15000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;

  const requestBody: Record<string, unknown> = {
    text: input.text,
    target_language_code: input.languageCode,
    model,
    speaker,
    pace: model === SARVAM_AUDITION_MODEL ? SARVAM_AUDITION_PACE : 0.94,
    speech_sample_rate: 24000,
    output_audio_codec: "wav",
    enable_preprocessing: true,
  };

  if (model === SARVAM_AUDITION_MODEL) {
    requestBody["temperature"] = SARVAM_AUDITION_TEMPERATURE;
  }

  const response = await fetchImpl(SARVAM_TTS_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-subscription-key": apiKey,
    },
    body: JSON.stringify(requestBody),
    signal,
  });

  if (!response.ok) {
    const message = await extractUpstreamErrorMessage(response);
    throw new SarvamUpstreamError(message, 502);
  }

  const payload = (await response.json()) as {
    request_id?: unknown;
    audios?: unknown;
  };

  if (
    !Array.isArray(payload.audios) ||
    typeof payload.audios[0] !== "string" ||
    !payload.audios[0]
  ) {
    throw new SarvamUpstreamError("Sarvam TTS returned an empty audio payload.", 502);
  }

  const audio = decodeBase64Audio(payload.audios[0]);
  if (audio.byteLength === 0) {
    throw new SarvamUpstreamError("Sarvam TTS returned invalid base64 audio.", 502);
  }

  const result: SarvamSynthesisResult = {
    audio,
    contentType: "audio/wav",
    speaker,
    model,
  };
  if (typeof payload.request_id === "string" && payload.request_id.length > 0) {
    result.requestId = payload.request_id;
  }
  return result;
}

export async function handleTtsPostRequest(
  request: Request,
  options: SynthesizeOptions = {},
): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return Response.json(
      { error: "Invalid JSON request body.", code: "INVALID_JSON" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const parsed = ttsRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]?.message ?? "Invalid TTS request parameters.";
    return Response.json(
      { error: issue, code: "INVALID_INPUT" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const result = await synthesizeSarvamSpeech(parsed.data, {
      ...options,
      signal: options.signal ?? request.signal,
    });
    const headers: Record<string, string> = {
      "Content-Type": result.contentType,
      "Cache-Control": "no-store",
      "X-TTS-Provider": result.model,
      "X-TTS-Speaker": result.speaker,
    };
    if (result.requestId) {
      headers["X-TTS-Request-Id"] = result.requestId;
    }
    const body = new Uint8Array(result.audio.byteLength);
    body.set(result.audio);
    return new Response(body, { status: 200, headers });
  } catch (error) {
    if (error instanceof SarvamConfigError) {
      return Response.json(
        { error: error.message, code: error.code },
        { status: error.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (error instanceof SarvamSpeakerError) {
      return Response.json(
        { error: error.message, code: error.code },
        { status: error.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (error instanceof SarvamUpstreamError) {
      return Response.json(
        { error: error.message, code: error.code },
        { status: error.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    const message = error instanceof Error ? error.message : "Failed to synthesize speech.";
    return Response.json(
      { error: message, code: "TTS_INTERNAL_ERROR" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
