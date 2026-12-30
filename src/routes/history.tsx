import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Copy, ListPlus, Play, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { EmptyState, PageHeader, Panel } from "@/components/railkural/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ANNOUNCEMENT_TYPES, typeInfo, validateForm } from "@/lib/railkural/announcements";
import { pageHead } from "@/lib/railkural/head";
import { PLATFORM_NUMBERS } from "@/lib/railkural/sample-data";
import { MAX_HISTORY_ENTRIES } from "@/lib/railkural/storage";
import { useRailKural } from "@/lib/railkural/store";
import type { AnnouncementForm, HistoryEntry } from "@/lib/railkural/types";

export const Route = createFileRoute("/history")({
  head: () =>
    pageHead(
      "Announcement History",
      "Recently generated railway announcement scripts saved in your browser.",
    ),
  component: HistoryPage,
});

export function HistoryPage() {
  const {
    history,
    openHistory,
    cloneHistory,
    deleteHistoryEntry,
    clearHistory,
    generate,
    generateAndPlay,
    enqueueForm,
  } = useRailKural();
  const navigate = useNavigate();

  const [cloningId, setCloningId] = useState<string | null>(null);
  const [cloneForm, setCloneForm] = useState<AnnouncementForm | null>(null);
  const [cloneError, setCloneError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const startCloneEdit = (entry: HistoryEntry) => {
    setConfirmDeleteId(null);
    setCloneError(null);
    setCloningId(entry.id);
    setCloneForm({
      ...entry.form,
      languages: [...entry.form.languages],
    });
  };

  const cancelCloneEdit = () => {
    setCloningId(null);
    setCloneForm(null);
    setCloneError(null);
  };

  const updateCloneField = (patch: Partial<AnnouncementForm>) => {
    setCloneForm((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const handleGenerateClone = (andPlay: boolean) => {
    if (!cloneForm) return;
    const errors = validateForm(cloneForm);
    const firstError = Object.values(errors).find(Boolean);
    if (firstError) {
      setCloneError(firstError);
      return;
    }
    if (andPlay) {
      if (generateAndPlay(cloneForm, { forceRestart: true })) {
        toast.success("Cloned announcement generated — starting playback.");
        cancelCloneEdit();
        void navigate({ to: "/" });
      }
      return;
    }
    if (generate(cloneForm)) {
      toast.success("Cloned announcement saved as a new history entry.");
      cancelCloneEdit();
    }
  };

  const handlePlayEntry = (entry: HistoryEntry) => {
    const errors = validateForm(entry.form);
    if (Object.keys(errors).length > 0) {
      openHistory(entry);
      toast.error("Some train details need attention before playback.");
      void navigate({ to: "/" });
      return;
    }
    if (generateAndPlay(entry.form, { forceRestart: true })) {
      toast.success(`Playing ${entry.form.trainNumber} ${entry.form.trainName}.`);
      void navigate({ to: "/" });
    }
  };

  return (
    <>
      <PageHeader eyebrow="Announcement History" title="Saved history">
        Up to {MAX_HISTORY_ENTRIES} generated scripts saved in this browser. Reopen an entry, clone
        and edit it into a new announcement, play directly, or clear entries anytime.
      </PageHeader>

      {history.length === 0 ? (
        <EmptyState title="Nothing generated yet">
          Generate an announcement on the Dashboard and it will be listed here.
        </EmptyState>
      ) : (
        <div className="grid max-w-5xl gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              Showing {history.length} of {MAX_HISTORY_ENTRIES} maximum saved entries
            </p>
            {confirmClearAll ? (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    clearHistory();
                    setConfirmClearAll(false);
                    cancelCloneEdit();
                    toast.success("Cleared announcement history.");
                  }}
                >
                  Confirm clear all
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmClearAll(false)}
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConfirmClearAll(true)}
              >
                Clear history
              </Button>
            )}
          </div>

          {history.map((entry) => {
            const isCloning = cloningId === entry.id && cloneForm !== null;
            const isConfirmingDelete = confirmDeleteId === entry.id;

            return (
              <Panel key={entry.id}>
                <div data-testid={`history-card-${entry.id}`}>
                  <p className="text-xs text-muted-foreground">
                    {new Date(entry.createdAt).toLocaleTimeString()} ·{" "}
                    {typeInfo(entry.form.type).label} · PF {entry.form.platform ?? "--"} ·{" "}
                    {entry.form.station} → {entry.form.destination}
                  </p>
                  <h2 className="mt-1 font-display text-lg font-semibold">
                    {entry.form.trainNumber} {entry.form.trainName}
                  </h2>
                  <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">
                    {entry.script.fullText}
                  </p>

                  {isCloning && cloneForm ? (
                    <div
                      className="mt-4 grid gap-3 rounded-md border border-border bg-secondary p-3.5"
                      data-testid={`history-clone-editor-${entry.id}`}
                    >
                      <p className="text-xs font-medium text-foreground">
                        Clone & edit (creates a new announcement without overwriting this history
                        entry)
                      </p>
                      {cloneError ? (
                        <p role="alert" className="text-xs font-medium text-stop">
                          {cloneError}
                        </p>
                      ) : null}
                      <div className="grid gap-2 sm:grid-cols-[7rem_minmax(0,1fr)]">
                        <div className="grid gap-1">
                          <label
                            htmlFor={`clone-train-num-${entry.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Train no.
                          </label>
                          <Input
                            id={`clone-train-num-${entry.id}`}
                            aria-label="Clone train number"
                            inputMode="numeric"
                            className="font-mono"
                            maxLength={6}
                            value={cloneForm.trainNumber}
                            onChange={(event) =>
                              updateCloneField({
                                trainNumber: event.target.value.replace(/\D/g, "").slice(0, 6),
                              })
                            }
                          />
                        </div>
                        <div className="grid gap-1">
                          <label
                            htmlFor={`clone-train-name-${entry.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Train name
                          </label>
                          <Input
                            id={`clone-train-name-${entry.id}`}
                            aria-label="Clone train name"
                            value={cloneForm.trainName}
                            onChange={(event) =>
                              updateCloneField({ trainName: event.target.value })
                            }
                          />
                        </div>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-3">
                        <div className="grid gap-1">
                          <label
                            htmlFor={`clone-type-${entry.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Type
                          </label>
                          <select
                            id={`clone-type-${entry.id}`}
                            aria-label="Clone announcement type"
                            className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                            value={cloneForm.type}
                            onChange={(event) => {
                              const nextType = event.target.value as AnnouncementForm["type"];
                              updateCloneField({
                                type: nextType,
                                platform:
                                  typeInfo(nextType).needsPlatform && cloneForm.platform === null
                                    ? 1
                                    : cloneForm.platform,
                              });
                            }}
                          >
                            {ANNOUNCEMENT_TYPES.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="grid gap-1">
                          <label
                            htmlFor={`clone-platform-${entry.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Platform
                          </label>
                          <select
                            id={`clone-platform-${entry.id}`}
                            aria-label="Clone platform number"
                            className="h-9 rounded-md border border-input bg-background px-2.5 font-mono text-sm"
                            value={cloneForm.platform ?? ""}
                            onChange={(event) =>
                              updateCloneField({
                                platform: event.target.value ? Number(event.target.value) : null,
                              })
                            }
                          >
                            {!typeInfo(cloneForm.type).needsPlatform ||
                            cloneForm.platform === null ? (
                              <option value="">-- (None)</option>
                            ) : null}
                            {PLATFORM_NUMBERS.map((pf) => (
                              <option key={pf} value={pf}>
                                Platform {pf}
                              </option>
                            ))}
                          </select>
                        </div>
                        {cloneForm.type === "late" ? (
                          <div className="grid gap-1">
                            <label
                              htmlFor={`clone-delay-${entry.id}`}
                              className="text-[11px] font-medium text-muted-foreground"
                            >
                              Delay (min)
                            </label>
                            <Input
                              id={`clone-delay-${entry.id}`}
                              aria-label="Clone delay minutes"
                              inputMode="numeric"
                              placeholder="Delay (min)"
                              className="font-mono"
                              value={cloneForm.delayMinutes}
                              onChange={(event) =>
                                updateCloneField({
                                  delayMinutes: event.target.value.replace(/\D/g, ""),
                                })
                              }
                            />
                          </div>
                        ) : (
                          <div className="flex items-end">
                            <label
                              htmlFor={`clone-play-ad-${entry.id}`}
                              className="flex h-9 w-full items-center gap-2 rounded-md border border-input bg-background px-2.5 text-xs"
                            >
                              <Switch
                                id={`clone-play-ad-${entry.id}`}
                                checked={cloneForm.playAd}
                                onCheckedChange={(checked) => updateCloneField({ playAd: checked })}
                              />
                              <span>Include ad</span>
                            </label>
                          </div>
                        )}
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div className="grid gap-1">
                          <label
                            htmlFor={`clone-origin-${entry.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Origin station
                          </label>
                          <Input
                            id={`clone-origin-${entry.id}`}
                            aria-label="Clone origin station"
                            value={cloneForm.station}
                            onChange={(event) => updateCloneField({ station: event.target.value })}
                          />
                        </div>
                        <div className="grid gap-1">
                          <label
                            htmlFor={`clone-dest-${entry.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Destination
                          </label>
                          <Input
                            id={`clone-dest-${entry.id}`}
                            aria-label="Clone destination"
                            value={cloneForm.destination}
                            onChange={(event) =>
                              updateCloneField({ destination: event.target.value })
                            }
                          />
                        </div>
                      </div>
                      {cloneForm.playAd ? (
                        <div className="grid gap-1">
                          <label
                            htmlFor={`clone-ad-${entry.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Custom advertisement (optional)
                          </label>
                          <Input
                            id={`clone-ad-${entry.id}`}
                            aria-label="Clone custom advertisement"
                            placeholder="Custom advertisement text (optional)"
                            maxLength={300}
                            value={cloneForm.customAdText ?? ""}
                            onChange={(event) =>
                              updateCloneField({ customAdText: event.target.value })
                            }
                          />
                        </div>
                      ) : null}
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" size="sm" onClick={() => handleGenerateClone(false)}>
                          Generate copy
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => handleGenerateClone(true)}
                        >
                          <Play className="size-3.5" aria-hidden="true" />
                          Generate & Play copy
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            cloneHistory({ ...entry, form: cloneForm });
                            void navigate({ to: "/" });
                          }}
                        >
                          Edit in full console
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={cancelCloneEdit}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        openHistory(entry);
                        void navigate({ to: "/" });
                      }}
                    >
                      Open in console
                    </Button>
                    <Button type="button" size="sm" onClick={() => handlePlayEntry(entry)}>
                      <Play className="size-3.5" aria-hidden="true" />
                      Generate & Play
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid={`queue-history-${entry.id}`}
                      onClick={() => {
                        const res = enqueueForm(entry.form, { sourceLabel: "History" });
                        if (!res.ok) {
                          toast.error(res.error ?? "Could not add history entry to queue.");
                          return;
                        }
                        toast.success(
                          `Added ${entry.form.trainNumber} ${entry.form.trainName} to queue.`,
                        );
                      }}
                    >
                      <ListPlus className="size-3.5" aria-hidden="true" />
                      Add to queue
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => startCloneEdit(entry)}
                    >
                      <Copy className="size-3.5" aria-hidden="true" />
                      Clone & edit
                    </Button>
                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          onClick={() => {
                            deleteHistoryEntry(entry.id);
                            setConfirmDeleteId(null);
                            if (cloningId === entry.id) cancelCloneEdit();
                            toast.success("Deleted history entry.");
                          }}
                        >
                          Confirm delete
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setConfirmDeleteId(entry.id)}
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        Delete
                      </Button>
                    )}
                  </div>
                </div>
              </Panel>
            );
          })}
        </div>
      )}
    </>
  );
}
