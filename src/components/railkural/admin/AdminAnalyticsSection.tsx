import { BarChart3, ShieldCheck } from "lucide-react";

import { EMPTY_ANALYTICS_METRICS } from "@/lib/railkural/admin-types";

export function AdminAnalyticsSection() {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-xl font-semibold text-white">Analytics</h2>
        <p className="text-xs text-muted-foreground">
          Reserved for privacy-conscious aggregate metrics. No tracking scripts or fabricated data
          are active.
        </p>
      </div>

      <div
        role="status"
        data-testid="analytics-not-enabled-banner"
        className="flex items-start gap-2.5 rounded-xl border border-border bg-card px-4 py-3.5 text-sm"
      >
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        <div>
          <p className="font-semibold text-white">Analytics collection is not enabled</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {EMPTY_ANALYTICS_METRICS.message}
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {EMPTY_ANALYTICS_METRICS.metrics.map((metric) => (
          <div key={metric.key} className="rounded-xl border border-border bg-card p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                {metric.label}
              </p>
              <BarChart3 className="size-4 text-muted-foreground" aria-hidden="true" />
            </div>
            <p className="mt-3 font-display text-2xl font-semibold text-muted-foreground">—</p>
            <p className="mt-1 text-xs text-muted-foreground">Not collected yet</p>
          </div>
        ))}
      </div>
    </div>
  );
}
