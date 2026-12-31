import { useNavigate } from "@tanstack/react-router";
import { Check, ListPlus, Pencil, Plus, Star, TrainFront, Trash2, X } from "lucide-react";
import { useDeferredValue, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  ChoiceButton,
  DemoTag,
  EmptyState,
  PageHeader,
  Panel,
  RadioGroup,
} from "@/components/railkural/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useOptionalPublicConfig } from "@/lib/railkural/public-config";
import { SAMPLE_TRAINS, mergeTrainCatalogue } from "@/lib/railkural/sample-data";
import { useRailKural } from "@/lib/railkural/store";
import type { SampleTrain } from "@/lib/railkural/types";

type TrainFilter = "all" | "favourites" | "recent" | "custom";

interface TrainDraft {
  number: string;
  name: string;
  origin: string;
  destination: string;
  via: string;
  departs: string;
  arrives: string;
  platform: string;
  coaches: string;
}

const EMPTY_DRAFT: TrainDraft = {
  number: "",
  name: "",
  origin: "",
  destination: "",
  via: "",
  departs: "",
  arrives: "",
  platform: "1",
  coaches: "",
};

function trainToDraft(train: SampleTrain): TrainDraft {
  return {
    number: train.number,
    name: train.name,
    origin: train.origin,
    destination: train.destination,
    via: train.via.join(", "),
    departs: train.departs === "--:--" ? "" : train.departs,
    arrives: train.arrives === "--:--" ? "" : train.arrives,
    platform: train.platform === null ? "" : String(train.platform),
    coaches: train.coaches.join(", "),
  };
}

function draftToRecord(draft: TrainDraft): SampleTrain {
  return {
    number: draft.number.trim(),
    name: draft.name.trim(),
    origin: draft.origin.trim(),
    destination: draft.destination.trim(),
    via: draft.via
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
    departs: draft.departs.trim() || "--:--",
    arrives: draft.arrives.trim() || "--:--",
    platform: draft.platform.trim() ? Math.max(1, Math.min(12, Number(draft.platform) || 1)) : null,
    coaches: draft.coaches
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  };
}

function matchesQuery(train: SampleTrain, cleanQuery: string): boolean {
  if (!cleanQuery) return true;
  return [train.number, train.name, train.origin, train.destination, ...train.via].some((value) =>
    value.toLowerCase().includes(cleanQuery),
  );
}

export function TrainDatabase() {
  const navigate = useNavigate();
  const {
    customTrains: custom,
    favouriteTrains,
    recentTrains,
    selectTrain,
    enqueueTrain,
    toggleFavouriteTrain,
    clearRecentTrains,
    addCustomTrain,
    updateCustomTrain,
    deleteCustomTrain,
  } = useRailKural();

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<TrainFilter>("all");
  const [addDraft, setAddDraft] = useState<TrainDraft>(EMPTY_DRAFT);
  const [addError, setAddError] = useState<string | null>(null);

  const [editingNumber, setEditingNumber] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<TrainDraft>(EMPTY_DRAFT);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDeleteNumber, setConfirmDeleteNumber] = useState<string | null>(null);

  const publicConfig = useOptionalPublicConfig();
  const publishedAdminTrains = useMemo(
    () => publicConfig?.publishedTrains ?? [],
    [publicConfig?.publishedTrains],
  );
  const { allTrains, trainByNumber, publishedNumberSet } = useMemo(
    () =>
      mergeTrainCatalogue({
        builtInTrains: SAMPLE_TRAINS,
        publishedTrains: publishedAdminTrains,
        customTrains: custom,
      }),
    [publishedAdminTrains, custom],
  );

  const customTrainNumberSet = useMemo(
    () =>
      new Set(
        allTrains
          .filter(
            (train) =>
              !SAMPLE_TRAINS.some((item) => item.number === train.number) &&
              !publishedNumberSet.has(train.number),
          )
          .map((train) => train.number),
      ),
    [allTrains, publishedNumberSet],
  );

  const favouriteSet = useMemo(() => new Set(favouriteTrains), [favouriteTrains]);

  const knownFavourites = useMemo(
    () =>
      favouriteTrains
        .map((num) => trainByNumber.get(num))
        .filter((train): train is SampleTrain => Boolean(train)),
    [favouriteTrains, trainByNumber],
  );

  const knownRecents = useMemo(
    () =>
      recentTrains
        .map((num) => trainByNumber.get(num))
        .filter((train): train is SampleTrain => Boolean(train)),
    [recentTrains, trainByNumber],
  );

  const deferredQuery = useDeferredValue(query);
  const isFiltering = deferredQuery !== query;

  const trains = useMemo(() => {
    const source =
      filter === "favourites"
        ? knownFavourites
        : filter === "recent"
          ? knownRecents
          : filter === "custom"
            ? allTrains.filter((train) => customTrainNumberSet.has(train.number))
            : allTrains;

    const cleanQuery = deferredQuery.trim().toLowerCase();
    return source.filter((train) => matchesQuery(train, cleanQuery));
  }, [filter, knownFavourites, knownRecents, allTrains, customTrainNumberSet, deferredQuery]);

  const saveNew = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const record = draftToRecord(addDraft);
    if (publishedNumberSet.has(record.number)) {
      const msg = "That number is already used by an administrator-published train.";
      setAddError(msg);
      toast.error(msg);
      return;
    }
    const result = addCustomTrain(record);
    if (!result.ok) {
      const msg = result.error ?? "Could not save custom train.";
      setAddError(msg);
      toast.error(msg);
      return;
    }

    setAddError(null);
    setAddDraft(EMPTY_DRAFT);
    toast.success(`Train ${record.number} saved in this browser.`);
  };

  const startEditing = (train: SampleTrain) => {
    if (SAMPLE_TRAINS.some((item) => item.number === train.number)) return;
    setConfirmDeleteNumber(null);
    setEditingNumber(train.number);
    setEditDraft(trainToDraft(train));
    setEditError(null);
  };

  const cancelEditing = () => {
    setEditingNumber(null);
    setEditDraft(EMPTY_DRAFT);
    setEditError(null);
  };

  const saveEdit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingNumber) return;

    const record = draftToRecord(editDraft);
    if (publishedNumberSet.has(record.number)) {
      const msg = "That number is already used by an administrator-published train.";
      setEditError(msg);
      toast.error(msg);
      return;
    }
    const result = updateCustomTrain(editingNumber, record);
    if (!result.ok) {
      const msg = result.error ?? "Could not update custom train.";
      setEditError(msg);
      toast.error(msg);
      return;
    }

    cancelEditing();
    toast.success(`Train ${record.number} updated.`);
  };

  const handleConfirmDelete = (trainNumber: string) => {
    const deleted = deleteCustomTrain(trainNumber);
    setConfirmDeleteNumber(null);
    if (editingNumber === trainNumber) {
      cancelEditing();
    }
    if (deleted) {
      toast.success(`Train ${trainNumber} deleted.`);
    }
  };

  const filterOptions: ReadonlyArray<{ id: TrainFilter; label: string; count: number }> = [
    { id: "all", label: "All", count: allTrains.length },
    { id: "favourites", label: "Favourites", count: knownFavourites.length },
    { id: "recent", label: "Recent", count: knownRecents.length },
    { id: "custom", label: "Custom", count: custom.length },
  ];

  const emptyCopy =
    query.trim().length > 0
      ? "Try clearing your search or switching to All trains."
      : filter === "favourites"
        ? "Star any train card to pin it to Favourites for one-click access."
        : filter === "recent"
          ? "Trains you load into the console appear here, newest first."
          : filter === "custom"
            ? "Add a custom train above to store your own routes in this browser."
            : "Try another search or add a custom train above.";

  return (
    <>
      <PageHeader eyebrow="Train Database" title="Train Finder & Database">
        Search built-in demo trains, star favourites, revisit recent trains, or manage your own
        custom train records in this browser.
      </PageHeader>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <DemoTag>Built-in demonstration catalogue (not live or verified timetable data)</DemoTag>
        <span className="font-mono text-xs text-muted-foreground tabular-nums">
          {SAMPLE_TRAINS.length} built-in
          {publishedAdminTrains.length > 0
            ? ` · ${publishedAdminTrains.length} published`
            : ""} · {custom.length} custom · {knownFavourites.length} favourites ·{" "}
          {knownRecents.length} recent
        </span>
      </div>

      <Panel title="Add a train" className="mb-5">
        <form onSubmit={saveNew} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="grid gap-1">
            <label
              htmlFor="add-train-number"
              className="text-[11px] font-medium text-muted-foreground"
            >
              Train number
            </label>
            <Input
              id="add-train-number"
              aria-label="Train number"
              inputMode="numeric"
              maxLength={6}
              placeholder="4–6 digits"
              value={addDraft.number}
              onChange={(e) => {
                setAddError(null);
                setAddDraft((prev) => ({
                  ...prev,
                  number: e.target.value.replace(/\D/g, "").slice(0, 6),
                }));
              }}
            />
          </div>
          <div className="grid gap-1">
            <label
              htmlFor="add-train-name"
              className="text-[11px] font-medium text-muted-foreground"
            >
              Train name
            </label>
            <Input
              id="add-train-name"
              aria-label="Train name"
              placeholder="Train name"
              value={addDraft.name}
              onChange={(e) => {
                setAddError(null);
                setAddDraft((prev) => ({ ...prev, name: e.target.value }));
              }}
            />
          </div>
          <div className="grid gap-1">
            <label
              htmlFor="add-train-origin"
              className="text-[11px] font-medium text-muted-foreground"
            >
              Origin station
            </label>
            <Input
              id="add-train-origin"
              aria-label="Origin station"
              placeholder="Origin station"
              value={addDraft.origin}
              onChange={(e) => {
                setAddError(null);
                setAddDraft((prev) => ({ ...prev, origin: e.target.value }));
              }}
            />
          </div>
          <div className="grid gap-1">
            <label
              htmlFor="add-train-destination"
              className="text-[11px] font-medium text-muted-foreground"
            >
              Destination station
            </label>
            <Input
              id="add-train-destination"
              aria-label="Destination station"
              placeholder="Destination station"
              value={addDraft.destination}
              onChange={(e) => {
                setAddError(null);
                setAddDraft((prev) => ({ ...prev, destination: e.target.value }));
              }}
            />
          </div>
          <div className="grid gap-1">
            <label
              htmlFor="add-train-via"
              className="text-[11px] font-medium text-muted-foreground"
            >
              Via stations (optional)
            </label>
            <Input
              id="add-train-via"
              aria-label="Via stations"
              placeholder="Comma-separated"
              value={addDraft.via}
              onChange={(e) => setAddDraft((prev) => ({ ...prev, via: e.target.value }))}
            />
          </div>
          <div className="grid gap-1">
            <label
              htmlFor="add-train-coaches"
              className="text-[11px] font-medium text-muted-foreground"
            >
              Coaches (optional)
            </label>
            <Input
              id="add-train-coaches"
              aria-label="Coach composition"
              placeholder="e.g. S1,S2,B1"
              value={addDraft.coaches}
              onChange={(e) => setAddDraft((prev) => ({ ...prev, coaches: e.target.value }))}
            />
          </div>
          <div className="grid gap-1">
            <label
              htmlFor="add-train-departs"
              className="text-[11px] font-medium text-muted-foreground"
            >
              Departure (optional)
            </label>
            <Input
              id="add-train-departs"
              aria-label="Departure time"
              placeholder="HH:MM"
              value={addDraft.departs}
              onChange={(e) => setAddDraft((prev) => ({ ...prev, departs: e.target.value }))}
            />
          </div>
          <div className="grid gap-1">
            <label
              htmlFor="add-train-arrives"
              className="text-[11px] font-medium text-muted-foreground"
            >
              Arrival (optional)
            </label>
            <Input
              id="add-train-arrives"
              aria-label="Arrival time"
              placeholder="HH:MM"
              value={addDraft.arrives}
              onChange={(e) => setAddDraft((prev) => ({ ...prev, arrives: e.target.value }))}
            />
          </div>
          <div className="grid gap-1">
            <label
              htmlFor="add-train-platform"
              className="text-[11px] font-medium text-muted-foreground"
            >
              Platform number (1–12)
            </label>
            <Input
              id="add-train-platform"
              aria-label="Platform number"
              type="number"
              min="1"
              max="12"
              value={addDraft.platform}
              onChange={(e) => setAddDraft((prev) => ({ ...prev, platform: e.target.value }))}
            />
          </div>
          {addError ? (
            <p
              role="alert"
              data-testid="add-train-error"
              className="text-xs font-medium text-stop sm:col-span-2 lg:col-span-3"
            >
              {addError}
            </p>
          ) : null}
          <div className="sm:col-span-2 lg:col-span-3">
            <Button type="submit">
              <Plus aria-hidden="true" /> Save train
            </Button>
          </div>
        </form>
        <p className="mt-3 text-xs text-muted-foreground">
          Required: number, name, origin and destination. Timings, via stations, platform and
          coaches are optional illustrative details.
        </p>
      </Panel>

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex w-full max-w-xl items-center gap-2">
          <Input
            aria-label="Search trains"
            aria-busy={isFiltering}
            placeholder="Search by train number, name or station"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label="Clear train search"
              onClick={() => setQuery("")}
            >
              <X className="size-3.5" aria-hidden="true" />
              Clear
            </Button>
          ) : null}
          {isFiltering ? (
            <span
              role="status"
              aria-live="polite"
              className="shrink-0 font-mono text-xs text-primary"
            >
              Filtering...
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RadioGroup ariaLabel="Filter trains" className="flex flex-wrap gap-2">
            {filterOptions.map((item) => (
              <ChoiceButton
                key={item.id}
                mode="radio"
                label={`${item.label} (${item.count})`}
                selected={filter === item.id}
                tabIndex={filter === item.id ? 0 : -1}
                onClick={() => setFilter(item.id)}
              >
                {item.label} ({item.count})
              </ChoiceButton>
            ))}
          </RadioGroup>
          {filter === "recent" && knownRecents.length > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                clearRecentTrains();
                toast.success("Recent train history cleared.");
              }}
            >
              Clear recent
            </Button>
          ) : null}
        </div>
      </div>

      {trains.length === 0 ? (
        <EmptyState title="No trains found">{emptyCopy}</EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {trains.map((train) => {
            const isCustom = customTrainNumberSet.has(train.number);
            const isAdminPublished = !isCustom && publishedNumberSet.has(train.number);
            const isFav = favouriteSet.has(train.number);
            const isEditing = isCustom && editingNumber === train.number;
            const isConfirmingDelete = isCustom && confirmDeleteNumber === train.number;

            return (
              <Panel
                key={`${isCustom ? "custom" : isAdminPublished ? "published" : "demo"}-${train.number}`}
                title={
                  isCustom
                    ? "Your saved train"
                    : isAdminPublished
                      ? "Published catalogue train"
                      : "Built-in demo catalogue"
                }
                aside={
                  <div className="flex items-center gap-1">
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
                      data-testid={`favourite-toggle-${train.number}`}
                      onClick={() => toggleFavouriteTrain(train.number)}
                    >
                      <Star
                        className={`size-4 ${isFav ? "fill-primary text-primary" : "text-muted-foreground"}`}
                        aria-hidden="true"
                      />
                    </Button>
                    {isCustom ? (
                      <>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Edit train ${train.number}`}
                          data-testid={`edit-train-${train.number}`}
                          onClick={() => (isEditing ? cancelEditing() : startEditing(train))}
                        >
                          <Pencil className="size-4" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Delete train ${train.number}`}
                          data-testid={`delete-train-${train.number}`}
                          onClick={() =>
                            setConfirmDeleteNumber((curr) =>
                              curr === train.number ? null : train.number,
                            )
                          }
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </>
                    ) : (
                      <DemoTag />
                    )}
                  </div>
                }
              >
                {isEditing ? (
                  <form
                    onSubmit={saveEdit}
                    className="grid gap-2.5"
                    data-testid={`edit-form-${train.number}`}
                  >
                    <div className="grid gap-2 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
                      <div className="grid gap-1">
                        <label
                          htmlFor={`edit-train-num-${train.number}`}
                          className="text-[11px] font-medium text-muted-foreground"
                        >
                          Train no.
                        </label>
                        <Input
                          id={`edit-train-num-${train.number}`}
                          aria-label="Edit train number"
                          inputMode="numeric"
                          maxLength={6}
                          placeholder="4–6 digits"
                          value={editDraft.number}
                          onChange={(e) => {
                            setEditError(null);
                            setEditDraft((prev) => ({
                              ...prev,
                              number: e.target.value.replace(/\D/g, "").slice(0, 6),
                            }));
                          }}
                        />
                      </div>
                      <div className="grid gap-1">
                        <label
                          htmlFor={`edit-train-name-${train.number}`}
                          className="text-[11px] font-medium text-muted-foreground"
                        >
                          Train name
                        </label>
                        <Input
                          id={`edit-train-name-${train.number}`}
                          aria-label="Edit train name"
                          placeholder="Train name"
                          value={editDraft.name}
                          onChange={(e) => {
                            setEditError(null);
                            setEditDraft((prev) => ({ ...prev, name: e.target.value }));
                          }}
                        />
                      </div>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="grid gap-1">
                        <label
                          htmlFor={`edit-train-origin-${train.number}`}
                          className="text-[11px] font-medium text-muted-foreground"
                        >
                          Origin station
                        </label>
                        <Input
                          id={`edit-train-origin-${train.number}`}
                          aria-label="Edit origin station"
                          placeholder="Origin station"
                          value={editDraft.origin}
                          onChange={(e) => {
                            setEditError(null);
                            setEditDraft((prev) => ({ ...prev, origin: e.target.value }));
                          }}
                        />
                      </div>
                      <div className="grid gap-1">
                        <label
                          htmlFor={`edit-train-dest-${train.number}`}
                          className="text-[11px] font-medium text-muted-foreground"
                        >
                          Destination station
                        </label>
                        <Input
                          id={`edit-train-dest-${train.number}`}
                          aria-label="Edit destination station"
                          placeholder="Destination station"
                          value={editDraft.destination}
                          onChange={(e) => {
                            setEditError(null);
                            setEditDraft((prev) => ({ ...prev, destination: e.target.value }));
                          }}
                        />
                      </div>
                    </div>
                    <div className="grid gap-1">
                      <label
                        htmlFor={`edit-train-via-${train.number}`}
                        className="text-[11px] font-medium text-muted-foreground"
                      >
                        Via stations (optional)
                      </label>
                      <Input
                        id={`edit-train-via-${train.number}`}
                        aria-label="Edit via stations"
                        placeholder="Comma-separated"
                        value={editDraft.via}
                        onChange={(e) => setEditDraft((prev) => ({ ...prev, via: e.target.value }))}
                      />
                    </div>
                    <div className="grid gap-1">
                      <label
                        htmlFor={`edit-train-coaches-${train.number}`}
                        className="text-[11px] font-medium text-muted-foreground"
                      >
                        Coaches (optional)
                      </label>
                      <Input
                        id={`edit-train-coaches-${train.number}`}
                        aria-label="Edit coach composition"
                        placeholder="Comma-separated"
                        value={editDraft.coaches}
                        onChange={(e) =>
                          setEditDraft((prev) => ({ ...prev, coaches: e.target.value }))
                        }
                      />
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <div className="grid gap-1">
                        <label
                          htmlFor={`edit-train-dep-${train.number}`}
                          className="text-[11px] font-medium text-muted-foreground"
                        >
                          Departure
                        </label>
                        <Input
                          id={`edit-train-dep-${train.number}`}
                          aria-label="Edit departure time"
                          placeholder="HH:MM"
                          value={editDraft.departs}
                          onChange={(e) =>
                            setEditDraft((prev) => ({ ...prev, departs: e.target.value }))
                          }
                        />
                      </div>
                      <div className="grid gap-1">
                        <label
                          htmlFor={`edit-train-arr-${train.number}`}
                          className="text-[11px] font-medium text-muted-foreground"
                        >
                          Arrival
                        </label>
                        <Input
                          id={`edit-train-arr-${train.number}`}
                          aria-label="Edit arrival time"
                          placeholder="HH:MM"
                          value={editDraft.arrives}
                          onChange={(e) =>
                            setEditDraft((prev) => ({ ...prev, arrives: e.target.value }))
                          }
                        />
                      </div>
                      <div className="grid gap-1">
                        <label
                          htmlFor={`edit-train-pf-${train.number}`}
                          className="text-[11px] font-medium text-muted-foreground"
                        >
                          Platform
                        </label>
                        <Input
                          id={`edit-train-pf-${train.number}`}
                          aria-label="Edit platform number"
                          type="number"
                          min="1"
                          max="12"
                          value={editDraft.platform}
                          onChange={(e) =>
                            setEditDraft((prev) => ({ ...prev, platform: e.target.value }))
                          }
                        />
                      </div>
                    </div>
                    {editError ? (
                      <p
                        role="alert"
                        data-testid="edit-train-error"
                        className="text-xs font-medium text-stop"
                      >
                        {editError}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button type="submit" size="sm">
                        <Check aria-hidden="true" /> Save changes
                      </Button>
                      <Button type="button" size="sm" variant="outline" onClick={cancelEditing}>
                        <X aria-hidden="true" /> Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <>
                    <p className="font-mono text-sm text-primary">{train.number}</p>
                    <h2 className="mt-1 font-display text-xl font-semibold">{train.name}</h2>
                    <p className="mt-2 text-sm">
                      {train.origin} → {train.destination}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Via {train.via.length ? train.via.join(", ") : "Not specified"}
                    </p>
                    <p className="mt-3 font-mono text-xs text-muted-foreground">
                      Dep {train.departs} · Arr {train.arrives} · PF {train.platform ?? "--"}
                    </p>
                    {train.coaches.length ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Coaches: {train.coaches.join(" · ")}
                      </p>
                    ) : null}

                    {isConfirmingDelete ? (
                      <div
                        role="alertdialog"
                        aria-label={`Confirm delete train ${train.number}`}
                        className="mt-3 rounded-md border border-stop/60 bg-secondary p-3 text-xs"
                      >
                        <p className="font-medium text-foreground">
                          Delete custom train {train.number} ({train.name})?
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={() => handleConfirmDelete(train.number)}
                          >
                            Confirm delete
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setConfirmDeleteNumber(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : null}

                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button
                        type="button"
                        onClick={() => {
                          selectTrain(train);
                          void navigate({ to: "/" });
                        }}
                      >
                        <TrainFront aria-hidden="true" /> Use this train
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        data-testid={`queue-train-${train.number}`}
                        onClick={() => {
                          const res = enqueueTrain(train, { sourceLabel: "Train Finder" });
                          if (!res.ok) {
                            toast.error(res.error ?? "Could not add train to queue.");
                            return;
                          }
                          toast.success(`Added ${train.number} ${train.name} to queue.`);
                        }}
                      >
                        <ListPlus aria-hidden="true" /> Add to queue
                      </Button>
                    </div>
                  </>
                )}
              </Panel>
            );
          })}
        </div>
      )}
    </>
  );
}
