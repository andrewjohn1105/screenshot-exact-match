import {
  ArrowLeftRight,
  BookmarkPlus,
  ListPlus,
  Megaphone,
  Minus,
  Play,
  Plus,
  Star,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  ANNOUNCEMENT_TYPES,
  LANGUAGES,
  typeInfo,
  validateForm,
} from "@/lib/railkural/announcements";
import { PLATFORM_NUMBERS, SAMPLE_TRAINS } from "@/lib/railkural/sample-data";
import { useRailKural } from "@/lib/railkural/store";
import type { Language } from "@/lib/railkural/types";

import { ChoiceButton, Panel, RadioGroup } from "./ui-bits";

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} id={`${id}-label`} className="mb-1.5 block text-sm font-medium">
        {label}
        {hint ? (
          <span className="ml-2 text-xs font-normal text-muted-foreground">{hint}</span>
        ) : null}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-xs font-medium text-stop">
          {error}
        </p>
      ) : null}
    </div>
  );
}

const invalidClass = "aria-invalid:border-stop aria-invalid:ring-1 aria-invalid:ring-stop";
const DELAY_PRESETS = ["15", "30", "60"] as const;

export function ControlPanel() {
  const {
    form,
    updateForm,
    selectTrain,
    favouriteTrains,
    toggleFavouriteTrain,
    errors,
    generate,
    generateAndPlay,
    enqueueForm,
    playbackState,
    saveTemplate,
  } = useRailKural();
  const [templateName, setTemplateName] = useState("");
  const [templateCategory, setTemplateCategory] = useState("");
  const [templateTags, setTemplateTags] = useState("");
  const [naming, setNaming] = useState(false);
  const info = typeInfo(form.type);
  const isPlaybackBusy = playbackState.status === "starting" || playbackState.status === "playing";

  const toggleLanguage = (lang: Language) => {
    const next = form.languages.includes(lang)
      ? form.languages.filter((item) => item !== lang)
      : [...form.languages, lang];
    updateForm({ languages: next });
  };

  const swapOriginAndDestination = () => {
    updateForm({
      station: form.destination,
      destination: form.station,
    });
  };

  const stepPlatform = (delta: -1 | 1) => {
    const base = form.platform ?? 1;
    const next = Math.max(1, Math.min(12, base + delta));
    updateForm({ platform: next });
  };

  const applyDelayPreset = (minutes: string) => {
    updateForm({ type: "late", delayMinutes: minutes });
  };

  const incrementDelay = (addMinutes: number) => {
    const current =
      form.type === "late" && /^\d+$/.test(form.delayMinutes.trim())
        ? Number(form.delayMinutes)
        : 0;
    const next = Math.max(1, Math.min(1440, current + addMinutes));
    updateForm({ type: "late", delayMinutes: String(next) });
  };

  const handleGenerateAndPlay = () => {
    if (isPlaybackBusy) return;
    const started = generateAndPlay();
    if (started) {
      toast.success("Announcement generated — starting playback.");
      return;
    }
    if (Object.keys(validateForm(form)).length > 0) {
      toast.error("Some details need attention before playback can start.");
    }
  };

  const handleAddToQueue = () => {
    const res = enqueueForm(form, { sourceLabel: "Announcement Console" });
    if (!res.ok) {
      toast.error(res.error ?? "Complete announcement details before adding to queue.");
      return;
    }
    toast.success(`Added ${form.trainNumber} ${form.trainName} to queue.`);
  };

  const submitTemplate = () => {
    const name = templateName.trim();
    if (name.length < 2) {
      toast.error("Give the template a name first.");
      return;
    }
    const tags = templateTags
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    const saved = saveTemplate(name, {
      ...(templateCategory.trim() ? { category: templateCategory.trim() } : {}),
      ...(tags.length > 0 ? { tags } : {}),
    });
    if (!saved) {
      toast.error("Give the template a name first.");
      return;
    }
    setTemplateName("");
    setTemplateCategory("");
    setTemplateTags("");
    setNaming(false);
    toast.success(`Saved "${name}" to Saved Templates.`);
  };

  return (
    <Panel title="Announcement controls">
      <form
        noValidate
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (generate()) toast.success("Announcement script generated.");
          else toast.error("Some details need attention before the script can be written.");
        }}
      >
        <div>
          <p className="mb-2 text-xs text-muted-foreground">
            Start from a demo train, then edit anything:
          </p>
          <div className="flex flex-wrap gap-2">
            {SAMPLE_TRAINS.map((train) => {
              const isFav = favouriteTrains.includes(train.number);
              const isSelected = form.trainNumber === train.number;
              return (
                <div
                  key={train.number}
                  className={`inline-flex items-center overflow-hidden rounded-md border transition-colors ${
                    isSelected ? "border-primary text-primary" : "text-muted-foreground"
                  }`}
                >
                  <button
                    type="button"
                    aria-label={`Load demo train ${train.number} ${train.name}`}
                    title={`${train.name} · ${train.origin} to ${train.destination}`}
                    onClick={() => selectTrain(train)}
                    className="cursor-pointer px-2.5 py-1 font-mono text-xs transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                  >
                    {train.number}
                  </button>
                  <button
                    type="button"
                    aria-pressed={isFav}
                    aria-label={
                      isFav
                        ? `Remove demo train ${train.number} from favourites`
                        : `Add demo train ${train.number} to favourites`
                    }
                    onClick={() => toggleFavouriteTrain(train.number)}
                    className={`cursor-pointer border-l border-border/60 px-1.5 py-1 transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden ${
                      isFav ? "text-primary" : "text-muted-foreground/80"
                    }`}
                  >
                    <Star className={`size-3 ${isFav ? "fill-current" : ""}`} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
          <Field id="train-number" label="Train number" error={errors.trainNumber}>
            <Input
              id="train-number"
              inputMode="numeric"
              maxLength={6}
              className={`font-mono ${invalidClass}`}
              aria-invalid={Boolean(errors.trainNumber)}
              value={form.trainNumber}
              onChange={(event) =>
                updateForm({ trainNumber: event.target.value.replace(/\D/g, "").slice(0, 6) })
              }
            />
          </Field>
          <Field id="train-name" label="Train name" error={errors.trainName}>
            <Input
              id="train-name"
              className={invalidClass}
              aria-invalid={Boolean(errors.trainName)}
              value={form.trainName}
              onChange={(event) => updateForm({ trainName: event.target.value })}
            />
          </Field>
        </div>

        <div>
          <p id="type-label" className="mb-1.5 text-sm font-medium">
            Announcement type
          </p>
          <RadioGroup ariaLabelledBy="type-label" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ANNOUNCEMENT_TYPES.map((item) => (
              <ChoiceButton
                key={item.id}
                mode="radio"
                selected={form.type === item.id}
                tabIndex={form.type === item.id ? 0 : -1}
                onClick={() => updateForm({ type: item.id })}
              >
                {item.label}
              </ChoiceButton>
            ))}
          </RadioGroup>
          <p className="mt-1.5 text-xs text-muted-foreground">{info.hint}.</p>
        </div>

        <div className="rounded-xl border bg-secondary/30 p-3" data-testid="quick-adjustments">
          <p className="mb-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            Quick adjustments
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <span className="mr-1 text-xs text-muted-foreground">PF</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 font-mono text-xs"
                aria-label="Previous platform"
                data-testid="platform-step-down"
                disabled={(form.platform ?? 1) <= 1}
                onClick={() => stepPlatform(-1)}
              >
                <Minus className="size-3" aria-hidden="true" />
              </Button>
              <span className="min-w-7 text-center font-mono text-xs font-semibold">
                {form.platform ?? "--"}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 font-mono text-xs"
                aria-label="Next platform"
                data-testid="platform-step-up"
                disabled={(form.platform ?? 1) >= 12}
                onClick={() => stepPlatform(1)}
              >
                <Plus className="size-3" aria-hidden="true" />
              </Button>
            </div>
            <span className="text-border" aria-hidden="true">
              |
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Delay</span>
              {DELAY_PRESETS.map((minutes) => (
                <Button
                  key={minutes}
                  type="button"
                  variant={
                    form.type === "late" && form.delayMinutes === minutes ? "default" : "outline"
                  }
                  size="sm"
                  className="h-7 px-2 font-mono text-xs"
                  data-testid={`delay-preset-${minutes}`}
                  aria-label={`Set ${minutes} minutes delay`}
                  onClick={() => applyDelayPreset(minutes)}
                >
                  {minutes}m
                </Button>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 font-mono text-xs"
                data-testid="delay-increment-15"
                aria-label="Add 15 minutes delay"
                onClick={() => incrementDelay(15)}
              >
                +15m
              </Button>
            </div>
          </div>
        </div>

        {form.type === "late" ? (
          <Field id="delay" label="Delay" hint="minutes" error={errors.delayMinutes}>
            <Input
              id="delay"
              inputMode="numeric"
              className={`max-w-32 font-mono ${invalidClass}`}
              aria-invalid={Boolean(errors.delayMinutes)}
              value={form.delayMinutes}
              onChange={(event) =>
                updateForm({ delayMinutes: event.target.value.replace(/\D/g, "") })
              }
            />
          </Field>
        ) : null}

        {form.type === "coach_position" ? (
          <Field
            id="coaches"
            label="Coaches from the engine"
            hint="comma-separated"
            error={errors.coaches}
          >
            <Input
              id="coaches"
              className={`font-mono ${invalidClass}`}
              aria-invalid={Boolean(errors.coaches)}
              value={form.coaches}
              onChange={(event) => updateForm({ coaches: event.target.value })}
            />
          </Field>
        ) : null}

        <div>
          <p id="platform-label" className="mb-1.5 text-sm font-medium">
            Platform number
            {info.needsPlatform ? null : (
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                not read out for this type
              </span>
            )}
          </p>
          <RadioGroup ariaLabelledBy="platform-label" className="grid grid-cols-6 gap-2">
            {PLATFORM_NUMBERS.map((number, idx) => {
              const hasPlatformSelection =
                form.platform !== null && PLATFORM_NUMBERS.includes(form.platform);
              const isSelected = form.platform === number;
              return (
                <ChoiceButton
                  key={number}
                  mode="radio"
                  label={`Platform ${number}`}
                  selected={isSelected}
                  tabIndex={isSelected || (!hasPlatformSelection && idx === 0) ? 0 : -1}
                  onClick={() => updateForm({ platform: number })}
                  className="px-0 font-mono"
                >
                  {number}
                </ChoiceButton>
              );
            })}
          </RadioGroup>
          {errors.platform ? (
            <p role="alert" className="mt-1.5 text-xs font-medium text-stop">
              {errors.platform}
            </p>
          ) : null}
        </div>

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-end">
          <Field id="station" label="Origin station" error={errors.station}>
            <Input
              id="station"
              className={invalidClass}
              aria-invalid={Boolean(errors.station)}
              value={form.station}
              onChange={(event) => updateForm({ station: event.target.value })}
            />
          </Field>
          <div className="flex justify-center pb-0.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Swap origin and destination"
              title="Swap origin and destination"
              data-testid="swap-origin-destination"
              onClick={swapOriginAndDestination}
            >
              <ArrowLeftRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
          <Field id="destination" label="Destination" error={errors.destination}>
            <Input
              id="destination"
              className={invalidClass}
              aria-invalid={Boolean(errors.destination)}
              value={form.destination}
              onChange={(event) => updateForm({ destination: event.target.value })}
            />
          </Field>
        </div>

        <Field
          id="via"
          label="Intermediate stations"
          hint="comma-separated, optional"
          error={errors.via}
        >
          <Input
            id="via"
            className={invalidClass}
            aria-invalid={Boolean(errors.via)}
            value={form.via}
            onChange={(event) => updateForm({ via: event.target.value })}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <p id="language-label" className="mb-1.5 text-sm font-medium">
              Languages
            </p>
            <div role="group" aria-labelledby="language-label" className="grid grid-cols-3 gap-2">
              {LANGUAGES.map((lang) => (
                <ChoiceButton
                  key={lang.id}
                  mode="toggle"
                  label={lang.label}
                  selected={form.languages.includes(lang.id)}
                  onClick={() => toggleLanguage(lang.id)}
                  className="px-1"
                >
                  {lang.native}
                </ChoiceButton>
              ))}
            </div>
            {errors.languages ? (
              <p role="alert" className="mt-1.5 text-xs font-medium text-stop">
                {errors.languages}
              </p>
            ) : null}
          </div>
          <div>
            <p id="voice-label" className="mb-1.5 text-sm font-medium">
              Voice
            </p>
            <RadioGroup ariaLabelledBy="voice-label" className="grid grid-cols-2 gap-2">
              <ChoiceButton
                mode="radio"
                selected={form.voice === "male"}
                tabIndex={form.voice === "male" ? 0 : -1}
                onClick={() => updateForm({ voice: "male" })}
              >
                Male
              </ChoiceButton>
              <ChoiceButton
                mode="radio"
                selected={form.voice === "female"}
                tabIndex={form.voice === "female" ? 0 : -1}
                onClick={() => updateForm({ voice: "female" })}
              >
                Female
              </ChoiceButton>
            </RadioGroup>
          </div>
        </div>

        <div className="grid gap-3 rounded-xl border bg-secondary/40 p-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <label htmlFor="play-ad" className="min-w-0 text-sm">
              <span className="font-medium">Play an advertisement first</span>
              <span className="block text-xs text-muted-foreground">
                Adds a demo or custom sponsor message before the script.
              </span>
            </label>
            <Switch
              id="play-ad"
              checked={form.playAd}
              onCheckedChange={(checked) => updateForm({ playAd: checked })}
            />
          </div>
          {form.playAd ? (
            <div>
              <label htmlFor="custom-ad-text" className="mb-1 block text-xs font-medium">
                Custom advertisement text{" "}
                <span className="font-normal text-muted-foreground">
                  optional — leave blank for default demo ad
                </span>
              </label>
              <Input
                id="custom-ad-text"
                maxLength={300}
                placeholder="Demonstration advertisement: Keep your station clean..."
                value={form.customAdText ?? ""}
                onChange={(event) => updateForm({ customAdText: event.target.value })}
              />
            </div>
          ) : null}
        </div>

        <div className="grid gap-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <Button type="submit" size="lg" className="h-12 font-display text-sm tracking-wide">
              <Megaphone aria-hidden="true" /> Generate Announcement
            </Button>
            <Button
              type="button"
              size="lg"
              variant="secondary"
              data-testid="generate-and-play-btn"
              disabled={isPlaybackBusy}
              onClick={handleGenerateAndPlay}
              className="h-12 border border-primary/40 bg-primary/15 font-display text-sm tracking-wide text-primary hover:bg-primary/25"
            >
              <Play aria-hidden="true" /> {isPlaybackBusy ? "Playing..." : "Generate & Play"}
            </Button>
          </div>
          {naming ? (
            <div className="grid gap-2.5 rounded-xl border bg-secondary/30 p-3">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                <div className="grid gap-1">
                  <label
                    htmlFor="control-template-name"
                    className="text-[11px] font-medium text-muted-foreground"
                  >
                    Template name
                  </label>
                  <Input
                    id="control-template-name"
                    aria-label="Template name"
                    placeholder="Template name"
                    value={templateName}
                    onChange={(event) => setTemplateName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        submitTemplate();
                      }
                    }}
                  />
                </div>
                <Button type="button" variant="secondary" onClick={submitTemplate}>
                  Save
                </Button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="grid gap-1">
                  <label
                    htmlFor="control-template-category"
                    className="text-[11px] font-medium text-muted-foreground"
                  >
                    Category (optional)
                  </label>
                  <Input
                    id="control-template-category"
                    aria-label="Template category"
                    placeholder="e.g. Morning"
                    maxLength={40}
                    value={templateCategory}
                    onChange={(event) => setTemplateCategory(event.target.value)}
                  />
                </div>
                <div className="grid gap-1">
                  <label
                    htmlFor="control-template-tags"
                    className="text-[11px] font-medium text-muted-foreground"
                  >
                    Tags (comma-separated, optional)
                  </label>
                  <Input
                    id="control-template-tags"
                    aria-label="Template tags"
                    placeholder="express, daily"
                    value={templateTags}
                    onChange={(event) => setTemplateTags(event.target.value)}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                type="button"
                variant="outline"
                data-testid="control-add-to-queue"
                onClick={handleAddToQueue}
              >
                <ListPlus aria-hidden="true" /> Add to queue
              </Button>
              <Button type="button" variant="ghost" onClick={() => setNaming(true)}>
                <BookmarkPlus aria-hidden="true" /> Save these details as a template
              </Button>
            </div>
          )}
        </div>
      </form>
    </Panel>
  );
}
