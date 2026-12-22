import type { AnnouncementForm } from "./types";

export type SignalTone = "go" | "caution" | "stop";

export interface TrainStatus {
  text: string;
  tone: SignalTone;
  /** False when the train is not at or near the platform. */
  trainPresent: boolean;
}

export function statusFor(form: AnnouncementForm): TrainStatus {
  switch (form.type) {
    case "on_platform":
      return { text: "ON PLATFORM", tone: "go", trainPresent: true };
    case "arriving":
      return { text: "ARRIVING", tone: "caution", trainPresent: true };
    case "departing":
      return { text: "DEPARTING", tone: "go", trainPresent: true };
    case "late":
      return {
        text: `LATE ${Number(form.delayMinutes) || 0} MIN`,
        tone: "stop",
        trainPresent: false,
      };
    case "cancelled":
      return { text: "CANCELLED", tone: "stop", trainPresent: false };
    case "coach_position":
      return { text: "COACH POSN", tone: "caution", trainPresent: true };
  }
}

export const TONE_TEXT: Record<SignalTone, string> = {
  go: "text-go",
  caution: "text-led",
  stop: "text-stop",
};
