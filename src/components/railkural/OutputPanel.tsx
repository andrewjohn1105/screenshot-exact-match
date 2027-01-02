import { Copy, Download, FileText, Link2, Pause, Play, Square, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  getOrderedLanguages,
  LANGUAGES,
  typeInfo,
  validateForm,
} from "@/lib/railkural/announcements";
import {
  type AudioExportScope,
  buildTextFilename,
  createTextExportBlob,
  exportAnnouncementWav,
  triggerBlobDownload,
} from "@/lib/railkural/export";
import { buildSharePresetUrl } from "@/lib/railkural/share";
import { useRailKural } from "@/lib/railkural/store";
import type { Language } from "@/lib/railkural/types";

import { Panel } from "./ui-bits";

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

export function OutputPanel() {
  const {
    form,
    generated,
    isStale,
    volume,
    setVolume,
    introEnabled,
    setIntroEnabled,
    ambienceEnabled,
    ambienceLevel,
    paEffectsEnabled,
    audioSession,
    playAudio,
    pauseAudio,
    resumeAudio,
    stopAudio,
    pwaStatus,
  } = useRailKural();

  const [exportingScopes, setExportingScopes] = useState<
    Partial<Record<AudioExportScope, boolean>>
  >({});
  const [exportError, setExportError] = useState<string | null>(null);
  const exportControllersRef = useRef<Set<AbortController>>(new Set());

  useEffect(() => {
    const exportControllers = exportControllersRef.current;
    return () => {
      for (const controller of exportControllers) {
        controller.abort();
      }
      exportControllers.clear();
    };
  }, []);

  useEffect(() => {
    setExportError(null);
  }, [generated, isStale]);

  const playback = audioSession.status;
  const isPlayingIntro = audioSession.isPlayingIntro;
  const currentSection = audioSession.sectionIndex;
  const speechError = audioSession.speechError;

  const play = () => playAudio();
  const pause = () => pauseAudio();
  const resume = () => resumeAudio();
  const stop = () => stopAudio();

  const copy = async () => {
    if (!generated) return;
    try {
      await navigator.clipboard.writeText(generated.script.fullText);
      toast.success("Script copied.");
    } catch {
      toast.error("Copying is blocked in this browser. Select the text to copy it.");
    }
  };

  const handleAudioExport = async (scope: AudioExportScope) => {
    if (!generated || isStale) {
      const msg = "Generate a fresh announcement before exporting audio.";
      setExportError(msg);
      toast.error(msg);
      return;
    }
    if (exportingScopes[scope]) return;

    setExportError(null);
    setExportingScopes((prev) => ({ ...prev, [scope]: true }));
    const controller = new AbortController();
    exportControllersRef.current.add(controller);

    try {
      const result = await exportAnnouncementWav({
        entry: generated,
        scope,
        introEnabled,
        volume,
        ambienceEnabled,
        ambienceLevel,
        paEffectsEnabled,
        signal: controller.signal,
      });
      triggerBlobDownload(result.blob, result.filename);
      toast.success(`Downloaded ${result.filename}`);
    } catch (error) {
      if (isAbortError(error)) return;
      const message = error instanceof Error ? error.message : "Could not export announcement WAV.";
      setExportError(message);
      toast.error(message);
    } finally {
      exportControllersRef.current.delete(controller);
      setExportingScopes((prev) => {
        if (!prev[scope]) return prev;
        const next = { ...prev };
        delete next[scope];
        return next;
      });
    }
  };

  const handleTextExport = () => {
    if (!generated || isStale) {
      const msg = "Generate a fresh announcement before downloading scripts.";
      setExportError(msg);
      toast.error(msg);
      return;
    }
    setExportError(null);
    const filename = buildTextFilename(generated.form.trainNumber);
    const blob = createTextExportBlob(generated);
    triggerBlobDownload(blob, filename);
    toast.success(`Downloaded ${filename}`);
  };

  const handleCopyShareLink = async () => {
    const targetForm = generated && !isStale ? generated.form : form;
    const validationErrors = validateForm(targetForm);
    const firstError = Object.values(validationErrors).find(Boolean);
    if (firstError) {
      const msg = `Complete the announcement details before copying a share link: ${firstError}`;
      setExportError(msg);
      toast.error(msg);
      return;
    }

    setExportError(null);
    try {
      const origin =
        typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
      const url = buildSharePresetUrl(targetForm, origin);
      await navigator.clipboard.writeText(url);
      toast.success("Share link copied.");
    } catch (error) {
      const message =
        error instanceof Error && error.message.includes("too long")
          ? error.message
          : "Copying is blocked in this browser. Allow clipboard permission to copy the share link.";
      setExportError(message);
      toast.error(message);
    }
  };

  const active = generated?.script.sections[currentSection];
  const { orderedLanguages, sequenceDisplay } = useMemo(() => {
    const langSet = new Set<Language>(
      generated && !isStale
        ? generated.script.sections
            .map((section) => section.id)
            .filter((id): id is Language => id === "ta" || id === "en" || id === "hi")
        : form.languages,
    );
    const ordered = getOrderedLanguages(Array.from(langSet));
    const display =
      ordered.length > 0
        ? ordered
            .map((lang) =>
              (LANGUAGES.find((item) => item.id === lang)?.label ?? lang).toUpperCase(),
            )
            .join(" → ")
        : "No language selected";
    return { orderedLanguages: ordered, sequenceDisplay: display };
  }, [form.languages, generated, isStale]);

  const status = !generated
    ? {
        dot: "bg-steel",
        text: "Waiting for details",
        detail: "Generate an announcement to enable speech playback.",
      }
    : isStale
      ? { dot: "bg-led", text: "Details changed", detail: "Generate again before playback." }
      : playback === "starting"
        ? {
            dot: "bg-led",
            text: "Starting audio",
            detail: "Preparing station PA voice and platform ambience.",
          }
        : playback === "playing"
          ? isPlayingIntro
            ? {
                dot: "bg-go",
                text: "Playing announcement intro",
                detail: "Playing 2-second station announcement chime before voice playback.",
              }
            : {
                dot: "bg-go",
                text: active ? "Speaking announcement" : "Preparing announcement voice",
                detail: active
                  ? `Now speaking: ${active.label}`
                  : "Loading station PA voice audio...",
              }
          : playback === "paused"
            ? { dot: "bg-led", text: "Playback paused", detail: "Resume to continue." }
            : {
                dot: "bg-go",
                text: "Ready to speak",
                detail: "Press Play to hear the announcement with railway PA processing.",
              };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-6">
      <Panel
        title="Announcement script preview"
        aside={
          <Button type="button" variant="outline" size="sm" disabled={!generated} onClick={copy}>
            <Copy aria-hidden="true" /> Copy
          </Button>
        }
      >
        {generated ? (
          <div className="grid gap-4" data-testid="script-preview">
            <p className="text-xs text-muted-foreground">
              {typeInfo(generated.form.type).label} · {generated.form.trainNumber}{" "}
              {generated.form.trainName} · {sequenceDisplay}
            </p>
            {generated.script.sections.map((section, sectionIndex) => {
              const isActive = playback === "playing" && currentSection === sectionIndex;
              return (
                <div
                  key={section.id}
                  aria-current={isActive ? "true" : undefined}
                  data-speaking={isActive ? "true" : "false"}
                  className={`rounded-md border p-4 transition-colors duration-150 ${
                    isActive
                      ? "border-primary bg-secondary ring-1 ring-primary"
                      : "border-border bg-secondary"
                  }`}
                >
                  <p className="mb-2 flex items-center gap-2 font-display text-[11px] font-semibold tracking-[0.2em] text-primary uppercase">
                    {isActive ? (
                      <span
                        className="size-2 animate-pulse rounded-full bg-primary"
                        aria-hidden="true"
                      />
                    ) : null}
                    {section.label}
                    {isActive ? " · NOW SPEAKING" : ""}
                  </p>
                  <p
                    lang={section.id === "ad" ? "en" : section.id}
                    className="text-base leading-relaxed"
                  >
                    {section.text}
                  </p>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="rounded-md border border-dashed border-border bg-secondary p-6 text-sm text-muted-foreground">
            Your announcement script appears here once you press Generate Announcement.
          </p>
        )}
      </Panel>

      <Panel title="Audio player">
        <div
          role="status"
          className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-md border border-border bg-secondary p-3"
        >
          <span className={`mt-1.5 size-2.5 rounded-full ${status.dot}`} />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">{status.text}</p>
            <p className="text-xs text-muted-foreground">{status.detail}</p>
          </div>
        </div>

        <div
          data-testid="language-sequence"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-secondary px-3 py-2"
        >
          <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            Language sequence
          </span>
          <span className="font-mono text-xs font-semibold tracking-wider text-primary">
            {sequenceDisplay}
          </span>
        </div>

        {pwaStatus.networkStatus === "offline" ? (
          <div
            data-testid="offline-audio-notice"
            className="mt-3 rounded-md border border-warning/60 bg-secondary p-3 text-xs text-foreground"
          >
            <strong className="font-semibold text-warning">Offline mode:</strong> Cached audio, the
            TRAN chime, station ambience, and <code className="font-mono">.txt</code> export work
            offline. New speech can also use local device voices when the selected language is
            installed.
          </div>
        ) : null}

        {speechError ? (
          <div
            role="alert"
            data-testid="speech-error"
            className="mt-3 rounded-md border border-stop/60 bg-secondary p-3 text-xs font-medium text-stop"
          >
            {speechError}
          </div>
        ) : null}

        <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md border border-border bg-secondary p-3">
          <label htmlFor="announcement-intro-sound" className="min-w-0 text-sm">
            <span className="font-medium">Announcement Intro Sound</span>
            <span className="block text-xs text-muted-foreground">
              Plays the 2-second station chime before the voice sequence starts.
            </span>
          </label>
          <Switch
            id="announcement-intro-sound"
            checked={introEnabled}
            onCheckedChange={setIntroEnabled}
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="icon"
            disabled={!generated || isStale || playback === "starting" || playback === "playing"}
            onClick={playback === "paused" ? resume : () => void play()}
            aria-label={playback === "paused" ? "Resume" : "Play"}
          >
            <Play aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="secondary"
            disabled={playback !== "playing"}
            onClick={pause}
            aria-label="Pause"
          >
            <Pause aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="secondary"
            disabled={playback === "idle"}
            onClick={stop}
            aria-label="Stop"
          >
            <Square aria-hidden="true" />
          </Button>
          <div className="grid min-w-[11rem] flex-1 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 pl-0 sm:pl-2">
            <Volume2 className="size-4 text-muted-foreground" aria-hidden="true" />
            <Slider
              aria-label="Volume"
              value={[volume]}
              min={0}
              max={100}
              step={5}
              onValueChange={(value) => setVolume(value[0] ?? 0)}
            />
            <span className="w-9 text-right font-mono text-xs text-muted-foreground">
              {volume}%
            </span>
          </div>
        </div>

        <div
          className="mt-4 grid gap-2.5 rounded-md border border-border bg-secondary p-3"
          data-testid="export-share-section"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">EXPORT &amp; SHARE</p>
            <span className="font-mono text-[11px] text-muted-foreground">
              16-bit PCM WAV · 44.1 kHz
            </span>
          </div>

          <Button
            type="button"
            size="sm"
            data-testid="export-full-wav"
            disabled={
              !generated ||
              isStale ||
              generated.script.sections.length === 0 ||
              Boolean(exportingScopes.full)
            }
            onClick={() => void handleAudioExport("full")}
          >
            <Download className="size-3.5" aria-hidden="true" />
            {exportingScopes.full
              ? "Exporting Full (.wav)..."
              : "Download Full Announcement (.wav)"}
          </Button>

          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label="Individual language WAV downloads"
          >
            {orderedLanguages.map((lang) => {
              const langLabel = LANGUAGES.find((item) => item.id === lang)?.label ?? lang;
              const isExporting = Boolean(exportingScopes[lang]);
              return (
                <Button
                  key={lang}
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-9 min-w-[6.75rem] flex-1 whitespace-nowrap text-xs sm:h-8"
                  data-testid={`export-wav-${lang}`}
                  disabled={!generated || isStale || isExporting}
                  onClick={() => void handleAudioExport(lang)}
                >
                  <Download className="size-3" aria-hidden="true" />
                  {isExporting ? `${langLabel}...` : `${langLabel} (.wav)`}
                </Button>
              );
            })}
          </div>

          <div className="grid gap-1.5 sm:grid-cols-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              data-testid="export-scripts-txt"
              disabled={!generated || isStale}
              onClick={handleTextExport}
            >
              <FileText className="size-3.5" aria-hidden="true" />
              Download Scripts (.txt)
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="copy-share-link"
              onClick={() => void handleCopyShareLink()}
            >
              <Link2 className="size-3.5" aria-hidden="true" />
              Copy Share Link
            </Button>
          </div>

          {exportError ? (
            <div
              role="alert"
              data-testid="export-error"
              className="rounded-md border border-stop/60 bg-background p-2.5 text-xs font-medium text-stop"
            >
              {exportError}
            </div>
          ) : null}
        </div>

        <p className="mt-4 rounded-md border border-dashed border-border p-3 text-xs leading-relaxed text-muted-foreground">
          Announcement audio is processed through a Web Audio railway PA chain with procedural
          station ambience while speaking, with automatic browser speech fallback when offline.
        </p>
      </Panel>
    </div>
  );
}
