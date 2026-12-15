import { createFileRoute } from "@tanstack/react-router";
import { RotateCcw, SlidersHorizontal, Volume2 } from "lucide-react";
import { toast } from "sonner";

import { ChoiceButton, PageHeader, Panel } from "@/components/railkural/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { LANGUAGES, getOrderedLanguages } from "@/lib/railkural/announcements";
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
  const { preferences, updatePreferences, resetPreferences, resetFormToDefaults } = useRailKural();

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
  } = preferences;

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
                              data-testid={`pref-voice-${lang}-${option.id}`}
                              onClick={() =>
                                updatePreferences({ auditionVoices: { [lang]: option.id } })
                              }
                              className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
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
                          data-testid={`pref-voice-${lang}-default`}
                          onClick={() =>
                            updatePreferences({ auditionVoices: { [lang]: "default" } })
                          }
                          className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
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
                <div
                  role="radiogroup"
                  aria-labelledby="pref-voice-gender-label"
                  className="grid grid-cols-2 gap-2"
                >
                  <ChoiceButton
                    mode="radio"
                    label="Default voice Male"
                    selected={formPreferences.voice === "male"}
                    onClick={() => updatePreferences({ formPreferences: { voice: "male" } })}
                  >
                    Male
                  </ChoiceButton>
                  <ChoiceButton
                    mode="radio"
                    label="Default voice Female"
                    selected={formPreferences.voice === "female"}
                    onClick={() => updatePreferences({ formPreferences: { voice: "female" } })}
                  >
                    Female
                  </ChoiceButton>
                </div>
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
        </div>
      </div>
    </>
  );
}
