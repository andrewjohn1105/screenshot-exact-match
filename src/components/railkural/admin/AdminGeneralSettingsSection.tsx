import { Check } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { AdminClientError, saveAdminSettings } from "@/lib/railkural/admin-client";
import {
  websiteSettingsUpdateSchema,
  type StationDisplayMode,
  type WebsiteSettingsRecord,
  type WebsiteStatus,
} from "@/lib/railkural/admin-types";

interface AdminGeneralSettingsSectionProps {
  settings: WebsiteSettingsRecord;
  databaseConfigured: boolean;
  isOffline: boolean;
  onSaved: (next: WebsiteSettingsRecord) => void;
}

export function AdminGeneralSettingsSection({
  settings,
  databaseConfigured,
  isOffline,
  onSaved,
}: AdminGeneralSettingsSectionProps) {
  const [websiteName, setWebsiteName] = useState(settings.websiteName);
  const [websiteTagline, setWebsiteTagline] = useState(settings.websiteTagline);
  const [maintenanceMode, setMaintenanceMode] = useState(settings.maintenanceMode);
  const [publicWebsiteNotice, setPublicWebsiteNotice] = useState(settings.publicWebsiteNotice);
  const [defaultDisplayMode, setDefaultDisplayMode] = useState<StationDisplayMode>(
    settings.defaultDisplayMode,
  );
  const [publicWebsiteStatus, setPublicWebsiteStatus] = useState<WebsiteStatus>(
    settings.publicWebsiteStatus,
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setWebsiteName(settings.websiteName);
    setWebsiteTagline(settings.websiteTagline);
    setMaintenanceMode(settings.maintenanceMode);
    setPublicWebsiteNotice(settings.publicWebsiteNotice);
    setDefaultDisplayMode(settings.defaultDisplayMode);
    setPublicWebsiteStatus(settings.publicWebsiteStatus);
  }, [settings]);

  const mutationsDisabled = !databaseConfigured || isOffline || saving;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    if (!settings.version) {
      setFormError("Settings version is unavailable. Refresh the dashboard before saving.");
      return;
    }

    const parsed = websiteSettingsUpdateSchema.safeParse({
      expectedVersion: settings.version,
      websiteName,
      websiteTagline,
      maintenanceMode,
      publicWebsiteNotice,
      defaultDisplayMode,
      publicWebsiteStatus,
      features: settings.features,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Please review the website settings.");
      return;
    }

    setSaving(true);
    try {
      const updated = await saveAdminSettings(parsed.data);
      onSaved(updated);
      toast.success("General website settings saved.");
    } catch (error) {
      const msg =
        error instanceof AdminClientError ? error.message : "Could not save general settings.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5" noValidate>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">General Settings</h2>
          <p className="text-xs text-muted-foreground">
            Manage global RailKural identity metadata, maintenance mode, public status, and default
            simulation display mode.
          </p>
        </div>
        <Button type="submit" disabled={mutationsDisabled}>
          <Check className="size-4" aria-hidden="true" />
          {saving ? "Saving..." : "Save General Settings"}
        </Button>
      </div>

      {formError ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-red-200"
        >
          {formError}
        </p>
      ) : null}

      <div className="grid gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="gen-site-name">Website name</Label>
          <Input
            id="gen-site-name"
            value={websiteName}
            onChange={(e) => setWebsiteName(e.target.value)}
            disabled={mutationsDisabled}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="gen-site-tagline">Website tagline</Label>
          <Input
            id="gen-site-tagline"
            value={websiteTagline}
            onChange={(e) => setWebsiteTagline(e.target.value)}
            disabled={mutationsDisabled}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="gen-display-mode">Default station display mode</Label>
          <select
            id="gen-display-mode"
            value={defaultDisplayMode}
            onChange={(e) => setDefaultDisplayMode(e.target.value === "2d" ? "2d" : "3d")}
            disabled={mutationsDisabled}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
          >
            <option value="3d">3D WebGL Simulation (with 2D fallback)</option>
            <option value="2d">2D Illustrated Display</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="gen-site-status">Public website status</Label>
          <select
            id="gen-site-status"
            value={publicWebsiteStatus}
            onChange={(e) =>
              setPublicWebsiteStatus(
                e.target.value === "degraded" || e.target.value === "maintenance"
                  ? e.target.value
                  : "operational",
              )
            }
            disabled={mutationsDisabled}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
          >
            <option value="operational">Operational</option>
            <option value="degraded">Degraded Service</option>
            <option value="maintenance">Maintenance</option>
          </select>
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="gen-public-notice">Public website notice banner (optional)</Label>
          <textarea
            id="gen-public-notice"
            rows={3}
            placeholder="Shown at the top of the public website when filled or when maintenance mode is enabled."
            value={publicWebsiteNotice}
            onChange={(e) => setPublicWebsiteNotice(e.target.value)}
            disabled={mutationsDisabled}
            className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
          />
        </div>
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-black/40 px-4 py-3 sm:col-span-2">
          <div>
            <Label htmlFor="gen-maintenance-mode" className="text-sm text-white">
              Maintenance mode
            </Label>
            <p className="text-xs text-muted-foreground">
              Displays a prominent maintenance notice across the public website without blocking
              admin access.
            </p>
          </div>
          <Switch
            id="gen-maintenance-mode"
            checked={maintenanceMode}
            onCheckedChange={setMaintenanceMode}
            disabled={mutationsDisabled}
          />
        </div>
      </div>

      {settings.updatedAt ? (
        <p className="font-mono text-[11px] text-muted-foreground">
          Last updated {new Date(settings.updatedAt).toLocaleString()}
          {settings.updatedBy ? ` by ${settings.updatedBy}` : ""}
        </p>
      ) : null}
    </form>
  );
}
