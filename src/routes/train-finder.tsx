import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { DemoTag, EmptyState, PageHeader, Panel } from "@/components/railkural/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { pageHead } from "@/lib/railkural/head";
import { SAMPLE_TRAINS, applySampleTrain } from "@/lib/railkural/sample-data";
import { useRailKural } from "@/lib/railkural/store";

export const Route = createFileRoute("/train-finder")({
  validateSearch: (search: Record<string, unknown>): { q?: string } => {
    const q = search["q"];
    return typeof q === "string" && q.length > 0 ? { q } : {};
  },
  head: () => pageHead("Train Finder", "Search RailKural's demonstration trains and load one into the announcement console."),
  component: TrainFinder,
});

function TrainFinder() {
  const { q = "" } = Route.useSearch();
  const navigateSearch = Route.useNavigate();
  const navigate = useNavigate();
  const { form, replaceForm } = useRailKural();
  const needle = q.trim().toLowerCase();
  const trains = SAMPLE_TRAINS.filter((train) =>
    [train.number, train.name, train.origin, train.destination].some((value) => value.toLowerCase().includes(needle)),
  );

  return (
    <>
      <PageHeader eyebrow="Train Finder" title="Find a demo train">
        These six trains are sample entries for trying the simulator. They are not live or official railway information.
      </PageHeader>
      <div className="mb-5 grid max-w-xl gap-3">
        <Input
          aria-label="Search by number, name or station"
          placeholder="Search by number, name or station"
          value={q}
          onChange={(event) => {
            const value = event.target.value;
            void navigateSearch({ to: ".", search: value ? { q: value } : {}, replace: true });
          }}
        />
        <div>
          <DemoTag />
        </div>
      </div>
      {trains.length === 0 ? (
        <EmptyState title="No demo train matches">Try a number such as 12635, or type the details yourself on the Dashboard.</EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {trains.map((train) => (
            <Panel key={train.number}>
              <p className="font-mono text-sm text-primary">{train.number}</p>
              <h2 className="mt-1 font-display text-xl font-semibold">{train.name}</h2>
              <p className="mt-2 text-sm">
                {train.origin} → {train.destination}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Via {train.via.join(", ")}</p>
              <p className="mt-3 font-mono text-xs text-muted-foreground">
                Dep {train.departs} · Arr {train.arrives} · PF {train.platform} (illustrative)
              </p>
              <Button
                className="mt-4"
                onClick={() => {
                  replaceForm(applySampleTrain(form, train));
                  void navigate({ to: "/" });
                }}
              >
                Use {train.number} in an announcement
              </Button>
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}
