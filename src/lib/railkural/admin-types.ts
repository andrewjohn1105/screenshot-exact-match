import { z } from "zod";

import type { SampleTrain } from "./types";

export const TRAIN_NUMBER_RE = /^\d{4,6}$/;
export const TIME_HHMM_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function isValidAdminTrainNumber(value: string): boolean {
  return TRAIN_NUMBER_RE.test(value.trim());
}

export function toDateTimeLocalInputValue(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return [
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`,
  ].join("");
}

export function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export const optionalSafeUrlSchema = z
  .string()
  .trim()
  .max(1000)
  .refine((val) => val === "" || isSafeHttpUrl(val), {
    message: "URL must start with https:// or http://.",
  })
  .transform((val) => (val === "" ? null : val));

function isValidCalendarDatePrefix(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[Tt ])/.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;

  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];

  return daysInMonth !== undefined && day <= daysInMonth;
}

export const optionalIsoDateSchema = z
  .string()
  .trim()
  .max(64)
  .refine(
    (val) => {
      if (val === "") return true;
      return isValidCalendarDatePrefix(val) && Number.isFinite(Date.parse(val));
    },
    { message: "Invalid date/time value." },
  )
  .transform((val) => (val === "" ? null : new Date(val).toISOString()));

export const trainStatusSchema = z.enum(["draft", "published"]);
export type TrainStatus = z.infer<typeof trainStatusSchema>;

export const displayModeSchema = z.enum(["3d", "2d"]);
export type StationDisplayMode = z.infer<typeof displayModeSchema>;

export const websiteStatusSchema = z.enum(["operational", "degraded", "maintenance"]);
export type WebsiteStatus = z.infer<typeof websiteStatusSchema>;

export const featureFlagsSchema = z.object({
  station3dEnabled: z.boolean(),
  station2dEnabled: z.boolean(),
  autoCameraEnabled: z.boolean(),
  ledBoardsEnabled: z.boolean(),
  platformAmbienceEnabled: z.boolean(),
  introChimeEnabled: z.boolean(),
  publicTrainFinderEnabled: z.boolean(),
  publicConsoleEnabled: z.boolean(),
  pwaOfflineEnabled: z.boolean(),
});
export type WebsiteFeatureFlags = z.infer<typeof featureFlagsSchema>;

export const DEFAULT_FEATURE_FLAGS: WebsiteFeatureFlags = {
  station3dEnabled: true,
  station2dEnabled: true,
  autoCameraEnabled: true,
  ledBoardsEnabled: true,
  platformAmbienceEnabled: true,
  introChimeEnabled: true,
  publicTrainFinderEnabled: true,
  publicConsoleEnabled: true,
  pwaOfflineEnabled: true,
};

export interface PublicWebsiteSettings {
  websiteName: string;
  websiteTagline: string;
  maintenanceMode: boolean;
  publicWebsiteNotice: string;
  defaultDisplayMode: StationDisplayMode;
  publicWebsiteStatus: WebsiteStatus;
  features: WebsiteFeatureFlags;
  updatedAt: string | null;
}

export const DEFAULT_PUBLIC_SETTINGS: PublicWebsiteSettings = {
  websiteName: "RailKural",
  websiteTagline: "The Voice of Every Station",
  maintenanceMode: false,
  publicWebsiteNotice: "",
  defaultDisplayMode: "3d",
  publicWebsiteStatus: "operational",
  features: { ...DEFAULT_FEATURE_FLAGS },
  updatedAt: null,
};

export interface WebsiteSettingsRecord extends PublicWebsiteSettings {
  updatedBy: string | null;
  version: number;
}

export const websiteSettingsUpdateSchema = z
  .object({
    websiteName: z.string().trim().min(1).max(80),
    websiteTagline: z.string().trim().min(1).max(160),
    maintenanceMode: z.boolean(),
    publicWebsiteNotice: z.string().trim().max(500),
    defaultDisplayMode: displayModeSchema,
    publicWebsiteStatus: websiteStatusSchema,
    features: featureFlagsSchema,
    expectedVersion: z.number().int().positive(),
  })
  .strict();
export type WebsiteSettingsUpdateInput = z.infer<typeof websiteSettingsUpdateSchema>;

export const trainInputSchema = z
  .object({
    number: z
      .string()
      .trim()
      .regex(TRAIN_NUMBER_RE, "Train number must be 4 to 6 digits (leading zeros allowed)."),
    name: z.string().trim().min(2, "Train name is required.").max(120),
    origin: z.string().trim().min(2, "Origin station is required.").max(100),
    destination: z.string().trim().min(2, "Destination station is required.").max(100),
    via: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
    departs: z
      .string()
      .trim()
      .max(10)
      .refine((v) => v === "" || v === "--:--" || TIME_HHMM_RE.test(v), {
        message: "Departure time must use HH:MM (24-hour) format.",
      })
      .transform((v) => (v === "" ? "--:--" : v)),
    arrives: z
      .string()
      .trim()
      .max(10)
      .refine((v) => v === "" || v === "--:--" || TIME_HHMM_RE.test(v), {
        message: "Arrival time must use HH:MM (24-hour) format.",
      })
      .transform((v) => (v === "" ? "--:--" : v)),
    platform: z.number().int().min(1).max(12).nullable(),
    coaches: z.array(z.string().trim().min(1).max(12)).max(32).default([]),
    status: trainStatusSchema.default("draft"),
  })
  .strict();
export type ManagedTrainInput = z.infer<typeof trainInputSchema>;

export const trainPatchSchema = trainInputSchema.partial().strict();
export type ManagedTrainPatch = z.infer<typeof trainPatchSchema>;

export interface ManagedTrainRecord extends SampleTrain {
  id: string;
  status: TrainStatus;
  createdAt: string;
  updatedAt: string;
}

export const adFormatSchema = z.enum(["scrolling", "floating", "banner"]);
export type AdFormat = z.infer<typeof adFormatSchema>;

export const adStatusSchema = z.enum(["draft", "scheduled", "active", "inactive"]);
export type AdStatus = z.infer<typeof adStatusSchema>;

export const adPlacementSchema = z.enum(["top", "bottom", "bottom-right", "bottom-left", "inline"]);
export type AdPlacement = z.infer<typeof adPlacementSchema>;

function addScheduleRangeIssue(
  startsAt: string | null | undefined,
  endsAt: string | null | undefined,
  ctx: z.RefinementCtx,
): void {
  if (startsAt && endsAt && Date.parse(startsAt) >= Date.parse(endsAt)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endsAt"],
      message: "End date/time must be after the start date/time.",
    });
  }
}

const adFieldsSchema = z
  .object({
    title: z.string().trim().min(2).max(120),
    format: adFormatSchema,
    status: adStatusSchema.default("draft"),
    contentText: z.string().trim().max(500).default(""),
    imageUrl: optionalSafeUrlSchema.default(null),
    clickUrl: optionalSafeUrlSchema.default(null),
    placement: adPlacementSchema.default("top"),
    scrollSpeed: z.number().int().min(10).max(200).default(60),
    dismissible: z.boolean().default(true),
    displayFrequency: z.enum(["once_per_session", "daily", "always"]).default("once_per_session"),
    displayDurationSec: z.number().int().min(3).max(120).default(10),
    priority: z.number().int().min(1).max(100).default(50),
    startsAt: optionalIsoDateSchema.default(null),
    endsAt: optionalIsoDateSchema.default(null),
    // Advertisements remain strictly disabled by default and never display publicly yet.
    enabled: z.boolean().default(false),
  })
  .strict();

export const adInputSchema = adFieldsSchema.superRefine((value, ctx) => {
  addScheduleRangeIssue(value.startsAt, value.endsAt, ctx);
});
export type AdvertisementInput = z.infer<typeof adInputSchema>;

export const adPatchSchema = adFieldsSchema
  .partial()
  .strict()
  .superRefine((value, ctx) => {
    addScheduleRangeIssue(value.startsAt, value.endsAt, ctx);
  });
export type AdvertisementPatch = z.infer<typeof adPatchSchema>;

export interface AdvertisementRecord {
  id: string;
  title: string;
  format: AdFormat;
  status: AdStatus;
  contentText: string;
  imageUrl: string | null;
  clickUrl: string | null;
  placement: AdPlacement;
  scrollSpeed: number;
  dismissible: boolean;
  displayFrequency: "once_per_session" | "daily" | "always";
  displayDurationSec: number;
  priority: number;
  startsAt: string | null;
  endsAt: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export const noticeTypeSchema = z.enum([
  "maintenance",
  "service_update",
  "new_feature",
  "important_alert",
  "temporary",
]);
export type NoticeType = z.infer<typeof noticeTypeSchema>;

const announcementFieldsSchema = z
  .object({
    title: z.string().trim().min(2).max(140),
    content: z.string().trim().min(2).max(1000),
    noticeType: noticeTypeSchema.default("service_update"),
    startsAt: optionalIsoDateSchema.default(null),
    endsAt: optionalIsoDateSchema.default(null),
    published: z.boolean().default(false),
    dismissible: z.boolean().default(true),
  })
  .strict();

export const announcementInputSchema = announcementFieldsSchema.superRefine((value, ctx) => {
  addScheduleRangeIssue(value.startsAt, value.endsAt, ctx);
});
export type WebsiteAnnouncementInput = z.infer<typeof announcementInputSchema>;

export const announcementPatchSchema = announcementFieldsSchema
  .partial()
  .strict()
  .superRefine((value, ctx) => {
    addScheduleRangeIssue(value.startsAt, value.endsAt, ctx);
  });
export type WebsiteAnnouncementPatch = z.infer<typeof announcementPatchSchema>;

export interface WebsiteAnnouncementPublic {
  id: string;
  title: string;
  content: string;
  noticeType: NoticeType;
  startsAt: string | null;
  endsAt: string | null;
  dismissible: boolean;
}

export interface WebsiteAnnouncementRecord extends WebsiteAnnouncementPublic {
  published: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminActivityLogRecord {
  id: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  summary: string;
  createdAt: string;
}

export interface AdminOverviewResponse {
  databaseConfigured: boolean;
  stats: {
    totalTrains: number;
    publishedTrains: number;
    draftTrains: number;
    activeFeatures: number;
    disabledFeatures: number;
    activeAnnouncements: number;
    totalAnnouncements: number;
    totalAds: number;
    enabledAds: number;
    draftAds: number;
    scheduledAds: number;
    activeAds: number;
    inactiveAds: number;
  };
  recentActivity: AdminActivityLogRecord[];
  analytics: {
    collectionEnabled: false;
    message: string;
    metrics: Array<{
      key: string;
      label: string;
      value: null;
      status: "not_collected";
    }>;
  };
}

export interface PublicConfigResponse {
  configured: boolean;
  adsEnabled: false;
  settings: PublicWebsiteSettings;
  trains: SampleTrain[];
  announcements: WebsiteAnnouncementPublic[];
  fetchedAt: string;
}

export function isAnnouncementActiveAt(
  notice: Pick<WebsiteAnnouncementPublic, "startsAt" | "endsAt">,
  nowMs: number = Date.now(),
): boolean {
  if (notice.startsAt) {
    const startMs = Date.parse(notice.startsAt);
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
  }
  if (notice.endsAt) {
    const endMs = Date.parse(notice.endsAt);
    if (Number.isFinite(endMs) && nowMs >= endMs) return false;
  }
  return true;
}

export function countFeatureFlags(flags: WebsiteFeatureFlags): {
  active: number;
  disabled: number;
} {
  const values = Object.values(flags);
  const active = values.filter(Boolean).length;
  return { active, disabled: values.length - active };
}

export const EMPTY_ANALYTICS_METRICS: AdminOverviewResponse["analytics"] = {
  collectionEnabled: false,
  message:
    "Privacy-conscious analytics collection is not enabled yet. No usage data is collected or fabricated.",
  metrics: [
    { key: "visits", label: "Website Visits", value: null, status: "not_collected" },
    {
      key: "announcements_generated",
      label: "Announcements Generated",
      value: null,
      status: "not_collected",
    },
    { key: "popular_trains", label: "Popular Trains", value: null, status: "not_collected" },
    {
      key: "popular_types",
      label: "Popular Announcement Types",
      value: null,
      status: "not_collected",
    },
    { key: "feature_usage", label: "Feature Usage", value: null, status: "not_collected" },
    {
      key: "online_offline",
      label: "Online / Offline Usage",
      value: null,
      status: "not_collected",
    },
  ],
};
