import type { CameraAngleId, TrainMotionMode } from "@/components/railkural/scene/camera";
import { parseList } from "./announcements";
import { statusFor } from "./status";
import type { AnnouncementForm, AnnouncementType } from "./types";

export const LOCO_LENGTH = 6.4;
export const COACH_LENGTH = 6.2;
export const COACH_GAP = 0.35;
export const COACH_PITCH = COACH_LENGTH + COACH_GAP;
export const PLATFORM_STOP_LEAD_X = 28;
export const ARRIVAL_START_X = -96;
export const ARRIVAL_DURATION_SEC = 8.0;
export const DEFAULT_PLATFORM_WAIT_SEC = 5.0;
export const DEPART_DURATION_SEC = 10.5;
export const CLEAR_TRACK_GAP_SEC = 1.4;
export const WHEEL_RADIUS = 0.36;

export const DEFAULT_CAMERA_STEP_SEC = 5.5;
export const AUTO_CAMERA_SEQUENCE: readonly CameraAngleId[] = [
  "front_3q",
  "side_tracking",
  "passenger_pov",
  "birds_eye",
  "rear_departure",
];

export type TrainCyclePhase = "approaching" | "stopped" | "departing" | "exited" | "empty";

export interface TrainSimulationOptions {
  /** Configurable stationary dwell time at the platform before departure (seconds). */
  waitDurationSec?: number;
}

export interface TrainKinematicsSnapshot {
  trainPresent: boolean;
  motionMode: TrainMotionMode;
  phase: TrainCyclePhase;
  cycleIndex: number;
  cycleDurationSec: number;
  cycleTimeSec: number;
  leadX: number;
  speedMetersPerSec: number;
  headlightIntensity: number;
  tailLampPulse: number;
  coachScanTargetX: number;
  coachCodes: string[];
  rakeLength: number;
  progress: number;
}

export function resolveCoachCodes(rawCoaches: string, maxCoaches = 10): string[] {
  const parsed = parseList(rawCoaches);
  const codes = parsed.length > 0 ? parsed : ["SLR", "GS", "S1", "S2", "B1", "A1", "SLR"];
  return codes.slice(0, maxCoaches);
}

/**
 * Returns the starting offset (seconds) within a full arrival->wait->depart->exit cycle
 * so each announcement type opens on its natural visual moment while still looping continuously.
 */
export function initialPhaseOffsetForType(
  type: AnnouncementType,
  waitDurationSec = DEFAULT_PLATFORM_WAIT_SEC,
): number {
  const waitSec = Math.max(0.5, waitDurationSec);
  switch (type) {
    case "arriving":
      return 0;
    case "on_platform":
    case "coach_position":
      return ARRIVAL_DURATION_SEC;
    case "departing":
      return ARRIVAL_DURATION_SEC + Math.max(0, waitSec - 1.1);
    case "late":
    case "cancelled":
      return 0;
  }
}

/**
 * Computes the complete cycle duration and exit distance for a rake so the tail coach
 * clears completely past horizon fog before the next cycle wraps off-screen.
 */
export function computeTrainCycleTiming(
  rakeLength: number,
  waitDurationSec = DEFAULT_PLATFORM_WAIT_SEC,
): {
  arrivalSec: number;
  waitSec: number;
  departSec: number;
  gapSec: number;
  totalCycleSec: number;
  departEndX: number;
} {
  const waitSec = Math.max(0.5, waitDurationSec);
  const departEndX = Math.max(142, 88 + rakeLength);
  const totalCycleSec = ARRIVAL_DURATION_SEC + waitSec + DEPART_DURATION_SEC + CLEAR_TRACK_GAP_SEC;
  return {
    arrivalSec: ARRIVAL_DURATION_SEC,
    waitSec,
    departSec: DEPART_DURATION_SEC,
    gapSec: CLEAR_TRACK_GAP_SEC,
    totalCycleSec,
    departEndX,
  };
}

/**
 * Modulo-based continuous kinematic solver for the 3D locomotive + LHB rake.
 * Repeats indefinitely: approach -> brake/arrive -> platform wait -> accelerate/depart -> exit -> repeat.
 * Deterministic for any elapsedSeconds with zero visible teleportation at loop boundaries.
 */
export function evaluateTrainKinematics(
  form: AnnouncementForm,
  elapsedSeconds: number,
  options?: TrainSimulationOptions,
): TrainKinematicsSnapshot {
  const status = statusFor(form);
  const coachCodes = resolveCoachCodes(form.coaches);
  const rakeLength = LOCO_LENGTH + coachCodes.length * COACH_PITCH;
  const timing = computeTrainCycleTiming(rakeLength, options?.waitDurationSec);

  if (!status.trainPresent) {
    return {
      trainPresent: false,
      motionMode: "empty",
      phase: "empty",
      cycleIndex: 0,
      cycleDurationSec: timing.totalCycleSec,
      cycleTimeSec: 0,
      leadX: ARRIVAL_START_X,
      speedMetersPerSec: 0,
      headlightIntensity: 0,
      tailLampPulse: 0,
      coachScanTargetX: 0,
      coachCodes,
      rakeLength,
      progress: 0,
    };
  }

  const baseOffset = initialPhaseOffsetForType(form.type, timing.waitSec);
  const totalT = Math.max(0, elapsedSeconds) + baseOffset;
  const cycleIndex = Math.floor(totalT / timing.totalCycleSec);
  const cycleTimeSec = totalT % timing.totalCycleSec;

  // Phase 1: Train approaches & smoothly brakes into Platform 1
  if (cycleTimeSec < timing.arrivalSec) {
    const u = cycleTimeSec / timing.arrivalSec;
    const inv = 1 - u;
    const eased = 1 - inv * inv * inv; // cubic braking deceleration
    const leadX = ARRIVAL_START_X + (PLATFORM_STOP_LEAD_X - ARRIVAL_START_X) * eased;
    const dEasedDt = (3 * inv * inv) / timing.arrivalSec;
    const speedMetersPerSec = (PLATFORM_STOP_LEAD_X - ARRIVAL_START_X) * dEasedDt;
    const headlightIntensity = u < 0.94 ? 1 : 0.72;
    return {
      trainPresent: true,
      motionMode: "arriving",
      phase: "approaching",
      cycleIndex,
      cycleDurationSec: timing.totalCycleSec,
      cycleTimeSec,
      leadX,
      speedMetersPerSec,
      headlightIntensity,
      tailLampPulse: 0.55 + 0.45 * Math.sin(totalT * 4.5),
      coachScanTargetX: Math.max(-24, Math.min(20, leadX - LOCO_LENGTH * 0.6)),
      coachCodes,
      rakeLength,
      progress: u,
    };
  }

  // Phase 2: Train stationary at platform during configurable waiting duration
  const waitEnd = timing.arrivalSec + timing.waitSec;
  if (cycleTimeSec < waitEnd) {
    const waitT = cycleTimeSec - timing.arrivalSec;
    const u = waitT / timing.waitSec;
    const scanSpan = Math.min(rakeLength * 0.55, 26);
    const scanPhase = (Math.sin(waitT * 0.7 - Math.PI / 2) + 1) * 0.5;
    const coachScanTargetX = PLATFORM_STOP_LEAD_X - 4 - scanPhase * scanSpan;
    return {
      trainPresent: true,
      motionMode: form.type === "coach_position" ? "coach_scan" : "idle",
      phase: "stopped",
      cycleIndex,
      cycleDurationSec: timing.totalCycleSec,
      cycleTimeSec,
      leadX: PLATFORM_STOP_LEAD_X,
      speedMetersPerSec: 0,
      headlightIntensity: 0.58,
      tailLampPulse: 0.5 + 0.5 * Math.sin(totalT * 4.4),
      coachScanTargetX,
      coachCodes,
      rakeLength,
      progress: u,
    };
  }

  // Phase 3: Train accelerates out of platform until rear SLR clears horizon fog
  const departEnd = waitEnd + timing.departSec;
  if (cycleTimeSec < departEnd) {
    const moveT = cycleTimeSec - waitEnd;
    const u = moveT / timing.departSec;
    const eased = Math.pow(u, 2.05); // smooth traction acceleration
    const leadX = PLATFORM_STOP_LEAD_X + (timing.departEndX - PLATFORM_STOP_LEAD_X) * eased;
    const dEasedDt = (2.05 * Math.pow(u, 1.05)) / timing.departSec;
    const speedMetersPerSec = (timing.departEndX - PLATFORM_STOP_LEAD_X) * dEasedDt;
    return {
      trainPresent: true,
      motionMode: "departing",
      phase: "departing",
      cycleIndex,
      cycleDurationSec: timing.totalCycleSec,
      cycleTimeSec,
      leadX,
      speedMetersPerSec,
      headlightIntensity: 0.96,
      tailLampPulse: 0.45 + 0.55 * Math.abs(Math.sin(totalT * 5.2)),
      coachScanTargetX: Math.max(-24, Math.min(24, leadX - rakeLength * 0.72)),
      coachCodes,
      rakeLength,
      progress: u,
    };
  }

  // Phase 4: Brief clear-track headway off-screen in fog before next arrival wraps
  return {
    trainPresent: false,
    motionMode: "departing",
    phase: "exited",
    cycleIndex,
    cycleDurationSec: timing.totalCycleSec,
    cycleTimeSec,
    leadX: ARRIVAL_START_X,
    speedMetersPerSec: 0,
    headlightIntensity: 0,
    tailLampPulse: 0,
    coachScanTargetX: 0,
    coachCodes,
    rakeLength,
    progress: 1,
  };
}

export interface AutoCameraSequenceSnapshot {
  cameraId: CameraAngleId;
  stepIndex: number;
  cycleIndex: number;
  stepProgress: number;
}

/**
 * Modulo-based continuous camera cycle stepping through Front -> Side -> Platform -> Elevated -> Wide/Rear.
 */
export function evaluateAutoCameraSequence(
  cameraElapsedSeconds: number,
  initialCamera: CameraAngleId = "front_3q",
  stepDurationSec = DEFAULT_CAMERA_STEP_SEC,
): AutoCameraSequenceSnapshot {
  const stepSec = Math.max(1, stepDurationSec);
  const startIdx = Math.max(0, AUTO_CAMERA_SEQUENCE.indexOf(initialCamera));
  const totalSteps = AUTO_CAMERA_SEQUENCE.length;
  const elapsed = Math.max(0, cameraElapsedSeconds);
  const rawStep = Math.floor(elapsed / stepSec);
  const totalStep = startIdx + rawStep;
  const stepIndex = totalStep % totalSteps;
  const cycleIndex = Math.floor(rawStep / totalSteps);
  const stepProgress = (elapsed % stepSec) / stepSec;

  return {
    cameraId: AUTO_CAMERA_SEQUENCE[stepIndex]!,
    stepIndex,
    cycleIndex,
    stepProgress,
  };
}

export interface CameraPose3D {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
}

/**
 * Computes the 3D camera position, look-at target, and FOV for each of the 5 presets,
 * gently tracking the train during arrival/departure/coach-scan motion.
 */
export function resolveDynamicCameraPose(
  cameraId: CameraAngleId,
  kin: TrainKinematicsSnapshot,
  reducedMotion = false,
): CameraPose3D {
  const trainMidX = kin.trainPresent
    ? Math.max(-28, Math.min(26, kin.leadX - kin.rakeLength * 0.42))
    : 0;
  const tailX = kin.trainPresent ? kin.leadX - kin.rakeLength : -18;

  switch (cameraId) {
    case "front_3q": {
      const lookX =
        !reducedMotion && kin.trainPresent && kin.phase === "approaching"
          ? Math.max(-26, Math.min(10, kin.leadX - 2))
          : -6;
      return {
        position: [22.5, 3.85, -8.3],
        target: [lookX, 2.2, -0.8],
        fov: 44,
      };
    }
    case "side_tracking": {
      const scanX = !reducedMotion && kin.trainPresent ? kin.coachScanTargetX : trainMidX;
      return {
        position: [scanX * 0.55, 3.7, -18.2],
        target: [scanX * 0.72, 2.45, 1.4],
        fov: 42,
      };
    }
    case "birds_eye": {
      const lookX = !reducedMotion && kin.trainPresent ? trainMidX * 0.35 : 0;
      return {
        position: [-14, 17.8, -19.8],
        target: [lookX, 1.4, 0.6],
        fov: 46,
      };
    }
    case "rear_departure": {
      const baseTail = PLATFORM_STOP_LEAD_X - kin.rakeLength;
      const camX = Math.max(-42, Math.min(-16, baseTail - 6.5));
      const lookX =
        !reducedMotion && kin.trainPresent && kin.phase === "departing"
          ? Math.max(-36, Math.min(48, tailX + 2))
          : Math.max(-34, baseTail + 3);
      return {
        position: [camX, 3.35, 2.75],
        target: [lookX, 2.05, -2.35],
        fov: 44,
      };
    }
    case "passenger_pov": {
      const lookX =
        !reducedMotion && kin.trainPresent && kin.phase === "approaching"
          ? Math.max(-22, Math.min(-4.5, kin.leadX))
          : -9.0;
      return {
        position: [9.2, 2.55, 4.95],
        target: [lookX, 2.95, 3.65],
        fov: 48,
      };
    }
  }
}
