import { getOrderedLanguages, normalizeTrainNumber, validateForm } from "./announcements";
import { FEMALE_AUDITION_CATALOG } from "./speech-engine";
import type {
  AnnouncementForm,
  AnnouncementType,
  Language,
  SharedPresetPayload,
  Voice,
} from "./types";

export const SHARE_QUERY_PARAM = "preset";
export const MAX_SHARE_PARAM_LENGTH = 2048;
export const MAX_SHARE_DECODED_BYTES = 1600;

const VALID_TYPES = new Set<AnnouncementType>([
  "on_platform",
  "arriving",
  "departing",
  "late",
  "cancelled",
  "coach_position",
]);

const VALID_LANGUAGES = new Set<Language>(["ta", "hi", "en"]);

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(token: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(token)) return null;
  const padLength = (4 - (token.length % 4)) % 4;
  const padded = token.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLength);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) return false;
  }
  return true;
}

interface WireSharePresetV1 {
  ver: 1;
  n: string;
  nm: string;
  t: AnnouncementType;
  pf: number | null;
  st: string;
  ds: string;
  v?: string;
  l: Language[];
  vc: Voice;
  ad: boolean;
  adt?: string;
  dl?: string;
  cc?: string;
  av?: Partial<Record<Language, string>>;
}

function sanitizeAuditionSubset(raw: unknown): Partial<Record<Language, string>> | undefined {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) return undefined;
  const out: Partial<Record<Language, string>> = {};
  for (const lang of ["ta", "hi", "en"] as const) {
    const value = raw[lang];
    if (value === undefined) continue;
    if (typeof value !== "string") return undefined;
    const normalized = value.trim().toLowerCase();
    const isAllowed =
      normalized === "default" ||
      FEMALE_AUDITION_CATALOG[lang].some((opt) => opt.id === normalized);
    if (!isAllowed) return undefined;
    out[lang] = normalized;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function encodeSharePreset(
  form: AnnouncementForm,
  auditionVoices?: Record<Language, string>,
): string {
  const orderedLanguages = getOrderedLanguages(form.languages);
  const customAd = form.customAdText?.trim().slice(0, 300) ?? "";
  const via = form.via.trim().slice(0, 200);
  const coaches = form.coaches.trim().slice(0, 200);

  let nonDefaultVoices: Partial<Record<Language, string>> | undefined;
  if (form.voice === "female" && auditionVoices) {
    const diff: Partial<Record<Language, string>> = {};
    for (const lang of ["ta", "hi", "en"] as const) {
      const persona = auditionVoices[lang];
      if (persona && persona !== "simran") {
        diff[lang] = persona;
      }
    }
    if (Object.keys(diff).length > 0) {
      nonDefaultVoices = diff;
    }
  }

  const wire: WireSharePresetV1 = {
    ver: 1,
    n: normalizeTrainNumber(form.trainNumber).slice(0, 6),
    nm: form.trainName.trim().slice(0, 60),
    t: form.type,
    pf: form.platform,
    st: form.station.trim().slice(0, 80),
    ds: form.destination.trim().slice(0, 80),
    ...(via ? { v: via } : {}),
    l: orderedLanguages.length > 0 ? orderedLanguages : ["ta", "hi", "en"],
    vc: form.voice,
    ad: Boolean(form.playAd),
    ...(customAd ? { adt: customAd } : {}),
    ...(form.type === "late" && form.delayMinutes.trim()
      ? { dl: form.delayMinutes.trim().slice(0, 4) }
      : {}),
    ...(form.type === "coach_position" && coaches ? { cc: coaches } : {}),
    ...(nonDefaultVoices ? { av: nonDefaultVoices } : {}),
  };

  const json = JSON.stringify(wire);
  const bytes = new TextEncoder().encode(json);
  const encoded = bytesToBase64Url(bytes);
  if (encoded.length > MAX_SHARE_PARAM_LENGTH) {
    throw new Error("Announcement details are too long to fit in a shareable URL.");
  }
  return encoded;
}

export function buildSharePresetUrl(
  form: AnnouncementForm,
  baseUrl: string,
  auditionVoices?: Record<Language, string>,
): string {
  const token = encodeSharePreset(form, auditionVoices);
  const url = new URL("/", baseUrl);
  url.searchParams.set(SHARE_QUERY_PARAM, token);
  return url.toString();
}

export type ParseSharePresetResult =
  { ok: true; preset: SharedPresetPayload } | { ok: false; error: string };

export function parseSharePresetParam(rawParam: string): ParseSharePresetResult {
  if (typeof rawParam !== "string" || !rawParam.trim()) {
    return { ok: false, error: "The shared preset link is empty." };
  }

  const trimmed = rawParam.trim();
  if (trimmed.length > MAX_SHARE_PARAM_LENGTH) {
    return {
      ok: false,
      error: "The shared preset link exceeds the maximum supported size and was rejected.",
    };
  }

  const bytes = base64UrlToBytes(trimmed);
  if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_SHARE_DECODED_BYTES) {
    return {
      ok: false,
      error: "The shared preset link is malformed or corrupted.",
    };
  }

  let jsonText: string;
  try {
    jsonText = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, error: "The shared preset link contains invalid characters." };
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(jsonText) as unknown;
  } catch {
    return { ok: false, error: "The shared preset link could not be decoded." };
  }

  if (!isPlainObject(parsedRaw) || parsedRaw["ver"] !== 1) {
    return {
      ok: false,
      error: "The shared preset link format is unrecognized or unsupported.",
    };
  }

  const trainNumber =
    typeof parsedRaw["n"] === "string" ? normalizeTrainNumber(parsedRaw["n"]) : "";
  const trainName = typeof parsedRaw["nm"] === "string" ? parsedRaw["nm"].trim() : "";
  const typeRaw = parsedRaw["t"];
  const platformRaw = parsedRaw["pf"];
  const station = typeof parsedRaw["st"] === "string" ? parsedRaw["st"].trim() : "";
  const destination = typeof parsedRaw["ds"] === "string" ? parsedRaw["ds"].trim() : "";
  const via = typeof parsedRaw["v"] === "string" ? parsedRaw["v"].trim().slice(0, 200) : "";
  const voiceRaw = parsedRaw["vc"];
  const playAdRaw = parsedRaw["ad"];
  const customAdText =
    typeof parsedRaw["adt"] === "string" ? parsedRaw["adt"].trim().slice(0, 300) : "";
  const delayMinutes =
    typeof parsedRaw["dl"] === "string" ? parsedRaw["dl"].trim().slice(0, 4) : "30";
  const coaches = typeof parsedRaw["cc"] === "string" ? parsedRaw["cc"].trim().slice(0, 200) : "";

  if (typeof typeRaw !== "string" || !VALID_TYPES.has(typeRaw as AnnouncementType)) {
    return { ok: false, error: "The shared preset has an invalid announcement type." };
  }

  const platform =
    platformRaw === null
      ? null
      : typeof platformRaw === "number" &&
          Number.isInteger(platformRaw) &&
          platformRaw >= 1 &&
          platformRaw <= 12
        ? platformRaw
        : undefined;
  if (platform === undefined) {
    return { ok: false, error: "The shared preset has an invalid platform number." };
  }

  if (!Array.isArray(parsedRaw["l"])) {
    return { ok: false, error: "The shared preset has an invalid language selection." };
  }
  const languages = getOrderedLanguages(
    Array.from(
      new Set(
        parsedRaw["l"].filter(
          (item): item is Language =>
            typeof item === "string" && VALID_LANGUAGES.has(item as Language),
        ),
      ),
    ),
  );

  if (voiceRaw !== "male" && voiceRaw !== "female") {
    return { ok: false, error: "The shared preset has an invalid voice profile." };
  }
  if (typeof playAdRaw !== "boolean") {
    return { ok: false, error: "The shared preset has an invalid advertisement setting." };
  }

  const auditionVoices = sanitizeAuditionSubset(parsedRaw["av"]);

  const form: AnnouncementForm = {
    trainNumber,
    trainName,
    type: typeRaw as AnnouncementType,
    platform,
    station,
    destination,
    via,
    languages,
    voice: voiceRaw,
    playAd: playAdRaw,
    delayMinutes,
    coaches,
    ...(customAdText ? { customAdText } : {}),
  };

  const validationErrors = validateForm(form);
  const firstError = Object.values(validationErrors).find(Boolean);
  if (firstError) {
    return {
      ok: false,
      error: `The shared preset is incomplete or invalid: ${firstError}`,
    };
  }

  return {
    ok: true,
    preset: {
      form,
      ...(auditionVoices ? { auditionVoices } : {}),
    },
  };
}
