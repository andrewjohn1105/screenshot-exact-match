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
  "You are offline and this announcement audio is not cached locally yet. Live Sarvam TTS requires an internet connection — previously cached announcements, the TRAN intro chime, and .txt script export still work offline. Connect to the internet and retry.";

const inFlightRequests = new Map<string, Promise<SarvamFetchSuccess>>();

export function __clearInFlightTtsRequestsForTests(): void {
  inFlightRequests.clear();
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

      const retryAfterSeconds = parseRetryAfterHeader(
        response.headers?.get("retry-after") ?? null,
      );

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
