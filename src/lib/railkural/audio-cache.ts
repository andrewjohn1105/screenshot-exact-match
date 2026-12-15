import type { SarvamModelId } from "./speech-engine";
import type { Language, Voice } from "./types";

export const TTS_CACHE_DB_NAME = "railkural-tts-cache";
export const TTS_CACHE_DB_VERSION = 1;
export const TTS_CACHE_STORE_NAME = "tts-audio";

export const DEFAULT_AUDIO_CACHE_MAX_MB = 100;
export const MIN_AUDIO_CACHE_MAX_MB = 20;
export const MAX_AUDIO_CACHE_MAX_MB = 500;
export const AUDIO_CACHE_MB_PRESETS = [50, 100, 200] as const;
export const MAX_TTS_CACHE_ENTRY_BYTES = 10 * 1024 * 1024; // 10 MB

export const SARVAM_V3_PACE = 0.9;
export const SARVAM_V3_TEMPERATURE = 0.4;
export const SARVAM_V4_PACE = 0.94;
export const SARVAM_SAMPLE_RATE = 24000;
export const SARVAM_AUDIO_CODEC = "wav";

export interface TtsSynthesisSettings {
  languageCode: string;
  voice: Voice;
  model: SarvamModelId;
  speaker: string;
  pace: number;
  temperature: number | null;
  speechSampleRate: number;
  outputAudioCodec: string;
  enablePreprocessing: boolean;
}

export interface CachedTtsAudioEntry {
  key: string;
  language: Language;
  voicePersona: string;
  audioFormat: string;
  audioData: ArrayBuffer;
  speaker: string;
  provider: string;
  createdAt: number;
  lastUsedAt: number;
  sizeBytes: number;
  settings: TtsSynthesisSettings;
}

export interface TtsCacheHit {
  key: string;
  audioData: ArrayBuffer;
  speaker: string;
  provider: string;
  entry: CachedTtsAudioEntry;
}

export interface TtsCacheWriteResult {
  cached: boolean;
  reason?: "ENTRY_TOO_LARGE" | "EMPTY_AUDIO" | "QUOTA_EXCEEDED" | "UNAVAILABLE";
  evictedCount: number;
}

export interface AudioCacheStats {
  entryCount: number;
  totalBytes: number;
  maxBytes: number;
  supported: boolean;
}

type CacheChangeListener = () => void;
const cacheListeners = new Set<CacheChangeListener>();

let configuredMaxBytes = DEFAULT_AUDIO_CACHE_MAX_MB * 1024 * 1024;

export function setConfiguredAudioCacheMaxMb(maxMb: number): number {
  const clamped = Math.max(
    MIN_AUDIO_CACHE_MAX_MB,
    Math.min(MAX_AUDIO_CACHE_MAX_MB, Math.round(maxMb || DEFAULT_AUDIO_CACHE_MAX_MB)),
  );
  configuredMaxBytes = clamped * 1024 * 1024;
  return configuredMaxBytes;
}

export function getConfiguredAudioCacheMaxBytes(): number {
  return configuredMaxBytes;
}

export function subscribeAudioCacheChanges(listener: CacheChangeListener): () => void {
  cacheListeners.add(listener);
  return () => {
    cacheListeners.delete(listener);
  };
}

function notifyCacheChanged(): void {
  for (const listener of cacheListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function shortLanguageFromCode(code: string): Language {
  if (code === "ta-IN") return "ta";
  if (code === "hi-IN") return "hi";
  return "en";
}

export function resolveCanonicalTtsSettings(input: {
  languageCode: string;
  voice: Voice;
  model?: SarvamModelId | undefined;
  speaker?: string | undefined;
}): TtsSynthesisSettings {
  const model: SarvamModelId =
    input.model ?? (input.voice === "female" ? "bulbul:v3" : "bulbul:v4-flash");

  const defaultSpeaker =
    model === "bulbul:v3"
      ? input.voice === "female"
        ? "simran"
        : `default-v3-${input.languageCode}`
      : input.voice === "female"
        ? `default-v4-female-${input.languageCode}`
        : `default-v4-male-${input.languageCode}`;

  const speaker =
    typeof input.speaker === "string" && input.speaker.trim().length > 0
      ? input.speaker.trim().toLowerCase()
      : defaultSpeaker;

  return {
    languageCode: input.languageCode,
    voice: input.voice,
    model,
    speaker,
    pace: model === "bulbul:v3" ? SARVAM_V3_PACE : SARVAM_V4_PACE,
    temperature: model === "bulbul:v3" ? SARVAM_V3_TEMPERATURE : null,
    speechSampleRate: SARVAM_SAMPLE_RATE,
    outputAudioCodec: SARVAM_AUDIO_CODEC,
    enablePreprocessing: true,
  };
}

function fallbackDeterministicHash(input: string): string {
  // Dual 32-bit FNV-1a / DJB2 mix for deterministic key fallback when WebCrypto Subtle is absent
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2, 33) ^ c;
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}_${input.length.toString(16)}`;
}

export async function computeTtsCacheKey(input: {
  text: string;
  settings: TtsSynthesisSettings;
}): Promise<string> {
  const normalizedText = input.text.trim();
  const canonicalPayload = JSON.stringify([
    1,
    normalizedText,
    input.settings.languageCode,
    input.settings.voice,
    input.settings.model,
    input.settings.speaker,
    input.settings.pace,
    input.settings.temperature,
    input.settings.speechSampleRate,
    input.settings.outputAudioCodec,
    input.settings.enablePreprocessing,
  ]);

  try {
    const subtle = typeof globalThis !== "undefined" ? globalThis.crypto?.subtle : undefined;
    if (subtle && typeof TextEncoder !== "undefined") {
      const encoded = new TextEncoder().encode(canonicalPayload);
      const digest = await subtle.digest("SHA-256", encoded);
      const bytes = new Uint8Array(digest);
      let hex = "";
      for (let i = 0; i < bytes.length; i++) {
        hex += (bytes[i] ?? 0).toString(16).padStart(2, "0");
      }
      return `tts-v1:${hex}`;
    }
  } catch {
    // Fall back when WebCrypto Subtle is restricted
  }

  return `tts-v1:${fallbackDeterministicHash(canonicalPayload)}`;
}

function getIndexedDbFactory(): IDBFactory | null {
  if (typeof globalThis === "undefined") return null;
  try {
    return (globalThis as { indexedDB?: IDBFactory }).indexedDB ?? null;
  } catch {
    return null;
  }
}

export function isTtsCacheSupported(): boolean {
  return getIndexedDbFactory() !== null;
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction error"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

async function openTtsCacheDb(): Promise<IDBDatabase | null> {
  const idb = getIndexedDbFactory();
  if (!idb) return null;

  return new Promise<IDBDatabase | null>((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      resolve(db);
    };

    try {
      const request = idb.open(TTS_CACHE_DB_NAME, TTS_CACHE_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(TTS_CACHE_STORE_NAME)) {
          const store = db.createObjectStore(TTS_CACHE_STORE_NAME, { keyPath: "key" });
          store.createIndex("lastUsedAt", "lastUsedAt", { unique: false });
        }
      };
      request.onsuccess = () => finish(request.result);
      request.onerror = () => finish(null);
      request.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

function toValidArrayBuffer(value: unknown): ArrayBuffer | null {
  if (value instanceof ArrayBuffer) {
    return value.byteLength > 0 ? value.slice(0) : null;
  }
  if (ArrayBuffer.isView(value) && value.byteLength > 0) {
    const out = new Uint8Array(value.byteLength);
    out.set(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    return out.buffer;
  }
  return null;
}

function isValidCachedEntry(raw: unknown): raw is CachedTtsAudioEntry {
  if (typeof raw !== "object" || raw === null) return false;
  const rec = raw as Record<string, unknown>;
  if (typeof rec["key"] !== "string" || !rec["key"]) return false;
  if (typeof rec["language"] !== "string") return false;
  if (typeof rec["voicePersona"] !== "string") return false;
  if (typeof rec["audioFormat"] !== "string") return false;
  if (typeof rec["speaker"] !== "string") return false;
  if (typeof rec["provider"] !== "string") return false;
  if (typeof rec["createdAt"] !== "number" || !Number.isFinite(rec["createdAt"])) return false;
  if (typeof rec["lastUsedAt"] !== "number" || !Number.isFinite(rec["lastUsedAt"])) return false;
  if (typeof rec["sizeBytes"] !== "number" || rec["sizeBytes"] <= 0) return false;
  const buf = toValidArrayBuffer(rec["audioData"]);
  if (!buf || buf.byteLength === 0) return false;
  if (typeof rec["settings"] !== "object" || rec["settings"] === null) return false;
  return true;
}

function isQuotaExceededError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "QuotaExceededError") return true;
  if (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "QuotaExceededError"
  ) {
    return true;
  }
  return false;
}

export async function getCachedAudio(key: string): Promise<TtsCacheHit | null> {
  const db = await openTtsCacheDb();
  if (!db) return null;

  try {
    const tx = db.transaction(TTS_CACHE_STORE_NAME, "readwrite");
    const store = tx.objectStore(TTS_CACHE_STORE_NAME);
    const raw = await requestToPromise<unknown>(store.get(key));
    if (raw === undefined || raw === null) {
      await transactionDone(tx).catch(() => {});
      return null;
    }

    if (!isValidCachedEntry(raw)) {
      // Remove corrupted entry cleanly so subsequent lookups succeed
      await requestToPromise(store.delete(key)).catch(() => {});
      await transactionDone(tx).catch(() => {});
      notifyCacheChanged();
      return null;
    }

    const copiedAudio = toValidArrayBuffer(raw.audioData);
    if (!copiedAudio) {
      await requestToPromise(store.delete(key)).catch(() => {});
      await transactionDone(tx).catch(() => {});
      notifyCacheChanged();
      return null;
    }

    const updatedRecord: CachedTtsAudioEntry = {
      ...raw,
      audioData: copiedAudio.slice(0),
      lastUsedAt: Date.now(),
    };
    await requestToPromise(store.put(updatedRecord)).catch(() => {});
    await transactionDone(tx).catch(() => {});

    return {
      key: raw.key,
      audioData: copiedAudio,
      speaker: raw.speaker,
      provider: raw.provider,
      entry: updatedRecord,
    };
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function putCachedAudio(params: {
  key: string;
  language: Language;
  voicePersona: string;
  audioData: ArrayBuffer;
  speaker: string;
  provider: string;
  settings: TtsSynthesisSettings;
  maxTotalBytes?: number;
  now?: number;
}): Promise<TtsCacheWriteResult> {
  const audioCopy = toValidArrayBuffer(params.audioData);
  if (!audioCopy || audioCopy.byteLength === 0) {
    return { cached: false, reason: "EMPTY_AUDIO", evictedCount: 0 };
  }

  if (audioCopy.byteLength > MAX_TTS_CACHE_ENTRY_BYTES) {
    return { cached: false, reason: "ENTRY_TOO_LARGE", evictedCount: 0 };
  }

  const maxTotalBytes = Math.max(audioCopy.byteLength, params.maxTotalBytes ?? configuredMaxBytes);
  // If user configured budget smaller than single entry, reject cleanly without wiping whole store unnecessarily
  const effectiveBudget = params.maxTotalBytes ?? configuredMaxBytes;
  if (audioCopy.byteLength > effectiveBudget) {
    return { cached: false, reason: "ENTRY_TOO_LARGE", evictedCount: 0 };
  }

  const db = await openTtsCacheDb();
  if (!db) {
    return { cached: false, reason: "UNAVAILABLE", evictedCount: 0 };
  }

  const timestamp = params.now ?? Date.now();
  const record: CachedTtsAudioEntry = {
    key: params.key,
    language: params.language,
    voicePersona: params.voicePersona,
    audioFormat: params.settings.outputAudioCodec,
    audioData: audioCopy,
    speaker: params.speaker,
    provider: params.provider,
    createdAt: timestamp,
    lastUsedAt: timestamp,
    sizeBytes: audioCopy.byteLength,
    settings: { ...params.settings },
  };

  let evictedCount = 0;

  const attemptWrite = async (targetLimitBytes: number): Promise<TtsCacheWriteResult> => {
    const tx = db.transaction(TTS_CACHE_STORE_NAME, "readwrite");
    const store = tx.objectStore(TTS_CACHE_STORE_NAME);
    const allRaw = await requestToPromise<unknown[]>(store.getAll());

    const validEntries: CachedTtsAudioEntry[] = [];
    for (const item of allRaw) {
      if (!isValidCachedEntry(item)) {
        const maybeKey =
          typeof item === "object" &&
          item !== null &&
          typeof (item as { key?: unknown }).key === "string"
            ? (item as { key: string }).key
            : null;
        if (maybeKey) {
          await requestToPromise(store.delete(maybeKey)).catch(() => {});
        }
        continue;
      }
      if (item.key !== record.key) {
        validEntries.push(item);
      }
    }

    // Oldest recently used first (tie-break by createdAt)
    validEntries.sort((a, b) => a.lastUsedAt - b.lastUsedAt || a.createdAt - b.createdAt);

    let projectedBytes =
      validEntries.reduce((sum, item) => sum + item.sizeBytes, 0) + record.sizeBytes;
    for (const candidate of validEntries) {
      if (projectedBytes <= targetLimitBytes) break;
      await requestToPromise(store.delete(candidate.key));
      projectedBytes -= candidate.sizeBytes;
      evictedCount += 1;
    }

    await requestToPromise(store.put(record));
    await transactionDone(tx);
    notifyCacheChanged();
    return { cached: true, evictedCount };
  };

  try {
    return await attemptWrite(maxTotalBytes);
  } catch (error) {
    if (isQuotaExceededError(error)) {
      try {
        // Evict more aggressively down to record size only and retry once
        return await attemptWrite(Math.max(record.sizeBytes, Math.floor(maxTotalBytes * 0.4)));
      } catch {
        return { cached: false, reason: "QUOTA_EXCEEDED", evictedCount };
      }
    }
    return { cached: false, reason: "UNAVAILABLE", evictedCount };
  } finally {
    db.close();
  }
}

export async function enforceAudioCacheBudget(
  maxTotalBytes = configuredMaxBytes,
): Promise<{ evictedCount: number }> {
  const db = await openTtsCacheDb();
  if (!db) return { evictedCount: 0 };

  let evictedCount = 0;
  try {
    const tx = db.transaction(TTS_CACHE_STORE_NAME, "readwrite");
    const store = tx.objectStore(TTS_CACHE_STORE_NAME);
    const allRaw = await requestToPromise<unknown[]>(store.getAll());
    const valid: CachedTtsAudioEntry[] = [];

    for (const item of allRaw) {
      if (isValidCachedEntry(item)) {
        valid.push(item);
      } else if (
        typeof item === "object" &&
        item !== null &&
        typeof (item as { key?: unknown }).key === "string"
      ) {
        await requestToPromise(store.delete((item as { key: string }).key)).catch(() => {});
      }
    }

    valid.sort((a, b) => a.lastUsedAt - b.lastUsedAt || a.createdAt - b.createdAt);
    let totalBytes = valid.reduce((sum, item) => sum + item.sizeBytes, 0);

    for (const candidate of valid) {
      if (totalBytes <= maxTotalBytes) break;
      await requestToPromise(store.delete(candidate.key));
      totalBytes -= candidate.sizeBytes;
      evictedCount += 1;
    }

    await transactionDone(tx);
    if (evictedCount > 0) notifyCacheChanged();
    return { evictedCount };
  } catch {
    return { evictedCount };
  } finally {
    db.close();
  }
}

export async function getAudioCacheStats(
  maxTotalBytes = configuredMaxBytes,
): Promise<AudioCacheStats> {
  const db = await openTtsCacheDb();
  if (!db) {
    return {
      entryCount: 0,
      totalBytes: 0,
      maxBytes: maxTotalBytes,
      supported: false,
    };
  }

  try {
    const tx = db.transaction(TTS_CACHE_STORE_NAME, "readonly");
    const store = tx.objectStore(TTS_CACHE_STORE_NAME);
    const allRaw = await requestToPromise<unknown[]>(store.getAll());
    await transactionDone(tx).catch(() => {});

    let entryCount = 0;
    let totalBytes = 0;
    for (const item of allRaw) {
      if (!isValidCachedEntry(item)) continue;
      entryCount += 1;
      totalBytes += item.sizeBytes;
    }

    return {
      entryCount,
      totalBytes,
      maxBytes: maxTotalBytes,
      supported: true,
    };
  } catch {
    return {
      entryCount: 0,
      totalBytes: 0,
      maxBytes: maxTotalBytes,
      supported: false,
    };
  } finally {
    db.close();
  }
}

export async function clearAudioCache(): Promise<boolean> {
  const db = await openTtsCacheDb();
  if (!db) return false;

  try {
    const tx = db.transaction(TTS_CACHE_STORE_NAME, "readwrite");
    const store = tx.objectStore(TTS_CACHE_STORE_NAME);
    await requestToPromise(store.clear());
    await transactionDone(tx);
    notifyCacheChanged();
    return true;
  } catch {
    return false;
  } finally {
    db.close();
  }
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 10) return `${mb.toFixed(0)} MB`;
  if (mb >= 0.1) return `${mb.toFixed(1)} MB`;
  const kb = bytes / 1024;
  return `${Math.max(1, Math.round(kb))} KB`;
}
