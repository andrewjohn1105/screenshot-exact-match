import { Link } from "@tanstack/react-router";
import { Pause, Play, SkipForward, Square, Volume2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { getOrderedLanguages, LANGUAGES, typeInfo } from "@/lib/railkural/announcements";
import { useOptionalRailKural } from "@/lib/railkural/store";
import type { AudioSessionPhase, Language } from "@/lib/railkural/types";

function formatPhaseLabel(phase: AudioSessionPhase, activeSectionLabel: string | null): string {
  switch (phase) {
    case "loading":
      return "Loading audio";
    case "intro-playing":
      return "Playing intro · TRAN.mp3";
    case "playing":
      return activeSectionLabel ? `Playing · ${activeSectionLabel}` : "Playing";
    case "paused":
      return activeSectionLabel ? `Paused · ${activeSectionLabel}` : "Paused";
    case "completed":
      return "Completed";
    case "failed":
      return "Playback failed";
    case "cancelled":
      return "Stopped";
    case "idle":
    default:
      return "Ready";
  }
}

export function PersistentAudioBar() {
  const store = useOptionalRailKural();
  if (!store) return null;

  const {
    audioSession,
    generated,
    isStale,
    activeQueueItemId,
    queue,
    volume,
    setVolume,
    playAudio,
    pauseAudio,
    resumeAudio,
    stopAudio,
    stopQueuePlayback,
    skipCurrentQueueItem,
    dismissAudioSession,
  } = store;

  const hasReadyScript = generated !== null && !isStale;
  const shouldRender =
    audioSession.phase !== "idle" || hasReadyScript || activeQueueItemId !== null;

  if (!shouldRender) return null;

  const displayEntry = audioSession.entry ?? (hasReadyScript ? generated : null);
  const isBusy = audioSession.status !== "idle";
  const canPlayCurrent = hasReadyScript && !isBusy;
  const activeQueueItem = activeQueueItemId
    ? (queue.find((item) => item.id === activeQueueItemId) ?? null)
    : null;

  const sectionLanguages = displayEntry
    ? getOrderedLanguages(
        displayEntry.script.sections
          .map((section) => section.id)
          .filter((id): id is Language => id === "ta" || id === "hi" || id === "en"),
      )
    : [];
  const sequenceText = sectionLanguages
    .map((lang) =>
      (LANGUAGES.find((item) => item.id === lang)?.label ?? lang).slice(0, 2).toUpperCase(),
    )
    .join(" → ");

  const phaseText = formatPhaseLabel(audioSession.phase, audioSession.activeSectionLabel);
  const trainSummary = displayEntry
    ? `${displayEntry.form.trainNumber} ${displayEntry.form.trainName}`
    : activeQueueItem
      ? `${activeQueueItem.form.trainNumber} ${activeQueueItem.form.trainName}`
      : "No announcement loaded";
  const typeText = displayEntry
    ? typeInfo(displayEntry.form.type).label
    : activeQueueItem
      ? typeInfo(activeQueueItem.form.type).label
      : null;

  const handleStop = () => {
    if (activeQueueItemId) {
      stopQueuePlayback();
    } else {
      stopAudio();
    }
  };

  return (
    <section
      data-testid="persistent-audio-bar"
      aria-label="Persistent audio player"
      className="sticky bottom-0 z-20 border-t border-border bg-card"
    >
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-2 px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span
                role="status"
                aria-live="polite"
                data-testid="persistent-audio-phase"
                className={`font-mono font-semibold uppercase tracking-wider ${
                  audioSession.phase === "failed"
                    ? "text-stop"
                    : audioSession.status === "playing"
                      ? "text-go"
                      : audioSession.status === "paused" || audioSession.status === "starting"
                        ? "text-led"
                        : "text-primary"
                }`}
              >
                {phaseText}
              </span>
              {activeQueueItemId ? (
                <span className="font-mono text-[11px] text-muted-foreground">· Queue active</span>
              ) : null}
              {sequenceText ? (
                <span className="font-mono text-[11px] text-muted-foreground">
                  · {sequenceText}
                </span>
              ) : null}
              {audioSession.sectionIndex >= 0 && audioSession.totalSections > 0 ? (
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  · {audioSession.sectionIndex + 1}/{audioSession.totalSections}
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
              <span
                data-testid="persistent-audio-train"
                className="truncate font-medium text-foreground"
              >
                {trainSummary}
              </span>
              {typeText ? (
                <span className="text-xs text-muted-foreground">· {typeText}</span>
              ) : null}
            </div>

            {audioSession.phase === "failed" && audioSession.speechError ? (
              <p
                data-testid="persistent-audio-error"
                className="truncate text-xs font-medium text-stop"
              >
                {audioSession.speechError}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {audioSession.status === "playing" ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9 min-w-[5.25rem] whitespace-nowrap"
                aria-label="Pause playback"
                data-testid="persistent-pause-btn"
                onClick={pauseAudio}
              >
                <Pause className="size-3.5" aria-hidden="true" />
                Pause
              </Button>
            ) : audioSession.status === "paused" ? (
              <Button
                type="button"
                size="sm"
                className="h-9 min-w-[5.25rem] whitespace-nowrap"
                aria-label="Resume playback"
                data-testid="persistent-resume-btn"
                onClick={resumeAudio}
              >
                <Play className="size-3.5" aria-hidden="true" />
                Resume
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                className="h-9 min-w-[5.25rem] whitespace-nowrap"
                aria-label="Play announcement"
                data-testid="persistent-play-btn"
                disabled={!canPlayCurrent}
                onClick={() => void playAudio()}
              >
                <Play className="size-3.5" aria-hidden="true" />
                {audioSession.status === "starting" ? "Loading" : "Play"}
              </Button>
            )}

            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-9 whitespace-nowrap"
              aria-label="Stop playback"
              data-testid="persistent-stop-btn"
              disabled={!isBusy && activeQueueItemId === null}
              onClick={handleStop}
            >
              <Square className="size-3.5" aria-hidden="true" />
              Stop
            </Button>

            {activeQueueItemId !== null ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9 whitespace-nowrap"
                aria-label="Skip queued announcement"
                data-testid="persistent-skip-btn"
                onClick={() => void skipCurrentQueueItem()}
              >
                <SkipForward className="size-3.5" aria-hidden="true" />
                Skip
              </Button>
            ) : null}

            <div className="flex items-center gap-2 rounded-md border border-border bg-secondary px-2.5 py-1.5">
              <Volume2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="w-16 sm:w-24">
                <Slider
                  min={0}
                  max={100}
                  step={1}
                  value={[volume]}
                  aria-label="Global volume"
                  onValueChange={([next]) => {
                    if (typeof next === "number") setVolume(next);
                  }}
                />
              </div>
              <span className="w-8 text-right font-mono text-xs tabular-nums text-muted-foreground">
                {volume}%
              </span>
            </div>

            <Link
              to={activeQueueItemId ? "/queue" : "/"}
              className="inline-flex h-9 items-center rounded-md border border-border bg-secondary px-2.5 text-xs font-medium whitespace-nowrap text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              {activeQueueItemId ? "Queue" : "Console"}
            </Link>

            {!isBusy && audioSession.phase !== "idle" ? (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-9 shrink-0"
                aria-label="Dismiss audio bar"
                data-testid="persistent-dismiss-btn"
                onClick={dismissAudioSession}
              >
                <X className="size-3.5" aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
