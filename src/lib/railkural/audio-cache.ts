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

export type TtsProviderModelId = SarvamModelId | "ninada:onnx" | "ninada:klatt";

export interface TtsSynthesisSettings {
  languageCode: string;
  voice: Voice;
  model: TtsProviderModelId;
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

export type TtsCacheFailureReason =
  "ENTRY_TOO_LARGE" | "EMPTY_AUDIO" | "QUOTA_EXCEEDED" | "UNAVAILABLE";

export interface TtsCacheWriteResult {
  cached: boolean;
  reason?: TtsCacheFailureReason;
  evictedCount: number;
  quotaRetried?: boolean;
}

export interface AudioCacheDiagnostics {
  hits: number;
  misses: number;
  evictedCount: number;
  corruptedPurgedCount: number;
  quotaFailures: number;
  quotaRetries: number;
  lastErrorReason: TtsCacheFailureReason | null;
  lastStatusMessage: string | null;
  activeProtectedCount: number;
}

export interface BrowserStorageEstimate {
  supported: boolean;
  quotaBytes: number | null;
  usageBytes: number | null;
  remainingBytes: number | null;
  persisted: boolean | null;
}

export interface AudioCacheStats {
  entryCount: number;
  totalBytes: number;
  maxBytes: number;
  supported: boolean;
  diagnostics?: AudioCacheDiagnostics;
  storageEstimate?: BrowserStorageEstimate;
}

interface CacheEntryMetadata {
  key: string;
  lastUsedAt: number;
  createdAt: number;
  sizeBytes: number;
}

type CacheChangeListener = () => void;
const cacheListeners = new Set<CacheChangeListener>();
const activeProtectedKeys = new Map<string, number>();

let configuredMaxBytes = DEFAULT_AUDIO_CACHE_MAX_MB * 1024 * 1024;
let mutationQueue: Promise<unknown> = Promise.resolve();

const diagnostics: AudioCacheDiagnostics = {
  hits: 0,
  misses: 0,
  evictedCount: 0,
  corruptedPurgedCount: 0,
  quotaFailures: 0,
  quotaRetries: 0,
  lastErrorReason: null,
  lastStatusMessage: null,
  activeProtectedCount: 0,
};

function enqueueCacheMutation<T>(task: () => Promise<T>): Promise<T> {
  const next = mutationQueue.then(task, task);
  mutationQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export function retainActiveCacheKey(key: string): void {
  if (!key) return;
  const current = activeProtectedKeys.get(key) ?? 0;
  activeProtectedKeys.set(key, current + 1);
  diagnostics.activeProtectedCount = activeProtectedKeys.size;
}

export function releaseActiveCacheKey(key: string): void {
  if (!key) return;
  const current = activeProtectedKeys.get(key) ?? 0;
  if (current <= 1) {
    activeProtectedKeys.delete(key);
  } else {
    activeProtectedKeys.set(key, current - 1);
  }
  diagnostics.activeProtectedCount = activeProtectedKeys.size;
}

export function getProtectedCacheKeys(): string[] {
  return Array.from(activeProtectedKeys.keys());
}

export function getAudioCacheDiagnostics(): AudioCacheDiagnostics {
  return {
    ...diagnostics,
    activeProtectedCount: activeProtectedKeys.size,
  };
}

export function __resetAudioCacheForTests(): void {
  diagnostics.hits = 0;
  diagnostics.misses = 0;
  diagnostics.evictedCount = 0;
  diagnostics.corruptedPurgedCount = 0;
  diagnostics.quotaFailures = 0;
  diagnostics.quotaRetries = 0;
  diagnostics.lastErrorReason = null;
  diagnostics.lastStatusMessage = null;
  diagnostics.activeProtectedCount = 0;
  activeProtectedKeys.clear();
  mutationQueue = Promise.resolve();
}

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

export const LOCKED_TTS_CONFIG = {
  model: "bulbul:v3" as SarvamModelId,
  speaker: "simran",
  voice: "female" as Voice,
  pace: SARVAM_V3_PACE,
  temperature: SARVAM_V3_TEMPERATURE,
  speechSampleRate: SARVAM_SAMPLE_RATE,
  outputAudioCodec: SARVAM_AUDIO_CODEC,
  enablePreprocessing: true,
} as const;

export function resolveCanonicalTtsSettings(input: {
  languageCode: string;
  voice?: Voice | undefined;
  model?: TtsProviderModelId | undefined;
  speaker?: string | undefined;
  pace?: number | undefined;
  temperature?: number | null | undefined;
  speechSampleRate?: number | undefined;
  outputAudioCodec?: string | undefined;
  enablePreprocessing?: boolean | undefined;
}): TtsSynthesisSettings {
  const requestedModel = input.model;
  const isLocalVoice = requestedModel?.startsWith("ninada:") ?? false;
  return {
    languageCode: input.languageCode,
    voice: isLocalVoice ? (input.voice ?? "female") : LOCKED_TTS_CONFIG.voice,
    model: isLocalVoice ? requestedModel! : LOCKED_TTS_CONFIG.model,
    speaker: isLocalVoice
      ? (input.speaker ?? "ninada-female")
      : LOCKED_TTS_CONFIG.speaker,
    pace: isLocalVoice ? (input.pace ?? 1) : LOCKED_TTS_CONFIG.pace,
    temperature: isLocalVoice
      ? input.temperature !== undefined
        ? input.temperature
        : null
      : LOCKED_TTS_CONFIG.temperature,
    speechSampleRate: isLocalVoice
      ? (input.speechSampleRate ?? 24000)
      : LOCKED_TTS_CONFIG.speechSampleRate,
    outputAudioCodec: isLocalVoice
      ? (input.outputAudioCodec ?? "wav")
      : LOCKED_TTS_CONFIG.outputAudioCodec,
    enablePreprocessing: isLocalVoice
      ? (input.enablePreprocessing ?? true)
      : LOCKED_TTS_CONFIG.enablePreprocessing,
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

export async function getSafeStorageEstimate(): Promise<BrowserStorageEstimate> {
  if (typeof navigator === "undefined" || !navigator.storage) {
    return {
      supported: false,
      quotaBytes: null,
      usageBytes: null,
      remainingBytes: null,
      persisted: null,
    };
  }

  let quotaBytes: number | null = null;
  let usageBytes: number | null = null;
  let persisted: boolean | null = null;
  let supported = false;

  if (typeof navigator.storage.estimate === "function") {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est?.quota === "number" && Number.isFinite(est.quota) && est.quota >= 0) {
        quotaBytes = est.quota;
        supported = true;
      }
      if (typeof est?.usage === "number" && Number.isFinite(est.usage) && est.usage >= 0) {
        usageBytes = est.usage;
        supported = true;
      }
    } catch {
      // Storage estimate may throw in restricted origins/private modes
    }
  }

  if (typeof navigator.storage.persisted === "function") {
    try {
      const value = await navigator.storage.persisted();
      if (typeof value === "boolean") {
        persisted = value;
      }
    } catch {
      persisted = null;
    }
  }

  const remainingBytes =
    quotaBytes !== null && usageBytes !== null ? Math.max(0, quotaBytes - usageBytes) : null;

  return {
    supported,
    quotaBytes,
    usageBytes,
    remainingBytes,
    persisted,
  };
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

function toValidArrayBuffer(value: unknown, copy: boolean): ArrayBuffer | null {
  if (value instanceof ArrayBuffer) {
    if (value.byteLength === 0) return null;
    return copy ? value.slice(0) : value;
  }
  if (ArrayBuffer.isView(value) && value.byteLength > 0) {
    const out = new Uint8Array(value.byteLength);
    out.set(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    return out.buffer;
  }
  return null;
}

function hasAudioPayload(value: unknown): number {
  if (value instanceof ArrayBuffer) return value.byteLength;
  if (ArrayBuffer.isView(value)) return value.byteLength;
  return 0;
}

function extractValidMetadata(raw: unknown): CacheEntryMetadata | null {
  if (typeof raw !== "object" || raw === null) return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec["key"] !== "string" || !rec["key"]) return null;
  if (typeof rec["language"] !== "string") return null;
  if (typeof rec["voicePersona"] !== "string") return null;
  if (typeof rec["audioFormat"] !== "string") return null;
  if (typeof rec["speaker"] !== "string") return null;
  if (typeof rec["provider"] !== "string") return null;
  if (typeof rec["createdAt"] !== "number" || !Number.isFinite(rec["createdAt"])) return null;
  if (typeof rec["lastUsedAt"] !== "number" || !Number.isFinite(rec["lastUsedAt"])) return null;
  if (typeof rec["sizeBytes"] !== "number" || rec["sizeBytes"] <= 0) return null;
  if (typeof rec["settings"] !== "object" || rec["settings"] === null) return null;
  if (hasAudioPayload(rec["audioData"]) <= 0) return null;

  return {
    key: rec["key"],
    lastUsedAt: rec["lastUsedAt"],
    createdAt: rec["createdAt"],
    sizeBytes: rec["sizeBytes"],
  };
}

function isValidCachedEntry(raw: unknown): raw is CachedTtsAudioEntry {
  return extractValidMetadata(raw) !== null;
}

function isQuotaExceededError(error: unknown): boolean {
  if (error instanceof DOMException) {
    if (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED") {
      return true;
    }
  }
  if (typeof error === "object" && error !== null && "name" in error) {
    const name = (error as { name?: unknown }).name;
    if (name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED") return true;
  }
  if (error instanceof Error && /quota/i.test(error.message)) {
    return true;
  }
  return false;
}

function extractRawKey(raw: unknown): string | null {
  if (
    typeof raw === "object" &&
    raw !== null &&
    "key" in raw &&
    typeof (raw as { key?: unknown }).key === "string"
  ) {
    return (raw as { key: string }).key || null;
  }
  return null;
}

/**
 * Inspects object-store entries incrementally via cursor when available (never holding
 * audio ArrayBuffers in an in-memory array), falling back cleanly for stripped test mocks.
 */
async function scanStoreMetadataIncremental(
  store: IDBObjectStore,
  options: { purgeCorrupt?: boolean } = {},
): Promise<{ entries: CacheEntryMetadata[]; totalBytes: number; purgedCount: number }> {
  const entries: CacheEntryMetadata[] = [];
  let totalBytes = 0;
  let purgedCount = 0;

  const canUseCursor =
    typeof store.openCursor === "function" ||
    (typeof store.index === "function" &&
      typeof store.indexNames?.contains === "function" &&
      store.indexNames.contains("lastUsedAt"));

  if (canUseCursor) {
    await new Promise<void>((resolve, reject) => {
      let cursorReq: IDBRequest<IDBCursorWithValue | null>;
      try {
        if (
          typeof store.index === "function" &&
          typeof store.indexNames?.contains === "function" &&
          store.indexNames.contains("lastUsedAt")
        ) {
          cursorReq = store.index("lastUsedAt").openCursor();
        } else {
          cursorReq = store.openCursor();
        }
      } catch (error) {
        reject(error);
        return;
      }

      cursorReq.onerror = () => reject(cursorReq.error ?? new Error("Cursor iteration failed"));
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) {
          resolve();
          return;
        }

        const meta = extractValidMetadata(cursor.value);
        if (meta) {
          entries.push(meta);
          totalBytes += meta.sizeBytes;
        } else if (options.purgeCorrupt) {
          try {
            cursor.delete();
            purgedCount += 1;
          } catch {
            // Best-effort purge of corrupt record
          }
        }
        cursor.continue();
      };
    });

    return { entries, totalBytes, purgedCount };
  }

  // Fallback for minimal IndexedDB test doubles implementing getAll() without cursors
  const allRaw = await requestToPromise<unknown[]>(store.getAll());
  for (let i = 0; i < allRaw.length; i++) {
    const item = allRaw[i];
    // Clear slot immediately so we don't keep references to large ArrayBuffers
    allRaw[i] = undefined;
    const meta = extractValidMetadata(item);
    if (meta) {
      entries.push(meta);
      totalBytes += meta.sizeBytes;
    } else if (options.purgeCorrupt) {
      const maybeKey = extractRawKey(item);
      if (maybeKey) {
        await requestToPromise(store.delete(maybeKey)).catch(() => {});
        purgedCount += 1;
      }
    }
  }

  return { entries, totalBytes, purgedCount };
}

function selectLruEvictionOrder(
  entries: CacheEntryMetadata[],
  protectedSet: ReadonlySet<string>,
  excludeKey?: string,
): CacheEntryMetadata[] {
  return entries
    .filter((item) => item.key !== excludeKey && !protectedSet.has(item.key))
    .sort((a, b) => a.lastUsedAt - b.lastUsedAt || a.createdAt - b.createdAt);
}

export async function getCachedAudio(key: string): Promise<TtsCacheHit | null> {
  const db = await openTtsCacheDb();
  if (!db) {
    diagnostics.misses += 1;
    return null;
  }

  try {
    const tx = db.transaction(TTS_CACHE_STORE_NAME, "readwrite");
    const store = tx.objectStore(TTS_CACHE_STORE_NAME);
    const raw = await requestToPromise<unknown>(store.get(key));
    if (raw === undefined || raw === null) {
      await transactionDone(tx).catch(() => {});
      diagnostics.misses += 1;
      return null;
    }

    if (!isValidCachedEntry(raw)) {
      await requestToPromise(store.delete(key)).catch(() => {});
      await transactionDone(tx).catch(() => {});
      diagnostics.corruptedPurgedCount += 1;
      diagnostics.misses += 1;
      notifyCacheChanged();
      return null;
    }

    const validAudio = toValidArrayBuffer(raw.audioData, false);
    if (!validAudio) {
      await requestToPromise(store.delete(key)).catch(() => {});
      await transactionDone(tx).catch(() => {});
      diagnostics.corruptedPurgedCount += 1;
      diagnostics.misses += 1;
      notifyCacheChanged();
      return null;
    }

    const updatedRecord: CachedTtsAudioEntry = {
      ...raw,
      audioData: validAudio,
      lastUsedAt: Date.now(),
    };
    await requestToPromise(store.put(updatedRecord)).catch(() => {});
    await transactionDone(tx).catch(() => {});

    diagnostics.hits += 1;
    return {
      key: raw.key,
      audioData: validAudio,
      speaker: raw.speaker,
      provider: raw.provider,
      entry: updatedRecord,
    };
  } catch {
    diagnostics.misses += 1;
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
  protectedKeys?: Iterable<string>;
}): Promise<TtsCacheWriteResult> {
  const audioCopy = toValidArrayBuffer(params.audioData, true);
  if (!audioCopy || audioCopy.byteLength === 0) {
    diagnostics.lastErrorReason = "EMPTY_AUDIO";
    diagnostics.lastStatusMessage = "Skipped caching empty audio clip.";
    return { cached: false, reason: "EMPTY_AUDIO", evictedCount: 0 };
  }

  if (audioCopy.byteLength > MAX_TTS_CACHE_ENTRY_BYTES) {
    diagnostics.lastErrorReason = "ENTRY_TOO_LARGE";
    diagnostics.lastStatusMessage =
      "Audio clip exceeds the 10 MB single-clip cache limit and was played without saving.";
    return { cached: false, reason: "ENTRY_TOO_LARGE", evictedCount: 0 };
  }

  const effectiveBudget = params.maxTotalBytes ?? configuredMaxBytes;
  if (audioCopy.byteLength > effectiveBudget) {
    diagnostics.lastErrorReason = "ENTRY_TOO_LARGE";
    diagnostics.lastStatusMessage =
      "Audio clip is larger than the configured cache budget and was played without saving.";
    return { cached: false, reason: "ENTRY_TOO_LARGE", evictedCount: 0 };
  }

  return enqueueCacheMutation(async () => {
    const db = await openTtsCacheDb();
    if (!db) {
      diagnostics.lastErrorReason = "UNAVAILABLE";
      diagnostics.lastStatusMessage =
        "IndexedDB cache is unavailable in this browser session; playback continues online.";
      return { cached: false, reason: "UNAVAILABLE", evictedCount: 0 };
    }

    const protectedSet = new Set<string>(activeProtectedKeys.keys());
    if (params.protectedKeys) {
      for (const k of params.protectedKeys) {
        if (k) protectedSet.add(k);
      }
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

      const scan = await scanStoreMetadataIncremental(store, { purgeCorrupt: true });
      if (scan.purgedCount > 0) {
        diagnostics.corruptedPurgedCount += scan.purgedCount;
      }

      let existingSameKeyBytes = 0;
      for (const item of scan.entries) {
        if (item.key === record.key) {
          existingSameKeyBytes += item.sizeBytes;
        }
      }

      const evictable = selectLruEvictionOrder(scan.entries, protectedSet, record.key);
      let projectedBytes = scan.totalBytes - existingSameKeyBytes + record.sizeBytes;

      for (const candidate of evictable) {
        if (projectedBytes <= targetLimitBytes) break;
        await requestToPromise(store.delete(candidate.key));
        projectedBytes -= candidate.sizeBytes;
        evictedCount += 1;
        diagnostics.evictedCount += 1;
      }

      await requestToPromise(store.put(record));
      await transactionDone(tx);
      diagnostics.lastErrorReason = null;
      diagnostics.lastStatusMessage = null;
      notifyCacheChanged();
      return { cached: true, evictedCount };
    };

    const storageEst = await getSafeStorageEstimate();
    let initialTarget = effectiveBudget;
    if (storageEst.remainingBytes !== null && storageEst.remainingBytes < initialTarget) {
      // Keep write pressure within browser-reported available origin headroom when tight
      initialTarget = Math.max(record.sizeBytes, Math.floor(storageEst.remainingBytes * 0.7));
    }

    try {
      return await attemptWrite(initialTarget);
    } catch (error) {
      if (isQuotaExceededError(error)) {
        diagnostics.quotaRetries += 1;
        try {
          // Retry 1: evict unprotected LRU entries down to 25% of target budget
          const aggressiveBudget = Math.max(record.sizeBytes, Math.floor(initialTarget * 0.25));
          const retryRes = await attemptWrite(aggressiveBudget);
          return { ...retryRes, quotaRetried: true };
        } catch (retryError) {
          if (isQuotaExceededError(retryError)) {
            try {
              // Retry 2: reclaim all unprotected audio entries while preserving active playback clips
              const finalRes = await attemptWrite(record.sizeBytes);
              return { ...finalRes, quotaRetried: true };
            } catch {
              // Still exceeds storage quota -> preserve user data and continue live playback cleanly
            }
          }
          diagnostics.quotaFailures += 1;
          diagnostics.lastErrorReason = "QUOTA_EXCEEDED";
          diagnostics.lastStatusMessage =
            "Browser storage quota is full. Playback continues without saving new offline clips; user trains, templates, history, and queue remain safe.";
          notifyCacheChanged();
          return { cached: false, reason: "QUOTA_EXCEEDED", evictedCount, quotaRetried: true };
        }
      }
      diagnostics.lastErrorReason = "UNAVAILABLE";
      diagnostics.lastStatusMessage =
        "Could not write to browser audio cache; playback continues normally.";
      return { cached: false, reason: "UNAVAILABLE", evictedCount };
    } finally {
      db.close();
    }
  });
}

export async function enforceAudioCacheBudget(
  maxTotalBytes = configuredMaxBytes,
  options: { protectedKeys?: Iterable<string> } = {},
): Promise<{ evictedCount: number }> {
  return enqueueCacheMutation(async () => {
    const db = await openTtsCacheDb();
    if (!db) return { evictedCount: 0 };

    const protectedSet = new Set<string>(activeProtectedKeys.keys());
    if (options.protectedKeys) {
      for (const k of options.protectedKeys) {
        if (k) protectedSet.add(k);
      }
    }

    let evictedCount = 0;
    try {
      const tx = db.transaction(TTS_CACHE_STORE_NAME, "readwrite");
      const store = tx.objectStore(TTS_CACHE_STORE_NAME);
      const scan = await scanStoreMetadataIncremental(store, { purgeCorrupt: true });
      if (scan.purgedCount > 0) {
        diagnostics.corruptedPurgedCount += scan.purgedCount;
      }

      const evictable = selectLruEvictionOrder(scan.entries, protectedSet);
      let totalBytes = scan.totalBytes;

      for (const candidate of evictable) {
        if (totalBytes <= maxTotalBytes) break;
        await requestToPromise(store.delete(candidate.key));
        totalBytes -= candidate.sizeBytes;
        evictedCount += 1;
        diagnostics.evictedCount += 1;
      }

      await transactionDone(tx);
      if (evictedCount > 0 || scan.purgedCount > 0) notifyCacheChanged();
      return { evictedCount };
    } catch {
      return { evictedCount };
    } finally {
      db.close();
    }
  });
}

export async function getAudioCacheStats(
  maxTotalBytes = configuredMaxBytes,
): Promise<AudioCacheStats> {
  const storageEstimate = await getSafeStorageEstimate();
  const db = await openTtsCacheDb();
  if (!db) {
    return {
      entryCount: 0,
      totalBytes: 0,
      maxBytes: maxTotalBytes,
      supported: false,
      diagnostics: getAudioCacheDiagnostics(),
      storageEstimate,
    };
  }

  try {
    const tx = db.transaction(TTS_CACHE_STORE_NAME, "readonly");
    const store = tx.objectStore(TTS_CACHE_STORE_NAME);
    const scan = await scanStoreMetadataIncremental(store, { purgeCorrupt: false });
    await transactionDone(tx).catch(() => {});

    return {
      entryCount: scan.entries.length,
      totalBytes: scan.totalBytes,
      maxBytes: maxTotalBytes,
      supported: true,
      diagnostics: getAudioCacheDiagnostics(),
      storageEstimate,
    };
  } catch {
    return {
      entryCount: 0,
      totalBytes: 0,
      maxBytes: maxTotalBytes,
      supported: false,
      diagnostics: getAudioCacheDiagnostics(),
      storageEstimate,
    };
  } finally {
    db.close();
  }
}

export async function clearAudioCache(): Promise<boolean> {
  return enqueueCacheMutation(async () => {
    const db = await openTtsCacheDb();
    if (!db) return false;

    try {
      const tx = db.transaction(TTS_CACHE_STORE_NAME, "readwrite");
      const store = tx.objectStore(TTS_CACHE_STORE_NAME);
      await requestToPromise(store.clear());
      await transactionDone(tx);
      diagnostics.lastErrorReason = null;
      diagnostics.lastStatusMessage = null;
      notifyCacheChanged();
      return true;
    } catch {
      return false;
    } finally {
      db.close();
    }
  });
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 10) return `${mb.toFixed(0)} MB`;
  if (mb >= 0.1) return `${mb.toFixed(1)} MB`;
  const kb = bytes / 1024;
  return `${Math.max(1, Math.round(kb))} KB`;
}
