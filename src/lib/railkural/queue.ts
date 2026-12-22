import { getOrderedLanguages, normalizeTrainNumber, parseList, typeInfo } from "./announcements";
import type {
  AnnouncementForm,
  QueueItemStatus,
  QueueRepeatConfig,
  QueueWorkflowMeta,
  QueuedAnnouncement,
  WorkflowPresetId,
  WorkflowStageDraft,
} from "./types";

export const MAX_QUEUE_ITEMS = 100;
export const MAX_WORKFLOW_OFFSET_MINUTES = 1440;
export const REPEAT_PRESET_MINUTES = [5, 10, 15, 30] as const;
export const MIN_REPEAT_INTERVAL_MIN = 1;
export const MAX_REPEAT_INTERVAL_MIN = 240;
export const MIN_REPEAT_COUNT = 1;
export const MAX_REPEAT_COUNT = 50;
export const MISSED_SCHEDULE_GRACE_MS = 120_000;

export const DEFAULT_REPEAT_CONFIG: QueueRepeatConfig = {
  enabled: false,
  intervalMinutes: 5,
  maxCount: 3,
  completedCount: 0,
};

export interface WorkflowPresetDescriptor {
  id: WorkflowPresetId;
  label: string;
  description: string;
}

export const WORKFLOW_PRESETS: ReadonlyArray<WorkflowPresetDescriptor> = [
  {
    id: "arrival_cycle",
    label: "Arriving → On platform → Departing",
    description: "Three-stage station call sequence for an incoming service.",
  },
  {
    id: "delay_update",
    label: "Delayed → Updated delay",
    description: "Initial delay announcement followed by an escalated delay update.",
  },
  {
    id: "platform_change",
    label: "Platform change → Arrival",
    description: "Re-assigned platform notice followed by arrival confirmation at that platform.",
  },
];

export function createQueueItemId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `q-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function cloneForm(form: AnnouncementForm): AnnouncementForm {
  return {
    ...form,
    languages: [...form.languages],
  };
}

export function normalizeRepeatConfig(patch?: Partial<QueueRepeatConfig>): QueueRepeatConfig {
  const intervalRaw = patch?.intervalMinutes;
  const intervalMinutes =
    typeof intervalRaw === "number" && Number.isFinite(intervalRaw)
      ? Math.max(
          MIN_REPEAT_INTERVAL_MIN,
          Math.min(MAX_REPEAT_INTERVAL_MIN, Math.round(intervalRaw)),
        )
      : DEFAULT_REPEAT_CONFIG.intervalMinutes;

  const maxRaw = patch?.maxCount;
  const maxCount =
    typeof maxRaw === "number" && Number.isFinite(maxRaw)
      ? Math.max(MIN_REPEAT_COUNT, Math.min(MAX_REPEAT_COUNT, Math.round(maxRaw)))
      : DEFAULT_REPEAT_CONFIG.maxCount;

  const doneRaw = patch?.completedCount;
  const completedCount =
    typeof doneRaw === "number" && Number.isFinite(doneRaw)
      ? Math.max(0, Math.min(maxCount, Math.round(doneRaw)))
      : 0;

  return {
    enabled: Boolean(patch?.enabled),
    intervalMinutes,
    maxCount,
    completedCount,
  };
}

export function validateRepeatConfig(config: QueueRepeatConfig): string | null {
  if (!config.enabled) return null;
  if (
    !Number.isInteger(config.intervalMinutes) ||
    config.intervalMinutes < MIN_REPEAT_INTERVAL_MIN ||
    config.intervalMinutes > MAX_REPEAT_INTERVAL_MIN
  ) {
    return `Repeat interval must be between ${MIN_REPEAT_INTERVAL_MIN} and ${MAX_REPEAT_INTERVAL_MIN} minutes.`;
  }
  if (
    !Number.isInteger(config.maxCount) ||
    config.maxCount < MIN_REPEAT_COUNT ||
    config.maxCount > MAX_REPEAT_COUNT
  ) {
    return `Maximum repeat count must be between ${MIN_REPEAT_COUNT} and ${MAX_REPEAT_COUNT}.`;
  }
  return null;
}

export function parseLocalDateTimeInput(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }

  const date = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute
  ) {
    return null;
  }

  return date.getTime();
}

export function formatLocalDateTimeInput(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function validateScheduleInput(
  dateTimeValue: string,
  nowMs = Date.now(),
): { ok: true; timestamp: number } | { ok: false; error: string } {
  const trimmed = dateTimeValue.trim();
  if (!trimmed) {
    return { ok: false, error: "Choose both a date and a time to schedule playback." };
  }
  const timestamp = parseLocalDateTimeInput(trimmed);
  if (timestamp === null) {
    return { ok: false, error: "Enter a valid local date and time (YYYY-MM-DD HH:MM)." };
  }
  if (timestamp <= nowMs) {
    return {
      ok: false,
      error: "Selected date and time is in the past. Choose a future time or clear scheduling.",
    };
  }
  return { ok: true, timestamp };
}

export function formatScheduledDisplay(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "Invalid time";
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatCountdown(targetMs: number, nowMs = Date.now()): string {
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) return "Due now";

  const totalSec = Math.ceil(diffMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");

  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return `${days}d ${pad(remHours)}h ${pad(minutes)}m`;
  }
  if (hours > 0) {
    return `${hours}h ${pad(minutes)}m ${pad(seconds)}s`;
  }
  return `${pad(minutes)}m ${pad(seconds)}s`;
}

export function createQueuedAnnouncement(
  form: AnnouncementForm,
  options: {
    scheduledAt?: number | null;
    repeat?: Partial<QueueRepeatConfig>;
    workflow?: QueueWorkflowMeta;
    sourceLabel?: string;
    status?: QueueItemStatus;
    nowMs?: number;
  } = {},
): QueuedAnnouncement {
  const nowMs = options.nowMs ?? Date.now();
  const scheduledAt =
    typeof options.scheduledAt === "number" && Number.isFinite(options.scheduledAt)
      ? options.scheduledAt
      : null;

  return {
    id: createQueueItemId(),
    createdAt: nowMs,
    form: cloneForm(form),
    status: options.status ?? "pending",
    scheduledAt,
    repeat: normalizeRepeatConfig(options.repeat),
    ...(options.workflow ? { workflow: { ...options.workflow } } : {}),
    ...(options.sourceLabel ? { sourceLabel: options.sourceLabel } : {}),
  };
}

export function duplicateQueuedAnnouncement(
  item: QueuedAnnouncement,
  nowMs = Date.now(),
): QueuedAnnouncement {
  return {
    id: createQueueItemId(),
    createdAt: nowMs,
    form: cloneForm(item.form),
    status: "pending",
    scheduledAt: item.scheduledAt !== null && item.scheduledAt > nowMs ? item.scheduledAt : null,
    repeat: {
      ...item.repeat,
      completedCount: 0,
    },
    ...(item.workflow ? { workflow: { ...item.workflow } } : {}),
    ...(item.sourceLabel ? { sourceLabel: item.sourceLabel } : {}),
  };
}

export function moveQueueItem(
  items: readonly QueuedAnnouncement[],
  id: string,
  direction: "up" | "down",
): QueuedAnnouncement[] {
  const index = items.findIndex((item) => item.id === id);
  if (index === -1) return [...items];
  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= items.length) return [...items];

  const next = [...items];
  const [moved] = next.splice(index, 1);
  if (!moved) return [...items];
  next.splice(targetIndex, 0, moved);
  return next;
}

export function isQueueItemEligibleNow(item: QueuedAnnouncement, nowMs = Date.now()): boolean {
  if (item.status !== "pending") return false;
  if (item.scheduledAt === null) return true;
  return item.scheduledAt <= nowMs;
}

export function findNextEligibleQueueItem(
  items: readonly QueuedAnnouncement[],
  nowMs = Date.now(),
): QueuedAnnouncement | null {
  return items.find((item) => isQueueItemEligibleNow(item, nowMs)) ?? null;
}

export function findNextScheduledQueueItem(
  items: readonly QueuedAnnouncement[],
  nowMs = Date.now(),
): QueuedAnnouncement | null {
  let earliest: QueuedAnnouncement | null = null;
  for (const item of items) {
    if (item.status !== "pending" || item.scheduledAt === null || item.scheduledAt <= nowMs) {
      continue;
    }
    if (!earliest || item.scheduledAt < (earliest.scheduledAt ?? Infinity)) {
      earliest = item;
    }
  }
  return earliest;
}

export function applyHydrationOverdueCheck(
  items: readonly QueuedAnnouncement[],
  nowMs = Date.now(),
): QueuedAnnouncement[] {
  return items.map((item) => {
    if (item.status === "playing") {
      if (item.scheduledAt !== null && item.scheduledAt <= nowMs) {
        return {
          ...item,
          status: "overdue",
          statusNote: "Scheduled time passed before page reload — confirm to resume or reschedule.",
        };
      }
      return {
        ...item,
        status: "pending",
        statusNote: "Interrupted by page reload — ready to resume.",
      };
    }

    if (item.status === "pending" && item.scheduledAt !== null && item.scheduledAt <= nowMs) {
      return {
        ...item,
        status: "overdue",
        statusNote: "Scheduled time passed while page was closed or reloading.",
      };
    }

    return item;
  });
}

export function buildWorkflowStageDrafts(
  presetId: WorkflowPresetId,
  baseForm: AnnouncementForm,
): WorkflowStageDraft[] {
  const basePlatform = baseForm.platform ?? 1;
  const baseDelay =
    /^\d+$/.test(baseForm.delayMinutes.trim()) && Number(baseForm.delayMinutes) > 0
      ? Number(baseForm.delayMinutes)
      : 15;

  if (presetId === "arrival_cycle") {
    return [
      {
        id: createQueueItemId(),
        stageLabel: "Stage 1 · Train arriving",
        type: "arriving",
        platform: basePlatform,
        delayMinutes: baseForm.delayMinutes,
        coaches: baseForm.coaches,
        offsetMinutes: 0,
      },
      {
        id: createQueueItemId(),
        stageLabel: "Stage 2 · On platform",
        type: "on_platform",
        platform: basePlatform,
        delayMinutes: baseForm.delayMinutes,
        coaches: baseForm.coaches,
        offsetMinutes: 0,
      },
      {
        id: createQueueItemId(),
        stageLabel: "Stage 3 · Ready to depart",
        type: "departing",
        platform: basePlatform,
        delayMinutes: baseForm.delayMinutes,
        coaches: baseForm.coaches,
        offsetMinutes: 0,
      },
    ];
  }

  if (presetId === "delay_update") {
    const escalated = Math.min(1440, baseDelay + 15);
    return [
      {
        id: createQueueItemId(),
        stageLabel: "Stage 1 · Initial delay notice",
        type: "late",
        platform: basePlatform,
        delayMinutes: String(baseDelay),
        coaches: baseForm.coaches,
        offsetMinutes: 0,
      },
      {
        id: createQueueItemId(),
        stageLabel: "Stage 2 · Updated delay notice",
        type: "late",
        platform: basePlatform,
        delayMinutes: String(escalated),
        coaches: baseForm.coaches,
        offsetMinutes: 5,
      },
    ];
  }

  const nextPlatform = (basePlatform % 12) + 1;
  return [
    {
      id: createQueueItemId(),
      stageLabel: "Stage 1 · Updated platform notice",
      type: "arriving",
      platform: nextPlatform,
      delayMinutes: baseForm.delayMinutes,
      coaches: baseForm.coaches,
      offsetMinutes: 0,
    },
    {
      id: createQueueItemId(),
      stageLabel: "Stage 2 · Arrival confirmation on new platform",
      type: "on_platform",
      platform: nextPlatform,
      delayMinutes: baseForm.delayMinutes,
      coaches: baseForm.coaches,
      offsetMinutes: 2,
    },
  ];
}

export function validateWorkflowStages(stages: readonly WorkflowStageDraft[]): string | null {
  if (stages.length === 0) {
    return "Keep at least one stage before adding the workflow.";
  }

  let prevOffset = 0;
  for (let idx = 0; idx < stages.length; idx++) {
    const stage = stages[idx];
    if (!stage) continue;
    const stageNum = idx + 1;

    if (!Number.isFinite(stage.offsetMinutes) || !Number.isInteger(stage.offsetMinutes)) {
      return `Stage ${stageNum}: enter a whole-number delay offset in minutes (0 to ${MAX_WORKFLOW_OFFSET_MINUTES}).`;
    }
    if (stage.offsetMinutes < 0 || stage.offsetMinutes > MAX_WORKFLOW_OFFSET_MINUTES) {
      return `Stage ${stageNum}: offset must be between 0 and ${MAX_WORKFLOW_OFFSET_MINUTES} minutes.`;
    }
    if (idx > 0 && stage.offsetMinutes < prevOffset) {
      return `Stage ${stageNum} offset (${stage.offsetMinutes}m) cannot be earlier than Stage ${idx} (${prevOffset}m).`;
    }
    prevOffset = stage.offsetMinutes;

    if (typeInfo(stage.type).needsPlatform) {
      if (stage.platform === null || stage.platform < 1 || stage.platform > 12) {
        return `Stage ${stageNum}: choose a platform between 1 and 12.`;
      }
    }

    if (stage.type === "late") {
      const cleanDelay = stage.delayMinutes.trim();
      const delayNum = Number(cleanDelay);
      if (
        !/^\d+$/.test(cleanDelay) ||
        !Number.isInteger(delayNum) ||
        delayNum < 1 ||
        delayNum > MAX_WORKFLOW_OFFSET_MINUTES
      ) {
        return `Stage ${stageNum}: enter a delay between 1 and ${MAX_WORKFLOW_OFFSET_MINUTES} minutes.`;
      }
    }

    if (stage.type === "coach_position" && parseList(stage.coaches).length < 2) {
      return `Stage ${stageNum}: list at least two coaches separated by commas.`;
    }
  }

  return null;
}

export function buildQueueItemsFromWorkflow(
  workflowName: string,
  stages: readonly WorkflowStageDraft[],
  baseForm: AnnouncementForm,
  nowMs = Date.now(),
): QueuedAnnouncement[] {
  const workflowId = createQueueItemId();
  const stageCount = stages.length;
  const orderedLanguages = getOrderedLanguages(baseForm.languages);
  const normalizedBase: AnnouncementForm = {
    ...cloneForm(baseForm),
    trainNumber: normalizeTrainNumber(baseForm.trainNumber),
    languages: orderedLanguages.length > 0 ? orderedLanguages : [...baseForm.languages],
  };

  return stages.map((stage, stageIndex) => {
    const cleanOffset =
      Number.isFinite(stage.offsetMinutes) && Number.isInteger(stage.offsetMinutes)
        ? Math.max(0, Math.min(MAX_WORKFLOW_OFFSET_MINUTES, stage.offsetMinutes))
        : 0;
    const stageForm: AnnouncementForm = {
      ...cloneForm(normalizedBase),
      type: stage.type,
      platform: typeInfo(stage.type).needsPlatform
        ? (stage.platform ?? normalizedBase.platform ?? 1)
        : stage.platform,
      delayMinutes: stage.type === "late" ? stage.delayMinutes.trim() : normalizedBase.delayMinutes,
      coaches: stage.type === "coach_position" ? stage.coaches : normalizedBase.coaches,
    };

    return createQueuedAnnouncement(stageForm, {
      nowMs,
      scheduledAt: cleanOffset > 0 ? nowMs + cleanOffset * 60_000 : null,
      workflow: {
        workflowId,
        workflowName,
        stageLabel: stage.stageLabel.trim() || `Stage ${stageIndex + 1}`,
        stageIndex,
        stageCount,
      },
      sourceLabel: `Workflow: ${workflowName}`,
    });
  });
}
