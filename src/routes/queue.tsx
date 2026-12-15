import { createFileRoute } from "@tanstack/react-router";

import { QueuePanel } from "@/components/railkural/QueuePanel";
import { PageHeader } from "@/components/railkural/ui-bits";
import { pageHead } from "@/lib/railkural/head";

export const Route = createFileRoute("/queue")({
  head: () =>
    pageHead(
      "Announcement Queue",
      "Queue, schedule, repeat, and run multi-stage railway station announcement workflows.",
    ),
  component: QueuePage,
});

export function QueuePage() {
  return (
    <>
      <PageHeader eyebrow="Automation" title="Announcement Queue & Scheduler">
        Queue upcoming announcements, configure local-timezone schedules and repeat intervals, or
        build stage-by-stage announcement workflows.
      </PageHeader>
      <QueuePanel />
    </>
  );
}
