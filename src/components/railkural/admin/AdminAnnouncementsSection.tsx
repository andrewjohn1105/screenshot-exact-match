import { Check, Eye, Pencil, Plus, Trash2, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  AdminClientError,
  createAdminAnnouncement,
  deleteAdminAnnouncement,
  updateAdminAnnouncement,
} from "@/lib/railkural/admin-client";
import {
  announcementInputSchema,
  toDateTimeLocalInputValue,
  type NoticeType,
  type WebsiteAnnouncementRecord,
} from "@/lib/railkural/admin-types";

interface AdminAnnouncementsSectionProps {
  announcements: WebsiteAnnouncementRecord[];
  databaseConfigured: boolean;
  isOffline: boolean;
  onRefresh: () => Promise<void>;
}

interface NoticeFormState {
  title: string;
  content: string;
  noticeType: NoticeType;
  startsAt: string;
  endsAt: string;
  published: boolean;
  dismissible: boolean;
}

const EMPTY_NOTICE: NoticeFormState = {
  title: "",
  content: "",
  noticeType: "service_update",
  startsAt: "",
  endsAt: "",
  published: false,
  dismissible: true,
};

function recordToForm(notice: WebsiteAnnouncementRecord): NoticeFormState {
  return {
    title: notice.title,
    content: notice.content,
    noticeType: notice.noticeType,
    startsAt: toDateTimeLocalInputValue(notice.startsAt),
    endsAt: toDateTimeLocalInputValue(notice.endsAt),
    published: notice.published,
    dismissible: notice.dismissible,
  };
}

export function AdminAnnouncementsSection({
  announcements,
  databaseConfigured,
  isOffline,
  onRefresh,
}: AdminAnnouncementsSectionProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [previewNotice, setPreviewNotice] = useState<WebsiteAnnouncementRecord | null>(null);
  const [form, setForm] = useState<NoticeFormState>(EMPTY_NOTICE);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const mutationsDisabled = !databaseConfigured || isOffline || busy;

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_NOTICE);
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (notice: WebsiteAnnouncementRecord) => {
    setEditingId(notice.id);
    setForm(recordToForm(notice));
    setFormError(null);
    setConfirmDeleteId(null);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setForm(EMPTY_NOTICE);
    setFormError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const parsed = announcementInputSchema.safeParse(form);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Please review announcement details.");
      return;
    }

    setBusy(true);
    try {
      if (editingId) {
        await updateAdminAnnouncement(editingId, parsed.data);
        toast.success(`Updated notice "${parsed.data.title}".`);
      } else {
        await createAdminAnnouncement(parsed.data);
        toast.success(`Created notice "${parsed.data.title}".`);
      }
      closeForm();
      await onRefresh();
    } catch (error) {
      const msg =
        error instanceof AdminClientError ? error.message : "Could not save announcement.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const togglePublish = async (notice: WebsiteAnnouncementRecord) => {
    if (mutationsDisabled) return;
    setBusy(true);
    try {
      await updateAdminAnnouncement(notice.id, { published: !notice.published });
      toast.success(notice.published ? "Moved notice to draft." : "Published notice publicly.");
      await onRefresh();
    } catch (error) {
      toast.error(error instanceof AdminClientError ? error.message : "Could not update notice.");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string, title: string) => {
    if (mutationsDisabled) return;
    setBusy(true);
    try {
      await deleteAdminAnnouncement(id);
      setConfirmDeleteId(null);
      if (previewNotice?.id === id) setPreviewNotice(null);
      toast.success(`Deleted notice "${title}".`);
      await onRefresh();
    } catch (error) {
      toast.error(error instanceof AdminClientError ? error.message : "Could not delete notice.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">Website Announcements</h2>
          <p className="text-xs text-muted-foreground">
            Publish maintenance banners, service updates, new features, or temporary notices shown
            on the public website.
          </p>
        </div>
        <Button type="button" onClick={openCreate} disabled={mutationsDisabled}>
          <Plus className="size-4" aria-hidden="true" />
          New Announcement
        </Button>
      </div>

      {previewNotice ? (
        <div
          data-testid="admin-announcement-preview"
          className="rounded-xl border border-primary/50 bg-black p-4"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="font-mono text-[10px] font-semibold tracking-wider text-primary uppercase">
              Public banner preview
            </p>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-7"
              aria-label="Close preview"
              onClick={() => setPreviewNotice(null)}
            >
              <X className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
          <div className="rounded-md border border-border bg-card px-3 py-2 text-xs">
            <p className="font-medium text-white">
              <span className="mr-2 font-mono text-[10px] font-semibold tracking-wider text-primary uppercase">
                {previewNotice.noticeType.replace("_", " ")}
              </span>
              {previewNotice.title}
            </p>
            <p className="mt-0.5 leading-relaxed text-muted-foreground">{previewNotice.content}</p>
          </div>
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
              {editingId ? "Edit Announcement" : "Create Announcement"}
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

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="notice-title">Title</Label>
              <Input
                id="notice-title"
                value={form.title}
                onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                disabled={busy}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="notice-type">Notice type</Label>
              <select
                id="notice-type"
                value={form.noticeType}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, noticeType: e.target.value as NoticeType }))
                }
                disabled={busy}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                <option value="service_update">Service Update</option>
                <option value="maintenance">Maintenance Notice</option>
                <option value="new_feature">New Feature Notice</option>
                <option value="important_alert">Important Alert</option>
                <option value="temporary">Temporary Notice</option>
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="notice-content">Content</Label>
              <textarea
                id="notice-content"
                rows={3}
                value={form.content}
                onChange={(e) => setForm((prev) => ({ ...prev, content: e.target.value }))}
                disabled={busy}
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="notice-start">Start date/time (optional)</Label>
              <Input
                id="notice-start"
                type="datetime-local"
                value={form.startsAt}
                onChange={(e) => setForm((prev) => ({ ...prev, startsAt: e.target.value }))}
                disabled={busy}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="notice-end">End date/time (optional)</Label>
              <Input
                id="notice-end"
                type="datetime-local"
                value={form.endsAt}
                onChange={(e) => setForm((prev) => ({ ...prev, endsAt: e.target.value }))}
                disabled={busy}
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-black/40 px-3 py-2">
              <Label htmlFor="notice-published" className="text-xs">
                Publish on public website
              </Label>
              <Switch
                id="notice-published"
                checked={form.published}
                onCheckedChange={(val) => setForm((prev) => ({ ...prev, published: val }))}
                disabled={busy}
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-black/40 px-3 py-2">
              <Label htmlFor="notice-dismissible" className="text-xs">
                Allow user dismiss
              </Label>
              <Switch
                id="notice-dismissible"
                checked={form.dismissible}
                onCheckedChange={(val) => setForm((prev) => ({ ...prev, dismissible: val }))}
                disabled={busy}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={mutationsDisabled}>
              <Check className="size-4" aria-hidden="true" />
              {busy ? "Saving..." : editingId ? "Save Changes" : "Create Notice"}
            </Button>
            <Button type="button" variant="outline" onClick={closeForm} disabled={busy}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {announcements.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          {!databaseConfigured
            ? "Connect DATABASE_URL to manage website announcements."
            : "No website announcements created yet."}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {announcements.map((notice) => (
            <article key={notice.id} className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-[10px] font-semibold tracking-wider uppercase">
                    <span className="text-primary">{notice.noticeType.replace("_", " ")}</span> ·{" "}
                    <span className={notice.published ? "text-go" : "text-muted-foreground"}>
                      {notice.published ? "published" : "draft"}
                    </span>
                  </p>
                  <h3 className="mt-1 truncate font-display text-base font-semibold text-white">
                    {notice.title}
                  </h3>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Preview notice ${notice.title}`}
                    onClick={() => setPreviewNotice(notice)}
                  >
                    <Eye className="size-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Edit notice ${notice.title}`}
                    disabled={mutationsDisabled}
                    onClick={() => openEdit(notice)}
                  >
                    <Pencil className="size-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="text-destructive"
                    aria-label={`Delete notice ${notice.title}`}
                    disabled={mutationsDisabled}
                    onClick={() =>
                      setConfirmDeleteId((curr) => (curr === notice.id ? null : notice.id))
                    }
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{notice.content}</p>
              {confirmDeleteId === notice.id ? (
                <div
                  role="alertdialog"
                  className="mt-3 rounded-lg border border-destructive/60 bg-destructive/10 p-3 text-xs"
                >
                  <p className="font-medium text-white">Delete announcement "{notice.title}"?</p>
                  <div className="mt-2 flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={mutationsDisabled}
                      onClick={() => void handleDelete(notice.id, notice.title)}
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
              <div className="mt-3 border-t border-border pt-3">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={mutationsDisabled}
                  onClick={() => void togglePublish(notice)}
                >
                  {notice.published ? "Unpublish" : "Publish"}
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
