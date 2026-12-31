import { neon } from "@neondatabase/serverless";
import { z } from "zod";

import {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_PUBLIC_SETTINGS,
  EMPTY_ANALYTICS_METRICS,
  countFeatureFlags,
  featureFlagsSchema,
  isAnnouncementActiveAt,
  type AdminActivityLogRecord,
  type AdminOverviewResponse,
  type AdvertisementInput,
  type AdvertisementPatch,
  type AdvertisementRecord,
  type ManagedTrainInput,
  type ManagedTrainPatch,
  type ManagedTrainRecord,
  type PublicConfigResponse,
  type PublicWebsiteSettings,
  type WebsiteAnnouncementInput,
  type WebsiteAnnouncementPatch,
  type WebsiteAnnouncementPublic,
  type WebsiteAnnouncementRecord,
  type WebsiteFeatureFlags,
  type WebsiteSettingsRecord,
  type WebsiteSettingsUpdateInput,
} from "./admin-types";
import type { SampleTrain } from "./types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SETTINGS_SINGLETON_ID = "global";

export type DatabaseErrorCode =
  | "DATABASE_NOT_CONFIGURED"
  | "DUPLICATE_TRAIN_NUMBER"
  | "NOT_FOUND"
  | "INVALID_ID"
  | "DATABASE_ERROR";

export class DatabaseError extends Error {
  readonly code: DatabaseErrorCode;
  readonly status: number;

  constructor(message: string, code: DatabaseErrorCode, status: number) {
    super(message);
    this.name = "DatabaseError";
    this.code = code;
    this.status = status;
  }
}

export type SqlRow = Record<string, unknown>;
export type SqlExecutor = (text: string, params?: unknown[]) => Promise<SqlRow[]>;

let schemaReadyPromise: Promise<void> | null = null;
let cachedDatabaseUrl: string | null = null;
let cachedExecutor: SqlExecutor | null = null;

function getDatabaseUrl(): string | null {
  const raw = process.env["DATABASE_URL"]?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
      return null;
    }
    return raw;
  } catch {
    return null;
  }
}

export function isDatabaseConfigured(): boolean {
  return getDatabaseUrl() !== null;
}

export function isValidUuid(id: string): boolean {
  return UUID_RE.test(id.trim());
}

function getSqlExecutor(): SqlExecutor {
  const dbUrl = getDatabaseUrl();
  if (!dbUrl) {
    throw new DatabaseError(
      "Database connection is not configured on the server. Add DATABASE_URL to the server environment.",
      "DATABASE_NOT_CONFIGURED",
      503,
    );
  }
  if (!cachedExecutor || cachedDatabaseUrl !== dbUrl) {
    const client = neon(dbUrl);
    cachedDatabaseUrl = dbUrl;
    cachedExecutor = async (text: string, params: unknown[] = []) => {
      const result = await client.query(text, params);
      return Array.isArray(result) ? (result as SqlRow[]) : [];
    };
    schemaReadyPromise = null;
  }
  return cachedExecutor;
}

const SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE EXTENSION IF NOT EXISTS pgcrypto`,
  `CREATE TABLE IF NOT EXISTS trains (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    train_number VARCHAR(6) NOT NULL UNIQUE CHECK (train_number ~ '^[0-9]{4,6}$'),
    name VARCHAR(120) NOT NULL,
    origin VARCHAR(100) NOT NULL,
    destination VARCHAR(100) NOT NULL,
    via JSONB NOT NULL DEFAULT '[]'::jsonb,
    departs VARCHAR(10) NOT NULL DEFAULT '--:--',
    arrives VARCHAR(10) NOT NULL DEFAULT '--:--',
    platform SMALLINT CHECK (platform IS NULL OR (platform >= 1 AND platform <= 12)),
    coaches JSONB NOT NULL DEFAULT '[]'::jsonb,
    status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_trains_status ON trains (status)`,
  `CREATE INDEX IF NOT EXISTS idx_trains_number ON trains (train_number)`,
  `CREATE TABLE IF NOT EXISTS website_settings (
    id VARCHAR(32) PRIMARY KEY,
    website_name VARCHAR(80) NOT NULL DEFAULT 'RailKural',
    website_tagline VARCHAR(160) NOT NULL DEFAULT 'The Voice of Every Station',
    maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
    public_website_notice VARCHAR(500) NOT NULL DEFAULT '',
    default_display_mode VARCHAR(8) NOT NULL DEFAULT '3d' CHECK (default_display_mode IN ('3d', '2d')),
    public_website_status VARCHAR(24) NOT NULL DEFAULT 'operational' CHECK (public_website_status IN ('operational', 'degraded', 'maintenance')),
    feature_flags JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by VARCHAR(254),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS advertisements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(120) NOT NULL,
    format VARCHAR(16) NOT NULL CHECK (format IN ('scrolling', 'floating', 'banner')),
    status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'active', 'inactive')),
    content_text VARCHAR(500) NOT NULL DEFAULT '',
    image_url VARCHAR(1000),
    click_url VARCHAR(1000),
    placement VARCHAR(24) NOT NULL DEFAULT 'top' CHECK (placement IN ('top', 'bottom', 'bottom-right', 'bottom-left', 'inline')),
    scroll_speed SMALLINT NOT NULL DEFAULT 60 CHECK (scroll_speed >= 10 AND scroll_speed <= 200),
    dismissible BOOLEAN NOT NULL DEFAULT TRUE,
    display_frequency VARCHAR(24) NOT NULL DEFAULT 'once_per_session' CHECK (display_frequency IN ('once_per_session', 'daily', 'always')),
    display_duration_sec SMALLINT NOT NULL DEFAULT 10 CHECK (display_duration_sec >= 3 AND display_duration_sec <= 120),
    priority SMALLINT NOT NULL DEFAULT 50 CHECK (priority >= 1 AND priority <= 100),
    starts_at TIMESTAMPTZ,
    ends_at TIMESTAMPTZ,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_advertisements_status ON advertisements (status, priority DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_advertisements_schedule ON advertisements (starts_at, ends_at)`,
  `CREATE TABLE IF NOT EXISTS website_announcements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(140) NOT NULL,
    content VARCHAR(1000) NOT NULL,
    notice_type VARCHAR(24) NOT NULL DEFAULT 'service_update' CHECK (notice_type IN ('maintenance', 'service_update', 'new_feature', 'important_alert', 'temporary')),
    starts_at TIMESTAMPTZ,
    ends_at TIMESTAMPTZ,
    published BOOLEAN NOT NULL DEFAULT FALSE,
    dismissible BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_website_announcements_published ON website_announcements (published, starts_at, ends_at)`,
  `CREATE TABLE IF NOT EXISTS admin_activity_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_email VARCHAR(254) NOT NULL,
    action VARCHAR(80) NOT NULL,
    resource_type VARCHAR(48) NOT NULL,
    resource_id VARCHAR(128),
    summary VARCHAR(300) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_created_at ON admin_activity_logs (created_at DESC)`,
];

function wrapDatabaseError(error: unknown): never {
  if (error instanceof DatabaseError) throw error;
  const pgCode =
    error && typeof error === "object" && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  if (pgCode === "23505") {
    throw new DatabaseError(
      "A train with this number already exists.",
      "DUPLICATE_TRAIN_NUMBER",
      409,
    );
  }
  if (pgCode === "22P02") {
    throw new DatabaseError("Invalid identifier or field value.", "INVALID_ID", 400);
  }
  throw new DatabaseError("Database operation failed.", "DATABASE_ERROR", 500);
}

export async function ensureAdminSchema(): Promise<void> {
  const exec = getSqlExecutor();
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      for (const statement of SCHEMA_STATEMENTS) {
        await exec(statement);
      }
      await exec(
        `INSERT INTO website_settings (id, website_name, website_tagline, maintenance_mode, public_website_notice, default_display_mode, public_website_status, feature_flags)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
         ON CONFLICT (id) DO NOTHING`,
        [
          SETTINGS_SINGLETON_ID,
          DEFAULT_PUBLIC_SETTINGS.websiteName,
          DEFAULT_PUBLIC_SETTINGS.websiteTagline,
          DEFAULT_PUBLIC_SETTINGS.maintenanceMode,
          DEFAULT_PUBLIC_SETTINGS.publicWebsiteNotice,
          DEFAULT_PUBLIC_SETTINGS.defaultDisplayMode,
          DEFAULT_PUBLIC_SETTINGS.publicWebsiteStatus,
          JSON.stringify(DEFAULT_FEATURE_FLAGS),
        ],
      );
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  try {
    await schemaReadyPromise;
  } catch (err) {
    wrapDatabaseError(err);
  }
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asIsoString(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") {
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  return new Date(0).toISOString();
}

function asNullableIsoString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value.length > 0) {
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  return null;
}

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string" && item.trim() !== "");
  }
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is string => typeof item === "string" && item.trim() !== "",
        );
      }
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeFeatureFlags(raw: unknown): WebsiteFeatureFlags {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw) as unknown;
    } catch {
      obj = {};
    }
  }
  const merged =
    obj && typeof obj === "object" && !Array.isArray(obj)
      ? { ...DEFAULT_FEATURE_FLAGS, ...(obj as Record<string, unknown>) }
      : { ...DEFAULT_FEATURE_FLAGS };
  const parsed = featureFlagsSchema.safeParse(merged);
  return parsed.success ? parsed.data : { ...DEFAULT_FEATURE_FLAGS };
}

function mapTrainRow(row: SqlRow): ManagedTrainRecord {
  const rawPlatform = row["platform"];
  const platform =
    typeof rawPlatform === "number" && Number.isInteger(rawPlatform)
      ? rawPlatform
      : typeof rawPlatform === "string" && /^\d+$/.test(rawPlatform)
        ? Number(rawPlatform)
        : null;
  const statusRaw = asString(row["status"], "draft");
  return {
    id: asString(row["id"]),
    number: asString(row["train_number"]),
    name: asString(row["name"]),
    origin: asString(row["origin"]),
    destination: asString(row["destination"]),
    via: asStringArray(row["via"]),
    departs: asString(row["departs"], "--:--"),
    arrives: asString(row["arrives"], "--:--"),
    platform,
    coaches: asStringArray(row["coaches"]),
    status: statusRaw === "published" ? "published" : "draft",
    createdAt: asIsoString(row["created_at"]),
    updatedAt: asIsoString(row["updated_at"]),
  };
}

function mapSettingsRow(row: SqlRow): WebsiteSettingsRecord {
  const displayRaw = asString(row["default_display_mode"], "3d");
  const statusRaw = asString(row["public_website_status"], "operational");
  return {
    websiteName: asString(row["website_name"], DEFAULT_PUBLIC_SETTINGS.websiteName),
    websiteTagline: asString(row["website_tagline"], DEFAULT_PUBLIC_SETTINGS.websiteTagline),
    maintenanceMode: row["maintenance_mode"] === true,
    publicWebsiteNotice: asString(row["public_website_notice"], ""),
    defaultDisplayMode: displayRaw === "2d" ? "2d" : "3d",
    publicWebsiteStatus:
      statusRaw === "degraded" || statusRaw === "maintenance" ? statusRaw : "operational",
    features: normalizeFeatureFlags(row["feature_flags"]),
    updatedBy: asNullableString(row["updated_by"]),
    updatedAt: asNullableIsoString(row["updated_at"]),
  };
}

function toPublicSettings(record: WebsiteSettingsRecord): PublicWebsiteSettings {
  return {
    websiteName: record.websiteName,
    websiteTagline: record.websiteTagline,
    maintenanceMode: record.maintenanceMode,
    publicWebsiteNotice: record.publicWebsiteNotice,
    defaultDisplayMode: record.defaultDisplayMode,
    publicWebsiteStatus: record.publicWebsiteStatus,
    features: { ...record.features },
    updatedAt: record.updatedAt,
  };
}

function mapAdRow(row: SqlRow): AdvertisementRecord {
  const formatRaw = asString(row["format"], "banner");
  const statusRaw = asString(row["status"], "draft");
  const placementRaw = asString(row["placement"], "top");
  const freqRaw = asString(row["display_frequency"], "once_per_session");
  return {
    id: asString(row["id"]),
    title: asString(row["title"]),
    format: formatRaw === "scrolling" || formatRaw === "floating" ? formatRaw : "banner",
    status:
      statusRaw === "scheduled" || statusRaw === "active" || statusRaw === "inactive"
        ? statusRaw
        : "draft",
    contentText: asString(row["content_text"]),
    imageUrl: asNullableString(row["image_url"]),
    clickUrl: asNullableString(row["click_url"]),
    placement:
      placementRaw === "bottom" ||
      placementRaw === "bottom-right" ||
      placementRaw === "bottom-left" ||
      placementRaw === "inline"
        ? placementRaw
        : "top",
    scrollSpeed: Number(row["scroll_speed"] ?? 60),
    dismissible: row["dismissible"] !== false,
    displayFrequency: freqRaw === "daily" || freqRaw === "always" ? freqRaw : "once_per_session",
    displayDurationSec: Number(row["display_duration_sec"] ?? 10),
    priority: Number(row["priority"] ?? 50),
    startsAt: asNullableIsoString(row["starts_at"]),
    endsAt: asNullableIsoString(row["ends_at"]),
    enabled: row["enabled"] === true,
    createdAt: asIsoString(row["created_at"]),
    updatedAt: asIsoString(row["updated_at"]),
  };
}

function mapAnnouncementRow(row: SqlRow): WebsiteAnnouncementRecord {
  const typeRaw = asString(row["notice_type"], "service_update");
  const noticeType =
    typeRaw === "maintenance" ||
    typeRaw === "new_feature" ||
    typeRaw === "important_alert" ||
    typeRaw === "temporary"
      ? typeRaw
      : "service_update";
  return {
    id: asString(row["id"]),
    title: asString(row["title"]),
    content: asString(row["content"]),
    noticeType,
    startsAt: asNullableIsoString(row["starts_at"]),
    endsAt: asNullableIsoString(row["ends_at"]),
    published: row["published"] === true,
    dismissible: row["dismissible"] !== false,
    createdAt: asIsoString(row["created_at"]),
    updatedAt: asIsoString(row["updated_at"]),
  };
}

function mapActivityRow(row: SqlRow): AdminActivityLogRecord {
  return {
    id: asString(row["id"]),
    actorEmail: asString(row["actor_email"]),
    action: asString(row["action"]),
    resourceType: asString(row["resource_type"]),
    resourceId: asNullableString(row["resource_id"]),
    summary: asString(row["summary"]),
    createdAt: asIsoString(row["created_at"]),
  };
}


async function execWithActivityLog(
  exec: SqlExecutor,
  mutationSql: string,
  params: unknown[],
  actorEmail: string,
  action: string,
  resourceType: string,
  resourceIdSql: string,
  summarySql: string,
): Promise<SqlRow[]> {
  const actorParam = params.length + 1;
  const actionParam = params.length + 2;
  const typeParam = params.length + 3;
  return exec(
    `WITH changed AS (${mutationSql.trim().replace(/;$/, "")}),
     logged AS (
       INSERT INTO admin_activity_logs (actor_email, action, resource_type, resource_id, summary)
       SELECT ${actorParam}, ${actionParam}, ${typeParam}, ${resourceIdSql}, ${summarySql}
       FROM changed
       RETURNING id
     )
     SELECT changed.* FROM changed CROSS JOIN logged`,
    [...params, actorEmail.slice(0, 254), action.slice(0, 80), resourceType.slice(0, 48)],
  );
}

export async function logAdminActivity(
  actorEmail: string,
  action: string,
  resourceType: string,
  resourceId: string | null,
  summary: string,
): Promise<void> {
  const exec = getSqlExecutor();
  await exec(
    `INSERT INTO admin_activity_logs (actor_email, action, resource_type, resource_id, summary)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      actorEmail.slice(0, 254),
      action.slice(0, 80),
      resourceType.slice(0, 48),
      resourceId,
      summary.slice(0, 300),
    ],
  );
}

export async function getRecentActivity(limit = 15): Promise<AdminActivityLogRecord[]> {
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  try {
    const rows = await exec(
      `SELECT id, actor_email, action, resource_type, resource_id, summary, created_at
       FROM admin_activity_logs
       ORDER BY created_at DESC
       LIMIT $1`,
      [safeLimit],
    );
    return rows.map(mapActivityRow);
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function listTrains(): Promise<ManagedTrainRecord[]> {
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  try {
    const rows = await exec(
      `SELECT id, train_number, name, origin, destination, via, departs, arrives, platform, coaches, status, created_at, updated_at
       FROM trains
       ORDER BY train_number ASC`,
    );
    return rows.map(mapTrainRow);
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function listPublishedTrains(): Promise<SampleTrain[]> {
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  try {
    const rows = await exec(
      `SELECT id, train_number, name, origin, destination, via, departs, arrives, platform, coaches, status, created_at, updated_at
       FROM trains
       WHERE status = 'published'
       ORDER BY train_number ASC`,
    );
    return rows.map((row) => {
      const record = mapTrainRow(row);
      return {
        number: record.number,
        name: record.name,
        origin: record.origin,
        destination: record.destination,
        via: record.via,
        departs: record.departs,
        arrives: record.arrives,
        platform: record.platform,
        coaches: record.coaches,
      };
    });
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function createTrain(
  input: ManagedTrainInput,
  actorEmail: string,
): Promise<ManagedTrainRecord> {
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  try {
    const rows = await execWithActivityLog(exec,
      `INSERT INTO trains (train_number, name, origin, destination, via, departs, arrives, platform, coaches, status)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9::jsonb, $10)
       RETURNING id, train_number, name, origin, destination, via, departs, arrives, platform, coaches, status, created_at, updated_at`,
      [
        input.number,
        input.name,
        input.origin,
        input.destination,
        JSON.stringify(input.via),
        input.departs,
        input.arrives,
        input.platform,
        JSON.stringify(input.coaches),
        input.status,
      ],
    ,
      [input.number, input.name, input.origin, input.destination, JSON.stringify(input.via), input.departs, input.arrives, input.platform, JSON.stringify(input.coaches), input.status],
      actorEmail,
      "train.created",
      "train",
      "changed.id::text",
      "'Added train ' || changed.train_number || ' – ' || changed.name || ' (' || changed.status || ').'"
    );
    const created = rows[0];
    if (!created) {
      throw new DatabaseError("Failed to create train.", "DATABASE_ERROR", 500);
    }
    const record = mapTrainRow(created);
    return record;
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function updateTrain(
  id: string,
  patch: ManagedTrainPatch,
  actorEmail: string,
): Promise<ManagedTrainRecord> {
  if (!isValidUuid(id)) {
    throw new DatabaseError("Invalid train identifier.", "INVALID_ID", 400);
  }
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  try {
    const existingRows = await exec(
      `SELECT id, train_number, name, origin, destination, via, departs, arrives, platform, coaches, status, created_at, updated_at
       FROM trains WHERE id = $1`,
      [id],
    );
    const existingRow = existingRows[0];
    if (!existingRow) {
      throw new DatabaseError("Train not found.", "NOT_FOUND", 404);
    }
    const current = mapTrainRow(existingRow);
    const next = {
      number: patch.number ?? current.number,
      name: patch.name ?? current.name,
      origin: patch.origin ?? current.origin,
      destination: patch.destination ?? current.destination,
      via: patch.via ?? current.via,
      departs: patch.departs ?? current.departs,
      arrives: patch.arrives ?? current.arrives,
      platform: patch.platform !== undefined ? patch.platform : current.platform,
      coaches: patch.coaches ?? current.coaches,
      status: patch.status ?? current.status,
    };
    const updatedRows = await execWithActivityLog(exec,
      `UPDATE trains
       SET train_number = $1, name = $2, origin = $3, destination = $4, via = $5::jsonb,
           departs = $6, arrives = $7, platform = $8, coaches = $9::jsonb, status = $10, updated_at = NOW()
       WHERE id = $11
       RETURNING id, train_number, name, origin, destination, via, departs, arrives, platform, coaches, status, created_at, updated_at`,
      [
        next.number,
        next.name,
        next.origin,
        next.destination,
        JSON.stringify(next.via),
        next.departs,
        next.arrives,
        next.platform,
        JSON.stringify(next.coaches),
        next.status,
        id,
      ],
    ,
      [next.number, next.name, next.origin, next.destination, JSON.stringify(next.via), next.departs, next.arrives, next.platform, JSON.stringify(next.coaches), next.status, id],
      actorEmail,
      action,
      "train",
      "changed.id::text",
      "'Updated train ' || changed.train_number || ' – ' || changed.name || ' (' || changed.status || ').'"
    );
    const updated = updatedRows[0];
    if (!updated) {
      throw new DatabaseError("Train not found.", "NOT_FOUND", 404);
    }
    const record = mapTrainRow(updated);
    const action =
      patch.status && patch.status !== current.status
        ? patch.status === "published"
          ? "train.published"
          : "train.unpublished"
        : "train.updated";
    return record;
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function deleteTrain(
  id: string,
  actorEmail: string,
): Promise<{ deleted: true; id: string }> {
  if (!isValidUuid(id)) {
    throw new DatabaseError("Invalid train identifier.", "INVALID_ID", 400);
  }
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  try {
    const rows = await execWithActivityLog(exec,`DELETE FROM trains WHERE id = $1 RETURNING id, train_number, name`, [
      id,
    ],
      [id],
      actorEmail,
      "train.deleted",
      "train",
      "changed.id::text",
      "'Deleted train ' || changed.train_number || ' – ' || changed.name || '.'"
    );
    const deleted = rows[0];
    if (!deleted) {
      throw new DatabaseError("Train not found.", "NOT_FOUND", 404);
    }
    return { deleted: true, id };
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function getWebsiteSettings(): Promise<WebsiteSettingsRecord> {
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  try {
    const rows = await exec(
      `SELECT website_name, website_tagline, maintenance_mode, public_website_notice,
              default_display_mode, public_website_status, feature_flags, updated_by, updated_at
       FROM website_settings WHERE id = $1`,
      [SETTINGS_SINGLETON_ID],
    );
    const row = rows[0];
    if (!row) {
      return {
        ...DEFAULT_PUBLIC_SETTINGS,
        features: { ...DEFAULT_FEATURE_FLAGS },
        updatedBy: null,
      };
    }
    return mapSettingsRow(row);
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function updateWebsiteSettings(
  input: WebsiteSettingsUpdateInput,
  actorEmail: string,
): Promise<WebsiteSettingsRecord> {
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  try {
    const rows = await execWithActivityLog(exec,
      `INSERT INTO website_settings (
         id, website_name, website_tagline, maintenance_mode, public_website_notice,
         default_display_mode, public_website_status, feature_flags, updated_by, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, NOW())
       ON CONFLICT (id) DO UPDATE SET
         website_name = EXCLUDED.website_name,
         website_tagline = EXCLUDED.website_tagline,
         maintenance_mode = EXCLUDED.maintenance_mode,
         public_website_notice = EXCLUDED.public_website_notice,
         default_display_mode = EXCLUDED.default_display_mode,
         public_website_status = EXCLUDED.public_website_status,
         feature_flags = EXCLUDED.feature_flags,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()
       RETURNING website_name, website_tagline, maintenance_mode, public_website_notice,
                 default_display_mode, public_website_status, feature_flags, updated_by, updated_at`,
      [
        SETTINGS_SINGLETON_ID,
        input.websiteName,
        input.websiteTagline,
        input.maintenanceMode,
        input.publicWebsiteNotice,
        input.defaultDisplayMode,
        input.publicWebsiteStatus,
        JSON.stringify(input.features),
        actorEmail,
      ],
    ,
      [SETTINGS_SINGLETON_ID, input.websiteName, input.websiteTagline, input.maintenanceMode, input.publicWebsiteNotice, input.defaultDisplayMode, input.publicWebsiteStatus, JSON.stringify(input.features), actorEmail],
      actorEmail,
      "settings.updated",
      "website_settings",
      "'global'",
      "'Saved website settings (updated configuration).' "
    );
    const row = rows[0];
    if (!row) {
      throw new DatabaseError("Failed to save website settings.", "DATABASE_ERROR", 500);
    }
    const counts = countFeatureFlags(input.features);
    return mapSettingsRow(row);
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function listAdvertisements(): Promise<AdvertisementRecord[]> {
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  try {
    const rows = await exec(
      `SELECT id, title, format, status, content_text, image_url, click_url, placement,
              scroll_speed, dismissible, display_frequency, display_duration_sec,
              priority, starts_at, ends_at, enabled, created_at, updated_at
       FROM advertisements
       ORDER BY priority DESC, updated_at DESC`,
    );
    return rows.map(mapAdRow);
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function createAdvertisement(
  input: AdvertisementInput,
  actorEmail: string,
): Promise<AdvertisementRecord> {
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  try {
    const rows = await execWithActivityLog(exec,
      `INSERT INTO advertisements (
         title, format, status, content_text, image_url, click_url, placement,
         scroll_speed, dismissible, display_frequency, display_duration_sec,
         priority, starts_at, ends_at, enabled
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       RETURNING id, title, format, status, content_text, image_url, click_url, placement,
                 scroll_speed, dismissible, display_frequency, display_duration_sec,
                 priority, starts_at, ends_at, enabled, created_at, updated_at`,
      [
        input.title,
        input.format,
        input.status,
        input.contentText,
        input.imageUrl,
        input.clickUrl,
        input.placement,
        input.scrollSpeed,
        input.dismissible,
        input.displayFrequency,
        input.displayDurationSec,
        input.priority,
        input.startsAt,
        input.endsAt,
        input.enabled,
      ],
    ,
      [input.title, input.format, input.status, input.contentText, input.imageUrl, input.clickUrl, input.placement, input.scrollSpeed, input.dismissible, input.displayFrequency, input.displayDurationSec, input.priority, input.startsAt, input.endsAt, input.enabled],
      actorEmail,
      "advertisement.created",
      "advertisement",
      "changed.id::text",
      "'Created ' || changed.format || ' campaign ' || changed.title || ' (' || changed.status || ', public display disabled).'"
    );
    const created = rows[0];
    if (!created) {
      throw new DatabaseError("Failed to create advertisement.", "DATABASE_ERROR", 500);
    }
    const record = mapAdRow(created);
    return record;
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function updateAdvertisement(
  id: string,
  patch: AdvertisementPatch,
  actorEmail: string,
): Promise<AdvertisementRecord> {
  if (!isValidUuid(id)) {
    throw new DatabaseError("Invalid advertisement identifier.", "INVALID_ID", 400);
  }
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  try {
    const existingRows = await exec(
      `SELECT id, title, format, status, content_text, image_url, click_url, placement,
              scroll_speed, dismissible, display_frequency, display_duration_sec,
              priority, starts_at, ends_at, enabled, created_at, updated_at
       FROM advertisements WHERE id = $1`,
      [id],
    );
    const existingRow = existingRows[0];
    if (!existingRow) {
      throw new DatabaseError("Advertisement not found.", "NOT_FOUND", 404);
    }
    const current = mapAdRow(existingRow);
    const next = {
      title: patch.title ?? current.title,
      format: patch.format ?? current.format,
      status: patch.status ?? current.status,
      contentText: patch.contentText ?? current.contentText,
      imageUrl: patch.imageUrl !== undefined ? patch.imageUrl : current.imageUrl,
      clickUrl: patch.clickUrl !== undefined ? patch.clickUrl : current.clickUrl,
      placement: patch.placement ?? current.placement,
      scrollSpeed: patch.scrollSpeed ?? current.scrollSpeed,
      dismissible: patch.dismissible ?? current.dismissible,
      displayFrequency: patch.displayFrequency ?? current.displayFrequency,
      displayDurationSec: patch.displayDurationSec ?? current.displayDurationSec,
      priority: patch.priority ?? current.priority,
      startsAt: patch.startsAt !== undefined ? patch.startsAt : current.startsAt,
      endsAt: patch.endsAt !== undefined ? patch.endsAt : current.endsAt,
      enabled: patch.enabled ?? current.enabled,
    };
    const updatedRows = await execWithActivityLog(exec,
      `UPDATE advertisements
       SET title = $1, format = $2, status = $3, content_text = $4, image_url = $5,
           click_url = $6, placement = $7, scroll_speed = $8, dismissible = $9,
           display_frequency = $10, display_duration_sec = $11, priority = $12,
           starts_at = $13, ends_at = $14, enabled = $15, updated_at = NOW()
       WHERE id = $16
       RETURNING id, title, format, status, content_text, image_url, click_url, placement,
                 scroll_speed, dismissible, display_frequency, display_duration_sec,
                 priority, starts_at, ends_at, enabled, created_at, updated_at`,
      [
        next.title,
        next.format,
        next.status,
        next.contentText,
        next.imageUrl,
        next.clickUrl,
        next.placement,
        next.scrollSpeed,
        next.dismissible,
        next.displayFrequency,
        next.displayDurationSec,
        next.priority,
        next.startsAt,
        next.endsAt,
        next.enabled,
        id,
      ],
    ,
      [next.title, next.format, next.status, next.contentText, next.imageUrl, next.clickUrl, next.placement, next.scrollSpeed, next.dismissible, next.displayFrequency, next.displayDurationSec, next.priority, next.startsAt, next.endsAt, next.enabled, id],
      actorEmail,
      "advertisement.updated",
      "advertisement",
      "changed.id::text",
      "'Updated ' || changed.format || ' campaign ' || changed.title || ' (' || changed.status || ').'"
    );
    const updated = updatedRows[0];
    if (!updated) {
      throw new DatabaseError("Advertisement not found.", "NOT_FOUND", 404);
    }
    const record = mapAdRow(updated);
    return record;
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function deleteAdvertisement(
  id: string,
  actorEmail: string,
): Promise<{ deleted: true; id: string }> {
  if (!isValidUuid(id)) {
    throw new DatabaseError("Invalid advertisement identifier.", "INVALID_ID", 400);
  }
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  try {
    const rows = await execWithActivityLog(exec,`DELETE FROM advertisements WHERE id = $1 RETURNING id, title`, [id],
      [id],
      actorEmail,
      "advertisement.deleted",
      "advertisement",
      "changed.id::text",
      "'Deleted ad campaign ' || changed.title || '.'"
    );
    const deleted = rows[0];
    if (!deleted) {
      throw new DatabaseError("Advertisement not found.", "NOT_FOUND", 404);
    }
    return { deleted: true, id };
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function listAnnouncements(): Promise<WebsiteAnnouncementRecord[]> {
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  try {
    const rows = await exec(
      `SELECT id, title, content, notice_type, starts_at, ends_at, published, dismissible, created_at, updated_at
       FROM website_announcements
       ORDER BY updated_at DESC`,
    );
    return rows.map(mapAnnouncementRow);
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function listActivePublicAnnouncements(
  nowMs: number = Date.now(),
): Promise<WebsiteAnnouncementPublic[]> {
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  try {
    const rows = await exec(
      `SELECT id, title, content, notice_type, starts_at, ends_at, published, dismissible, created_at, updated_at
       FROM website_announcements
       WHERE published = TRUE
       ORDER BY updated_at DESC`,
    );
    return rows
      .map(mapAnnouncementRow)
      .filter((notice) => isAnnouncementActiveAt(notice, nowMs))
      .map((notice) => ({
        id: notice.id,
        title: notice.title,
        content: notice.content,
        noticeType: notice.noticeType,
        startsAt: notice.startsAt,
        endsAt: notice.endsAt,
        dismissible: notice.dismissible,
      }));
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function createAnnouncement(
  input: WebsiteAnnouncementInput,
  actorEmail: string,
): Promise<WebsiteAnnouncementRecord> {
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  try {
    const rows = await execWithActivityLog(exec,
      `INSERT INTO website_announcements (title, content, notice_type, starts_at, ends_at, published, dismissible)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, title, content, notice_type, starts_at, ends_at, published, dismissible, created_at, updated_at`,
      [
        input.title,
        input.content,
        input.noticeType,
        input.startsAt,
        input.endsAt,
        input.published,
        input.dismissible,
      ],
    ,
      [input.title, input.content, input.noticeType, input.startsAt, input.endsAt, input.published, input.dismissible],
      actorEmail,
      "announcement.created",
      "website_announcement",
      "changed.id::text",
      "'Created website notice ' || changed.title || ' (' || CASE WHEN changed.published THEN 'published' ELSE 'draft' END || ').'"
    );
    const created = rows[0];
    if (!created) {
      throw new DatabaseError("Failed to create announcement.", "DATABASE_ERROR", 500);
    }
    const record = mapAnnouncementRow(created);
    return record;
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function updateAnnouncement(
  id: string,
  patch: WebsiteAnnouncementPatch,
  actorEmail: string,
): Promise<WebsiteAnnouncementRecord> {
  if (!isValidUuid(id)) {
    throw new DatabaseError("Invalid announcement identifier.", "INVALID_ID", 400);
  }
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  try {
    const existingRows = await exec(
      `SELECT id, title, content, notice_type, starts_at, ends_at, published, dismissible, created_at, updated_at
       FROM website_announcements WHERE id = $1`,
      [id],
    );
    const existingRow = existingRows[0];
    if (!existingRow) {
      throw new DatabaseError("Announcement not found.", "NOT_FOUND", 404);
    }
    const current = mapAnnouncementRow(existingRow);
    const next = {
      title: patch.title ?? current.title,
      content: patch.content ?? current.content,
      noticeType: patch.noticeType ?? current.noticeType,
      startsAt: patch.startsAt !== undefined ? patch.startsAt : current.startsAt,
      endsAt: patch.endsAt !== undefined ? patch.endsAt : current.endsAt,
      published: patch.published ?? current.published,
      dismissible: patch.dismissible ?? current.dismissible,
    };
    const updatedRows = await execWithActivityLog(exec,
      `UPDATE website_announcements
       SET title = $1, content = $2, notice_type = $3, starts_at = $4, ends_at = $5,
           published = $6, dismissible = $7, updated_at = NOW()
       WHERE id = $8
       RETURNING id, title, content, notice_type, starts_at, ends_at, published, dismissible, created_at, updated_at`,
      [
        next.title,
        next.content,
        next.noticeType,
        next.startsAt,
        next.endsAt,
        next.published,
        next.dismissible,
        id,
      ],
    ,
      [next.title, next.content, next.noticeType, next.startsAt, next.endsAt, next.published, next.dismissible, id],
      actorEmail,
      "announcement.updated",
      "website_announcement",
      "changed.id::text",
      "'Updated website notice ' || changed.title || ' (' || CASE WHEN changed.published THEN 'published' ELSE 'draft' END || ').'"
    );
    const updated = updatedRows[0];
    if (!updated) {
      throw new DatabaseError("Announcement not found.", "NOT_FOUND", 404);
    }
    const record = mapAnnouncementRow(updated);
    return record;
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function deleteAnnouncement(
  id: string,
  actorEmail: string,
): Promise<{ deleted: true; id: string }> {
  if (!isValidUuid(id)) {
    throw new DatabaseError("Invalid announcement identifier.", "INVALID_ID", 400);
  }
  await ensureAdminSchema();
  const exec = getSqlExecutor();
  try {
    const rows = await execWithActivityLog(exec,`DELETE FROM website_announcements WHERE id = $1 RETURNING id, title`, [
      id,
    ],
      [id],
      actorEmail,
      "announcement.deleted",
      "website_announcement",
      "changed.id::text",
      "'Deleted website notice ' || changed.title || '.'"
    );
    const deleted = rows[0];
    if (!deleted) {
      throw new DatabaseError("Announcement not found.", "NOT_FOUND", 404);
    }
    return { deleted: true, id };
  } catch (err) {
    wrapDatabaseError(err);
  }
}

export async function getAdminOverview(): Promise<AdminOverviewResponse> {
  if (!isDatabaseConfigured()) {
    const flags = countFeatureFlags(DEFAULT_FEATURE_FLAGS);
    return {
      databaseConfigured: false,
      stats: {
        totalTrains: 0,
        publishedTrains: 0,
        draftTrains: 0,
        activeFeatures: flags.active,
        disabledFeatures: flags.disabled,
        activeAnnouncements: 0,
        totalAnnouncements: 0,
        totalAds: 0,
        enabledAds: 0,
        draftAds: 0,
        scheduledAds: 0,
        activeAds: 0,
        inactiveAds: 0,
      },
      recentActivity: [],
      analytics: EMPTY_ANALYTICS_METRICS,
    };
  }

  const [trains, settings, ads, announcements, recentActivity] = await Promise.all([
    listTrains(),
    getWebsiteSettings(),
    listAdvertisements(),
    listAnnouncements(),
    getRecentActivity(12),
  ]);

  const nowMs = Date.now();
  const flags = countFeatureFlags(settings.features);
  const publishedTrains = trains.filter((t) => t.status === "published").length;
  const activeAnnouncements = announcements.filter(
    (n) => n.published && isAnnouncementActiveAt(n, nowMs),
  ).length;

  return {
    databaseConfigured: true,
    stats: {
      totalTrains: trains.length,
      publishedTrains,
      draftTrains: trains.length - publishedTrains,
      activeFeatures: flags.active,
      disabledFeatures: flags.disabled,
      activeAnnouncements,
      totalAnnouncements: announcements.length,
      totalAds: ads.length,
      enabledAds: ads.filter((a) => a.enabled).length,
      draftAds: ads.filter((a) => a.status === "draft").length,
      scheduledAds: ads.filter((a) => a.status === "scheduled").length,
      activeAds: ads.filter((a) => a.status === "active").length,
      inactiveAds: ads.filter((a) => a.status === "inactive").length,
    },
    recentActivity,
    analytics: EMPTY_ANALYTICS_METRICS,
  };
}

export async function getPublicConfig(): Promise<PublicConfigResponse> {
  const fetchedAt = new Date().toISOString();
  if (!isDatabaseConfigured()) {
    return {
      configured: false,
      adsEnabled: false,
      settings: { ...DEFAULT_PUBLIC_SETTINGS, features: { ...DEFAULT_FEATURE_FLAGS } },
      trains: [],
      announcements: [],
      fetchedAt,
    };
  }

  const [settingsRecord, trains, announcements] = await Promise.all([
    getWebsiteSettings(),
    listPublishedTrains(),
    listActivePublicAnnouncements(),
  ]);

  // Advertisements are strictly never exposed to the public website yet.
  return {
    configured: true,
    adsEnabled: false,
    settings: toPublicSettings(settingsRecord),
    trains,
    announcements,
    fetchedAt,
  };
}

export const dbErrorCodeSchema = z.enum([
  "DATABASE_NOT_CONFIGURED",
  "DUPLICATE_TRAIN_NUMBER",
  "NOT_FOUND",
  "INVALID_ID",
  "DATABASE_ERROR",
]);
