import { createFileRoute } from "@tanstack/react-router";

import { PageHeader, Panel } from "@/components/railkural/ui-bits";
import { pageHead } from "@/lib/railkural/head";

export const Route = createFileRoute("/about")({
  head: () =>
    pageHead(
      "About",
      "RailKural is an independent simulator for Indian railway-style station announcements.",
    ),
  component: AboutPage,
});

const HIGHLIGHTS = [
  {
    name: "Multilingual Scripts",
    text: "Enter train details, choose an announcement type, and generate scripts in Tamil, Hindi, and English.",
  },
  {
    name: "Station PA Audio & Export",
    text: "Play female and male announcements with station chime, PA ambience, and downloadable WAV or TXT exports.",
  },
  {
    name: "3D Scene, Queue & Offline",
    text: "Synchronize a 3D station simulation, schedule announcement queues, save custom trains and templates locally, and install as an offline PWA.",
  },
];

export function AboutPage() {
  return (
    <>
      <PageHeader eyebrow="About" title="The Voice of Every Station">
        RailKural is an independent railway announcement simulator for enthusiasts, students and
        creators who love the sound of an Indian railway station.
      </PageHeader>
      <div className="grid max-w-4xl gap-4 md:grid-cols-3">
        {HIGHLIGHTS.map((item) => (
          <Panel key={item.name} title={item.name}>
            <p className="text-sm leading-relaxed text-muted-foreground">{item.text}</p>
          </Panel>
        ))}
      </div>
    </>
  );
}
