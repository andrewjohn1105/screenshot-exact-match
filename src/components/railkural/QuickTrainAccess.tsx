import { Link } from "@tanstack/react-router";
import { Clock, ListPlus, Search, Star } from "lucide-react";
import { useMemo } from "react";
import { toast } from "sonner";

import { useOptionalPublicConfig } from "@/lib/railkural/public-config";
import { SAMPLE_TRAINS, mergeTrainCatalogue } from "@/lib/railkural/sample-data";
import { useRailKural } from "@/lib/railkural/store";
import type { SampleTrain } from "@/lib/railkural/types";

export function QuickTrainAccess() {
  const {
    form,
    customTrains,
    favouriteTrains,
    recentTrains,
    selectTrain,
    enqueueTrain,
    toggleFavouriteTrain,
  } = useRailKural();

  const publicConfig = useOptionalPublicConfig();
  const publishedTrains = publicConfig?.publishedTrains;

  const { trainByNumber } = useMemo(
    () =>
      mergeTrainCatalogue({
        builtInTrains: SAMPLE_TRAINS,
        publishedTrains: publishedTrains ?? [],
        customTrains,
      }),
    [publishedTrains, customTrains],
  );

  const favouriteList = useMemo(
    () =>
      favouriteTrains
        .map((num) => trainByNumber.get(num))
        .filter((train): train is SampleTrain => Boolean(train)),
    [favouriteTrains, trainByNumber],
  );

  const recentList = useMemo(
    () =>
      recentTrains
        .map((num) => trainByNumber.get(num))
        .filter((train): train is SampleTrain => Boolean(train)),
    [recentTrains, trainByNumber],
  );

  const favouriteSet = useMemo(() => new Set(favouriteTrains), [favouriteTrains]);

  return (
    <section
      aria-label="Quick-access favourite and recent trains"
      data-testid="dashboard-quick-access"
      className="mb-4 rounded-lg border border-border bg-card px-4 py-3 lg:mb-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-display text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase">
          Quick-access trains
        </p>
        <Link
          to="/train-finder"
          className="inline-flex items-center gap-1.5 rounded-sm text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
        >
          <Search className="size-3.5" aria-hidden="true" />
          Manage trains &amp; favourites
        </Link>
      </div>

      {favouriteList.length === 0 && recentList.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Star any train or select one from Demo Trains or Train Finder to pin your favourites and
          recent trains here for one-click loading.
        </p>
      ) : (
        <div className="mt-2.5 grid gap-2.5 lg:grid-cols-2">
          <div data-testid="dashboard-favourites-list">
            <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
              <Star className="size-3 text-primary" aria-hidden="true" />
              Favourites ({favouriteList.length})
            </p>
            {favouriteList.length === 0 ? (
              <p className="text-xs text-muted-foreground">No favourite trains pinned yet.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {favouriteList.map((train) => {
                  const active = form.trainNumber === train.number;
                  return (
                    <div
                      key={`fav-${train.number}`}
                      className={`inline-flex max-w-full items-center overflow-hidden rounded-md border text-xs transition-colors ${
                        active
                          ? "border-primary bg-secondary text-primary"
                          : "border-border bg-secondary text-foreground hover:border-primary/60"
                      }`}
                    >
                      <button
                        type="button"
                        aria-label={`Select favourite train ${train.number} ${train.name}`}
                        data-testid={`quick-favourite-${train.number}`}
                        onClick={() => selectTrain(train)}
                        className="min-h-8 min-w-0 cursor-pointer truncate px-2.5 py-1 text-left transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden sm:min-h-7"
                      >
                        <span className="font-mono font-semibold">{train.number}</span>{" "}
                        <span className="text-muted-foreground">{train.name}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Queue favourite train ${train.number} ${train.name}`}
                        title={`Add ${train.number} to queue`}
                        data-testid={`quick-favourite-queue-${train.number}`}
                        onClick={() => {
                          const res = enqueueTrain(train, { sourceLabel: "Favourite trains" });
                          if (!res.ok) {
                            toast.error(res.error ?? "Could not add train to queue.");
                            return;
                          }
                          toast.success(`Added ${train.number} ${train.name} to queue.`);
                        }}
                        className="min-h-8 shrink-0 cursor-pointer border-l border-border/70 px-2 py-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden sm:min-h-7 sm:px-1.5"
                      >
                        <ListPlus className="size-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-pressed="true"
                        aria-label={`Remove ${train.number} from favourites`}
                        onClick={() => toggleFavouriteTrain(train.number)}
                        className="min-h-8 shrink-0 cursor-pointer border-l border-border/70 px-2 py-1 text-primary transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden sm:min-h-7 sm:px-1.5"
                      >
                        <Star className="size-3 fill-current" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div data-testid="dashboard-recent-list">
            <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
              <Clock className="size-3 text-primary" aria-hidden="true" />
              Recent ({recentList.length})
            </p>
            {recentList.length === 0 ? (
              <p className="text-xs text-muted-foreground">No recently loaded trains yet.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {recentList.map((train) => {
                  const active = form.trainNumber === train.number;
                  const isFav = favouriteSet.has(train.number);
                  return (
                    <div
                      key={`recent-${train.number}`}
                      className={`inline-flex max-w-full items-center overflow-hidden rounded-md border text-xs transition-colors ${
                        active
                          ? "border-primary bg-secondary text-primary"
                          : "border-border bg-secondary text-foreground hover:border-primary/60"
                      }`}
                    >
                      <button
                        type="button"
                        aria-label={`Select recent train ${train.number} ${train.name}`}
                        data-testid={`quick-recent-${train.number}`}
                        onClick={() => selectTrain(train)}
                        className="min-h-8 min-w-0 cursor-pointer truncate px-2.5 py-1 text-left transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden sm:min-h-7"
                      >
                        <span className="font-mono font-semibold">{train.number}</span>{" "}
                        <span className="text-muted-foreground">{train.name}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Queue recent train ${train.number} ${train.name}`}
                        title={`Add ${train.number} to queue`}
                        data-testid={`quick-recent-queue-${train.number}`}
                        onClick={() => {
                          const res = enqueueTrain(train, { sourceLabel: "Recent trains" });
                          if (!res.ok) {
                            toast.error(res.error ?? "Could not add train to queue.");
                            return;
                          }
                          toast.success(`Added ${train.number} ${train.name} to queue.`);
                        }}
                        className="min-h-8 shrink-0 cursor-pointer border-l border-border/70 px-2 py-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden sm:min-h-7 sm:px-1.5"
                      >
                        <ListPlus className="size-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-pressed={isFav}
                        aria-label={
                          isFav
                            ? `Remove ${train.number} from favourites`
                            : `Add ${train.number} to favourites`
                        }
                        onClick={() => toggleFavouriteTrain(train.number)}
                        className={`min-h-8 shrink-0 cursor-pointer border-l border-border/70 px-2 py-1 transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden sm:min-h-7 sm:px-1.5 ${
                          isFav ? "text-primary" : "text-muted-foreground hover:text-primary"
                        }`}
                      >
                        <Star
                          className={`size-3 ${isFav ? "fill-current" : ""}`}
                          aria-hidden="true"
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
