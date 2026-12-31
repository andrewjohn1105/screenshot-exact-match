import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  BarChart3,
  LayoutDashboard,
  LogOut,
  Megaphone,
  MonitorPlay,
  RefreshCw,
  Settings,
  Shield,
  SlidersHorizontal,
  TrainFront,
  WifiOff,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Logo } from "@/components/railkural/Logo";
import { Button } from "@/components/ui/button";
import {
  AdminClientError,
  fetchAdminAds,
  fetchAdminAnnouncements,
  fetchAdminOverview,
  fetchAdminSettings,
  fetchAdminTrains,
} from "@/lib/railkural/admin-client";
import {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_PUBLIC_SETTINGS,
  type AdminOverviewResponse,
  type AdvertisementRecord,
  type ManagedTrainRecord,
  type WebsiteAnnouncementRecord,
  type WebsiteSettingsRecord,
} from "@/lib/railkural/admin-types";
import { signOut, type AuthSession, type AuthUser } from "@/lib/railkural/auth-client";

import { AdminAccountSection } from "./AdminAccountSection";
import { AdminAdsSection } from "./AdminAdsSection";
import { AdminAnalyticsSection } from "./AdminAnalyticsSection";
import { AdminAnnouncementsSection } from "./AdminAnnouncementsSection";
import { AdminGeneralSettingsSection } from "./AdminGeneralSettingsSection";
import { AdminOverviewSection } from "./AdminOverviewSection";
import { AdminTrainsSection } from "./AdminTrainsSection";
import { AdminWebsiteControlsSection } from "./AdminWebsiteControlsSection";

export type AdminSectionId =
  | "overview"
  | "trains"
  | "controls"
  | "ads"
  | "announcements"
  | "analytics"
  | "settings"
  | "account";

const ADMIN_NAV: ReadonlyArray<{
  id: AdminSectionId;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "trains", label: "Train Management", icon: TrainFront },
  { id: "controls", label: "Website Controls", icon: SlidersHorizontal },
  { id: "ads", label: "Advertisement Manager", icon: MonitorPlay },
  { id: "announcements", label: "Website Announcements", icon: Megaphone },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "settings", label: "General Settings", icon: Settings },
  { id: "account", label: "Admin Account", icon: Shield },
];

const EMPTY_SETTINGS: WebsiteSettingsRecord = {
  ...DEFAULT_PUBLIC_SETTINGS,
  features: { ...DEFAULT_FEATURE_FLAGS },
  updatedBy: null,
  version: 0,
};

interface AdminDashboardProps {
  user: AuthUser;
  session: AuthSession;
  initialSection?: AdminSectionId;
}

export function AdminDashboard({
  user,
  session,
  initialSection = "overview",
}: AdminDashboardProps) {
  const navigate = useNavigate();
  const [section, setSection] = useState<AdminSectionId>(initialSection);
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [trains, setTrains] = useState<ManagedTrainRecord[]>([]);
  const [settings, setSettings] = useState<WebsiteSettingsRecord>(EMPTY_SETTINGS);
  const [advertisements, setAdvertisements] = useState<AdvertisementRecord[]>([]);
  const [announcements, setAnnouncements] = useState<WebsiteAnnouncementRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine === false : false,
  );
  const refreshSequence = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const refreshAll = useCallback(async () => {
    const requestSequence = ++refreshSequence.current;
    const isLatestRequest = () => requestSequence === refreshSequence.current;

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setIsOffline(true);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMessage(null);
    try {
      const ov = await fetchAdminOverview();
      if (!isLatestRequest()) return;
      setOverview(ov);

      if (!ov.databaseConfigured) {
        setTrains([]);
        setAdvertisements([]);
        setAnnouncements([]);
        setSettings(EMPTY_SETTINGS);
        return;
      }

      const results = await Promise.allSettled([
        fetchAdminTrains(),
        fetchAdminSettings(),
        fetchAdminAds(),
        fetchAdminAnnouncements(),
      ]);
      if (!isLatestRequest()) return;

      const rejected = results.filter(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      );
      if (
        rejected.some(
          (result) => result.reason instanceof AdminClientError && result.reason.status === 401,
        )
      ) {
        void navigate({ to: "/admin/login" });
        return;
      }

      const [trainsResult, settingsResult, adsResult, announcementsResult] = results;
      if (trainsResult.status === "fulfilled") setTrains(trainsResult.value);
      if (settingsResult.status === "fulfilled") setSettings(settingsResult.value);
      if (adsResult.status === "fulfilled") setAdvertisements(adsResult.value);
      if (announcementsResult.status === "fulfilled") {
        setAnnouncements(announcementsResult.value);
      }

      if (rejected.length > 0) {
        const messages = rejected.map(({ reason }) =>
          reason instanceof AdminClientError
            ? reason.message
            : "One or more administrator sections could not be loaded.",
        );
        setErrorMessage([...new Set(messages)].join(" "));
      }
    } catch (error) {
      if (!isLatestRequest()) return;
      if (error instanceof AdminClientError && error.status === 401) {
        void navigate({ to: "/admin/login" });
        return;
      }
      setErrorMessage(
        error instanceof AdminClientError
          ? error.message
          : "Unable to load administrator data right now.",
      );
    } finally {
      if (isLatestRequest()) setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    void refreshAll();
    return () => {
      refreshSequence.current += 1;
    };
  }, [refreshAll]);

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await signOut();
      void navigate({ to: "/admin/login" });
    } catch {
      toast.error("Could not sign out right now. Please try again.");
      setSigningOut(false);
    }
  };

  const databaseConfigured = overview?.databaseConfigured ?? false;

  return (
    <div className="min-h-screen bg-black text-foreground lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-screen flex-col border-r border-border bg-card lg:flex">
        <div className="border-b border-border px-4 py-4">
          <Link
            to="/admin"
            className="block rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
          >
            <Logo className="h-12 w-auto" />
          </Link>
          <p className="mt-2 font-mono text-[10px] font-semibold tracking-[0.18em] text-primary uppercase">
            Admin Control Center
          </p>
        </div>

        <nav
          aria-label="Admin dashboard navigation"
          className="flex flex-1 flex-col gap-1 overflow-y-auto p-3"
        >
          {ADMIN_NAV.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => setSection(item.id)}
                className={`flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-left text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden ${
                  active
                    ? "border-primary/60 bg-secondary font-medium text-primary"
                    : "border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground"
                }`}
              >
                <item.icon className="size-4 shrink-0" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
          <button
            type="button"
            disabled={signingOut}
            onClick={() => void handleLogout()}
            className="mt-auto flex cursor-pointer items-center gap-3 rounded-md border border-transparent px-3 py-2 text-left text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden disabled:opacity-50"
          >
            <LogOut className="size-4 shrink-0" aria-hidden="true" />
            {signingOut ? "Logging out..." : "Logout"}
          </button>
        </nav>

        <div className="border-t border-border p-4 text-[11px] text-muted-foreground">
          <p className="truncate font-mono text-white">{user.email}</p>
          <Link
            to="/"
            className="mt-2 inline-flex items-center gap-1.5 text-primary underline-offset-4 hover:underline"
          >
            <ArrowLeft className="size-3" aria-hidden="true" />
            Public Website
          </Link>
        </div>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-col">
        <header className="sticky top-0 z-20 border-b border-border bg-card px-4 py-3 sm:px-6 lg:hidden">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="font-mono text-[10px] font-semibold tracking-[0.16em] text-primary uppercase">
                RailKural Admin
              </p>
              <p className="font-display text-base font-semibold text-white">Control Center</p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={signingOut}
              onClick={() => void handleLogout()}
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              Logout
            </Button>
          </div>
          <nav
            aria-label="Mobile admin navigation"
            className="mt-3 flex gap-1 overflow-x-auto pb-1"
          >
            {ADMIN_NAV.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={section === item.id ? "page" : undefined}
                onClick={() => setSection(item.id)}
                className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs whitespace-nowrap ${
                  section === item.id
                    ? "border-primary/60 bg-secondary font-medium text-primary"
                    : "border-border text-muted-foreground"
                }`}
              >
                <item.icon className="size-3.5" aria-hidden="true" />
                {item.label}
              </button>
            ))}
          </nav>
        </header>

        <main
          id="main-content"
          className="mx-auto w-full max-w-[1440px] flex-1 space-y-5 p-4 sm:p-6 lg:p-8"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div>
              <p className="font-mono text-[11px] font-medium tracking-[0.16em] text-primary uppercase">
                Private Control Center
              </p>
              <h1 className="font-display text-2xl font-semibold text-white">
                {ADMIN_NAV.find((n) => n.id === section)?.label ?? "Overview"}
              </h1>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loading || isOffline}
                onClick={() => void refreshAll()}
              >
                <RefreshCw
                  className={`size-3.5 ${loading ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                Refresh
              </Button>
            </div>
          </div>

          {isOffline ? (
            <div
              role="alert"
              data-testid="admin-offline-banner"
              className="flex items-center gap-2.5 rounded-xl border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-red-200"
            >
              <WifiOff className="size-4 shrink-0 text-destructive" aria-hidden="true" />
              <span>
                You are offline. Administrator actions require a live connection and have been
                disabled until you reconnect.
              </span>
            </div>
          ) : null}

          {errorMessage ? (
            <div
              role="alert"
              className="rounded-xl border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-red-200"
            >
              {errorMessage}
            </div>
          ) : null}

          {section === "overview" ? (
            <AdminOverviewSection
              overview={overview}
              loading={loading}
              onNavigate={(target) => setSection(target)}
            />
          ) : null}

          {section === "trains" ? (
            <AdminTrainsSection
              trains={trains}
              databaseConfigured={databaseConfigured}
              isOffline={isOffline}
              onRefresh={refreshAll}
            />
          ) : null}

          {section === "controls" ? (
            <AdminWebsiteControlsSection
              settings={settings}
              databaseConfigured={databaseConfigured}
              isOffline={isOffline}
              onSaved={(next) => {
                setSettings(next);
                void refreshAll();
              }}
            />
          ) : null}

          {section === "ads" ? (
            <AdminAdsSection
              advertisements={advertisements}
              databaseConfigured={databaseConfigured}
              isOffline={isOffline}
              onRefresh={refreshAll}
            />
          ) : null}

          {section === "announcements" ? (
            <AdminAnnouncementsSection
              announcements={announcements}
              databaseConfigured={databaseConfigured}
              isOffline={isOffline}
              onRefresh={refreshAll}
            />
          ) : null}

          {section === "analytics" ? <AdminAnalyticsSection /> : null}

          {section === "settings" ? (
            <AdminGeneralSettingsSection
              settings={settings}
              databaseConfigured={databaseConfigured}
              isOffline={isOffline}
              onSaved={(next) => {
                setSettings(next);
                void refreshAll();
              }}
            />
          ) : null}

          {section === "account" ? <AdminAccountSection user={user} session={session} /> : null}
        </main>
      </div>
    </div>
  );
}
