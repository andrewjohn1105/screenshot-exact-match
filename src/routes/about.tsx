import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, ExternalLink, Instagram, Mail } from "lucide-react";

import { Logo } from "@/components/railkural/Logo";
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
    text: "Play station announcements with chime, PA ambience, and downloadable WAV or TXT exports.",
  },
  {
    name: "3D Scene, Queue & Offline",
    text: "Synchronize a 3D station simulation, schedule announcement queues, save custom trains and templates locally, and install as an offline PWA.",
  },
];

export function AboutPage() {
  return (
    <>
      <div className="mb-4 max-w-sm">
        <Logo className="h-24 w-auto sm:h-28 md:h-32" />
      </div>
      <PageHeader eyebrow="About" title="The Voice of Every Station">
        RailKural is an independent railway announcement simulator for enthusiasts, students and
        creators who love the sound of an Indian railway station.
      </PageHeader>
      <div className="grid max-w-5xl gap-4 md:grid-cols-3">
        {HIGHLIGHTS.map((item) => (
          <Panel key={item.name} title={item.name}>
            <p className="text-sm leading-relaxed text-muted-foreground">{item.text}</p>
          </Panel>
        ))}
      </div>

      <section aria-label="Creator & Credits" className="mt-6 max-w-5xl">
        <Panel
          title="Creator & Credits"
          aside={
            <span className="font-mono text-[11px] font-medium tracking-wider text-primary uppercase">
              RailKural
            </span>
          }
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="min-w-0 rounded-md border border-border bg-secondary p-4">
              <p className="font-mono text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                Creator &amp; Admin
              </p>
              <p className="mt-1.5 font-display text-base font-semibold text-foreground">Andrew</p>
            </div>
            <div className="min-w-0 rounded-md border border-border bg-secondary p-4">
              <p className="font-mono text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                Instagram
              </p>
              <p className="mt-1.5">
                <a
                  href="https://www.instagram.com/drizzlingwind/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-sm font-display text-base font-semibold text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                >
                  <span>@drizzlingwind</span>
                  <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                </a>
              </p>
            </div>
            <div className="min-w-0 rounded-md border border-border bg-secondary p-4">
              <p className="font-mono text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                Origin
              </p>
              <p className="mt-1.5 font-display text-base font-semibold text-foreground">
                Made in Tamil Nadu, India
              </p>
            </div>
            <div className="min-w-0 rounded-md border border-border bg-secondary p-4">
              <p className="font-mono text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                Official Tagline
              </p>
              <p className="mt-1.5 text-sm font-medium leading-snug text-foreground">
                Made by a RailFan, made for a Rail Fan
              </p>
            </div>
          </div>
        </Panel>
      </section>

      <section aria-label="Contact Us" className="mt-6 max-w-5xl">
        <Panel
          title="Contact Us"
          aside={
            <Link
              to="/contact"
              className="inline-flex shrink-0 items-center gap-1 rounded-sm font-mono text-[11px] font-medium tracking-wider text-primary uppercase underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <span>Contact Page</span>
              <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
            </Link>
          }
        >
          <p className="text-sm leading-relaxed text-muted-foreground">
            Have feedback, suggestions, bug reports, or feature requests? Reach out to the official
            RailKural team below.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="min-w-0 rounded-md border border-border bg-secondary p-4">
              <p className="font-mono text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                Official Email
              </p>
              <a
                href="mailto:railkural2027@gmail.com"
                className="mt-1.5 inline-flex max-w-full items-center gap-1.5 rounded-sm font-display text-base font-semibold break-all text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                <Mail className="size-4 shrink-0" aria-hidden="true" />
                <span>railkural2027@gmail.com</span>
              </a>
            </div>
            <div className="min-w-0 rounded-md border border-border bg-secondary p-4">
              <p className="font-mono text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                Official Instagram
              </p>
              <a
                href="https://www.instagram.com/railkural/"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1.5 inline-flex items-center gap-1.5 rounded-sm font-display text-base font-semibold text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                <Instagram className="size-4 shrink-0" aria-hidden="true" />
                <span>@railkural</span>
                <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
              </a>
            </div>
          </div>
          <div className="mt-4">
            <Link
              to="/contact"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-primary/50 bg-background px-3 py-1.5 text-sm font-medium text-primary transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <span>Visit Contact Us</span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </Link>
          </div>
        </Panel>
      </section>
    </>
  );
}
