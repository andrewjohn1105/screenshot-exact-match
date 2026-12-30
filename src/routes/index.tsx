import { createFileRoute } from "@tanstack/react-router";

import { ControlPanel } from "@/components/railkural/ControlPanel";
import { LedDisplay } from "@/components/railkural/LedDisplay";
import { OutputPanel } from "@/components/railkural/OutputPanel";
import { QueuePanel } from "@/components/railkural/QueuePanel";
import { QuickTrainAccess } from "@/components/railkural/QuickTrainAccess";
import { StationScene } from "@/components/railkural/StationScene";
import { StatusBoard } from "@/components/railkural/StatusBoard";
import { PageHeader } from "@/components/railkural/ui-bits";
import { pageHead } from "@/lib/railkural/head";
import { useOptionalPublicConfig } from "@/lib/railkural/public-config";
import { useRailKural } from "@/lib/railkural/store";

export const Route = createFileRoute("/")({
  head: () =>
    pageHead(
      "Announcement Console",
      "Write Indian railway-style station announcements in Tamil, English and Hindi with an independent simulator.",
    ),
  component: Dashboard,
});

function Dashboard() {
  const { form } = useRailKural();
  const publicConfig = useOptionalPublicConfig();
  const consoleEnabled = publicConfig?.settings.features.publicConsoleEnabled ?? true;

  if (!consoleEnabled) {
    return (
      <>
        <PageHeader eyebrow="Dashboard" title="Announcement Console">
          The public announcement console is currently paused by the administrator.
        </PageHeader>
        <div
          role="status"
          data-testid="public-console-disabled"
          className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground"
        >
          Please check back shortly while maintenance or configuration updates are completed.
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader eyebrow="Dashboard" title="Announcement Console">
        Enter the train details, choose the announcement, and preview the script the station would
        read out.
      </PageHeader>
      <QuickTrainAccess />
      <div className="grid gap-4 lg:gap-6 xl:grid-cols-[minmax(0,27rem)_minmax(0,1fr)]">
        <ControlPanel />
        <div className="grid min-w-0 content-start gap-4 lg:gap-6">
          <StationScene form={form} />
          <LedDisplay form={form} />
          <StatusBoard form={form} />
        </div>
      </div>
      <div className="mt-4 lg:mt-6">
        <OutputPanel />
      </div>
      <div className="mt-4 lg:mt-6">
        <QueuePanel />
      </div>
    </>
  );
}
