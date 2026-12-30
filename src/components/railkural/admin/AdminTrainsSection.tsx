import { ArrowDown, ArrowUp, Check, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AdminClientError,
  createAdminTrain,
  deleteAdminTrain,
  updateAdminTrain,
} from "@/lib/railkural/admin-client";
import {
  trainInputSchema,
  type ManagedTrainRecord,
  type TrainStatus,
} from "@/lib/railkural/admin-types";

interface AdminTrainsSectionProps {
  trains: ManagedTrainRecord[];
  databaseConfigured: boolean;
  isOffline: boolean;
  onRefresh: () => Promise<void>;
}

interface TrainFormState {
  number: string;
  name: string;
  origin: string;
  destination: string;
  via: string[];
  departs: string;
  arrives: string;
  platform: string;
  coachesText: string;
  status: TrainStatus;
}

const EMPTY_FORM: TrainFormState = {
  number: "",
  name: "",
  origin: "",
  destination: "",
  via: [],
  departs: "",
  arrives: "",
  platform: "",
  coachesText: "",
  status: "draft",
};

function recordToForm(train: ManagedTrainRecord): TrainFormState {
  const viaList = Array.isArray(train.via)
    ? train.via.filter((s): s is string => typeof s === "string")
    : [];
  const coachesList = Array.isArray(train.coaches)
    ? train.coaches.filter((c): c is string => typeof c === "string")
    : [];
  const departs = typeof train.departs === "string" ? train.departs : "--:--";
  const arrives = typeof train.arrives === "string" ? train.arrives : "--:--";
  return {
    number: typeof train.number === "string" ? train.number : "",
    name: typeof train.name === "string" ? train.name : "",
    origin: typeof train.origin === "string" ? train.origin : "",
    destination: typeof train.destination === "string" ? train.destination : "",
    via: viaList,
    departs: departs === "--:--" ? "" : departs,
    arrives: arrives === "--:--" ? "" : arrives,
    platform:
      typeof train.platform === "number" && Number.isFinite(train.platform)
        ? String(train.platform)
        : "",
    coachesText: coachesList.join(", "),
    status: train.status === "published" ? "published" : "draft",
  };
}

export function AdminTrainsSection({
  trains,
  databaseConfigured,
  isOffline,
  onRefresh,
}: AdminTrainsSectionProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | TrainStatus>("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<TrainFormState>(EMPTY_FORM);
  const [newStop, setNewStop] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const mutationsDisabled = !databaseConfigured || isOffline || busy;

  const filteredTrains = useMemo(() => {
    const clean = search.trim().toLowerCase();
    return trains.filter((train) => {
      if (statusFilter !== "all" && train.status !== statusFilter) return false;
      if (!clean) return true;
      const viaStops = Array.isArray(train.via) ? train.via : [];
      return [train.number, train.name, train.origin, train.destination, ...viaStops].some(
        (v) => typeof v === "string" && v.toLowerCase().includes(clean),
      );
    });
  }, [trains, search, statusFilter]);

  const startCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setNewStop("");
    setFormError(null);
    setFormOpen(true);
  };

  const startEdit = (train: ManagedTrainRecord) => {
    if (!databaseConfigured || isOffline || busy) return;
    setEditingId(train.id);
    setForm(recordToForm(train));
    setNewStop("");
    setFormError(null);
    setConfirmDeleteId(null);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
    setNewStop("");
    setFormError(null);
  };

  const addIntermediateStop = () => {
    const trimmed = newStop.trim();
    if (!trimmed) return;
    if (form.via.length >= 30) {
      setFormError("A maximum of 30 intermediate stations is supported.");
      return;
    }
    setForm((prev) => ({ ...prev, via: [...prev.via, trimmed] }));
    setNewStop("");
    setFormError(null);
  };

  const moveStop = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= form.via.length) return;
    setForm((prev) => {
      const next = [...prev.via];
      const current = next[index];
      const swap = next[target];
      if (current === undefined || swap === undefined) return prev;
      next[index] = swap;
      next[target] = current;
      return { ...prev, via: next };
    });
  };

  const removeStop = (index: number) => {
    setForm((prev) => ({ ...prev, via: prev.via.filter((_, i) => i !== index) }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mutationsDisabled) return;
    setFormError(null);

    const parsedPlatform = form.platform.trim() === "" ? null : Number(form.platform.trim());
    if (
      parsedPlatform !== null &&
      (!Number.isInteger(parsedPlatform) || parsedPlatform < 1 || parsedPlatform > 12)
    ) {
      setFormError("Platform number must be between 1 and 12, or left blank.");
      return;
    }

    const candidate = {
      number: form.number.trim(),
      name: form.name.trim(),
      origin: form.origin.trim(),
      destination: form.destination.trim(),
      via: form.via.map((s) => s.trim()).filter(Boolean),
      departs: form.departs.trim(),
      arrives: form.arrives.trim(),
      platform: parsedPlatform,
      coaches: form.coachesText
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean),
      status: form.status,
    };

    const validated = trainInputSchema.safeParse(candidate);
    if (!validated.success) {
      setFormError(validated.error.issues[0]?.message ?? "Please review the train details.");
      return;
    }

    setBusy(true);
    try {
      if (editingId) {
        await updateAdminTrain(editingId, validated.data);
        toast.success(`Updated train ${validated.data.number}.`);
      } else {
        await createAdminTrain(validated.data);
        toast.success(`Added train ${validated.data.number}.`);
      }
      closeForm();
      await onRefresh();
    } catch (error) {
      const msg =
        error instanceof AdminClientError
          ? error.message
          : "Unable to save train record right now.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const togglePublish = async (train: ManagedTrainRecord) => {
    if (mutationsDisabled) return;
    const nextStatus: TrainStatus = train.status === "published" ? "draft" : "published";
    setBusy(true);
    try {
      await updateAdminTrain(train.id, { status: nextStatus });
      toast.success(
        nextStatus === "published"
          ? `Published train ${train.number} to public Train Finder.`
          : `Unpublished train ${train.number} (saved as draft).`,
      );
      await onRefresh();
    } catch (error) {
      toast.error(
        error instanceof AdminClientError ? error.message : "Could not update publish status.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string, number: string) => {
    if (mutationsDisabled) return;
    setBusy(true);
    try {
      await deleteAdminTrain(id);
      setConfirmDeleteId(null);
      toast.success(`Deleted train ${number}.`);
      await onRefresh();
    } catch (error) {
      toast.error(error instanceof AdminClientError ? error.message : "Could not delete train.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">Train Management</h2>
          <p className="text-xs text-muted-foreground">
            Published trains appear automatically in the public Train Finder alongside built-in and
            user-saved trains. Leading zeros in train numbers are preserved.
          </p>
        </div>
        <Button type="button" onClick={startCreate} disabled={mutationsDisabled}>
          <Plus className="size-4" aria-hidden="true" />
          Add Train
        </Button>
      </div>

      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          if (!open && !busy) {
            closeForm();
          }
        }}
      >
        <DialogContent
          className="max-h-[90vh] max-w-3xl overflow-y-auto border-primary/50 bg-card p-5 sm:p-6"
          onEscapeKeyDown={(e) => {
            if (busy) e.preventDefault();
          }}
          onInteractOutside={(e) => {
            if (busy) e.preventDefault();
          }}
        >
          <DialogHeader className="border-b border-border pr-8 pb-3 text-left">
            <DialogTitle className="font-display text-base font-semibold text-white">
              {editingId ? "Edit Managed Train" : "Create Managed Train"}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {editingId
                ? "Update the selected train details and click Save Train Changes. Cancel discards edits."
                : "Enter train details and save to add it to the managed catalogue."}
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="space-y-4"
            data-testid="admin-train-form"
            noValidate
          >
            {formError ? (
              <p
                role="alert"
                className="rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-red-200"
              >
                {formError}
              </p>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5">
                <Label htmlFor="adm-train-number">Train number (4–6 digits)</Label>
                <Input
                  id="adm-train-number"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="e.g. 02635"
                  value={form.number}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      number: e.target.value.replace(/\D/g, "").slice(0, 6),
                    }))
                  }
                  disabled={busy}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2 lg:col-span-2">
                <Label htmlFor="adm-train-name">Train name</Label>
                <Input
                  id="adm-train-name"
                  placeholder="e.g. Vaigai Superfast Express"
                  value={form.name}
                  onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                  disabled={busy}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="adm-train-status">Status</Label>
                <select
                  id="adm-train-status"
                  value={form.status}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      status: e.target.value === "published" ? "published" : "draft",
                    }))
                  }
                  disabled={busy}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                >
                  <option value="draft">Draft (admin only)</option>
                  <option value="published">Published (public Train Finder)</option>
                </select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="adm-train-origin">Origin station</Label>
                <Input
                  id="adm-train-origin"
                  placeholder="e.g. Chennai Egmore"
                  value={form.origin}
                  onChange={(e) => setForm((prev) => ({ ...prev, origin: e.target.value }))}
                  disabled={busy}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="adm-train-dest">Destination station</Label>
                <Input
                  id="adm-train-dest"
                  placeholder="e.g. Madurai Junction"
                  value={form.destination}
                  onChange={(e) => setForm((prev) => ({ ...prev, destination: e.target.value }))}
                  disabled={busy}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="adm-train-departs">Departure (HH:MM, optional)</Label>
                <Input
                  id="adm-train-departs"
                  placeholder="13:50"
                  value={form.departs}
                  onChange={(e) => setForm((prev) => ({ ...prev, departs: e.target.value }))}
                  disabled={busy}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="adm-train-arrives">Arrival (HH:MM, optional)</Label>
                <Input
                  id="adm-train-arrives"
                  placeholder="21:15"
                  value={form.arrives}
                  onChange={(e) => setForm((prev) => ({ ...prev, arrives: e.target.value }))}
                  disabled={busy}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="adm-train-platform">Platform (1–12, optional)</Label>
                <Input
                  id="adm-train-platform"
                  type="number"
                  min={1}
                  max={12}
                  placeholder="Leave blank if unset"
                  value={form.platform}
                  onChange={(e) => setForm((prev) => ({ ...prev, platform: e.target.value }))}
                  disabled={busy}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="adm-train-coaches">Coaches (comma-separated)</Label>
                <Input
                  id="adm-train-coaches"
                  placeholder="D1, D2, C1, B1, S1"
                  value={form.coachesText}
                  onChange={(e) => setForm((prev) => ({ ...prev, coachesText: e.target.value }))}
                  disabled={busy}
                />
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-border bg-black/40 p-4">
              <Label htmlFor="adm-add-stop">Intermediate stations (add &amp; reorder)</Label>
              <div className="flex gap-2">
                <Input
                  id="adm-add-stop"
                  placeholder="Station name (e.g. Villupuram Junction)"
                  value={newStop}
                  onChange={(e) => setNewStop(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addIntermediateStop();
                    }
                  }}
                  disabled={busy}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={addIntermediateStop}
                  disabled={busy}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  Add Stop
                </Button>
              </div>
              {form.via.length > 0 ? (
                <ol className="mt-2 space-y-1.5">
                  {form.via.map((stop, idx) => (
                    <li
                      key={`${stop}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-1.5 text-xs"
                    >
                      <span className="truncate text-white">
                        <span className="mr-2 font-mono text-muted-foreground">{idx + 1}.</span>
                        {stop}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-7"
                          aria-label={`Move ${stop} up`}
                          disabled={idx === 0 || busy}
                          onClick={() => moveStop(idx, -1)}
                        >
                          <ArrowUp className="size-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-7"
                          aria-label={`Move ${stop} down`}
                          disabled={idx === form.via.length - 1 || busy}
                          onClick={() => moveStop(idx, 1)}
                        >
                          <ArrowDown className="size-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-7 text-destructive"
                          aria-label={`Remove ${stop}`}
                          disabled={busy}
                          onClick={() => removeStop(idx)}
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-muted-foreground">No intermediate stations added yet.</p>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={mutationsDisabled}>
                <Check className="size-4" aria-hidden="true" />
                {busy ? "Saving..." : editingId ? "Save Train Changes" : "Create Train"}
              </Button>
              <Button type="button" variant="outline" onClick={closeForm} disabled={busy}>
                Cancel
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full max-w-md">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            aria-label="Search managed trains"
            placeholder="Search by number, name or station"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {(["all", "published", "draft"] as const).map((status) => (
            <Button
              key={status}
              type="button"
              size="sm"
              variant={statusFilter === status ? "default" : "outline"}
              onClick={() => setStatusFilter(status)}
            >
              {status === "all"
                ? `All (${trains.length})`
                : status === "published"
                  ? `Published (${trains.filter((t) => t.status === "published").length})`
                  : `Draft (${trains.filter((t) => t.status === "draft").length})`}
            </Button>
          ))}
        </div>
      </div>

      {filteredTrains.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          {!databaseConfigured
            ? "Connect DATABASE_URL to manage persistent trains."
            : trains.length === 0
              ? "No managed trains yet. Click Add Train to create your first record."
              : "No trains match the current filter."}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filteredTrains.map((train) => (
            <article
              key={train.id}
              data-testid={`admin-train-${train.number}`}
              className={`rounded-xl border bg-card p-4 transition-colors ${
                formOpen && editingId === train.id ? "border-primary/70" : "border-border"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-primary tabular-nums">
                      {train.number}
                    </span>
                    <span
                      className={`font-mono text-[10px] font-semibold tracking-wider uppercase ${
                        train.status === "published" ? "text-go" : "text-muted-foreground"
                      }`}
                    >
                      {train.status}
                    </span>
                  </div>
                  <h3 className="mt-1 truncate font-display text-lg font-semibold text-white">
                    {train.name}
                  </h3>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Edit train ${train.number}`}
                    title={`Edit train ${train.number}`}
                    disabled={mutationsDisabled}
                    onClick={() => startEdit(train)}
                  >
                    <Pencil className="size-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="text-destructive"
                    aria-label={`Delete train ${train.number}`}
                    disabled={mutationsDisabled}
                    onClick={() =>
                      setConfirmDeleteId((curr) => (curr === train.id ? null : train.id))
                    }
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>

              <p className="mt-2 text-sm text-foreground">
                {train.origin} → {train.destination}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Via:{" "}
                {Array.isArray(train.via) && train.via.length > 0 ? train.via.join(" → ") : "None"}
              </p>
              <p className="mt-2 font-mono text-xs text-muted-foreground">
                Dep {train.departs} · Arr {train.arrives} · PF {train.platform ?? "--"}
              </p>
              {Array.isArray(train.coaches) && train.coaches.length > 0 ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  Coaches: {train.coaches.join(" · ")}
                </p>
              ) : null}

              {confirmDeleteId === train.id ? (
                <div
                  role="alertdialog"
                  aria-label={`Confirm delete train ${train.number}`}
                  className="mt-3 rounded-lg border border-destructive/60 bg-destructive/10 p-3 text-xs"
                >
                  <p className="font-medium text-white">
                    Permanently delete train {train.number} ({train.name})?
                  </p>
                  <div className="mt-2 flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={mutationsDisabled}
                      onClick={() => void handleDelete(train.id, train.number)}
                    >
                      Confirm Delete
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : null}

              <div className="mt-3 border-t border-border pt-3">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={mutationsDisabled}
                  onClick={() => void togglePublish(train)}
                >
                  {train.status === "published" ? "Unpublish (Move to Draft)" : "Publish to Public"}
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
