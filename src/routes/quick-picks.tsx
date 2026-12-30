import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ListPlus, Star } from "lucide-react";
import { useMemo } from "react";
import { toast } from "sonner";

import { DemoTag, PageHeader, Panel } from "@/components/railkural/ui-bits";
import { Button } from "@/components/ui/button";
import { getOrderedLanguages, typeInfo } from "@/lib/railkural/announcements";
import { pageHead } from "@/lib/railkural/head";
import { DEFAULT_FORM, SAMPLE_TRAINS, applySampleTrain } from "@/lib/railkural/sample-data";
import { useRailKural } from "@/lib/railkural/store";
import type { AnnouncementForm, AnnouncementType, SampleTrain } from "@/lib/railkural/types";

export const Route = createFileRoute("/quick-picks")({
  head: () =>
    pageHead("Quick Picks", "One-tap sample announcements for RailKural's demonstration trains."),
  component: QuickPicks,
});

const PICK_TYPES: AnnouncementType[] = [
  "arriving",
  "cancelled",
  "on_platform",
  "late",
  "departing",
  "coach_position",
];

export function QuickPicks() {
  const {
    preferences,
    customTrains,
    favouriteTrains,
    generate,
    enqueueForm,
    enqueueTrain,
    toggleFavouriteTrain,
    recordRecentTrain,
  } = useRailKural();
  const navigate = useNavigate();

  const baseWithPrefs = useMemo<AnnouncementForm>(() => {
    const ordered = getOrderedLanguages(preferences.formPreferences.languages);
    return {
      ...DEFAULT_FORM,
      languages: ordered.length > 0 ? ordered : [...DEFAULT_FORM.languages],
      voice: preferences.formPreferences.voice,
      playAd: preferences.formPreferences.playAd,
    };
  }, [preferences.formPreferences]);

  const picks = useMemo(
    () =>
      SAMPLE_TRAINS.map((train, index): AnnouncementForm => ({
        ...applySampleTrain(baseWithPrefs, train),
        type: PICK_TYPES[index] ?? "arriving",
        delayMinutes: "45",
      })),
    [baseWithPrefs],
  );

  const syncedTrains = useMemo(() => {
    const byNumber = new Map<string, SampleTrain>();
    for (const train of [...SAMPLE_TRAINS, ...customTrains]) {
      byNumber.set(train.number, train);
    }

    const result: SampleTrain[] = [];
    const seen = new Set<string>();
    for (const num of favouriteTrains) {
      const match = byNumber.get(num);
      if (match && !seen.has(match.number)) {
        seen.add(match.number);
        result.push(match);
      }
    }
    for (const customTrain of customTrains) {
      if (!seen.has(customTrain.number)) {
        seen.add(customTrain.number);
        result.push(customTrain);
      }
    }
    return result;
  }, [customTrains, favouriteTrains]);

  const customNumberSet = useMemo(
    () => new Set(customTrains.map((train) => train.number)),
    [customTrains],
  );
  const favouriteSet = useMemo(() => new Set(favouriteTrains), [favouriteTrains]);

  const handleQueuePick = (pick: AnnouncementForm) => {
    const res = enqueueForm(pick, { sourceLabel: "Quick Picks" });
    if (!res.ok) {
      toast.error(res.error ?? "Could not add announcement to queue.");
      return;
    }
    toast.success(`Added ${pick.trainNumber} ${pick.trainName} to queue.`);
  };

  const handleQueueTrain = (train: SampleTrain) => {
    const res = enqueueTrain(train, { sourceLabel: "Quick Picks" });
    if (!res.ok) {
      toast.error(res.error ?? "Could not add train to queue.");
      return;
    }
    toast.success(`Added ${train.number} ${train.name} to queue.`);
  };

  const handleLoadTrain = (train: SampleTrain) => {
    recordRecentTrain(train.number);
    generate(applySampleTrain(baseWithPrefs, train));
    void navigate({ to: "/" });
  };

  return (
    <>
      <PageHeader eyebrow="Quick Picks" title="One-tap announcements">
        Pick a ready-made example to fill the console and write its script straight away, or add it
        directly to the announcement queue.
      </PageHeader>
      <div className="mb-5">
        <DemoTag>Built-in demonstration catalogue (not live or verified timetable data)</DemoTag>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {picks.map((pick) => {
          const isFav = favouriteSet.has(pick.trainNumber);
          return (
            <div
              key={pick.trainNumber}
              data-testid={`quick-pick-card-${pick.trainNumber}`}
              className="relative flex flex-col justify-between rounded-lg border border-border bg-card transition-colors hover:border-primary"
            >
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-pressed={isFav}
                aria-label={
                  isFav
                    ? `Remove train ${pick.trainNumber} from favourites`
                    : `Add train ${pick.trainNumber} to favourites`
                }
                onClick={() => toggleFavouriteTrain(pick.trainNumber)}
                className="absolute top-3 right-3 z-10"
              >
                <Star
                  className={`size-4 ${isFav ? "fill-primary text-primary" : "text-muted-foreground"}`}
                  aria-hidden="true"
                />
              </Button>
              <button
                type="button"
                data-testid={`quick-pick-load-${pick.trainNumber}`}
                onClick={() => {
                  recordRecentTrain(pick.trainNumber);
                  generate(pick);
                  void navigate({ to: "/" });
                }}
                className="w-full cursor-pointer rounded-t-lg p-5 pr-12 pb-3 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                <p className="font-display text-xs font-semibold tracking-[0.2em] text-primary uppercase">
                  {typeInfo(pick.type).label}
                </p>
                <p className="mt-2 font-display text-xl font-semibold">
                  <span className="font-mono text-base text-primary">{pick.trainNumber}</span>{" "}
                  {pick.trainName}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {pick.station} → {pick.destination} · PF {pick.platform ?? "--"}
                </p>
              </button>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-3">
                <span className="text-[11px] text-muted-foreground">
                  Uses saved language &amp; voice defaults
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid={`quick-pick-queue-${pick.trainNumber}`}
                  onClick={() => handleQueuePick(pick)}
                >
                  <ListPlus className="size-3.5" aria-hidden="true" />
                  Add to queue
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      {syncedTrains.length > 0 ? (
        <Panel title="Favourites & custom trains" className="mt-6">
          <div
            className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
            data-testid="quick-picks-synced"
          >
            {syncedTrains.map((train) => {
              const isFav = favouriteSet.has(train.number);
              const isCustom = customNumberSet.has(train.number);
              return (
                <div
                  key={`synced-${train.number}`}
                  data-testid={`quick-synced-card-${train.number}`}
                  className="flex flex-col justify-between gap-3 rounded-md border border-border bg-secondary p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5 font-display text-base font-semibold">
                        <span className="font-mono text-sm text-primary">{train.number}</span>
                        <span className="truncate">{train.name}</span>
                        {isCustom ? (
                          <span className="rounded border px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            Custom
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {train.origin} → {train.destination} · PF {train.platform ?? "--"}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-pressed={isFav}
                      aria-label={
                        isFav
                          ? `Remove train ${train.number} from favourites`
                          : `Add train ${train.number} to favourites`
                      }
                      onClick={() => toggleFavouriteTrain(train.number)}
                    >
                      <Star
                        className={`size-4 ${
                          isFav ? "fill-primary text-primary" : "text-muted-foreground"
                        }`}
                        aria-hidden="true"
                      />
                    </Button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      data-testid={`quick-synced-load-${train.number}`}
                      onClick={() => handleLoadTrain(train)}
                    >
                      Load &amp; Generate
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid={`quick-synced-queue-${train.number}`}
                      onClick={() => handleQueueTrain(train)}
                    >
                      <ListPlus className="size-3.5" aria-hidden="true" />
                      Add to queue
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>
      ) : null}
    </>
  );
}
