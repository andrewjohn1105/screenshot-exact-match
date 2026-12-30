import { Play } from "lucide-react";
import { memo, useMemo } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { applySampleTrain, SAMPLE_TRAINS } from "@/lib/railkural/sample-data";
import { TONE_TEXT, statusFor } from "@/lib/railkural/status";
import { useOptionalRailKural } from "@/lib/railkural/store";
import type { AnnouncementForm, AnnouncementType, SampleTrain } from "@/lib/railkural/types";

import { DemoTag, Panel } from "./ui-bits";

interface BoardRow {
  key: string;
  number: string;
  name: string;
  to: string;
  time: string;
  status: string;
  tone: string;
  platform: number | null;
  current: boolean;
  isCustomTrain: boolean;
  train: SampleTrain | null;
}

export const StatusBoard = memo(function StatusBoard({ form }: { form: AnnouncementForm }) {
  const store = useOptionalRailKural();
  const customTrains = store?.customTrains;

  const rows = useMemo<BoardRow[]>(() => {
    const live = statusFor(form);
    const allTrains: Array<{ train: SampleTrain; isCustomTrain: boolean }> = [
      ...SAMPLE_TRAINS.map((train) => ({ train, isCustomTrain: false })),
      ...(customTrains ?? []).map((train) => ({ train, isCustomTrain: true })),
    ];
    const listed = allTrains.some(({ train }) => train.number === form.trainNumber);

    const nextRows: BoardRow[] = allTrains.map(({ train, isCustomTrain }) => {
      const current = train.number === form.trainNumber;
      return {
        key: `${isCustomTrain ? "custom" : "demo"}-${train.number}`,
        number: train.number,
        name: current ? form.trainName : train.name,
        to: current ? form.destination : train.destination,
        time: train.departs,
        status: current ? live.text : "ON TIME",
        tone: current ? TONE_TEXT[live.tone] : "text-go",
        platform: current ? (form.type === "cancelled" ? null : form.platform) : train.platform,
        current,
        isCustomTrain,
        train,
      };
    });

    if (!listed && form.trainNumber) {
      nextRows.unshift({
        key: "custom",
        number: form.trainNumber,
        name: form.trainName,
        to: form.destination,
        time: "--:--",
        status: live.text,
        tone: TONE_TEXT[live.tone],
        platform: form.type === "cancelled" ? null : form.platform,
        current: true,
        isCustomTrain: false,
        train: null,
      });
    }

    return nextRows;
  }, [customTrains, form]);

  const handleLoadTrain = (train: SampleTrain | null) => {
    if (!store || !train) return;
    store.selectTrain(train);
    toast.success(`Loaded ${train.number} ${train.name} into console.`);
  };

  const handleQuickAction = (train: SampleTrain | null, type?: AnnouncementType) => {
    if (!store || !train) return;
    const base = applySampleTrain(store.form, train);
    const nextForm: AnnouncementForm = type ? { ...base, type } : base;
    store.selectTrain(train);
    if (store.generateAndPlay(nextForm, { forceRestart: true })) {
      toast.success(`Playing ${train.number} ${train.name}.`);
    }
  };

  return (
    <Panel title="Arrivals & departures" aside={<DemoTag />}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-left text-sm">
          <thead className="font-display text-[11px] tracking-[0.15em] text-muted-foreground uppercase">
            <tr>
              <th className="pb-2 font-semibold">No.</th>
              <th className="pb-2 font-semibold">Train</th>
              <th className="hidden pb-2 font-semibold sm:table-cell">To</th>
              <th className="pb-2 font-semibold">Sched.</th>
              <th className="pb-2 font-semibold">Status</th>
              <th className="pb-2 text-right font-semibold">PF</th>
              {store ? <th className="pb-2 text-right font-semibold">Actions</th> : null}
            </tr>
          </thead>
          <tbody className="font-mono text-[13px]">
            {rows.map((row) => {
              const interactive = Boolean(store && row.train);
              return (
                <tr
                  key={row.key}
                  data-current={row.current}
                  data-testid={`status-row-${row.number}`}
                  onClick={interactive ? () => handleLoadTrain(row.train) : undefined}
                  className={`border-t border-border transition-colors data-[current=true]:bg-secondary data-[current=true]:text-foreground ${
                    interactive ? "cursor-pointer hover:bg-accent" : ""
                  }`}
                >
                  <td className="py-2.5 pr-3 pl-2">
                    {interactive && row.train ? (
                      <button
                        type="button"
                        aria-label={`Select train ${row.number} ${row.name} from status board`}
                        onClick={(event) => {
                          event.stopPropagation();
                          handleLoadTrain(row.train);
                        }}
                        className="cursor-pointer font-mono font-semibold text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                      >
                        {row.number}
                      </button>
                    ) : (
                      <span className="font-mono font-semibold text-primary">{row.number}</span>
                    )}
                  </td>
                  <td className="max-w-40 truncate py-2 pr-3 font-sans">
                    <span>{row.name || "—"}</span>
                    {row.isCustomTrain ? (
                      <span className="ml-1.5 rounded border border-border px-1 py-0.5 text-[10px] font-medium text-muted-foreground">
                        Custom
                      </span>
                    ) : null}
                  </td>
                  <td className="hidden max-w-32 truncate py-2 pr-3 font-sans text-muted-foreground sm:table-cell">
                    {row.to || "—"}
                  </td>
                  <td className="py-2.5 pr-3 text-muted-foreground">{row.time}</td>
                  <td className={`py-2.5 pr-3 font-semibold ${row.tone}`}>{row.status}</td>
                  <td className="py-2.5 pr-2 text-right font-semibold text-led">
                    {row.platform ?? "--"}
                  </td>
                  {store ? (
                    <td className="py-1.5 pr-1 pl-2 text-right">
                      {row.train ? (
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-8 px-2 font-sans text-xs sm:h-7 sm:px-1.5 sm:text-[11px]"
                            aria-label={`Play arriving announcement for ${row.number}`}
                            data-testid={`status-arriving-${row.number}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              handleQuickAction(row.train, "arriving");
                            }}
                          >
                            Arr.
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-8 px-2 font-sans text-xs sm:h-7 sm:px-1.5 sm:text-[11px]"
                            aria-label={`Play departing announcement for ${row.number}`}
                            data-testid={`status-departing-${row.number}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              handleQuickAction(row.train, "departing");
                            }}
                          >
                            Dep.
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 px-2 font-sans text-xs sm:h-7 sm:px-1.5 sm:text-[11px]"
                            aria-label={`Generate and play train ${row.number}`}
                            data-testid={`status-play-${row.number}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              handleQuickAction(row.train);
                            }}
                          >
                            <Play className="size-3" aria-hidden="true" />
                          </Button>
                        </div>
                      ) : (
                        <span className="font-sans text-[11px] text-muted-foreground">Active</span>
                      )}
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Click any listed train row to load it into the announcement console, or use quick actions
        for instant announcements.
      </p>
    </Panel>
  );
});
