import { getOrderedLanguages, isValidTrainNumber, normalizeTrainNumber } from "./announcements";
import {
  DEFAULT_AUDIO_CACHE_MAX_MB,
  MAX_AUDIO_CACHE_MAX_MB,
  MIN_AUDIO_CACHE_MAX_MB,
} from "./audio-cache";
import { DEFAULT_FORM } from "./sample-data";
import { DEFAULT_CAMERA_STEP_SEC, DEFAULT_PLATFORM_WAIT_SEC } from "./simulation";
import { FEMALE_AUDITION_CATALOG } from "./speech-engine";
import { MAX_QUEUE_ITEMS, normalizeRepeatConfig } from "./queue";
import type {
  AnnouncementForm,
  AnnouncementType,
  FormPreferences,
  HistoryEntry,
  Language,
  QueueItemStatus,
  QueueWorkflowMeta,
  QueuedAnnouncement,
  SampleTrain,
  SavedTemplate,
  ScriptSection,
  SimulationPreferences,
  TrainRequest,
  UserPreferences,
  Voice,
} from "./types";

export const STORAGE_KEYS = {
  history: "railkural.history.v1",
  templates: "railkural.templates.v1",
  requests: "railkural.requests.v1",
  customTrains: "railkural.custom-trains.v1",
  favouriteTrains: "railkural.favourite-trains.v1",
  recentTrains: "railkural.recent-trains.v1",
  preferences: "railkural.preferences.v1",
  queue: "railkural.queue.v1",
} as const;

export const MAX_HISTORY_ENTRIES = 50;
export const MAX_RECENT_TRAINS = 10;
export const DEFAULT_VOLUME = 80;
export const DEFAULT_INTRO_ENABLED = true;
export const DEFAULT_AMBIENCE_ENABLED = true;
export const DEFAULT_AMBIENCE_LEVEL = 100;
export const DEFAULT_PA_EFFECTS_ENABLED = true;
export const DEFAULT_LED_CYCLE_SEC = 4.5;

export const DEFAULT_AUDITION_VOICES: Record<Language, string> = {
  ta: "simran",
  en: "simran",
  hi: "simran",
};

export const DEFAULT_FORM_PREFERENCES: FormPreferences = {
  languages: getOrderedLanguages(DEFAULT_FORM.languages),
  voice: DEFAULT_FORM.voice,
  playAd: DEFAULT_FORM.playAd,
};

export const DEFAULT_SIMULATION_PREFERENCES: SimulationPreferences = {
  platformWaitSec: DEFAULT_PLATFORM_WAIT_SEC,
  autoCameraDefault: true,
  cameraStepSec: DEFAULT_CAMERA_STEP_SEC,
  ledCycleSec: DEFAULT_LED_CYCLE_SEC,
};

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  volume: DEFAULT_VOLUME,
  introEnabled: DEFAULT_INTRO_ENABLED,
  ambienceEnabled: DEFAULT_AMBIENCE_ENABLED,
  ambienceLevel: DEFAULT_AMBIENCE_LEVEL,
  paEffectsEnabled: DEFAULT_PA_EFFECTS_ENABLED,
  auditionVoices: { ...DEFAULT_AUDITION_VOICES },
  formPreferences: {
    languages: [...DEFAULT_FORM_PREFERENCES.languages],
    voice: DEFAULT_FORM_PREFERENCES.voice,
    playAd: DEFAULT_FORM_PREFERENCES.playAd,
  },
  simulation: { ...DEFAULT_SIMULATION_PREFERENCES },
  defaultStation: "",
  audioCacheMaxMb: DEFAULT_AUDIO_CACHE_MAX_MB,
};

export interface PersistedRailKuralSnapshot {
  history?: HistoryEntry[] | undefined;
  templates?: SavedTemplate[] | undefined;
  requests?: TrainRequest[] | undefined;
  customTrains?: SampleTrain[] | undefined;
  favouriteTrains?: string[] | undefined;
  recentTrains?: string[] | undefined;
  preferences?: Partial<UserPreferences> | undefined;
  queue?: QueuedAnnouncement[] | undefined;
}

const VALID_ANNOUNCEMENT_TYPES = new Set<AnnouncementType>([
  "on_platform",
  "arriving",
  "departing",
  "late",
  "cancelled",
  "coach_position",
]);

const VALID_LANGUAGES = new Set<Language>(["ta", "hi", "en"]);
const VALID_SECTION_IDS = new Set<ScriptSection["id"]>(["ta", "hi", "en", "ad"]);
const VALID_QUEUE_STATUSES = new Set<QueueItemStatus>([
  "pending",
  "playing",
  "completed",
  "cancelled",
  "failed",
  "overdue",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function getBrowserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function safeReadJson(key: string): { ok: true; value: unknown } | { ok: false } {
  const storage = getBrowserStorage();
  if (!storage) return { ok: false };

  let raw: string | null = null;
  try {
    raw = storage.getItem(key);
  } catch (error) {
    console.warn(`[RailKural Storage] Could not read key "${key}":`, error);
    return { ok: false };
  }

  if (raw === null) return { ok: false };

  try {
    return { ok: true, value: JSON.parse(raw) as unknown };
  } catch (error) {
    console.warn(`[RailKural Storage] Ignoring corrupted JSON in "${key}":`, error);
    return { ok: false };
  }
}

export function safeWriteJson(key: string, value: unknown): boolean {
  const storage = getBrowserStorage();
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn(`[RailKural Storage] Could not write key "${key}":`, error);
    return false;
  }
}

function sanitizeLanguages(raw: unknown): Language[] {
  if (!Array.isArray(raw)) return [];
  const valid = raw.filter(
    (item): item is Language => typeof item === "string" && VALID_LANGUAGES.has(item as Language),
  );
  return getOrderedLanguages(Array.from(new Set(valid)));
}

function sanitizeVoice(raw: unknown): Voice | undefined {
  return raw === "male" || raw === "female" ? raw : undefined;
}

export function sanitizeAnnouncementForm(raw: unknown): AnnouncementForm | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw["trainNumber"] !== "string" ||
    typeof raw["trainName"] !== "string" ||
    typeof raw["type"] !== "string" ||
    !VALID_ANNOUNCEMENT_TYPES.has(raw["type"] as AnnouncementType) ||
    typeof raw["station"] !== "string" ||
    typeof raw["destination"] !== "string"
  ) {
    return null;
  }

  const platformRaw = raw["platform"];
  const platform =
    platformRaw === null
      ? null
      : typeof platformRaw === "number" &&
          Number.isInteger(platformRaw) &&
          platformRaw >= 1 &&
          platformRaw <= 12
        ? platformRaw
        : null;

  const languages = sanitizeLanguages(raw["languages"]);
  // Always enforce the locked female voice even when loading legacy saved records.
  const voice: Voice = "female";

  const customAdRaw =
    typeof raw["customAdText"] === "string" ? raw["customAdText"].trim().slice(0, 300) : "";

  return {
    trainNumber: normalizeTrainNumber(raw["trainNumber"]),
    trainName: raw["trainName"],
    type: raw["type"] as AnnouncementType,
    platform,
    station: raw["station"],
    destination: raw["destination"],
    via: typeof raw["via"] === "string" ? raw["via"] : "",
    languages: languages.length > 0 ? languages : [...DEFAULT_FORM_PREFERENCES.languages],
    voice,
    playAd: typeof raw["playAd"] === "boolean" ? raw["playAd"] : false,
    delayMinutes: typeof raw["delayMinutes"] === "string" ? raw["delayMinutes"] : "30",
    coaches: typeof raw["coaches"] === "string" ? raw["coaches"] : "",
    ...(customAdRaw ? { customAdText: customAdRaw } : {}),
  };
}

export function sanitizeHistoryEntries(raw: unknown): HistoryEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;

  const entries: HistoryEntry[] = [];
  const seenIds = new Set<string>();

  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (typeof item["id"] !== "string" || !item["id"] || seenIds.has(item["id"])) continue;
    if (typeof item["createdAt"] !== "number" || !Number.isFinite(item["createdAt"])) continue;

    const form = sanitizeAnnouncementForm(item["form"]);
    if (!form) continue;

    const scriptRaw = item["script"];
    if (!isRecord(scriptRaw) || !Array.isArray(scriptRaw["sections"])) continue;
    if (typeof scriptRaw["fullText"] !== "string") continue;

    const sections: ScriptSection[] = [];
    let sectionsValid = true;
    for (const sec of scriptRaw["sections"]) {
      if (
        !isRecord(sec) ||
        typeof sec["id"] !== "string" ||
        !VALID_SECTION_IDS.has(sec["id"] as ScriptSection["id"]) ||
        typeof sec["label"] !== "string" ||
        typeof sec["text"] !== "string"
      ) {
        sectionsValid = false;
        break;
      }
      sections.push({
        id: sec["id"] as ScriptSection["id"],
        label: sec["label"],
        text: sec["text"],
      });
    }
    if (!sectionsValid) continue;

    seenIds.add(item["id"]);
    entries.push({
      id: item["id"],
      createdAt: item["createdAt"],
      form,
      script: {
        sections,
        fullText: scriptRaw["fullText"],
      },
    });

    if (entries.length >= MAX_HISTORY_ENTRIES) break;
  }

  return entries;
}

export function sanitizeTemplates(raw: unknown): SavedTemplate[] | undefined {
  if (!Array.isArray(raw)) return undefined;

  const templates: SavedTemplate[] = [];
  const seenIds = new Set<string>();

  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (typeof item["id"] !== "string" || !item["id"] || seenIds.has(item["id"])) continue;
    if (typeof item["name"] !== "string" || !item["name"].trim()) continue;
    if (item["demo"] === true) continue;

    const form = sanitizeAnnouncementForm(item["form"]);
    if (!form) continue;

    const category =
      typeof item["category"] === "string" && item["category"].trim()
        ? item["category"].trim().slice(0, 40)
        : undefined;
    const tags = Array.isArray(item["tags"])
      ? Array.from(
          new Set(
            item["tags"]
              .filter((t): t is string => typeof t === "string")
              .map((t) => t.trim().slice(0, 24))
              .filter(Boolean),
          ),
        ).slice(0, 10)
      : undefined;
    const updatedAt =
      typeof item["updatedAt"] === "number" && Number.isFinite(item["updatedAt"])
        ? item["updatedAt"]
        : undefined;

    seenIds.add(item["id"]);
    templates.push({
      id: item["id"],
      name: item["name"],
      demo: false,
      form,
      ...(category ? { category } : {}),
      ...(tags && tags.length > 0 ? { tags } : {}),
      ...(updatedAt !== undefined ? { updatedAt } : {}),
    });
  }

  return templates;
}

export function sanitizeRequests(raw: unknown): TrainRequest[] | undefined {
  if (!Array.isArray(raw)) return undefined;

  const requests: TrainRequest[] = [];
  const seenIds = new Set<string>();

  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (typeof item["id"] !== "string" || !item["id"] || seenIds.has(item["id"])) continue;
    if (typeof item["createdAt"] !== "number" || !Number.isFinite(item["createdAt"])) continue;
    if (
      typeof item["trainNumber"] !== "string" ||
      !isValidTrainNumber(item["trainNumber"]) ||
      typeof item["trainName"] !== "string"
    )
      continue;

    seenIds.add(item["id"]);
    requests.push({
      id: item["id"],
      createdAt: item["createdAt"],
      trainNumber: normalizeTrainNumber(item["trainNumber"]),
      trainName: item["trainName"],
      note: typeof item["note"] === "string" ? item["note"] : "",
    });
  }

  return requests;
}

export function sanitizeCustomTrains(raw: unknown): SampleTrain[] | undefined {
  if (!Array.isArray(raw)) return undefined;

  const byNumber = new Map<string, SampleTrain>();

  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (
      typeof item["number"] !== "string" ||
      !isValidTrainNumber(item["number"]) ||
      typeof item["name"] !== "string" ||
      !item["name"].trim() ||
      typeof item["origin"] !== "string" ||
      !item["origin"].trim() ||
      typeof item["destination"] !== "string" ||
      !item["destination"].trim()
    ) {
      continue;
    }

    const departs =
      typeof item["departs"] === "string" && item["departs"].trim()
        ? item["departs"].trim()
        : item["departs"] === undefined || item["departs"] === null || item["departs"] === ""
          ? "--:--"
          : null;
    const arrives =
      typeof item["arrives"] === "string" && item["arrives"].trim()
        ? item["arrives"].trim()
        : item["arrives"] === undefined || item["arrives"] === null || item["arrives"] === ""
          ? "--:--"
          : null;
    const validTime = (value: string | null): value is string =>
      value !== null && (value === "--:--" || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value));
    const platform =
      item["platform"] === null
        ? null
        : item["platform"] === undefined
          ? 1
          : typeof item["platform"] === "number" &&
              Number.isInteger(item["platform"]) &&
              item["platform"] >= 1 &&
              item["platform"] <= 12
            ? item["platform"]
            : null;

    if (!validTime(departs) || !validTime(arrives)) continue;
    if (item["platform"] !== null && item["platform"] !== undefined && platform === null) continue;

    const cleanNumber = normalizeTrainNumber(item["number"]);
    const via = Array.isArray(item["via"])
      ? item["via"].filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      : [];
    const coaches = Array.isArray(item["coaches"])
      ? item["coaches"].filter((c): c is string => typeof c === "string" && c.trim().length > 0)
      : [];

    byNumber.set(cleanNumber, {
      number: cleanNumber,
      name: item["name"].trim(),
      origin: item["origin"].trim(),
      destination: item["destination"].trim(),
      via,
      departs,
      arrives,
      platform,
      coaches,
    });
  }

  return Array.from(byNumber.values()).sort((a, b) => a.number.localeCompare(b.number));
}

export function sanitizeTrainNumberList(
  raw: unknown,
  maxItems = MAX_RECENT_TRAINS,
): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;

  const result: string[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    const rawNum =
      typeof item === "string"
        ? item
        : isRecord(item) && typeof item["number"] === "string"
          ? item["number"]
          : null;
    if (!rawNum) continue;
    const clean = normalizeTrainNumber(rawNum);
    if (!isValidTrainNumber(clean) || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
    if (result.length >= maxItems) break;
  }

  return result;
}

function sanitizeAuditionVoices(raw: unknown): Record<Language, string> | undefined {
  if (!isRecord(raw)) return undefined;
  return { ...DEFAULT_AUDITION_VOICES };
}

function sanitizeFormPreferences(raw: unknown): FormPreferences | undefined {
  if (!isRecord(raw)) return undefined;

  const languages = sanitizeLanguages(raw["languages"]);
  const voice = sanitizeVoice(raw["voice"]);
  const playAd = typeof raw["playAd"] === "boolean" ? raw["playAd"] : undefined;

  if (languages.length === 0 && voice === undefined && playAd === undefined) {
    return undefined;
  }

  return {
    languages: languages.length > 0 ? languages : [...DEFAULT_FORM_PREFERENCES.languages],
    voice: "female",
    playAd: playAd ?? DEFAULT_FORM_PREFERENCES.playAd,
  };
}

function clampStep(value: number, min: number, max: number, step = 0.5): number {
  const clamped = Math.max(min, Math.min(max, value));
  return Math.round(clamped / step) * step;
}

function sanitizeSimulationPreferences(raw: unknown): SimulationPreferences | undefined {
  if (!isRecord(raw)) return undefined;

  const hasWait =
    typeof raw["platformWaitSec"] === "number" && Number.isFinite(raw["platformWaitSec"]);
  const hasAuto = typeof raw["autoCameraDefault"] === "boolean";
  const hasCamStep =
    typeof raw["cameraStepSec"] === "number" && Number.isFinite(raw["cameraStepSec"]);
  const hasLedCycle = typeof raw["ledCycleSec"] === "number" && Number.isFinite(raw["ledCycleSec"]);

  if (!hasWait && !hasAuto && !hasCamStep && !hasLedCycle) return undefined;

  return {
    platformWaitSec: hasWait
      ? clampStep(raw["platformWaitSec"] as number, 2, 20)
      : DEFAULT_SIMULATION_PREFERENCES.platformWaitSec,
    autoCameraDefault: hasAuto
      ? (raw["autoCameraDefault"] as boolean)
      : DEFAULT_SIMULATION_PREFERENCES.autoCameraDefault,
    cameraStepSec: hasCamStep
      ? clampStep(raw["cameraStepSec"] as number, 2, 15)
      : DEFAULT_SIMULATION_PREFERENCES.cameraStepSec,
    ledCycleSec: hasLedCycle
      ? clampStep(raw["ledCycleSec"] as number, 2, 12)
      : DEFAULT_SIMULATION_PREFERENCES.ledCycleSec,
  };
}

export function sanitizePreferences(raw: unknown): Partial<UserPreferences> | undefined {
  if (!isRecord(raw)) return undefined;

  const prefs: Partial<UserPreferences> = {};

  if (typeof raw["volume"] === "number" && Number.isFinite(raw["volume"])) {
    prefs.volume = Math.max(0, Math.min(100, Math.round(raw["volume"])));
  }

  if (typeof raw["introEnabled"] === "boolean") {
    prefs.introEnabled = raw["introEnabled"];
  }

  if (typeof raw["ambienceEnabled"] === "boolean") {
    prefs.ambienceEnabled = raw["ambienceEnabled"];
  }

  if (typeof raw["ambienceLevel"] === "number" && Number.isFinite(raw["ambienceLevel"])) {
    prefs.ambienceLevel = Math.max(0, Math.min(100, Math.round(raw["ambienceLevel"])));
  }

  if (typeof raw["paEffectsEnabled"] === "boolean") {
    prefs.paEffectsEnabled = raw["paEffectsEnabled"];
  }

  const auditionVoices = sanitizeAuditionVoices(raw["auditionVoices"]);
  if (auditionVoices) {
    prefs.auditionVoices = auditionVoices;
  }

  const formPreferences = sanitizeFormPreferences(raw["formPreferences"]);
  if (formPreferences) {
    prefs.formPreferences = formPreferences;
  }

  const simulation = sanitizeSimulationPreferences(raw["simulation"]);
  if (simulation) {
    prefs.simulation = simulation;
  }

  if (typeof raw["defaultStation"] === "string") {
    prefs.defaultStation = raw["defaultStation"].trim().slice(0, 60);
  }

  if (typeof raw["audioCacheMaxMb"] === "number" && Number.isFinite(raw["audioCacheMaxMb"])) {
    prefs.audioCacheMaxMb = Math.max(
      MIN_AUDIO_CACHE_MAX_MB,
      Math.min(MAX_AUDIO_CACHE_MAX_MB, Math.round(raw["audioCacheMaxMb"])),
    );
  }

  return Object.keys(prefs).length > 0 ? prefs : undefined;
}

export function loadPersistedHistory(): HistoryEntry[] | undefined {
  const res = safeReadJson(STORAGE_KEYS.history);
  return res.ok ? sanitizeHistoryEntries(res.value) : undefined;
}

export function savePersistedHistory(history: HistoryEntry[]): boolean {
  return safeWriteJson(STORAGE_KEYS.history, history.slice(0, MAX_HISTORY_ENTRIES));
}

export function loadPersistedTemplates(): SavedTemplate[] | undefined {
  const res = safeReadJson(STORAGE_KEYS.templates);
  return res.ok ? sanitizeTemplates(res.value) : undefined;
}

export function savePersistedTemplates(templates: SavedTemplate[]): boolean {
  const userOnly = templates.filter((item) => !item.demo);
  return safeWriteJson(STORAGE_KEYS.templates, userOnly);
}

export function loadPersistedRequests(): TrainRequest[] | undefined {
  const res = safeReadJson(STORAGE_KEYS.requests);
  return res.ok ? sanitizeRequests(res.value) : undefined;
}

export function savePersistedRequests(requests: TrainRequest[]): boolean {
  return safeWriteJson(STORAGE_KEYS.requests, requests);
}

export function loadPersistedCustomTrains(): SampleTrain[] | undefined {
  const res = safeReadJson(STORAGE_KEYS.customTrains);
  return res.ok ? sanitizeCustomTrains(res.value) : undefined;
}

export function savePersistedCustomTrains(trains: SampleTrain[]): boolean {
  return safeWriteJson(STORAGE_KEYS.customTrains, trains);
}

export function loadPersistedFavouriteTrains(): string[] | undefined {
  const res = safeReadJson(STORAGE_KEYS.favouriteTrains);
  return res.ok ? sanitizeTrainNumberList(res.value, 50) : undefined;
}

export function savePersistedFavouriteTrains(numbers: string[]): boolean {
  return safeWriteJson(STORAGE_KEYS.favouriteTrains, numbers);
}

export function loadPersistedRecentTrains(): string[] | undefined {
  const res = safeReadJson(STORAGE_KEYS.recentTrains);
  return res.ok ? sanitizeTrainNumberList(res.value, MAX_RECENT_TRAINS) : undefined;
}

export function savePersistedRecentTrains(numbers: string[]): boolean {
  return safeWriteJson(STORAGE_KEYS.recentTrains, numbers.slice(0, MAX_RECENT_TRAINS));
}

export function loadPersistedPreferences(): Partial<UserPreferences> | undefined {
  const res = safeReadJson(STORAGE_KEYS.preferences);
  return res.ok ? sanitizePreferences(res.value) : undefined;
}

export function savePersistedPreferences(preferences: UserPreferences): boolean {
  return safeWriteJson(STORAGE_KEYS.preferences, {
    volume: Math.max(0, Math.min(100, Math.round(preferences.volume))),
    introEnabled: preferences.introEnabled,
    ambienceEnabled: preferences.ambienceEnabled,
    ambienceLevel: Math.max(0, Math.min(100, Math.round(preferences.ambienceLevel))),
    paEffectsEnabled: preferences.paEffectsEnabled,
    auditionVoices: { ...DEFAULT_AUDITION_VOICES },
    formPreferences: {
      languages:
        preferences.formPreferences.languages.length > 0
          ? getOrderedLanguages(preferences.formPreferences.languages)
          : [...DEFAULT_FORM_PREFERENCES.languages],
      voice: "female",
      playAd: preferences.formPreferences.playAd,
    },
    simulation: {
      platformWaitSec: clampStep(preferences.simulation.platformWaitSec, 2, 20),
      autoCameraDefault: preferences.simulation.autoCameraDefault,
      cameraStepSec: clampStep(preferences.simulation.cameraStepSec, 2, 15),
      ledCycleSec: clampStep(preferences.simulation.ledCycleSec, 2, 12),
    },
    defaultStation: preferences.defaultStation.trim().slice(0, 60),
    audioCacheMaxMb: Math.max(
      MIN_AUDIO_CACHE_MAX_MB,
      Math.min(
        MAX_AUDIO_CACHE_MAX_MB,
        Math.round(preferences.audioCacheMaxMb ?? DEFAULT_AUDIO_CACHE_MAX_MB),
      ),
    ),
  });
}

export function sanitizeQueueItems(raw: unknown): QueuedAnnouncement[] | undefined {
  if (!Array.isArray(raw)) return undefined;

  const items: QueuedAnnouncement[] = [];
  const seenIds = new Set<string>();

  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = typeof item["id"] === "string" ? item["id"].trim() : "";
    if (!id || seenIds.has(id)) continue;

    const createdAt =
      typeof item["createdAt"] === "number" && Number.isFinite(item["createdAt"])
        ? item["createdAt"]
        : Date.now();

    const form = sanitizeAnnouncementForm(item["form"]);
    if (!form) continue;

    const statusRaw = item["status"];
    const status: QueueItemStatus =
      typeof statusRaw === "string" && VALID_QUEUE_STATUSES.has(statusRaw as QueueItemStatus)
        ? (statusRaw as QueueItemStatus)
        : "pending";

    const schedRaw = item["scheduledAt"];
    const scheduledAt =
      schedRaw === null || schedRaw === undefined
        ? null
        : typeof schedRaw === "number" && Number.isFinite(schedRaw)
          ? schedRaw
          : null;

    const repeatRaw = isRecord(item["repeat"]) ? item["repeat"] : undefined;
    const repeat = normalizeRepeatConfig(
      repeatRaw
        ? {
            ...(typeof repeatRaw["enabled"] === "boolean" ? { enabled: repeatRaw["enabled"] } : {}),
            ...(typeof repeatRaw["intervalMinutes"] === "number"
              ? { intervalMinutes: repeatRaw["intervalMinutes"] }
              : {}),
            ...(typeof repeatRaw["maxCount"] === "number"
              ? { maxCount: repeatRaw["maxCount"] }
              : {}),
            ...(typeof repeatRaw["completedCount"] === "number"
              ? { completedCount: repeatRaw["completedCount"] }
              : {}),
          }
        : undefined,
    );

    let workflow: QueueWorkflowMeta | undefined;
    const wfRaw = item["workflow"];
    if (
      isRecord(wfRaw) &&
      typeof wfRaw["workflowId"] === "string" &&
      wfRaw["workflowId"].trim() &&
      typeof wfRaw["workflowName"] === "string" &&
      typeof wfRaw["stageLabel"] === "string" &&
      typeof wfRaw["stageIndex"] === "number" &&
      Number.isInteger(wfRaw["stageIndex"]) &&
      wfRaw["stageIndex"] >= 0 &&
      typeof wfRaw["stageCount"] === "number" &&
      Number.isInteger(wfRaw["stageCount"]) &&
      wfRaw["stageCount"] >= 1
    ) {
      workflow = {
        workflowId: wfRaw["workflowId"].trim().slice(0, 64),
        workflowName: wfRaw["workflowName"].trim().slice(0, 80),
        stageLabel: wfRaw["stageLabel"].trim().slice(0, 80),
        stageIndex: wfRaw["stageIndex"],
        stageCount: wfRaw["stageCount"],
      };
    }

    const lastError =
      typeof item["lastError"] === "string" && item["lastError"].trim()
        ? item["lastError"].trim().slice(0, 240)
        : undefined;
    const lastCompletedAt =
      typeof item["lastCompletedAt"] === "number" && Number.isFinite(item["lastCompletedAt"])
        ? item["lastCompletedAt"]
        : undefined;
    const statusNote =
      typeof item["statusNote"] === "string" && item["statusNote"].trim()
        ? item["statusNote"].trim().slice(0, 180)
        : undefined;
    const sourceLabel =
      typeof item["sourceLabel"] === "string" && item["sourceLabel"].trim()
        ? item["sourceLabel"].trim().slice(0, 80)
        : undefined;

    seenIds.add(id);
    items.push({
      id,
      createdAt,
      form,
      status,
      scheduledAt,
      repeat,
      ...(workflow ? { workflow } : {}),
      ...(lastError ? { lastError } : {}),
      ...(lastCompletedAt !== undefined ? { lastCompletedAt } : {}),
      ...(statusNote ? { statusNote } : {}),
      ...(sourceLabel ? { sourceLabel } : {}),
    });

    if (items.length >= MAX_QUEUE_ITEMS) break;
  }

  return items;
}

export function loadPersistedQueue(): QueuedAnnouncement[] | undefined {
  const res = safeReadJson(STORAGE_KEYS.queue);
  return res.ok ? sanitizeQueueItems(res.value) : undefined;
}

export function savePersistedQueue(items: QueuedAnnouncement[]): boolean {
  return safeWriteJson(STORAGE_KEYS.queue, items.slice(0, MAX_QUEUE_ITEMS));
}

export function loadPersistedRailKuralState(): PersistedRailKuralSnapshot {
  return {
    history: loadPersistedHistory(),
    templates: loadPersistedTemplates(),
    requests: loadPersistedRequests(),
    customTrains: loadPersistedCustomTrains(),
    favouriteTrains: loadPersistedFavouriteTrains(),
    recentTrains: loadPersistedRecentTrains(),
    preferences: loadPersistedPreferences(),
    queue: loadPersistedQueue(),
  };
}
