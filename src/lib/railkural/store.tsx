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

import { generateAnnouncement, getOrderedLanguages, validateForm } from "./announcements";
import {
  clearAudioCache,
  DEFAULT_AUDIO_CACHE_MAX_MB,
  enforceAudioCacheBudget,
  getAudioCacheStats,
  MAX_AUDIO_CACHE_MAX_MB,
  MIN_AUDIO_CACHE_MAX_MB,
  setConfiguredAudioCacheMaxMb,
  subscribeAudioCacheChanges,
  type AudioCacheStats,
} from "./audio-cache";
import {
  applyServiceWorkerUpdate,
  checkForServiceWorkerUpdate,
  dismissPwaInstallBanner,
  getPwaSnapshot,
  initializePwaLifecycle,
  markUpdateDeferredForActivePlayback,
  promptPwaInstall,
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
} from "./queue";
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
  WorkflowStageDraft,
} from "./types";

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

const RailKuralContext = createContext<RailKuralStore | null>(null);

export function RailKuralProvider({ children }: { children: ReactNode }) {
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
  const startingQueueRef = useRef(false);

  const commitQueue = useCallback(
    (updater: (current: QueuedAnnouncement[]) => QueuedAnnouncement[]): QueuedAnnouncement[] => {
      dirtySlicesRef.current.add("queue");
      const base = hydratedRef.current
        ? queueRef.current
        : (loadPersistedQueue() ?? queueRef.current);
      const next = updater(base).slice(0, MAX_QUEUE_ITEMS);
      queueRef.current = next;
      setQueue(next);
      savePersistedQueue(next);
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
    setPlaybackStateRaw((prev) => {
      const next = typeof action === "function" ? action(prev) : action;
      playbackStateRef.current = next;
      return next;
    });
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
        prefsRef.current.auditionVoices = { ...savedPrefs.auditionVoices };
        setAuditionVoicesState({ ...savedPrefs.auditionVoices });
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
        prefsRef.current.formPreferences = {
          languages: [...nextFormPrefs.languages],
          voice: nextFormPrefs.voice,
          playAd: nextFormPrefs.playAd,
        };
      }

      if ((nextFormPrefs !== undefined && !dirty.has("formPreferences")) || nextStation) {
        setForm((current) => ({
          ...current,
          ...(nextFormPrefs !== undefined && !dirty.has("formPreferences")
            ? {
                languages: [...nextFormPrefs.languages],
                voice: nextFormPrefs.voice,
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
      auditionVoices: patch.auditionVoices
        ? { ...baseRaw.auditionVoices, ...patch.auditionVoices }
        : { ...baseRaw.auditionVoices },
      formPreferences: {
        languages:
          nextLanguages.length > 0 ? nextLanguages : [...baseRaw.formPreferences.languages],
        voice: patch.formPreferences?.voice ?? baseRaw.formPreferences.voice,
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
        voice: nextForm.voice,
        playAd: nextForm.playAd,
      };
      dirtySlicesRef.current.add("formPreferences");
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
        const next = { ...current, ...patch };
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
      setForm(next);
      setShowErrors(false);
      persistFormPreferencesFrom(next);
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
      voice: fp.voice,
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
        ? { ...override, languages: [...override.languages] }
        : { ...form, languages: [...form.languages] };
      if (override) {
        dirtySlicesRef.current.add("station");
        setForm(target);
        persistFormPreferencesFrom(target);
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
    [commitQueue, form, persistFormPreferencesFrom, setQueueAutoAdvanceMode],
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
        form: { ...sourceForm, languages: [...sourceForm.languages] },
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
        ? { ...patch.form, languages: [...patch.form.languages] }
        : existing.form;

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
      const nextRequest: TrainRequest = {
        ...request,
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
    const cleanNumber = train.number.trim();
    const cleanName = train.name.trim();
    const cleanOrigin = train.origin.trim();
    const cleanDestination = train.destination.trim();
    if (!/^\d{4,6}$/.test(cleanNumber) || !cleanName || !cleanOrigin || !cleanDestination) {
      return null;
    }
    const platformRaw = Number.isFinite(train.platform) ? Math.round(train.platform) : 1;
    return {
      number: cleanNumber,
      name: cleanName,
      origin: cleanOrigin,
      destination: cleanDestination,
      via: train.via.map((item) => item.trim()).filter(Boolean),
      departs: train.departs.trim() || "--:--",
      arrives: train.arrives.trim() || "--:--",
      platform: Math.max(1, Math.min(12, platformRaw)),
      coaches: train.coaches.map((item) => item.trim()).filter(Boolean),
    };
  };

  const addCustomTrain = useCallback((train: SampleTrain): CustomTrainMutationResult => {
    const normalized = normalizeCustomTrain(train);
    if (!normalized) {
      return {
        ok: false,
        error: "Enter a 4–6 digit number, train name, origin and destination.",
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

    dirtySlicesRef.current.add("customTrains");
    const next = mergeCustomTrains([normalized], base);
    customTrainsRef.current = next;
    setCustomTrains(next);
    const persistedOk = savePersistedCustomTrains(next);
    if (!persistedOk) {
      return {
        ok: false,
        error: "Browser storage is unavailable. Your records may not persist after this visit.",
      };
    }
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

      const normalized = normalizeCustomTrain(updated);
      if (!normalized) {
        return {
          ok: false,
          error: "Enter a 4–6 digit number, train name, origin and destination.",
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

      dirtySlicesRef.current.add("customTrains");
      const nextCustom = mergeCustomTrains(
        [normalized],
        baseCustom.filter((item) => item.number !== cleanOriginal),
      );
      customTrainsRef.current = nextCustom;
      setCustomTrains(nextCustom);
      const persistedOk = savePersistedCustomTrains(nextCustom);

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

    dirtySlicesRef.current.add("customTrains");
    const nextCustom = baseCustom.filter((item) => item.number !== clean);
    customTrainsRef.current = nextCustom;
    setCustomTrains(nextCustom);
    const persistedOk = savePersistedCustomTrains(nextCustom);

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

    return persistedOk;
  }, []);

  const toggleFavouriteTrain = useCallback((trainNumber: string) => {
    const clean = trainNumber.trim();
    if (!clean) return;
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
    const clean = trainNumber.trim();
    if (!/^\d{4,6}$/.test(clean)) return;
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

  const setAuditionVoice = useCallback(
    (lang: Language, speakerId: string) => {
      dirtySlicesRef.current.add("auditionVoices");
      setAuditionVoicesState((prev) => {
        if (prev[lang] === speakerId) return prev;
        const next = { ...prev, [lang]: speakerId };
        persistPreferencesPatch({ auditionVoices: next });
        return next;
      });
    },
    [persistPreferencesPatch],
  );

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
    };

    dirtySlicesRef.current.add("station");
    setForm(nextForm);
    setShowErrors(false);
    setGenerated(null);
    persistFormPreferencesFrom(nextForm);

    if (preset.auditionVoices) {
      dirtySlicesRef.current.add("auditionVoices");
      const mergedVoices: Record<Language, string> = {
        ...prefsRef.current.auditionVoices,
        ...preset.auditionVoices,
      };
      setAuditionVoicesState(mergedVoices);
      persistPreferencesPatch({ auditionVoices: mergedVoices });
    }

    setPendingSharedPreset(null);
    setSharedPresetError(null);
    clearPresetQueryParamFromUrl();
    return true;
  }, [pendingSharedPreset, persistFormPreferencesFrom, persistPreferencesPatch]);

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
        setAuditionVoicesState((prev) => ({ ...prev, ...patch.auditionVoices }));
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
        setForm((current) => {
          const ordered = patch.formPreferences?.languages
            ? getOrderedLanguages(patch.formPreferences.languages)
            : current.languages;
          return {
            ...current,
            languages: ordered.length > 0 ? ordered : current.languages,
            voice: patch.formPreferences?.voice ?? current.voice,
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
      formPreferences: {
        languages:
          getOrderedLanguages(form.languages).length > 0
            ? getOrderedLanguages(form.languages)
            : [...DEFAULT_FORM_PREFERENCES.languages],
        voice: form.voice,
        playAd: form.playAd,
      },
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
      form.languages,
      form.voice,
      form.playAd,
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
      const target = overrideForm ?? form;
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
      const nextForm = applySampleTrain(form, train);
      return enqueueForm(nextForm, {
        ...options,
        sourceLabel: options?.sourceLabel ?? `Train ${train.number}`,
      });
    },
    [enqueueForm, form],
  );

  const enqueueWorkflowStages = useCallback(
    (
      workflowName: string,
      stages: readonly WorkflowStageDraft[],
      overrideForm?: AnnouncementForm,
    ): WorkflowEnqueueResult => {
      if (stages.length === 0) {
        return { ok: false, error: "Keep at least one stage before adding the workflow." };
      }
      const target = overrideForm ?? form;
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
        ? { ...patch.form, languages: [...patch.form.languages] }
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

      const nextScheduledAt =
        patch.scheduledAt !== undefined ? patch.scheduledAt : existing.scheduledAt;
      if (
        nextScheduledAt !== null &&
        patch.scheduledAt !== undefined &&
        nextScheduledAt <= Date.now()
      ) {
        return {
          ok: false,
          error: "Scheduled time must be in the future in your local timezone.",
        };
      }

      const nextStatus: QueueItemStatus =
        patch.status !== undefined
          ? patch.status
          : existing.status === "overdue" &&
              nextScheduledAt !== null &&
              nextScheduledAt > Date.now()
            ? "pending"
            : existing.status;

      let updatedItem: QueuedAnnouncement | undefined;
      commitQueue((items) =>
        items.map((item) => {
          if (item.id !== id) return item;
          updatedItem = {
            ...item,
            form: nextForm,
            scheduledAt: nextScheduledAt,
            repeat: nextRepeat,
            status: nextStatus,
            ...(patch.statusNote !== undefined
              ? { statusNote: patch.statusNote }
              : nextStatus === "pending" && existing.status === "overdue"
                ? { statusNote: undefined }
                : {}),
            ...(patch.lastError !== undefined ? { lastError: patch.lastError } : {}),
          };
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
        forceRestart: options.forceRestart ?? false,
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
    playbackControllerRef.current = controller;
  }, []);

  const hasPlaybackController = useCallback(() => playbackControllerRef.current !== null, []);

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

  const value = useMemo<RailKuralStore>(
    () => ({
      form,
      updateForm,
      replaceForm,
      selectTrain,
      resetFormToDefaults,
      errors: showErrors ? validateForm(form) : {},
      generated,
      isStale: generated !== null && JSON.stringify(generated.form) !== JSON.stringify(form),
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
