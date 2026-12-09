import { createFileRoute } from "@tanstack/react-router";

import { PageHeader, Panel } from "@/components/railkural/ui-bits";
import { pageHead } from "@/lib/railkural/head";

export const Route = createFileRoute("/about")({
  head: () => pageHead("About", "RailKural is an independent simulator for Indian railway-style station announcements."),
  component: AboutPage,
});

const PHASES = [
  { name: "Phase 1 · Now", text: "Enter train details, pick an announcement type and preview the script in Tamil, English and Hindi." },
  { name: "Phase 2 · Voice", text: "Real voice generation with male and female voices, playback and MP3 download." },
  { name: "Later", text: "Accounts with saved history and templates, and offline use as an installable app." },
];

function AboutPage() {
  return (
    <>
      <PageHeader eyebrow="About" title="The Voice of Every Station">
        RailKural is an independent railway announcement simulator for enthusiasts, students and creators who love the
        sound of an Indian railway station.
      </PageHeader>
      <div className="grid max-w-4xl gap-4 md:grid-cols-3">
        {PHASES.map((phase) => (
          <Panel key={phase.name} title={phase.name}>
            <p className="text-sm leading-relaxed text-muted-foreground">{phase.text}</p>
          </Panel>
        ))}
      </div>
    </>
  );
}
