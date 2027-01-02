export interface SpeechProviderAudio {
  audioData: ArrayBuffer;
  speaker: string;
  provider: string;
  cacheStatus: "hit" | "miss";
  cacheKey?: string;
}
export class HybridTtsFallbackError extends Error {
  readonly primaryError: unknown;
  readonly fallbackError: unknown;
  constructor(primaryError: unknown, fallbackError: unknown) {
    const p = primaryError instanceof Error ? primaryError.message : String(primaryError);
    const f = fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
    super(`Sarvam unavailable: ${p}. Offline neural voice unavailable: ${f}.`);
    this.name = "HybridTtsFallbackError";
    this.primaryError = primaryError;
    this.fallbackError = fallbackError;
  }
}
function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  );
}
function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Request aborted", "AbortError");
}
export async function fetchHybridSpeech<
  Primary extends SpeechProviderAudio,
  Fallback extends SpeechProviderAudio,
>(options: {
  signal?: AbortSignal;
  primary: () => Promise<Primary>;
  fallback: () => Promise<Fallback>;
}): Promise<
  | { provider: "sarvam"; result: Primary }
  | { provider: "offline-neural"; result: Fallback; primaryError: unknown }
> {
  throwIfAborted(options.signal);
  try {
    return { provider: "sarvam", result: await options.primary() };
  } catch (primaryError) {
    if (isAbortError(primaryError) || options.signal?.aborted) {
      throw new DOMException("Request aborted", "AbortError");
    }
    try {
      throwIfAborted(options.signal);
      return { provider: "offline-neural", result: await options.fallback(), primaryError };
    } catch (fallbackError) {
      if (isAbortError(fallbackError) || options.signal?.aborted) {
        throw new DOMException("Request aborted", "AbortError");
      }
      throw new HybridTtsFallbackError(primaryError, fallbackError);
    }
  }
}
