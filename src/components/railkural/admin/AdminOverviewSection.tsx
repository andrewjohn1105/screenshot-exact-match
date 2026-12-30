import {
  Activity,
  AlertTriangle,
  Database,
  Megaphone,
  SlidersHorizontal,
  TrainFront,
} from "lucide-react";

import type { AdminOverviewResponse } from "@/lib/railkural/admin-types";

interface AdminOverviewSectionProps {
  overview: AdminOverviewResponse | null;
  loading: boolean;
  onNavigate: (section: "trains" | "controls" | "ads" | "announcements" | "analytics") => void;
}

export function AdminOverviewSection({ overview, loading, onNavigate }: AdminOverviewSectionProps) {
  if (loading && !overview) {
    return (
      <div className="rounded-xl border border-border bg-card p-6 font-mono text-xs text-muted-foreground">
        Loading overview...
      </div>
    );
  }

  const stats = overview?.stats;
  const dbReady = overview?.databaseConfigured ?? false;

  const cards = [
    {
      label: "Managed Trains",
      value: stats?.totalTrains ?? 0,
      detail: `${stats?.publishedTrains ?? 0} published · ${stats?.draftTrains ?? 0} draft`,
      icon: TrainFront,
      target: "trains" as const,
    },
    {
      label: "Website Features",
      value: `${stats?.activeFeatures ?? 9}/9`,
      detail: `${stats?.disabledFeatures ?? 0} disabled`,
      icon: SlidersHorizontal,
      target: "controls" as const,
    },
    {
      label: "Active Notices",
      value: stats?.activeAnnouncements ?? 0,
      detail: `${stats?.totalAnnouncements ?? 0} total announcements`,
      icon: Megaphone,
      target: "announcements" as const,
    },
    {
      label: "Ad Campaigns",
      value: stats?.totalAds ?? 0,
      detail: `${stats?.draftAds ?? 0} draft · ${stats?.scheduledAds ?? 0} scheduled · public off`,
      icon: Activity,
      target: "ads" as const,
    },
  ];

  return (
    <div className="space-y-6">
      {!dbReady ? (
        <div
          role="alert"
          data-testid="db-not-configured-banner"
          className="flex items-start gap-3 rounded-xl border border-primary/50 bg-primary/10 px-4 py-3.5 text-sm text-amber-100"
        >
          <Database className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold text-white">Neon database URL is not configured yet</p>
            <p className="text-xs leading-relaxed text-amber-100/90">
              Add <code className="rounded bg-black/60 px-1.5 py-0.5 font-mono">DATABASE_URL</code>{" "}
              in server environment variables and restart the server to activate persistent admin
              storage. Ensure{" "}
              <code className="rounded bg-black/60 px-1.5 py-0.5 font-mono">DATABASE_URL</code> and{" "}
              <code className="rounded bg-black/60 px-1.5 py-0.5 font-mono">
                NEON_AUTH_BASE_URL
              </code>{" "}
              belong to matching Neon resources for the target environment. No data is fabricated
              while disconnected.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => onNavigate(card.target)}
            className="cursor-pointer rounded-xl border border-border bg-card p-5 text-left transition-colors hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                {card.label}
              </p>
              <card.icon className="size-4 text-primary" aria-hidden="true" />
            </div>
            <p className="mt-3 font-display text-3xl font-semibold text-white tabular-nums">
              {card.value}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{card.detail}</p>
          </button>
        ))}
      </div>

      <section className="rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">Recent Admin Activity</h2>
            <p className="text-xs text-muted-foreground">
              Audit trail of administrator changes recorded in Neon PostgreSQL.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
            <AlertTriangle className="size-3.5 text-primary" aria-hidden="true" />
            Public ads remain disabled
          </span>
        </div>

        {!overview?.recentActivity.length ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {dbReady
              ? "No administrator actions have been recorded yet."
              : "Activity logs will appear once DATABASE_URL is configured on the server."}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {overview.recentActivity.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="font-medium text-white">{item.summary}</p>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {item.action} · {item.actorEmail}
                  </p>
                </div>
                <time
                  dateTime={item.createdAt}
                  className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums"
                >
                  {new Date(item.createdAt).toLocaleString()}
                </time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
