import { AlertTriangle, Check } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { AdminClientError, saveAdminSettings } from "@/lib/railkural/admin-client";
import type { WebsiteFeatureFlags, WebsiteSettingsRecord } from "@/lib/railkural/admin-types";

interface AdminWebsiteControlsSectionProps {
  settings: WebsiteSettingsRecord;
  databaseConfigured: boolean;
  isOffline: boolean;
  onSaved: (next: WebsiteSettingsRecord) => void;
}

interface ControlDescriptor {
  key: keyof WebsiteFeatureFlags;
  label: string;
  description: string;
  critical?: boolean;
}

const FEATURE_CONTROLS: readonly ControlDescriptor[] = [
  {
    key: "station3dEnabled",
    label: "3D Station Simulation",
    description:
      "Enables the Three.js WebGL station scene. When disabled, visitors fall back to 2D view.",
    critical: true,
  },
  {
    key: "station2dEnabled",
    label: "2D Station Display",
    description:
      "Enables the 2.5D illustrated SVG fallback view when 3D is unavailable or disabled.",
    critical: true,
  },
  {
    key: "autoCameraEnabled",
    label: "Auto Camera Switching",
    description: "Allows automatic camera cycling synced to announcement events and playback.",
  },
  {
    key: "ledBoardsEnabled",
    label: "LED Train Information Boards",
    description: "Controls visibility of the amber dot-matrix LED train information display.",
  },
  {
    key: "platformAmbienceEnabled",
    label: "Platform Ambience Audio",
    description: "Global override for background station ambience audio playback.",
  },
  {
    key: "introChimeEnabled",
    label: "Intro Chime (TRAN.mp3)",
    description: "Global override controlling whether the railway intro chime plays before speech.",
  },
  {
    key: "publicTrainFinderEnabled",
    label: "Public Train Finder",
    description: "Controls public access to the Train Finder & Database page.",
    critical: true,
  },
  {
    key: "publicConsoleEnabled",
    label: "Public Announcement Console",
    description: "Controls public access to the main Announcement Console workspace.",
    critical: true,
  },
  {
    key: "pwaOfflineEnabled",
    label: "PWA & Offline Caching",
    description: "Allows the public site to cache safe published train data for offline visits.",
    critical: true,
  },
];

export function AdminWebsiteControlsSection({
  settings,
  databaseConfigured,
  isOffline,
  onSaved,
}: AdminWebsiteControlsSectionProps) {
  const [draftFlags, setDraftFlags] = useState<WebsiteFeatureFlags>(settings.features);
  const [pendingDisable, setPendingDisable] = useState<ControlDescriptor | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraftFlags(settings.features);
  }, [settings]);

  const mutationsDisabled = !databaseConfigured || isOffline || saving;

  const isDirty = FEATURE_CONTROLS.some((c) => draftFlags[c.key] !== settings.features[c.key]);

  const handleToggle = (descriptor: ControlDescriptor, checked: boolean) => {
    if (!checked && descriptor.critical) {
      setPendingDisable(descriptor);
      return;
    }
    setDraftFlags((prev) => ({ ...prev, [descriptor.key]: checked }));
  };

  const confirmDisable = () => {
    if (!pendingDisable) return;
    setDraftFlags((prev) => ({ ...prev, [pendingDisable.key]: false }));
    setPendingDisable(null);
  };

  const handleSave = async () => {
    if (mutationsDisabled) return;
    if (!settings.version) {
      toast.error("Settings version is unavailable. Refresh the dashboard before saving.");
      return;
    }
    setSaving(true);
    try {
      const updated = await saveAdminSettings({
        expectedVersion: settings.version,
        websiteName: settings.websiteName,
        websiteTagline: settings.websiteTagline,
        maintenanceMode: settings.maintenanceMode,
        publicWebsiteNotice: settings.publicWebsiteNotice,
        defaultDisplayMode: settings.defaultDisplayMode,
        publicWebsiteStatus: settings.publicWebsiteStatus,
        features: draftFlags,
      });
      onSaved(updated);
      toast.success("Website feature controls saved.");
    } catch (error) {
      toast.error(
        error instanceof AdminClientError ? error.message : "Could not save feature controls.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">Website Controls</h2>
          <p className="text-xs text-muted-foreground">
            Global switches override individual user preferences across the public RailKural
            website.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => void handleSave()}
          disabled={mutationsDisabled || !isDirty}
        >
          <Check className="size-4" aria-hidden="true" />
          {saving ? "Saving..." : "Save Feature Controls"}
        </Button>
      </div>

      {pendingDisable ? (
        <div
          role="alertdialog"
          aria-label={`Confirm disable ${pendingDisable.label}`}
          className="flex flex-col gap-3 rounded-xl border border-primary/60 bg-primary/10 p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <p className="font-semibold text-white">Disable {pendingDisable.label}?</p>
              <p className="mt-0.5 text-xs text-amber-100/90">
                This affects all public visitors immediately after saving.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button type="button" size="sm" variant="destructive" onClick={confirmDisable}>
              Confirm Disable
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPendingDisable(null)}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        {FEATURE_CONTROLS.map((ctrl) => {
          const checked = draftFlags[ctrl.key];
          return (
            <div
              key={ctrl.key}
              className="flex items-start justify-between gap-4 rounded-xl border border-border bg-card p-4"
            >
              <div className="min-w-0 space-y-1">
                <label
                  htmlFor={`feature-${ctrl.key}`}
                  className="block text-sm font-semibold text-white"
                >
                  {ctrl.label}
                </label>
                <p className="text-xs leading-relaxed text-muted-foreground">{ctrl.description}</p>
                <p className="font-mono text-[10px] tracking-wider uppercase">
                  <span className={checked ? "text-go" : "text-primary"}>
                    {checked ? "Enabled" : "Disabled"}
                  </span>
                </p>
              </div>
              <Switch
                id={`feature-${ctrl.key}`}
                checked={checked}
                disabled={mutationsDisabled}
                aria-label={ctrl.label}
                onCheckedChange={(val) => handleToggle(ctrl, val)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
