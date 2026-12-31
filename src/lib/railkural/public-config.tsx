import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { fetchPublicConfig } from "./admin-client";
import {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_PUBLIC_SETTINGS,
  isAnnouncementActiveAt,
  type PublicConfigResponse,
  type PublicWebsiteSettings,
  type WebsiteAnnouncementPublic,
} from "./admin-types";
import type { SampleTrain } from "./types";

// Separate cache key dedicated strictly to public published config.
// Never modifies or clears existing user RailKural localStorage keys.
export const PUBLIC_CONFIG_CACHE_KEY = "railkural.public-config.v1";

export interface PublicConfigContextValue {
  settings: PublicWebsiteSettings;
  publishedTrains: SampleTrain[];
  announcements: WebsiteAnnouncementPublic[];
  configured: boolean;
  loading: boolean;
  isUsingCachedData: boolean;
  lastSyncedAt: string | null;
  dismissedNoticeIds: Set<string>;
  dismissNotice: (id: string) => void;
}

const DEFAULT_VALUE: PublicConfigContextValue = {
  settings: { ...DEFAULT_PUBLIC_SETTINGS, features: { ...DEFAULT_FEATURE_FLAGS } },
  publishedTrains: [],
  announcements: [],
  configured: false,
  loading: false,
  isUsingCachedData: false,
  lastSyncedAt: null,
  dismissedNoticeIds: new Set<string>(),
  dismissNotice: () => undefined,
};

const PublicConfigContext = createContext<PublicConfigContextValue | null>(null);

function readCachedPublicConfig(): PublicConfigResponse | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PUBLIC_CONFIG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PublicConfigResponse>;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !parsed.settings ||
      !Array.isArray(parsed.trains)
    ) {
      return null;
    }
    return {
      configured: parsed.configured === true,
      adsEnabled: false,
      settings: {
        ...DEFAULT_PUBLIC_SETTINGS,
        ...parsed.settings,
        features: {
          ...DEFAULT_FEATURE_FLAGS,
          ...(parsed.settings.features ?? {}),
        },
      },
      trains: parsed.trains,
      announcements: Array.isArray(parsed.announcements) ? parsed.announcements : [],
      fetchedAt:
        typeof parsed.fetchedAt === "string" ? parsed.fetchedAt : new Date(0).toISOString(),
    };
  } catch {
    return null;
  }
}

function writeCachedPublicConfig(config: PublicConfigResponse): void {
  if (typeof window === "undefined") return;
  try {
    // Store only safe public data; never store drafts, ads, logs, or admin fields.
    const safeSnapshot: PublicConfigResponse = {
      configured: config.configured,
      adsEnabled: false,
      settings: config.settings,
      trains: config.trains,
      announcements: config.announcements,
      fetchedAt: config.fetchedAt,
    };
    window.localStorage.setItem(PUBLIC_CONFIG_CACHE_KEY, JSON.stringify(safeSnapshot));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

export function PublicConfigProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<PublicConfigResponse>(() => {
    const cached = readCachedPublicConfig();
    if (cached && cached.settings.features.pwaOfflineEnabled) return cached;
    return {
      configured: false,
      adsEnabled: false,
      settings: { ...DEFAULT_PUBLIC_SETTINGS, features: { ...DEFAULT_FEATURE_FLAGS } },
      trains: [],
      announcements: [],
      fetchedAt: new Date().toISOString(),
    };
  });
  const [loading, setLoading] = useState(true);
  const [isUsingCachedData, setIsUsingCachedData] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() => {
    const cached = readCachedPublicConfig();
    return cached && cached.settings.features.pwaOfflineEnabled ? cached.fetchedAt : null;
  });
  const [dismissedNoticeIds, setDismissedNoticeIds] = useState<Set<string>>(() => new Set());
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const intervalId = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const controller = new AbortController();

    const load = async () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        const cached = readCachedPublicConfig();
        if (cached && cached.settings.features.pwaOfflineEnabled) {
          setConfig(cached);
          setIsUsingCachedData(true);
          setLastSyncedAt(cached.fetchedAt);
        }
        setLoading(false);
        return;
      }

      try {
        const fresh = await fetchPublicConfig(controller.signal);
        if (controller.signal.aborted) return;
        setConfig(fresh);
        setIsUsingCachedData(false);
        setLastSyncedAt(fresh.fetchedAt);
        if (fresh.configured && fresh.settings.features.pwaOfflineEnabled) {
          writeCachedPublicConfig(fresh);
        }
      } catch {
        if (controller.signal.aborted) return;
        const cached = readCachedPublicConfig();
        if (cached && cached.settings.features.pwaOfflineEnabled) {
          setConfig(cached);
          setIsUsingCachedData(true);
          setLastSyncedAt(cached.fetchedAt);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void load();
    return () => controller.abort();
  }, []);

  const value = useMemo<PublicConfigContextValue>(() => {
    const activeAnnouncements = config.announcements.filter((notice) =>
      isAnnouncementActiveAt(notice, nowMs),
    );
    return {
      settings: config.settings,
      publishedTrains: config.trains,
      announcements: activeAnnouncements,
      configured: config.configured,
      loading,
      isUsingCachedData,
      lastSyncedAt,
      dismissedNoticeIds,
      dismissNotice: (id: string) => {
        setDismissedNoticeIds((prev) => {
          const next = new Set(prev);
          next.add(id);
          return next;
        });
      },
    };
  }, [config, loading, isUsingCachedData, lastSyncedAt, dismissedNoticeIds, nowMs]);

  return <PublicConfigContext.Provider value={value}>{children}</PublicConfigContext.Provider>;
}

export function useOptionalPublicConfig(): PublicConfigContextValue | null {
  return useContext(PublicConfigContext);
}

export function usePublicConfig(): PublicConfigContextValue {
  return useContext(PublicConfigContext) ?? DEFAULT_VALUE;
}
