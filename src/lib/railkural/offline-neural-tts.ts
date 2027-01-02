const NINADA_MODULE_URL =
  "https://cdn.jsdelivr.net/npm/ninada@5.1.2/dist/index.mjs";
const ONNX_RUNTIME_SCRIPT_URL =
  "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.web.min.js";
const ONNX_RUNTIME_WASM_PATH =
  "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/";

type NeuralLanguage = "ta" | "hi" | "en";

interface OrtRuntime {
  env: {
    wasm: {
      wasmPaths: string;
      numThreads: number;
    };
  };
  InferenceSession: unknown;
  Tensor: unknown;
}

interface NinadaSynthesisMeta {
  tier?: string;
  sampleRate?: number;
  durationSec?: number;
}

interface NinadaSynthesisResult {
  wav: ArrayBuffer;
  meta: NinadaSynthesisMeta;
}

interface NinadaVoice {
  synthesize(
    text: string,
    options: { lang: NeuralLanguage; voice: "female" },
  ): Promise<NinadaSynthesisResult>;
  dispose?: () => Promise<void> | void;
}

interface NinadaModule {
  default?: (
    repo: string,
    options: Record<string, unknown>,
  ) => Promise<NinadaVoice>;
  ninada?: (
    repo: string,
    options: Record<string, unknown>,
  ) => Promise<NinadaVoice>;
}

interface NeuralProgress {
  percent?: number;
  loaded?: number;
  total?: number;
  file?: string;
  status?: string;
}

export interface OfflineNeuralSynthesisParams {
  text: string;
  languageCode: string;
  signal?: AbortSignal;
  onProgress?: (progress: NeuralProgress) => void;
}

export interface OfflineNeuralSynthesisResult {
  audioData: ArrayBuffer;
  provider: "ninada:onnx" | "ninada:klatt";
  speaker: "ninada-female";
  sampleRate: 24000;
  modelTier: string;
}

type NinadaFactory = (
  repo: string,
  options: Record<string, unknown>,
) => Promise<NinadaVoice>;

let voicePromise: Promise<NinadaVoice> | null = null;
let synthesisQueue: Promise<void> = Promise.resolve();
let testFactory: NinadaFactory | null = null;

function normalizeLanguage(languageCode: string): NeuralLanguage {
  const normalized = languageCode.trim().toLowerCase().replace(/_/g, "-");
  if (normalized === "ta" || normalized.startsWith("ta-")) return "ta";
  if (normalized === "hi" || normalized.startsWith("hi-")) return "hi";
  if (normalized === "en" || normalized.startsWith("en-")) return "en";
  throw new Error(`Offline neural voice does not support ${languageCode}.`);
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Speech synthesis aborted.", "AbortError");
  }
}

function loadOnnxRuntime(): Promise<OrtRuntime> {
  const runtimeWindow = window as Window & { ort?: OrtRuntime };
  if (
    runtimeWindow.ort?.InferenceSession &&
    runtimeWindow.ort?.Tensor &&
    runtimeWindow.ort?.env?.wasm
  ) {
    runtimeWindow.ort.env.wasm.wasmPaths = ONNX_RUNTIME_WASM_PATH;
    runtimeWindow.ort.env.wasm.numThreads = 1;
    return Promise.resolve(runtimeWindow.ort);
  }

  return new Promise<OrtRuntime>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-railkural-onnx-runtime="true"]',
    );
    const script = existing ?? document.createElement("script");

    const finish = () => {
      const runtime = (window as Window & { ort?: OrtRuntime }).ort;
      if (!runtime?.InferenceSession || !runtime.Tensor || !runtime.env?.wasm) {
        reject(new Error("The local neural voice runtime could not be initialized."));
        return;
      }
      runtime.env.wasm.wasmPaths = ONNX_RUNTIME_WASM_PATH;
      runtime.env.wasm.numThreads = 1;
      resolve(runtime);
    };

    if (existing?.dataset.loaded === "true") {
      finish();
      return;
    }

    script.addEventListener("load", finish, { once: true });
    script.addEventListener(
      "error",
      () => {
        script.remove();
        reject(new Error("Could not load the offline neural voice runtime."));
      },
      { once: true },
    );

    if (!existing) {
      script.src = ONNX_RUNTIME_SCRIPT_URL;
      script.async = true;
      script.crossOrigin = "anonymous";
      script.dataset.railkuralOnnxRuntime = "true";
      script.addEventListener(
        "load",
        () => {
          script.dataset.loaded = "true";
        },
        { once: true },
      );
      document.head.appendChild(script);
    }
  });
}

async function createNinadaVoice(
  onProgress?: (progress: NeuralProgress) => void,
): Promise<NinadaVoice> {
  if (testFactory) {
    return testFactory("gnumanth/ninada", {
      lang: "ta",
      voice: "female",
      device: "wasm",
      cache: true,
      onProgress,
    });
  }

  if (import.meta.env.MODE === "test") {
    throw new Error("Offline neural network runtime is disabled in unit tests.");
  }

  const [runtime, module] = await Promise.all([
    loadOnnxRuntime(),
    import(/* @vite-ignore */ NINADA_MODULE_URL) as Promise<NinadaModule>,
  ]);
  const createVoice = module.default ?? module.ninada;
  if (typeof createVoice !== "function") {
    throw new Error("The offline neural voice module has no supported entry point.");
  }

  const nav = navigator as Navigator & {
    userAgentData?: { mobile?: boolean };
    deviceMemory?: number;
  };
  const mobileModel =
    Boolean(nav.userAgentData?.mobile) ||
    /android|iphone|ipad|ipod/i.test(nav.userAgent) ||
    (typeof nav.deviceMemory === "number" && nav.deviceMemory <= 4);
  const modelDirectory = mobileModel ? "onnx_mobile" : "onnx";

  return createVoice("gnumanth/ninada", {
    lang: "ta",
    voice: "female",
    device: "wasm",
    cache: true,
    ort: runtime,
    getSession: async () => null,
    models: {
      ta_female: `${modelDirectory}/ta_female.onnx`,
      hi_female: `${modelDirectory}/hi_female.onnx`,
      en_female: `${modelDirectory}/en_female.onnx`,
    },
    onProgress,
  });
}

async function getNinadaVoice(
  onProgress?: (progress: NeuralProgress) => void,
): Promise<NinadaVoice> {
  if (!voicePromise) {
    voicePromise = createNinadaVoice(onProgress).catch((error) => {
      voicePromise = null;
      throw error;
    });
  }
  return voicePromise;
}

async function synthesizeNow(
  params: OfflineNeuralSynthesisParams,
): Promise<OfflineNeuralSynthesisResult> {
  throwIfAborted(params.signal);
  const language = normalizeLanguage(params.languageCode);
  const voice = await getNinadaVoice(params.onProgress);
  throwIfAborted(params.signal);

  const result = await voice.synthesize(params.text, {
    lang: language,
    voice: "female",
  });
  throwIfAborted(params.signal);

  if (!(result.wav instanceof ArrayBuffer) || result.wav.byteLength < 44) {
    throw new Error("The offline voice returned an invalid WAV audio buffer.");
  }

  const modelTier = result.meta?.tier ?? "unknown";
  const provider = modelTier.toLowerCase().includes("neural")
    ? "ninada:onnx"
    : "ninada:klatt";

  return {
    audioData: result.wav.slice(0),
    provider,
    speaker: "ninada-female",
    sampleRate: result.meta?.sampleRate ?? 24000,
    modelTier,
  };
}

/**
 * Synthesizes locally on the device. Ninada caches its ONNX models in CacheStorage;
 * generated WAV clips are cached separately by RailKural in IndexedDB.
 */
export function synthesizeOfflineNeuralSpeech(
  params: OfflineNeuralSynthesisParams,
): Promise<OfflineNeuralSynthesisResult> {
  const next = synthesisQueue.then(() => synthesizeNow(params));
  synthesisQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export async function __resetOfflineNeuralTtsForTests(): Promise<void> {
  const current = voicePromise ? await voicePromise.catch(() => null) : null;
  await current?.dispose?.();
  voicePromise = null;
  synthesisQueue = Promise.resolve();
  testFactory = null;
}

export function __setOfflineNeuralFactoryForTests(factory: NinadaFactory | null): void {
  testFactory = factory;
  voicePromise = null;
}
