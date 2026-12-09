import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { DemoTag, PageHeader, Panel } from "@/components/railkural/ui-bits";
import { Button } from "@/components/ui/button";
import { ANNOUNCEMENT_TYPES, LANGUAGES, SCRIPT_TEMPLATES, typeInfo } from "@/lib/railkural/announcements";
import { pageHead } from "@/lib/railkural/head";
import { useRailKural } from "@/lib/railkural/store";

export const Route = createFileRoute("/templates")({
  head: () => pageHead("Saved Templates", "Saved announcement set-ups and the sample Tamil, English and Hindi script templates."),
  component: TemplatesPage,
});

function TemplatesPage() {
  const { templates, replaceForm, deleteTemplate } = useRailKural();
  const navigate = useNavigate();
  return (
    <>
      <PageHeader eyebrow="Saved Templates" title="Templates">
        Reuse a saved set of details, or read the sample wording each announcement type is built from.
      </PageHeader>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {templates.map((template) => (
          <Panel key={template.id}>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
              <h2 className="truncate font-display text-lg font-semibold">{template.name}</h2>
              {template.demo ? <DemoTag>Demo</DemoTag> : null}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {template.form.trainNumber} {template.form.trainName} · {typeInfo(template.form.type).label}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() => {
                  replaceForm(template.form);
                  void navigate({ to: "/" });
                }}
              >
                Load in console
              </Button>
              {template.demo ? null : (
                <Button size="sm" variant="outline" onClick={() => deleteTemplate(template.id)}>
                  Delete
                </Button>
              )}
            </div>
          </Panel>
        ))}
      </div>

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
