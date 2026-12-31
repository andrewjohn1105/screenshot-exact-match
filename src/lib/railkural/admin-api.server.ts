import { z } from "zod";

import {
  adInputSchema,
  adPatchSchema,
  announcementInputSchema,
  announcementPatchSchema,
  trainInputSchema,
  trainPatchSchema,
  websiteSettingsUpdateSchema,
  type AdminOverviewResponse,
  type AdvertisementInput,
  type AdvertisementPatch,
  type AdvertisementRecord,
  type ManagedTrainInput,
  type ManagedTrainPatch,
  type ManagedTrainRecord,
  type PublicConfigResponse,
  type WebsiteAnnouncementInput,
  type WebsiteAnnouncementPatch,
  type WebsiteAnnouncementRecord,
  type WebsiteSettingsRecord,
  type WebsiteSettingsUpdateInput,
} from "./admin-types";
import {
  requireAdminSession,
  verifyAdminMutationOrigin,
  type AdminAuthResult,
} from "./auth.server";
import {
  DatabaseError,
  createAdvertisement,
  createAnnouncement,
  createTrain,
  deleteAdvertisement,
  deleteAnnouncement,
  deleteTrain,
  getAdminOverview,
  getPublicConfig,
  getWebsiteSettings,
  listAdvertisements,
  listAnnouncements,
  listTrains,
  updateAdvertisement,
  updateAnnouncement,
  updateTrain,
  updateWebsiteSettings,
} from "./db.server";

export const MAX_ADMIN_REQUEST_BYTES = 32 * 1024;
export const ADMIN_REQUEST_BODY_TIMEOUT_MS = 10_000;

export interface AdminDbOperations {
  getAdminOverview: () => Promise<AdminOverviewResponse>;
  listTrains: () => Promise<ManagedTrainRecord[]>;
  createTrain: (input: ManagedTrainInput, actorEmail: string) => Promise<ManagedTrainRecord>;
  updateTrain: (
    id: string,
    patch: ManagedTrainPatch,
    actorEmail: string,
  ) => Promise<ManagedTrainRecord>;
  deleteTrain: (id: string, actorEmail: string) => Promise<{ deleted: true; id: string }>;
  getWebsiteSettings: () => Promise<WebsiteSettingsRecord>;
  updateWebsiteSettings: (
    input: WebsiteSettingsUpdateInput,
    actorEmail: string,
  ) => Promise<WebsiteSettingsRecord>;
  listAdvertisements: () => Promise<AdvertisementRecord[]>;
  createAdvertisement: (
    input: AdvertisementInput,
    actorEmail: string,
  ) => Promise<AdvertisementRecord>;
  updateAdvertisement: (
    id: string,
    patch: AdvertisementPatch,
    actorEmail: string,
  ) => Promise<AdvertisementRecord>;
  deleteAdvertisement: (id: string, actorEmail: string) => Promise<{ deleted: true; id: string }>;
  listAnnouncements: () => Promise<WebsiteAnnouncementRecord[]>;
  createAnnouncement: (
    input: WebsiteAnnouncementInput,
    actorEmail: string,
  ) => Promise<WebsiteAnnouncementRecord>;
  updateAnnouncement: (
    id: string,
    patch: WebsiteAnnouncementPatch,
    actorEmail: string,
  ) => Promise<WebsiteAnnouncementRecord>;
  deleteAnnouncement: (id: string, actorEmail: string) => Promise<{ deleted: true; id: string }>;
  getPublicConfig: () => Promise<PublicConfigResponse>;
}

const DEFAULT_DB_OPS: AdminDbOperations = {
  getAdminOverview,
  listTrains,
  createTrain,
  updateTrain,
  deleteTrain,
  getWebsiteSettings,
  updateWebsiteSettings,
  listAdvertisements,
  createAdvertisement,
  updateAdvertisement,
  deleteAdvertisement,
  listAnnouncements,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
  getPublicConfig,
};

export interface AdminHandlerDeps {
  requireAdmin?: (request: Request) => Promise<AdminAuthResult>;
  verifyOrigin?: (request: Request) => string | null;
  db?: AdminDbOperations;
}

export function buildAdminNoStoreHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  headers.set("Pragma", "no-cache");
  headers.set("Expires", "0");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Vary", "Cookie, Origin");
  return headers;
}

export function adminJsonResponse(body: unknown, status = 200): Response {
  const headers = buildAdminNoStoreHeaders();
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(body), { status, headers });
}

function isJsonContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const mediaType = contentType.split(";")[0]?.trim().toLowerCase();
  return mediaType === "application/json";
}

export async function readAdminJsonBody(
  request: Request,
  maxBytes: number = MAX_ADMIN_REQUEST_BYTES,
  timeoutMs: number = ADMIN_REQUEST_BODY_TIMEOUT_MS,
): Promise<{ ok: true; data: unknown } | { ok: false; response: Response }> {
  if (!isJsonContentType(request.headers.get("content-type"))) {
    return {
      ok: false,
      response: adminJsonResponse(
        { error: "Content-Type must be application/json.", code: "UNSUPPORTED_MEDIA_TYPE" },
        415,
      ),
    };
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const parsedLen = Number(contentLength);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      return {
        ok: false,
        response: adminJsonResponse(
          { error: "Request body is too large.", code: "PAYLOAD_TOO_LARGE" },
          413,
        ),
      };
    }
  }

  if (!request.body) {
    return {
      ok: false,
      response: adminJsonResponse(
        { error: "Request body is required.", code: "INVALID_JSON" },
        400,
      ),
    };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let timedOut = false;
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    const readBody = async (): Promise<void> => {
      while (true) {
        const { done, value } = await reader.read();
        if (done) return;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new Error("ADMIN_BODY_TOO_LARGE");
        }
        chunks.push(value);
      }
    };

    await Promise.race([
      readBody(),
      new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(
          () => {
            timedOut = true;
            void reader.cancel().catch(() => undefined);
            reject(new Error("ADMIN_BODY_TIMEOUT"));
          },
          Math.max(1, timeoutMs),
        );
      }),
    ]);
  } catch (error) {
    if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
    if (timedOut) {
      return {
        ok: false,
        response: adminJsonResponse(
          { error: "Request body timed out.", code: "REQUEST_TIMEOUT" },
          408,
        ),
      };
    }
    if (error instanceof Error && error.message === "ADMIN_BODY_TOO_LARGE") {
      return {
        ok: false,
        response: adminJsonResponse(
          { error: "Request body is too large.", code: "PAYLOAD_TOO_LARGE" },
          413,
        ),
      };
    }
    return {
      ok: false,
      response: adminJsonResponse(
        { error: "Unable to read request body.", code: "INVALID_BODY" },
        400,
      ),
    };
  } finally {
    if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
    // A timed-out read may still be settling after cancellation. Do not let
    // releaseLock throw and mask the intended 408 response.
    try {
      reader.releaseLock();
    } catch {
      // The stream reader remains locked only while its pending read settles.
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const text = new TextDecoder("utf-8", { fatal: false }).decode(merged);
    return { ok: true, data: JSON.parse(text) as unknown };
  } catch {
    return {
      ok: false,
      response: adminJsonResponse({ error: "Invalid JSON payload.", code: "INVALID_JSON" }, 400),
    };
  }
}

export function mapAdminErrorResponse(error: unknown): Response {
  if (error instanceof DatabaseError) {
    return adminJsonResponse({ error: error.message, code: error.code }, error.status);
  }
  if (error instanceof z.ZodError) {
    const firstIssue = error.issues[0];
    return adminJsonResponse(
      {
        error: firstIssue?.message ?? "Invalid input data.",
        code: "VALIDATION_ERROR",
      },
      400,
    );
  }
  return adminJsonResponse(
    { error: "An unexpected server error occurred.", code: "INTERNAL_ERROR" },
    500,
  );
}

async function guardAdmin(
  request: Request,
  isMutation: boolean,
  deps?: AdminHandlerDeps,
): Promise<{ ok: true; actorEmail: string } | { ok: false; response: Response }> {
  if (isMutation) {
    const checkOrigin = deps?.verifyOrigin ?? verifyAdminMutationOrigin;
    const validOrigin = checkOrigin(request);
    if (!validOrigin) {
      return {
        ok: false,
        response: adminJsonResponse(
          { error: "Invalid request origin.", code: "AUTH_INVALID_ORIGIN" },
          403,
        ),
      };
    }
  }
  const verifySession = deps?.requireAdmin ?? requireAdminSession;
  const auth = await verifySession(request);
  if (!auth.ok) {
    return { ok: false, response: auth.response };
  }
  return { ok: true, actorEmail: auth.user.email };
}

function getDb(deps?: AdminHandlerDeps): AdminDbOperations {
  return deps?.db ?? DEFAULT_DB_OPS;
}

export async function handleGetAdminOverview(
  request: Request,
  deps?: AdminHandlerDeps,
): Promise<Response> {
  const guard = await guardAdmin(request, false, deps);
  if (!guard.ok) return guard.response;
  try {
    const overview = await getDb(deps).getAdminOverview();
    return adminJsonResponse(overview, 200);
  } catch (error) {
    return mapAdminErrorResponse(error);
  }
}

export async function handleListAdminTrains(
  request: Request,
  deps?: AdminHandlerDeps,
): Promise<Response> {
  const guard = await guardAdmin(request, false, deps);
  if (!guard.ok) return guard.response;
  try {
    const trains = await getDb(deps).listTrains();
    return adminJsonResponse({ trains }, 200);
  } catch (error) {
    return mapAdminErrorResponse(error);
  }
}

export async function handleCreateAdminTrain(
  request: Request,
  deps?: AdminHandlerDeps,
): Promise<Response> {
  const guard = await guardAdmin(request, true, deps);
  if (!guard.ok) return guard.response;
  const body = await readAdminJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = trainInputSchema.safeParse(body.data);
  if (!parsed.success) {
    return mapAdminErrorResponse(parsed.error);
  }
  try {
    const train = await getDb(deps).createTrain(parsed.data, guard.actorEmail);
    return adminJsonResponse({ train }, 201);
  } catch (error) {
    return mapAdminErrorResponse(error);
  }
}

export async function handleUpdateAdminTrain(
  request: Request,
  id: string,
  deps?: AdminHandlerDeps,
): Promise<Response> {
  const guard = await guardAdmin(request, true, deps);
  if (!guard.ok) return guard.response;
  const body = await readAdminJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = trainPatchSchema.safeParse(body.data);
  if (!parsed.success) {
    return mapAdminErrorResponse(parsed.error);
  }
  try {
    const train = await getDb(deps).updateTrain(id, parsed.data, guard.actorEmail);
    return adminJsonResponse({ train }, 200);
  } catch (error) {
    return mapAdminErrorResponse(error);
  }
}

export async function handleDeleteAdminTrain(
  request: Request,
  id: string,
  deps?: AdminHandlerDeps,
): Promise<Response> {
  const guard = await guardAdmin(request, true, deps);
  if (!guard.ok) return guard.response;
  try {
    const result = await getDb(deps).deleteTrain(id, guard.actorEmail);
    return adminJsonResponse(result, 200);
  } catch (error) {
    return mapAdminErrorResponse(error);
  }
}

export async function handleGetAdminSettings(
  request: Request,
  deps?: AdminHandlerDeps,
): Promise<Response> {
  const guard = await guardAdmin(request, false, deps);
  if (!guard.ok) return guard.response;
  try {
    const settings = await getDb(deps).getWebsiteSettings();
    return adminJsonResponse({ settings }, 200);
  } catch (error) {
    return mapAdminErrorResponse(error);
  }
}

export async function handleUpdateAdminSettings(
  request: Request,
  deps?: AdminHandlerDeps,
): Promise<Response> {
  const guard = await guardAdmin(request, true, deps);
  if (!guard.ok) return guard.response;
  const body = await readAdminJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = websiteSettingsUpdateSchema.safeParse(body.data);
  if (!parsed.success) {
    return mapAdminErrorResponse(parsed.error);
  }
  try {
    const settings = await getDb(deps).updateWebsiteSettings(parsed.data, guard.actorEmail);
    return adminJsonResponse({ settings }, 200);
  } catch (error) {
    return mapAdminErrorResponse(error);
  }
}

export async function handleListAdminAds(
  request: Request,
  deps?: AdminHandlerDeps,
): Promise<Response> {
  const guard = await guardAdmin(request, false, deps);
  if (!guard.ok) return guard.response;
  try {
    const advertisements = await getDb(deps).listAdvertisements();
    return adminJsonResponse({ advertisements }, 200);
  } catch (error) {
    return mapAdminErrorResponse(error);
  }
}

export async function handleCreateAdminAd(
  request: Request,
  deps?: AdminHandlerDeps,
): Promise<Response> {
  const guard = await guardAdmin(request, true, deps);
  if (!guard.ok) return guard.response;
  const body = await readAdminJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = adInputSchema.safeParse(body.data);
  if (!parsed.success) {
    return mapAdminErrorResponse(parsed.error);
  }
  try {
    const advertisement = await getDb(deps).createAdvertisement(parsed.data, guard.actorEmail);
    return adminJsonResponse({ advertisement }, 201);
  } catch (error) {
    return mapAdminErrorResponse(error);
  }
}

export async function handleUpdateAdminAd(
  request: Request,
  id: string,
  deps?: AdminHandlerDeps,
): Promise<Response> {
  const guard = await guardAdmin(request, true, deps);
  if (!guard.ok) return guard.response;
  const body = await readAdminJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = adPatchSchema.safeParse(body.data);
  if (!parsed.success) {
    return mapAdminErrorResponse(parsed.error);
  }
  try {
    const advertisement = await getDb(deps).updateAdvertisement(id, parsed.data, guard.actorEmail);
    return adminJsonResponse({ advertisement }, 200);
  } catch (error) {
    return mapAdminErrorResponse(error);
  }
}

export async function handleDeleteAdminAd(
  request: Request,
  id: string,
  deps?: AdminHandlerDeps,
): Promise<Response> {
  const guard = await guardAdmin(request, true, deps);
  if (!guard.ok) return guard.response;
  try {
    const result = await getDb(deps).deleteAdvertisement(id, guard.actorEmail);
    return adminJsonResponse(result, 200);
  } catch (error) {
    return mapAdminErrorResponse(error);
  }
}

export async function handleListAdminAnnouncements(
  request: Request,
  deps?: AdminHandlerDeps,
): Promise<Response> {
  const guard = await guardAdmin(request, false, deps);
  if (!guard.ok) return guard.response;
  try {
    const announcements = await getDb(deps).listAnnouncements();
    return adminJsonResponse({ announcements }, 200);
  } catch (error) {
    return mapAdminErrorResponse(error);
  }
}

export async function handleCreateAdminAnnouncement(
  request: Request,
  deps?: AdminHandlerDeps,
): Promise<Response> {
  const guard = await guardAdmin(request, true, deps);
  if (!guard.ok) return guard.response;
  const body = await readAdminJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = announcementInputSchema.safeParse(body.data);
  if (!parsed.success) {
    return mapAdminErrorResponse(parsed.error);
  }
  try {
    const announcement = await getDb(deps).createAnnouncement(parsed.data, guard.actorEmail);
    return adminJsonResponse({ announcement }, 201);
  } catch (error) {
    return mapAdminErrorResponse(error);
  }
}

export async function handleUpdateAdminAnnouncement(
  request: Request,
  id: string,
  deps?: AdminHandlerDeps,
): Promise<Response> {
  const guard = await guardAdmin(request, true, deps);
  if (!guard.ok) return guard.response;
  const body = await readAdminJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = announcementPatchSchema.safeParse(body.data);
  if (!parsed.success) {
    return mapAdminErrorResponse(parsed.error);
  }
  try {
    const announcement = await getDb(deps).updateAnnouncement(id, parsed.data, guard.actorEmail);
    return adminJsonResponse({ announcement }, 200);
  } catch (error) {
    return mapAdminErrorResponse(error);
  }
}

export async function handleDeleteAdminAnnouncement(
  request: Request,
  id: string,
  deps?: AdminHandlerDeps,
): Promise<Response> {
  const guard = await guardAdmin(request, true, deps);
  if (!guard.ok) return guard.response;
  try {
    const result = await getDb(deps).deleteAnnouncement(id, guard.actorEmail);
    return adminJsonResponse(result, 200);
  } catch (error) {
    return mapAdminErrorResponse(error);
  }
}

export async function handleGetPublicConfig(
  _request: Request,
  deps?: Pick<AdminHandlerDeps, "db">,
): Promise<Response> {
  try {
    const config = await getDb(deps).getPublicConfig();
    // Enforce zero ad exposure in public payload regardless of backing source.
    const safePayload: PublicConfigResponse = {
      configured: config.configured,
      adsEnabled: false,
      settings: config.settings,
      trains: config.trains,
      announcements: config.announcements,
      fetchedAt: config.fetchedAt,
    };
    const headers = new Headers({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      Pragma: "no-cache",
      "X-Content-Type-Options": "nosniff",
    });
    return new Response(JSON.stringify(safePayload), { status: 200, headers });
  } catch {
    return adminJsonResponse(
      { error: "Unable to load public configuration.", code: "PUBLIC_CONFIG_ERROR" },
      500,
    );
  }
}
