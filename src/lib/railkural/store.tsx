import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";

import { toast } from "sonner";

import {
  generateAnnouncement,
  getOrderedLanguages,
  isValidTrainNumber,
  normalizeTrainNumber,
  validateForm,
  validateTrainNumber,
} from "./announcements";
import { INTRO_SOUND_PATH, StationAudioEngine } from "./audio-engine";
import {
  clearAudioCache,
  DEFAULT_AUDIO_CACHE_MAX_MB,
  enforceAudioCacheBudget,
  getAudioCacheStats,
  MAX_AUDIO_CACHE_MAX_MB,
  MIN_AUDIO_CACHE_MAX_MB,
  releaseActiveCacheKey,
  retainActiveCacheKey,
  setConfiguredAudioCacheMaxMb,
  subscribeAudioCacheChanges,
  type AudioCacheStats,
  type TtsProviderModelId,
} from "./audio-cache";
import { useOptionalPublicConfig } from "./public-config";
import {
  applyServiceWorkerUpdate,
  checkForServiceWorkerUpdate,
  dismissPwaInstallBanner,
  getPwaSnapshot,
  initializePwaLifecycle,
  markUpdateDeferredForActivePlayback,
  promptPwaInstall,
  restoreDeferredUpdateToAvailable,
  subscribePwaSnapshot,
  type PwaRuntimeSnapshot,
} from "./pwa";
import { DEFAULT_FORM, SAMPLE_TRAINS, applySampleTrain } from "./sample-data";
import {
  applyHydrationOverdueCheck,
  buildQueueItemsFromWorkflow,
  createQueuedAnnouncement,
  duplicateQueuedAnnouncement,
  findNextEligibleQueueItem,
  MAX_QUEUE_ITEMS,
  MISSED_SCHEDULE_GRACE_MS,
  moveQueueItem,
  normalizeRepeatConfig,
  validateRepeatConfig,
  validateWorkflowStages,
} from "./queue";
import {
  chooseVoice,
  languageTag,
  refreshBrowserVoices,
  TAMIL_UNAVAILABLE_MESSAGE,
} from "./speech";
import { prepareSpeechTextForTts } from "./pronunciation";
import {
  FEMALE_AUDITION_CATALOG,
  fetchSarvamSpeech,
  fetchOfflineNeuralSpeech,
  SarvamClientError,
  type SarvamModelId,
} from "./speech-engine";
import {
  DEFAULT_AMBIENCE_ENABLED,
  DEFAULT_AMBIENCE_LEVEL,
  DEFAULT_AUDITION_VOICES,
  DEFAULT_FORM_PREFERENCES,
  DEFAULT_INTRO_ENABLED,
  DEFAULT_PA_EFFECTS_ENABLED,
  DEFAULT_SIMULATION_PREFERENCES,
  DEFAULT_VOLUME,
  MAX_HISTORY_ENTRIES,
  MAX_RECENT_TRAINS,
  loadPersistedCustomTrains,
  loadPersistedFavouriteTrains,
  loadPersistedHistory,
  loadPersistedPreferences,
  loadPersistedQueue,
  loadPersistedRailKuralState,
  loadPersistedRecentTrains,
  loadPersistedRequests,
  loadPersistedTemplates,
  savePersistedCustomTrains,
  savePersistedFavouriteTrains,
  savePersistedHistory,
  savePersistedPreferences,
  savePersistedQueue,
  savePersistedRecentTrains,
  savePersistedRequests,
  savePersistedTemplates,
} from "./storage";
import { SHARE_QUERY_PARAM, parseSharePresetParam } from "./share";
import type {
  AnnouncementForm,
  AudioSessionState,
  AudioSyncStatus,
  FormErrors,
  FormPreferences,
  HistoryEntry,
  Language,
  PlayRequest,
  PlaybackSyncState,
  QueueItemStatus,
  QueueRepeatConfig,
  QueuedAnnouncement,
  SampleTrain,
  SavedTemplate,
  SharedPresetPayload,
  SimulationPreferences,
  TrainRequest,
  UserPreferences,
  VoiceEngineMode,
  WorkflowStageDraft,
} from "./types";

interface QueuedUtterance {
  utterance: SpeechSynthesisUtterance;
  sectionIndex: number;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function getSpeechSynthesis(): SpeechSynthesis | null {
  if (typeof window === "undefined") return null;
  return window.speechSynthesis ?? null;
}

function demoTemplates(): SavedTemplate[] {
  const vaigai = SAMPLE_TRAINS.find((train) => train.number === "12635");
  const kanyakumari = SAMPLE_TRAINS.find((train) => train.number === "12633");
  const templates: SavedTemplate[] = [];
  if (vaigai)
    templates.push({
      id: "demo-vaigai-departing",
      name: "Vaigai Express departure",
      demo: true,
      category: "Departures",
      tags: ["express", "superfast"],
      form: { ...applySampleTrain(DEFAULT_FORM, vaigai), type: "departing" },
    });
  if (kanyakumari)
    templates.push({
      id: "demo-kanyakumari-late",
      name: "Kanyakumari Express delay",
      demo: true,
      category: "Delays",
      tags: ["delay", "evening"],
      form: { ...applySampleTrain(DEFAULT_FORM, kanyakumari), type: "late", delayMinutes: "45" },
    });
  return templates;
}

function mergeTemplates(userTemplates: SavedTemplate[]): SavedTemplate[] {
  const demos = demoTemplates();
  const demoIds = new Set(demos.map((item) => item.id));
  const cleanUser = userTemplates.filter((item) => !item.demo && !demoIds.has(item.id));
  return [...cleanUser, ...demos];
}

function mergeUniqueById<T extends { id: string }>(primary: T[], secondary: T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of [...primary, ...secondary]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

function mergeCustomTrains(primary: SampleTrain[], secondary: SampleTrain[]): SampleTrain[] {
  const byNumber = new Map<string, SampleTrain>();
  for (const item of secondary) byNumber.set(item.number, item);
  for (const item of primary) byNumber.set(item.number, item);
  return Array.from(byNumber.values()).sort((a, b) => a.number.localeCompare(b.number));
}

function clearPresetQueryParamFromUrl(): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(SHARE_QUERY_PARAM)) return;
    url.searchParams.delete(SHARE_QUERY_PARAM);
    const nextRelative = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(window.history.state, "", nextRelative);
  } catch {
    // Ignore restricted history state environments
  }
}

function createDefaultUserPreferences(): UserPreferences {
  return {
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
}

export interface UserPreferencesPatch {
  volume?: number;
  introEnabled?: boolean;
  ambienceEnabled?: boolean;
  ambienceLevel?: number;
  paEffectsEnabled?: boolean;
  auditionVoices?: Partial<Record<Language, string>>;
  formPreferences?: Partial<FormPreferences>;
  simulation?: Partial<SimulationPreferences>;
  defaultStation?: string;
  audioCacheMaxMb?: number;
}

export interface CustomTrainMutationResult {
  ok: boolean;
  error?: string;
}

export interface SaveTemplateOptions {
  category?: string;
  tags?: string[];
  form?: AnnouncementForm;
}

export interface UpdateTemplatePatch {
  name?: string;
  category?: string;
  tags?: string[];
  form?: AnnouncementForm;
}

export interface TemplateMutationResult {
  ok: boolean;
  error?: string;
}

export interface GenerateAndPlayOptions {
  forceRestart?: boolean;
}

export interface QueuePlaybackController {
  pause: () => void;
  resume: () => void;
  stop: (options?: { silent?: boolean }) => void;
}

export interface PlaybackOutcomeReport {
  entryId: string;
  outcome: "completed" | "failed" | "cancelled";
  error?: string;
}

export interface EnqueueOptions {
  scheduledAt?: number | null;
  repeat?: Partial<QueueRepeatConfig>;
  sourceLabel?: string;
}

export interface QueueItemUpdatePatch {
  form?: AnnouncementForm;
  scheduledAt?: number | null;
  repeat?: Partial<QueueRepeatConfig>;
  status?: QueueItemStatus;
  statusNote?: string | undefined;
  lastError?: string | undefined;
}

export interface QueueMutationResult {
  ok: boolean;
  error?: string;
  item?: QueuedAnnouncement;
}

export interface WorkflowEnqueueResult {
  ok: boolean;
  error?: string;
  items?: QueuedAnnouncement[];
}

interface RailKuralStore {
  form: AnnouncementForm;
  updateForm: (patch: Partial<AnnouncementForm>) => void;
  replaceForm: (form: AnnouncementForm) => void;
  selectTrain: (train: SampleTrain) => void;
  resetFormToDefaults: () => void;
  errors: FormErrors;
  generated: HistoryEntry | null;
  /** True when the details changed after the script on screen was generated. */
  isStale: boolean;
  /** Validates and writes the script. Returns false when the details are incomplete. */
  generate: (override?: AnnouncementForm) => boolean;
  /** Validates, generates, and queues automated playback via OutputPanel. */
  generateAndPlay: (override?: AnnouncementForm, options?: GenerateAndPlayOptions) => boolean;
  pendingPlayRequest: PlayRequest | null;
  consumePlayRequest: (token: number) => void;
  history: HistoryEntry[];
  openHistory: (entry: HistoryEntry) => void;
  cloneHistory: (entry: HistoryEntry) => void;
  deleteHistoryEntry: (id: string) => void;
  clearHistory: () => void;
  templates: SavedTemplate[];
  saveTemplate: (name: string, options?: SaveTemplateOptions) => SavedTemplate | null;
  updateTemplate: (id: string, patch: UpdateTemplatePatch) => TemplateMutationResult;
  duplicateTemplate: (id: string) => SavedTemplate | null;
  deleteTemplate: (id: string) => boolean;
  requests: TrainRequest[];
  addRequest: (request: Pick<TrainRequest, "trainNumber" | "trainName" | "note">) => void;
  removeRequest: (id: string) => void;
  customTrains: SampleTrain[];
  saveCustomTrain: (train: SampleTrain) => boolean;
  addCustomTrain: (train: SampleTrain) => CustomTrainMutationResult;
  updateCustomTrain: (originalNumber: string, updated: SampleTrain) => CustomTrainMutationResult;
  deleteCustomTrain: (trainNumber: string) => boolean;
  favouriteTrains: string[];
  toggleFavouriteTrain: (trainNumber: string) => void;
  recentTrains: string[];
  recordRecentTrain: (trainNumber: string) => void;
  clearRecentTrains: () => void;
  volume: number;
  setVolume: (volume: number) => void;
  introEnabled: boolean;
  setIntroEnabled: (enabled: boolean) => void;
  ambienceEnabled: boolean;
  ambienceLevel: number;
  paEffectsEnabled: boolean;
  auditionVoices: Record<Language, string>;
  setAuditionVoice: (lang: Language, speakerId: string) => void;
  simulationPreferences: SimulationPreferences;
  defaultStation: string;
  preferences: UserPreferences;
  updatePreferences: (patch: UserPreferencesPatch) => void;
  resetPreferences: () => void;
  playbackState: PlaybackSyncState;
  setPlaybackState: Dispatch<SetStateAction<PlaybackSyncState>>;
  audioSession: AudioSessionState;
  browserVoices: SpeechSynthesisVoice[];
  refreshBrowserSpeechVoices: () => void;
  playAudio: () => Promise<void>;
  pauseAudio: () => void;
  resumeAudio: () => void;
  stopAudio: () => void;
  dismissAudioSession: () => void;
  pendingSharedPreset: SharedPresetPayload | null;
  sharedPresetError: string | null;
  applySharedPreset: () => boolean;
  dismissSharedPreset: () => void;
  queue: QueuedAnnouncement[];
  activeQueueItemId: string | null;
  queueAutoAdvance: boolean;
  schedulerArmed: boolean;
  autoplayUnlocked: boolean;
  isPageVisible: boolean;
  schedulerBlockedReason: string | null;
  enqueueForm: (overrideForm?: AnnouncementForm, options?: EnqueueOptions) => QueueMutationResult;
  enqueueTrain: (train: SampleTrain, options?: EnqueueOptions) => QueueMutationResult;
  enqueueWorkflowStages: (
    workflowName: string,
    stages: readonly WorkflowStageDraft[],
    overrideForm?: AnnouncementForm,
  ) => WorkflowEnqueueResult;
  updateQueueItem: (id: string, patch: QueueItemUpdatePatch) => QueueMutationResult;
  duplicateQueueItem: (id: string) => QueuedAnnouncement | null;
  removeQueueItem: (id: string) => boolean;
  reorderQueueItem: (id: string, direction: "up" | "down") => void;
  clearQueue: () => void;
  rescheduleQueueItem: (id: string, scheduledAt: number | null) => QueueMutationResult;
  cancelScheduledQueueItem: (id: string) => boolean;
  playQueue: () => QueueMutationResult;
  playNextInQueue: () => QueueMutationResult;
  playQueueItemNow: (
    id: string,
    options?: { forceRestart?: boolean; autoAdvance?: boolean },
  ) => QueueMutationResult;
  pauseQueuePlayback: () => boolean;
  resumeQueuePlayback: () => boolean;
  skipCurrentQueueItem: () => QueueMutationResult;
  stopQueuePlayback: () => void;
  retryQueueItem: (id: string) => QueueMutationResult;
  armScheduler: (enabled: boolean) => void;
  registerPlaybackController: (controller: QueuePlaybackController | null) => void;
  hasPlaybackController: () => boolean;
  notifyPlaybackOutcome: (report: PlaybackOutcomeReport) => void;
  pwaStatus: PwaRuntimeSnapshot;
  audioCacheStats: AudioCacheStats;
  refreshAudioCacheStats: () => Promise<AudioCacheStats>;
  clearCachedTtsAudio: () => Promise<boolean>;
  promptInstallPwa: () => Promise<"accepted" | "dismissed" | "unavailable">;
  dismissInstallPrompt: () => void;
  checkForAppUpdate: () => Promise<boolean>;
  applyAppUpdate: () => { applied: boolean; deferred: boolean; reason?: string };
}

const INITIAL_PLAYBACK_STATE: PlaybackSyncState = {
  status: "idle",
  activeSectionId: null,
  sectionIndex: -1,
  sessionCounter: 0,
};

const INITIAL_AUDIO_SESSION: AudioSessionState = {
  phase: "idle",
  status: "idle",
  entryId: null,
  entry: null,
  queueItemId: null,
  activeSectionId: null,
  activeSectionLabel: null,
  sectionIndex: -1,
  totalSections: 0,
  isPlayingIntro: false,
  engineMode: "idle",
  activeProvider: null,
  engineDetail: null,
  speechError: null,
  sessionCounter: 0,
};

const RailKuralContext = createContext<RailKuralStore | null>(null);

export function RailKuralProvider({ children }: { children: ReactNode }) {
  const publicConfig = useOptionalPublicConfig();
  const adminAmbienceAllowed = publicConfig?.settings.features.platformAmbienceEnabled ?? true;
  const adminIntroAllowed = publicConfig?.settings.features.introChimeEnabled ?? true;
  const [form, setForm] = useState<AnnouncementForm>(DEFAULT_FORM);
  const [showErrors, setShowErrors] = useState(false);
  const [generated, setGenerated] = useState<HistoryEntry | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [templates, setTemplates] = useState<SavedTemplate[]>(demoTemplates);
  const [requests, setRequests] = useState<TrainRequest[]>([]);
  const [customTrains, setCustomTrains] = useState<SampleTrain[]>([]);
  const [favouriteTrains, setFavouriteTrains] = useState<string[]>([]);
  const [recentTrains, setRecentTrains] = useState<string[]>([]);
  const [volume, setVolumeState] = useState(DEFAULT_VOLUME);
  const [introEnabled, setIntroEnabledState] = useState(DEFAULT_INTRO_ENABLED);
  const [ambienceEnabled, setAmbienceEnabledState] = useState(DEFAULT_AMBIENCE_ENABLED);
  const [ambienceLevel, setAmbienceLevelState] = useState(DEFAULT_AMBIENCE_LEVEL);
  const [paEffectsEnabled, setPaEffectsEnabledState] = useState(DEFAULT_PA_EFFECTS_ENABLED);
  const [auditionVoices, setAuditionVoicesState] = useState<Record<Language, string>>(() => ({
    ...DEFAULT_AUDITION_VOICES,
  }));
  const [formPreferencesState, setFormPreferencesState] = useState<FormPreferences>(() => ({
    languages: [...DEFAULT_FORM_PREFERENCES.languages],
    voice: DEFAULT_FORM_PREFERENCES.voice,
    playAd: DEFAULT_FORM_PREFERENCES.playAd,
  }));
  const [simulationPreferences, setSimulationPreferencesState] = useState<SimulationPreferences>(
    () => ({ ...DEFAULT_SIMULATION_PREFERENCES }),
  );
  const [defaultStation, setDefaultStationState] = useState("");
  const [audioCacheMaxMb, setAudioCacheMaxMbState] = useState(DEFAULT_AUDIO_CACHE_MAX_MB);
  const [pwaStatus, setPwaStatus] = useState<PwaRuntimeSnapshot>({
    networkStatus: "online",
    isStandalone: false,
    canInstallPrompt: false,
    isIosSafari: false,
    installDismissed: false,
    swSupported: false,
    swRegistered: false,
    updateStatus: "idle",
    updateMessage: null,
  });
  const [audioCacheStats, setAudioCacheStats] = useState<AudioCacheStats>({
    entryCount: 0,
    totalBytes: 0,
    maxBytes: DEFAULT_AUDIO_CACHE_MAX_MB * 1024 * 1024,
    supported: false,
  });
  const [playbackState, setPlaybackStateRaw] = useState<PlaybackSyncState>(INITIAL_PLAYBACK_STATE);
  const [audioSession, setAudioSession] = useState<AudioSessionState>(INITIAL_AUDIO_SESSION);
  const [browserVoices, setBrowserVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [pendingPlayRequest, setPendingPlayRequest] = useState<PlayRequest | null>(null);
  const [pendingSharedPreset, setPendingSharedPreset] = useState<SharedPresetPayload | null>(null);
  const [sharedPresetError, setSharedPresetError] = useState<string | null>(null);
  const [queue, setQueue] = useState<QueuedAnnouncement[]>([]);
  const [activeQueueItemId, setActiveQueueItemId] = useState<string | null>(null);
  const [queueAutoAdvance, setQueueAutoAdvance] = useState(false);
  const [schedulerArmed, setSchedulerArmedState] = useState(false);
  const [autoplayUnlocked, setAutoplayUnlockedState] = useState(false);
  const [isPageVisible, setIsPageVisible] = useState(true);
  const [schedulerBlockedReason, setSchedulerBlockedReason] = useState<string | null>(null);

  const hydratedRef = useRef(false);
  const dirtySlicesRef = useRef(new Set<string>());
  const prefsRef = useRef<UserPreferences>(createDefaultUserPreferences());
  const historyRef = useRef<HistoryEntry[]>([]);
  const templatesRef = useRef<SavedTemplate[]>(demoTemplates());
  const customTrainsRef = useRef<SampleTrain[]>([]);
  const favouriteTrainsRef = useRef<string[]>([]);
  const recentTrainsRef = useRef<string[]>([]);
  const queueRef = useRef<QueuedAnnouncement[]>([]);
  const queuePersistenceWarningShownRef = useRef(false);
  const playbackStateRef = useRef<PlaybackSyncState>(INITIAL_PLAYBACK_STATE);
  const pendingPlayRequestRef = useRef<PlayRequest | null>(null);
  const playTokenRef = useRef(0);
  const activeQueueItemIdRef = useRef<string | null>(null);
  const activeQueueEntryIdRef = useRef<string | null>(null);
  const queueAutoAdvanceRef = useRef(false);
  const schedulerArmedRef = useRef(false);
  const autoplayUnlockedRef = useRef(false);
  const isPageVisibleRef = useRef(true);
  const playbackControllerRef = useRef<QueuePlaybackController | null>(null);
  const externalPlaybackControllerRef = useRef<QueuePlaybackController | null>(null);
  const startingQueueRef = useRef(false);

  // Persistent audio engine & active playback session state owned by RailKuralProvider.
  const audioEngineRef = useRef<StationAudioEngine | null>(null);
  const speechQueueRef = useRef<QueuedUtterance[]>([]);
  const speechIndexRef = useRef(0);
  const audioSessionIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const engineModeRef = useRef<VoiceEngineMode>("idle");
  const activeAudioEntryIdRef = useRef<string | null>(null);
  const protectedCacheKeysRef = useRef<Set<string>>(new Set());
  const isPlayingIntroRef = useRef(false);
  const generatedRef = useRef<HistoryEntry | null>(generated);
  generatedRef.current = generated;
  const isStale = generated !== null && JSON.stringify(generated.form) !== JSON.stringify(form);
  const isStaleRef = useRef(isStale);
  isStaleRef.current = isStale;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const introEnabledRef = useRef(introEnabled);
  introEnabledRef.current = introEnabled && adminIntroAllowed;
  const ambienceEnabledRef = useRef(ambienceEnabled);
  ambienceEnabledRef.current = ambienceEnabled && adminAmbienceAllowed;
  const ambienceLevelRef = useRef(ambienceLevel);
  ambienceLevelRef.current = ambienceLevel;
  const paEffectsEnabledRef = useRef(paEffectsEnabled);
  paEffectsEnabledRef.current = paEffectsEnabled;
  const auditionVoicesRef = useRef(auditionVoices);
  auditionVoicesRef.current = auditionVoices;
  const playAudioRef = useRef<() => Promise<void>>(async () => {});
  const pauseAudioRef = useRef<() => void>(() => {});
  const resumeAudioRef = useRef<() => void>(() => {});
  const cancelPlaybackRef = useRef<
    (clearError?: boolean, options?: { silent?: boolean; markCancelled?: boolean }) => void
  >(() => {});

  const commitQueue = useCallback(
    (updater: (current: QueuedAnnouncement[]) => QueuedAnnouncement[]): QueuedAnnouncement[] => {
      dirtySlicesRef.current.add("queue");
      const base = hydratedRef.current
        ? queueRef.current
        : (loadPersistedQueue() ?? queueRef.current);
      const next = updater(base).slice(0, MAX_QUEUE_ITEMS);
      queueRef.current = next;
      setQueue(next);
      const persisted = savePersistedQueue(next);
      if (!persisted && !queuePersistenceWarningShownRef.current) {
        queuePersistenceWarningShownRef.current = true;
        toast.error(
          "Queue changes are available for this visit, but browser storage could not save them. They may be lost after a refresh.",
          { duration: 8000 },
        );
      }
      return next;
    },
    [],
  );

  const setSchedulerArmed = useCallback((next: boolean) => {
    schedulerArmedRef.current = next;
    setSchedulerArmedState(next);
  }, []);

  const setAutoplayUnlocked = useCallback((next: boolean) => {
    autoplayUnlockedRef.current = next;
    setAutoplayUnlockedState(next);
  }, []);

  const setQueueAutoAdvanceMode = useCallback((next: boolean) => {
    queueAutoAdvanceRef.current = next;
    setQueueAutoAdvance(next);
  }, []);

  const setPlaybackState: Dispatch<SetStateAction<PlaybackSyncState>> = useCallback((action) => {
    const next = typeof action === "function" ? action(playbackStateRef.current) : action;
    playbackStateRef.current = next;
    setPlaybackStateRaw(next);
  }, []);

  useEffect(() => {
    playbackStateRef.current = playbackState;
  }, [playbackState]);

  useEffect(() => {
    const persisted = loadPersistedRailKuralState();
    hydratedRef.current = true;
    const dirty = dirtySlicesRef.current;

    if (persisted.history !== undefined) {
      if (dirty.has("history")) {
        const merged = mergeUniqueById(historyRef.current, persisted.history).slice(
          0,
          MAX_HISTORY_ENTRIES,
        );
        historyRef.current = merged;
        savePersistedHistory(merged);
        setHistory(merged);
      } else {
        historyRef.current = persisted.history;
        setHistory(persisted.history);
      }
    }

    if (persisted.templates !== undefined) {
      if (dirty.has("templates")) {
        const currentUser = templatesRef.current.filter((item) => !item.demo);
        const merged = mergeTemplates(mergeUniqueById(currentUser, persisted.templates));
        templatesRef.current = merged;
        savePersistedTemplates(merged);
        setTemplates(merged);
      } else {
        const merged = mergeTemplates(persisted.templates);
        templatesRef.current = merged;
        setTemplates(merged);
      }
    }

    if (persisted.requests !== undefined) {
      if (dirty.has("requests")) {
        setRequests((current) => {
          const merged = mergeUniqueById(current, persisted.requests!);
          savePersistedRequests(merged);
          return merged;
        });
      } else {
        setRequests(persisted.requests);
      }
    }

    if (persisted.customTrains !== undefined) {
      if (dirty.has("customTrains")) {
        const merged = mergeCustomTrains(customTrainsRef.current, persisted.customTrains);
        customTrainsRef.current = merged;
        savePersistedCustomTrains(merged);
        setCustomTrains(merged);
      } else {
        customTrainsRef.current = persisted.customTrains;
        setCustomTrains(persisted.customTrains);
      }
    }

    if (persisted.favouriteTrains !== undefined && !dirty.has("favouriteTrains")) {
      const deduped = Array.from(new Set(persisted.favouriteTrains));
      favouriteTrainsRef.current = deduped;
      setFavouriteTrains(deduped);
    }

    if (persisted.recentTrains !== undefined && !dirty.has("recentTrains")) {
      const deduped = Array.from(new Set(persisted.recentTrains)).slice(0, MAX_RECENT_TRAINS);
      recentTrainsRef.current = deduped;
      setRecentTrains(deduped);
    }

    if (persisted.preferences) {
      const savedPrefs = persisted.preferences;

      if (savedPrefs.volume !== undefined && !dirty.has("volume")) {
        prefsRef.current.volume = savedPrefs.volume;
        setVolumeState(savedPrefs.volume);
      }

      if (savedPrefs.introEnabled !== undefined && !dirty.has("introEnabled")) {
        prefsRef.current.introEnabled = savedPrefs.introEnabled;
        setIntroEnabledState(savedPrefs.introEnabled);
      }

      if (savedPrefs.ambienceEnabled !== undefined && !dirty.has("ambienceEnabled")) {
        prefsRef.current.ambienceEnabled = savedPrefs.ambienceEnabled;
        setAmbienceEnabledState(savedPrefs.ambienceEnabled);
      }

      if (savedPrefs.ambienceLevel !== undefined && !dirty.has("ambienceLevel")) {
        prefsRef.current.ambienceLevel = savedPrefs.ambienceLevel;
        setAmbienceLevelState(savedPrefs.ambienceLevel);
      }

      if (savedPrefs.paEffectsEnabled !== undefined && !dirty.has("paEffectsEnabled")) {
        prefsRef.current.paEffectsEnabled = savedPrefs.paEffectsEnabled;
        setPaEffectsEnabledState(savedPrefs.paEffectsEnabled);
      }

      if (savedPrefs.auditionVoices !== undefined && !dirty.has("auditionVoices")) {
        prefsRef.current.auditionVoices = { ...DEFAULT_AUDITION_VOICES };
        setAuditionVoicesState({ ...DEFAULT_AUDITION_VOICES });
      }

      if (savedPrefs.simulation !== undefined && !dirty.has("simulation")) {
        prefsRef.current.simulation = { ...savedPrefs.simulation };
        setSimulationPreferencesState({ ...savedPrefs.simulation });
      }

      if (savedPrefs.defaultStation !== undefined && !dirty.has("defaultStation")) {
        prefsRef.current.defaultStation = savedPrefs.defaultStation;
        setDefaultStationState(savedPrefs.defaultStation);
      }

      if (savedPrefs.audioCacheMaxMb !== undefined && !dirty.has("audioCacheMaxMb")) {
        prefsRef.current.audioCacheMaxMb = savedPrefs.audioCacheMaxMb;
        setAudioCacheMaxMbState(savedPrefs.audioCacheMaxMb);
        setConfiguredAudioCacheMaxMb(savedPrefs.audioCacheMaxMb);
      }

      const nextFormPrefs = savedPrefs.formPreferences;
      const nextStation =
        savedPrefs.defaultStation && !dirty.has("station") ? savedPrefs.defaultStation : undefined;

      if (nextFormPrefs !== undefined && !dirty.has("formPreferences")) {
        const syncedFormPrefs: FormPreferences = {
          languages: [...nextFormPrefs.languages],
          voice: "female",
          playAd: nextFormPrefs.playAd,
        };
        prefsRef.current.formPreferences = syncedFormPrefs;
        setFormPreferencesState(syncedFormPrefs);
      }

      if ((nextFormPrefs !== undefined && !dirty.has("formPreferences")) || nextStation) {
        setForm((current) => ({
          ...current,
          ...(nextFormPrefs !== undefined && !dirty.has("formPreferences")
            ? {
                languages: [...nextFormPrefs.languages],
                voice: "female",
                playAd: nextFormPrefs.playAd,
              }
            : {}),
          ...(nextStation ? { station: nextStation } : {}),
        }));
      }
    }

    if (persisted.queue !== undefined) {
      const nowMs = Date.now();
      const basePersisted = applyHydrationOverdueCheck(persisted.queue, nowMs);
      const nextQueue = dirty.has("queue")
        ? mergeUniqueById(queueRef.current, basePersisted).slice(0, MAX_QUEUE_ITEMS)
        : basePersisted.slice(0, MAX_QUEUE_ITEMS);
      queueRef.current = nextQueue;
      setQueue(nextQueue);
      const changedOnHydration =
        dirty.has("queue") ||
        nextQueue.some((item, idx) => item.status !== persisted.queue![idx]?.status);
      if (changedOnHydration) {
        savePersistedQueue(nextQueue);
      }
    }

    if (typeof window !== "undefined") {
      try {
        const params = new URLSearchParams(window.location.search);
        const rawPreset = params.get(SHARE_QUERY_PARAM);
        if (rawPreset !== null) {
          const parsed = parseSharePresetParam(rawPreset);
          if (parsed.ok) {
            setPendingSharedPreset(parsed.preset);
            setSharedPresetError(null);
          } else {
            setPendingSharedPreset(null);
            setSharedPresetError(parsed.error);
          }
        }
      } catch {
        setPendingSharedPreset(null);
        setSharedPresetError("The shared preset link could not be read.");
      }
    }
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const syncVisibility = () => {
      const visible = document.visibilityState !== "hidden";
      isPageVisibleRef.current = visible;
      setIsPageVisible(visible);
    };
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => {
      document.removeEventListener("visibilitychange", syncVisibility);
    };
  }, []);

  const refreshAudioCacheStats = useCallback(async (): Promise<AudioCacheStats> => {
    const budgetBytes = setConfiguredAudioCacheMaxMb(audioCacheMaxMb);
    const stats = await getAudioCacheStats(budgetBytes);
    setAudioCacheStats(stats);
    return stats;
  }, [audioCacheMaxMb]);

  useEffect(() => {
    const budgetBytes = setConfiguredAudioCacheMaxMb(audioCacheMaxMb);
    let cancelled = false;
    void enforceAudioCacheBudget(budgetBytes).then(async () => {
      const stats = await getAudioCacheStats(budgetBytes);
      if (!cancelled) setAudioCacheStats(stats);
    });
    const unsub = subscribeAudioCacheChanges(() => {
      void getAudioCacheStats(setConfiguredAudioCacheMaxMb(audioCacheMaxMb)).then((stats) => {
        if (!cancelled) setAudioCacheStats(stats);
      });
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [audioCacheMaxMb]);

  useEffect(() => {
    const unsubscribe = subscribePwaSnapshot(setPwaStatus);
    const cleanupPwa = initializePwaLifecycle();
    setPwaStatus(getPwaSnapshot());
    return () => {
      unsubscribe();
      cleanupPwa();
    };
  }, []);

  useEffect(() => {
    const busy = playbackState.status !== "idle" || activeQueueItemId !== null;
    if (busy && pwaStatus.updateStatus === "available") {
      markUpdateDeferredForActivePlayback();
    } else if (!busy && pwaStatus.updateStatus === "deferred") {
      restoreDeferredUpdateToAvailable();
    }
  }, [playbackState.status, activeQueueItemId, pwaStatus.updateStatus]);

  const persistPreferencesPatch = useCallback((patch: UserPreferencesPatch) => {
    const baseRaw = hydratedRef.current
      ? prefsRef.current
      : {
          ...prefsRef.current,
          ...loadPersistedPreferences(),
        };

    const nextLanguages = patch.formPreferences?.languages
      ? getOrderedLanguages(patch.formPreferences.languages)
      : baseRaw.formPreferences.languages;

    const nextPrefs: UserPreferences = {
      volume:
        patch.volume !== undefined
          ? Math.max(0, Math.min(100, Math.round(patch.volume)))
          : baseRaw.volume,
      introEnabled: patch.introEnabled ?? baseRaw.introEnabled,
      ambienceEnabled: patch.ambienceEnabled ?? baseRaw.ambienceEnabled,
      ambienceLevel:
        patch.ambienceLevel !== undefined
          ? Math.max(0, Math.min(100, Math.round(patch.ambienceLevel)))
          : baseRaw.ambienceLevel,
      paEffectsEnabled: patch.paEffectsEnabled ?? baseRaw.paEffectsEnabled,
      auditionVoices: { ...DEFAULT_AUDITION_VOICES },
      formPreferences: {
        languages:
          nextLanguages.length > 0 ? nextLanguages : [...baseRaw.formPreferences.languages],
        voice: "female",
        playAd: patch.formPreferences?.playAd ?? baseRaw.formPreferences.playAd,
      },
      simulation: patch.simulation
        ? {
            ...baseRaw.simulation,
            ...patch.simulation,
          }
        : { ...baseRaw.simulation },
      defaultStation:
        patch.defaultStation !== undefined
          ? patch.defaultStation.slice(0, 60)
          : baseRaw.defaultStation,
      audioCacheMaxMb:
        patch.audioCacheMaxMb !== undefined
          ? Math.max(
              MIN_AUDIO_CACHE_MAX_MB,
              Math.min(MAX_AUDIO_CACHE_MAX_MB, Math.round(patch.audioCacheMaxMb)),
            )
          : (baseRaw.audioCacheMaxMb ?? DEFAULT_AUDIO_CACHE_MAX_MB),
    };

    prefsRef.current = nextPrefs;
    savePersistedPreferences(nextPrefs);
  }, []);

  const persistFormPreferencesFrom = useCallback(
    (nextForm: AnnouncementForm) => {
      const ordered = getOrderedLanguages(nextForm.languages);
      const nextFormPrefs: FormPreferences = {
        languages: ordered.length > 0 ? ordered : [...prefsRef.current.formPreferences.languages],
        voice: "female",
        playAd: nextForm.playAd,
      };
      dirtySlicesRef.current.add("formPreferences");
      setFormPreferencesState(nextFormPrefs);
      persistPreferencesPatch({ formPreferences: nextFormPrefs });
    },
    [persistPreferencesPatch],
  );

  const updateForm = useCallback(
    (patch: Partial<AnnouncementForm>) => {
      if ("station" in patch) {
        dirtySlicesRef.current.add("station");
      }
      setForm((current) => {
        const next: AnnouncementForm = { ...current, ...patch, voice: "female" };
        if ("languages" in patch || "voice" in patch || "playAd" in patch) {
          persistFormPreferencesFrom(next);
        }
        return next;
      });
    },
    [persistFormPreferencesFrom],
  );

  const replaceForm = useCallback(
    (next: AnnouncementForm) => {
      dirtySlicesRef.current.add("station");
      const lockedNext: AnnouncementForm = { ...next, voice: "female" };
      setForm(lockedNext);
      setShowErrors(false);
      persistFormPreferencesFrom(lockedNext);
    },
    [persistFormPreferencesFrom],
  );

  const resetFormToDefaults = useCallback(() => {
    const station = prefsRef.current.defaultStation || DEFAULT_FORM.station;
    const fp = prefsRef.current.formPreferences;
    setForm({
      ...DEFAULT_FORM,
      station,
      languages: [...fp.languages],
      voice: "female",
      playAd: fp.playAd,
    });
    setShowErrors(false);
  }, []);

  const createGeneratedEntry = useCallback(
    (override?: AnnouncementForm, options?: { keepQueueActive?: boolean }): HistoryEntry | null => {
      if (!options?.keepQueueActive && activeQueueItemIdRef.current !== null) {
        const prevQueueId = activeQueueItemIdRef.current;
        activeQueueItemIdRef.current = null;
        activeQueueEntryIdRef.current = null;
        setActiveQueueItemId(null);
        setQueueAutoAdvanceMode(false);
        commitQueue((items) =>
          items.map((item) =>
            item.id === prevQueueId && item.status === "playing"
              ? {
                  ...item,
                  status: "pending",
                  statusNote: "Interrupted by manual console announcement.",
                }
              : item,
          ),
        );
      }

      const target = override
        ? {
            ...override,
            trainNumber: normalizeTrainNumber(override.trainNumber),
            languages: [...override.languages],
          }
        : {
            ...form,
            trainNumber: normalizeTrainNumber(form.trainNumber),
            languages: [...form.languages],
          };
      if (override) {
        dirtySlicesRef.current.add("station");
        setForm(target);
      }
      if (Object.keys(validateForm(target)).length > 0) {
        setShowErrors(true);
        return null;
      }
      const entry: HistoryEntry = {
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        form: target,
        script: generateAnnouncement(target),
      };
      setShowErrors(false);
      setGenerated(entry);
      dirtySlicesRef.current.add("history");
      const base = hydratedRef.current
        ? historyRef.current
        : (loadPersistedHistory() ?? historyRef.current);
      const next = mergeUniqueById([entry], base).slice(0, MAX_HISTORY_ENTRIES);
      historyRef.current = next;
      setHistory(next);
      savePersistedHistory(next);
      return entry;
    },
    [commitQueue, form, setQueueAutoAdvanceMode],
  );

  const generate = useCallback(
    (override?: AnnouncementForm) => createGeneratedEntry(override) !== null,
    [createGeneratedEntry],
  );

  const generateAndPlay = useCallback(
    (override?: AnnouncementForm, options?: GenerateAndPlayOptions) => {
      if (!options?.forceRestart) {
        if (
          pendingPlayRequestRef.current !== null ||
          playbackStateRef.current.status === "starting" ||
          playbackStateRef.current.status === "playing"
        ) {
          return false;
        }
      }
      const entry = createGeneratedEntry(override);
      if (!entry) return false;
      setAutoplayUnlocked(true);
      setSchedulerBlockedReason(null);
      const request: PlayRequest = {
        token: ++playTokenRef.current,
        entryId: entry.id,
      };
      pendingPlayRequestRef.current = request;
      setPendingPlayRequest(request);
      return true;
    },
    [createGeneratedEntry, setAutoplayUnlocked],
  );

  const consumePlayRequest = useCallback((token: number) => {
    if (pendingPlayRequestRef.current?.token !== token) return;
    pendingPlayRequestRef.current = null;
    setPendingPlayRequest(null);
  }, []);

  const openHistory = useCallback((entry: HistoryEntry) => {
    dirtySlicesRef.current.add("station");
    setForm({ ...entry.form, languages: [...entry.form.languages] });
    setGenerated(entry);
    setShowErrors(false);
  }, []);

  const cloneHistory = useCallback((entry: HistoryEntry) => {
    dirtySlicesRef.current.add("station");
    setForm({ ...entry.form, languages: [...entry.form.languages] });
    setGenerated(null);
    setShowErrors(false);
  }, []);

  const deleteHistoryEntry = useCallback((id: string) => {
    dirtySlicesRef.current.add("history");
    const base = hydratedRef.current
      ? historyRef.current
      : (loadPersistedHistory() ?? historyRef.current);
    const next = base.filter((item) => item.id !== id);
    historyRef.current = next;
    setHistory(next);
    savePersistedHistory(next);
  }, []);

  const clearHistory = useCallback(() => {
    dirtySlicesRef.current.add("history");
    historyRef.current = [];
    setHistory([]);
    savePersistedHistory([]);
  }, []);

  const normalizeTags = (tags?: string[]): string[] =>
    Array.from(new Set((tags ?? []).map((t) => t.trim().slice(0, 24)).filter(Boolean))).slice(
      0,
      10,
    );

  const saveTemplate = useCallback(
    (name: string, options?: SaveTemplateOptions): SavedTemplate | null => {
      const cleanName = name.trim();
      if (cleanName.length < 2) return null;
      const cleanCategory = options?.category?.trim().slice(0, 40) ?? "";
      const cleanTags = normalizeTags(options?.tags);
      const sourceForm = options?.form ?? form;
      const nextTemplate: SavedTemplate = {
        id: crypto.randomUUID(),
        name: cleanName,
        demo: false,
        form: {
          ...sourceForm,
          trainNumber: normalizeTrainNumber(sourceForm.trainNumber),
          languages: [...sourceForm.languages],
        },
        ...(cleanCategory ? { category: cleanCategory } : {}),
        ...(cleanTags.length > 0 ? { tags: cleanTags } : {}),
        updatedAt: Date.now(),
      };
      dirtySlicesRef.current.add("templates");
      const currentUser = templatesRef.current.filter((item) => !item.demo);
      const baseUser = hydratedRef.current
        ? currentUser
        : (loadPersistedTemplates() ?? currentUser);
      const next = mergeTemplates(mergeUniqueById([nextTemplate], baseUser));
      templatesRef.current = next;
      setTemplates(next);
      savePersistedTemplates(next);
      return nextTemplate;
    },
    [form],
  );

  const updateTemplate = useCallback(
    (id: string, patch: UpdateTemplatePatch): TemplateMutationResult => {
      const baseAll = hydratedRef.current
        ? templatesRef.current
        : mergeTemplates(loadPersistedTemplates() ?? []);
      const existing = baseAll.find((item) => item.id === id);
      if (!existing) {
        return { ok: false, error: "Template not found." };
      }
      if (existing.demo) {
        return { ok: false, error: "Built-in demo templates cannot be edited." };
      }

      const nextName = (patch.name ?? existing.name).trim();
      if (nextName.length < 2) {
        return { ok: false, error: "Give the template a name with at least 2 characters." };
      }

      const nextCategory =
        patch.category !== undefined
          ? patch.category.trim().slice(0, 40)
          : (existing.category ?? "");
      const nextTags = patch.tags !== undefined ? normalizeTags(patch.tags) : (existing.tags ?? []);
      const nextForm = patch.form
        ? {
            ...patch.form,
            trainNumber: normalizeTrainNumber(patch.form.trainNumber),
            languages: [...patch.form.languages],
          }
        : existing.form;
      if (patch.form) {
        const formErr = Object.values(validateForm(nextForm)).find(Boolean);
        if (formErr) {
          return { ok: false, error: formErr };
        }
      }

      const updated: SavedTemplate = {
        id: existing.id,
        name: nextName,
        demo: false,
        form: nextForm,
        ...(nextCategory ? { category: nextCategory } : {}),
        ...(nextTags.length > 0 ? { tags: nextTags } : {}),
        updatedAt: Date.now(),
      };

      dirtySlicesRef.current.add("templates");
      const nextUser = baseAll
        .filter((item) => !item.demo)
        .map((item) => (item.id === id ? updated : item));
      const next = mergeTemplates(nextUser);
      templatesRef.current = next;
      setTemplates(next);
      const persistedOk = savePersistedTemplates(next);
      if (!persistedOk) {
        return {
          ok: false,
          error: "Browser storage is unavailable. Your changes may not persist after this visit.",
        };
      }
      return { ok: true };
    },
    [],
  );

  const duplicateTemplate = useCallback((id: string): SavedTemplate | null => {
    const baseAll = hydratedRef.current
      ? templatesRef.current
      : mergeTemplates(loadPersistedTemplates() ?? []);
    const source = baseAll.find((item) => item.id === id);
    if (!source) return null;

    const existingNames = new Set(baseAll.map((item) => item.name.trim().toLowerCase()));
    const rootName = source.name.replace(/\s+\(Copy(?:\s+\d+)?\)$/i, "").trim() || source.name;
    let copyName = `${rootName} (Copy)`;
    let suffix = 2;
    while (existingNames.has(copyName.toLowerCase())) {
      copyName = `${rootName} (Copy ${suffix})`;
      suffix += 1;
    }

    const copy: SavedTemplate = {
      id: crypto.randomUUID(),
      name: copyName,
      demo: false,
      form: { ...source.form, languages: [...source.form.languages] },
      ...(source.category ? { category: source.category } : {}),
      ...(source.tags && source.tags.length > 0 ? { tags: [...source.tags] } : {}),
      updatedAt: Date.now(),
    };

    dirtySlicesRef.current.add("templates");
    const baseUser = baseAll.filter((item) => !item.demo);
    const next = mergeTemplates(mergeUniqueById([copy], baseUser));
    templatesRef.current = next;
    setTemplates(next);
    savePersistedTemplates(next);
    return copy;
  }, []);

  const deleteTemplate = useCallback((id: string): boolean => {
    const baseAll = hydratedRef.current
      ? templatesRef.current
      : mergeTemplates(loadPersistedTemplates() ?? []);
    const target = baseAll.find((item) => item.id === id);
    if (!target || target.demo) return false;

    dirtySlicesRef.current.add("templates");
    const nextUser = baseAll.filter((item) => !item.demo && item.id !== id);
    const next = mergeTemplates(nextUser);
    templatesRef.current = next;
    setTemplates(next);
    savePersistedTemplates(next);
    return true;
  }, []);

  const addRequest = useCallback(
    (request: Pick<TrainRequest, "trainNumber" | "trainName" | "note">) => {
      const cleanNumber = normalizeTrainNumber(request.trainNumber);
      if (!isValidTrainNumber(cleanNumber)) return;
      const nextRequest: TrainRequest = {
        ...request,
        trainNumber: cleanNumber,
        id: crypto.randomUUID(),
        createdAt: Date.now(),
      };
      dirtySlicesRef.current.add("requests");
      setRequests((current) => {
        const base = hydratedRef.current ? current : (loadPersistedRequests() ?? current);
        const next = mergeUniqueById([nextRequest], base);
        savePersistedRequests(next);
        return next;
      });
    },
    [],
  );

  const removeRequest = useCallback((id: string) => {
    dirtySlicesRef.current.add("requests");
    setRequests((current) => {
      const next = current.filter((item) => item.id !== id);
      savePersistedRequests(next);
      return next;
    });
  }, []);

  const normalizeCustomTrain = (train: SampleTrain): SampleTrain | null => {
    const cleanNumber = normalizeTrainNumber(train.number);
    const cleanName = train.name.trim();
    const cleanOrigin = train.origin.trim();
    const cleanDestination = train.destination.trim();
    const departs = train.departs.trim();
    const arrives = train.arrives.trim();
    const validTime = (value: string) =>
      value === "" || value === "--:--" || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
    const validPlatform =
      train.platform === null ||
      (Number.isInteger(train.platform) && train.platform >= 1 && train.platform <= 12);
    if (
      !isValidTrainNumber(cleanNumber) ||
      !cleanName ||
      !cleanOrigin ||
      !cleanDestination ||
      !validTime(departs) ||
      !validTime(arrives) ||
      !validPlatform
    ) {
      return null;
    }
    const platform = train.platform;
    return {
      number: cleanNumber,
      name: cleanName,
      origin: cleanOrigin,
      destination: cleanDestination,
      via: train.via.map((item) => item.trim()).filter(Boolean),
      departs: train.departs.trim() || "--:--",
      arrives: train.arrives.trim() || "--:--",
      platform,
      coaches: train.coaches.map((item) => item.trim()).filter(Boolean),
    };
  };

  const addCustomTrain = useCallback((train: SampleTrain): CustomTrainMutationResult => {
    const trainNumError = validateTrainNumber(train.number);
    if (trainNumError) {
      return { ok: false, error: trainNumError };
    }
    const normalized = normalizeCustomTrain(train);
    if (!normalized) {
      return {
        ok: false,
        error:
          "Enter a train number with 4 to 6 digits, train name, origin and destination; use HH:MM times and a platform from 1 to 12.",
      };
    }
    if (SAMPLE_TRAINS.some((item) => item.number === normalized.number)) {
      return {
        ok: false,
        error: "That number is reserved for a built-in demo train.",
      };
    }

    const base = hydratedRef.current
      ? customTrainsRef.current
      : (loadPersistedCustomTrains() ?? customTrainsRef.current);

    if (base.some((item) => item.number === normalized.number)) {
      return {
        ok: false,
        error: `A custom train with number ${normalized.number} already exists.`,
      };
    }

    const next = mergeCustomTrains([normalized], base);
    if (!savePersistedCustomTrains(next)) {
      return {
        ok: false,
        error: "Browser storage is unavailable. Your records may not persist after this visit.",
      };
    }
    dirtySlicesRef.current.add("customTrains");
    customTrainsRef.current = next;
    setCustomTrains(next);
    return { ok: true };
  }, []);

  const saveCustomTrain = useCallback(
    (train: SampleTrain) => addCustomTrain(train).ok,
    [addCustomTrain],
  );

  const updateCustomTrain = useCallback(
    (originalNumber: string, updated: SampleTrain): CustomTrainMutationResult => {
      const cleanOriginal = originalNumber.trim();
      if (SAMPLE_TRAINS.some((item) => item.number === cleanOriginal)) {
        return { ok: false, error: "Built-in demo trains cannot be edited." };
      }

      const trainNumError = validateTrainNumber(updated.number);
      if (trainNumError) {
        return { ok: false, error: trainNumError };
      }

      const normalized = normalizeCustomTrain(updated);
      if (!normalized) {
        return {
          ok: false,
          error:
            "Enter a train number with 4 to 6 digits, train name, origin and destination; use HH:MM times and a platform from 1 to 12.",
        };
      }
      if (SAMPLE_TRAINS.some((item) => item.number === normalized.number)) {
        return {
          ok: false,
          error: "That number is reserved for a built-in demo train.",
        };
      }

      const baseCustom = hydratedRef.current
        ? customTrainsRef.current
        : (loadPersistedCustomTrains() ?? customTrainsRef.current);

      if (!baseCustom.some((item) => item.number === cleanOriginal)) {
        return { ok: false, error: "Custom train not found." };
      }

      if (
        normalized.number !== cleanOriginal &&
        baseCustom.some((item) => item.number === normalized.number)
      ) {
        return {
          ok: false,
          error: `A custom train with number ${normalized.number} already exists.`,
        };
      }

      const nextCustom = mergeCustomTrains(
        [normalized],
        baseCustom.filter((item) => item.number !== cleanOriginal),
      );
      if (!savePersistedCustomTrains(nextCustom)) {
        return {
          ok: false,
          error: "Browser storage is unavailable. Your changes were not saved.",
        };
      }
      dirtySlicesRef.current.add("customTrains");
      customTrainsRef.current = nextCustom;
      setCustomTrains(nextCustom);

      if (normalized.number !== cleanOriginal) {
        const baseFavs = hydratedRef.current
          ? favouriteTrainsRef.current
          : (loadPersistedFavouriteTrains() ?? favouriteTrainsRef.current);
        if (baseFavs.includes(cleanOriginal)) {
          dirtySlicesRef.current.add("favouriteTrains");
          const nextFavs = Array.from(
            new Set(baseFavs.map((num) => (num === cleanOriginal ? normalized.number : num))),
          );
          favouriteTrainsRef.current = nextFavs;
          setFavouriteTrains(nextFavs);
          savePersistedFavouriteTrains(nextFavs);
        }

        const baseRecents = hydratedRef.current
          ? recentTrainsRef.current
          : (loadPersistedRecentTrains() ?? recentTrainsRef.current);
        if (baseRecents.includes(cleanOriginal)) {
          dirtySlicesRef.current.add("recentTrains");
          const nextRecents = Array.from(
            new Set(baseRecents.map((num) => (num === cleanOriginal ? normalized.number : num))),
          ).slice(0, MAX_RECENT_TRAINS);
          recentTrainsRef.current = nextRecents;
          setRecentTrains(nextRecents);
          savePersistedRecentTrains(nextRecents);
        }
      }

      setForm((current) =>
        current.trainNumber === cleanOriginal ? applySampleTrain(current, normalized) : current,
      );
      return { ok: true };
    },
    [],
  );

  const deleteCustomTrain = useCallback((trainNumber: string) => {
    const clean = trainNumber.trim();
    if (SAMPLE_TRAINS.some((item) => item.number === clean)) {
      return false;
    }

    const baseCustom = hydratedRef.current
      ? customTrainsRef.current
      : (loadPersistedCustomTrains() ?? customTrainsRef.current);

    if (!baseCustom.some((item) => item.number === clean)) {
      return false;
    }

    const nextCustom = baseCustom.filter((item) => item.number !== clean);
    if (!savePersistedCustomTrains(nextCustom)) {
      return false;
    }
    dirtySlicesRef.current.add("customTrains");
    customTrainsRef.current = nextCustom;
    setCustomTrains(nextCustom);

    const baseFavs = hydratedRef.current
      ? favouriteTrainsRef.current
      : (loadPersistedFavouriteTrains() ?? favouriteTrainsRef.current);
    if (baseFavs.includes(clean)) {
      dirtySlicesRef.current.add("favouriteTrains");
      const nextFavs = baseFavs.filter((item) => item !== clean);
      favouriteTrainsRef.current = nextFavs;
      setFavouriteTrains(nextFavs);
      savePersistedFavouriteTrains(nextFavs);
    }

    const baseRecents = hydratedRef.current
      ? recentTrainsRef.current
      : (loadPersistedRecentTrains() ?? recentTrainsRef.current);
    if (baseRecents.includes(clean)) {
      dirtySlicesRef.current.add("recentTrains");
      const nextRecents = baseRecents.filter((item) => item !== clean);
      recentTrainsRef.current = nextRecents;
      setRecentTrains(nextRecents);
      savePersistedRecentTrains(nextRecents);
    }

    return true;
  }, []);

  const toggleFavouriteTrain = useCallback((trainNumber: string) => {
    const clean = normalizeTrainNumber(trainNumber);
    if (!isValidTrainNumber(clean)) return;
    dirtySlicesRef.current.add("favouriteTrains");
    const base = hydratedRef.current
      ? favouriteTrainsRef.current
      : (loadPersistedFavouriteTrains() ?? favouriteTrainsRef.current);
    const exists = base.includes(clean);
    const next = exists
      ? base.filter((item) => item !== clean)
      : Array.from(new Set([clean, ...base]));
    favouriteTrainsRef.current = next;
    setFavouriteTrains(next);
    savePersistedFavouriteTrains(next);
  }, []);

  const recordRecentTrain = useCallback((trainNumber: string) => {
    const clean = normalizeTrainNumber(trainNumber);
    if (!isValidTrainNumber(clean)) return;
    dirtySlicesRef.current.add("recentTrains");
    const base = hydratedRef.current
      ? recentTrainsRef.current
      : (loadPersistedRecentTrains() ?? recentTrainsRef.current);
    const next = [clean, ...base.filter((item) => item !== clean)].slice(0, MAX_RECENT_TRAINS);
    recentTrainsRef.current = next;
    setRecentTrains(next);
    savePersistedRecentTrains(next);
  }, []);

  const clearRecentTrains = useCallback(() => {
    dirtySlicesRef.current.add("recentTrains");
    recentTrainsRef.current = [];
    setRecentTrains([]);
    savePersistedRecentTrains([]);
  }, []);

  const selectTrain = useCallback(
    (train: SampleTrain) => {
      dirtySlicesRef.current.add("station");
      setForm((current) => applySampleTrain(current, train));
      setShowErrors(false);
      recordRecentTrain(train.number);
    },
    [recordRecentTrain],
  );

  const setVolume = useCallback(
    (nextVolume: number) => {
      const clamped = Number.isFinite(nextVolume)
        ? Math.max(0, Math.min(100, Math.round(nextVolume)))
        : DEFAULT_VOLUME;
      dirtySlicesRef.current.add("volume");
      setVolumeState(clamped);
      persistPreferencesPatch({ volume: clamped });
    },
    [persistPreferencesPatch],
  );

  const setIntroEnabled = useCallback(
    (enabled: boolean) => {
      dirtySlicesRef.current.add("introEnabled");
      setIntroEnabledState(enabled);
      persistPreferencesPatch({ introEnabled: enabled });
    },
    [persistPreferencesPatch],
  );

  const setAuditionVoice = useCallback((_lang: Language, _speakerId: string) => {
    // Public voice selection is locked to the default female voice (Simran / Bulbul v3).
    setAuditionVoicesState({ ...DEFAULT_AUDITION_VOICES });
  }, []);

  const applySharedPreset = useCallback((): boolean => {
    const preset = pendingSharedPreset;
    if (!preset) return false;
    if (Object.keys(validateForm(preset.form)).length > 0) {
      setSharedPresetError("The shared preset is incomplete or invalid.");
      setPendingSharedPreset(null);
      clearPresetQueryParamFromUrl();
      return false;
    }

    const nextForm: AnnouncementForm = {
      ...preset.form,
      languages: [...preset.form.languages],
      voice: "female",
    };

    dirtySlicesRef.current.add("station");
    setForm(nextForm);
    setShowErrors(false);
    setGenerated(null);
    persistFormPreferencesFrom(nextForm);

    setPendingSharedPreset(null);
    setSharedPresetError(null);
    clearPresetQueryParamFromUrl();
    return true;
  }, [pendingSharedPreset, persistFormPreferencesFrom]);

  const dismissSharedPreset = useCallback(() => {
    setPendingSharedPreset(null);
    setSharedPresetError(null);
    clearPresetQueryParamFromUrl();
  }, []);

  const updatePreferences = useCallback(
    (patch: UserPreferencesPatch) => {
      if (patch.volume !== undefined) {
        const clamped = Math.max(0, Math.min(100, Math.round(patch.volume)));
        dirtySlicesRef.current.add("volume");
        setVolumeState(clamped);
      }
      if (patch.introEnabled !== undefined) {
        dirtySlicesRef.current.add("introEnabled");
        setIntroEnabledState(patch.introEnabled);
      }
      if (patch.ambienceEnabled !== undefined) {
        dirtySlicesRef.current.add("ambienceEnabled");
        setAmbienceEnabledState(patch.ambienceEnabled);
      }
      if (patch.ambienceLevel !== undefined) {
        const clamped = Math.max(0, Math.min(100, Math.round(patch.ambienceLevel)));
        dirtySlicesRef.current.add("ambienceLevel");
        setAmbienceLevelState(clamped);
      }
      if (patch.paEffectsEnabled !== undefined) {
        dirtySlicesRef.current.add("paEffectsEnabled");
        setPaEffectsEnabledState(patch.paEffectsEnabled);
      }
      if (patch.auditionVoices !== undefined) {
        dirtySlicesRef.current.add("auditionVoices");
        setAuditionVoicesState({ ...DEFAULT_AUDITION_VOICES });
      }
      if (patch.simulation !== undefined) {
        dirtySlicesRef.current.add("simulation");
        setSimulationPreferencesState((prev) => ({ ...prev, ...patch.simulation }));
      }
      if (patch.defaultStation !== undefined) {
        dirtySlicesRef.current.add("defaultStation");
        const nextStation = patch.defaultStation.slice(0, 60);
        setDefaultStationState(nextStation);
        if (!dirtySlicesRef.current.has("station")) {
          const trimmed = nextStation.trim();
          setForm((current) => ({
            ...current,
            station: trimmed || DEFAULT_FORM.station,
          }));
        }
      }
      if (patch.audioCacheMaxMb !== undefined) {
        dirtySlicesRef.current.add("audioCacheMaxMb");
        const clampedMb = Math.max(
          MIN_AUDIO_CACHE_MAX_MB,
          Math.min(MAX_AUDIO_CACHE_MAX_MB, Math.round(patch.audioCacheMaxMb)),
        );
        setAudioCacheMaxMbState(clampedMb);
        setConfiguredAudioCacheMaxMb(clampedMb);
      }
      if (patch.formPreferences !== undefined) {
        dirtySlicesRef.current.add("formPreferences");
        setFormPreferencesState((prev) => {
          const ordered = patch.formPreferences?.languages
            ? getOrderedLanguages(patch.formPreferences.languages)
            : prev.languages;
          return {
            languages: ordered.length > 0 ? ordered : prev.languages,
            voice: "female",
            playAd: patch.formPreferences?.playAd ?? prev.playAd,
          };
        });
        setForm((current) => {
          const ordered = patch.formPreferences?.languages
            ? getOrderedLanguages(patch.formPreferences.languages)
            : current.languages;
          return {
            ...current,
            languages: ordered.length > 0 ? ordered : current.languages,
            voice: "female",
            playAd: patch.formPreferences?.playAd ?? current.playAd,
          };
        });
      }

      persistPreferencesPatch(patch);
    },
    [persistPreferencesPatch],
  );

  const resetPreferences = useCallback(() => {
    const defaults = createDefaultUserPreferences();
    dirtySlicesRef.current.add("volume");
    dirtySlicesRef.current.add("introEnabled");
    dirtySlicesRef.current.add("ambienceEnabled");
    dirtySlicesRef.current.add("ambienceLevel");
    dirtySlicesRef.current.add("paEffectsEnabled");
    dirtySlicesRef.current.add("auditionVoices");
    dirtySlicesRef.current.add("simulation");
    dirtySlicesRef.current.add("defaultStation");
    dirtySlicesRef.current.add("audioCacheMaxMb");
    dirtySlicesRef.current.add("formPreferences");

    setVolumeState(defaults.volume);
    setIntroEnabledState(defaults.introEnabled);
    setAmbienceEnabledState(defaults.ambienceEnabled);
    setAmbienceLevelState(defaults.ambienceLevel);
    setPaEffectsEnabledState(defaults.paEffectsEnabled);
    setAuditionVoicesState(defaults.auditionVoices);
    setFormPreferencesState({
      languages: [...defaults.formPreferences.languages],
      voice: defaults.formPreferences.voice,
      playAd: defaults.formPreferences.playAd,
    });
    setSimulationPreferencesState(defaults.simulation);
    setDefaultStationState(defaults.defaultStation);
    const defaultMaxMb = defaults.audioCacheMaxMb ?? DEFAULT_AUDIO_CACHE_MAX_MB;
    setAudioCacheMaxMbState(defaultMaxMb);
    setConfiguredAudioCacheMaxMb(defaultMaxMb);
    setForm((current) => ({
      ...current,
      ...(dirtySlicesRef.current.has("station") ? {} : { station: DEFAULT_FORM.station }),
      languages: [...defaults.formPreferences.languages],
      voice: defaults.formPreferences.voice,
      playAd: defaults.formPreferences.playAd,
    }));

    prefsRef.current = defaults;
    savePersistedPreferences(defaults);
  }, []);

  const preferences = useMemo<UserPreferences>(
    () => ({
      volume,
      introEnabled,
      ambienceEnabled,
      ambienceLevel,
      paEffectsEnabled,
      auditionVoices,
      formPreferences: formPreferencesState,
      simulation: simulationPreferences,
      defaultStation,
      audioCacheMaxMb,
    }),
    [
      volume,
      introEnabled,
      ambienceEnabled,
      ambienceLevel,
      paEffectsEnabled,
      auditionVoices,
      formPreferencesState,
      simulationPreferences,
      defaultStation,
      audioCacheMaxMb,
    ],
  );

  const clearCachedTtsAudio = useCallback(async () => {
    const cleared = await clearAudioCache();
    await refreshAudioCacheStats();
    return cleared;
  }, [refreshAudioCacheStats]);

  const promptInstallPwa = useCallback(() => promptPwaInstall(), []);
  const dismissInstallPrompt = useCallback(() => dismissPwaInstallBanner(), []);
  const checkForAppUpdate = useCallback(() => checkForServiceWorkerUpdate(), []);
  const applyAppUpdate = useCallback(() => {
    const isPlaybackBusy =
      playbackStateRef.current.status !== "idle" || activeQueueItemIdRef.current !== null;
    return applyServiceWorkerUpdate({ isPlaybackBusy });
  }, []);

  const startQueueItem = useCallback(
    (
      item: QueuedAnnouncement,
      options: { autoAdvance?: boolean; fromUserGesture?: boolean; forceRestart?: boolean } = {},
    ): QueueMutationResult => {
      if (startingQueueRef.current) {
        return { ok: false, error: "Announcement startup is already in progress." };
      }

      const playbackBusy =
        pendingPlayRequestRef.current !== null ||
        playbackStateRef.current.status === "starting" ||
        playbackStateRef.current.status === "playing" ||
        playbackStateRef.current.status === "paused";

      if (!options.forceRestart && (playbackBusy || activeQueueItemIdRef.current !== null)) {
        return { ok: false, error: "An announcement is already playing or paused." };
      }

      const formErrors = validateForm(item.form);
      const firstError = Object.values(formErrors).find(Boolean);
      if (firstError) {
        const failedList = commitQueue((items) =>
          items.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: "failed",
                  lastError: firstError,
                  statusNote: undefined,
                }
              : q,
          ),
        );
        const failedItem = failedList.find((q) => q.id === item.id);
        return failedItem
          ? { ok: false, error: firstError, item: failedItem }
          : { ok: false, error: firstError };
      }

      startingQueueRef.current = true;
      try {
        if (options.fromUserGesture) {
          setAutoplayUnlocked(true);
          setSchedulerBlockedReason(null);
        }

        if (options.forceRestart && playbackControllerRef.current) {
          const previousQueueId = activeQueueItemIdRef.current;
          activeQueueEntryIdRef.current = null;
          activeQueueItemIdRef.current = null;
          setActiveQueueItemId(null);
          playbackControllerRef.current.stop({ silent: true });
          if (previousQueueId && previousQueueId !== item.id) {
            commitQueue((items) =>
              items.map((q) =>
                q.id === previousQueueId && q.status === "playing"
                  ? { ...q, status: "pending", statusNote: "Stopped before next item started." }
                  : q,
              ),
            );
          }
        }

        const entry = createGeneratedEntry(item.form, { keepQueueActive: true });
        if (!entry) {
          return { ok: false, error: "Announcement details are incomplete." };
        }

        activeQueueItemIdRef.current = item.id;
        activeQueueEntryIdRef.current = entry.id;
        setActiveQueueItemId(item.id);
        setQueueAutoAdvanceMode(Boolean(options.autoAdvance));

        const updated = commitQueue((items) =>
          items.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: "playing",
                  lastError: undefined,
                  statusNote: undefined,
                }
              : q,
          ),
        );

        const request: PlayRequest = {
          token: ++playTokenRef.current,
          entryId: entry.id,
        };
        pendingPlayRequestRef.current = request;
        setPendingPlayRequest(request);

        const startedItem = updated.find((q) => q.id === item.id);
        return startedItem ? { ok: true, item: startedItem } : { ok: true };
      } finally {
        startingQueueRef.current = false;
      }
    },
    [commitQueue, createGeneratedEntry, setAutoplayUnlocked, setQueueAutoAdvanceMode],
  );

  const enqueueForm = useCallback(
    (overrideForm?: AnnouncementForm, options?: EnqueueOptions): QueueMutationResult => {
      const rawTarget = overrideForm ?? form;
      const target: AnnouncementForm = {
        ...rawTarget,
        trainNumber: normalizeTrainNumber(rawTarget.trainNumber),
        languages: getOrderedLanguages(rawTarget.languages),
      };
      const errorsMap = validateForm(target);
      const firstError = Object.values(errorsMap).find(Boolean);
      if (firstError) {
        if (!overrideForm) setShowErrors(true);
        return { ok: false, error: firstError };
      }

      const currentQueue = hydratedRef.current
        ? queueRef.current
        : (loadPersistedQueue() ?? queueRef.current);
      if (currentQueue.length >= MAX_QUEUE_ITEMS) {
        return {
          ok: false,
          error: `Queue is limited to ${MAX_QUEUE_ITEMS} announcements. Remove or clear finished items first.`,
        };
      }

      const repeatConfig = normalizeRepeatConfig(options?.repeat);
      const repeatError = validateRepeatConfig(repeatConfig);
      if (repeatError) {
        return { ok: false, error: repeatError };
      }

      const nowMs = Date.now();
      const scheduledAt = options?.scheduledAt ?? null;
      if (scheduledAt !== null) {
        if (!Number.isFinite(scheduledAt) || scheduledAt <= nowMs) {
          return {
            ok: false,
            error: "Scheduled time must be in the future in your local timezone.",
          };
        }
      }

      const item = createQueuedAnnouncement(target, {
        nowMs,
        scheduledAt,
        repeat: repeatConfig,
        ...(options?.sourceLabel ? { sourceLabel: options.sourceLabel } : {}),
      });

      commitQueue((items) => [...items, item]);
      return { ok: true, item };
    },
    [commitQueue, form],
  );

  const enqueueTrain = useCallback(
    (train: SampleTrain, options?: EnqueueOptions): QueueMutationResult => {
      const fp = prefsRef.current.formPreferences;
      const orderedDefaultLangs = getOrderedLanguages(fp.languages);
      const baseWithDefaults: AnnouncementForm = {
        ...DEFAULT_FORM,
        type: form.type,
        delayMinutes: form.delayMinutes,
        languages:
          orderedDefaultLangs.length > 0
            ? orderedDefaultLangs
            : [...DEFAULT_FORM_PREFERENCES.languages],
        voice: fp.voice,
        playAd: fp.playAd,
        ...(form.customAdText ? { customAdText: form.customAdText } : {}),
      };
      const nextForm = applySampleTrain(baseWithDefaults, train);
      return enqueueForm(nextForm, {
        ...options,
        sourceLabel: options?.sourceLabel ?? `Train ${train.number}`,
      });
    },
    [enqueueForm, form.customAdText, form.delayMinutes, form.type],
  );

  const enqueueWorkflowStages = useCallback(
    (
      workflowName: string,
      stages: readonly WorkflowStageDraft[],
      overrideForm?: AnnouncementForm,
    ): WorkflowEnqueueResult => {
      const stagesError = validateWorkflowStages(stages);
      if (stagesError) {
        return { ok: false, error: stagesError };
      }

      const rawTarget = overrideForm ?? form;
      const target: AnnouncementForm = {
        ...rawTarget,
        trainNumber: normalizeTrainNumber(rawTarget.trainNumber),
        languages: getOrderedLanguages(rawTarget.languages),
      };
      const errorsMap = validateForm(target);
      const firstError = Object.values(errorsMap).find(Boolean);
      if (firstError) {
        if (!overrideForm) setShowErrors(true);
        return { ok: false, error: `Complete console train details first: ${firstError}` };
      }

      const currentQueue = hydratedRef.current
        ? queueRef.current
        : (loadPersistedQueue() ?? queueRef.current);
      if (currentQueue.length + stages.length > MAX_QUEUE_ITEMS) {
        return {
          ok: false,
          error: `Adding ${stages.length} stages exceeds the ${MAX_QUEUE_ITEMS}-item queue limit.`,
        };
      }

      const created = buildQueueItemsFromWorkflow(workflowName, stages, target, Date.now());
      for (const item of created) {
        const stageErr = Object.values(validateForm(item.form)).find(Boolean);
        if (stageErr) {
          return {
            ok: false,
            error: `${item.workflow?.stageLabel ?? "Stage"} is invalid: ${stageErr}`,
          };
        }
      }

      commitQueue((items) => [...items, ...created]);
      return { ok: true, items: created };
    },
    [commitQueue, form],
  );

  const updateQueueItem = useCallback(
    (id: string, patch: QueueItemUpdatePatch): QueueMutationResult => {
      const base = hydratedRef.current
        ? queueRef.current
        : (loadPersistedQueue() ?? queueRef.current);
      const existing = base.find((item) => item.id === id);
      if (!existing) {
        return { ok: false, error: "Queue item not found." };
      }
      if (existing.status === "playing") {
        return { ok: false, error: "Stop playback before editing the active announcement." };
      }

      const nextForm = patch.form
        ? {
            ...patch.form,
            trainNumber: normalizeTrainNumber(patch.form.trainNumber),
            languages: getOrderedLanguages(patch.form.languages),
          }
        : existing.form;
      const formErr = Object.values(validateForm(nextForm)).find(Boolean);
      if (formErr) {
        return { ok: false, error: formErr };
      }

      const nextRepeat = patch.repeat
        ? normalizeRepeatConfig({ ...existing.repeat, ...patch.repeat })
        : existing.repeat;
      const repeatErr = validateRepeatConfig(nextRepeat);
      if (repeatErr) {
        return { ok: false, error: repeatErr };
      }

      const nowMs = Date.now();
      const nextScheduledAt =
        patch.scheduledAt !== undefined ? patch.scheduledAt : existing.scheduledAt;
      if (
        nextScheduledAt !== null &&
        patch.scheduledAt !== undefined &&
        (!Number.isFinite(nextScheduledAt) || nextScheduledAt <= nowMs)
      ) {
        return {
          ok: false,
          error: "Scheduled time must be in the future in your local timezone.",
        };
      }

      const clearsOverdue =
        existing.status === "overdue" &&
        patch.scheduledAt !== undefined &&
        (nextScheduledAt === null || nextScheduledAt > nowMs);
      const recoversFailed =
        existing.status === "failed" &&
        (patch.form !== undefined || patch.scheduledAt !== undefined);

      const nextStatus: QueueItemStatus =
        patch.status !== undefined
          ? patch.status
          : clearsOverdue || recoversFailed
            ? "pending"
            : existing.status;

      const resolvedStatusNote =
        "statusNote" in patch
          ? patch.statusNote
          : clearsOverdue || recoversFailed
            ? undefined
            : existing.statusNote;
      const resolvedLastError =
        "lastError" in patch
          ? patch.lastError
          : clearsOverdue || recoversFailed
            ? undefined
            : existing.lastError;

      let updatedItem: QueuedAnnouncement | undefined;
      commitQueue((items) =>
        items.map((item) => {
          if (item.id !== id) return item;
          const nextItem: QueuedAnnouncement = {
            ...item,
            form: nextForm,
            scheduledAt: nextScheduledAt,
            repeat: nextRepeat,
            status: nextStatus,
          };
          if (resolvedStatusNote !== undefined) {
            nextItem.statusNote = resolvedStatusNote;
          } else {
            delete nextItem.statusNote;
          }
          if (resolvedLastError !== undefined) {
            nextItem.lastError = resolvedLastError;
          } else {
            delete nextItem.lastError;
          }
          updatedItem = nextItem;
          return updatedItem;
        }),
      );

      return { ok: true, ...(updatedItem ? { item: updatedItem } : {}) };
    },
    [commitQueue],
  );

  const duplicateQueueItem = useCallback(
    (id: string): QueuedAnnouncement | null => {
      const base = hydratedRef.current
        ? queueRef.current
        : (loadPersistedQueue() ?? queueRef.current);
      if (base.length >= MAX_QUEUE_ITEMS) return null;
      const sourceIndex = base.findIndex((item) => item.id === id);
      if (sourceIndex === -1) return null;
      const source = base[sourceIndex];
      if (!source) return null;

      const copy = duplicateQueuedAnnouncement(source, Date.now());
      commitQueue((items) => {
        const idx = items.findIndex((q) => q.id === id);
        if (idx === -1) return [...items, copy];
        const next = [...items];
        next.splice(idx + 1, 0, copy);
        return next;
      });
      return copy;
    },
    [commitQueue],
  );

  const removeQueueItem = useCallback(
    (id: string): boolean => {
      if (activeQueueItemIdRef.current === id) {
        activeQueueItemIdRef.current = null;
        activeQueueEntryIdRef.current = null;
        setActiveQueueItemId(null);
        setQueueAutoAdvanceMode(false);
        playbackControllerRef.current?.stop({ silent: true });
      }
      let removed = false;
      commitQueue((items) => {
        const filtered = items.filter((item) => item.id !== id);
        removed = filtered.length !== items.length;
        return filtered;
      });
      return removed;
    },
    [commitQueue, setQueueAutoAdvanceMode],
  );

  const reorderQueueItem = useCallback(
    (id: string, direction: "up" | "down") => {
      commitQueue((items) => moveQueueItem(items, id, direction));
    },
    [commitQueue],
  );

  const clearQueue = useCallback(() => {
    if (activeQueueItemIdRef.current !== null) {
      activeQueueItemIdRef.current = null;
      activeQueueEntryIdRef.current = null;
      setActiveQueueItemId(null);
      setQueueAutoAdvanceMode(false);
      playbackControllerRef.current?.stop({ silent: true });
    }
    commitQueue(() => []);
  }, [commitQueue, setQueueAutoAdvanceMode]);

  const rescheduleQueueItem = useCallback(
    (id: string, scheduledAt: number | null): QueueMutationResult => {
      if (scheduledAt !== null && scheduledAt <= Date.now()) {
        return {
          ok: false,
          error: "Choose a future local date and time before saving.",
        };
      }
      return updateQueueItem(id, {
        scheduledAt,
        status: "pending",
        statusNote: undefined,
        lastError: undefined,
      });
    },
    [updateQueueItem],
  );

  const cancelScheduledQueueItem = useCallback(
    (id: string): boolean => {
      const base = hydratedRef.current
        ? queueRef.current
        : (loadPersistedQueue() ?? queueRef.current);
      const target = base.find((item) => item.id === id);
      if (!target) return false;

      if (activeQueueItemIdRef.current === id) {
        activeQueueItemIdRef.current = null;
        activeQueueEntryIdRef.current = null;
        setActiveQueueItemId(null);
        setQueueAutoAdvanceMode(false);
        playbackControllerRef.current?.stop({ silent: true });
      }

      commitQueue((items) =>
        items.map((item) =>
          item.id === id
            ? {
                ...item,
                status: "cancelled",
                scheduledAt: null,
                statusNote: "Cancelled by operator.",
              }
            : item,
        ),
      );
      return true;
    },
    [commitQueue, setQueueAutoAdvanceMode],
  );

  const playQueue = useCallback((): QueueMutationResult => {
    setAutoplayUnlocked(true);
    setSchedulerBlockedReason(null);

    if (playbackStateRef.current.status === "paused" && activeQueueItemIdRef.current !== null) {
      setQueueAutoAdvanceMode(true);
      playbackControllerRef.current?.resume();
      return { ok: true };
    }

    const eligible = findNextEligibleQueueItem(queueRef.current, Date.now());
    if (!eligible) {
      return {
        ok: false,
        error:
          "No ready pending announcements in the queue (future scheduled items wait until due).",
      };
    }

    return startQueueItem(eligible, {
      autoAdvance: true,
      fromUserGesture: true,
    });
  }, [setAutoplayUnlocked, setQueueAutoAdvanceMode, startQueueItem]);

  const playNextInQueue = useCallback((): QueueMutationResult => {
    setAutoplayUnlocked(true);
    setSchedulerBlockedReason(null);

    const eligible = findNextEligibleQueueItem(queueRef.current, Date.now());
    if (!eligible) {
      return {
        ok: false,
        error: "No ready pending announcements to play next.",
      };
    }

    return startQueueItem(eligible, {
      autoAdvance: false,
      fromUserGesture: true,
    });
  }, [setAutoplayUnlocked, startQueueItem]);

  const playQueueItemNow = useCallback(
    (
      id: string,
      options: { forceRestart?: boolean; autoAdvance?: boolean } = {},
    ): QueueMutationResult => {
      const target = queueRef.current.find((item) => item.id === id);
      if (!target) {
        return { ok: false, error: "Queue item not found." };
      }

      const forceRestart = options.forceRestart ?? false;
      const playbackBusy =
        pendingPlayRequestRef.current !== null ||
        playbackStateRef.current.status === "starting" ||
        playbackStateRef.current.status === "playing" ||
        playbackStateRef.current.status === "paused";
      if (
        !forceRestart &&
        (startingQueueRef.current || playbackBusy || activeQueueItemIdRef.current !== null)
      ) {
        return { ok: false, error: "An announcement is already playing or paused." };
      }

      setAutoplayUnlocked(true);
      setSchedulerBlockedReason(null);

      // Explicit confirmation from operator clears overdue/scheduled delay and plays immediately.
      const prepared: QueuedAnnouncement = {
        ...target,
        status: "pending",
        scheduledAt: null,
        lastError: undefined,
        statusNote: undefined,
      };
      commitQueue((items) => items.map((q) => (q.id === id ? prepared : q)));

      return startQueueItem(prepared, {
        autoAdvance: options.autoAdvance ?? false,
        fromUserGesture: true,
        forceRestart,
      });
    },
    [commitQueue, setAutoplayUnlocked, startQueueItem],
  );

  const retryQueueItem = useCallback(
    (id: string): QueueMutationResult => playQueueItemNow(id, { forceRestart: false }),
    [playQueueItemNow],
  );

  const pauseQueuePlayback = useCallback((): boolean => {
    if (playbackStateRef.current.status !== "playing") return false;
    playbackControllerRef.current?.pause();
    return true;
  }, []);

  const resumeQueuePlayback = useCallback((): boolean => {
    if (playbackStateRef.current.status !== "paused") return false;
    setAutoplayUnlocked(true);
    setSchedulerBlockedReason(null);
    playbackControllerRef.current?.resume();
    return true;
  }, [setAutoplayUnlocked]);

  const skipCurrentQueueItem = useCallback((): QueueMutationResult => {
    const activeId = activeQueueItemIdRef.current;
    if (!activeId) {
      return { ok: false, error: "No queued announcement is currently playing." };
    }

    const shouldAdvance = queueAutoAdvanceRef.current;
    activeQueueItemIdRef.current = null;
    activeQueueEntryIdRef.current = null;
    setActiveQueueItemId(null);
    playbackControllerRef.current?.stop({ silent: true });

    const nextQueue = commitQueue((items) =>
      items.map((item) =>
        item.id === activeId
          ? {
              ...item,
              status: "cancelled",
              statusNote: "Skipped by operator.",
            }
          : item,
      ),
    );

    if (shouldAdvance) {
      const nextEligible = findNextEligibleQueueItem(nextQueue, Date.now());
      if (nextEligible) {
        return startQueueItem(nextEligible, {
          autoAdvance: true,
          fromUserGesture: true,
          forceRestart: true,
        });
      }
      setQueueAutoAdvanceMode(false);
    }

    return { ok: true };
  }, [commitQueue, setQueueAutoAdvanceMode, startQueueItem]);

  const stopQueuePlayback = useCallback(() => {
    const activeId = activeQueueItemIdRef.current;
    activeQueueItemIdRef.current = null;
    activeQueueEntryIdRef.current = null;
    setActiveQueueItemId(null);
    setQueueAutoAdvanceMode(false);
    playbackControllerRef.current?.stop({ silent: true });

    if (activeId) {
      commitQueue((items) =>
        items.map((item) =>
          item.id === activeId && item.status === "playing"
            ? {
                ...item,
                status: "pending",
                statusNote: "Stopped by operator — ready to replay.",
              }
            : item,
        ),
      );
    }
  }, [commitQueue, setQueueAutoAdvanceMode]);

  const armScheduler = useCallback(
    (enabled: boolean) => {
      setSchedulerArmed(enabled);
      if (enabled) {
        setAutoplayUnlocked(true);
        setSchedulerBlockedReason(null);
      } else {
        setSchedulerBlockedReason(null);
      }
    },
    [setAutoplayUnlocked, setSchedulerArmed],
  );

  const registerPlaybackController = useCallback((controller: QueuePlaybackController | null) => {
    externalPlaybackControllerRef.current = controller;
    if (controller) {
      playbackControllerRef.current = controller;
    } else {
      playbackControllerRef.current = {
        pause: () => pauseAudioRef.current(),
        resume: () => resumeAudioRef.current(),
        stop: (options) => cancelPlaybackRef.current(true, options),
      };
    }
  }, []);

  const hasPlaybackController = useCallback(() => true, []);

  const notifyPlaybackOutcome = useCallback(
    (report: PlaybackOutcomeReport) => {
      const activeId = activeQueueItemIdRef.current;
      if (!activeId || report.entryId !== activeQueueEntryIdRef.current) {
        return;
      }

      activeQueueItemIdRef.current = null;
      activeQueueEntryIdRef.current = null;
      setActiveQueueItemId(null);

      const nowMs = Date.now();
      const shouldAutoAdvance = queueAutoAdvanceRef.current;

      if (report.outcome === "completed") {
        const nextList = commitQueue((items) =>
          items.map((item) => {
            if (item.id !== activeId) return item;
            if (item.repeat.enabled) {
              const nextCount = item.repeat.completedCount + 1;
              if (nextCount < item.repeat.maxCount) {
                const nextDueAt = nowMs + item.repeat.intervalMinutes * 60_000;
                return {
                  ...item,
                  status: "pending",
                  scheduledAt: nextDueAt,
                  lastCompletedAt: nowMs,
                  lastError: undefined,
                  statusNote: `Repeat ${nextCount}/${item.repeat.maxCount} completed — next run in ${item.repeat.intervalMinutes}m.`,
                  repeat: {
                    ...item.repeat,
                    completedCount: nextCount,
                  },
                };
              }
              return {
                ...item,
                status: "completed",
                scheduledAt: null,
                lastCompletedAt: nowMs,
                lastError: undefined,
                statusNote: `Completed all ${item.repeat.maxCount} scheduled repeats.`,
                repeat: {
                  ...item.repeat,
                  completedCount: item.repeat.maxCount,
                },
              };
            }

            return {
              ...item,
              status: "completed",
              lastCompletedAt: nowMs,
              lastError: undefined,
              statusNote: undefined,
            };
          }),
        );

        if (shouldAutoAdvance) {
          const nextEligible = findNextEligibleQueueItem(nextList, nowMs);
          if (nextEligible) {
            void startQueueItem(nextEligible, {
              autoAdvance: true,
              forceRestart: true,
            });
            return;
          }
          setQueueAutoAdvanceMode(false);
        }
        return;
      }

      if (report.outcome === "failed") {
        const message = report.error || "Announcement playback failed.";
        const lower = message.toLowerCase();
        if (
          lower.includes("notallowed") ||
          lower.includes("autoplay") ||
          lower.includes("user gesture") ||
          lower.includes("interact")
        ) {
          setAutoplayUnlocked(false);
          setSchedulerBlockedReason(
            "Browser blocked automatic audio playback. Click Enable Scheduled Auto-Play or Play manually.",
          );
        }

        setQueueAutoAdvanceMode(false);
        commitQueue((items) =>
          items.map((item) =>
            item.id === activeId
              ? {
                  ...item,
                  status: "failed",
                  lastError: message,
                  statusNote: undefined,
                }
              : item,
          ),
        );
        return;
      }

      setQueueAutoAdvanceMode(false);
      commitQueue((items) =>
        items.map((item) =>
          item.id === activeId && item.status === "playing"
            ? {
                ...item,
                status: "pending",
                statusNote: "Stopped before completion — ready to replay.",
              }
            : item,
        ),
      );
    },
    [commitQueue, setAutoplayUnlocked, setQueueAutoAdvanceMode, startQueueItem],
  );

  // Single scheduler timer — active only while at least one pending scheduled item exists.
  const hasScheduledPending = useMemo(
    () => queue.some((item) => item.status === "pending" && item.scheduledAt !== null),
    [queue],
  );

  useEffect(() => {
    if (!hasScheduledPending) return;

    const evaluateSchedule = () => {
      const nowMs = Date.now();
      const dueItems = queueRef.current
        .filter(
          (item) =>
            item.status === "pending" && item.scheduledAt !== null && item.scheduledAt <= nowMs,
        )
        .sort((a, b) => (a.scheduledAt ?? 0) - (b.scheduledAt ?? 0));

      if (dueItems.length === 0) return;

      // Mark items that are well past the grace window as overdue (never auto-play stale items).
      const expiredIds = new Set(
        dueItems
          .filter((item) => nowMs - (item.scheduledAt ?? nowMs) > MISSED_SCHEDULE_GRACE_MS)
          .map((item) => item.id),
      );
      if (expiredIds.size > 0) {
        commitQueue((items) =>
          items.map((item) =>
            expiredIds.has(item.id)
              ? {
                  ...item,
                  status: "overdue",
                  statusNote:
                    "Scheduled window elapsed before playback could start — confirm to play or reschedule.",
                }
              : item,
          ),
        );
        setSchedulerBlockedReason(
          "One or more scheduled announcements became overdue — operator confirmation required.",
        );
      }

      const readyDue = dueItems.find((item) => !expiredIds.has(item.id));
      if (!readyDue) return;

      if (!isPageVisibleRef.current) {
        setSchedulerBlockedReason(
          "Tab is inactive — scheduled playback is paused until you return to this tab.",
        );
        return;
      }

      if (!schedulerArmedRef.current || !autoplayUnlockedRef.current) {
        setSchedulerBlockedReason(
          "Scheduled announcement is ready — click Enable Scheduled Auto-Play or Play now to allow audio.",
        );
        return;
      }

      const busy =
        pendingPlayRequestRef.current !== null ||
        activeQueueItemIdRef.current !== null ||
        playbackStateRef.current.status !== "idle";
      if (busy) {
        // Wait for current announcement to finish cleanly; do not overlap.
        return;
      }

      if (!playbackControllerRef.current) {
        return;
      }

      startQueueItem(readyDue, { autoAdvance: false });
    };

    const intervalId = window.setInterval(evaluateSchedule, 1000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [hasScheduledPending, commitQueue, startQueueItem]);

  const getAudioEngine = useCallback(() => {
    const engine = (audioEngineRef.current ??= new StationAudioEngine());
    engine.setVolume(volumeRef.current / 100);
    engine.setAmbienceSettings({
      enabled: ambienceEnabledRef.current,
      level: ambienceLevelRef.current / 100,
    });
    engine.setPaEffectsEnabled(paEffectsEnabledRef.current);
    return engine;
  }, []);

  useEffect(() => {
    audioEngineRef.current?.setVolume(volume / 100);
  }, [volume]);

  useEffect(() => {
    audioEngineRef.current?.setAmbienceSettings({
      enabled: ambienceEnabled && adminAmbienceAllowed,
      level: ambienceLevel / 100,
    });
  }, [ambienceEnabled, adminAmbienceAllowed, ambienceLevel]);

  useEffect(() => {
    audioEngineRef.current?.setPaEffectsEnabled(paEffectsEnabled);
  }, [paEffectsEnabled]);

  const retainSessionCacheKey = useCallback((key?: string) => {
    if (!key || protectedCacheKeysRef.current.has(key)) return;
    protectedCacheKeysRef.current.add(key);
    retainActiveCacheKey(key);
  }, []);

  const releaseAllProtectedCacheKeys = useCallback(() => {
    if (protectedCacheKeysRef.current.size === 0) return;
    for (const key of protectedCacheKeysRef.current) {
      releaseActiveCacheKey(key);
    }
    protectedCacheKeysRef.current.clear();
  }, []);

  useEffect(() => {
    return () => {
      releaseAllProtectedCacheKeys();
    };
  }, [releaseAllProtectedCacheKeys]);

  const finishActiveAudioEntry = useCallback(
    (outcome: "completed" | "failed" | "cancelled", error?: string) => {
      const entryId = activeAudioEntryIdRef.current;
      activeAudioEntryIdRef.current = null;
      releaseAllProtectedCacheKeys();
      if (entryId) {
        notifyPlaybackOutcome({
          entryId,
          outcome,
          ...(error ? { error } : {}),
        });
      }
    },
    [notifyPlaybackOutcome, releaseAllProtectedCacheKeys],
  );

  const syncPlaybackStatus = useCallback(
    (
      nextStatus: AudioSyncStatus,
      patch: Partial<AudioSessionState> = {},
      incrementSession = false,
    ) => {
      setPlaybackState((prev) => {
        const nextSectionId =
          patch.activeSectionId !== undefined
            ? patch.activeSectionId
            : nextStatus === "idle" || nextStatus === "starting"
              ? null
              : prev.activeSectionId;
        const nextSectionIndex =
          patch.sectionIndex !== undefined
            ? patch.sectionIndex
            : nextStatus === "idle" || nextStatus === "starting"
              ? -1
              : prev.sectionIndex;
        return {
          status: nextStatus,
          activeSectionId: nextSectionId,
          sectionIndex: nextSectionIndex,
          sessionCounter: incrementSession ? prev.sessionCounter + 1 : prev.sessionCounter,
        };
      });

      setAudioSession((prev) => ({
        ...prev,
        ...patch,
        status: nextStatus,
        sessionCounter: incrementSession ? prev.sessionCounter + 1 : prev.sessionCounter,
      }));
    },
    [setPlaybackState],
  );

  const cancelPlayback = useCallback(
    (clearError = true, options?: { silent?: boolean; markCancelled?: boolean }) => {
      const pendingEntryId = activeAudioEntryIdRef.current;
      const wasActive = playbackStateRef.current.status !== "idle" || pendingEntryId !== null;
      activeAudioEntryIdRef.current = null;
      isPlayingIntroRef.current = false;
      audioSessionIdRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      speechQueueRef.current = [];
      speechIndexRef.current = 0;
      audioEngineRef.current?.stopAll();
      getSpeechSynthesis()?.cancel();
      releaseAllProtectedCacheKeys();

      syncPlaybackStatus("idle", {
        phase: options?.markCancelled && wasActive ? "cancelled" : "idle",
        activeSectionId: null,
        activeSectionLabel: null,
        sectionIndex: -1,
        isPlayingIntro: false,
        ...(clearError ? { speechError: null } : {}),
      });

      if (!options?.silent && pendingEntryId) {
        notifyPlaybackOutcome({ entryId: pendingEntryId, outcome: "cancelled" });
      }
    },
    [notifyPlaybackOutcome, releaseAllProtectedCacheKeys, syncPlaybackStatus],
  );

  cancelPlaybackRef.current = cancelPlayback;

  const speakNextBrowser = useCallback(
    (entry: HistoryEntry, sessionId: number) => {
      if (audioSessionIdRef.current !== sessionId) return;
      const item = speechQueueRef.current[speechIndexRef.current];
      if (!item) {
        speechQueueRef.current = [];
        speechIndexRef.current = 0;
        audioEngineRef.current?.stopAll();
        isPlayingIntroRef.current = false;
        syncPlaybackStatus("idle", {
          phase: "completed",
          activeSectionId: null,
          activeSectionLabel: null,
          sectionIndex: -1,
          isPlayingIntro: false,
        });
        finishActiveAudioEntry("completed");
        return;
      }

      const { utterance, sectionIndex } = item;
      const sec = entry.script.sections[sectionIndex];
      utterance.volume = Math.max(0, Math.min(1, volumeRef.current / 100));
      setPlaybackState((prev) => ({
        ...prev,
        activeSectionId: sec?.id ?? null,
        sectionIndex,
      }));
      setAudioSession((prev) => ({
        ...prev,
        activeSectionId: sec?.id ?? null,
        activeSectionLabel: sec?.label ?? null,
        sectionIndex,
      }));

      utterance.onstart = () => {
        if (audioSessionIdRef.current !== sessionId) return;
        isPlayingIntroRef.current = false;
        syncPlaybackStatus("playing", {
          phase: "playing",
          isPlayingIntro: false,
          activeSectionId: sec?.id ?? null,
          activeSectionLabel: sec?.label ?? null,
          sectionIndex,
        });
        if (audioEngineRef.current?.isSupported()) {
          void audioEngineRef.current.startAmbience().catch((error) => {
            const detail = error instanceof Error ? error.message : String(error);
            console.warn("[RailKural Audio] Ambience failed to start:", detail);
          });
        }
      };

      utterance.onend = () => {
        if (audioSessionIdRef.current !== sessionId) return;
        speechIndexRef.current += 1;
        speakNextBrowser(entry, sessionId);
      };

      utterance.onerror = (event) => {
        const errorCode = event?.error || "unknown-error";
        utterance.onstart = null;
        utterance.onend = null;
        utterance.onerror = null;
        if (audioSessionIdRef.current !== sessionId) return;

        const isCancelled = errorCode === "canceled" || errorCode === "interrupted";
        const message = isCancelled
          ? "Playback cancelled."
          : `Speech synthesis error: ${errorCode}`;
        if (!isCancelled) {
          toast.error(message);
        }
        audioEngineRef.current?.stopAll();
        getSpeechSynthesis()?.cancel();
        speechQueueRef.current = [];
        speechIndexRef.current = 0;
        isPlayingIntroRef.current = false;
        syncPlaybackStatus("idle", {
          phase: isCancelled ? "cancelled" : "failed",
          activeSectionId: null,
          activeSectionLabel: null,
          sectionIndex: -1,
          isPlayingIntro: false,
          ...(isCancelled ? {} : { speechError: message }),
        });
        finishActiveAudioEntry(
          isCancelled ? "cancelled" : "failed",
          isCancelled ? undefined : message,
        );
      };

      const synthesis = getSpeechSynthesis();
      if (!synthesis) {
        if (audioSessionIdRef.current !== sessionId) return;
        const msg = "Browser speech synthesis is not available.";
        audioEngineRef.current?.stopAll();
        isPlayingIntroRef.current = false;
        syncPlaybackStatus("idle", {
          phase: "failed",
          activeSectionId: null,
          activeSectionLabel: null,
          sectionIndex: -1,
          isPlayingIntro: false,
          speechError: msg,
        });
        finishActiveAudioEntry("failed", msg);
        return;
      }

      try {
        synthesis.speak(utterance);
      } catch (error) {
        if (audioSessionIdRef.current !== sessionId) return;
        const detail = error instanceof Error ? error.message : String(error);
        const message = `Speech synthesis error: ${detail}`;
        toast.error(message);
        audioEngineRef.current?.stopAll();
        speechQueueRef.current = [];
        speechIndexRef.current = 0;
        isPlayingIntroRef.current = false;
        syncPlaybackStatus("idle", {
          phase: "failed",
          activeSectionId: null,
          activeSectionLabel: null,
          sectionIndex: -1,
          isPlayingIntro: false,
          speechError: message,
        });
        finishActiveAudioEntry("failed", message);
      }
    },
    [finishActiveAudioEntry, setPlaybackState, syncPlaybackStatus],
  );

  const startBrowserFallback = useCallback(
    async (
      entry: HistoryEntry,
      sessionId: number,
      signal: AbortSignal,
      startIndex: number,
      fallbackReason: string | null,
    ) => {
      engineModeRef.current = "browser-fallback";
      setAudioSession((prev) => ({
        ...prev,
        engineMode: "browser-fallback",
        engineDetail: fallbackReason ? `Browser speech fallback` : "Browser speech fallback",
      }));

      const synthesis = getSpeechSynthesis();
      if (!synthesis || typeof SpeechSynthesisUtterance === "undefined") {
        if (audioSessionIdRef.current !== sessionId) return;
        const message =
          fallbackReason ??
          "Speech synthesis is unavailable in this browser right now. Please try again later or open the app in a supported browser.";
        audioEngineRef.current?.stopAll();
        toast.error(message);
        isPlayingIntroRef.current = false;
        syncPlaybackStatus("idle", {
          phase: "failed",
          activeSectionId: null,
          activeSectionLabel: null,
          sectionIndex: -1,
          isPlayingIntro: false,
          speechError: message,
        });
        finishActiveAudioEntry("failed", message);
        return;
      }

      synthesis.cancel();

      const availableVoices = await refreshBrowserVoices(synthesis);
      if (audioSessionIdRef.current !== sessionId || signal.aborted) return;
      setBrowserVoices(availableVoices);

      const nextQueue: QueuedUtterance[] = [];
      let missingTamilVoice = false;

      for (let i = startIndex; i < entry.script.sections.length; i++) {
        const section = entry.script.sections[i];
        if (!section) continue;
        const lang = languageTag(section.id);
        const voice = chooseVoice(availableVoices, lang, "female");

        if (section.id === "ta" && !voice) {
          missingTamilVoice = true;
          continue;
        }

        const spokenText = prepareSpeechTextForTts(section.text, lang) || section.text;
        const utterance = new SpeechSynthesisUtterance(spokenText);
        utterance.lang = lang;
        utterance.rate = 0.88;
        utterance.pitch = 1;
        utterance.volume = Math.max(0, Math.min(1, volumeRef.current / 100));
        if (voice) utterance.voice = voice;
        nextQueue.push({ utterance, sectionIndex: i });
      }

      if (missingTamilVoice) {
        setAudioSession((prev) => ({
          ...prev,
          speechError: TAMIL_UNAVAILABLE_MESSAGE,
        }));
        toast.error(TAMIL_UNAVAILABLE_MESSAGE);
      }

      if (nextQueue.length === 0) {
        audioEngineRef.current?.stopAll();
        speechQueueRef.current = [];
        speechIndexRef.current = 0;
        isPlayingIntroRef.current = false;
        const failMsg = missingTamilVoice
          ? TAMIL_UNAVAILABLE_MESSAGE
          : "No announcement language is selected. Select at least one language and generate again.";
        if (!missingTamilVoice) {
          toast.error(failMsg);
        }
        syncPlaybackStatus("idle", {
          phase: "failed",
          activeSectionId: null,
          activeSectionLabel: null,
          sectionIndex: -1,
          isPlayingIntro: false,
          speechError: failMsg,
        });
        finishActiveAudioEntry("failed", failMsg);
        return;
      }

      speechQueueRef.current = nextQueue;
      speechIndexRef.current = 0;
      speakNextBrowser(entry, sessionId);
    },
    [finishActiveAudioEntry, speakNextBrowser, syncPlaybackStatus],
  );

  const playAudio = useCallback(async () => {
    if (
      playbackStateRef.current.status === "starting" ||
      playbackStateRef.current.status === "playing"
    ) {
      return;
    }
    const entry = generatedRef.current;
    if (!entry || isStaleRef.current) {
      toast.error("Generate a fresh announcement before playing it.");
      return;
    }
    if (entry.script.sections.length === 0) {
      toast.error(
        "No announcement language is selected. Select at least one language and generate again.",
      );
      return;
    }

    cancelPlayback(true, { silent: true });
    const sessionId = ++audioSessionIdRef.current;
    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    const engine = getAudioEngine();
    engine.setVolume(volumeRef.current / 100);
    activeAudioEntryIdRef.current = entry.id;
    isPlayingIntroRef.current = false;

    syncPlaybackStatus(
      "starting",
      {
        phase: "loading",
        entryId: entry.id,
        entry,
        queueItemId: activeQueueItemIdRef.current,
        activeSectionId: null,
        activeSectionLabel: null,
        sectionIndex: -1,
        totalSections: entry.script.sections.length,
        isPlayingIntro: false,
        engineDetail: null,
        speechError: null,
      },
      true,
    );

    let webAudioReady = false;
    let webAudioFallbackReason: string | null = null;

    if (!engine.isSupported()) {
      webAudioFallbackReason = "Web Audio unavailable";
    } else {
      try {
        await engine.ensureRunning();
        if (audioSessionIdRef.current !== sessionId || abortController.signal.aborted) {
          return;
        }
        await engine.startAmbience();
        if (audioSessionIdRef.current !== sessionId || abortController.signal.aborted) {
          return;
        }
        webAudioReady = true;
      } catch (error) {
        if (audioSessionIdRef.current !== sessionId || abortController.signal.aborted) {
          return;
        }
        webAudioFallbackReason = error instanceof Error ? error.message : String(error);
        console.warn(
          "[RailKural Audio] AudioContext resume failed on Play:",
          webAudioFallbackReason,
        );
      }
    }

    type PreparedSection =
      | {
          ok: true;
          audioBuffer: AudioBuffer;
          speaker: string;
          providerModel: TtsProviderModelId;
          engineMode: "sarvam" | "offline-neural" | "offline-basic";
          languageCode: string;
          cacheStatus: "hit" | "miss";
        }
      | {
          ok: false;
          kind: "speaker-error" | "offline-miss" | "fallback";
          message: string;
          isUnconfigured?: boolean;
          aborted?: boolean;
        };

    const preparedCache = new Map<number, Promise<PreparedSection>>();

    const prepareSection = async (sectionIndex: number): Promise<PreparedSection> => {
      const section = entry.script.sections[sectionIndex];
      if (!section || audioSessionIdRef.current !== sessionId || abortController.signal.aborted) {
        return { ok: false, kind: "fallback", message: "Playback aborted", aborted: true };
      }

      try {
        const sarvamResult = await fetchSarvamSpeech({
          text: section.text,
          languageCode: languageTag(section.id),
          voice: "female",
          model: "bulbul:v3",
          speaker: "simran",
          signal: abortController.signal,
        });

        if (audioSessionIdRef.current !== sessionId || abortController.signal.aborted) {
          return { ok: false, kind: "fallback", message: "Playback aborted", aborted: true };
        }
        if (sarvamResult.cacheKey) {
          retainSessionCacheKey(sarvamResult.cacheKey);
        }

        const audioBuffer = await engine.decodeAudio(sarvamResult.audioData);
        if (audioSessionIdRef.current !== sessionId || abortController.signal.aborted) {
          return { ok: false, kind: "fallback", message: "Playback aborted", aborted: true };
        }

        const providerModel: SarvamModelId =
          sarvamResult.provider === "bulbul:v3" ? "bulbul:v3" : "bulbul:v4-flash";

        return {
          ok: true,
          audioBuffer,
          speaker: sarvamResult.speaker,
          providerModel,
          engineMode: "sarvam",
          languageCode: languageTag(section.id),
          cacheStatus: sarvamResult.cacheStatus,
        };
      } catch (error) {
        if (isAbortError(error) || audioSessionIdRef.current !== sessionId) {
          return { ok: false, kind: "fallback", message: "Playback aborted", aborted: true };
        }
        const sarvamReason =
          error instanceof SarvamClientError
            ? error.message
            : error instanceof Error
              ? error.message
              : "Sarvam TTS unavailable";

        try {
          const localResult = await fetchOfflineNeuralSpeech({
            text: section.text,
            languageCode: languageTag(section.id),
            signal: abortController.signal,
            onProgress: (progress) => {
              if (audioSessionIdRef.current !== sessionId) return;
              const percent =
                typeof progress.percent === "number"
                  ? ` · ${Math.round(progress.percent)}%`
                  : "";
              setAudioSession((prev) => ({
                ...prev,
                engineDetail: `Preparing offline neural voice${percent}`,
              }));
            },
          });
          if (audioSessionIdRef.current !== sessionId || abortController.signal.aborted) {
            return { ok: false, kind: "fallback", message: "Playback aborted", aborted: true };
          }
          if (localResult.cacheKey) retainSessionCacheKey(localResult.cacheKey);
          const audioBuffer = await engine.decodeAudio(localResult.audioData);
          if (audioSessionIdRef.current !== sessionId || abortController.signal.aborted) {
            return { ok: false, kind: "fallback", message: "Playback aborted", aborted: true };
          }
          return {
            ok: true,
            audioBuffer,
            speaker: localResult.speaker,
            providerModel: localResult.provider,
            engineMode:
              localResult.provider === "ninada:onnx" ? "offline-neural" : "offline-basic",
            languageCode: languageTag(section.id),
            cacheStatus: localResult.cacheStatus,
          };
        } catch (localError) {
          if (isAbortError(localError) || audioSessionIdRef.current !== sessionId) {
            return { ok: false, kind: "fallback", message: "Playback aborted", aborted: true };
          }
          const localReason =
            localError instanceof Error ? localError.message : "Local voice unavailable";
          return {
            ok: false,
            kind: "fallback",
            message: `${sarvamReason} Local voice fallback: ${localReason}`,
            isUnconfigured:
              error instanceof SarvamClientError &&
              (error.code === "SARVAM_UNCONFIGURED" || error.code === "SARVAM_QUOTA_EXCEEDED"),
          };
        }
      }
    };

    const getPreparedSection = (sectionIndex: number): Promise<PreparedSection> => {
      let cached = preparedCache.get(sectionIndex);
      if (!cached) {
        cached = prepareSection(sectionIndex);
        preparedCache.set(sectionIndex, cached);
      }
      return cached;
    };

    // Start TRAN.mp3 intro and simultaneously preload + decode the first announcement section (Tamil)
    if (introEnabledRef.current) {
      const introPromise = engine.playIntroSound(INTRO_SOUND_PATH, {
        signal: abortController.signal,
        onStart: () => {
          if (audioSessionIdRef.current === sessionId) {
            isPlayingIntroRef.current = true;
            syncPlaybackStatus("playing", {
              phase: "intro-playing",
              isPlayingIntro: true,
              activeSectionId: null,
              activeSectionLabel: null,
              sectionIndex: -1,
            });
          }
        },
      });

      if (webAudioReady && entry.script.sections.length > 0) {
        void getPreparedSection(0);
      }

      try {
        await introPromise;
      } catch (error) {
        if (isAbortError(error) || audioSessionIdRef.current !== sessionId) {
          return;
        }
      } finally {
        if (audioSessionIdRef.current === sessionId) {
          isPlayingIntroRef.current = false;
          setAudioSession((prev) => ({
            ...prev,
            isPlayingIntro: false,
          }));
        }
      }
      if (audioSessionIdRef.current !== sessionId || abortController.signal.aborted) {
        return;
      }
    }

    if (!webAudioReady) {
      await startBrowserFallback(
        entry,
        sessionId,
        abortController.signal,
        0,
        webAudioFallbackReason,
      );
      return;
    }

    for (let sectionIndex = 0; sectionIndex < entry.script.sections.length; sectionIndex++) {
      if (audioSessionIdRef.current !== sessionId || abortController.signal.aborted) {
        return;
      }

      const prepared = await getPreparedSection(sectionIndex);
      if (audioSessionIdRef.current !== sessionId || abortController.signal.aborted) {
        return;
      }

      if (!prepared.ok) {
        if (prepared.aborted) {
          return;
        }
        if (prepared.kind === "speaker-error") {
          toast.error(prepared.message);
          engine.stopAll();
          isPlayingIntroRef.current = false;
          syncPlaybackStatus("idle", {
            phase: "failed",
            activeSectionId: null,
            activeSectionLabel: null,
            sectionIndex: -1,
            isPlayingIntro: false,
            speechError: prepared.message,
          });
          finishActiveAudioEntry("failed", prepared.message);
          return;
        }
        if (!prepared.isUnconfigured) {
          toast.error(prepared.message);
        }
        setAudioSession((prev) => ({
          ...prev,
          activeProvider: null,
          ...(prepared.isUnconfigured ? {} : { speechError: prepared.message }),
        }));
        await startBrowserFallback(
          entry,
          sessionId,
          abortController.signal,
          sectionIndex,
          prepared.message,
        );
        return;
      }

      try {
        const sec = entry.script.sections[sectionIndex];
        engineModeRef.current = prepared.engineMode;
        const engineLabel =
          prepared.engineMode === "sarvam"
            ? paEffectsEnabledRef.current
              ? "Classic Railway PA"
              : "Clean Studio Audio"
            : prepared.engineMode === "offline-neural"
              ? "Offline neural voice"
              : "Offline basic voice";
        const cacheTag = prepared.cacheStatus === "hit" ? " · Cached offline" : "";
        const nextEngineDetail = `${engineLabel}${cacheTag}`;

        isPlayingIntroRef.current = false;
        syncPlaybackStatus("playing", {
          phase: "playing",
          isPlayingIntro: false,
          engineMode: prepared.engineMode,
          activeProvider: prepared.providerModel,
          engineDetail: nextEngineDetail,
          activeSectionId: sec?.id ?? null,
          activeSectionLabel: sec?.label ?? null,
          sectionIndex,
        });

        await engine.playVoiceBuffer(prepared.audioBuffer, {
          signal: abortController.signal,
          onStart: () => {
            if (audioSessionIdRef.current === sessionId) {
              syncPlaybackStatus("playing", {
                phase: "playing",
                isPlayingIntro: false,
                activeSectionId: sec?.id ?? null,
                activeSectionLabel: sec?.label ?? null,
                sectionIndex,
              });
            }
          },
        });
      } catch (error) {
        if (isAbortError(error) || audioSessionIdRef.current !== sessionId) {
          return;
        }
        const reason = error instanceof Error ? error.message : "Audio playback error";
        toast.error(reason);
        setAudioSession((prev) => ({
          ...prev,
          activeProvider: null,
          speechError: reason,
        }));
        await startBrowserFallback(entry, sessionId, abortController.signal, sectionIndex, reason);
        return;
      }
    }

    if (audioSessionIdRef.current === sessionId) {
      engine.stopAll();
      isPlayingIntroRef.current = false;
      syncPlaybackStatus("idle", {
        phase: "completed",
        activeSectionId: null,
        activeSectionLabel: null,
        sectionIndex: -1,
        isPlayingIntro: false,
      });
      finishActiveAudioEntry("completed");
    }
  }, [
    cancelPlayback,
    finishActiveAudioEntry,
    getAudioEngine,
    retainSessionCacheKey,
    startBrowserFallback,
    syncPlaybackStatus,
  ]);

  playAudioRef.current = playAudio;

  const pauseAudio = useCallback(() => {
    if (playbackStateRef.current.status !== "playing") return;
    void audioEngineRef.current?.pause().catch((error) => {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn("[RailKural Audio] AudioContext pause failed:", detail);
      setAudioSession((prev) => ({
        ...prev,
        speechError: `Audio pause error: ${detail}`,
      }));
    });
    if (engineModeRef.current === "browser-fallback") {
      getSpeechSynthesis()?.pause();
    }
    syncPlaybackStatus("paused", { phase: "paused" });
  }, [syncPlaybackStatus]);

  pauseAudioRef.current = pauseAudio;

  const resumeAudio = useCallback(() => {
    if (playbackStateRef.current.status !== "paused") return;
    void audioEngineRef.current?.resume().catch((error) => {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn("[RailKural Audio] AudioContext resume failed:", detail);
      setAudioSession((prev) => ({
        ...prev,
        speechError: `Audio resume error: ${detail}`,
      }));
    });
    if (engineModeRef.current === "browser-fallback") {
      getSpeechSynthesis()?.resume();
    }
    syncPlaybackStatus("playing", {
      phase: isPlayingIntroRef.current ? "intro-playing" : "playing",
    });
  }, [syncPlaybackStatus]);

  resumeAudioRef.current = resumeAudio;

  const stopAudio = useCallback(() => {
    cancelPlayback(true, { markCancelled: true });
  }, [cancelPlayback]);

  const dismissAudioSession = useCallback(() => {
    if (playbackStateRef.current.status !== "idle") return;
    setAudioSession((prev) => ({
      ...prev,
      phase: "idle",
      speechError: null,
    }));
  }, []);

  const refreshBrowserSpeechVoices = useCallback(() => {
    const synthesis = getSpeechSynthesis();
    if (!synthesis) return;
    setBrowserVoices(synthesis.getVoices());
  }, []);

  // Wire persistent application-level playback controller on mount (route-independent).
  if (externalPlaybackControllerRef.current === null && playbackControllerRef.current === null) {
    playbackControllerRef.current = {
      pause: () => pauseAudioRef.current(),
      resume: () => resumeAudioRef.current(),
      stop: (options) => cancelPlaybackRef.current(true, options),
    };
  }

  // Single browser voices listener, safe unload stop, and full resource cleanup ONLY on app unmount.
  useEffect(() => {
    const synthesis = getSpeechSynthesis();
    const loadVoices = () => {
      if (synthesis) {
        setBrowserVoices(synthesis.getVoices());
      }
    };
    if (synthesis) {
      loadVoices();
      synthesis.addEventListener("voiceschanged", loadVoices);
    }

    const handlePageHide = () => {
      audioEngineRef.current?.stopAll();
      getSpeechSynthesis()?.cancel();
      if (
        activeQueueItemIdRef.current !== null ||
        queueRef.current.some((q) => q.status === "playing")
      ) {
        const safeQueue = applyHydrationOverdueCheck(queueRef.current, Date.now());
        queueRef.current = safeQueue;
        savePersistedQueue(safeQueue);
      }
    };

    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("beforeunload", handlePageHide);

    return () => {
      if (synthesis) {
        synthesis.removeEventListener("voiceschanged", loadVoices);
      }
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("beforeunload", handlePageHide);
      cancelPlaybackRef.current(true, { silent: true });
      audioEngineRef.current?.dispose();
      audioEngineRef.current = null;
      playbackControllerRef.current = null;
    };
  }, []);

  // Cancel active playback if script/voice selection changes in the console (never on route navigation).
  const languagesKey = form.languages.join(",");
  useEffect(() => {
    cancelPlaybackRef.current(true);
  }, [generated, isStale, languagesKey, form.voice]);

  // Execute pending play triggers directly inside RailKuralProvider regardless of active route.
  useEffect(() => {
    if (!pendingPlayRequest || !generated) return;
    if (isStale || pendingPlayRequest.entryId !== generated.id) {
      consumePlayRequest(pendingPlayRequest.token);
      return;
    }
    consumePlayRequest(pendingPlayRequest.token);
    void playAudioRef.current();
  }, [pendingPlayRequest, generated, isStale, consumePlayRequest]);

  const value = useMemo<RailKuralStore>(
    () => ({
      form,
      updateForm,
      replaceForm,
      selectTrain,
      resetFormToDefaults,
      errors: showErrors ? validateForm(form) : {},
      generated,
      isStale,
      generate,
      generateAndPlay,
      pendingPlayRequest,
      consumePlayRequest,
      history,
      openHistory,
      cloneHistory,
      deleteHistoryEntry,
      clearHistory,
      templates,
      saveTemplate,
      updateTemplate,
      duplicateTemplate,
      deleteTemplate,
      requests,
      addRequest,
      removeRequest,
      customTrains,
      saveCustomTrain,
      addCustomTrain,
      updateCustomTrain,
      deleteCustomTrain,
      favouriteTrains,
      toggleFavouriteTrain,
      recentTrains,
      recordRecentTrain,
      clearRecentTrains,
      volume,
      setVolume,
      introEnabled,
      setIntroEnabled,
      ambienceEnabled,
      ambienceLevel,
      paEffectsEnabled,
      auditionVoices,
      setAuditionVoice,
      simulationPreferences,
      defaultStation,
      preferences,
      updatePreferences,
      resetPreferences,
      playbackState,
      setPlaybackState,
      audioSession,
      browserVoices,
      refreshBrowserSpeechVoices,
      playAudio,
      pauseAudio,
      resumeAudio,
      stopAudio,
      dismissAudioSession,
      pendingSharedPreset,
      sharedPresetError,
      applySharedPreset,
      dismissSharedPreset,
      queue,
      activeQueueItemId,
      queueAutoAdvance,
      schedulerArmed,
      autoplayUnlocked,
      isPageVisible,
      schedulerBlockedReason,
      enqueueForm,
      enqueueTrain,
      enqueueWorkflowStages,
      updateQueueItem,
      duplicateQueueItem,
      removeQueueItem,
      reorderQueueItem,
      clearQueue,
      rescheduleQueueItem,
      cancelScheduledQueueItem,
      playQueue,
      playNextInQueue,
      playQueueItemNow,
      pauseQueuePlayback,
      resumeQueuePlayback,
      skipCurrentQueueItem,
      stopQueuePlayback,
      retryQueueItem,
      armScheduler,
      registerPlaybackController,
      hasPlaybackController,
      notifyPlaybackOutcome,
      pwaStatus,
      audioCacheStats,
      refreshAudioCacheStats,
      clearCachedTtsAudio,
      promptInstallPwa,
      dismissInstallPrompt,
      checkForAppUpdate,
      applyAppUpdate,
    }),
    [
      form,
      updateForm,
      replaceForm,
      selectTrain,
      resetFormToDefaults,
      showErrors,
      generated,
      isStale,
      generate,
      generateAndPlay,
      pendingPlayRequest,
      consumePlayRequest,
      history,
      openHistory,
      cloneHistory,
      deleteHistoryEntry,
      clearHistory,
      templates,
      saveTemplate,
      updateTemplate,
      duplicateTemplate,
      deleteTemplate,
      requests,
      addRequest,
      removeRequest,
      customTrains,
      saveCustomTrain,
      addCustomTrain,
      updateCustomTrain,
      deleteCustomTrain,
      favouriteTrains,
      toggleFavouriteTrain,
      recentTrains,
      recordRecentTrain,
      clearRecentTrains,
      volume,
      setVolume,
      introEnabled,
      setIntroEnabled,
      ambienceEnabled,
      ambienceLevel,
      paEffectsEnabled,
      auditionVoices,
      setAuditionVoice,
      simulationPreferences,
      defaultStation,
      preferences,
      updatePreferences,
      resetPreferences,
      playbackState,
      setPlaybackState,
      audioSession,
      browserVoices,
      refreshBrowserSpeechVoices,
      playAudio,
      pauseAudio,
      resumeAudio,
      stopAudio,
      dismissAudioSession,
      pendingSharedPreset,
      sharedPresetError,
      applySharedPreset,
      dismissSharedPreset,
      queue,
      activeQueueItemId,
      queueAutoAdvance,
      schedulerArmed,
      autoplayUnlocked,
      isPageVisible,
      schedulerBlockedReason,
      enqueueForm,
      enqueueTrain,
      enqueueWorkflowStages,
      updateQueueItem,
      duplicateQueueItem,
      removeQueueItem,
      reorderQueueItem,
      clearQueue,
      rescheduleQueueItem,
      cancelScheduledQueueItem,
      playQueue,
      playNextInQueue,
      playQueueItemNow,
      pauseQueuePlayback,
      resumeQueuePlayback,
      skipCurrentQueueItem,
      stopQueuePlayback,
      retryQueueItem,
      armScheduler,
      registerPlaybackController,
      hasPlaybackController,
      notifyPlaybackOutcome,
      pwaStatus,
      audioCacheStats,
      refreshAudioCacheStats,
      clearCachedTtsAudio,
      promptInstallPwa,
      dismissInstallPrompt,
      checkForAppUpdate,
      applyAppUpdate,
    ],
  );

  return <RailKuralContext.Provider value={value}>{children}</RailKuralContext.Provider>;
}

export function useOptionalRailKural(): RailKuralStore | null {
  return useContext(RailKuralContext);
}

export function useRailKural(): RailKuralStore {
  const store = useContext(RailKuralContext);
  if (!store) throw new Error("useRailKural must be used inside RailKuralProvider");
  return store;
}
