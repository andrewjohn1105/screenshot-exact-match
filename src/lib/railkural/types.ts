export type AnnouncementType =
  "on_platform" | "arriving" | "departing" | "late" | "cancelled" | "coach_position";

export type Language = "ta" | "en" | "hi";
export type Voice = "male" | "female";

export interface AnnouncementForm {
  trainNumber: string;
  trainName: string;
  type: AnnouncementType;
  platform: number | null;
  station: string;
  destination: string;
  /** Comma-separated intermediate stations. */
  via: string;
  languages: Language[];
  voice: Voice;
  playAd: boolean;
  /** Minutes late, used by the "Running Late" announcement. */
  delayMinutes: string;
  /** Comma-separated coach codes from the engine, used by "Coach Position". */
  coaches: string;
  /** Optional custom advertisement text when playAd is enabled. */
  customAdText?: string | undefined;
}

export type FormErrors = Partial<Record<keyof AnnouncementForm, string>>;

export interface ScriptSection {
  id: Language | "ad";
  label: string;
  text: string;
}

export interface GeneratedScript {
  sections: ScriptSection[];
  fullText: string;
}

export interface SampleTrain {
  number: string;
  name: string;
  origin: string;
  destination: string;
  via: string[];
  /** Illustrative timings for the demo board, or "--:--" when unspecified. */
  departs: string;
  arrives: string;
  /** Platform number (1–12), or null when unspecified. */
  platform: number | null;
  coaches: string[];
}

export interface HistoryEntry {
  id: string;
  createdAt: number;
  form: AnnouncementForm;
  script: GeneratedScript;
}

export interface SavedTemplate {
  id: string;
  name: string;
  demo: boolean;
  form: AnnouncementForm;
  category?: string | undefined;
  tags?: string[] | undefined;
  updatedAt?: number | undefined;
}

export interface PlayRequest {
  token: number;
  entryId: string;
}

export interface TrainRequest {
  id: string;
  createdAt: number;
  trainNumber: string;
  trainName: string;
  note: string;
}

export type AudioSyncStatus = "idle" | "starting" | "playing" | "paused";

export type AudioSessionPhase =
  | "idle"
  | "loading"
  | "intro-playing"
  | "playing"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled";

export type VoiceEngineMode =
  | "idle"
  | "sarvam"
  | "offline-neural"
  | "offline-basic"
  | "browser-fallback";

export interface PlaybackSyncState {
  status: AudioSyncStatus;
  activeSectionId: Language | "ad" | null;
  sectionIndex: number;
  sessionCounter: number;
}

export interface AudioSessionState {
  phase: AudioSessionPhase;
  status: AudioSyncStatus;
  entryId: string | null;
  entry: HistoryEntry | null;
  queueItemId: string | null;
  activeSectionId: Language | "ad" | null;
  activeSectionLabel: string | null;
  sectionIndex: number;
  totalSections: number;
  isPlayingIntro: boolean;
  engineMode: VoiceEngineMode;
  activeProvider:
    | "bulbul:v3"
    | "bulbul:v4-flash"
    | "ninada:onnx"
    | "ninada:klatt"
    | null;
  engineDetail: string | null;
  speechError: string | null;
  sessionCounter: number;
}

export interface FormPreferences {
  languages: Language[];
  voice: Voice;
  playAd: boolean;
}

export interface SimulationPreferences {
  platformWaitSec: number;
  autoCameraDefault: boolean;
  cameraStepSec: number;
  ledCycleSec: number;
}

export interface UserPreferences {
  volume: number;
  introEnabled: boolean;
  ambienceEnabled: boolean;
  ambienceLevel: number;
  paEffectsEnabled: boolean;
  auditionVoices: Record<Language, string>;
  formPreferences: FormPreferences;
  simulation: SimulationPreferences;
  defaultStation: string;
  audioCacheMaxMb?: number | undefined;
}

export interface SharedPresetPayload {
  form: AnnouncementForm;
  auditionVoices?: Partial<Record<Language, string>> | undefined;
}

export type QueueItemStatus =
  "pending" | "playing" | "completed" | "cancelled" | "failed" | "overdue";

export interface QueueRepeatConfig {
  enabled: boolean;
  intervalMinutes: number;
  maxCount: number;
  completedCount: number;
}

export interface QueueWorkflowMeta {
  workflowId: string;
  workflowName: string;
  stageLabel: string;
  stageIndex: number;
  stageCount: number;
}

export interface QueuedAnnouncement {
  id: string;
  createdAt: number;
  form: AnnouncementForm;
  status: QueueItemStatus;
  scheduledAt: number | null;
  repeat: QueueRepeatConfig;
  workflow?: QueueWorkflowMeta | undefined;
  lastError?: string | undefined;
  lastCompletedAt?: number | undefined;
  statusNote?: string | undefined;
  sourceLabel?: string | undefined;
}

export type WorkflowPresetId = "arrival_cycle" | "delay_update" | "platform_change";

export interface WorkflowStageDraft {
  id: string;
  stageLabel: string;
  type: AnnouncementType;
  platform: number | null;
  delayMinutes: string;
  coaches: string;
  offsetMinutes: number;
}
