import { createFileRoute } from "@tanstack/react-router";

import { PageHeader, Panel } from "@/components/railkural/ui-bits";
import { pageHead } from "@/lib/railkural/head";

export const Route = createFileRoute("/disclaimer")({
  head: () =>
    pageHead(
      "Disclaimer",
      "RailKural is not an official Indian Railways application and shows no live train data.",
    ),
  component: DisclaimerPage,
});

const POINTS = [
  "RailKural is an independent project. It is not affiliated with, endorsed by or operated by Indian Railways or any government body.",
  "Train names, routes, timings, platforms and coach orders shown here are demonstration data. They are not live and may not match real services.",
  "Do not use RailKural to plan travel. Check official railway sources for real train information.",
  "Simulated station announcements use server-side Sarvam Bulbul v3 (Simran default female) and Bulbul V4 Flash synthesis with Web Audio station PA processing and a browser SpeechSynthesis fallback.",
];

function DisclaimerPage() {
  return (
    <>
      <PageHeader eyebrow="Disclaimer" title="Please read" />
      <Panel className="max-w-3xl">
        <ul className="grid gap-3 text-sm leading-relaxed">
          {POINTS.map((point) => (
            <li key={point} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
              <span className="mt-2 size-1.5 rounded-full bg-primary" />
              {point}
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
