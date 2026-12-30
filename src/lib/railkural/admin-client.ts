import type {
  AdminOverviewResponse,
  AdvertisementInput,
  AdvertisementPatch,
  AdvertisementRecord,
  ManagedTrainInput,
  ManagedTrainPatch,
  ManagedTrainRecord,
  PublicConfigResponse,
  WebsiteAnnouncementInput,
  WebsiteAnnouncementPatch,
  WebsiteAnnouncementRecord,
  WebsiteSettingsRecord,
  WebsiteSettingsUpdateInput,
} from "./admin-types";

export class AdminClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "AdminClientError";
    this.status = status;
    this.code = code;
  }
}

async function requestAdminJson<T>(
  url: string,
  options?: { method?: string; body?: unknown; signal?: AbortSignal },
): Promise<T> {
  const method = options?.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  const init: RequestInit = {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers,
  };
  if (options?.body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }
  if (options?.signal) {
    init.signal = options.signal;
  }

  const response = await fetch(url, init);
  if (!response.ok) {
    let message = "Request failed. Please try again.";
    let code = "ADMIN_REQUEST_FAILED";
    try {
      const data = (await response.json()) as { error?: unknown; code?: unknown };
      if (typeof data.error === "string" && data.error.trim()) {
        message = data.error;
      }
      if (typeof data.code === "string" && data.code.trim()) {
        code = data.code;
      }
    } catch {
      // Keep fallback message.
    }
    throw new AdminClientError(message, response.status, code);
  }
  return (await response.json()) as T;
}

export function fetchAdminOverview(signal?: AbortSignal): Promise<AdminOverviewResponse> {
  return requestAdminJson<AdminOverviewResponse>("/api/admin/overview", {
    ...(signal ? { signal } : {}),
  });
}

export async function fetchAdminTrains(signal?: AbortSignal): Promise<ManagedTrainRecord[]> {
  const data = await requestAdminJson<{ trains: ManagedTrainRecord[] }>("/api/admin/trains", {
    ...(signal ? { signal } : {}),
  });
  return data.trains;
}

export async function createAdminTrain(input: ManagedTrainInput): Promise<ManagedTrainRecord> {
  const data = await requestAdminJson<{ train: ManagedTrainRecord }>("/api/admin/trains", {
    method: "POST",
    body: input,
  });
  return data.train;
}

export async function updateAdminTrain(
  id: string,
  patch: ManagedTrainPatch,
): Promise<ManagedTrainRecord> {
  const data = await requestAdminJson<{ train: ManagedTrainRecord }>(
    `/api/admin/trains/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: patch,
    },
  );
  return data.train;
}

export function deleteAdminTrain(id: string): Promise<{ deleted: true; id: string }> {
  return requestAdminJson<{ deleted: true; id: string }>(
    `/api/admin/trains/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export async function fetchAdminSettings(signal?: AbortSignal): Promise<WebsiteSettingsRecord> {
  const data = await requestAdminJson<{ settings: WebsiteSettingsRecord }>("/api/admin/settings", {
    ...(signal ? { signal } : {}),
  });
  return data.settings;
}

export async function saveAdminSettings(
  input: WebsiteSettingsUpdateInput,
): Promise<WebsiteSettingsRecord> {
  const data = await requestAdminJson<{ settings: WebsiteSettingsRecord }>("/api/admin/settings", {
    method: "PUT",
    body: input,
  });
  return data.settings;
}

export async function fetchAdminAds(signal?: AbortSignal): Promise<AdvertisementRecord[]> {
  const data = await requestAdminJson<{ advertisements: AdvertisementRecord[] }>("/api/admin/ads", {
    ...(signal ? { signal } : {}),
  });
  return data.advertisements;
}

export async function createAdminAd(input: AdvertisementInput): Promise<AdvertisementRecord> {
  const data = await requestAdminJson<{ advertisement: AdvertisementRecord }>("/api/admin/ads", {
    method: "POST",
    body: input,
  });
  return data.advertisement;
}

export async function updateAdminAd(
  id: string,
  patch: AdvertisementPatch,
): Promise<AdvertisementRecord> {
  const data = await requestAdminJson<{ advertisement: AdvertisementRecord }>(
    `/api/admin/ads/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: patch,
    },
  );
  return data.advertisement;
}

export function deleteAdminAd(id: string): Promise<{ deleted: true; id: string }> {
  return requestAdminJson<{ deleted: true; id: string }>(
    `/api/admin/ads/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export async function fetchAdminAnnouncements(
  signal?: AbortSignal,
): Promise<WebsiteAnnouncementRecord[]> {
  const data = await requestAdminJson<{ announcements: WebsiteAnnouncementRecord[] }>(
    "/api/admin/announcements",
    { ...(signal ? { signal } : {}) },
  );
  return data.announcements;
}

export async function createAdminAnnouncement(
  input: WebsiteAnnouncementInput,
): Promise<WebsiteAnnouncementRecord> {
  const data = await requestAdminJson<{ announcement: WebsiteAnnouncementRecord }>(
    "/api/admin/announcements",
    {
      method: "POST",
      body: input,
    },
  );
  return data.announcement;
}

export async function updateAdminAnnouncement(
  id: string,
  patch: WebsiteAnnouncementPatch,
): Promise<WebsiteAnnouncementRecord> {
  const data = await requestAdminJson<{ announcement: WebsiteAnnouncementRecord }>(
    `/api/admin/announcements/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: patch,
    },
  );
  return data.announcement;
}

export function deleteAdminAnnouncement(id: string): Promise<{ deleted: true; id: string }> {
  return requestAdminJson<{ deleted: true; id: string }>(
    `/api/admin/announcements/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export function fetchPublicConfig(signal?: AbortSignal): Promise<PublicConfigResponse> {
  return requestAdminJson<PublicConfigResponse>("/api/public/config", {
    ...(signal ? { signal } : {}),
  });
}
