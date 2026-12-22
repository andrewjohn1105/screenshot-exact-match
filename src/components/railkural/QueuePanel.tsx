import { useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bell,
  BellOff,
  CalendarClock,
  CopyPlus,
  ListPlus,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Repeat,
  SkipForward,
  Square,
  Trash2,
  Workflow,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Panel, RadioGroup } from "@/components/railkural/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  ANNOUNCEMENT_TYPES,
  LANGUAGES,
  getOrderedLanguages,
  typeInfo,
  validateForm,
} from "@/lib/railkural/announcements";
import {
  buildWorkflowStageDrafts,
  DEFAULT_REPEAT_CONFIG,
  findNextEligibleQueueItem,
  findNextScheduledQueueItem,
  formatCountdown,
  formatLocalDateTimeInput,
  formatScheduledDisplay,
  MAX_REPEAT_COUNT,
  MAX_REPEAT_INTERVAL_MIN,
  MAX_WORKFLOW_OFFSET_MINUTES,
  MIN_REPEAT_COUNT,
  MIN_REPEAT_INTERVAL_MIN,
  normalizeRepeatConfig,
  REPEAT_PRESET_MINUTES,
  validateRepeatConfig,
  validateScheduleInput,
  validateWorkflowStages,
  WORKFLOW_PRESETS,
} from "@/lib/railkural/queue";
import { PLATFORM_NUMBERS } from "@/lib/railkural/sample-data";
import { useRailKural } from "@/lib/railkural/store";
import type {
  AnnouncementForm,
  Language,
  QueuedAnnouncement,
  QueueRepeatConfig,
  WorkflowPresetId,
  WorkflowStageDraft,
} from "@/lib/railkural/types";

type QueueStatusFilter = "all" | "ready" | "scheduled" | "overdue" | "failed" | "completed";

function isFutureScheduled(item: QueuedAnnouncement, nowMs: number): boolean {
  return item.status === "pending" && item.scheduledAt !== null && item.scheduledAt > nowMs;
}

function getDisplayStatus(
  item: QueuedAnnouncement,
  nowMs: number,
): { label: string; badgeClass: string } {
  if (item.status === "playing") {
    return {
      label: "Playing",
      badgeClass: "border-go/45 bg-go/15 text-go font-semibold",
    };
  }
  if (isFutureScheduled(item, nowMs)) {
    return {
      label: "Scheduled",
      badgeClass: "border-primary/40 bg-primary/15 text-primary font-semibold",
    };
  }
  if (item.status === "pending") {
    return {
      label: "Ready",
      badgeClass: "border-border bg-secondary/70 text-foreground font-medium",
    };
  }
  if (item.status === "overdue") {
    return {
      label: "Overdue",
      badgeClass: "border-amber-500/45 bg-amber-500/15 text-amber-500 font-semibold",
    };
  }
  if (item.status === "failed") {
    return {
      label: "Failed",
      badgeClass: "border-destructive/45 bg-destructive/15 text-stop font-semibold",
    };
  }
  if (item.status === "completed") {
    return {
      label: "Completed",
      badgeClass: "border-border bg-muted/50 text-muted-foreground",
    };
  }
  return {
    label: "Cancelled",
    badgeClass: "border-border bg-muted/40 text-muted-foreground",
  };
}

interface EditQueueDraft {
  form: AnnouncementForm;
  scheduleInput: string;
  repeat: QueueRepeatConfig;
}

function makeEditDraft(item: QueuedAnnouncement): EditQueueDraft {
  return {
    form: { ...item.form, languages: [...item.form.languages] },
    scheduleInput: item.scheduledAt !== null ? formatLocalDateTimeInput(item.scheduledAt) : "",
    repeat: { ...item.repeat },
  };
}

export function QueuePanel() {
  const navigate = useNavigate();
  const {
    form,
    queue,
    activeQueueItemId,
    playbackState,
    schedulerArmed,
    autoplayUnlocked,
    isPageVisible,
    schedulerBlockedReason,
    enqueueForm,
    enqueueWorkflowStages,
    updateQueueItem,
    duplicateQueueItem,
    removeQueueItem,
    reorderQueueItem,
    clearQueue,
    cancelScheduledQueueItem,
    playQueue,
    playNextInQueue,
    playQueueItemNow,
    pauseQueuePlayback,
    resumeQueuePlayback,
    skipCurrentQueueItem,
    stopQueuePlayback,
    retryQueueItem,
    armScheduler,
    hasPlaybackController,
  } = useRailKural();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Add with schedule / repeat options
  const [showAddOptions, setShowAddOptions] = useState(false);
  const [addScheduleInput, setAddScheduleInput] = useState("");
  const [addRepeat, setAddRepeat] = useState<QueueRepeatConfig>(() => ({
    ...DEFAULT_REPEAT_CONFIG,
  }));
  const [addOptionError, setAddOptionError] = useState<string | null>(null);

  // Workflow builder
  const [showWorkflowBuilder, setShowWorkflowBuilder] = useState(false);
  const [workflowPreset, setWorkflowPreset] = useState<WorkflowPresetId>("arrival_cycle");
  const [workflowStages, setWorkflowStages] = useState<WorkflowStageDraft[]>(() =>
    buildWorkflowStageDrafts("arrival_cycle", form),
  );
  const [workflowError, setWorkflowError] = useState<string | null>(null);

  // Inline queue item edit & list filter
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<EditQueueDraft | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<QueueStatusFilter>("all");

  const hasFutureScheduled = useMemo(
    () => queue.some((item) => item.status === "pending" && item.scheduledAt !== null),
    [queue],
  );

  useEffect(() => {
    if (!hasFutureScheduled) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasFutureScheduled]);

  const activeItem = useMemo(
    () => queue.find((item) => item.id === activeQueueItemId) ?? null,
    [queue, activeQueueItemId],
  );
  const nextScheduled = useMemo(() => findNextScheduledQueueItem(queue, nowMs), [queue, nowMs]);
  const nextEligible = useMemo(() => findNextEligibleQueueItem(queue, nowMs), [queue, nowMs]);

  const statusCounts = useMemo(() => {
    let ready = 0;
    let scheduled = 0;
    let playing = 0;
    let overdue = 0;
    let failed = 0;
    let completed = 0;
    for (const item of queue) {
      if (item.status === "playing") playing += 1;
      else if (isFutureScheduled(item, nowMs)) scheduled += 1;
      else if (item.status === "pending") ready += 1;
      else if (item.status === "overdue") overdue += 1;
      else if (item.status === "failed") failed += 1;
      else if (item.status === "completed") completed += 1;
    }
    return { ready, scheduled, playing, overdue, failed, completed };
  }, [queue, nowMs]);

  const filteredQueue = useMemo(() => {
    if (statusFilter === "all") return queue;
    return queue.filter((item) => {
      if (statusFilter === "ready") {
        return item.status === "pending" && !isFutureScheduled(item, nowMs);
      }
      if (statusFilter === "scheduled") {
        return isFutureScheduled(item, nowMs);
      }
      return item.status === statusFilter;
    });
  }, [queue, statusFilter, nowMs]);

  const isAudioActive = playbackState.status === "starting" || playbackState.status === "playing";
  const isPaused = playbackState.status === "paused";
  const isBusyWithQueue = activeQueueItemId !== null && (isAudioActive || isPaused);

  const routeToDashboardIfNeeded = () => {
    if (!hasPlaybackController()) {
      void navigate({ to: "/" });
    }
  };

  const handleAddCurrent = (withOptions: boolean) => {
    setAddOptionError(null);
    let scheduledAt: number | null = null;
    let repeat: QueueRepeatConfig | undefined;

    if (withOptions) {
      if (addScheduleInput.trim()) {
        const res = validateScheduleInput(addScheduleInput, Date.now());
        if (!res.ok) {
          setAddOptionError(res.error);
          return;
        }
        scheduledAt = res.timestamp;
      }
      const normalizedRepeat = normalizeRepeatConfig(addRepeat);
      const repeatErr = validateRepeatConfig(normalizedRepeat);
      if (repeatErr) {
        setAddOptionError(repeatErr);
        return;
      }
      repeat = normalizedRepeat;
    }

    const result = enqueueForm(form, {
      scheduledAt,
      ...(repeat ? { repeat } : {}),
      sourceLabel: scheduledAt ? "Scheduled from Console" : "Announcement Console",
    });
    if (!result.ok) {
      const msg = result.error ?? "Complete train details before adding to queue.";
      if (withOptions) setAddOptionError(msg);
      toast.error(msg);
      return;
    }

    toast.success(
      scheduledAt
        ? `Scheduled ${form.trainNumber} ${form.trainName} for ${formatScheduledDisplay(scheduledAt)}.`
        : `Added ${form.trainNumber} ${form.trainName} to queue.`,
    );
    if (withOptions) {
      setAddScheduleInput("");
      setAddRepeat({ ...DEFAULT_REPEAT_CONFIG });
      setShowAddOptions(false);
    }
  };

  const selectWorkflowPreset = (presetId: WorkflowPresetId) => {
    setWorkflowPreset(presetId);
    setWorkflowStages(buildWorkflowStageDrafts(presetId, form));
    setWorkflowError(null);
  };

  const updateWorkflowStage = (stageId: string, patch: Partial<WorkflowStageDraft>) => {
    setWorkflowError(null);
    setWorkflowStages((prev) =>
      prev.map((stage) => (stage.id === stageId ? { ...stage, ...patch } : stage)),
    );
  };

  const removeWorkflowStage = (stageId: string) => {
    setWorkflowError(null);
    setWorkflowStages((prev) => (prev.length > 1 ? prev.filter((s) => s.id !== stageId) : prev));
  };

  const handleAddWorkflow = (startImmediately: boolean) => {
    setWorkflowError(null);
    const stagesErr = validateWorkflowStages(workflowStages);
    if (stagesErr) {
      setWorkflowError(stagesErr);
      return;
    }

    const errorsMap = validateForm(form);
    const firstFormErr = Object.values(errorsMap).find(Boolean);
    if (firstFormErr) {
      setWorkflowError(`Complete current console train details first: ${firstFormErr}`);
      return;
    }

    const presetMeta = WORKFLOW_PRESETS.find((p) => p.id === workflowPreset);
    const res = enqueueWorkflowStages(
      presetMeta?.label ?? "Station Workflow",
      workflowStages,
      form,
    );
    if (!res.ok) {
      setWorkflowError(res.error ?? "Could not create workflow stages.");
      return;
    }

    const addedItems = res.items ?? [];
    toast.success(`Added ${addedItems.length || workflowStages.length} workflow stages to queue.`);
    setShowWorkflowBuilder(false);

    if (startImmediately) {
      const firstAdded = addedItems[0];
      const hasDelayedStage = addedItems.some((item) => item.scheduledAt !== null);
      if (hasDelayedStage) {
        armScheduler(true);
      }
      if (firstAdded) {
        if (firstAdded.scheduledAt !== null) {
          toast.info(
            `Stage 1 scheduled for ${formatScheduledDisplay(firstAdded.scheduledAt)} — auto-play armed.`,
          );
          routeToDashboardIfNeeded();
          return;
        }
        const startRes = playQueueItemNow(firstAdded.id, {
          autoAdvance: true,
          forceRestart: false,
        });
        if (!startRes.ok) {
          toast.error(startRes.error ?? "Workflow queued, but playback could not start right now.");
          return;
        }
        routeToDashboardIfNeeded();
      }
    }
  };

  const startInlineEdit = (item: QueuedAnnouncement) => {
    if (item.status === "playing") return;
    setEditingId(item.id);
    setEditDraft(makeEditDraft(item));
    setEditError(null);
  };

  const cancelInlineEdit = () => {
    setEditingId(null);
    setEditDraft(null);
    setEditError(null);
  };

  const toggleEditLanguage = (lang: Language) => {
    setEditError(null);
    setEditDraft((prev) => {
      if (!prev) return prev;
      const exists = prev.form.languages.includes(lang);
      const nextRaw = exists
        ? prev.form.languages.filter((item) => item !== lang)
        : [...prev.form.languages, lang];
      const next = getOrderedLanguages(nextRaw);
      if (next.length === 0) {
        setEditError("Keep at least one announcement language selected.");
        return prev;
      }
      return {
        ...prev,
        form: { ...prev.form, languages: next },
      };
    });
  };

  const saveInlineEdit = () => {
    if (!editingId || !editDraft) return;
    setEditError(null);

    const normalizedForm: AnnouncementForm = {
      ...editDraft.form,
      languages: getOrderedLanguages(editDraft.form.languages),
    };
    const formErrors = validateForm(normalizedForm);
    const firstFormErr = Object.values(formErrors).find(Boolean);
    if (firstFormErr) {
      setEditError(firstFormErr);
      return;
    }

    let scheduledAt: number | null = null;
    if (editDraft.scheduleInput.trim()) {
      const schedRes = validateScheduleInput(editDraft.scheduleInput, Date.now());
      if (!schedRes.ok) {
        setEditError(schedRes.error);
        return;
      }
      scheduledAt = schedRes.timestamp;
    }

    const normalizedRepeat = normalizeRepeatConfig({
      ...editDraft.repeat,
      completedCount: editDraft.repeat.completedCount,
    });
    const repeatErr = validateRepeatConfig(normalizedRepeat);
    if (repeatErr) {
      setEditError(repeatErr);
      return;
    }

    const res = updateQueueItem(editingId, {
      form: normalizedForm,
      scheduledAt,
      repeat: normalizedRepeat,
    });
    if (!res.ok) {
      setEditError(res.error ?? "Could not save changes.");
      return;
    }

    toast.success("Queue item updated.");
    cancelInlineEdit();
  };

  const handlePlayQueue = () => {
    const res = playQueue();
    if (!res.ok) {
      toast.error(res.error ?? "No ready announcement in queue.");
      return;
    }
    routeToDashboardIfNeeded();
  };

  const handlePlayNext = () => {
    const res = playNextInQueue();
    if (!res.ok) {
      toast.error(res.error ?? "No ready announcement in queue.");
      return;
    }
    routeToDashboardIfNeeded();
  };

  const handlePlayItemNow = (id: string) => {
    const res = playQueueItemNow(id);
    if (!res.ok) {
      toast.error(res.error ?? "Cannot start item while another announcement is playing.");
      return;
    }
    routeToDashboardIfNeeded();
  };

  const handleRetryItem = (id: string) => {
    const res = retryQueueItem(id);
    if (!res.ok) {
      toast.error(res.error ?? "Could not retry announcement.");
      return;
    }
    routeToDashboardIfNeeded();
  };

  const readinessLabel = !isPageVisible
    ? "Tab inactive — paused"
    : schedulerArmed && autoplayUnlocked
      ? "Scheduled auto-play armed"
      : schedulerArmed
        ? "Gesture needed to unlock audio"
        : "Manual queue only (auto-play off)";

  return (
    <Panel
      title="Announcement Queue & Scheduler"
      aside={
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="font-mono tabular-nums" data-testid="queue-summary-count">
            Total: {queue.length} · Ready: {statusCounts.ready}
            {statusCounts.scheduled > 0 ? ` · Scheduled: ${statusCounts.scheduled}` : ""}
            {statusCounts.playing > 0 ? ` · Playing: ${statusCounts.playing}` : ""}
            {statusCounts.overdue > 0 ? ` · Overdue: ${statusCounts.overdue}` : ""}
            {statusCounts.failed > 0 ? ` · Failed: ${statusCounts.failed}` : ""}
            {statusCounts.completed > 0 ? ` · Done: ${statusCounts.completed}` : ""}
          </span>
        </div>
      }
    >
      <div className="grid gap-4" data-testid="queue-panel">
        {/* Live status & browser capability bar */}
        <div className="grid gap-3 rounded-xl border bg-secondary/30 p-3.5 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
          <div className="grid gap-1 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-medium text-foreground" data-testid="scheduler-readiness">
                Scheduler: {readinessLabel}
              </span>
              {activeItem ? (
                <span className="text-go font-medium" data-testid="queue-currently-playing">
                  Now playing: <span className="font-mono">{activeItem.form.trainNumber}</span>{" "}
                  {activeItem.form.trainName} ({typeInfo(activeItem.form.type).label})
                </span>
              ) : nextEligible ? (
                <span className="text-muted-foreground">
                  Next ready: <span className="font-mono">{nextEligible.form.trainNumber}</span>{" "}
                  {nextEligible.form.trainName}
                </span>
              ) : null}
              {nextScheduled && nextScheduled.scheduledAt !== null ? (
                <span
                  className="font-mono tabular-nums text-primary"
                  data-testid="next-scheduled-countdown"
                >
                  Next scheduled ({nextScheduled.form.trainNumber}):{" "}
                  {formatScheduledDisplay(nextScheduled.scheduledAt)} ·{" "}
                  {formatCountdown(nextScheduled.scheduledAt, nowMs)}
                </span>
              ) : null}
            </div>
            <p className="text-muted-foreground">
              Scheduled playback runs only while this browser tab stays open and active. Browsers
              require a click gesture before automated audio can start.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant={schedulerArmed && autoplayUnlocked ? "secondary" : "outline"}
            className="whitespace-nowrap shrink-0"
            data-testid="toggle-scheduler-arm"
            onClick={() => {
              const next = !(schedulerArmed && autoplayUnlocked);
              armScheduler(next);
              toast.success(
                next
                  ? "Scheduled auto-play enabled for this open tab session."
                  : "Scheduled auto-play paused.",
              );
            }}
          >
            {schedulerArmed && autoplayUnlocked ? (
              <>
                <BellOff className="size-3.5" aria-hidden="true" />
                Disable Auto-Play
              </>
            ) : (
              <>
                <Bell className="size-3.5" aria-hidden="true" />
                Enable Scheduled Auto-Play
              </>
            )}
          </Button>
        </div>

        {schedulerBlockedReason ? (
          <div
            role="alert"
            data-testid="scheduler-blocked-alert"
            className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-foreground"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" aria-hidden="true" />
            <span>{schedulerBlockedReason}</span>
          </div>
        ) : null}

        {/* Playback & creation controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              data-testid="queue-play-btn"
              disabled={isAudioActive || (!nextEligible && !isPaused)}
              onClick={handlePlayQueue}
              className="whitespace-nowrap shrink-0"
            >
              <Play className="size-3.5" aria-hidden="true" />
              {isPaused && activeQueueItemId ? "Resume Queue" : "Play Queue"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              data-testid="queue-play-next-btn"
              disabled={isAudioActive || isPaused || !nextEligible}
              onClick={handlePlayNext}
              className="whitespace-nowrap shrink-0"
            >
              <Play className="size-3.5" aria-hidden="true" />
              Play Next
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="queue-pause-btn"
              disabled={playbackState.status !== "playing"}
              onClick={() => pauseQueuePlayback()}
              className="whitespace-nowrap shrink-0"
            >
              <Pause className="size-3.5" aria-hidden="true" />
              Pause
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="queue-resume-btn"
              disabled={!isPaused}
              onClick={() => resumeQueuePlayback()}
              className="whitespace-nowrap shrink-0"
            >
              <Play className="size-3.5" aria-hidden="true" />
              Resume
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="queue-skip-btn"
              disabled={!isBusyWithQueue}
              onClick={() => {
                const res = skipCurrentQueueItem();
                if (!res.ok && res.error) toast.error(res.error);
              }}
              className="whitespace-nowrap shrink-0"
            >
              <SkipForward className="size-3.5" aria-hidden="true" />
              Skip Current
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="queue-stop-btn"
              disabled={!isBusyWithQueue && playbackState.status === "idle"}
              onClick={() => stopQueuePlayback()}
              className="whitespace-nowrap shrink-0"
            >
              <Square className="size-3.5" aria-hidden="true" />
              Stop Queue
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              data-testid="queue-add-current-btn"
              onClick={() => handleAddCurrent(false)}
              className="whitespace-nowrap shrink-0"
            >
              <ListPlus className="size-3.5" aria-hidden="true" />
              Add current
            </Button>
            <Button
              type="button"
              size="sm"
              variant={showAddOptions ? "default" : "outline"}
              data-testid="queue-toggle-schedule-add"
              onClick={() => {
                setShowAddOptions((v) => !v);
                setShowWorkflowBuilder(false);
                setAddOptionError(null);
              }}
              className="whitespace-nowrap shrink-0"
            >
              <CalendarClock className="size-3.5" aria-hidden="true" />
              Schedule / Repeat
            </Button>
            <Button
              type="button"
              size="sm"
              variant={showWorkflowBuilder ? "default" : "outline"}
              data-testid="queue-toggle-workflow-builder"
              onClick={() => {
                const opening = !showWorkflowBuilder;
                setShowWorkflowBuilder(opening);
                setShowAddOptions(false);
                setWorkflowError(null);
                if (opening) {
                  setWorkflowStages(buildWorkflowStageDrafts(workflowPreset, form));
                }
              }}
              className="whitespace-nowrap shrink-0"
            >
              <Workflow className="size-3.5" aria-hidden="true" />
              Workflow
            </Button>

            {queue.length > 0 ? (
              confirmClearAll ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    data-testid="queue-confirm-clear-btn"
                    onClick={() => {
                      clearQueue();
                      setConfirmClearAll(false);
                      cancelInlineEdit();
                      toast.success("Cleared announcement queue.");
                    }}
                  >
                    Confirm clear queue
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfirmClearAll(false)}
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  data-testid="queue-clear-btn"
                  onClick={() => setConfirmClearAll(true)}
                  className="whitespace-nowrap shrink-0"
                >
                  Clear queue
                </Button>
              )
            ) : null}
          </div>
        </div>

        {/* Add with schedule & repeat drawer */}
        {showAddOptions ? (
          <div
            className="grid gap-3 rounded-xl border bg-secondary/25 p-3.5"
            data-testid="queue-schedule-add-drawer"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                Add current announcement ({form.trainNumber} {form.trainName}) with Schedule /
                Repeat
              </p>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setShowAddOptions(false)}
                aria-label="Close schedule options"
              >
                <X className="size-3.5" aria-hidden="true" />
              </Button>
            </div>

            {addOptionError ? (
              <p
                role="alert"
                data-testid="add-schedule-error"
                className="text-xs font-medium text-stop"
              >
                {addOptionError}
              </p>
            ) : null}

            <div className="grid gap-3 md:grid-cols-2">
              <div className="grid gap-1.5">
                <label htmlFor="add-schedule-datetime" className="text-xs font-medium">
                  Local scheduled date &amp; time{" "}
                  <span className="font-normal text-muted-foreground">(optional)</span>
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    id="add-schedule-datetime"
                    type="datetime-local"
                    aria-label="Scheduled local date and time"
                    className="font-mono text-xs"
                    value={addScheduleInput}
                    onChange={(event) => {
                      setAddOptionError(null);
                      setAddScheduleInput(event.target.value);
                    }}
                  />
                  {addScheduleInput ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setAddScheduleInput("")}
                    >
                      Clear
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="grid gap-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="add-repeat-switch" className="text-xs font-medium">
                    Repeat announcement automatically
                  </label>
                  <Switch
                    id="add-repeat-switch"
                    checked={addRepeat.enabled}
                    onCheckedChange={(checked) =>
                      setAddRepeat((prev) => ({ ...prev, enabled: checked }))
                    }
                  />
                </div>
                {addRepeat.enabled ? (
                  <div className="grid gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {REPEAT_PRESET_MINUTES.map((mins) => (
                        <Button
                          key={mins}
                          type="button"
                          size="sm"
                          variant={addRepeat.intervalMinutes === mins ? "default" : "outline"}
                          className="h-7 px-2 font-mono text-xs"
                          onClick={() =>
                            setAddRepeat((prev) => ({ ...prev, intervalMinutes: mins }))
                          }
                        >
                          {mins}m
                        </Button>
                      ))}
                      <div className="flex items-center gap-1">
                        <label
                          htmlFor="add-repeat-custom-interval"
                          className="text-xs text-muted-foreground"
                        >
                          Custom
                        </label>
                        <Input
                          id="add-repeat-custom-interval"
                          aria-label="Custom repeat interval minutes"
                          type="number"
                          min={MIN_REPEAT_INTERVAL_MIN}
                          max={MAX_REPEAT_INTERVAL_MIN}
                          className="h-7 w-16 font-mono text-xs"
                          value={addRepeat.intervalMinutes}
                          onChange={(event) =>
                            setAddRepeat((prev) => ({
                              ...prev,
                              intervalMinutes: Number(event.target.value) || 0,
                            }))
                          }
                        />
                        <span className="text-xs text-muted-foreground">min</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <label htmlFor="add-repeat-max" className="text-xs text-muted-foreground">
                        Max runs:
                      </label>
                      <Input
                        id="add-repeat-max"
                        aria-label="Maximum repeat count"
                        type="number"
                        min={MIN_REPEAT_COUNT}
                        max={MAX_REPEAT_COUNT}
                        className="h-7 w-20 font-mono text-xs"
                        value={addRepeat.maxCount}
                        onChange={(event) =>
                          setAddRepeat((prev) => ({
                            ...prev,
                            maxCount: Number(event.target.value) || 1,
                          }))
                        }
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                data-testid="confirm-add-scheduled-btn"
                onClick={() => handleAddCurrent(true)}
              >
                <ListPlus className="size-3.5" aria-hidden="true" />
                Add to queue
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setShowAddOptions(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : null}

        {/* Automated workflow builder */}
        {showWorkflowBuilder ? (
          <div
            className="grid gap-3 rounded-xl border bg-secondary/25 p-3.5"
            data-testid="workflow-builder"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  Automated Announcement Workflow ({form.trainNumber} {form.trainName})
                </p>
                <p className="text-xs text-muted-foreground">
                  Inspect, edit, or remove stages below. Stages use your console train details and
                  never assume live arrival status automatically.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setShowWorkflowBuilder(false)}
                aria-label="Close workflow builder"
              >
                <X className="size-3.5" aria-hidden="true" />
              </Button>
            </div>

            <RadioGroup className="flex flex-wrap gap-2" ariaLabel="Workflow presets">
              {WORKFLOW_PRESETS.map((preset) => {
                const isSelected = workflowPreset === preset.id;
                return (
                  <Button
                    key={preset.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={isSelected ? 0 : -1}
                    size="sm"
                    variant={isSelected ? "default" : "outline"}
                    data-testid={`workflow-preset-${preset.id}`}
                    onClick={() => selectWorkflowPreset(preset.id)}
                  >
                    {preset.label}
                  </Button>
                );
              })}
            </RadioGroup>

            {workflowError ? (
              <p
                role="alert"
                data-testid="workflow-error"
                className="text-xs font-medium text-stop"
              >
                {workflowError}
              </p>
            ) : null}

            <div className="grid gap-2">
              {workflowStages.map((stage, idx) => (
                <div
                  key={stage.id}
                  data-testid={`workflow-stage-${idx}`}
                  className="grid gap-2 rounded-lg border bg-background/70 p-2.5"
                >
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_5.5rem_7.5rem_auto] sm:items-end">
                    <div className="grid gap-1">
                      <label
                        htmlFor={`workflow-stage-${idx}-label-input`}
                        className="text-[11px] font-medium text-muted-foreground"
                      >
                        Stage label
                      </label>
                      <Input
                        id={`workflow-stage-${idx}-label-input`}
                        aria-label={`Stage ${idx + 1} label`}
                        value={stage.stageLabel}
                        onChange={(event) =>
                          updateWorkflowStage(stage.id, { stageLabel: event.target.value })
                        }
                      />
                    </div>
                    <div className="grid gap-1">
                      <label
                        htmlFor={`workflow-stage-${idx}-type-select`}
                        className="text-[11px] font-medium text-muted-foreground"
                      >
                        Type
                      </label>
                      <select
                        id={`workflow-stage-${idx}-type-select`}
                        aria-label={`Stage ${idx + 1} type`}
                        className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                        value={stage.type}
                        onChange={(event) =>
                          updateWorkflowStage(stage.id, {
                            type: event.target.value as AnnouncementForm["type"],
                          })
                        }
                      >
                        {ANNOUNCEMENT_TYPES.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid gap-1">
                      <label
                        htmlFor={`workflow-stage-${idx}-pf-select`}
                        className="text-[11px] font-medium text-muted-foreground"
                      >
                        Platform
                      </label>
                      <select
                        id={`workflow-stage-${idx}-pf-select`}
                        aria-label={`Stage ${idx + 1} platform`}
                        className="h-9 rounded-md border border-input bg-background px-2 font-mono text-xs"
                        value={stage.platform ?? 1}
                        onChange={(event) =>
                          updateWorkflowStage(stage.id, { platform: Number(event.target.value) })
                        }
                      >
                        {PLATFORM_NUMBERS.map((pf) => (
                          <option key={pf} value={pf}>
                            PF {pf}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid gap-1">
                      <label
                        htmlFor={`workflow-stage-${idx}-offset-input`}
                        className="text-[11px] font-medium text-muted-foreground"
                      >
                        Offset (min)
                      </label>
                      <div className="flex items-center gap-1">
                        <Input
                          id={`workflow-stage-${idx}-offset-input`}
                          aria-label={`Stage ${idx + 1} delay offset minutes`}
                          data-testid={`workflow-stage-${idx}-offset`}
                          type="number"
                          min={0}
                          max={MAX_WORKFLOW_OFFSET_MINUTES}
                          step={1}
                          className="font-mono text-xs"
                          value={Number.isNaN(stage.offsetMinutes) ? "" : stage.offsetMinutes}
                          onChange={(event) => {
                            const raw = event.target.value.trim();
                            updateWorkflowStage(stage.id, {
                              offsetMinutes: raw === "" ? Number.NaN : Number(raw),
                            });
                          }}
                        />
                        <span className="text-[11px] text-muted-foreground">m</span>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      disabled={workflowStages.length <= 1}
                      aria-label={`Remove stage ${idx + 1}`}
                      onClick={() => removeWorkflowStage(stage.id)}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>

                  {stage.type === "late" || stage.type === "coach_position" ? (
                    <div className="grid gap-2 border-t border-border/50 pt-2 sm:grid-cols-2">
                      {stage.type === "late" ? (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-medium text-muted-foreground whitespace-nowrap">
                            Train delay (min):
                          </span>
                          <Input
                            aria-label={`Stage ${idx + 1} delay minutes`}
                            data-testid={`workflow-stage-${idx}-delay`}
                            inputMode="numeric"
                            placeholder="Delay min"
                            className="h-8 max-w-28 font-mono text-xs"
                            value={stage.delayMinutes}
                            onChange={(event) =>
                              updateWorkflowStage(stage.id, {
                                delayMinutes: event.target.value.replace(/\D/g, ""),
                              })
                            }
                          />
                        </div>
                      ) : null}
                      {stage.type === "coach_position" ? (
                        <div className="flex items-center gap-2 sm:col-span-2">
                          <span className="text-[11px] font-medium text-muted-foreground whitespace-nowrap">
                            Coaches:
                          </span>
                          <Input
                            aria-label={`Stage ${idx + 1} coaches`}
                            data-testid={`workflow-stage-${idx}-coaches`}
                            placeholder="SLR, GS, S1, S2..."
                            className="h-8 font-mono text-xs"
                            value={stage.coaches}
                            onChange={(event) =>
                              updateWorkflowStage(stage.id, { coaches: event.target.value })
                            }
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                data-testid="workflow-add-queue-btn"
                onClick={() => handleAddWorkflow(false)}
              >
                <ListPlus className="size-3.5" aria-hidden="true" />
                Add workflow to queue
              </Button>
              <Button
                type="button"
                size="sm"
                data-testid="workflow-start-btn"
                onClick={() => handleAddWorkflow(true)}
              >
                <Play className="size-3.5" aria-hidden="true" />
                Add &amp; Start workflow
              </Button>
            </div>
          </div>
        ) : null}

        {/* Status filter strip when queue has items */}
        {queue.length > 0 ? (
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Filter queue by status"
            data-testid="queue-status-filters"
          >
            {(
              [
                { id: "all", label: "All", count: queue.length },
                { id: "ready", label: "Ready", count: statusCounts.ready },
                { id: "scheduled", label: "Scheduled", count: statusCounts.scheduled },
                { id: "overdue", label: "Overdue", count: statusCounts.overdue },
                { id: "failed", label: "Failed", count: statusCounts.failed },
                { id: "completed", label: "Completed", count: statusCounts.completed },
              ] as const
            ).map((chip) => {
              if (chip.id !== "all" && chip.count === 0 && statusFilter !== chip.id) {
                return null;
              }
              const selected = statusFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  aria-pressed={selected}
                  data-testid={`queue-filter-${chip.id}`}
                  onClick={() => setStatusFilter(chip.id)}
                  className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden ${
                    selected
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {chip.label} ({chip.count})
                </button>
              );
            })}
          </div>
        ) : null}

        {/* Queue list */}
        {queue.length === 0 ? (
          <p
            className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground"
            data-testid="queue-empty-state"
          >
            No announcements in queue. Use &ldquo;Add current&rdquo;, or queue items from Train
            Finder, Quick-Access trains, Quick Picks, Saved Templates, or History.
          </p>
        ) : filteredQueue.length === 0 ? (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed p-4 text-xs text-muted-foreground"
            data-testid="queue-filter-empty"
          >
            <span>No announcements match the selected status filter.</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setStatusFilter("all")}
            >
              Show all ({queue.length})
            </Button>
          </div>
        ) : (
          <div className="grid gap-2.5" data-testid="queue-items-list">
            {filteredQueue.map((item) => {
              const idx = queue.findIndex((q) => q.id === item.id);
              const info = typeInfo(item.form.type);
              const statusMeta = getDisplayStatus(item, nowMs);
              const isEditing = editingId === item.id && editDraft !== null;
              const isItemPlaying = item.status === "playing";
              const canPlayNow = item.status !== "playing";

              return (
                <div
                  key={item.id}
                  data-testid={`queue-item-${item.id}`}
                  data-status={item.status}
                  className={`rounded-xl border p-3.5 transition-colors ${
                    isItemPlaying
                      ? "border-primary bg-primary/8"
                      : item.status === "overdue"
                        ? "border-amber-500/45 bg-amber-500/5"
                        : item.status === "failed"
                          ? "border-destructive/45 bg-destructive/5"
                          : isFutureScheduled(item, nowMs)
                            ? "border-primary/35 bg-primary/4"
                            : "bg-secondary/20"
                  }`}
                >
                  {isEditing && editDraft ? (
                    <div className="grid gap-3" data-testid={`queue-editor-${item.id}`}>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                          Edit queued announcement
                        </p>
                      </div>
                      {editError ? (
                        <p
                          role="alert"
                          data-testid={`edit-queue-error-${item.id}`}
                          className="text-xs font-medium text-stop"
                        >
                          {editError}
                        </p>
                      ) : null}

                      <div className="grid gap-2 sm:grid-cols-[7.5rem_minmax(0,1fr)_10rem_6.5rem]">
                        <div className="grid gap-1">
                          <label
                            htmlFor={`edit-queue-num-${item.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Train no.
                          </label>
                          <Input
                            id={`edit-queue-num-${item.id}`}
                            aria-label="Edit queued train number"
                            inputMode="numeric"
                            className="font-mono"
                            maxLength={6}
                            value={editDraft.form.trainNumber}
                            onChange={(event) => {
                              setEditError(null);
                              setEditDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      form: {
                                        ...prev.form,
                                        trainNumber: event.target.value
                                          .replace(/\D/g, "")
                                          .slice(0, 6),
                                      },
                                    }
                                  : prev,
                              );
                            }}
                          />
                        </div>
                        <div className="grid gap-1">
                          <label
                            htmlFor={`edit-queue-name-${item.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Train name
                          </label>
                          <Input
                            id={`edit-queue-name-${item.id}`}
                            aria-label="Edit queued train name"
                            value={editDraft.form.trainName}
                            onChange={(event) => {
                              setEditError(null);
                              setEditDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      form: { ...prev.form, trainName: event.target.value },
                                    }
                                  : prev,
                              );
                            }}
                          />
                        </div>
                        <div className="grid gap-1">
                          <label
                            htmlFor={`edit-queue-type-${item.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Type
                          </label>
                          <select
                            id={`edit-queue-type-${item.id}`}
                            aria-label="Edit queued announcement type"
                            className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                            value={editDraft.form.type}
                            onChange={(event) => {
                              setEditError(null);
                              const nextType = event.target.value as AnnouncementForm["type"];
                              setEditDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      form: {
                                        ...prev.form,
                                        type: nextType,
                                        platform:
                                          typeInfo(nextType).needsPlatform &&
                                          prev.form.platform === null
                                            ? 1
                                            : prev.form.platform,
                                      },
                                    }
                                  : prev,
                              );
                            }}
                          >
                            {ANNOUNCEMENT_TYPES.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="grid gap-1">
                          <label
                            htmlFor={`edit-queue-pf-${item.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Platform
                          </label>
                          <select
                            id={`edit-queue-pf-${item.id}`}
                            aria-label="Edit queued platform"
                            className="h-9 rounded-md border border-input bg-background px-2 font-mono text-xs"
                            value={editDraft.form.platform ?? ""}
                            onChange={(event) => {
                              setEditError(null);
                              setEditDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      form: {
                                        ...prev.form,
                                        platform: event.target.value
                                          ? Number(event.target.value)
                                          : null,
                                      },
                                    }
                                  : prev,
                              );
                            }}
                          >
                            {!typeInfo(editDraft.form.type).needsPlatform ||
                            editDraft.form.platform === null ? (
                              <option value="">-- (None)</option>
                            ) : null}
                            {PLATFORM_NUMBERS.map((pf) => (
                              <option key={pf} value={pf}>
                                PF {pf}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid gap-2 sm:grid-cols-3">
                        <div className="grid gap-1">
                          <label
                            htmlFor={`edit-queue-origin-${item.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Origin station
                          </label>
                          <Input
                            id={`edit-queue-origin-${item.id}`}
                            aria-label="Edit queued origin station"
                            placeholder="Origin"
                            value={editDraft.form.station}
                            onChange={(event) => {
                              setEditError(null);
                              setEditDraft((prev) =>
                                prev
                                  ? { ...prev, form: { ...prev.form, station: event.target.value } }
                                  : prev,
                              );
                            }}
                          />
                        </div>
                        <div className="grid gap-1">
                          <label
                            htmlFor={`edit-queue-dest-${item.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Destination
                          </label>
                          <Input
                            id={`edit-queue-dest-${item.id}`}
                            aria-label="Edit queued destination"
                            placeholder="Destination"
                            value={editDraft.form.destination}
                            onChange={(event) => {
                              setEditError(null);
                              setEditDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      form: { ...prev.form, destination: event.target.value },
                                    }
                                  : prev,
                              );
                            }}
                          />
                        </div>
                        <div className="grid gap-1">
                          <label
                            htmlFor={`edit-queue-via-${item.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Via stations (optional)
                          </label>
                          <Input
                            id={`edit-queue-via-${item.id}`}
                            aria-label="Edit queued via stations"
                            placeholder="Tambaram, Villupuram..."
                            value={editDraft.form.via}
                            onChange={(event) => {
                              setEditError(null);
                              setEditDraft((prev) =>
                                prev
                                  ? { ...prev, form: { ...prev.form, via: event.target.value } }
                                  : prev,
                              );
                            }}
                          />
                        </div>
                      </div>

                      {editDraft.form.type === "late" ||
                      editDraft.form.type === "coach_position" ? (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {editDraft.form.type === "late" ? (
                            <div className="grid gap-1">
                              <label
                                htmlFor={`edit-queue-delay-${item.id}`}
                                className="text-[11px] font-medium text-muted-foreground"
                              >
                                Delay (minutes)
                              </label>
                              <Input
                                id={`edit-queue-delay-${item.id}`}
                                aria-label="Edit queued delay minutes"
                                inputMode="numeric"
                                placeholder="Delay min"
                                className="max-w-36 font-mono"
                                value={editDraft.form.delayMinutes}
                                onChange={(event) => {
                                  setEditError(null);
                                  setEditDraft((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          form: {
                                            ...prev.form,
                                            delayMinutes: event.target.value.replace(/\D/g, ""),
                                          },
                                        }
                                      : prev,
                                  );
                                }}
                              />
                            </div>
                          ) : null}
                          {editDraft.form.type === "coach_position" ? (
                            <div className="grid gap-1 sm:col-span-2">
                              <label
                                htmlFor={`edit-queue-coaches-${item.id}`}
                                className="text-[11px] font-medium text-muted-foreground"
                              >
                                Coaches from engine (comma-separated)
                              </label>
                              <Input
                                id={`edit-queue-coaches-${item.id}`}
                                aria-label="Edit queued coaches"
                                placeholder="SLR, GS, S1, S2, B1..."
                                className="font-mono"
                                value={editDraft.form.coaches}
                                onChange={(event) => {
                                  setEditError(null);
                                  setEditDraft((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          form: { ...prev.form, coaches: event.target.value },
                                        }
                                      : prev,
                                  );
                                }}
                              />
                            </div>
                          ) : null}
                        </div>
                      ) : null}

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="grid gap-1">
                          <span className="text-[11px] font-medium text-muted-foreground">
                            Languages (Tamil → Hindi → English)
                          </span>
                          <div className="grid grid-cols-3 gap-1.5">
                            {LANGUAGES.map((lang) => {
                              const selected = editDraft.form.languages.includes(lang.id);
                              return (
                                <button
                                  key={lang.id}
                                  type="button"
                                  aria-pressed={selected}
                                  aria-label={`Edit queued language ${lang.label}`}
                                  onClick={() => toggleEditLanguage(lang.id)}
                                  className={`cursor-pointer rounded-md border px-2 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden ${
                                    selected
                                      ? "border-primary bg-primary/15 text-primary"
                                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                                  }`}
                                >
                                  {lang.native}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid gap-1">
                          <span className="text-[11px] font-medium text-muted-foreground">
                            Voice
                          </span>
                          <div className="grid grid-cols-2 gap-1.5">
                            {(["female", "male"] as const).map((voiceOption) => {
                              const selected = editDraft.form.voice === voiceOption;
                              const label = voiceOption === "female" ? "Female" : "Male";
                              return (
                                <button
                                  key={voiceOption}
                                  type="button"
                                  aria-pressed={selected}
                                  aria-label={`Edit queued voice ${label}`}
                                  onClick={() =>
                                    setEditDraft((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            form: { ...prev.form, voice: voiceOption },
                                          }
                                        : prev,
                                    )
                                  }
                                  className={`cursor-pointer rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden ${
                                    selected
                                      ? "border-primary bg-primary/15 text-primary"
                                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                                  }`}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="grid gap-2 rounded-lg border bg-background/60 p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor={`edit-play-ad-${item.id}`}
                            className="text-xs font-medium"
                          >
                            Include advertisement
                          </label>
                          <Switch
                            id={`edit-play-ad-${item.id}`}
                            aria-label="Edit queued play advertisement"
                            checked={editDraft.form.playAd}
                            onCheckedChange={(checked) =>
                              setEditDraft((prev) =>
                                prev ? { ...prev, form: { ...prev.form, playAd: checked } } : prev,
                              )
                            }
                          />
                        </div>
                        {editDraft.form.playAd ? (
                          <Input
                            aria-label="Edit queued custom advertisement text"
                            maxLength={300}
                            placeholder="Optional custom advertisement text"
                            className="h-8 text-xs"
                            value={editDraft.form.customAdText ?? ""}
                            onChange={(event) =>
                              setEditDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      form: { ...prev.form, customAdText: event.target.value },
                                    }
                                  : prev,
                              )
                            }
                          />
                        ) : null}
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="grid gap-1">
                          <label
                            htmlFor={`edit-schedule-${item.id}`}
                            className="text-xs font-medium"
                          >
                            Local scheduled date &amp; time
                          </label>
                          <div className="flex items-center gap-2">
                            <Input
                              id={`edit-schedule-${item.id}`}
                              type="datetime-local"
                              aria-label="Edit scheduled local date and time"
                              className="font-mono text-xs"
                              value={editDraft.scheduleInput}
                              onChange={(event) => {
                                setEditError(null);
                                setEditDraft((prev) =>
                                  prev ? { ...prev, scheduleInput: event.target.value } : prev,
                                );
                              }}
                            />
                            {editDraft.scheduleInput ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setEditError(null);
                                  setEditDraft((prev) =>
                                    prev ? { ...prev, scheduleInput: "" } : prev,
                                  );
                                }}
                              >
                                Clear
                              </Button>
                            ) : null}
                          </div>
                        </div>

                        <div className="grid gap-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor={`edit-repeat-${item.id}`}
                              className="text-xs font-medium"
                            >
                              Repeat playback
                            </label>
                            <Switch
                              id={`edit-repeat-${item.id}`}
                              aria-label="Edit repeat enabled"
                              checked={editDraft.repeat.enabled}
                              onCheckedChange={(checked) =>
                                setEditDraft((prev) =>
                                  prev
                                    ? { ...prev, repeat: { ...prev.repeat, enabled: checked } }
                                    : prev,
                                )
                              }
                            />
                          </div>
                          {editDraft.repeat.enabled ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {REPEAT_PRESET_MINUTES.map((mins) => (
                                <Button
                                  key={mins}
                                  type="button"
                                  size="sm"
                                  variant={
                                    editDraft.repeat.intervalMinutes === mins
                                      ? "default"
                                      : "outline"
                                  }
                                  className="h-7 px-2 font-mono text-xs"
                                  onClick={() =>
                                    setEditDraft((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            repeat: { ...prev.repeat, intervalMinutes: mins },
                                          }
                                        : prev,
                                    )
                                  }
                                >
                                  {mins}m
                                </Button>
                              ))}
                              <div className="flex items-center gap-1">
                                <label
                                  htmlFor={`edit-repeat-interval-${item.id}`}
                                  className="text-[11px] text-muted-foreground"
                                >
                                  Min
                                </label>
                                <Input
                                  id={`edit-repeat-interval-${item.id}`}
                                  aria-label="Edit repeat interval minutes"
                                  type="number"
                                  min={MIN_REPEAT_INTERVAL_MIN}
                                  max={MAX_REPEAT_INTERVAL_MIN}
                                  className="h-7 w-16 font-mono text-xs"
                                  value={editDraft.repeat.intervalMinutes}
                                  onChange={(event) =>
                                    setEditDraft((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            repeat: {
                                              ...prev.repeat,
                                              intervalMinutes: Number(event.target.value) || 0,
                                            },
                                          }
                                        : prev,
                                    )
                                  }
                                />
                              </div>
                              <div className="flex items-center gap-1">
                                <label
                                  htmlFor={`edit-repeat-max-${item.id}`}
                                  className="text-[11px] text-muted-foreground"
                                >
                                  Max
                                </label>
                                <Input
                                  id={`edit-repeat-max-${item.id}`}
                                  aria-label="Edit max repeat count"
                                  type="number"
                                  min={MIN_REPEAT_COUNT}
                                  max={MAX_REPEAT_COUNT}
                                  className="h-7 w-16 font-mono text-xs"
                                  value={editDraft.repeat.maxCount}
                                  onChange={(event) =>
                                    setEditDraft((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            repeat: {
                                              ...prev.repeat,
                                              maxCount: Number(event.target.value) || 1,
                                            },
                                          }
                                        : prev,
                                    )
                                  }
                                />
                              </div>
                            </div>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          data-testid={`save-queue-edit-${item.id}`}
                          onClick={saveInlineEdit}
                        >
                          Save changes
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={cancelInlineEdit}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2.5 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 grid gap-1">
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-sm">
                          <span className="font-mono font-semibold tabular-nums text-primary">
                            {item.form.trainNumber}
                          </span>
                          <span className="font-display font-semibold">{item.form.trainName}</span>
                          <span className="text-muted-foreground">
                            {item.form.station} → {item.form.destination}
                          </span>
                          {info.needsPlatform && item.form.platform !== null ? (
                            <span className="font-mono text-xs tabular-nums text-muted-foreground">
                              PF {item.form.platform}
                            </span>
                          ) : null}
                          <span className="text-xs font-medium text-foreground">{info.label}</span>
                          {item.form.type === "late" && item.form.delayMinutes ? (
                            <span className="font-mono text-xs text-muted-foreground">
                              (+{item.form.delayMinutes}m delay)
                            </span>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                          <span
                            data-testid={`queue-status-badge-${item.id}`}
                            className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.label}
                          </span>
                          {item.scheduledAt !== null ? (
                            <span className="font-mono tabular-nums text-foreground">
                              · Scheduled {formatScheduledDisplay(item.scheduledAt)}
                              {item.status === "pending"
                                ? ` (${formatCountdown(item.scheduledAt, nowMs)})`
                                : ""}
                            </span>
                          ) : null}
                          {item.repeat.enabled ? (
                            <span
                              className="inline-flex items-center gap-1 font-mono tabular-nums text-primary"
                              data-testid={`queue-repeat-indicator-${item.id}`}
                            >
                              · <Repeat className="size-3" aria-hidden="true" />
                              Repeat {item.repeat.completedCount}/{item.repeat.maxCount} · Every{" "}
                              {item.repeat.intervalMinutes}m
                            </span>
                          ) : null}
                          {item.workflow ? (
                            <span>
                              · {item.workflow.stageLabel} ({item.workflow.stageIndex + 1}/
                              {item.workflow.stageCount})
                            </span>
                          ) : item.sourceLabel ? (
                            <span>· {item.sourceLabel}</span>
                          ) : null}
                        </div>

                        {item.lastError ? (
                          <p
                            role="alert"
                            data-testid={`queue-item-error-${item.id}`}
                            className="text-xs font-medium text-stop"
                          >
                            {item.lastError}
                          </p>
                        ) : item.statusNote ? (
                          <p
                            className={`text-xs ${
                              item.status === "overdue"
                                ? "font-medium text-amber-500"
                                : "text-muted-foreground"
                            }`}
                          >
                            {item.statusNote}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {item.status === "failed" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            data-testid={`queue-retry-${item.id}`}
                            onClick={() => handleRetryItem(item.id)}
                          >
                            <RefreshCw className="size-3.5" aria-hidden="true" />
                            Retry
                          </Button>
                        ) : item.status === "overdue" ? (
                          <Button
                            type="button"
                            size="sm"
                            data-testid={`queue-play-now-${item.id}`}
                            onClick={() => handlePlayItemNow(item.id)}
                          >
                            <Play className="size-3.5" aria-hidden="true" />
                            Play now
                          </Button>
                        ) : canPlayNow ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            data-testid={`queue-play-now-${item.id}`}
                            onClick={() => handlePlayItemNow(item.id)}
                          >
                            <Play className="size-3.5" aria-hidden="true" />
                            Play now
                          </Button>
                        ) : null}

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isItemPlaying}
                          data-testid={`queue-edit-${item.id}`}
                          onClick={() => startInlineEdit(item)}
                        >
                          <Pencil className="size-3.5" aria-hidden="true" />
                          Edit
                        </Button>

                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          aria-label={`Duplicate queued train ${item.form.trainNumber}`}
                          data-testid={`queue-duplicate-${item.id}`}
                          onClick={() => {
                            const copy = duplicateQueueItem(item.id);
                            if (copy) {
                              toast.success(`Duplicated ${item.form.trainNumber} in queue.`);
                            }
                          }}
                        >
                          <CopyPlus className="size-3.5" aria-hidden="true" />
                        </Button>

                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          disabled={idx <= 0}
                          aria-label={`Move ${item.form.trainNumber} up`}
                          data-testid={`queue-move-up-${item.id}`}
                          onClick={() => reorderQueueItem(item.id, "up")}
                        >
                          <ArrowUp className="size-3.5" aria-hidden="true" />
                        </Button>

                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          disabled={idx === -1 || idx === queue.length - 1}
                          aria-label={`Move ${item.form.trainNumber} down`}
                          data-testid={`queue-move-down-${item.id}`}
                          onClick={() => reorderQueueItem(item.id, "down")}
                        >
                          <ArrowDown className="size-3.5" aria-hidden="true" />
                        </Button>

                        {item.status === "pending" || item.status === "overdue" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            data-testid={`queue-cancel-${item.id}`}
                            onClick={() => {
                              cancelScheduledQueueItem(item.id);
                              toast.success("Cancelled scheduled announcement.");
                            }}
                          >
                            Cancel
                          </Button>
                        ) : null}

                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Remove ${item.form.trainNumber} from queue`}
                          data-testid={`queue-remove-${item.id}`}
                          onClick={() => {
                            if (editingId === item.id) cancelInlineEdit();
                            removeQueueItem(item.id);
                          }}
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Panel>
  );
}
