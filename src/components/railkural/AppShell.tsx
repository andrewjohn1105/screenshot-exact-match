import { Link } from "@tanstack/react-router";
import {
  BookmarkCheck,
  Download,
  History,
  Info,
  LayoutDashboard,
  ListOrdered,
  MessageSquarePlus,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Wifi,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useOptionalPublicConfig } from "@/lib/railkural/public-config";
import { useOptionalRailKural } from "@/lib/railkural/store";

import { Logo } from "./Logo";
import { PersistentAudioBar } from "./PersistentAudioBar";
import { SharedPresetBanner } from "./SharedPresetBanner";

const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/queue", label: "Queue", icon: ListOrdered },
  { to: "/train-finder", label: "Train Finder", icon: Search },
  { to: "/quick-picks", label: "Quick Picks", icon: Zap },
  { to: "/history", label: "Announcement History", icon: History },
  { to: "/templates", label: "Saved Templates", icon: BookmarkCheck },
  { to: "/requests", label: "Requests", icon: MessageSquarePlus },
  { to: "/preferences", label: "Preferences", icon: SlidersHorizontal },
  { to: "/about", label: "About", icon: Info },
  { to: "/disclaimer", label: "Disclaimer", icon: ShieldAlert },
] as const;

function NavLinks({ compact }: { compact: boolean }) {
  return (
    <>
      {NAV.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          activeOptions={{ exact: item.to === "/" }}
          className={
            compact
              ? "flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md border border-transparent px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden data-[status=active]:border-primary/60 data-[status=active]:bg-secondary data-[status=active]:font-medium data-[status=active]:text-primary"
              : "flex items-center gap-3 whitespace-nowrap rounded-md border border-transparent px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden data-[status=active]:border-primary/50 data-[status=active]:bg-secondary data-[status=active]:font-medium data-[status=active]:text-primary"
          }
        >
          <item.icon className="size-4 shrink-0" aria-hidden="true" />
          {item.label}
        </Link>
      ))}
    </>
  );
}

function NetworkStatusPill({
  status,
  compact = false,
}: {
  status: "online" | "offline" | "reconnecting";
  compact?: boolean;
}) {
  if (status === "offline") {
    return (
      <span
        role="status"
        aria-live="polite"
        data-testid="network-status-indicator"
        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-mono text-xs font-medium text-stop"
      >
        <WifiOff className="size-3.5 shrink-0" aria-hidden="true" />
        <span>{compact ? "Offline" : "Offline · Cached playback ready"}</span>
      </span>
    );
  }
  if (status === "reconnecting") {
    return (
      <span
        role="status"
        aria-live="polite"
        data-testid="network-status-indicator"
        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-mono text-xs font-medium text-primary"
      >
        <RefreshCw className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
        <span>Reconnecting...</span>
      </span>
    );
  }
  return (
    <span
      role="status"
      aria-live="polite"
      data-testid="network-status-indicator"
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-mono text-xs font-medium text-go"
    >
      <Wifi className="size-3.5 shrink-0" aria-hidden="true" />
      <span>Online</span>
    </span>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const store = useOptionalRailKural();
  const publicConfig = useOptionalPublicConfig();
  const networkStatus = store?.pwaStatus.networkStatus ?? "online";
  const pwaStatus = store?.pwaStatus;
  const visibleNotices = publicConfig
    ? publicConfig.announcements.filter((n) => !publicConfig.dismissedNoticeIds.has(n.id))
    : [];
  const showMaintenanceBanner = Boolean(
    publicConfig?.settings.maintenanceMode ||
    publicConfig?.settings.publicWebsiteStatus === "maintenance",
  );
  const publicSiteNotice = publicConfig?.settings.publicWebsiteNotice?.trim() ?? "";
  const showCachedConfigNotice = Boolean(
    publicConfig?.isUsingCachedData && networkStatus === "offline",
  );
  const isPlaybackBusy = store
    ? store.playbackState.status !== "idle" || store.activeQueueItemId !== null
    : false;

  const showInstallBanner = Boolean(
    store &&
    pwaStatus &&
    !pwaStatus.isStandalone &&
    !pwaStatus.installDismissed &&
    (pwaStatus.canInstallPrompt || pwaStatus.isIosSafari),
  );

  const showUpdateBanner = Boolean(
    store &&
    pwaStatus &&
    (pwaStatus.updateStatus === "available" || pwaStatus.updateStatus === "deferred"),
  );

  const handleInstall = async () => {
    if (!store) return;
    const outcome = await store.promptInstallPwa();
    if (outcome === "accepted") {
      toast.success("RailKural installed for quick launch.");
    }
  };

  const handleApplyUpdate = () => {
    if (!store) return;
    const res = store.applyAppUpdate();
    if (!res.applied && res.reason) {
      toast.info(res.reason);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-primary-foreground focus:ring-2 focus:ring-ring focus:outline-hidden"
      >
        Skip to main content
      </a>
      <aside className="sticky top-0 hidden h-screen flex-col border-r border-border bg-background lg:flex">
        <div className="border-b border-border px-3 py-3">
          <Link
            to="/"
            aria-label="RailKural home"
            className="block rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
          >
            <Logo className="w-full max-w-[232px]" />
          </Link>
        </div>
        <nav
          aria-label="Primary navigation"
          className="flex flex-1 flex-col gap-1 overflow-y-auto p-3"
        >
          <NavLinks compact={false} />
        </nav>
        <div className="border-t border-border bg-card p-4 text-xs leading-relaxed text-muted-foreground">
          <p className="font-medium text-foreground">Offline Ready · PWA</p>
          <div className="mt-2">
            <NetworkStatusPill status={networkStatus} />
          </div>
          <p className="mt-2">Independent project. Not affiliated with Indian Railways.</p>
        </div>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-col bg-background">
        <header className="sticky top-0 z-30 border-b border-border bg-background lg:hidden">
          <div className="flex items-center justify-between gap-2 px-3 py-2 sm:px-6 sm:py-2.5">
            <Link
              to="/"
              aria-label="RailKural home"
              className="block min-w-0 shrink rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <Logo className="h-16 w-auto sm:h-[72px]" />
            </Link>
            <NetworkStatusPill status={networkStatus} compact />
          </div>
          <nav
            aria-label="Mobile navigation"
            className="flex scroll-px-4 gap-1 overflow-x-auto px-4 pb-3 sm:px-6"
          >
            <NavLinks compact />
          </nav>
        </header>

        <div className="border-b border-border bg-card px-4 py-2 text-xs text-muted-foreground sm:px-6 lg:px-8">
          <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-2">
            <span className="min-w-0">
              <span className="font-medium text-primary">Simulator only.</span> Demonstration data,
              no live train information, and no connection to Indian Railways.
            </span>
            <div className="hidden items-center gap-3 lg:flex">
              {!showInstallBanner && pwaStatus?.canInstallPrompt && !pwaStatus?.isStandalone ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => void handleInstall()}
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  Install App
                </Button>
              ) : null}
              <NetworkStatusPill status={networkStatus} compact />
            </div>
          </div>
        </div>

        {showInstallBanner && (pwaStatus?.canInstallPrompt || pwaStatus?.isIosSafari) ? (
          <div
            data-testid="pwa-install-banner"
            className="border-b border-border bg-secondary px-4 py-2.5 text-xs text-muted-foreground sm:px-6 lg:px-8"
          >
            <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                {pwaStatus.canInstallPrompt ? (
                  <span>
                    Install <strong className="text-foreground">RailKural</strong> on your device
                    for standalone window launch and offline access to cached scripts and
                    announcements.
                  </span>
                ) : (
                  <span>
                    On iOS Safari, tap <strong className="text-foreground">Share</strong> then{" "}
                    <strong className="text-foreground">Add to Home Screen</strong> to install
                    RailKural.
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {pwaStatus.canInstallPrompt ? (
                  <Button
                    type="button"
                    size="sm"
                    data-testid="pwa-install-btn"
                    onClick={() => void handleInstall()}
                  >
                    <Download className="size-3.5" aria-hidden="true" />
                    Install RailKural
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-7"
                  aria-label="Dismiss install banner"
                  onClick={() => store?.dismissInstallPrompt()}
                >
                  <X className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {showUpdateBanner ? (
          <div
            role="status"
            data-testid="pwa-update-banner"
            className="border-b border-primary/50 bg-card px-4 py-2.5 text-xs sm:px-6 lg:px-8"
          >
            <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 font-medium text-foreground">
                {isPlaybackBusy || pwaStatus?.updateStatus === "deferred"
                  ? "App update downloaded — update reload is paused until announcement playback finishes."
                  : "A newer version of RailKural is ready to install without clearing cached audio."}
              </p>
              <Button
                type="button"
                size="sm"
                variant={isPlaybackBusy ? "outline" : "default"}
                disabled={isPlaybackBusy}
                data-testid="pwa-apply-update-btn"
                onClick={handleApplyUpdate}
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                {isPlaybackBusy ? "Waiting for audio..." : "Update & Reload"}
              </Button>
            </div>
          </div>
        ) : null}

        {showMaintenanceBanner ? (
          <div
            role="status"
            data-testid="maintenance-mode-banner"
            className="border-b border-primary/60 bg-primary/10 px-4 py-2.5 text-xs text-foreground sm:px-6 lg:px-8"
          >
            <div className="mx-auto flex w-full max-w-[1600px] items-center justify-between gap-2">
              <p className="font-medium">
                <span className="text-primary">Maintenance mode:</span>{" "}
                {publicSiteNotice ||
                  "Scheduled maintenance is underway. Simulator playback remains available where cached."}
              </p>
            </div>
          </div>
        ) : publicSiteNotice ? (
          <div
            role="status"
            data-testid="public-site-notice-banner"
            className="border-b border-border bg-secondary px-4 py-2 text-xs text-foreground sm:px-6 lg:px-8"
          >
            <div className="mx-auto w-full max-w-[1600px]">{publicSiteNotice}</div>
          </div>
        ) : null}

        {visibleNotices.length > 0 ? (
          <div
            data-testid="website-announcements-region"
            className="border-b border-border bg-card px-4 py-2.5 text-xs sm:px-6 lg:px-8"
          >
            <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-2">
              {visibleNotices.map((notice) => (
                <div
                  key={notice.id}
                  role="status"
                  data-testid={`website-announcement-${notice.id}`}
                  className="flex items-start justify-between gap-3 rounded-md border border-border bg-background px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">
                      <span className="mr-2 font-mono text-[10px] font-semibold tracking-wider text-primary uppercase">
                        {notice.noticeType.replace("_", " ")}
                      </span>
                      {notice.title}
                    </p>
                    <p className="mt-0.5 leading-relaxed text-muted-foreground">{notice.content}</p>
                  </div>
                  {notice.dismissible ? (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-6 shrink-0"
                      aria-label={`Dismiss announcement ${notice.title}`}
                      onClick={() => publicConfig?.dismissNotice(notice.id)}
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {showCachedConfigNotice ? (
          <div
            role="status"
            data-testid="cached-config-notice"
            className="border-b border-border bg-secondary px-4 py-1.5 text-[11px] text-muted-foreground sm:px-6 lg:px-8"
          >
            <div className="mx-auto w-full max-w-[1600px]">
              Showing cached public train data and website settings while offline
              {publicConfig?.lastSyncedAt
                ? ` (last synced ${new Date(publicConfig.lastSyncedAt).toLocaleString()}).`
                : "."}
            </div>
          </div>
        ) : null}

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 outline-hidden sm:px-6 lg:px-8 lg:py-8"
        >
          <SharedPresetBanner />
          {children}
        </main>

        <footer className="border-t border-border bg-background px-4 py-5 text-xs text-muted-foreground sm:px-6 lg:px-8">
          <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-2">
            <Link
              to="/"
              aria-label="RailKural home"
              className="inline-block w-fit rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <Logo className="h-12 w-auto sm:h-14" />
            </Link>
            <p className="leading-relaxed">
              RailKural – The Voice of Every Station · An independent railway announcement simulator
              ·{" "}
              <Link
                to="/contact"
                className="rounded-sm text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                Contact Us
              </Link>{" "}
              <span aria-hidden="true" className="text-border">
                ·
              </span>{" "}
              <Link
                to="/disclaimer"
                className="rounded-sm text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                Disclaimer
              </Link>
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-relaxed text-muted-foreground">
              <span>
                Created &amp; Administered by{" "}
                <span className="font-medium text-foreground">Andrew</span>
              </span>
              <span aria-hidden="true" className="text-border">
                ·
              </span>
              <a
                href="https://www.instagram.com/drizzlingwind/"
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                @drizzlingwind
              </a>
              <span aria-hidden="true" className="text-border">
                ·
              </span>
              <span>Made in Tamil Nadu, India</span>
              <span aria-hidden="true" className="text-border">
                ·
              </span>
              <span className="text-foreground/90">Made by a RailFan, made for a Rail Fan</span>
            </div>
          </div>
        </footer>

        <PersistentAudioBar />
      </div>
    </div>
  );
}
