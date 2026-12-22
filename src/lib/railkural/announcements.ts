import { localizeName } from "./sample-data";
import type {
  AnnouncementForm,
  AnnouncementType,
  FormErrors,
  GeneratedScript,
  Language,
  ScriptSection,
} from "./types";

export interface AnnouncementTypeInfo {
  id: AnnouncementType;
  label: string;
  hint: string;
  needsPlatform: boolean;
}

export const ANNOUNCEMENT_TYPES: AnnouncementTypeInfo[] = [
  {
    id: "on_platform",
    label: "On Platform",
    hint: "Train is standing at the platform",
    needsPlatform: true,
  },
  { id: "arriving", label: "Arriving", hint: "Train is about to arrive", needsPlatform: true },
  { id: "departing", label: "Departing", hint: "Train is ready to leave", needsPlatform: true },
  { id: "late", label: "Running Late", hint: "Train is delayed", needsPlatform: false },
  { id: "cancelled", label: "Cancelled", hint: "Train will not run today", needsPlatform: false },
  {
    id: "coach_position",
    label: "Coach Position",
    hint: "Order of coaches from the engine",
    needsPlatform: true,
  },
];

export const LANGUAGE_ORDER: Language[] = ["ta", "hi", "en"];

export const LANGUAGES: { id: Language; label: string; native: string }[] = [
  { id: "ta", label: "Tamil", native: "தமிழ்" },
  { id: "hi", label: "Hindi", native: "हिन्दी" },
  { id: "en", label: "English", native: "English" },
];

export function typeInfo(type: AnnouncementType): AnnouncementTypeInfo {
  return (
    ANNOUNCEMENT_TYPES.find((item) => item.id === type) ?? {
      id: type,
      label: type,
      hint: "",
      needsPlatform: true,
    }
  );
}

/** Sample script templates. Placeholders in braces are filled from the form. */
export const SCRIPT_TEMPLATES: Record<Language, Record<AnnouncementType, string>> = {
  ta: {
    on_platform:
      "பயணிகளின் கனிவான கவனத்திற்கு. வண்டி எண் {number}, {route} {name}. தற்போது {platform} நடைமேடையில் நிற்கிறது.",
    arriving:
      "பயணிகளின் கனிவான கவனத்திற்கு. வண்டி எண் {number}, {route} {name}. இன்னும் சற்று நேரத்தில் {platform} நடைமேடைக்கு வந்து சேரும்.",
    departing:
      "பயணிகளின் கனிவான கவனத்திற்கு. வண்டி எண் {number}, {route} {name}. {platform} நடைமேடையிலிருந்து புறப்படத் தயாராக உள்ளது. பயணிகள் தங்கள் இருக்கைகளில் அமருமாறு கேட்டுக்கொள்ளப்படுகிறார்கள்.",
    late: "பயணிகளின் கனிவான கவனத்திற்கு. வண்டி எண் {number}, {route} {name}, {delay} நிமிடங்கள் தாமதமாக இயங்குகிறது. பயணிகளுக்கு ஏற்பட்ட சிரமத்திற்கு வருந்துகிறோம்.",
    cancelled:
      "பயணிகளின் கனிவான கவனத்திற்கு. வண்டி எண் {number}, {route} {name}, இன்று ரத்து செய்யப்பட்டுள்ளது. பயணிகளுக்கு ஏற்பட்ட சிரமத்திற்கு வருந்துகிறோம்.",
    coach_position:
      "பயணிகளின் கனிவான கவனத்திற்கு. {platform} நடைமேடையில் உள்ள வண்டி எண் {number}, {route} {name} வண்டியின் பெட்டிகளின் வரிசை, இன்ஜினிலிருந்து: {coaches}.",
  },
  hi: {
    on_platform:
      "यात्रीगण कृपया ध्यान दें। गाड़ी संख्या {number}, {name}, {route}, प्लेटफ़ॉर्म क्रमांक {platform} पर खड़ी है।",
    arriving:
      "यात्रीगण कृपया ध्यान दें। गाड़ी संख्या {number}, {name}, {route}, थोड़ी ही देर में {station} के प्लेटफ़ॉर्म क्रमांक {platform} पर आ रही है।",
    departing:
      "यात्रीगण कृपया ध्यान दें। गाड़ी संख्या {number}, {name}, {route}, {station} के प्लेटफ़ॉर्म क्रमांक {platform} से रवाना होने के लिए तैयार है। यात्रियों से अनुरोध है कि वे अपना स्थान ग्रहण करें।",
    late: "यात्रीगण कृपया ध्यान दें। गाड़ी संख्या {number}, {name}, {route}, अपने निर्धारित समय से {delay} मिनट की देरी से चल रही है। आपको हुई असुविधा के लिए हमें खेद है।",
    cancelled:
      "यात्रीगण कृपया ध्यान दें। गाड़ी संख्या {number}, {name}, {route}, आज रद्द कर दी गई है। आपको हुई असुविधा के लिए हमें खेद है।",
    coach_position:
      "यात्रीगण कृपया ध्यान दें। प्लेटफ़ॉर्म क्रमांक {platform} पर, {route}, गाड़ी संख्या {number}, {name} के डिब्बों की स्थिति इंजन से पीछे की ओर इस प्रकार है: {coaches}।",
  },
  en: {
    on_platform:
      "May I have your attention please. Train number {number}, {name}, {route}, is standing on platform number {platform}.",
    arriving:
      "May I have your attention please. Train number {number}, {name}, {route}, is arriving shortly on platform number {platform}.",
    departing:
      "May I have your attention please. Train number {number}, {name}, {route}, is ready to depart from platform number {platform}. Passengers are requested to take their seats.",
    late: "May I have your attention please. Train number {number}, {name}, {route}, is running late by {delay} minutes. The inconvenience caused is deeply regretted.",
    cancelled:
      "May I have your attention please. Train number {number}, {name}, {route}, has been cancelled today. The inconvenience caused is deeply regretted.",
    coach_position:
      "May I have your attention please. The coach position of train number {number}, {name}, {route}, on platform number {platform}, counted from the engine, is: {coaches}.",
  },
};

export const DEMO_ADVERTISEMENT =
  "Demonstration advertisement: Keep your station clean, and carry a valid ticket for a pleasant journey.";

const DIGITS: Record<Language, readonly string[]> = {
  en: ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"],
  hi: ["शून्य", "एक", "दो", "तीन", "चार", "पांच", "छह", "सात", "आठ", "नौ"],
  ta: ["பூஜ்ஜியம்", "ஒன்று", "இரண்டு", "மூன்று", "நான்கு", "ஐந்து", "ஆறு", "ஏழு", "எட்டு", "ஒன்பது"],
};

// Index 0 is platform 1. Tamil uses ordinals ("ஐந்தாவது நடைமேடை").
const PLATFORM_WORDS: Record<Language, readonly string[]> = {
  en: [
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
  ],
  hi: ["एक", "दो", "तीन", "चार", "पांच", "छह", "सात", "आठ", "नौ", "दस", "ग्यारह", "बारह"],
  ta: [
    "முதலாவது",
    "இரண்டாவது",
    "மூன்றாவது",
    "நான்காவது",
    "ஐந்தாவது",
    "ஆறாவது",
    "ஏழாவது",
    "எட்டாவது",
    "ஒன்பதாவது",
    "பத்தாவது",
    "பதினொன்றாவது",
    "பன்னிரண்டாவது",
  ],
};

/** Splits a comma-separated field into trimmed, non-empty items. */
export function parseList(text: string): string[] {
  return text
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export const TRAIN_NUMBER_PATTERN = /^\d{4,6}$/;

/** Preserves leading zeros while trimming surrounding whitespace. */
export function normalizeTrainNumber(value: string): string {
  return value.trim();
}

export function validateTrainNumber(value: string): string | undefined {
  const clean = normalizeTrainNumber(value);
  if (!TRAIN_NUMBER_PATTERN.test(clean)) {
    return "Enter a train number with 4 to 6 digits.";
  }
  if (/^0+$/.test(clean)) {
    return "Train number cannot be all zeros.";
  }
  return undefined;
}

export function isValidTrainNumber(value: string): boolean {
  return validateTrainNumber(value) === undefined;
}

/** Train numbers are read out digit by digit on station announcements. */
export function spellDigits(value: string, lang: Language): string {
  const separator = lang === "ta" ? ", " : " ";
  return [...normalizeTrainNumber(value)]
    .map((char) => (/^\d$/.test(char) ? (DIGITS[lang][Number(char)] ?? char) : char))
    .join(separator);
}

function platformWord(platform: number | null, lang: Language): string {
  if (platform === null) return "";
  return PLATFORM_WORDS[lang][platform - 1] ?? String(platform);
}

function joinList(items: string[], lang: Language): string {
  if (items.length <= 1 || lang === "ta") return items.join(", ");
  const last = items[items.length - 1] ?? "";
  const joiner = lang === "hi" ? " और " : " and ";
  return `${items.slice(0, -1).join(", ")}${joiner}${last}`;
}

function tamilFromStation(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "";
  if (trimmed === "திண்டுக்கல்") return "திண்டுக்கல்லில் இருந்து";
  if (!/[\u0B80-\u0BFF]/.test(trimmed)) {
    return `${trimmed} நிலையத்தில் இருந்து`;
  }
  if (trimmed.endsWith("ம்")) {
    return `${trimmed.slice(0, -1)}த்தில் இருந்து`;
  }
  if (/[ிீை]$/.test(trimmed)) {
    return `${trimmed}யில் இருந்து`;
  }
  if (trimmed.endsWith("ு")) {
    return `${trimmed.slice(0, -1)}ில் இருந்து`;
  }
  if (trimmed.endsWith("்")) {
    return `${trimmed.slice(0, -1)}ில் இருந்து`;
  }
  return `${trimmed}ல் இருந்து`;
}

function routePhrase(form: AnnouncementForm, lang: Language): string {
  const origin = localizeName(form.station, lang);
  const destination = localizeName(form.destination, lang);
  const via = joinList(
    parseList(form.via).map((stop) => localizeName(stop, lang)),
    lang,
  );

  if (lang === "en") {
    const fromPart = origin ? `from ${origin}` : "";
    const toPart = destination ? `to ${destination}` : "";
    const viaPart = via ? `via ${via}` : "";
    return [fromPart, toPart, viaPart].filter(Boolean).join(" ");
  }

  if (lang === "hi") {
    const fromPart = origin ? `${origin} से` : "";
    const viaPart = via ? `${via} होते हुए` : "";
    const destPart = destination ? `${destination} जाने वाली` : "";
    return [fromPart, viaPart, destPart].filter(Boolean).join(" ");
  }

  const fromPart = origin ? tamilFromStation(origin) : "";
  const viaPart = via ? `${via} வழியாக` : "";
  const destPart = destination ? `${destination} வரை செல்லும்` : "";
  const toClause = [viaPart, destPart].filter(Boolean).join(" ");
  return [fromPart, toClause].filter(Boolean).join(", ");
}

function fillTemplate(template: string, values: Record<string, string>): string {
  return template
    .replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match)
    .replace(/,\s*,/g, ",")
    .replace(/ में\s+के प्लेटफ़ॉर्म/g, " में प्लेटफ़ॉर्म")
    .replace(/,\s+के प्लेटफ़ॉर्म/g, ", प्लेटफ़ॉर्म")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function validateForm(form: AnnouncementForm): FormErrors {
  const errors: FormErrors = {};
  const info = typeInfo(form.type);

  const trainNumberError = validateTrainNumber(form.trainNumber);
  if (trainNumberError) errors.trainNumber = trainNumberError;

  const name = form.trainName.trim();
  if (name.length < 2) errors.trainName = "Enter the train name.";
  else if (name.length > 60) errors.trainName = "Keep the train name under 60 characters.";

  const station = form.station.trim();
  if (station.length < 2) errors.station = "Enter the origin station.";

  const destination = form.destination.trim();
  if (destination.length < 2) errors.destination = "Enter the destination station.";
  else if (destination.toLowerCase() === station.toLowerCase())
    errors.destination = "The destination must differ from the origin station.";

  if (parseList(form.via).length > 10) errors.via = "List at most 10 intermediate stations.";

  if (info.needsPlatform && form.platform === null) errors.platform = "Choose a platform number.";

  if (form.languages.length === 0) errors.languages = "Choose at least one language.";

  if (form.type === "late") {
    const minutes = Number(form.delayMinutes);
    if (!/^\d+$/.test(form.delayMinutes.trim()) || minutes < 1 || minutes > 1440)
      errors.delayMinutes = "Enter the delay in minutes, from 1 to 1440.";
  }

  if (form.type === "coach_position" && parseList(form.coaches).length < 2)
    errors.coaches = "List at least two coaches, separated by commas.";

  return errors;
}

export function isValid(form: AnnouncementForm): boolean {
  return Object.keys(validateForm(form)).length === 0;
}

export function getOrderedLanguages(selected: readonly Language[]): Language[] {
  return LANGUAGE_ORDER.filter((lang) => selected.includes(lang));
}

export function generateAnnouncement(form: AnnouncementForm): GeneratedScript {
  const sections: ScriptSection[] = [];
  if (form.playAd) {
    const adText = form.customAdText?.trim() || DEMO_ADVERTISEMENT;
    sections.push({ id: "ad", label: "Advertisement (demo)", text: adText });
  }

  for (const lang of getOrderedLanguages(form.languages)) {
    const text = fillTemplate(SCRIPT_TEMPLATES[lang][form.type], {
      number: spellDigits(form.trainNumber, lang),
      name: localizeName(form.trainName, lang),
      route: routePhrase(form, lang),
      station: localizeName(form.station, lang),
      destination: localizeName(form.destination, lang),
      platform: platformWord(form.platform, lang),
      delay: String(Number(form.delayMinutes) || 0),
      coaches: parseList(form.coaches).join(", "),
    });
    const label = LANGUAGES.find((item) => item.id === lang)?.label ?? lang;
    sections.push({ id: lang, label, text });
  }

  return { sections, fullText: sections.map((section) => section.text).join("\n\n") };
}
