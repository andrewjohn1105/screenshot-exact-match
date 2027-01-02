import {
  computeTtsCacheKey,
  getCachedAudio,
  isTtsCacheSupported,
  LOCKED_TTS_CONFIG,
  putCachedAudio,
  resolveCanonicalTtsSettings,
  shortLanguageFromCode,
  type TtsCacheWriteResult,
} from "./audio-cache";
import { prepareSpeechTextForTts } from "./pronunciation";
import { isNavigatorOffline, reportNetworkFailure, reportNetworkSuccess } from "./pwa";
import type { Language, Voice } from "./types";
import { synthesizeOfflineNeuralSpeech } from "./offline-neural-tts";

export type VoiceEngineMode =
  | "idle"
  | "sarvam"
  | "offline-neural"
  | "offline-basic"
  | "browser-fallback";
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
  useCache?: boolean;
}

export interface SarvamFetchSuccess {
  audioData: ArrayBuffer;
  speaker: string;
  provider: string;
  cacheStatus: "hit" | "miss";
  cacheKey?: string;
  cacheWriteResult?: TtsCacheWriteResult;
}

export class SarvamClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds?: number;

  constructor(
    message: string,
    status: number,
    code = "SARVAM_REQUEST_FAILED",
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "SarvamClientError";
    this.status = status;
    this.code = code;
    if (retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = retryAfterSeconds;
    }
  }
}

export const OFFLINE_CACHE_MISS_MESSAGE =
  "Sarvam is unavailable and this announcement is not cached yet. RailKural will try its local neural voice, then browser speech.";

const inFlightRequests = new Map<string, Promise<SarvamFetchSuccess>>();
const offlineInFlightRequests = new Map<string, Promise<OfflineNeuralFetchSuccess>>();

const SARVAM_QUOTA_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const SARVAM_CONFIGURATION_COOLDOWN_MS = 30 * 60 * 1000;
let sarvamDisabledUntil = 0;
let sarvamDisabledCode: string | null = null;

export function __resetSarvamAvailabilityForTests(): void {
  sarvamDisabledUntil = 0;
  sarvamDisabledCode = null;
}

function getSarvamCircuitBreakerError(): SarvamClientError | null {
  if (!sarvamDisabledUntil || Date.now() >= sarvamDisabledUntil) {
    sarvamDisabledUntil = 0;
    sarvamDisabledCode = null;
    return null;
  }

  const code = sarvamDisabledCode ?? "SARVAM_UNAVAILABLE";
  const message =
    code === "SARVAM_QUOTA_EXCEEDED"
      ? "Sarvam credits are exhausted. RailKural is using local voice fallbacks until the service is re-enabled."
      : "Sarvam is not configured or its credentials need attention. RailKural is using local voice fallbacks.";
  return new SarvamClientError(message, 503, code);
}

export function __clearInFlightTtsRequestsForTests(): void {
  inFlightRequests.clear();
  offlineInFlightRequests.clear();
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Request aborted", "AbortError");
  }
}

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException("Request aborted", "AbortError"));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException("Request aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

export function parseRetryAfterHeader(
  headerValue: string | null,
  nowMs = Date.now(),
): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  const parsedSeconds = Number(trimmed);
  if (Number.isFinite(parsedSeconds) && parsedSeconds > 0) {
    return Math.max(1, Math.min(120, Math.ceil(parsedSeconds)));
  }

  const retryAtMs = Date.parse(trimmed);
  if (!Number.isFinite(retryAtMs)) return undefined;
  const waitSeconds = Math.ceil((retryAtMs - nowMs) / 1000);
  return Math.max(1, Math.min(120, waitSeconds));
}

function isLikelyNetworkError(error: unknown): boolean {
  if (isAbortError(error)) return false;
  if (error instanceof TypeError) return true;
  if (error instanceof Error) {
    return /failed to fetch|networkerror|load failed|network request failed/i.test(error.message);
  }
  return false;
}

export async function fetchSarvamSpeech({
  text,
  languageCode,
  signal,
  fetchImpl = fetch,
  useCache = true,
}: SarvamFetchParams): Promise<SarvamFetchSuccess> {
  throwIfAborted(signal);

  const spokenText = prepareSpeechTextForTts(text, languageCode) || text.trim();

  const canonicalSettings = resolveCanonicalTtsSettings({
    languageCode,
    voice: LOCKED_TTS_CONFIG.voice,
    model: LOCKED_TTS_CONFIG.model,
    speaker: LOCKED_TTS_CONFIG.speaker,
  });
  const cacheActive = useCache && isTtsCacheSupported();
  let cacheKey: string | undefined;

  // 1. Check bounded IndexedDB audio cache first when supported
  if (cacheActive) {
    cacheKey = await computeTtsCacheKey({
      text: spokenText,
      settings: canonicalSettings,
    });
    throwIfAborted(signal);

    const cached = await getCachedAudio(cacheKey);
    throwIfAborted(signal);
    if (cached) {
      return {
        audioData: cached.audioData.slice(0),
        speaker: cached.speaker,
        provider: cached.provider,
        cacheStatus: "hit",
        cacheKey,
      };
    }

    // 2. Deduplicate identical in-flight network requests
    const existingFlight = inFlightRequests.get(cacheKey);
    if (existingFlight) {
      try {
        const shared = await raceWithAbort(existingFlight, signal);
        return {
          ...shared,
          audioData: shared.audioData.slice(0),
        };
      } catch (err) {
        // If our own signal aborted or error was non-abort, propagate;
        // if first caller aborted while we are still active, fall through to issue our own fetch.
        throwIfAborted(signal);
        if (!isAbortError(err)) {
          throw err;
        }
      }
    }
  }

  // Cached Sarvam audio is checked above even while the provider circuit is open.
  const circuitBreakerError = getSarvamCircuitBreakerError();
  if (circuitBreakerError) throw circuitBreakerError;

  // 3. Fail fast with explicit offline guidance if offline on cache miss
  if (isNavigatorOffline()) {
    reportNetworkFailure();
    throw new SarvamClientError(OFFLINE_CACHE_MISS_MESSAGE, 503, "OFFLINE_CACHE_MISS");
  }

  const executeNetworkFetch = async (requestSignal?: AbortSignal): Promise<SarvamFetchSuccess> => {
    const payload = {
      text: spokenText,
      languageCode,
    };

    const init: RequestInit = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    };
    if (requestSignal) init.signal = requestSignal;

    let response: Response;
    try {
      response = await fetchImpl("/api/tts", init);
    } catch (error) {
      if (isAbortError(error)) throw error;
      if (isNavigatorOffline()) {
        reportNetworkFailure();
        throw new SarvamClientError(OFFLINE_CACHE_MISS_MESSAGE, 503, "OFFLINE_CACHE_MISS");
      }
      if (isLikelyNetworkError(error)) {
        reportNetworkFailure();
        throw new SarvamClientError(
          "Could not connect to the RailKural voice service. Check your internet connection and try again.",
          503,
          "TTS_NETWORK_ERROR",
        );
      }
      throw error;
    }

    if (!response.ok) {
      let message = `Voice server returned ${response.status}.`;
      let code =
        response.status === 503
          ? "SARVAM_UNCONFIGURED"
          : response.status === 429
            ? "TTS_RATE_LIMITED"
            : response.status === 402
              ? "SARVAM_QUOTA_EXCEEDED"
              : response.status === 504
                ? "SARVAM_TIMEOUT"
                : response.status === 413
                  ? "PAYLOAD_TOO_LARGE"
                  : "SARVAM_UPSTREAM_ERROR";

      const retryAfterSeconds = parseRetryAfterHeader(response.headers?.get("retry-after") ?? null);

      try {
        const errPayload = (await response.json()) as { error?: unknown; code?: unknown };
        if (typeof errPayload.error === "string" && errPayload.error.length > 0) {
          message = errPayload.error;
        }
        if (typeof errPayload.code === "string" && errPayload.code.length > 0) {
          code = errPayload.code;
        }
      } catch {
        // Non-JSON error response
      }

      if (code === "SARVAM_QUOTA_EXCEEDED") {
        sarvamDisabledUntil = Date.now() + SARVAM_QUOTA_COOLDOWN_MS;
        sarvamDisabledCode = code;
      } else if (code === "SARVAM_AUTH_ERROR") {
        sarvamDisabledUntil = Date.now() + SARVAM_CONFIGURATION_COOLDOWN_MS;
        sarvamDisabledCode = code;
      }

      throw new SarvamClientError(message, response.status, code, retryAfterSeconds);
    }

    reportNetworkSuccess();

    const audioData = await response.arrayBuffer();
    if (audioData.byteLength === 0) {
      throw new SarvamClientError("Voice server returned empty audio.", 502, "SARVAM_EMPTY_AUDIO");
    }

    const resolvedSpeaker = response.headers.get("X-TTS-Speaker") ?? canonicalSettings.speaker;
    const resolvedProvider = response.headers.get("X-TTS-Provider") ?? canonicalSettings.model;

    let cacheWriteResult: TtsCacheWriteResult | undefined;
    if (cacheActive && cacheKey) {
      cacheWriteResult = await putCachedAudio({
        key: cacheKey,
        language: shortLanguageFromCode(languageCode),
        voicePersona: resolvedSpeaker,
        audioData,
        speaker: resolvedSpeaker,
        provider: resolvedProvider,
        settings: canonicalSettings,
      });
    }

    return {
      audioData,
      speaker: resolvedSpeaker,
      provider: resolvedProvider,
      cacheStatus: "miss",
      ...(cacheKey ? { cacheKey } : {}),
      ...(cacheWriteResult ? { cacheWriteResult } : {}),
    };
  };

  if (!cacheActive || !cacheKey) {
    return executeNetworkFetch(signal);
  }

  const flightPromise = executeNetworkFetch(signal).finally(() => {
    if (inFlightRequests.get(cacheKey!) === flightPromise) {
      inFlightRequests.delete(cacheKey!);
    }
  });
  inFlightRequests.set(cacheKey, flightPromise);

  const resolved = await flightPromise;
  return {
    ...resolved,
    audioData: resolved.audioData.slice(0),
  };
}

export interface OfflineNeuralFetchParams {
  text: string;
  languageCode: string;
  signal?: AbortSignal;
  useCache?: boolean;
  onProgress?: (progress: {
    percent?: number;
    loaded?: number;
    total?: number;
    file?: string;
    status?: string;
  }) => void;
}

export interface OfflineNeuralFetchSuccess {
  audioData: ArrayBuffer;
  speaker: string;
  provider: "ninada:onnx" | "ninada:klatt";
  cacheStatus: "hit" | "miss";
  cacheKey?: string;
  cacheWriteResult?: TtsCacheWriteResult;
}

function localVoiceSettings(languageCode: string, model: "ninada:onnx" | "ninada:klatt") {
  return resolveCanonicalTtsSettings({
    languageCode,
    voice: "female",
    model,
    speaker: "ninada-female",
    pace: 1,
    temperature: null,
    speechSampleRate: 24000,
    outputAudioCodec: "wav",
    enablePreprocessing: true,
  });
}

/**
 * Uses the on-device Ninada ONNX voice first. Its own zero-dependency Klatt
 * synthesizer is retained as a last local option if model loading is unavailable.
 */
export async function fetchOfflineNeuralSpeech({
  text,
  languageCode,
  signal,
  useCache = true,
  onProgress,
}: OfflineNeuralFetchParams): Promise<OfflineNeuralFetchSuccess> {
  throwIfAborted(signal);
  const spokenText = prepareSpeechTextForTts(text, languageCode) || text.trim();
  const cacheActive = useCache && isTtsCacheSupported();
  const neuralSettings = localVoiceSettings(languageCode, "ninada:onnx");
  const neuralCacheKey = cacheActive
    ? await computeTtsCacheKey({ text: spokenText, settings: neuralSettings })
    : undefined;
  throwIfAborted(signal);

  if (cacheActive && neuralCacheKey) {
    const cachedNeural = await getCachedAudio(neuralCacheKey);
    throwIfAborted(signal);
    if (cachedNeural) {
      return {
        audioData: cachedNeural.audioData.slice(0),
        speaker: cachedNeural.speaker,
        provider: "ninada:onnx",
        cacheStatus: "hit",
        cacheKey: neuralCacheKey,
      };
    }

    if (isNavigatorOffline()) {
      const basicSettings = localVoiceSettings(languageCode, "ninada:klatt");
      const basicCacheKey = await computeTtsCacheKey({
        text: spokenText,
        settings: basicSettings,
      });
      const cachedBasic = await getCachedAudio(basicCacheKey);
      throwIfAborted(signal);
      if (cachedBasic) {
        return {
          audioData: cachedBasic.audioData.slice(0),
          speaker: cachedBasic.speaker,
          provider: "ninada:klatt",
          cacheStatus: "hit",
          cacheKey: basicCacheKey,
        };
      }
    }

    const existingFlight = offlineInFlightRequests.get(neuralCacheKey);
    if (existingFlight) {
      const shared = await raceWithAbort(existingFlight, signal);
      return { ...shared, audioData: shared.audioData.slice(0) };
    }
  }

  const synthesize = async (): Promise<OfflineNeuralFetchSuccess> => {
    const generated = await synthesizeOfflineNeuralSpeech({
      text: spokenText,
      languageCode,
      signal,
      onProgress,
    });
    throwIfAborted(signal);

    const settings = localVoiceSettings(languageCode, generated.provider);
    const cacheKey = cacheActive
      ? await computeTtsCacheKey({ text: spokenText, settings })
      : undefined;
    let cacheWriteResult: TtsCacheWriteResult | undefined;

    if (cacheActive && cacheKey) {
      cacheWriteResult = await putCachedAudio({
        key: cacheKey,
        language: shortLanguageFromCode(languageCode),
        voicePersona: generated.speaker,
        audioData: generated.audioData,
        speaker: generated.speaker,
        provider: generated.provider,
        settings,
      });
    }

    return {
      audioData: generated.audioData,
      speaker: generated.speaker,
      provider: generated.provider,
      cacheStatus: "miss",
      ...(cacheKey ? { cacheKey } : {}),
      ...(cacheWriteResult ? { cacheWriteResult } : {}),
    };
  };

  if (!cacheActive || !neuralCacheKey) return synthesize();

  const flightPromise = synthesize().finally(() => {
    if (offlineInFlightRequests.get(neuralCacheKey) === flightPromise) {
      offlineInFlightRequests.delete(neuralCacheKey);
    }
  });
  offlineInFlightRequests.set(neuralCacheKey, flightPromise);
  const resolved = await raceWithAbort(flightPromise, signal);
  return { ...resolved, audioData: resolved.audioData.slice(0) };
}
