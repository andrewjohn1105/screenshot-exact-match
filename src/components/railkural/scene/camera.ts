import type { AnnouncementType } from "@/lib/railkural/types";

export type CameraAngleId =
  "front_3q" | "side_tracking" | "birds_eye" | "rear_departure" | "passenger_pov";

export type TrainMotionMode = "arriving" | "departing" | "idle" | "coach_scan" | "empty";

export interface CameraAngleMeta {
  id: CameraAngleId;
  shortLabel: string;
  label: string;
  description: string;
}

export const CAMERA_ANGLES: readonly CameraAngleMeta[] = [
  {
    id: "front_3q",
    shortLabel: "Front 3/4",
    label: "Front three-quarter",
    description: "Trackside 2.5D corridor looking toward the oncoming locomotive.",
  },
  {
    id: "side_tracking",
    shortLabel: "Side Track",
    label: "Side tracking",
    description: "Parallel pan showing the full locomotive, coaches, and signage.",
  },
  {
    id: "birds_eye",
    shortLabel: "Bird's-Eye",
    label: "Elevated bird's-eye",
    description: "High foot-overbridge view across tracks, switches, and platform canopy.",
  },
  {
    id: "rear_departure",
    shortLabel: "Rear Depart",
    label: "Rear departure",
    description: "Platform-end view following the guard coach and red tail lamp.",
  },
  {
    id: "passenger_pov",
    shortLabel: "Passenger",
    label: "Passenger perspective",
    description: "Eye-level view from behind the yellow safety strip under the shelter.",
  },
];

export function cameraMeta(id: CameraAngleId): CameraAngleMeta {
  return CAMERA_ANGLES.find((item) => item.id === id) ?? CAMERA_ANGLES[0]!;
}

/** Maps each of the 6 announcement types to its primary cinematic camera angle. */
export function cameraForAnnouncement(type: AnnouncementType): CameraAngleId {
  switch (type) {
    case "arriving":
      return "front_3q";
    case "coach_position":
      return "side_tracking";
    case "late":
      return "birds_eye";
    case "departing":
      return "rear_departure";
    case "on_platform":
      return "passenger_pov";
    case "cancelled":
      return "front_3q";
  }
}

export function motionModeFor(type: AnnouncementType): TrainMotionMode {
  switch (type) {
    case "arriving":
      return "arriving";
    case "departing":
      return "departing";
    case "coach_position":
      return "coach_scan";
    case "on_platform":
      return "idle";
    case "late":
    case "cancelled":
      return "empty";
  }
}
