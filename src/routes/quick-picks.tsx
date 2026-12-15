import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Star } from "lucide-react";

import { DemoTag, PageHeader } from "@/components/railkural/ui-bits";
import { Button } from "@/components/ui/button";
import { typeInfo } from "@/lib/railkural/announcements";
import { pageHead } from "@/lib/railkural/head";
import { DEFAULT_FORM, SAMPLE_TRAINS, applySampleTrain } from "@/lib/railkural/sample-data";
import { useRailKural } from "@/lib/railkural/store";
import type { AnnouncementForm, AnnouncementType } from "@/lib/railkural/types";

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

function QuickPicks() {
  const { generate, favouriteTrains, toggleFavouriteTrain, recordRecentTrain } = useRailKural();
  const navigate = useNavigate();
  const picks = SAMPLE_TRAINS.map((train, index): AnnouncementForm => ({
    ...applySampleTrain(DEFAULT_FORM, train),
    type: PICK_TYPES[index] ?? "arriving",
    delayMinutes: "45",
  }));

  return (
    <>
      <PageHeader eyebrow="Quick Picks" title="One-tap announcements">
        Pick a ready-made example to fill the console and write its script straight away.
      </PageHeader>
      <div className="mb-5">
        <DemoTag />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {picks.map((pick) => {
          const isFav = favouriteTrains.includes(pick.trainNumber);
          return (
            <div
              key={pick.trainNumber}
              className="relative rounded-2xl border bg-card transition-colors hover:border-primary"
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
                onClick={() => {
                  recordRecentTrain(pick.trainNumber);
                  generate(pick);
                  void navigate({ to: "/" });
                }}
                className="w-full cursor-pointer rounded-2xl p-5 pr-12 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                <p className="font-display text-xs font-semibold tracking-[0.2em] text-primary uppercase">
                  {typeInfo(pick.type).label}
                </p>
                <p className="mt-2 font-display text-xl font-semibold">
                  <span className="font-mono text-base text-muted-foreground">
                    {pick.trainNumber}
                  </span>{" "}
                  {pick.trainName}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {pick.station} → {pick.destination} · PF {pick.platform}
                </p>
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}
