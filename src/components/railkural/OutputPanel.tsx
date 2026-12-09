import { Copy, Download, Pause, Play, Square, Volume2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { typeInfo } from "@/lib/railkural/announcements";
import { useRailKural } from "@/lib/railkural/store";

import { Panel } from "./ui-bits";

const BARS = [30, 55, 80, 45, 65, 90, 50, 35, 70, 85, 40, 60, 75, 30, 55, 95, 45, 65, 35, 80, 50, 70, 40, 60];

export function OutputPanel() {
  const { generated, isStale, volume, setVolume } = useRailKural();

  const status = !generated
    ? { dot: "bg-steel", text: "Waiting for details", detail: "Fill in the controls and generate an announcement." }
    : isStale
      ? { dot: "bg-led", text: "Details changed", detail: "Generate again to refresh the script." }
      : { dot: "bg-go", text: "Script ready", detail: "Voice generation is pending — it arrives in Phase 2." };

  const copy = async () => {
    if (!generated) return;
    try {
      await navigator.clipboard.writeText(generated.script.fullText);
      toast.success("Script copied.");
    } catch {
      toast.error("Copying is blocked in this browser. Select the text to copy it.");
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-6">
      <Panel
        title="Announcement script preview"
        aside={
          <Button type="button" variant="outline" size="sm" disabled={!generated} onClick={copy}>
            <Copy aria-hidden="true" /> Copy
          </Button>
        }
      >
        {generated ? (
          <div className="grid gap-4" data-testid="script-preview">
            <p className="text-xs text-muted-foreground">
              {typeInfo(generated.form.type).label} · {generated.form.trainNumber} {generated.form.trainName} ·{" "}
              {generated.form.voice === "male" ? "Male" : "Female"} voice
            </p>
            {generated.script.sections.map((section) => (
              <div key={section.id} className="rounded-xl border bg-secondary/40 p-4">
                <p className="mb-2 font-display text-[11px] font-semibold tracking-[0.2em] text-primary uppercase">
                  {section.label}
                </p>
                <p lang={section.id === "ad" ? "en" : section.id} className="text-base leading-relaxed">
                  {section.text}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
            Your announcement script appears here once you press Generate Announcement.
          </p>
        )}
      </Panel>

      <Panel title="Audio player">
        <div
          role="status"
          className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-xl border bg-secondary/40 p-3"
        >
          <span className={`mt-1.5 size-2.5 rounded-full ${status.dot}`} />
          <div className="min-w-0">
            <p className="text-sm font-semibold">{status.text}</p>
            <p className="text-xs text-muted-foreground">{status.detail}</p>
          </div>
        </div>

        <div className="mt-4 flex h-14 items-center gap-1 rounded-xl bg-led-bg px-3" aria-hidden="true">
          {BARS.map((height, index) => (
            <span key={index} className="flex-1 rounded-full bg-steel/40" style={{ height: `${height}%` }} />
          ))}
        </div>
        <div className="mt-2 flex justify-between font-mono text-xs text-muted-foreground">
          <span>0:00</span>
          <span>No audio yet</span>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button type="button" size="icon" disabled aria-label="Play">
            <Play aria-hidden="true" />
          </Button>
          <Button type="button" size="icon" variant="secondary" disabled aria-label="Pause">
            <Pause aria-hidden="true" />
          </Button>
          <Button type="button" size="icon" variant="secondary" disabled aria-label="Stop">
            <Square aria-hidden="true" />
          </Button>
          <div className="grid min-w-40 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 pl-2">
            <Volume2 className="size-4 text-muted-foreground" aria-hidden="true" />
            <Slider
              aria-label="Volume"
              value={[volume]}
              min={0}
              max={100}
              step={5}
              onValueChange={(value) => setVolume(value[0] ?? 0)}
            />
            <span className="w-9 text-right font-mono text-xs text-muted-foreground">{volume}%</span>
          </div>
        </div>

        <Button type="button" variant="outline" disabled className="mt-4 w-full">
          <Download aria-hidden="true" /> Download MP3 · coming in Phase 2
        </Button>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          No audio is produced yet. Playback and MP3 download switch on when real voice generation is added in Phase
          2; your volume setting is kept for then.
        </p>
      </Panel>
    </div>
  );
}
