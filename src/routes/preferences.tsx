import { createFileRoute } from "@tanstack/react-router";
import {
  Database,
  Download,
  HardDrive,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Volume2,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ChoiceButton, PageHeader, Panel, RadioGroup } from "@/components/railkural/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { LANGUAGES, getOrderedLanguages } from "@/lib/railkural/announcements";
import {
  AUDIO_CACHE_MB_PRESETS,
  DEFAULT_AUDIO_CACHE_MAX_MB,
  formatBytesCompact,
  MAX_TTS_CACHE_ENTRY_BYTES,
} from "@/lib/railkural/audio-cache";
import { pageHead } from "@/lib/railkural/head";
import { DEFAULT_FORM } from "@/lib/railkural/sample-data";
import { FEMALE_AUDITION_CATALOG } from "@/lib/railkural/speech-engine";
import { useRailKural } from "@/lib/railkural/store";
import type { Language } from "@/lib/railkural/types";

export const Route = createFileRoute("/preferences")({
  head: () =>
    pageHead(
      "Preferences",
      "Customise RailKural audio mixing, Simran voice defaults, 3D station simulation timing, and console defaults.",
    ),
  component: PreferencesPage,
});

const AUDITION_LANGUAGES: ReadonlyArray<{ lang: Language; title: string }> = [
  { lang: "ta", title: "Tamil (ta-IN)" },
  { lang: "hi", title: "Hindi (hi-IN)" },
  { lang: "en", title: "English (en-IN)" },
];

export function PreferencesPage() {
  const {
    preferences,
    updatePreferences,
    resetPreferences,
    resetFormToDefaults,
    pwaStatus,
    audioCacheStats,
    clearCachedTtsAudio,
    promptInstallPwa,
    checkForAppUpdate,
    applyAppUpdate,
    playbackState,
    activeQueueItemId,
  } = useRailKural();

  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const {
    volume,
    introEnabled,
    ambienceEnabled,
    ambienceLevel,
    paEffectsEnabled,
    auditionVoices,
    formPreferences,
    simulation,
    defaultStation,
    audioCacheMaxMb = DEFAULT_AUDIO_CACHE_MAX_MB,
  } = preferences;

  const isPlaybackBusy = playbackState.status !== "idle" || activeQueueItemId !== null;
  const cacheUsagePct =
    audioCacheStats.maxBytes > 0
      ? Math.min(100, Math.round((audioCacheStats.totalBytes / audioCacheStats.maxBytes) * 100))
      : 0;

  const handleInstallApp = async () => {
    const outcome = await promptInstallPwa();
    if (outcome === "accepted") {
      toast.success("RailKural installed for offline & standalone launch.");
    } else if (outcome === "unavailable") {
      toast.info("Use your browser menu to install or Add to Home Screen.");
    }
  };

  const handleConfirmClearCache = async () => {
    setClearingCache(true);
    try {
      const ok = await clearCachedTtsAudio();
      setConfirmClearCache(false);
      if (ok) {
        toast.success(
          "Cleared cached TTS audio clips. Your trains, templates, history, and preferences are untouched.",
        );
      } else {
        toast.error("Audio cache storage is unavailable in this browser.");
      }
    } finally {
      setClearingCache(false);
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const found = await checkForAppUpdate();
      if (found) {
        toast.info(
          isPlaybackBusy
            ? "An update is ready and will apply after playback finishes."
            : "A RailKural update is ready to install.",
        );
      } else {
        toast.success("You are running the latest cached version of RailKural.");
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleApplyUpdate = () => {
    const result = applyAppUpdate();
    if (!result.applied && result.reason) {
      toast.info(result.reason);
    }
  };

  const toggleDefaultLanguage = (lang: Language) => {
    const active = formPreferences.languages;
    if (active.includes(lang) && active.length === 1) {
      toast.error("Keep at least one default language selected.");
      return;
    }
    const next = active.includes(lang)
      ? active.filter((item) => item !== lang)
      : getOrderedLanguages([...active, lang]);
    updatePreferences({ formPreferences: { languages: next } });
  };

  return (
    <>
      <PageHeader eyebrow="Customisation" title="Preferences">
        Configure audio mixing, default female voice personas, 3D station simulation pacing, and
        console defaults. Changes save automatically in your browser.
      </PageHeader>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Audio & voice">
          <div className="grid gap-4">
            <div className="rounded-xl border bg-secondary/30 p-3.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <label
                  htmlFor="pref-volume-slider"
                  className="flex items-center gap-2 text-sm font-medium"
                >
                  <Volume2 className="size-4 text-primary" aria-hidden="true" />
                  Master announcement volume
                </label>
                <span
                  data-testid="pref-volume-value"
                  className="font-mono text-xs font-semibold text-primary"
                >
                  {volume}%
                </span>
              </div>
              <Slider
                id="pref-volume-slider"
                aria-label="Master announcement volume"
                value={[volume]}
                min={0}
                max={100}
                step={5}
                onValueChange={(value) => updatePreferences({ volume: value[0] ?? 0 })}
              />
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border bg-secondary/30 p-3.5">
              <label htmlFor="pref-intro-sound" className="min-w-0 text-sm">
                <span className="font-medium">Announcement Intro Sound</span>
                <span className="block text-xs text-muted-foreground">
                  Plays the 2-second station chime before Tamil → Hindi → English playback.
                </span>
              </label>
              <Switch
                id="pref-intro-sound"
                checked={introEnabled}
                onCheckedChange={(checked) => updatePreferences({ introEnabled: checked })}
              />
            </div>

            <div className="grid gap-3 rounded-xl border bg-secondary/30 p-3.5">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <label htmlFor="pref-ambience-enabled" className="min-w-0 text-sm">
                  <span className="font-medium">Station Ambience</span>
                  <span className="block text-xs text-muted-foreground">
                    Platform crowd murmur, distant rail movement, and PA carrier bed while speaking.
                  </span>
                </label>
                <Switch
                  id="pref-ambience-enabled"
                  checked={ambienceEnabled}
                  onCheckedChange={(checked) => updatePreferences({ ambienceEnabled: checked })}
                />
              </div>

              <div className={ambienceEnabled ? "" : "opacity-50"}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label
                    htmlFor="pref-ambience-level"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Ambience blend level
                  </label>
                  <span
                    data-testid="pref-ambience-level-value"
                    className="font-mono text-xs font-semibold text-primary"
                  >
                    {ambienceLevel}%
                  </span>
                </div>
                <Slider
                  id="pref-ambience-level"
                  aria-label="Ambience blend level"
                  disabled={!ambienceEnabled}
                  value={[ambienceLevel]}
                  min={0}
                  max={100}
                  step={5}
                  onValueChange={(value) => updatePreferences({ ambienceLevel: value[0] ?? 0 })}
                />
              </div>
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border bg-secondary/30 p-3.5">
              <label htmlFor="pref-pa-effects" className="min-w-0 text-sm">
                <span className="font-medium">Classic Railway PA Processing</span>
                <span className="block text-xs text-muted-foreground">
                  Horn bandpass EQ, concourse reverb, and platform slapback. Turn off for clean
                  studio speech.
                </span>
              </label>
              <Switch
                id="pref-pa-effects"
                checked={paEffectsEnabled}
                onCheckedChange={(checked) => updatePreferences({ paEffectsEnabled: checked })}
              />
            </div>

            <div className="rounded-xl border bg-secondary/30 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Default female voice (Bulbul v3 · Simran default)
                </p>
                <span className="font-mono text-[11px] text-muted-foreground">
                  pace 0.90 · temp 0.40
                </span>
              </div>
              <div className="mt-3 space-y-2.5">
                {AUDITION_LANGUAGES.map(({ lang, title }) => {
                  const selected = auditionVoices[lang];
                  return (
                    <div key={lang} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-muted-foreground">{title}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {FEMALE_AUDITION_CATALOG[lang].map((option) => {
                          const isSelected = selected === option.id;
                          return (
                            <button
                              key={option.id}
                              type="button"
                              aria-pressed={isSelected}
                              aria-label={`${title} default female voice ${option.label}`}
                              data-testid={`pref-voice-${lang}-${option.id}`}
                              onClick={() =>
                                updatePreferences({ auditionVoices: { [lang]: option.id } })
                              }
                              className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden ${
                                isSelected
                                  ? "border-primary bg-primary/15 text-primary"
                                  : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              {option.id === "simran" ? `${option.label} (Default)` : option.label}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          aria-pressed={selected === "default"}
                          aria-label={`${title} default female voice Default (v4)`}
                          data-testid={`pref-voice-${lang}-default`}
                          onClick={() =>
                            updatePreferences({ auditionVoices: { [lang]: "default" } })
                          }
                          className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden ${
                            selected === "default"
                              ? "border-primary bg-primary/15 text-primary"
                              : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          Default (v4)
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </Panel>

        <div className="grid content-start gap-6">
          <Panel title="3D station & LED board">
            <div className="grid gap-4">
              <div className="rounded-xl border bg-secondary/30 p-3.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label htmlFor="pref-platform-wait" className="text-sm font-medium">
                    Platform dwell duration
                  </label>
                  <span
                    data-testid="pref-platform-wait-value"
                    className="font-mono text-xs font-semibold text-primary"
                  >
                    {simulation.platformWaitSec.toFixed(1)} s
                  </span>
                </div>
                <Slider
                  id="pref-platform-wait"
                  aria-label="Platform dwell duration"
                  value={[simulation.platformWaitSec]}
                  min={2}
                  max={20}
                  step={0.5}
                  onValueChange={(value) =>
                    updatePreferences({
                      simulation: { platformWaitSec: value[0] ?? 5 },
                    })
                  }
                />
                <p className="mt-2 text-xs text-muted-foreground">
                  Time the simulated train waits at the platform before departure.
                </p>
              </div>

              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border bg-secondary/30 p-3.5">
                <label htmlFor="pref-auto-camera" className="min-w-0 text-sm">
                  <span className="font-medium">Auto Camera Cycle by Default</span>
                  <span className="block text-xs text-muted-foreground">
                    Automatically rotates between the 5 station camera views when the dashboard
                    loads.
                  </span>
                </label>
                <Switch
                  id="pref-auto-camera"
                  checked={simulation.autoCameraDefault}
                  onCheckedChange={(checked) =>
                    updatePreferences({ simulation: { autoCameraDefault: checked } })
                  }
                />
              </div>

              <div className="rounded-xl border bg-secondary/30 p-3.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label htmlFor="pref-camera-step" className="text-sm font-medium">
                    Auto camera angle interval
                  </label>
                  <span
                    data-testid="pref-camera-step-value"
                    className="font-mono text-xs font-semibold text-primary"
                  >
                    {simulation.cameraStepSec.toFixed(1)} s
                  </span>
                </div>
                <Slider
                  id="pref-camera-step"
                  aria-label="Auto camera angle interval"
                  value={[simulation.cameraStepSec]}
                  min={2}
                  max={15}
                  step={0.5}
                  onValueChange={(value) =>
                    updatePreferences({
                      simulation: { cameraStepSec: value[0] ?? 5.5 },
                    })
                  }
                />
              </div>

              <div className="rounded-xl border bg-secondary/30 p-3.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label htmlFor="pref-led-cycle" className="text-sm font-medium">
                    LED display language cycle
                  </label>
                  <span
                    data-testid="pref-led-cycle-value"
                    className="font-mono text-xs font-semibold text-primary"
                  >
                    {simulation.ledCycleSec.toFixed(1)} s
                  </span>
                </div>
                <Slider
                  id="pref-led-cycle"
                  aria-label="LED display language cycle"
                  value={[simulation.ledCycleSec]}
                  min={2}
                  max={12}
                  step={0.5}
                  onValueChange={(value) =>
                    updatePreferences({
                      simulation: { ledCycleSec: value[0] ?? 4.5 },
                    })
                  }
                />
                <p className="mt-2 text-xs text-muted-foreground">
                  Idle cycling speed between Tamil, Hindi, and English on the 3D LED boards when PA
                  voice is not actively locking a language.
                </p>
              </div>
            </div>
          </Panel>

          <Panel title="Console & script defaults">
            <div className="grid gap-4">
              <div>
                <p id="pref-languages-label" className="mb-1.5 text-sm font-medium">
                  Default announcement languages
                </p>
                <div
                  role="group"
                  aria-labelledby="pref-languages-label"
                  className="grid grid-cols-3 gap-2"
                >
                  {LANGUAGES.map((lang) => (
                    <ChoiceButton
                      key={lang.id}
                      mode="toggle"
                      label={`Default language ${lang.label}`}
                      selected={formPreferences.languages.includes(lang.id)}
                      onClick={() => toggleDefaultLanguage(lang.id)}
                    >
                      {lang.native}
                    </ChoiceButton>
                  ))}
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Playback and display always keep Tamil → Hindi → English order.
                </p>
              </div>

              <div>
                <p id="pref-voice-gender-label" className="mb-1.5 text-sm font-medium">
                  Default voice gender
                </p>
                <RadioGroup
                  ariaLabelledBy="pref-voice-gender-label"
                  className="grid grid-cols-2 gap-2"
                >
                  <ChoiceButton
                    mode="radio"
                    label="Default voice Male"
                    selected={formPreferences.voice === "male"}
                    tabIndex={formPreferences.voice === "male" ? 0 : -1}
                    onClick={() => updatePreferences({ formPreferences: { voice: "male" } })}
                  >
                    Male
                  </ChoiceButton>
                  <ChoiceButton
                    mode="radio"
                    label="Default voice Female"
                    selected={formPreferences.voice === "female"}
                    tabIndex={formPreferences.voice === "female" ? 0 : -1}
                    onClick={() => updatePreferences({ formPreferences: { voice: "female" } })}
                  >
                    Female
                  </ChoiceButton>
                </RadioGroup>
              </div>

              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border bg-secondary/30 p-3.5">
                <label htmlFor="pref-play-ad" className="min-w-0 text-sm">
                  <span className="font-medium">Include demo advertisement by default</span>
                  <span className="block text-xs text-muted-foreground">
                    Adds the sponsor message before generated scripts.
                  </span>
                </label>
                <Switch
                  id="pref-play-ad"
                  checked={formPreferences.playAd}
                  onCheckedChange={(checked) =>
                    updatePreferences({ formPreferences: { playAd: checked } })
                  }
                />
              </div>

              <div>
                <label htmlFor="pref-default-station" className="mb-1.5 block text-sm font-medium">
                  Default origin station
                </label>
                <Input
                  id="pref-default-station"
                  placeholder={DEFAULT_FORM.station}
                  maxLength={60}
                  value={defaultStation}
                  onChange={(event) => updatePreferences({ defaultStation: event.target.value })}
                  onBlur={(event) => {
                    const trimmed = event.target.value.trim();
                    if (trimmed !== event.target.value) {
                      updatePreferences({ defaultStation: trimmed });
                    }
                  }}
                />
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Used as the default starting station on fresh sessions or when applying console
                  defaults.
                </p>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    resetFormToDefaults();
                    toast.success("Console form updated with your default settings.");
                  }}
                >
                  <SlidersHorizontal aria-hidden="true" />
                  Apply defaults to console
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    resetPreferences();
                    toast.success("Preferences restored to factory defaults.");
                  }}
                >
                  <RotateCcw aria-hidden="true" />
                  Reset to factory defaults
                </Button>
              </div>
            </div>
          </Panel>

          <Panel title="Offline & Audio Cache">
            <div className="grid gap-4" data-testid="offline-audio-cache-panel">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border bg-secondary/30 p-3.5">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    {pwaStatus.networkStatus === "offline" ? (
                      <WifiOff className="size-4 text-stop" aria-hidden="true" />
                    ) : (
                      <Wifi className="size-4 text-go" aria-hidden="true" />
                    )}
                    Network connection status
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {pwaStatus.networkStatus === "offline"
                      ? "Offline mode active. Cached Sarvam clips, TRAN chime, station ambience, scripts (.txt), trains, templates, history, and local schedules work offline."
                      : pwaStatus.networkStatus === "reconnecting"
                        ? "Reconnecting to voice server. Previously cached audio remains playable."
                        : "Connected. New Sarvam voices synthesize live and cache locally for offline reuse."}
                  </p>
                </div>
                <span
                  data-testid="pref-network-status"
                  className={`font-mono text-xs font-semibold uppercase ${
                    pwaStatus.networkStatus === "offline"
                      ? "text-stop"
                      : pwaStatus.networkStatus === "reconnecting"
                        ? "text-primary"
                        : "text-go"
                  }`}
                >
                  {pwaStatus.networkStatus}
                </span>
              </div>

              <div className="rounded-xl border bg-secondary/30 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="flex items-center gap-2 text-sm font-medium">
                      <Download className="size-4 text-primary" aria-hidden="true" />
                      Install RailKural (PWA)
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {pwaStatus.isStandalone
                        ? "Running as an installed standalone app."
                        : pwaStatus.canInstallPrompt
                          ? "Install RailKural on your desktop or phone for instant launch and offline shell access."
                          : pwaStatus.isIosSafari
                            ? "In iOS Safari, open the Share menu and choose Add to Home Screen."
                            : "Install prompt becomes available in Chromium browsers when installable, or use browser menu > Install App."}
                    </p>
                  </div>
                  {pwaStatus.isStandalone ? (
                    <span
                      data-testid="pref-pwa-status"
                      className="font-mono text-xs font-semibold text-go"
                    >
                      Installed
                    </span>
                  ) : pwaStatus.canInstallPrompt ? (
                    <Button
                      type="button"
                      size="sm"
                      data-testid="pref-pwa-install"
                      onClick={() => void handleInstallApp()}
                    >
                      <Download className="size-3.5" aria-hidden="true" />
                      Install App
                    </Button>
                  ) : (
                    <span
                      data-testid="pref-pwa-status"
                      className="font-mono text-xs text-muted-foreground"
                    >
                      Browser tab
                    </span>
                  )}
                </div>
              </div>

              <div className="rounded-xl border bg-secondary/30 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    <HardDrive className="size-4 text-primary" aria-hidden="true" />
                    Bounded TTS audio cache
                  </p>
                  <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
                    <span data-testid="pref-cache-count" className="text-muted-foreground">
                      {audioCacheStats.entryCount}{" "}
                      {audioCacheStats.entryCount === 1 ? "clip" : "clips"}
                    </span>
                    <span data-testid="pref-cache-usage" className="font-semibold text-primary">
                      {formatBytesCompact(audioCacheStats.totalBytes)} /{" "}
                      {formatBytesCompact(audioCacheStats.maxBytes)}
                    </span>
                  </div>
                </div>

                <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-background/80">
                  <div
                    className="h-full bg-primary transition-all"
                    style={{ width: `${cacheUsagePct}%` }}
                  />
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Maximum cache storage (LRU eviction)
                  </span>
                  <div
                    className="flex flex-wrap gap-1.5"
                    role="group"
                    aria-label="Cache size limit"
                  >
                    {AUDIO_CACHE_MB_PRESETS.map((presetMb) => {
                      const active = audioCacheMaxMb === presetMb;
                      return (
                        <button
                          key={presetMb}
                          type="button"
                          aria-pressed={active}
                          data-testid={`pref-cache-limit-${presetMb}`}
                          onClick={() => updatePreferences({ audioCacheMaxMb: presetMb })}
                          className={`cursor-pointer rounded-md border px-2.5 py-1 font-mono text-xs font-medium transition-colors tabular-nums focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden ${
                            active
                              ? "border-primary bg-primary/15 text-primary"
                              : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {presetMb} MB
                        </button>
                      );
                    })}
                  </div>
                </div>

                <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
                  Max {Math.round(MAX_TTS_CACHE_ENTRY_BYTES / (1024 * 1024))} MB per audio clip.
                  Browser SpeechSynthesis fallback is never saved to cache. Generating new uncached
                  Sarvam voices requires an internet connection.
                </p>

                <div
                  data-testid="pref-cache-diagnostics"
                  className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/50 bg-background/40 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground tabular-nums"
                >
                  <span>
                    Hits {audioCacheStats.diagnostics?.hits ?? 0} · Misses{" "}
                    {audioCacheStats.diagnostics?.misses ?? 0} · Evicted{" "}
                    {audioCacheStats.diagnostics?.evictedCount ?? 0}
                  </span>
                  <span>
                    {audioCacheStats.storageEstimate?.supported &&
                    audioCacheStats.storageEstimate.remainingBytes !== null
                      ? `Browser storage free: ${formatBytesCompact(audioCacheStats.storageEstimate.remainingBytes)}`
                      : "Browser quota estimate unavailable"}
                  </span>
                </div>

                {audioCacheStats.diagnostics?.lastStatusMessage ? (
                  <p
                    role="status"
                    data-testid="pref-cache-quota-notice"
                    className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-foreground"
                  >
                    {audioCacheStats.diagnostics.lastStatusMessage}
                  </p>
                ) : null}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                  {!confirmClearCache ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid="pref-clear-cache-btn"
                      disabled={audioCacheStats.entryCount === 0}
                      onClick={() => setConfirmClearCache(true)}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      Clear Audio Cache
                    </Button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-foreground">
                        Delete cached audio only?
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        data-testid="pref-clear-cache-confirm"
                        disabled={clearingCache}
                        onClick={() => void handleConfirmClearCache()}
                      >
                        {clearingCache ? "Clearing..." : "Confirm Clear Cache"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirmClearCache(false)}
                      >
                        Cancel
                      </Button>
                    </div>
                  )}

                  <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <Database className="size-3" aria-hidden="true" />
                    Preserves trains, templates, history &amp; queue
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-secondary/30 p-3.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium">Offline App Updates</p>
                  <p className="text-xs text-muted-foreground">
                    {pwaStatus.updateStatus === "available" || pwaStatus.updateStatus === "deferred"
                      ? isPlaybackBusy
                        ? "Update ready. Deferred automatically until active playback completes."
                        : "A new app version is ready to apply."
                      : pwaStatus.swRegistered
                        ? "Offline service worker is active. Cached TTS audio stays intact across updates."
                        : "Checks for updated app shell assets when online."}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="pref-check-update-btn"
                    disabled={checkingUpdate || pwaStatus.networkStatus === "offline"}
                    onClick={() => void handleCheckUpdate()}
                  >
                    <RefreshCw
                      className={`size-3.5 ${checkingUpdate ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    Check Updates
                  </Button>
                  {pwaStatus.updateStatus === "available" ||
                  pwaStatus.updateStatus === "deferred" ? (
                    <Button
                      type="button"
                      size="sm"
                      data-testid="pref-apply-update-btn"
                      disabled={isPlaybackBusy}
                      onClick={handleApplyUpdate}
                    >
                      {isPlaybackBusy ? "Paused During Playback" : "Apply Update"}
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
