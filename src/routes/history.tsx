import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { EmptyState, PageHeader, Panel } from "@/components/railkural/ui-bits";
import { Button } from "@/components/ui/button";
import { typeInfo } from "@/lib/railkural/announcements";
import { pageHead } from "@/lib/railkural/head";
import { useRailKural } from "@/lib/railkural/store";

export const Route = createFileRoute("/history")({
  head: () => pageHead("Announcement History", "Announcement scripts you generated during this visit to RailKural."),
  component: HistoryPage,
});

function HistoryPage() {
  const { history, openHistory, clearHistory } = useRailKural();
  const navigate = useNavigate();
  return (
    <>
      <PageHeader eyebrow="Announcement History" title="Recently generated">
        Scripts from this visit. They are cleared when you reload the page until saved accounts arrive in a later phase.
      </PageHeader>
      {history.length === 0 ? (
        <EmptyState title="Nothing generated yet">Generate an announcement on the Dashboard and it will be listed here.</EmptyState>
      ) : (
        <div className="grid max-w-4xl gap-4">
          <div>
            <Button variant="outline" size="sm" onClick={clearHistory}>
              Clear history
            </Button>
          </div>
          {history.map((entry) => (
            <Panel key={entry.id}>
              <p className="text-xs text-muted-foreground">
                {new Date(entry.createdAt).toLocaleTimeString()} · {typeInfo(entry.form.type).label}
              </p>
              <h2 className="mt-1 font-display text-lg font-semibold">
                {entry.form.trainNumber} {entry.form.trainName}
              </h2>
              <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{entry.script.fullText}</p>
              <Button
                className="mt-4"
                variant="secondary"
                size="sm"
                onClick={() => {
                  openHistory(entry);
                  void navigate({ to: "/" });
                }}
              >
                Open in console
              </Button>
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}
