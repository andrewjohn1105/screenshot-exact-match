import { useNavigate } from "@tanstack/react-router";
import { AlertTriangle, Check, Link2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { getOrderedLanguages, LANGUAGES, typeInfo } from "@/lib/railkural/announcements";
import { useOptionalRailKural } from "@/lib/railkural/store";

export function SharedPresetBanner() {
  const store = useOptionalRailKural();
  const navigate = useNavigate();

  if (!store) return null;
  const { pendingSharedPreset, sharedPresetError, applySharedPreset, dismissSharedPreset } = store;

  if (sharedPresetError) {
    return (
      <section
        role="alert"
        aria-label="Invalid shared preset"
        data-testid="shared-preset-error"
        className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/50 bg-destructive/10 p-4 text-sm"
      >
        <div className="flex min-w-0 items-start gap-3">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-semibold text-destructive">Could not load shared preset link</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{sharedPresetError}</p>
          </div>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={dismissSharedPreset}>
          <X className="size-3.5" aria-hidden="true" />
          Dismiss
        </Button>
      </section>
    );
  }

  if (!pendingSharedPreset) return null;

  const { form, auditionVoices } = pendingSharedPreset;
  const info = typeInfo(form.type);
  const orderedLangs = getOrderedLanguages(form.languages)
    .map((lang) => LANGUAGES.find((item) => item.id === lang)?.label ?? lang)
    .join(" → ");

  const personaSummary =
    form.voice === "female" && auditionVoices
      ? Object.entries(auditionVoices)
          .map(([lang, id]) => `${lang.toUpperCase()}: ${id}`)
          .join(", ")
      : null;

  const handleApply = () => {
    if (!applySharedPreset()) {
      toast.error("Could not apply shared preset.");
      return;
    }
    toast.success(`Loaded preset for ${form.trainNumber} ${form.trainName}.`);
    void navigate({ to: "/" });
  };

  return (
    <section
      aria-label="Shared announcement preset preview"
      data-testid="shared-preset-preview"
      className="mb-6 rounded-xl border border-primary/50 bg-primary/10 p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center gap-2 font-display text-xs font-semibold tracking-wider text-primary uppercase">
            <Link2 className="size-3.5" aria-hidden="true" />
            Shared Announcement Preset
          </div>
          <p className="font-display text-lg font-semibold">
            {form.trainNumber} {form.trainName}
          </p>
          <p className="text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{info.label}</span>
            {form.type === "late" && form.delayMinutes ? ` (${form.delayMinutes} min delay)` : ""} ·
            Platform {info.needsPlatform && form.platform !== null ? form.platform : "N/A"} ·{" "}
            {form.station} → {form.destination}
          </p>
          {form.via.trim() ? (
            <p className="text-xs text-muted-foreground">Via: {form.via.trim()}</p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Languages: {orderedLangs} · Voice: {form.voice === "female" ? "Female" : "Male"}
            {personaSummary ? ` (${personaSummary})` : ""} · Ad:{" "}
            {form.playAd
              ? form.customAdText?.trim()
                ? `"${form.customAdText.trim()}"`
                : "Default station ad"
              : "Off"}
          </p>
          <p className="text-[11px] text-muted-foreground">
            Review these details before loading into the announcement console. Saved templates,
            favourites, and custom trains will not be changed.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button type="button" size="sm" data-testid="apply-shared-preset" onClick={handleApply}>
            <Check className="size-3.5" aria-hidden="true" />
            Apply to console
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="dismiss-shared-preset"
            onClick={dismissSharedPreset}
          >
            <X className="size-3.5" aria-hidden="true" />
            Cancel
          </Button>
        </div>
      </div>
    </section>
  );
}
