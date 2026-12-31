import { Check, Eye, Pencil, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  AdminClientError,
  createAdminAd,
  deleteAdminAd,
  updateAdminAd,
} from "@/lib/railkural/admin-client";
import {
  adInputSchema,
  toDateTimeLocalInputValue,
  type AdFormat,
  type AdPlacement,
  type AdStatus,
  type AdvertisementRecord,
} from "@/lib/railkural/admin-types";

interface AdminAdsSectionProps {
  advertisements: AdvertisementRecord[];
  databaseConfigured: boolean;
  isOffline: boolean;
  onRefresh: () => Promise<void>;
}

interface AdFormState {
  title: string;
  format: AdFormat;
  status: AdStatus;
  contentText: string;
  imageUrl: string;
  clickUrl: string;
  placement: AdPlacement;
  scrollSpeed: string;
  dismissible: boolean;
  displayFrequency: "once_per_session" | "daily" | "always";
  displayDurationSec: string;
  priority: string;
  startsAt: string;
  endsAt: string;
  enabled: boolean;
}

const EMPTY_AD_FORM: AdFormState = {
  title: "",
  format: "banner",
  status: "draft",
  contentText: "",
  imageUrl: "",
  clickUrl: "",
  placement: "top",
  scrollSpeed: "60",
  dismissible: true,
  displayFrequency: "once_per_session",
  displayDurationSec: "10",
  priority: "50",
  startsAt: "",
  endsAt: "",
  enabled: false,
};

function adToForm(ad: AdvertisementRecord): AdFormState {
  return {
    title: ad.title,
    format: ad.format,
    status: ad.status,
    contentText: ad.contentText,
    imageUrl: ad.imageUrl ?? "",
    clickUrl: ad.clickUrl ?? "",
    placement: ad.placement,
    scrollSpeed: String(ad.scrollSpeed),
    dismissible: ad.dismissible,
    displayFrequency: ad.displayFrequency,
    displayDurationSec: String(ad.displayDurationSec),
    priority: String(ad.priority),
    startsAt: toDateTimeLocalInputValue(ad.startsAt),
    endsAt: toDateTimeLocalInputValue(ad.endsAt),
    enabled: ad.enabled,
  };
}

export function AdminAdsSection({
  advertisements,
  databaseConfigured,
  isOffline,
  onRefresh,
}: AdminAdsSectionProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [previewAd, setPreviewAd] = useState<AdvertisementRecord | null>(null);
  const [form, setForm] = useState<AdFormState>(EMPTY_AD_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const mutationsDisabled = !databaseConfigured || isOffline || busy;

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_AD_FORM);
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (ad: AdvertisementRecord) => {
    setEditingId(ad.id);
    setForm(adToForm(ad));
    setFormError(null);
    setConfirmDeleteId(null);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setForm(EMPTY_AD_FORM);
    setFormError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const parsed = adInputSchema.safeParse({
      title: form.title,
      format: form.format,
      status: form.status,
      contentText: form.contentText,
      imageUrl: form.imageUrl,
      clickUrl: form.clickUrl,
      placement: form.placement,
      scrollSpeed: Number(form.scrollSpeed) || 60,
      dismissible: form.dismissible,
      displayFrequency: form.displayFrequency,
      displayDurationSec: Number(form.displayDurationSec) || 10,
      priority: Number(form.priority) || 50,
      startsAt: form.startsAt,
      endsAt: form.endsAt,
      enabled: form.enabled,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Please review advertisement settings.");
      return;
    }

    setBusy(true);
    try {
      if (editingId) {
        await updateAdminAd(editingId, parsed.data);
        toast.success(`Updated campaign "${parsed.data.title}".`);
      } else {
        await createAdminAd(parsed.data);
        toast.success(`Created campaign "${parsed.data.title}" (public display remains off).`);
      }
      closeForm();
      await onRefresh();
    } catch (error) {
      const msg =
        error instanceof AdminClientError ? error.message : "Could not save campaign right now.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string, title: string) => {
    if (mutationsDisabled) return;
    setBusy(true);
    try {
      await deleteAdminAd(id);
      setConfirmDeleteId(null);
      if (previewAd?.id === id) setPreviewAd(null);
      toast.success(`Deleted campaign "${title}".`);
      await onRefresh();
    } catch (error) {
      toast.error(error instanceof AdminClientError ? error.message : "Could not delete campaign.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">
            Future Advertisement Manager
          </h2>
          <p className="text-xs text-muted-foreground">
            Prepare scrolling, floating, and banner campaigns for future activation. All public
            advertisement rendering is currently turned off.
          </p>
        </div>
        <Button type="button" onClick={openCreate} disabled={mutationsDisabled}>
          <Plus className="size-4" aria-hidden="true" />
          Create Campaign
        </Button>
      </div>

      <div
        role="status"
        data-testid="ads-public-disabled-notice"
        className="flex items-start gap-2.5 rounded-xl border border-go/40 bg-go/10 px-4 py-3 text-xs text-foreground"
      >
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-go" aria-hidden="true" />
        <p className="leading-relaxed">
          <strong className="text-white">Public ads are strictly disabled.</strong> No ad networks,
          third-party scripts, tracking pixels, or empty ad containers are rendered on the public
          website. Campaigns can only be previewed here inside the Admin Control Center.
        </p>
      </div>

      {previewAd ? (
        <div
          data-testid="admin-ad-preview-box"
          className="rounded-xl border border-primary/50 bg-black p-4"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="font-mono text-[11px] font-semibold tracking-wider text-primary uppercase">
              Admin-only preview · {previewAd.format} · {previewAd.placement}
            </p>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-7"
              aria-label="Close ad preview"
              onClick={() => setPreviewAd(null)}
            >
              <X className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
          {previewAd.format === "scrolling" ? (
            <div className="overflow-hidden rounded-md border border-border bg-card px-4 py-2 font-mono text-xs text-amber-200">
              <span className="mr-3 font-semibold text-primary">PROMO</span>
              {previewAd.contentText || previewAd.title}
            </div>
          ) : previewAd.format === "floating" ? (
            <div className="max-w-sm rounded-lg border border-primary/40 bg-card p-3.5 text-xs">
              <p className="font-semibold text-white">{previewAd.title}</p>
              {previewAd.contentText ? (
                <p className="mt-1 text-muted-foreground">{previewAd.contentText}</p>
              ) : null}
              <p className="mt-2 font-mono text-[10px] text-muted-foreground">
                Frequency: {previewAd.displayFrequency.replace(/_/g, " ")} · Duration:{" "}
                {previewAd.displayDurationSec}s
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-xs">
              <div>
                <p className="font-semibold text-white">{previewAd.title}</p>
                {previewAd.contentText ? (
                  <p className="mt-0.5 text-muted-foreground">{previewAd.contentText}</p>
                ) : null}
              </div>
              {previewAd.imageUrl ? (
                <span className="font-mono text-[10px] text-muted-foreground">
                  Image configured (https/http)
                </span>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      {formOpen ? (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4 rounded-xl border border-primary/50 bg-card p-5"
          noValidate
        >
          <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
            <h3 className="font-display text-base font-semibold text-white">
              {editingId ? "Edit Ad Campaign" : "New Ad Campaign"}
            </h3>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={closeForm}
              aria-label="Close form"
            >
              <X className="size-4" aria-hidden="true" />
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

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ad-title">Campaign title</Label>
              <Input
                id="ad-title"
                value={form.title}
                onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                disabled={busy}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ad-format">Format</Label>
              <select
                id="ad-format"
                value={form.format}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    format:
                      e.target.value === "scrolling" || e.target.value === "floating"
                        ? e.target.value
                        : "banner",
                  }))
                }
                disabled={busy}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                <option value="banner">Banner Advertisement</option>
                <option value="scrolling">Scrolling Text Advertisement</option>
                <option value="floating">Floating / Popup Advertisement</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ad-status">Status</Label>
              <select
                id="ad-status"
                value={form.status}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    status:
                      e.target.value === "scheduled" ||
                      e.target.value === "active" ||
                      e.target.value === "inactive"
                        ? e.target.value
                        : "draft",
                  }))
                }
                disabled={busy}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                <option value="draft">Draft</option>
                <option value="scheduled">Scheduled</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ad-placement">Placement</Label>
              <select
                id="ad-placement"
                value={form.placement}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    placement: e.target.value as AdPlacement,
                  }))
                }
                disabled={busy}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                <option value="top">Top</option>
                <option value="bottom">Bottom</option>
                <option value="bottom-right">Bottom Right</option>
                <option value="bottom-left">Bottom Left</option>
                <option value="inline">Inline</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ad-priority">Priority (1–100)</Label>
              <Input
                id="ad-priority"
                type="number"
                min={1}
                max={100}
                value={form.priority}
                onChange={(e) => setForm((prev) => ({ ...prev, priority: e.target.value }))}
                disabled={busy}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
              <Label htmlFor="ad-content">Advertisement text</Label>
              <Input
                id="ad-content"
                placeholder="Short promotional copy for future display"
                value={form.contentText}
                onChange={(e) => setForm((prev) => ({ ...prev, contentText: e.target.value }))}
                disabled={busy}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ad-image-url">Image URL (optional https://)</Label>
              <Input
                id="ad-image-url"
                placeholder="https://..."
                value={form.imageUrl}
                onChange={(e) => setForm((prev) => ({ ...prev, imageUrl: e.target.value }))}
                disabled={busy}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ad-click-url">Destination link (optional https://)</Label>
              <Input
                id="ad-click-url"
                placeholder="https://..."
                value={form.clickUrl}
                onChange={(e) => setForm((prev) => ({ ...prev, clickUrl: e.target.value }))}
                disabled={busy}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ad-frequency">Display frequency</Label>
              <select
                id="ad-frequency"
                value={form.displayFrequency}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    displayFrequency: e.target.value as AdFormState["displayFrequency"],
                  }))
                }
                disabled={busy}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                <option value="once_per_session">Once per session</option>
                <option value="daily">Daily</option>
                <option value="always">Always</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ad-scroll-speed">Scroll speed (px/s)</Label>
              <Input
                id="ad-scroll-speed"
                type="number"
                min={10}
                max={200}
                value={form.scrollSpeed}
                onChange={(e) => setForm((prev) => ({ ...prev, scrollSpeed: e.target.value }))}
                disabled={busy}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ad-duration">Display duration (sec)</Label>
              <Input
                id="ad-duration"
                type="number"
                min={3}
                max={120}
                value={form.displayDurationSec}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, displayDurationSec: e.target.value }))
                }
                disabled={busy}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ad-starts-at">Start date/time (optional)</Label>
              <Input
                id="ad-starts-at"
                type="datetime-local"
                value={form.startsAt}
                onChange={(e) => setForm((prev) => ({ ...prev, startsAt: e.target.value }))}
                disabled={busy}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ad-ends-at">End date/time (optional)</Label>
              <Input
                id="ad-ends-at"
                type="datetime-local"
                value={form.endsAt}
                onChange={(e) => setForm((prev) => ({ ...prev, endsAt: e.target.value }))}
                disabled={busy}
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-black/40 px-3 py-2">
              <Label htmlFor="ad-dismissible" className="text-xs">
                Allow user dismiss
              </Label>
              <Switch
                id="ad-dismissible"
                checked={form.dismissible}
                onCheckedChange={(val) => setForm((prev) => ({ ...prev, dismissible: val }))}
                disabled={busy}
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-black/40 px-3 py-2">
              <Label htmlFor="ad-enabled" className="text-xs">
                Campaign flag (still hidden publicly)
              </Label>
              <Switch
                id="ad-enabled"
                checked={form.enabled}
                onCheckedChange={(val) => setForm((prev) => ({ ...prev, enabled: val }))}
                disabled={busy}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={mutationsDisabled}>
              <Check className="size-4" aria-hidden="true" />
              {busy ? "Saving..." : editingId ? "Save Campaign" : "Create Campaign"}
            </Button>
            <Button type="button" variant="outline" onClick={closeForm} disabled={busy}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {advertisements.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          {!databaseConfigured
            ? "Connect DATABASE_URL to store future ad campaigns."
            : "No advertisement campaigns created yet."}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {advertisements.map((ad) => (
            <article key={ad.id} className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-[10px] font-semibold tracking-wider text-primary uppercase">
                    {ad.format} · {ad.status} · Priority {ad.priority}
                  </p>
                  <h3 className="mt-1 truncate font-display text-base font-semibold text-white">
                    {ad.title}
                  </h3>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Preview campaign ${ad.title}`}
                    onClick={() => setPreviewAd(ad)}
                  >
                    <Eye className="size-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Edit campaign ${ad.title}`}
                    disabled={mutationsDisabled}
                    onClick={() => openEdit(ad)}
                  >
                    <Pencil className="size-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="text-destructive"
                    aria-label={`Delete campaign ${ad.title}`}
                    disabled={mutationsDisabled}
                    onClick={() => setConfirmDeleteId((curr) => (curr === ad.id ? null : ad.id))}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
              {ad.contentText ? (
                <p className="mt-2 text-xs text-muted-foreground">{ad.contentText}</p>
              ) : null}
              <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                Placement: {ad.placement} · Public display: disabled
              </p>
              {confirmDeleteId === ad.id ? (
                <div
                  role="alertdialog"
                  className="mt-3 rounded-lg border border-destructive/60 bg-destructive/10 p-3 text-xs"
                >
                  <p className="font-medium text-white">Delete campaign "{ad.title}"?</p>
                  <div className="mt-2 flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={mutationsDisabled}
                      onClick={() => void handleDelete(ad.id, ad.title)}
                    >
                      Confirm Delete
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
