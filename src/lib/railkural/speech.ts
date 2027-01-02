import type { ScriptSection, Voice } from "./types";

export const TAMIL_LOCALE = "ta-IN";
export const TAMIL_UNAVAILABLE_MESSAGE = "Tamil voice is not available in this browser/device.";

const FEMALE_VOICE_PATTERN =
  /\b(female|woman)\b|zira|samantha|susan|heera|lekha|pallavi|vani|kavitha|shruti|kalpana|swara|neerja|kany|kani/i;
const MALE_VOICE_PATTERN =
  /\b(male|man)\b|david|mark|ravi|rishi|valluvar|prabhat|madhur|mohan|hemant/i;

export function normalizeLanguageTag(lang: string): string {
  return lang.trim().toLowerCase().replace(/_/g, "-");
}

export function languageTag(id: ScriptSection["id"]): string {
  if (id === "ta") return TAMIL_LOCALE;
  if (id === "hi") return "hi-IN";
  return "en-IN";
}

export function isTamilLanguageCode(lang: string): boolean {
  const normalized = normalizeLanguageTag(lang);
  return normalized === "ta" || normalized.startsWith("ta-");
}

export function getTamilVoices(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  return voices.filter((voice) => isTamilLanguageCode(voice.lang));
}

function matchesGenderPreference(name: string, preferred: Voice): boolean {
  return preferred === "female" ? FEMALE_VOICE_PATTERN.test(name) : MALE_VOICE_PATTERN.test(name);
}

export function chooseVoice(
  voices: readonly SpeechSynthesisVoice[],
  lang: string,
  preferred: Voice,
  options: { localOnly?: boolean } = {},
): SpeechSynthesisVoice | undefined {
  // Hybrid playback must never silently switch to a network-backed browser voice.
  // localService voices are supplied by the operating system/browser on the device.
  const candidates = options.localOnly ? voices.filter((voice) => voice.localService) : voices;
  if (isTamilLanguageCode(lang)) {
    const tamilVoices = getTamilVoices(candidates);
    if (tamilVoices.length === 0) return undefined;

    const exactLocaleVoices = tamilVoices.filter(
      (voice) => normalizeLanguageTag(voice.lang) === "ta-in",
    );
    return (
      exactLocaleVoices.find((voice) => matchesGenderPreference(voice.name, preferred)) ??
      exactLocaleVoices[0] ??
      tamilVoices.find((voice) => matchesGenderPreference(voice.name, preferred)) ??
      tamilVoices[0]
    );
  }

  const baseLang = normalizeLanguageTag(lang).slice(0, 2);
  const matches = candidates.filter((voice) => {
    const normalized = normalizeLanguageTag(voice.lang);
    return normalized === baseLang || normalized.startsWith(`${baseLang}-`);
  });

  return (
    matches.find((voice) => matchesGenderPreference(voice.name, preferred)) ??
    matches[0] ??
    candidates.find((voice) => voice.default)
  );
}

export async function refreshBrowserVoices(
  synthesis: SpeechSynthesis,
  timeoutMs = 250,
): Promise<SpeechSynthesisVoice[]> {
  const immediate = synthesis.getVoices();
  if (immediate.length > 0) return immediate;

  return new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timerId);
      synthesis.removeEventListener?.("voiceschanged", handleVoicesChanged);
      resolve(synthesis.getVoices());
    };

    const handleVoicesChanged = () => {
      if (synthesis.getVoices().length > 0) {
        finish();
      }
    };

    const timerId = setTimeout(finish, timeoutMs);
    synthesis.addEventListener?.("voiceschanged", handleVoicesChanged);
  });
}
