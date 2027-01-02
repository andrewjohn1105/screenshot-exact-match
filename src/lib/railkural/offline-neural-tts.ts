import {
  computeTtsCacheKey,
  getCachedAudio,
  isTtsCacheSupported,
  putCachedAudio,
  resolveCanonicalTtsSettings,
  shortLanguageFromCode,
  type TtsCacheWriteResult,
} from "./audio-cache";
import { prepareSpeechTextForTts } from "./pronunciation";
import type { Language, Voice } from "./types";
export const OFFLINE_NEURAL_MODEL_REPOSITORY = "rhasspy/piper-voices";
export const OFFLINE_NEURAL_MODEL_REVISION = "main";
const MODEL_HOST = "https://huggingface.co/";
const MODEL_PATH_PREFIX = `${OFFLINE_NEURAL_MODEL_REPOSITORY}/resolve/${OFFLINE_NEURAL_MODEL_REVISION}`;
const MODEL_CACHE_FOLDER = "railkural-piper-models";
export const OFFLINE_NEURAL_VOICES: Record<
  Language,
  {
    id: string;
    label: string;
    modelPath: string;
    modelBytes: number;
    sampleRate: number;
    license: string;
    attribution: string;
  }
> = {
  ta: {
    id: "ta_IN-google-medium",
    label: "Tamil · Google female speaker",
    modelPath: "ta/ta_IN/google/medium/ta_IN-google-medium.onnx",
    modelBytes: 76831667,
    sampleRate: 22050,
    license: "CC BY-SA 4.0",
    attribution: "OpenSLR 65; Hi-Fi TTS reader 92 base",
  },
  hi: {
    id: "hi_IN-rasa_female-medium",
    label: "Hindi · AI4Bharat Rasa female",
    modelPath: "hi/hi_IN/rasa_female/medium/hi_IN-rasa_female-medium.onnx",
    modelBytes: 63221984,
    sampleRate: 22050,
    license: "CC BY 4.0",
    attribution: "AI4Bharat Rasa; Hi-Fi TTS reader 92 base",
  },
  en: {
    id: "en_US-ljspeech-medium",
    label: "English · LJSpeech female",
    modelPath: "en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx",
    modelBytes: 63531379,
    sampleRate: 22050,
    license: "Public domain",
    attribution: "LJ Speech Dataset",
  },
};
const MODEL_PATH_MAP: Record<string, string> = Object.fromEntries(
  Object.values(OFFLINE_NEURAL_VOICES).map((voice) => [voice.id, voice.modelPath]),
);
export interface OfflineNeuralProgress {
  language: Language;
  voiceId: string;
  loaded: number;
  total: number;
  percent: number;
}
export interface OfflineNeuralFetchSuccess {
  audioData: ArrayBuffer;
  speaker: string;
  provider: "piper:vits";
  cacheStatus: "hit" | "miss";
  cacheKey?: string;
  cacheWriteResult?: TtsCacheWriteResult;
  modelCached: boolean;
  modelBytes: number;
}
interface PiperFileReader {
  loadVoice(voiceId: string, json?: boolean): Promise<Blob>;
  list(): Promise<string[]>;
  remove(voiceId: string): Promise<void>;
}
interface PiperSession {
  predict(text: string): Promise<Blob>;
  dispose?: () => Promise<void> | void;
}
interface PiperRuntime {
  CachedFileReader: new (options?: Record<string, unknown>) => PiperFileReader;
  TtsSession: {
    _instance: unknown;
    create(options: Record<string, unknown>): Promise<PiperSession>;
  };
  ONNX_BASE: string;
  WASM_BASE: string;
}
let runtimeOverride: PiperRuntime | null = null;
export function __setOfflineNeuralRuntimeForTests(runtime: PiperRuntime | null): void {
  runtimeOverride = runtime;
}
export function __resetOfflineNeuralTtsForTests(): void {
  runtimeOverride = null;
}
async function readBlobAsArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      reader.result instanceof ArrayBuffer
        ? resolve(reader.result)
        : reject(new Error("Unable to read offline neural WAV audio."));
    reader.onerror = () =>
      reject(reader.error ?? new Error("Unable to read offline neural WAV audio."));
    reader.readAsArrayBuffer(blob);
  });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Request aborted", "AbortError");
}
function languageFromCode(code: string): Language {
  const language = code.slice(0, 2).toLowerCase();
  if (language === "ta" || language === "hi" || language === "en") return language;
  throw new Error(`Offline neural TTS does not support language code ${code}.`);
}
function hasOpfs(): boolean {
  if (typeof navigator === "undefined" || !navigator.storage) return false;
  const storage = navigator.storage as StorageManager & { getDirectory?: () => Promise<unknown> };
  return typeof storage.getDirectory === "function";
}
async function loadRuntime(): Promise<PiperRuntime> {
  if (runtimeOverride) return runtimeOverride;
  if (typeof window === "undefined")
    throw new Error("Offline neural TTS is available only in the browser.");
  const url = new URL("/tts-runtime/piper-tts-web.js", window.location.origin).href;
  return (await import(/* @vite-ignore */ url)) as PiperRuntime;
}
function createReader(
  runtime: PiperRuntime,
  onProgress?: (p: OfflineNeuralProgress) => void,
  language?: Language,
  signal?: AbortSignal,
) {
  const progress = (event: { url: string; total: number; loaded: number }) => {
    if (!language || event.total < 1000000) return;
    const voice = OFFLINE_NEURAL_VOICES[language];
    onProgress?.({
      language,
      voiceId: voice.id,
      loaded: event.loaded,
      total: event.total,
      percent: Math.min(100, Math.round((event.loaded / event.total) * 100)),
    });
  };
  return new runtime.CachedFileReader({
    cacheFolder: MODEL_CACHE_FOLDER,
    modelHost: MODEL_HOST,
    modelPathPrefix: MODEL_PATH_PREFIX,
    pathMap: MODEL_PATH_MAP,
    progress,
    useLocalCache: true,
    signal,
  });
}
function resolveSettings(code: string, voice: Voice, id: string) {
  return resolveCanonicalTtsSettings({
    languageCode: code,
    voice,
    model: "piper:vits",
    speaker: `${id}@${OFFLINE_NEURAL_MODEL_REPOSITORY}:${OFFLINE_NEURAL_MODEL_REVISION}`,
    pace: 1,
    temperature: null,
    speechSampleRate: 22050,
    outputAudioCodec: "wav",
    enablePreprocessing: true,
  });
}
async function synthesizeOfflineNeuralSpeech(options: {
  text: string;
  languageCode: string;
  voice?: Voice;
  signal?: AbortSignal;
  useCache?: boolean;
  onProgress?: (p: OfflineNeuralProgress) => void;
}): Promise<OfflineNeuralFetchSuccess> {
  throwIfAborted(options.signal);
  const language = languageFromCode(options.languageCode);
  const voice = OFFLINE_NEURAL_VOICES[language];
  const spokenText =
    prepareSpeechTextForTts(options.text, options.languageCode) || options.text.trim();
  if (!spokenText) throw new Error("Offline neural TTS received empty text.");
  const settings = resolveSettings(options.languageCode, options.voice ?? "female", voice.id);
  const cacheActive = (options.useCache ?? true) && isTtsCacheSupported();
  const cacheKey = cacheActive
    ? await computeTtsCacheKey({ text: spokenText, settings })
    : undefined;
  if (cacheActive && cacheKey) {
    const cached = await getCachedAudio(cacheKey);
    throwIfAborted(options.signal);
    if (cached)
      return {
        audioData: cached.audioData.slice(0),
        speaker: cached.speaker,
        provider: "piper:vits",
        cacheStatus: "hit",
        cacheKey,
        modelCached: false,
        modelBytes: voice.modelBytes,
      };
  }
  if (!hasOpfs())
    throw new Error(
      "This browser cannot keep offline neural voice models on-device. RailKural will use browser speech instead.",
    );
  const storage = navigator.storage as StorageManager & { persist?: () => Promise<boolean> };
  try {
    await storage.persist?.();
  } catch {
    /* best effort */
  }
  const runtime = await loadRuntime();
  throwIfAborted(options.signal);
  const reader = createReader(
    runtime,
    (p) => {
      options.onProgress?.(p);
    },
    language,
    options.signal,
  );
  const cachedBefore = await reader.list().catch(() => []);
  if (!cachedBefore.includes(voice.id))
    options.onProgress?.({
      language,
      voiceId: voice.id,
      loaded: 0,
      total: voice.modelBytes,
      percent: 0,
    });
  await reader.loadVoice(voice.id, true);
  const modelBlob = await reader.loadVoice(voice.id, false);
  if (modelBlob.size !== voice.modelBytes)
    throw new Error(
      `Offline ${language.toUpperCase()} voice model failed its integrity size check.`,
    );
  throwIfAborted(options.signal);
  runtime.TtsSession._instance = null;
  let session: PiperSession | null = null;
  try {
    session = await runtime.TtsSession.create({
      voiceId: voice.id,
      fileReader: reader,
      wasmPaths: {
        onnxWasm: runtime.ONNX_BASE,
        piperData: `${runtime.WASM_BASE}.data`,
        piperWasm: `${runtime.WASM_BASE}.wasm`,
      },
      allowLocalModels: true,
      fallbackStrategy: "cdn",
    });
    throwIfAborted(options.signal);
    const audioBlob = await session.predict(spokenText);
    throwIfAborted(options.signal);
    if (!(audioBlob instanceof Blob) || audioBlob.size < 44)
      throw new Error("Offline neural TTS returned an invalid WAV audio file.");
    const audioData = await readBlobAsArrayBuffer(audioBlob);
    const header = new Uint8Array(audioData, 0, 4);
    if (header[0] !== 82 || header[1] !== 73 || header[2] !== 70 || header[3] !== 70)
      throw new Error("Offline neural TTS returned audio in an unsupported format.");
    const modelCached = (await reader.list().catch(() => [])).includes(voice.id);
    let cacheWriteResult: TtsCacheWriteResult | undefined;
    if (cacheActive && cacheKey)
      cacheWriteResult = await putCachedAudio({
        key: cacheKey,
        language: shortLanguageFromCode(options.languageCode),
        voicePersona: voice.id,
        audioData,
        speaker: voice.id,
        provider: "piper:vits",
        settings,
      });
    return {
      audioData,
      speaker: voice.id,
      provider: "piper:vits",
      cacheStatus: "miss",
      ...(cacheKey ? { cacheKey } : {}),
      ...(cacheWriteResult ? { cacheWriteResult } : {}),
      modelCached,
      modelBytes: voice.modelBytes,
    };
  } finally {
    try {
      await session?.dispose?.();
    } catch {
      /* fallback */
    }
    runtime.TtsSession._instance = null;
  }
}
let offlineNeuralQueue: Promise<void> = Promise.resolve();

export function fetchOfflineNeuralSpeech(
  options: Parameters<typeof synthesizeOfflineNeuralSpeech>[0],
): Promise<OfflineNeuralFetchSuccess> {
  const run = offlineNeuralQueue.then(() => synthesizeOfflineNeuralSpeech(options));
  offlineNeuralQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function getOfflineNeuralVoiceStatus(): Promise<Record<Language, boolean>> {
  const empty: Record<Language, boolean> = { ta: false, hi: false, en: false };
  if (!hasOpfs()) return empty;
  try {
    const runtime = await loadRuntime();
    const cached = await createReader(runtime).list();
    return {
      ta: cached.includes(OFFLINE_NEURAL_VOICES.ta.id),
      hi: cached.includes(OFFLINE_NEURAL_VOICES.hi.id),
      en: cached.includes(OFFLINE_NEURAL_VOICES.en.id),
    };
  } catch {
    return empty;
  }
}
export async function downloadOfflineNeuralVoiceModel(
  language: Language,
  onProgress?: (p: OfflineNeuralProgress) => void,
): Promise<void> {
  if (!hasOpfs())
    throw new Error("This browser does not support on-device storage for offline neural voices.");
  const runtime = await loadRuntime();
  const reader = createReader(runtime, onProgress, language);
  const id = OFFLINE_NEURAL_VOICES[language].id;
  await reader.loadVoice(id, true);
  await reader.loadVoice(id, false);
}
export async function clearOfflineNeuralVoiceModel(language: Language): Promise<void> {
  if (!hasOpfs()) return;
  const runtime = await loadRuntime();
  await createReader(runtime).remove(OFFLINE_NEURAL_VOICES[language].id);
}
export async function clearOfflineNeuralVoiceModels(): Promise<void> {
  for (const language of ["ta", "hi", "en"] as const) await clearOfflineNeuralVoiceModel(language);
}
