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
              ? "flex shrink-0 items-center gap-2 rounded-full border border-transparent px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden data-[status=active]:border-primary/50 data-[status=active]:bg-primary/15 data-[status=active]:text-primary"
              : "flex items-center gap-3 rounded-lg border-l-2 border-transparent px-3 py-2.5 text-sm text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden data-[status=active]:border-primary data-[status=active]:bg-sidebar-accent data-[status=active]:font-medium data-[status=active]:text-sidebar-foreground"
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
        data-testid="network-status-indicator"
        className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-stop"
      >
        <WifiOff className="size-3.5 shrink-0" aria-hidden="true" />
        <span>{compact ? "Offline" : "Offline · Cached playback ready"}</span>
      </span>
    );
  }
  if (status === "reconnecting") {
    return (
      <span
        data-testid="network-status-indicator"
        className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-primary"
      >
        <RefreshCw className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
        <span>Reconnecting...</span>
      </span>
    );
  }
  return (
    <span
      data-testid="network-status-indicator"
      className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-go"
    >
      <Wifi className="size-3.5 shrink-0" aria-hidden="true" />
      <span>Online</span>
    </span>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const store = useOptionalRailKural();
  const networkStatus = store?.pwaStatus.networkStatus ?? "online";
  const pwaStatus = store?.pwaStatus;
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
    <div className="min-h-screen lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-primary-foreground focus:ring-2 focus:ring-ring focus:outline-hidden"
      >
        Skip to main content
      </a>
      <aside className="sticky top-0 hidden h-screen flex-col border-r border-sidebar-border bg-sidebar lg:flex">
        <div className="border-b border-sidebar-border p-5">
          <Link
            to="/"
            aria-label="RailKural home"
            className="inline-block rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
          >
            <Logo />
          </Link>
        </div>
        <nav
          aria-label="Primary navigation"
          className="flex flex-1 flex-col gap-1 overflow-y-auto p-3"
        >
          <NavLinks compact={false} />
        </nav>
        <div className="border-t border-sidebar-border p-4 text-xs leading-relaxed text-muted-foreground">
          <p className="flex items-center justify-between gap-2 font-medium text-foreground">
            <span className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-go" aria-hidden="true" /> Offline Ready · PWA
            </span>
          </p>
          <div className="mt-2">
            <NetworkStatusPill status={networkStatus} />
          </div>
          <p className="mt-2">Independent project. Not affiliated with Indian Railways.</p>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 border-b bg-sidebar/95 backdrop-blur-sm lg:hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <Link
              to="/"
              aria-label="RailKural home"
              className="inline-block rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <Logo />
            </Link>
            <NetworkStatusPill status={networkStatus} compact />
          </div>
          <nav aria-label="Mobile navigation" className="flex gap-1 overflow-x-auto px-3 pb-3">
            <NavLinks compact />
          </nav>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-panel px-4 py-2 text-xs text-muted-foreground sm:px-6 lg:px-8">
          <span>
            <span className="font-medium text-primary">Simulator only.</span> Demonstration data, no
            live train information, and no connection to Indian Railways.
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

        {showInstallBanner && (pwaStatus?.canInstallPrompt || pwaStatus?.isIosSafari) ? (
          <div
            data-testid="pwa-install-banner"
            className="flex flex-wrap items-center justify-between gap-3 border-b bg-secondary/40 px-4 py-2.5 text-xs sm:px-6 lg:px-8"
          >
            <div className="min-w-0">
              {pwaStatus.canInstallPrompt ? (
                <span>
                  Install <strong className="text-foreground">RailKural</strong> on your device for
                  standalone window launch and offline access to cached scripts and announcements.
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
        ) : null}

        {showUpdateBanner ? (
          <div
            role="status"
            data-testid="pwa-update-banner"
            className="flex flex-wrap items-center justify-between gap-3 border-b border-primary/40 bg-primary/10 px-4 py-2.5 text-xs sm:px-6 lg:px-8"
          >
            <p className="font-medium text-foreground">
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
        ) : null}

        <main
          id="main-content"
          tabIndex={-1}
          className="px-4 py-6 outline-hidden sm:px-6 lg:px-8 lg:py-8"
        >
          <SharedPresetBanner />
          {children}
        </main>

        <footer className="border-t px-4 py-5 text-xs text-muted-foreground sm:px-6 lg:px-8">
          RailKural – The Voice of Every Station · An independent railway announcement simulator ·{" "}
          <Link
            to="/disclaimer"
            className="rounded-sm text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
          >
            Disclaimer
          </Link>
        </footer>

        <PersistentAudioBar />
      </div>
    </div>
  );
}
