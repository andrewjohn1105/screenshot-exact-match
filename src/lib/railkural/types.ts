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
  /** Illustrative timings for the demo board, not real schedules. */
  departs: string;
  arrives: string;
  platform: number;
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
}

export interface TrainRequest {
  id: string;
  createdAt: number;
  trainNumber: string;
  trainName: string;
  note: string;
}

export type AudioSyncStatus = "idle" | "starting" | "playing" | "paused";

export interface PlaybackSyncState {
  status: AudioSyncStatus;
  activeSectionId: Language | "ad" | null;
  sectionIndex: number;
  sessionCounter: number;
}
