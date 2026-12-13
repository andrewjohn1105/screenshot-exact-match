import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";

import { generateAnnouncement, validateForm } from "./announcements";
import { DEFAULT_FORM, SAMPLE_TRAINS, applySampleTrain } from "./sample-data";
import type {
  AnnouncementForm,
  FormErrors,
  HistoryEntry,
  PlaybackSyncState,
  SavedTemplate,
  TrainRequest,
} from "./types";

// Phase 1 keeps everything in memory for the current visit. Later phases swap the
// history, templates and requests lists for a backend without changing this interface.

function demoTemplates(): SavedTemplate[] {
  const vaigai = SAMPLE_TRAINS.find((train) => train.number === "12635");
  const kanyakumari = SAMPLE_TRAINS.find((train) => train.number === "12633");
  const templates: SavedTemplate[] = [];
  if (vaigai)
    templates.push({
      id: "demo-vaigai-departing",
      name: "Vaigai Express departure",
      demo: true,
      form: { ...applySampleTrain(DEFAULT_FORM, vaigai), type: "departing" },
    });
  if (kanyakumari)
    templates.push({
      id: "demo-kanyakumari-late",
      name: "Kanyakumari Express delay",
      demo: true,
      form: { ...applySampleTrain(DEFAULT_FORM, kanyakumari), type: "late", delayMinutes: "45" },
    });
  return templates;
}

interface RailKuralStore {
  form: AnnouncementForm;
  updateForm: (patch: Partial<AnnouncementForm>) => void;
  replaceForm: (form: AnnouncementForm) => void;
  errors: FormErrors;
  generated: HistoryEntry | null;
  /** True when the details changed after the script on screen was generated. */
  isStale: boolean;
  /** Validates and writes the script. Returns false when the details are incomplete. */
  generate: (override?: AnnouncementForm) => boolean;
  history: HistoryEntry[];
  openHistory: (entry: HistoryEntry) => void;
  clearHistory: () => void;
  templates: SavedTemplate[];
  saveTemplate: (name: string) => void;
  deleteTemplate: (id: string) => void;
  requests: TrainRequest[];
  addRequest: (request: Pick<TrainRequest, "trainNumber" | "trainName" | "note">) => void;
  removeRequest: (id: string) => void;
  volume: number;
  setVolume: (volume: number) => void;
  playbackState: PlaybackSyncState;
  setPlaybackState: Dispatch<SetStateAction<PlaybackSyncState>>;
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
  const [volume, setVolume] = useState(80);
  const [playbackState, setPlaybackState] = useState<PlaybackSyncState>(INITIAL_PLAYBACK_STATE);

  const updateForm = useCallback((patch: Partial<AnnouncementForm>) => {
    setForm((current) => ({ ...current, ...patch }));
  }, []);

  const replaceForm = useCallback((next: AnnouncementForm) => {
    setForm(next);
    setShowErrors(false);
  }, []);

  const generate = useCallback(
    (override?: AnnouncementForm) => {
      const target = override ?? form;
      if (override) setForm(override);
      if (Object.keys(validateForm(target)).length > 0) {
        setShowErrors(true);
        return false;
      }
      const entry: HistoryEntry = {
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        form: target,
        script: generateAnnouncement(target),
      };
      setShowErrors(false);
      setGenerated(entry);
      setHistory((current) => [entry, ...current].slice(0, 50));
      return true;
    },
    [form],
  );

  const openHistory = useCallback((entry: HistoryEntry) => {
    setForm(entry.form);
    setGenerated(entry);
    setShowErrors(false);
  }, []);

  const saveTemplate = useCallback(
    (name: string) => {
      setTemplates((current) => [{ id: crypto.randomUUID(), name, demo: false, form }, ...current]);
    },
    [form],
  );

  const value = useMemo<RailKuralStore>(
    () => ({
      form,
      updateForm,
      replaceForm,
      errors: showErrors ? validateForm(form) : {},
      generated,
      isStale: generated !== null && JSON.stringify(generated.form) !== JSON.stringify(form),
      generate,
      history,
      openHistory,
      clearHistory: () => setHistory([]),
      templates,
      saveTemplate,
      deleteTemplate: (id) => setTemplates((current) => current.filter((item) => item.id !== id)),
      requests,
      addRequest: (request) =>
        setRequests((current) => [
          { ...request, id: crypto.randomUUID(), createdAt: Date.now() },
          ...current,
        ]),
      removeRequest: (id) => setRequests((current) => current.filter((item) => item.id !== id)),
      volume,
      setVolume,
      playbackState,
      setPlaybackState,
    }),
    [
      form,
      updateForm,
      replaceForm,
      showErrors,
      generated,
      generate,
      history,
      openHistory,
      templates,
      saveTemplate,
      requests,
      volume,
      playbackState,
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
