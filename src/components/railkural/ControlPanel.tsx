import { BookmarkPlus, Megaphone } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ANNOUNCEMENT_TYPES, LANGUAGES, typeInfo } from "@/lib/railkural/announcements";
import { PLATFORM_NUMBERS, SAMPLE_TRAINS, applySampleTrain } from "@/lib/railkural/sample-data";
import { useRailKural } from "@/lib/railkural/store";
import type { Language } from "@/lib/railkural/types";

import { ChoiceButton, Panel } from "./ui-bits";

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

export function ControlPanel() {
  const { form, updateForm, replaceForm, errors, generate, saveTemplate } = useRailKural();
  const [templateName, setTemplateName] = useState("");
  const [naming, setNaming] = useState(false);
  const info = typeInfo(form.type);

  const toggleLanguage = (lang: Language) => {
    const next = form.languages.includes(lang)
      ? form.languages.filter((item) => item !== lang)
      : [...form.languages, lang];
    updateForm({ languages: next });
  };

  const submitTemplate = () => {
    const name = templateName.trim();
    if (name.length < 2) {
      toast.error("Give the template a name first.");
      return;
    }
    saveTemplate(name);
    setTemplateName("");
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
            {SAMPLE_TRAINS.map((train) => (
              <button
                key={train.number}
                type="button"
                aria-label={`Load demo train ${train.number} ${train.name}`}
                title={`${train.name} · ${train.origin} to ${train.destination}`}
                onClick={() => replaceForm(applySampleTrain(form, train))}
                className={`cursor-pointer rounded-md border px-2.5 py-1 font-mono text-xs transition-colors hover:border-primary hover:text-primary ${
                  form.trainNumber === train.number
                    ? "border-primary text-primary"
                    : "text-muted-foreground"
                }`}
              >
                {train.number}
              </button>
            ))}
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
                updateForm({ trainNumber: event.target.value.replace(/\D/g, "") })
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
          <div
            role="radiogroup"
            aria-labelledby="type-label"
            className="grid grid-cols-2 gap-2 sm:grid-cols-3"
          >
            {ANNOUNCEMENT_TYPES.map((item) => (
              <ChoiceButton
                key={item.id}
                mode="radio"
                selected={form.type === item.id}
                onClick={() => updateForm({ type: item.id })}
              >
                {item.label}
              </ChoiceButton>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">{info.hint}.</p>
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
          <div
            role="radiogroup"
            aria-labelledby="platform-label"
            className="grid grid-cols-6 gap-2"
          >
            {PLATFORM_NUMBERS.map((number) => (
              <ChoiceButton
                key={number}
                mode="radio"
                label={`Platform ${number}`}
                selected={form.platform === number}
                onClick={() => updateForm({ platform: number })}
                className="px-0 font-mono"
              >
                {number}
              </ChoiceButton>
            ))}
          </div>
          {errors.platform ? (
            <p role="alert" className="mt-1.5 text-xs font-medium text-stop">
              {errors.platform}
            </p>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="station" label="Origin station" error={errors.station}>
            <Input
              id="station"
              className={invalidClass}
              aria-invalid={Boolean(errors.station)}
              value={form.station}
              onChange={(event) => updateForm({ station: event.target.value })}
            />
          </Field>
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
            <div role="radiogroup" aria-labelledby="voice-label" className="grid grid-cols-2 gap-2">
              <ChoiceButton
                mode="radio"
                selected={form.voice === "male"}
                onClick={() => updateForm({ voice: "male" })}
              >
                Male
              </ChoiceButton>
              <ChoiceButton
                mode="radio"
                selected={form.voice === "female"}
                onClick={() => updateForm({ voice: "female" })}
              >
                Female
              </ChoiceButton>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border bg-secondary/40 p-3">
          <label htmlFor="play-ad" className="min-w-0 text-sm">
            <span className="font-medium">Play an advertisement first</span>
            <span className="block text-xs text-muted-foreground">
              Adds a demo sponsor message before the script.
            </span>
          </label>
          <Switch
            id="play-ad"
            checked={form.playAd}
            onCheckedChange={(checked) => updateForm({ playAd: checked })}
          />
        </div>

        <div className="grid gap-2">
          <Button type="submit" size="lg" className="h-12 font-display text-base tracking-wide">
            <Megaphone aria-hidden="true" /> Generate Announcement
          </Button>
          {naming ? (
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <Input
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
              <Button type="button" variant="secondary" onClick={submitTemplate}>
                Save
              </Button>
            </div>
          ) : (
            <Button type="button" variant="ghost" onClick={() => setNaming(true)}>
              <BookmarkPlus aria-hidden="true" /> Save these details as a template
            </Button>
          )}
        </div>
      </form>
    </Panel>
  );
}
