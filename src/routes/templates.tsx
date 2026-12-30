import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { CopyPlus, Link2, ListPlus, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { DemoTag, PageHeader, Panel } from "@/components/railkural/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  ANNOUNCEMENT_TYPES,
  LANGUAGES,
  SCRIPT_TEMPLATES,
  typeInfo,
  validateForm,
} from "@/lib/railkural/announcements";
import { pageHead } from "@/lib/railkural/head";
import { PLATFORM_NUMBERS } from "@/lib/railkural/sample-data";
import { buildSharePresetUrl } from "@/lib/railkural/share";
import { useRailKural } from "@/lib/railkural/store";
import type { AnnouncementForm, Language, SavedTemplate } from "@/lib/railkural/types";

export const Route = createFileRoute("/templates")({
  head: () =>
    pageHead(
      "Saved Templates",
      "Saved announcement set-ups and the sample Tamil, English and Hindi script templates.",
    ),
  component: TemplatesPage,
});

interface TemplateDraft {
  name: string;
  category: string;
  tagsText: string;
  form: AnnouncementForm;
}

function makeDraftFromTemplate(template: SavedTemplate): TemplateDraft {
  return {
    name: template.name,
    category: template.category ?? "",
    tagsText: (template.tags ?? []).join(", "),
    form: {
      ...template.form,
      languages: [...template.form.languages],
    },
  };
}

function parseTagsText(text: string): string[] {
  return Array.from(
    new Set(
      text
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
}

export function TemplatesPage() {
  const {
    form: consoleForm,
    templates,
    replaceForm,
    saveTemplate,
    updateTemplate,
    duplicateTemplate,
    deleteTemplate,
    generateAndPlay,
    enqueueForm,
  } = useRailKural();
  const navigate = useNavigate();

  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<TemplateDraft | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [creatingFromConsole, setCreatingFromConsole] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [newTags, setNewTags] = useState("");
  const [newCustomAdText, setNewCustomAdText] = useState(consoleForm.customAdText ?? "");
  const [newPlayAd, setNewPlayAd] = useState(consoleForm.playAd);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const template of templates) {
      if (template.category?.trim()) set.add(template.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [templates]);

  const filteredTemplates = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return templates.filter((template) => {
      if (selectedCategory !== "all") {
        if (selectedCategory === "uncategorised") {
          if (template.category?.trim()) return false;
        } else if (template.category?.trim() !== selectedCategory) {
          return false;
        }
      }
      if (!query) return true;
      const haystack = [
        template.name,
        template.category ?? "",
        ...(template.tags ?? []),
        template.form.trainNumber,
        template.form.trainName,
        template.form.station,
        template.form.destination,
        template.form.customAdText ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [templates, selectedCategory, searchQuery]);

  const startEdit = (template: SavedTemplate) => {
    if (template.demo) return;
    setConfirmDeleteId(null);
    setEditError(null);
    setEditingId(template.id);
    setDraft(makeDraftFromTemplate(template));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraft(null);
    setEditError(null);
  };

  const updateDraftForm = (patch: Partial<AnnouncementForm>) => {
    setDraft((prev) => (prev ? { ...prev, form: { ...prev.form, ...patch } } : prev));
  };

  const toggleDraftLanguage = (lang: Language) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const exists = prev.form.languages.includes(lang);
      const next = exists
        ? prev.form.languages.filter((item) => item !== lang)
        : [...prev.form.languages, lang];
      if (next.length === 0) return prev;
      return { ...prev, form: { ...prev.form, languages: next } };
    });
  };

  const saveEdit = () => {
    if (!editingId || !draft) return;
    const result = updateTemplate(editingId, {
      name: draft.name,
      category: draft.category,
      tags: parseTagsText(draft.tagsText),
      form: draft.form,
    });
    if (!result.ok) {
      setEditError(result.error ?? "Could not update template.");
      return;
    }
    toast.success(`Updated template "${draft.name.trim()}".`);
    cancelEdit();
  };

  const handleDuplicate = (template: SavedTemplate) => {
    const copy = duplicateTemplate(template.id);
    if (!copy) {
      toast.error("Could not duplicate template.");
      return;
    }
    toast.success(`Duplicated as "${copy.name}".`);
    if (selectedCategory !== "all" && (copy.category ?? "") !== selectedCategory) {
      setSelectedCategory("all");
    }
  };

  const handleDelete = (template: SavedTemplate) => {
    if (template.demo) return;
    if (deleteTemplate(template.id)) {
      toast.success(`Deleted template "${template.name}".`);
    }
    setConfirmDeleteId(null);
    if (editingId === template.id) cancelEdit();
  };

  const handleGenerateAndPlay = (template: SavedTemplate) => {
    const errors = validateForm(template.form);
    if (Object.keys(errors).length > 0) {
      replaceForm(template.form);
      toast.error("Complete the required train details in this template before playing.");
      void navigate({ to: "/" });
      return;
    }
    if (generateAndPlay(template.form, { forceRestart: true })) {
      toast.success(`Playing "${template.name}".`);
      void navigate({ to: "/" });
    }
  };

  const handleCopyShareLink = async (template: SavedTemplate) => {
    const errors = validateForm(template.form);
    const firstError = Object.values(errors).find(Boolean);
    if (firstError) {
      toast.error(`Complete template details before sharing: ${firstError}`);
      return;
    }
    try {
      const origin =
        typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
      const url = buildSharePresetUrl(template.form, origin);
      await navigator.clipboard.writeText(url);
      toast.success(`Copied share link for "${template.name}".`);
    } catch (error) {
      const message =
        error instanceof Error && error.message.includes("too long")
          ? error.message
          : "Copying is blocked in this browser.";
      toast.error(message);
    }
  };

  const handleCreateFromConsole = () => {
    const clean = newName.trim();
    if (clean.length < 2) {
      toast.error("Give the template a name with at least 2 characters.");
      return;
    }
    const saved = saveTemplate(clean, {
      ...(newCategory.trim() ? { category: newCategory.trim() } : {}),
      ...(parseTagsText(newTags).length > 0 ? { tags: parseTagsText(newTags) } : {}),
      form: {
        ...consoleForm,
        playAd: newPlayAd,
        ...(newCustomAdText.trim()
          ? { customAdText: newCustomAdText.trim() }
          : { customAdText: "" }),
      },
    });
    if (!saved) {
      toast.error("Could not save template.");
      return;
    }
    setNewName("");
    setNewCategory("");
    setNewTags("");
    setCreatingFromConsole(false);
    setSelectedCategory("all");
    toast.success(`Saved template "${saved.name}".`);
  };

  return (
    <>
      <PageHeader eyebrow="Saved Templates" title="Templates">
        Organise, edit, duplicate, and play saved announcement set-ups with categories, tags, and
        custom sponsor wording, or inspect the built-in script templates.
      </PageHeader>

      <div className="mb-5 grid gap-3 rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Filter templates by category"
          >
            <Button
              type="button"
              size="sm"
              variant={selectedCategory === "all" ? "default" : "outline"}
              onClick={() => setSelectedCategory("all")}
            >
              All ({templates.length})
            </Button>
            {categories.map((cat) => (
              <Button
                key={cat}
                type="button"
                size="sm"
                variant={selectedCategory === cat ? "default" : "outline"}
                onClick={() => setSelectedCategory(cat)}
              >
                {cat}
              </Button>
            ))}
            {templates.some((item) => !item.category?.trim()) ? (
              <Button
                type="button"
                size="sm"
                variant={selectedCategory === "uncategorised" ? "default" : "outline"}
                onClick={() => setSelectedCategory("uncategorised")}
              >
                Uncategorised
              </Button>
            ) : null}
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Input
              aria-label="Search templates"
              placeholder="Search name, train, tag..."
              className="w-full min-w-0 sm:w-56"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setCreatingFromConsole((prev) => !prev)}
            >
              <Plus className="size-4" aria-hidden="true" />
              {creatingFromConsole ? "Close" : "New from console"}
            </Button>
          </div>
        </div>

        {creatingFromConsole ? (
          <div
            className="grid gap-3 border-t border-border pt-3"
            data-testid="create-template-panel"
          >
            <p className="text-xs text-muted-foreground">
              Creates an editable user template from the current console train (
              {consoleForm.trainNumber} {consoleForm.trainName}).
            </p>
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="grid gap-1">
                <label
                  htmlFor="new-tpl-name"
                  className="text-[11px] font-medium text-muted-foreground"
                >
                  Template name
                </label>
                <Input
                  id="new-tpl-name"
                  aria-label="New template name"
                  placeholder="Required"
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                />
              </div>
              <div className="grid gap-1">
                <label
                  htmlFor="new-tpl-cat"
                  className="text-[11px] font-medium text-muted-foreground"
                >
                  Category (optional)
                </label>
                <Input
                  id="new-tpl-cat"
                  aria-label="New template category"
                  placeholder="e.g. Peak Hour"
                  maxLength={40}
                  value={newCategory}
                  onChange={(event) => setNewCategory(event.target.value)}
                />
              </div>
              <div className="grid gap-1">
                <label
                  htmlFor="new-tpl-tags"
                  className="text-[11px] font-medium text-muted-foreground"
                >
                  Tags (optional)
                </label>
                <Input
                  id="new-tpl-tags"
                  aria-label="New template tags"
                  placeholder="Comma-separated"
                  value={newTags}
                  onChange={(event) => setNewTags(event.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center">
              <label
                htmlFor="new-tpl-play-ad"
                className="inline-flex items-center gap-2 text-xs font-medium"
              >
                <Switch id="new-tpl-play-ad" checked={newPlayAd} onCheckedChange={setNewPlayAd} />
                Include advertisement
              </label>
              <Input
                aria-label="New template custom advertisement"
                placeholder="Custom advertisement text (optional)"
                maxLength={300}
                disabled={!newPlayAd}
                value={newCustomAdText}
                onChange={(event) => setNewCustomAdText(event.target.value)}
              />
              <Button type="button" size="sm" onClick={handleCreateFromConsole}>
                Save template
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {filteredTemplates.length === 0 ? (
        <Panel>
          <p className="text-sm text-muted-foreground">
            No templates match the current filter. Clear the search or choose All.
          </p>
        </Panel>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredTemplates.map((template) => {
            const isEditing = editingId === template.id && draft !== null && !template.demo;
            const isConfirmingDelete = confirmDeleteId === template.id && !template.demo;

            return (
              <Panel key={template.id}>
                <div data-testid={`template-card-${template.id}`}>
                  {isEditing && draft ? (
                    <div className="grid gap-3" data-testid={`template-editor-${template.id}`}>
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="font-display text-base font-semibold">Edit template</h2>
                        <span className="text-xs text-muted-foreground">User template</span>
                      </div>

                      {editError ? (
                        <p role="alert" className="text-xs font-medium text-stop">
                          {editError}
                        </p>
                      ) : null}

                      <div className="grid gap-2">
                        <div className="grid gap-1">
                          <label
                            htmlFor={`edit-tpl-name-${template.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Template name
                          </label>
                          <Input
                            id={`edit-tpl-name-${template.id}`}
                            aria-label="Edit template name"
                            placeholder="Template name"
                            value={draft.name}
                            onChange={(event) =>
                              setDraft((prev) =>
                                prev ? { ...prev, name: event.target.value } : prev,
                              )
                            }
                          />
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div className="grid gap-1">
                            <label
                              htmlFor={`edit-tpl-cat-${template.id}`}
                              className="text-[11px] font-medium text-muted-foreground"
                            >
                              Category
                            </label>
                            <Input
                              id={`edit-tpl-cat-${template.id}`}
                              aria-label="Edit template category"
                              placeholder="Category"
                              maxLength={40}
                              value={draft.category}
                              onChange={(event) =>
                                setDraft((prev) =>
                                  prev ? { ...prev, category: event.target.value } : prev,
                                )
                              }
                            />
                          </div>
                          <div className="grid gap-1">
                            <label
                              htmlFor={`edit-tpl-tags-${template.id}`}
                              className="text-[11px] font-medium text-muted-foreground"
                            >
                              Tags
                            </label>
                            <Input
                              id={`edit-tpl-tags-${template.id}`}
                              aria-label="Edit template tags"
                              placeholder="Comma-separated"
                              value={draft.tagsText}
                              onChange={(event) =>
                                setDraft((prev) =>
                                  prev ? { ...prev, tagsText: event.target.value } : prev,
                                )
                              }
                            />
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2">
                        <div className="grid gap-1">
                          <label
                            htmlFor={`edit-tpl-num-${template.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Train no.
                          </label>
                          <Input
                            id={`edit-tpl-num-${template.id}`}
                            aria-label="Edit template train number"
                            inputMode="numeric"
                            className="font-mono"
                            maxLength={6}
                            value={draft.form.trainNumber}
                            onChange={(event) =>
                              updateDraftForm({
                                trainNumber: event.target.value.replace(/\D/g, "").slice(0, 6),
                              })
                            }
                          />
                        </div>
                        <div className="grid gap-1">
                          <label
                            htmlFor={`edit-tpl-tname-${template.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Train name
                          </label>
                          <Input
                            id={`edit-tpl-tname-${template.id}`}
                            aria-label="Edit template train name"
                            value={draft.form.trainName}
                            onChange={(event) => updateDraftForm({ trainName: event.target.value })}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="grid gap-1">
                          <label
                            htmlFor={`edit-tpl-type-${template.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Type
                          </label>
                          <select
                            id={`edit-tpl-type-${template.id}`}
                            aria-label="Edit template announcement type"
                            className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                            value={draft.form.type}
                            onChange={(event) => {
                              const nextType = event.target.value as AnnouncementForm["type"];
                              updateDraftForm({
                                type: nextType,
                                platform:
                                  typeInfo(nextType).needsPlatform && draft.form.platform === null
                                    ? 1
                                    : draft.form.platform,
                              });
                            }}
                          >
                            {ANNOUNCEMENT_TYPES.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="grid gap-1">
                          <label
                            htmlFor={`edit-tpl-pf-${template.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Platform
                          </label>
                          <select
                            id={`edit-tpl-pf-${template.id}`}
                            aria-label="Edit template platform"
                            className="h-9 rounded-md border border-input bg-background px-2.5 font-mono text-sm"
                            value={draft.form.platform ?? ""}
                            onChange={(event) =>
                              updateDraftForm({
                                platform: event.target.value ? Number(event.target.value) : null,
                              })
                            }
                          >
                            {!typeInfo(draft.form.type).needsPlatform ||
                            draft.form.platform === null ? (
                              <option value="">-- (None)</option>
                            ) : null}
                            {PLATFORM_NUMBERS.map((pf) => (
                              <option key={pf} value={pf}>
                                Platform {pf}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {draft.form.type === "late" ? (
                        <div className="grid gap-1">
                          <label
                            htmlFor={`edit-tpl-delay-${template.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Delay (min)
                          </label>
                          <Input
                            id={`edit-tpl-delay-${template.id}`}
                            aria-label="Edit template delay minutes"
                            inputMode="numeric"
                            placeholder="Delay minutes"
                            className="font-mono"
                            value={draft.form.delayMinutes}
                            onChange={(event) =>
                              updateDraftForm({
                                delayMinutes: event.target.value.replace(/\D/g, ""),
                              })
                            }
                          />
                        </div>
                      ) : null}

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="grid gap-1">
                          <label
                            htmlFor={`edit-tpl-origin-${template.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Origin
                          </label>
                          <Input
                            id={`edit-tpl-origin-${template.id}`}
                            aria-label="Edit template origin"
                            placeholder="Origin station"
                            value={draft.form.station}
                            onChange={(event) => updateDraftForm({ station: event.target.value })}
                          />
                        </div>
                        <div className="grid gap-1">
                          <label
                            htmlFor={`edit-tpl-dest-${template.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Destination
                          </label>
                          <Input
                            id={`edit-tpl-dest-${template.id}`}
                            aria-label="Edit template destination"
                            placeholder="Destination"
                            value={draft.form.destination}
                            onChange={(event) =>
                              updateDraftForm({ destination: event.target.value })
                            }
                          />
                        </div>
                      </div>

                      <div className="grid gap-1">
                        <label
                          htmlFor={`edit-tpl-via-${template.id}`}
                          className="text-[11px] font-medium text-muted-foreground"
                        >
                          Intermediate stations (optional)
                        </label>
                        <Input
                          id={`edit-tpl-via-${template.id}`}
                          aria-label="Edit template intermediate stations"
                          placeholder="Comma-separated"
                          value={draft.form.via}
                          onChange={(event) => updateDraftForm({ via: event.target.value })}
                        />
                      </div>

                      <div
                        className="flex flex-wrap items-center gap-1.5"
                        role="group"
                        aria-label="Edit template languages"
                      >
                        {LANGUAGES.map((lang) => {
                          const active = draft.form.languages.includes(lang.id);
                          return (
                            <Button
                              key={lang.id}
                              type="button"
                              size="sm"
                              aria-pressed={active}
                              variant={active ? "default" : "outline"}
                              className="h-7 px-2 text-xs"
                              onClick={() => toggleDraftLanguage(lang.id)}
                            >
                              {lang.label}
                            </Button>
                          );
                        })}
                      </div>

                      <div className="grid gap-2 rounded-md border border-border bg-secondary p-2.5">
                        <label
                          htmlFor={`edit-tpl-play-ad-${template.id}`}
                          className="flex items-center justify-between gap-2 text-xs font-medium"
                        >
                          <span>Play advertisement first</span>
                          <Switch
                            id={`edit-tpl-play-ad-${template.id}`}
                            checked={draft.form.playAd}
                            onCheckedChange={(checked) => updateDraftForm({ playAd: checked })}
                          />
                        </label>
                        {draft.form.playAd ? (
                          <Input
                            aria-label="Edit custom advertisement text"
                            placeholder="Custom advertisement text (leave blank for demo ad)"
                            maxLength={300}
                            value={draft.form.customAdText ?? ""}
                            onChange={(event) =>
                              updateDraftForm({ customAdText: event.target.value })
                            }
                          />
                        ) : null}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <Button type="button" size="sm" onClick={saveEdit}>
                          Save changes
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={cancelEdit}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                        <div className="min-w-0">
                          <h2 className="truncate font-display text-lg font-semibold">
                            {template.name}
                          </h2>
                          {template.category ? (
                            <span className="mt-1 inline-block rounded border border-primary/50 bg-background px-1.5 py-0.5 text-[11px] font-medium text-primary">
                              {template.category}
                            </span>
                          ) : null}
                        </div>
                        {template.demo ? <DemoTag>Demo</DemoTag> : null}
                      </div>

                      <p className="mt-2 text-sm text-muted-foreground">
                        <span className="font-mono font-medium text-primary">
                          {template.form.trainNumber}
                        </span>{" "}
                        {template.form.trainName} · {typeInfo(template.form.type).label} · PF{" "}
                        {template.form.platform ?? "--"}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {template.form.station} → {template.form.destination}
                      </p>

                      {template.tags && template.tags.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {template.tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      ) : null}

                      {template.form.playAd ? (
                        <p className="mt-2 line-clamp-2 rounded border border-dashed px-2 py-1 text-[11px] text-muted-foreground">
                          Ad: {template.form.customAdText?.trim() || "Default demonstration ad"}
                        </p>
                      ) : null}

                      {template.demo ? (
                        <p className="mt-2 text-[11px] text-muted-foreground">
                          Built-in demo template — duplicate to create an editable copy.
                        </p>
                      ) : null}

                      <div className="mt-4 flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            replaceForm(template.form);
                            void navigate({ to: "/" });
                          }}
                        >
                          Load in console
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => handleGenerateAndPlay(template)}
                        >
                          <Play className="size-3.5" aria-hidden="true" />
                          Generate & Play
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-testid={`queue-template-${template.id}`}
                          onClick={() => {
                            const res = enqueueForm(template.form, {
                              sourceLabel: `Template: ${template.name}`,
                            });
                            if (!res.ok) {
                              toast.error(
                                res.error ?? "Complete template details before adding to queue.",
                              );
                              return;
                            }
                            toast.success(`Added "${template.name}" to queue.`);
                          }}
                        >
                          <ListPlus className="size-3.5" aria-hidden="true" />
                          Add to queue
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleDuplicate(template)}
                        >
                          <CopyPlus className="size-3.5" aria-hidden="true" />
                          Duplicate
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`Copy share link for ${template.name}`}
                          onClick={() => void handleCopyShareLink(template)}
                        >
                          <Link2 className="size-3.5" aria-hidden="true" />
                          Share link
                        </Button>
                        {template.demo ? null : (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => startEdit(template)}
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                              Edit
                            </Button>
                            {isConfirmingDelete ? (
                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="destructive"
                                  onClick={() => handleDelete(template)}
                                >
                                  Confirm delete
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setConfirmDeleteId(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setConfirmDeleteId(template.id)}
                              >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                                Delete
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </Panel>
            );
          })}
        </div>
      )}

      <h2 className="mt-10 mb-4 font-display text-2xl font-semibold">Sample script templates</h2>
      <div className="grid gap-4 xl:grid-cols-2">
        {ANNOUNCEMENT_TYPES.map((type) => (
          <Panel key={type.id} title={type.label}>
            <div className="grid gap-3">
              {LANGUAGES.map((lang) => (
                <div key={lang.id}>
                  <p className="text-xs font-semibold text-primary">{lang.label}</p>
                  <p lang={lang.id} className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    {SCRIPT_TEMPLATES[lang.id][type.id]}
                  </p>
                </div>
              ))}
            </div>
          </Panel>
        ))}
      </div>
    </>
  );
}
