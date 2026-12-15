import { LANGUAGES, getOrderedLanguages, typeInfo } from "./announcements";
import { languageTag } from "./speech";
import {
  AMBIENCE_GAIN,
  EXPORT_SAMPLE_RATE,
  INTRO_SOUND_PATH,
  INTRO_VOLUME_SCALE,
  buildVoiceGraph,
  clamp01,
  createAmbiencePlayback,
} from "./audio-engine";
import { FEMALE_AUDITION_CATALOG, SarvamClientError, fetchSarvamSpeech } from "./speech-engine";
import type { HistoryEntry, Language } from "./types";

export type AudioExportScope = "full" | Language;

export const INTRO_TO_SPEECH_GAP_SEC = 0.35;
export const LANGUAGE_PAUSE_SEC = 0.55;
const CLEAN_TAIL_PAD_SEC = 0.2;
const PA_TAIL_PAD_SEC = 0.9;
const MAX_PCM_CEILING = 0.96;

function sanitizeTrainNumberForFilename(trainNumber: string): string {
  const cleaned = trainNumber.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned || "Train";
}

export function buildWavFilename(trainNumber: string, scope: AudioExportScope): string {
  const safeNo = sanitizeTrainNumberForFilename(trainNumber);
  if (scope === "full") return `RailKural_${safeNo}_Full_Announcement.wav`;
  const languageTitle = LANGUAGES.find((item) => item.id === scope)?.label ?? scope.toUpperCase();
  return `RailKural_${safeNo}_${languageTitle}.wav`;
}

export function buildTextFilename(trainNumber: string): string {
  const safeNo = sanitizeTrainNumberForFilename(trainNumber);
  return `RailKural_${safeNo}_Scripts.txt`;
}

export function formatAnnouncementTextExport(entry: HistoryEntry): string {
  const { form, script, createdAt } = entry;
  const info = typeInfo(form.type);
  const orderedLangs = getOrderedLanguages(form.languages);
  const languageNames = orderedLangs
    .map((lang) => LANGUAGES.find((item) => item.id === lang)?.label ?? lang)
    .join(" -> ");

  const lines: string[] = [
    "RailKural Station Announcement Script",
    "=====================================",
    `Train: ${form.trainNumber} ${form.trainName}`,
    `Announcement Type: ${info.label}${
      form.type === "late" ? ` (${Number(form.delayMinutes) || 0} minutes late)` : ""
    }`,
    `Route: ${form.station} -> ${form.destination}`,
  ];

  if (form.via.trim()) {
    lines.push(`Via: ${form.via.trim()}`);
  }

  lines.push(
    `Platform: ${
      info.needsPlatform && form.platform !== null
        ? String(form.platform)
        : "Not applicable for this announcement type"
    }`,
  );
  if (form.type === "coach_position" && form.coaches.trim()) {
    lines.push(`Coaches: ${form.coaches.trim()}`);
  }
  lines.push(`Languages: ${languageNames || "None"}`);
  lines.push(`Voice Profile: ${form.voice === "female" ? "Female" : "Male"}`);
  lines.push(
    `Generated At: ${new Date(createdAt).toISOString()} (${new Date(createdAt).toLocaleString()})`,
  );
  lines.push("");

  for (const section of script.sections) {
    lines.push(`[${section.label}]`);
    lines.push(section.text);
    lines.push("");
  }

  return lines.join("\n").trimEnd() + "\n";
}

export function createTextExportBlob(entry: HistoryEntry): Blob {
  const content = formatAnnouncementTextExport(entry);
  return new Blob([content], { type: "text/plain;charset=utf-8" });
}

export function preventAudioClipping(
  channels: readonly Float32Array[],
  ceiling = MAX_PCM_CEILING,
): Float32Array[] {
  if (channels.length === 0) return [];
  const safeCeiling = Math.max(0.1, Math.min(0.99, ceiling));
  let peak = 0;

  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) {
      const sample = channel[i] ?? 0;
      if (!Number.isFinite(sample)) continue;
      const abs = Math.abs(sample);
      if (abs > peak) peak = abs;
    }
  }

  const scale = peak > safeCeiling ? safeCeiling / peak : 1;
  return channels.map((channel) => {
    const out = new Float32Array(channel.length);
    for (let i = 0; i < channel.length; i++) {
      const raw = channel[i] ?? 0;
      const scaled = Number.isFinite(raw) ? raw * scale : 0;
      out[i] = Math.max(-safeCeiling, Math.min(safeCeiling, scaled));
    }
    return out;
  });
}

export function trimExcessiveSilence(
  channels: readonly Float32Array[],
  sampleRate: number,
  options: { threshold?: number; leadPadSec?: number; tailPadSec?: number } = {},
): Float32Array[] {
  if (channels.length === 0) return [];
  const frameCount = channels[0]?.length ?? 0;
  if (frameCount === 0) return channels.map(() => new Float32Array(0));

  const threshold = options.threshold ?? 0.0005;
  const leadPadSamples = Math.max(0, Math.floor(sampleRate * (options.leadPadSec ?? 0.04)));
  const tailPadSamples = Math.max(0, Math.floor(sampleRate * (options.tailPadSec ?? 0.14)));

  let firstActive = -1;
  let lastActive = -1;

  for (let i = 0; i < frameCount; i++) {
    let active = false;
    for (let ch = 0; ch < channels.length; ch++) {
      const sample = channels[ch]?.[i] ?? 0;
      if (Number.isFinite(sample) && Math.abs(sample) > threshold) {
        active = true;
        break;
      }
    }
    if (active) {
      if (firstActive === -1) firstActive = i;
      lastActive = i;
    }
  }

  if (firstActive === -1 || lastActive === -1) {
    const fallbackLength = Math.min(frameCount, Math.max(1, Math.floor(sampleRate * 0.2)));
    return channels.map((ch) => ch.slice(0, fallbackLength));
  }

  const start = Math.max(0, firstActive - leadPadSamples);
  const end = Math.min(frameCount, lastActive + 1 + tailPadSamples);
  return channels.map((ch) => ch.slice(start, end));
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

export function encodeWavPcm16(
  channels: readonly Float32Array[],
  sampleRate = EXPORT_SAMPLE_RATE,
): ArrayBuffer {
  if (channels.length === 0) {
    throw new Error("Cannot encode WAV from zero channels.");
  }

  const normalizedChannels = preventAudioClipping(channels, MAX_PCM_CEILING);
  const numChannels = normalizedChannels.length;
  const frameCount = normalizedChannels[0]?.length ?? 0;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataByteLength = frameCount * blockAlign;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM format chunk size
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // 16-bit PCM
  writeAscii(view, 36, "data");
  view.setUint32(40, dataByteLength, true);

  let byteOffset = 44;
  for (let frame = 0; frame < frameCount; frame++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = normalizedChannels[ch]?.[frame] ?? 0;
      const clamped = Math.max(-1, Math.min(1, sample));
      const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
      view.setInt16(byteOffset, int16, true);
      byteOffset += 2;
    }
  }

  return buffer;
}

function getOfflineAudioContextConstructor(): typeof OfflineAudioContext | undefined {
  if (typeof window === "undefined") return undefined;
  return (
    window.OfflineAudioContext ??
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
      .webkitOfflineAudioContext
  );
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

export interface ExportAnnouncementWavParams {
  entry: HistoryEntry;
  scope: AudioExportScope;
  introEnabled: boolean;
  volume: number;
  ambienceEnabled: boolean;
  ambienceLevel: number;
  paEffectsEnabled: boolean;
  auditionVoices: Record<Language, string>;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  offlineAudioContextCtor?: typeof OfflineAudioContext;
  decodeAudio?: (data: ArrayBuffer) => Promise<AudioBuffer>;
}

export interface ExportAnnouncementWavResult {
  blob: Blob;
  filename: string;
  durationSec: number;
  sampleRate: number;
}

export async function exportAnnouncementWav({
  entry,
  scope,
  introEnabled,
  volume,
  ambienceEnabled,
  ambienceLevel,
  paEffectsEnabled,
  auditionVoices,
  signal,
  fetchImpl = fetch,
  offlineAudioContextCtor,
  decodeAudio,
}: ExportAnnouncementWavParams): Promise<ExportAnnouncementWavResult> {
  if (signal?.aborted) {
    throw new DOMException("Export cancelled", "AbortError");
  }

  const OfflineCtor = offlineAudioContextCtor ?? getOfflineAudioContextConstructor();
  if (!OfflineCtor) {
    throw new Error(
      "Offline audio rendering is not supported in this browser, so WAV export cannot run.",
    );
  }

  const sectionsToRender =
    scope === "full"
      ? entry.script.sections
      : entry.script.sections.filter((section) => section.id === scope);

  if (sectionsToRender.length === 0) {
    const scopeLabel =
      scope === "full"
        ? "any language"
        : (LANGUAGES.find((item) => item.id === scope)?.label ?? scope);
    throw new Error(`No ${scopeLabel} script is present in the generated announcement.`);
  }

  const decodeHelperCtx = decodeAudio
    ? null
    : new OfflineCtor(2, EXPORT_SAMPLE_RATE, EXPORT_SAMPLE_RATE);

  const decodeAudioBuffer = async (raw: ArrayBuffer): Promise<AudioBuffer> => {
    if (decodeAudio) return decodeAudio(raw);
    if (!decodeHelperCtx) {
      throw new Error("Offline audio decoder unavailable.");
    }
    return decodeHelperCtx.decodeAudioData(raw.slice(0));
  };

  const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;

  let introBuffer: AudioBuffer | null = null;
  if (scope === "full" && introEnabled) {
    try {
      const introRes = await fetchImpl(INTRO_SOUND_PATH, signal ? { signal } : undefined);
      if (introRes.ok) {
        const introBytes = await introRes.arrayBuffer();
        if (introBytes.byteLength > 0) {
          introBuffer = await decodeAudioBuffer(introBytes);
        }
      } else if (isOffline) {
        throw new Error(
          "Offline WAV export unavailable: the station intro chime (TRAN.mp3) is not cached offline yet. Turn off Announcement Intro Sound to export cached speech without the intro chime.",
        );
      }
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) {
        throw new DOMException("Export cancelled", "AbortError");
      }
      if (isOffline) {
        if (error instanceof Error && error.message.includes("Offline WAV export unavailable")) {
          throw error;
        }
        throw new Error(
          "Offline WAV export unavailable: the station intro chime (TRAN.mp3) is not cached offline yet. Turn off Announcement Intro Sound to export cached speech without the intro chime.",
        );
      }
      console.warn("[RailKural Export] Could not load TRAN.mp3 intro for export:", error);
    }
  }

  const speechBuffers: Array<AudioBuffer | null> = new Array(sectionsToRender.length).fill(null);
  const missingOfflineLabels: string[] = [];
  let fatalError: unknown = null;

  for (let i = 0; i < sectionsToRender.length; i++) {
    const section = sectionsToRender[i];
    if (!section) continue;
    if (signal?.aborted) {
      throw new DOMException("Export cancelled", "AbortError");
    }

    const sectionLang: Language = section.id === "ad" ? "en" : section.id;
    const requestedPersona =
      entry.form.voice === "female" ? auditionVoices[sectionLang] : "male-default";
    const useBulbulV4Alternative = entry.form.voice === "female" && requestedPersona === "default";
    const useBulbulV3Female = entry.form.voice === "female" && requestedPersona !== "default";

    if (useBulbulV3Female) {
      const validSpeaker = FEMALE_AUDITION_CATALOG[sectionLang].some(
        (opt) => opt.id === requestedPersona,
      );
      if (!validSpeaker) {
        throw new SarvamClientError(
          `Speaker "${requestedPersona}" is not valid for ${languageTag(section.id)} on bulbul:v3.`,
          400,
          "UNSUPPORTED_SPEAKER",
        );
      }
    }

    try {
      const tts = await fetchSarvamSpeech({
        text: section.text,
        languageCode: languageTag(section.id),
        voice: entry.form.voice,
        ...(useBulbulV3Female
          ? { model: "bulbul:v3" as const, speaker: requestedPersona }
          : useBulbulV4Alternative
            ? { model: "bulbul:v4-flash" as const }
            : {}),
        ...(signal ? { signal } : {}),
        fetchImpl,
      });

      if (signal?.aborted) {
        throw new DOMException("Export cancelled", "AbortError");
      }

      const decoded = await decodeAudioBuffer(tts.audioData);
      speechBuffers[i] = decoded;
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) {
        throw new DOMException("Export cancelled", "AbortError");
      }
      if (error instanceof SarvamClientError && error.code === "OFFLINE_CACHE_MISS") {
        const label =
          section.id === "ad"
            ? "Advertisement"
            : (LANGUAGES.find((item) => item.id === section.id)?.label ?? section.label);
        missingOfflineLabels.push(label);
        continue;
      }
      fatalError = error;
      break;
    }
  }

  if (missingOfflineLabels.length > 0) {
    const uniqueMissing = Array.from(new Set(missingOfflineLabels));
    throw new Error(
      `Offline WAV export unavailable: audio for ${uniqueMissing.join(", ")} is not cached offline yet. Play or export while online to cache ${uniqueMissing.length === 1 ? "it" : "them"}, or download scripts as .txt.`,
    );
  }

  if (fatalError !== null) {
    if (fatalError instanceof SarvamClientError) {
      if (fatalError.code === "SARVAM_UNCONFIGURED") {
        throw new Error(
          "WAV export requires server-side Sarvam TTS (browser SpeechSynthesis fallback cannot be captured as a WAV file).",
        );
      }
      throw new Error(`WAV export failed: ${fatalError.message}`);
    }
    const detail = fatalError instanceof Error ? fatalError.message : String(fatalError);
    throw new Error(`WAV export failed: ${detail}`);
  }

  const readySpeechBuffers = speechBuffers.filter((buf): buf is AudioBuffer => buf !== null);
  if (readySpeechBuffers.length !== sectionsToRender.length) {
    throw new Error("WAV export failed: incomplete audio sections.");
  }

  let totalContentSec = 0;
  if (introBuffer) {
    totalContentSec += Math.max(0.05, introBuffer.duration) + INTRO_TO_SPEECH_GAP_SEC;
  }
  for (let i = 0; i < readySpeechBuffers.length; i++) {
    const dur = Math.max(0.05, readySpeechBuffers[i]?.duration ?? 0.05);
    totalContentSec += dur;
    if (i < readySpeechBuffers.length - 1) {
      totalContentSec += LANGUAGE_PAUSE_SEC;
    }
  }

  const tailPadSec = paEffectsEnabled ? PA_TAIL_PAD_SEC : CLEAN_TAIL_PAD_SEC;
  const totalDurationSec = Math.max(0.25, totalContentSec + tailPadSec);
  const totalFrames = Math.max(1, Math.ceil(totalDurationSec * EXPORT_SAMPLE_RATE));

  const renderCtx = new OfflineCtor(2, totalFrames, EXPORT_SAMPLE_RATE);
  const masterGain = renderCtx.createGain();
  // Keep audible export gain when live monitor volume is muted at 0%
  const exportGain = volume > 0 ? clamp01(volume / 100) : 0.8;
  masterGain.gain.value = exportGain;
  masterGain.connect(renderCtx.destination);

  const { voiceInput, voiceBus } = buildVoiceGraph(renderCtx, masterGain);
  const voiceTarget = paEffectsEnabled ? voiceInput : voiceBus;

  let cursorSec = 0;

  if (introBuffer) {
    const introGain = renderCtx.createGain();
    introGain.gain.value = INTRO_VOLUME_SCALE;
    introGain.connect(masterGain);

    const introSrc = renderCtx.createBufferSource();
    introSrc.buffer = introBuffer;
    introSrc.connect(introGain);
    introSrc.start(cursorSec);
    cursorSec += Math.max(0.05, introBuffer.duration) + INTRO_TO_SPEECH_GAP_SEC;
  }

  for (let i = 0; i < readySpeechBuffers.length; i++) {
    const speechBuffer = readySpeechBuffers[i];
    if (!speechBuffer) continue;
    const speechSrc = renderCtx.createBufferSource();
    speechSrc.buffer = speechBuffer;
    speechSrc.connect(voiceTarget);
    speechSrc.start(cursorSec);
    cursorSec += Math.max(0.05, speechBuffer.duration);
    if (i < readySpeechBuffers.length - 1) {
      cursorSec += LANGUAGE_PAUSE_SEC;
    }
  }

  if (ambienceEnabled && ambienceLevel > 0) {
    const ambienceGain = AMBIENCE_GAIN * clamp01(ambienceLevel / 100);
    const ambienceBus = renderCtx.createGain();
    ambienceBus.connect(masterGain);
    createAmbiencePlayback(renderCtx, ambienceBus);

    if (typeof ambienceBus.gain.setValueAtTime === "function") {
      const fadeInEnd = Math.min(0.18, totalDurationSec * 0.25);
      const fadeOutStart = Math.max(fadeInEnd, totalDurationSec - Math.min(0.35, tailPadSec));
      ambienceBus.gain.setValueAtTime(0.0001, 0);
      ambienceBus.gain.linearRampToValueAtTime(ambienceGain, fadeInEnd);
      ambienceBus.gain.setValueAtTime(ambienceGain, fadeOutStart);
      ambienceBus.gain.linearRampToValueAtTime(0, totalDurationSec);
    } else {
      ambienceBus.gain.value = ambienceGain;
    }
  }

  const renderedBuffer = await renderCtx.startRendering();
  const rawChannels: Float32Array[] = [];
  for (let ch = 0; ch < renderedBuffer.numberOfChannels; ch++) {
    rawChannels.push(renderedBuffer.getChannelData(ch));
  }

  const trimmedChannels = trimExcessiveSilence(rawChannels, renderedBuffer.sampleRate, {
    leadPadSec: 0.03,
    tailPadSec: paEffectsEnabled ? 0.22 : 0.1,
  });
  const wavArrayBuffer = encodeWavPcm16(trimmedChannels, renderedBuffer.sampleRate);
  const finalFrameCount = trimmedChannels[0]?.length ?? renderedBuffer.length;

  return {
    blob: new Blob([wavArrayBuffer], { type: "audio/wav" }),
    filename: buildWavFilename(entry.form.trainNumber, scope),
    durationSec: finalFrameCount / renderedBuffer.sampleRate,
    sampleRate: renderedBuffer.sampleRate,
  };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, 1000);
  }
}
