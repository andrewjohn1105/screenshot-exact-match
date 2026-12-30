import { createFileRoute } from "@tanstack/react-router";

import { TrainDatabase } from "@/components/railkural/TrainDatabase";
import { PageHeader } from "@/components/railkural/ui-bits";
import { pageHead } from "@/lib/railkural/head";
import { useOptionalPublicConfig } from "@/lib/railkural/public-config";

function TrainFinderRoute() {
  const publicConfig = useOptionalPublicConfig();
  const finderEnabled = publicConfig?.settings.features.publicTrainFinderEnabled ?? true;
  if (!finderEnabled) {
    return (
      <>
        <PageHeader eyebrow="Train Database" title="Train Finder & Database">
          The public train finder is temporarily unavailable.
        </PageHeader>
        <div
          role="status"
          data-testid="train-finder-disabled"
          className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground"
        >
          Public train search has been temporarily paused by the administrator.
        </div>
      </>
    );
  }
  return <TrainDatabase />;
}

export const Route = createFileRoute("/train-finder")({
  head: () => pageHead("Train Finder & Database", "Search and manage RailKural train records."),
  component: TrainFinderRoute,
});
