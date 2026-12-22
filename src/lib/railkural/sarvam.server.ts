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

export const MAX_TTS_TEXT_LENGTH = 2500;
export const MAX_TTS_REQUEST_BYTES = 16 * 1024; // 16 KB JSON cap before parsing
export const UPSTREAM_TTS_TIMEOUT_MS = 15_000;
export const DEFAULT_RATE_LIMIT_BURST = 25;
export const DEFAULT_RATE_LIMIT_PER_MINUTE = 30;
export const DEFAULT_PREPARSE_BURST = 60;
export const DEFAULT_PREPARSE_PER_MINUTE = 60;
export const MAX_RATE_LIMIT_BUCKETS = 512;

/**
 * Deployment limitation note:
 * The built-in token-bucket rate limiter and in-flight coalescing map run in-memory within a
 * single Node server instance (`nitro.preset: "node-server"`). Across horizontally scaled replicas
 * or stateless edge isolates, place a shared reverse-proxy/edge WAF limit in front of `/api/tts`
 * and enable `RAILKURAL_TRUST_PROXY=1` only when proxy forwarding headers are edge-sanitized.
 */
export const RATE_LIMIT_ARCHITECTURE_NOTE =
  "Single-instance bounded in-memory token bucket (25 burst, 30 req/min); deploy an edge/proxy limiter when scaling across multiple server instances.";

const BUCKET_TTL_MS = 10 * 60_000;
const MAX_UPSTREAM_AUDIO_BASE64_CHARS = 15 * 1024 * 1024;

// Strips non-printable C0/C1 control chars while preserving Tamil, Devanagari (Hindi), English, whitespace & punctuation.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

export function sanitizeTtsText(raw: string): string {
  return raw.replace(CONTROL_CHARS_REGEX, "").trim();
}

export const ttsRequestSchema = z.object({
  text: z
    .string()
    .transform(sanitizeTtsText)
    .pipe(
      z
        .string()
        .min(1, "Text is required.")
        .max(MAX_TTS_TEXT_LENGTH, `Text exceeds ${MAX_TTS_TEXT_LENGTH} characters.`),
    ),
  languageCode: z.enum(["ta-IN", "en-IN", "hi-IN"]),
  voice: z.enum(["male", "female"]),
  model: z.enum(["bulbul:v4-flash", "bulbul:v3"]).optional(),
  speaker: z.string().trim().min(1, "Speaker ID cannot be empty.").max(64).optional(),
});

export type TtsLanguageCode = z.infer<typeof ttsRequestSchema>["languageCode"];
export type TtsRequestPayload = z.infer<typeof ttsRequestSchema>;

const FORBIDDEN_OVERRIDE_KEYS = new Set([
  "endpoint",
  "upstreamurl",
  "targeturl",
  "url",
  "baseurl",
  "apikey",
  "api_key",
  "api_subscription_key",
  "sarvamapikey",
  "sarvam_api_key",
]);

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

export function redactSecrets(input: string, knownSecret?: string): string {
  let out = input;
  if (knownSecret && knownSecret.length >= 4) {
    out = out.split(knownSecret).join("[REDACTED]");
  }
  return out
    .replace(
      /api[-_]?subscription[-_]?key\s*[:=]\s*[^\s,;}"']+/gi,
      "api-subscription-key=[REDACTED]",
    )
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/\b(?:sk|rk|pk|sarvam)[-_][A-Za-z0-9_-]{8,}\b/g, "[REDACTED]");
}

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

  // bulbul:v4-flash enforces explicit allowlist membership by voice gender
  if (voice === "female") {
    return BULBUL_V4_KNOWN_FEMALE_SPEAKERS.has(normalized);
  }
  return BULBUL_V4_KNOWN_MALE_SPEAKERS.has(normalized);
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

export class SarvamRateLimitError extends Error {
  readonly status = 429;
  readonly code: string;
  readonly retryAfterSeconds: number;

  constructor(
    message = "Too many speech generation requests. Please wait before retrying.",
    retryAfterSeconds = 5,
    code = "TTS_RATE_LIMITED",
  ) {
    super(message);
    this.name = "SarvamRateLimitError";
    this.retryAfterSeconds = Math.max(1, Math.min(120, Math.ceil(retryAfterSeconds)));
    this.code = code;
  }
}

export class SarvamUpstreamError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds?: number;

  constructor(
    message: string,
    status = 502,
    code = "SARVAM_UPSTREAM_ERROR",
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "SarvamUpstreamError";
    this.status = status;
    this.code = code;
    if (retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = retryAfterSeconds;
    }
  }
}

export interface SarvamSynthesisResult {
  audio: Uint8Array;
  contentType: string;
  speaker: string;
  model: SarvamModelId;
  requestId?: string;
}

export interface RateLimitConfig {
  maxTokens?: number;
  refillPerMinute?: number;
  preParseMaxTokens?: number;
  preParsePerMinute?: number;
}

export interface SynthesizeOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
  trustProxy?: boolean;
  clientIp?: string;
  rateLimit?: RateLimitConfig;
}

export interface TtsServerDiagnostics {
  rejectedRequests: number;
  oversizedRequests: number;
  rateLimitedRequests: number;
  upstreamTimeouts: number;
  upstreamAuthErrors: number;
  upstreamQuotaErrors: number;
  upstreamFailures: number;
  deduplicatedRequests: number;
  abortedRequests: number;
  activeRateLimitBuckets: number;
  activeInFlightCount: number;
}

interface TokenBucket {
  tokens: number;
  lastRefillMs: number;
  lastSeenMs: number;
}

interface ServerInFlightEntry {
  controller: AbortController;
  waiters: Set<symbol>;
  settled: boolean;
  promise: Promise<SarvamSynthesisResult>;
}

const synthesisRateBuckets = new Map<string, TokenBucket>();
const preParseRateBuckets = new Map<string, TokenBucket>();
const serverInFlight = new Map<string, ServerInFlightEntry>();
const fetchImplIds = new WeakMap<object, number>();
let nextFetchImplId = 1;

const serverDiagnostics = {
  rejectedRequests: 0,
  oversizedRequests: 0,
  rateLimitedRequests: 0,
  upstreamTimeouts: 0,
  upstreamAuthErrors: 0,
  upstreamQuotaErrors: 0,
  upstreamFailures: 0,
  deduplicatedRequests: 0,
  abortedRequests: 0,
};

export function getSarvamServerDiagnostics(): TtsServerDiagnostics {
  return {
    ...serverDiagnostics,
    activeRateLimitBuckets: synthesisRateBuckets.size + preParseRateBuckets.size,
    activeInFlightCount: serverInFlight.size,
  };
}

export function __resetSarvamServerStateForTests(): void {
  synthesisRateBuckets.clear();
  preParseRateBuckets.clear();
  serverInFlight.clear();
  serverDiagnostics.rejectedRequests = 0;
  serverDiagnostics.oversizedRequests = 0;
  serverDiagnostics.rateLimitedRequests = 0;
  serverDiagnostics.upstreamTimeouts = 0;
  serverDiagnostics.upstreamAuthErrors = 0;
  serverDiagnostics.upstreamQuotaErrors = 0;
  serverDiagnostics.upstreamFailures = 0;
  serverDiagnostics.deduplicatedRequests = 0;
  serverDiagnostics.abortedRequests = 0;
}

function getFetchImplTag(fetchImpl: typeof fetch): number {
  let id = fetchImplIds.get(fetchImpl);
  if (!id) {
    id = nextFetchImplId++;
    fetchImplIds.set(fetchImpl, id);
  }
  return id;
}

function pruneBuckets(map: Map<string, TokenBucket>, nowMs: number): void {
  for (const [key, bucket] of map) {
    if (nowMs - bucket.lastSeenMs > BUCKET_TTL_MS) {
      map.delete(key);
    }
  }
  while (map.size >= MAX_RATE_LIMIT_BUCKETS) {
    let oldestKey: string | null = null;
    let oldestSeen = Infinity;
    for (const [key, bucket] of map) {
      if (bucket.lastSeenMs < oldestSeen) {
        oldestSeen = bucket.lastSeenMs;
        oldestKey = key;
      }
    }
    if (!oldestKey) break;
    map.delete(oldestKey);
  }
}

function consumeBucketToken(
  map: Map<string, TokenBucket>,
  bucketKey: string,
  maxTokens: number,
  refillPerMinute: number,
  nowMs = Date.now(),
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const cap = Math.max(1, maxTokens);
  const refillPerMs = Math.max(0.01, refillPerMinute) / 60_000;

  let bucket = map.get(bucketKey);
  if (!bucket) {
    pruneBuckets(map, nowMs);
    bucket = {
      tokens: cap,
      lastRefillMs: nowMs,
      lastSeenMs: nowMs,
    };
    map.set(bucketKey, bucket);
  } else {
    const elapsed = Math.max(0, nowMs - bucket.lastRefillMs);
    bucket.tokens = Math.min(cap, bucket.tokens + elapsed * refillPerMs);
    bucket.lastRefillMs = nowMs;
    bucket.lastSeenMs = nowMs;
  }

  if (bucket.tokens >= 1) {
    bucket.tokens -= 1;
    return { allowed: true };
  }

  const deficit = 1 - bucket.tokens;
  const waitMs = deficit / refillPerMs;
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.min(120, Math.ceil(waitMs / 1000))),
  };
}

function isTrustedProxyEnabled(
  env: Record<string, string | undefined>,
  explicit?: boolean,
): boolean {
  if (explicit !== undefined) return explicit;
  const raw = (env["RAILKURAL_TRUST_PROXY"] ?? env["TRUST_PROXY"] ?? "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

function sanitizeClientIdentifier(raw: string): string | null {
  const trimmed = raw.trim().slice(0, 64);
  if (!trimmed) return null;
  if (/^[a-fA-F0-9.:]{3,45}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return null;
}

function resolveClientBucketKey(
  request: Request,
  env: Record<string, string | undefined>,
  options: SynthesizeOptions,
): string {
  if (options.clientIp) {
    const clean = sanitizeClientIdentifier(options.clientIp);
    if (clean) return `ip:${clean}`;
  }

  if (isTrustedProxyEnabled(env, options.trustProxy)) {
    const cfIp = request.headers.get("cf-connecting-ip");
    if (cfIp) {
      const clean = sanitizeClientIdentifier(cfIp);
      if (clean) return `ip:${clean}`;
    }
    const realIp = request.headers.get("x-real-ip");
    if (realIp) {
      const clean = sanitizeClientIdentifier(realIp);
      if (clean) return `ip:${clean}`;
    }
    const forwardedFor = request.headers.get("x-forwarded-for");
    if (forwardedFor) {
      const firstHop = forwardedFor.split(",")[0] ?? "";
      const clean = sanitizeClientIdentifier(firstHop);
      if (clean) return `ip:${clean}`;
    }
    return "proxy-unknown";
  }

  // When not behind an explicitly trusted proxy, ignore all client-supplied forwarding headers.
  return "direct-client";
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

async function extractSafeUpstreamErrorInfo(
  response: Response,
  knownSecret?: string,
): Promise<{ message: string; isQuotaError: boolean }> {
  try {
    const text = (await response.text()).slice(0, 8192);
    if (!text) {
      return { message: `Sarvam TTS request failed (${response.status}).`, isQuotaError: false };
    }
    try {
      const json = JSON.parse(text) as {
        error?: { message?: string; code?: string } | string;
        message?: string;
        detail?: string;
      };
      let extracted = "";
      if (typeof json.error === "string") extracted = json.error;
      else if (
        json.error &&
        typeof json.error === "object" &&
        typeof json.error.message === "string"
      ) {
        extracted = json.error.message;
      } else if (typeof json.message === "string") {
        extracted = json.message;
      } else if (typeof json.detail === "string") {
        extracted = json.detail;
      }

      const combined = `${extracted} ${
        json.error && typeof json.error === "object" && typeof json.error.code === "string"
          ? json.error.code
          : ""
      }`;
      const isQuotaError = /quota|insufficient.*credit|credit.*exhaust|balance.*low/i.test(
        combined,
      );

      if (extracted) {
        return {
          message: redactSecrets(extracted.slice(0, 200), knownSecret),
          isQuotaError,
        };
      }
      return {
        message: `Sarvam TTS request failed (${response.status}).`,
        isQuotaError,
      };
    } catch {
      // Do not reflect raw non-JSON upstream HTML pages or stack traces back to clients
      return {
        message: `Sarvam TTS request failed (${response.status}).`,
        isQuotaError: /quota|insufficient.*credit|credit.*exhaust/i.test(text),
      };
    }
  } catch {
    return { message: `Sarvam TTS request failed (${response.status}).`, isQuotaError: false };
  }
}

function parseRetryAfterSeconds(headerValue: string | null): number {
  if (!headerValue) return 5;
  const parsed = Number(headerValue.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) return 5;
  return Math.max(1, Math.min(120, Math.ceil(parsed)));
}

function fingerprintSecret(secret: string): string {
  let h = 2166136261;
  for (let i = 0; i < secret.length; i++) {
    h ^= secret.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

function buildFlightKey(params: {
  text: string;
  languageCode: TtsLanguageCode;
  model: SarvamModelId;
  speaker: string;
  apiKey: string;
  fetchImpl: typeof fetch;
}): string {
  return JSON.stringify([
    params.languageCode,
    params.model,
    params.speaker,
    params.text.trim(),
    fingerprintSecret(params.apiKey),
    getFetchImplTag(params.fetchImpl),
  ]);
}

function isAbortLikeError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

function isIncomingRequestAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted || isAbortLikeError(error)) return true;
  if (!(error instanceof Error)) return false;
  const { code, cause } = error as { code?: unknown; cause?: unknown };
  if (code === "ERR_STREAM_PREMATURE_CLOSE") return true;
  const msg = error.message.trim().toLowerCase();
  if (msg === "aborted" || (code === "ECONNRESET" && msg.includes("aborted"))) {
    return true;
  }
  return cause !== undefined && cause !== error ? isIncomingRequestAbortError(cause) : false;
}

function createAbortError(message = "Request aborted"): DOMException {
  return new DOMException(message, "AbortError");
}

function raceFlightWithIndependentSignal(
  flight: ServerInFlightEntry,
  flightKey: string,
  callerSignal?: AbortSignal,
): Promise<SarvamSynthesisResult> {
  if (callerSignal?.aborted) {
    return Promise.reject(createAbortError("Caller aborted before awaiting synthesis"));
  }

  const waiterId = Symbol("tts-waiter");
  flight.waiters.add(waiterId);

  return new Promise<SarvamSynthesisResult>((resolve, reject) => {
    let cleaned = false;

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      flight.waiters.delete(waiterId);
      if (callerSignal) {
        callerSignal.removeEventListener("abort", onCallerAbort);
      }
    };

    const onCallerAbort = () => {
      cleanup();
      serverDiagnostics.abortedRequests += 1;
      if (flight.waiters.size === 0 && !flight.settled) {
        if (serverInFlight.get(flightKey) === flight) {
          serverInFlight.delete(flightKey);
        }
        flight.controller.abort(createAbortError("All active callers cancelled"));
      }
      reject(createAbortError("Client cancelled TTS request"));
    };

    if (callerSignal) {
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }

    flight.promise.then(
      (res) => {
        if (cleaned) return;
        cleanup();
        resolve({
          ...res,
          audio: new Uint8Array(res.audio),
        });
      },
      (err) => {
        if (cleaned) return;
        cleanup();
        reject(err);
      },
    );
  });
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

  if (options.signal?.aborted) {
    serverDiagnostics.abortedRequests += 1;
    throw createAbortError("Caller aborted before synthesis");
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const { model, speaker } = resolveModelAndSpeaker(input, env);
  const timeoutMs =
    typeof options.timeoutMs === "number" && options.timeoutMs > 0
      ? options.timeoutMs
      : UPSTREAM_TTS_TIMEOUT_MS;

  const flightKey = buildFlightKey({
    text: input.text,
    languageCode: input.languageCode,
    model,
    speaker,
    apiKey,
    fetchImpl,
  });

  const existingFlight = serverInFlight.get(flightKey);
  if (existingFlight && !existingFlight.controller.signal.aborted) {
    serverDiagnostics.deduplicatedRequests += 1;
    return raceFlightWithIndependentSignal(existingFlight, flightKey, options.signal);
  }

  const flightController = new AbortController();

  const executeUpstream = async (): Promise<SarvamSynthesisResult> => {
    const upstreamController = new AbortController();
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      upstreamController.abort(createAbortError("Upstream TTS timeout"));
    }, timeoutMs);

    const onFlightAbort = () => {
      upstreamController.abort(flightController.signal.reason ?? createAbortError());
    };
    flightController.signal.addEventListener("abort", onFlightAbort, { once: true });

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

    let response: Response;
    try {
      response = await fetchImpl(SARVAM_TTS_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-subscription-key": apiKey,
        },
        body: JSON.stringify(requestBody),
        signal: upstreamController.signal,
      });
    } catch (error) {
      if (timedOut) {
        serverDiagnostics.upstreamTimeouts += 1;
        throw new SarvamUpstreamError(
          "Voice synthesis service timed out. Please retry in a moment.",
          504,
          "SARVAM_TIMEOUT",
        );
      }
      if (flightController.signal.aborted || isAbortLikeError(error)) {
        throw createAbortError("Upstream synthesis aborted");
      }
      serverDiagnostics.upstreamFailures += 1;
      throw new SarvamUpstreamError(
        "Unable to reach voice synthesis service right now.",
        502,
        "SARVAM_NETWORK_ERROR",
      );
    } finally {
      clearTimeout(timer);
      flightController.signal.removeEventListener("abort", onFlightAbort);
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        serverDiagnostics.upstreamAuthErrors += 1;
        throw new SarvamUpstreamError(
          "Voice service credentials were rejected by the upstream provider.",
          502,
          "SARVAM_AUTH_ERROR",
        );
      }
      if (response.status === 429) {
        const retryAfter = parseRetryAfterSeconds(response.headers?.get("retry-after") ?? null);
        serverDiagnostics.upstreamFailures += 1;
        throw new SarvamUpstreamError(
          `Voice service is temporarily busy. Please wait ${retryAfter}s before trying again.`,
          429,
          "SARVAM_RATE_LIMITED",
          retryAfter,
        );
      }

      const errorInfo = await extractSafeUpstreamErrorInfo(response, apiKey);
      if (response.status === 402 || errorInfo.isQuotaError) {
        serverDiagnostics.upstreamQuotaErrors += 1;
        throw new SarvamUpstreamError(
          "Voice service quota or credits are exhausted. Cached announcements and offline speech still remain available.",
          402,
          "SARVAM_QUOTA_EXCEEDED",
        );
      }

      serverDiagnostics.upstreamFailures += 1;
      throw new SarvamUpstreamError(errorInfo.message, 502, "SARVAM_UPSTREAM_ERROR");
    }

    let payload: { request_id?: unknown; audios?: unknown };
    try {
      payload = (await response.json()) as { request_id?: unknown; audios?: unknown };
    } catch {
      serverDiagnostics.upstreamFailures += 1;
      throw new SarvamUpstreamError(
        "Voice synthesis service returned an unreadable response.",
        502,
      );
    }

    if (
      !Array.isArray(payload.audios) ||
      typeof payload.audios[0] !== "string" ||
      !payload.audios[0] ||
      payload.audios[0].length > MAX_UPSTREAM_AUDIO_BASE64_CHARS
    ) {
      serverDiagnostics.upstreamFailures += 1;
      throw new SarvamUpstreamError("Sarvam TTS returned an invalid or empty audio payload.", 502);
    }

    const audio = decodeBase64Audio(payload.audios[0]);
    if (audio.byteLength === 0) {
      serverDiagnostics.upstreamFailures += 1;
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
  };

  const upstreamPromise = executeUpstream();

  const flightEntry: ServerInFlightEntry = {
    controller: flightController,
    waiters: new Set<symbol>(),
    settled: false,
    promise: upstreamPromise.finally(() => {
      flightEntry.settled = true;
      if (serverInFlight.get(flightKey) === flightEntry) {
        serverInFlight.delete(flightKey);
      }
    }),
  };

  // Prevent unhandled rejection if all callers disconnect mid-flight
  flightEntry.promise.catch(() => undefined);

  serverInFlight.set(flightKey, flightEntry);
  return raceFlightWithIndependentSignal(flightEntry, flightKey, options.signal);
}

async function readBoundedJsonBody(
  request: Request,
  signal?: AbortSignal,
): Promise<
  | { ok: true; data: unknown }
  | { ok: false; aborted: true }
  | { ok: false; aborted?: false; status: number; code: string; error: string }
> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_TTS_REQUEST_BYTES) {
      serverDiagnostics.oversizedRequests += 1;
      return {
        ok: false,
        status: 413,
        code: "PAYLOAD_TOO_LARGE",
        error: `Request body exceeds the ${Math.round(MAX_TTS_REQUEST_BYTES / 1024)} KB limit.`,
      };
    }
  }

  let rawText = "";
  try {
    if (request.body && typeof request.body.getReader === "function") {
      const reader = request.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      while (true) {
        if (signal?.aborted) {
          void reader.cancel().catch(() => {});
          return { ok: false, aborted: true };
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_TTS_REQUEST_BYTES) {
          void reader.cancel().catch(() => {});
          serverDiagnostics.oversizedRequests += 1;
          return {
            ok: false,
            status: 413,
            code: "PAYLOAD_TOO_LARGE",
            error: `Request body exceeds the ${Math.round(MAX_TTS_REQUEST_BYTES / 1024)} KB limit.`,
          };
        }
        chunks.push(value);
      }

      const merged = new Uint8Array(totalBytes);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      rawText = new TextDecoder().decode(merged);
    } else {
      const buf = await request.arrayBuffer();
      if (buf.byteLength > MAX_TTS_REQUEST_BYTES) {
        serverDiagnostics.oversizedRequests += 1;
        return {
          ok: false,
          status: 413,
          code: "PAYLOAD_TOO_LARGE",
          error: `Request body exceeds the ${Math.round(MAX_TTS_REQUEST_BYTES / 1024)} KB limit.`,
        };
      }
      rawText = new TextDecoder().decode(buf);
    }
  } catch (error) {
    if (isIncomingRequestAbortError(error, signal)) {
      return { ok: false, aborted: true };
    }
    serverDiagnostics.rejectedRequests += 1;
    return {
      ok: false,
      status: 400,
      code: "INVALID_JSON",
      error: "Could not read JSON request body.",
    };
  }

  if (!rawText.trim()) {
    serverDiagnostics.rejectedRequests += 1;
    return {
      ok: false,
      status: 400,
      code: "INVALID_JSON",
      error: "Request body is empty.",
    };
  }

  try {
    const parsed = JSON.parse(rawText) as unknown;
    return { ok: true, data: parsed };
  } catch {
    serverDiagnostics.rejectedRequests += 1;
    return {
      ok: false,
      status: 400,
      code: "INVALID_JSON",
      error: "Invalid JSON request body.",
    };
  }
}

export async function handleTtsPostRequest(
  request: Request,
  options: SynthesizeOptions = {},
): Promise<Response> {
  const signal = options.signal ?? request.signal;
  if (signal?.aborted) {
    serverDiagnostics.abortedRequests += 1;
    return new Response(null, { status: 499, headers: { "Cache-Control": "no-store" } });
  }

  if (request.method && request.method.toUpperCase() !== "POST") {
    serverDiagnostics.rejectedRequests += 1;
    return Response.json(
      { error: "Method not allowed. Use POST.", code: "METHOD_NOT_ALLOWED" },
      { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store" } },
    );
  }

  const env = options.env ?? process.env;
  const bucketKey = resolveClientBucketKey(request, env, options);

  // Pre-parse flood guard protects parsing & memory from malformed bursts
  const preParseCheck = consumeBucketToken(
    preParseRateBuckets,
    bucketKey,
    options.rateLimit?.preParseMaxTokens ?? DEFAULT_PREPARSE_BURST,
    options.rateLimit?.preParsePerMinute ?? DEFAULT_PREPARSE_PER_MINUTE,
  );
  if (!preParseCheck.allowed) {
    serverDiagnostics.rateLimitedRequests += 1;
    return Response.json(
      {
        error: `Too many requests. Please retry in ${preParseCheck.retryAfterSeconds}s.`,
        code: "TTS_RATE_LIMITED",
      },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(preParseCheck.retryAfterSeconds),
        },
      },
    );
  }

  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (contentType && !contentType.includes("json") && !contentType.startsWith("text/plain")) {
    serverDiagnostics.rejectedRequests += 1;
    return Response.json(
      {
        error: "Unsupported Content-Type. Expected application/json.",
        code: "UNSUPPORTED_MEDIA_TYPE",
      },
      { status: 415, headers: { "Cache-Control": "no-store" } },
    );
  }

  const bodyResult = await readBoundedJsonBody(request, signal);
  if (!bodyResult.ok) {
    if (bodyResult.aborted) {
      serverDiagnostics.abortedRequests += 1;
      return new Response(null, { status: 499, headers: { "Cache-Control": "no-store" } });
    }
    return Response.json(
      { error: bodyResult.error, code: bodyResult.code },
      { status: bodyResult.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rawBody = bodyResult.data;
  if (rawBody === null || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    serverDiagnostics.rejectedRequests += 1;
    return Response.json(
      { error: "TTS request payload must be a JSON object.", code: "INVALID_INPUT" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  for (const key of Object.keys(rawBody)) {
    if (FORBIDDEN_OVERRIDE_KEYS.has(key.toLowerCase())) {
      serverDiagnostics.rejectedRequests += 1;
      return Response.json(
        {
          error:
            "Client-supplied upstream configuration or credential overrides are not permitted.",
          code: "UNTRUSTED_PARAMETER",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  const parsed = ttsRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    serverDiagnostics.rejectedRequests += 1;
    const issue = parsed.error.issues[0]?.message ?? "Invalid TTS request parameters.";
    return Response.json(
      { error: issue, code: "INVALID_INPUT" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  // Validate server configuration & speaker allowlist before consuming synthesis rate-limit tokens
  const apiKey = env["SARVAM_API_KEY"]?.trim();
  if (!apiKey) {
    return Response.json(
      { error: new SarvamConfigError().message, code: "SARVAM_UNCONFIGURED" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    resolveModelAndSpeaker(parsed.data, env);
  } catch (error) {
    if (error instanceof SarvamSpeakerError) {
      serverDiagnostics.rejectedRequests += 1;
      return Response.json(
        { error: error.message, code: error.code },
        { status: error.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    throw error;
  }

  const synthesisCheck = consumeBucketToken(
    synthesisRateBuckets,
    bucketKey,
    options.rateLimit?.maxTokens ?? DEFAULT_RATE_LIMIT_BURST,
    options.rateLimit?.refillPerMinute ?? DEFAULT_RATE_LIMIT_PER_MINUTE,
  );
  if (!synthesisCheck.allowed) {
    serverDiagnostics.rateLimitedRequests += 1;
    return Response.json(
      {
        error: `Speech generation rate limit reached. Please wait ${synthesisCheck.retryAfterSeconds}s before requesting more audio.`,
        code: "TTS_RATE_LIMITED",
      },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(synthesisCheck.retryAfterSeconds),
        },
      },
    );
  }

  try {
    const result = await synthesizeSarvamSpeech(parsed.data, {
      ...options,
      signal,
    });

    if (signal?.aborted) {
      serverDiagnostics.abortedRequests += 1;
      return new Response(null, { status: 499, headers: { "Cache-Control": "no-store" } });
    }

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
    if (isIncomingRequestAbortError(error, signal)) {
      serverDiagnostics.abortedRequests += 1;
      return new Response(null, { status: 499, headers: { "Cache-Control": "no-store" } });
    }
    if (error instanceof SarvamConfigError) {
      return Response.json(
        { error: error.message, code: error.code },
        { status: error.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (error instanceof SarvamSpeakerError) {
      serverDiagnostics.rejectedRequests += 1;
      return Response.json(
        { error: error.message, code: error.code },
        { status: error.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (error instanceof SarvamRateLimitError) {
      serverDiagnostics.rateLimitedRequests += 1;
      return Response.json(
        { error: error.message, code: error.code },
        {
          status: error.status,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(error.retryAfterSeconds),
          },
        },
      );
    }
    if (error instanceof SarvamUpstreamError) {
      const headers: Record<string, string> = { "Cache-Control": "no-store" };
      if (error.status === 429 && error.retryAfterSeconds) {
        headers["Retry-After"] = String(error.retryAfterSeconds);
      }
      return Response.json(
        { error: redactSecrets(error.message, apiKey), code: error.code },
        { status: error.status, headers },
      );
    }
    return Response.json(
      { error: "Failed to synthesize speech.", code: "TTS_INTERNAL_ERROR" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
