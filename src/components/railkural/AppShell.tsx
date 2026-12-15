import { Link } from "@tanstack/react-router";
import {
  BookmarkCheck,
  History,
  Info,
  LayoutDashboard,
  ListOrdered,
  MessageSquarePlus,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Zap,
} from "lucide-react";
import type { ReactNode } from "react";

import { Logo } from "./Logo";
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
              ? "flex shrink-0 items-center gap-2 rounded-full border border-transparent px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground data-[status=active]:border-primary/50 data-[status=active]:bg-primary/15 data-[status=active]:text-primary"
              : "flex items-center gap-3 rounded-lg border-l-2 border-transparent px-3 py-2.5 text-sm text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground data-[status=active]:border-primary data-[status=active]:bg-sidebar-accent data-[status=active]:font-medium data-[status=active]:text-sidebar-foreground"
          }
        >
          <item.icon className="size-4 shrink-0" aria-hidden="true" />
          {item.label}
        </Link>
      ))}
    </>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-screen flex-col border-r border-sidebar-border bg-sidebar lg:flex">
        <div className="border-b border-sidebar-border p-5">
          <Link to="/" aria-label="RailKural home">
            <Logo />
          </Link>
        </div>
        <nav aria-label="Sections" className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
          <NavLinks compact={false} />
        </nav>
        <div className="border-t border-sidebar-border p-4 text-xs leading-relaxed text-muted-foreground">
          <p className="flex items-center gap-2 font-medium text-foreground">
            <span className="size-2 rounded-full bg-go" /> Phase 1 · Script simulator
          </p>
          <p className="mt-2">Independent project. Not affiliated with Indian Railways.</p>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 border-b bg-sidebar/95 backdrop-blur-sm lg:hidden">
          <div className="px-4 py-3">
            <Link to="/" aria-label="RailKural home">
              <Logo />
            </Link>
          </div>
          <nav aria-label="Sections" className="flex gap-1 overflow-x-auto px-3 pb-3">
            <NavLinks compact />
          </nav>
        </header>

        <div className="border-b bg-panel px-4 py-2 text-xs text-muted-foreground sm:px-6 lg:px-8">
          <span className="font-medium text-primary">Simulator only.</span> Demonstration data, no
          live train information, and no connection to Indian Railways.
        </div>

        <main className="px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <SharedPresetBanner />
          {children}
        </main>

        <footer className="border-t px-4 py-5 text-xs text-muted-foreground sm:px-6 lg:px-8">
          RailKural – The Voice of Every Station · An independent railway announcement simulator ·{" "}
          <Link to="/disclaimer" className="text-primary underline-offset-4 hover:underline">
            Disclaimer
          </Link>
        </footer>
      </div>
    </div>
  );
}
