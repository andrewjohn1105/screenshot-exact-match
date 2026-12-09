import { Copy, Pause, Play, Square, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { typeInfo } from "@/lib/railkural/announcements";
import { useRailKural } from "@/lib/railkural/store";
import { Panel } from "./ui-bits";

type PlaybackState = "idle" | "starting" | "playing" | "paused";
const languageTag = (id: string) => id === "ta" ? "ta-IN" : id === "hi" ? "hi-IN" : "en-IN";

function chooseVoice(voices: SpeechSynthesisVoice[], lang: string, preferred: "male" | "female") {
  const matches = voices.filter((voice) => voice.lang.toLowerCase().startsWith(lang.slice(0, 2)));
  const gender = preferred === "female"
    ? /female|woman|zira|samantha|susan|heera|lekha/i
    : /male|man|david|mark|ravi|rishi/i;
  return matches.find((voice) => gender.test(voice.name)) ?? matches[0] ?? voices.find((voice) => voice.default);
}

export function OutputPanel() {
  const { generated, isStale, volume, setVolume } = useRailKural();
  const [playback, setPlayback] = useState<PlaybackState>("idle");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [currentSection, setCurrentSection] = useState(-1);
  const queue = useRef<SpeechSynthesisUtterance[]>([]);
  const index = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const synthesis = window.speechSynthesis;
    const load = () => setVoices(synthesis.getVoices());
    load();
    synthesis.addEventListener("voiceschanged", load);
    return () => {
      synthesis.removeEventListener("voiceschanged", load);
      synthesis.cancel();
    };
  }, []);

  const stop = () => {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    queue.current = [];
    index.current = 0;
    setCurrentSection(-1);
    setPlayback("idle");
  };

  const speakNext = () => {
    const utterance = queue.current[index.current];
    if (!utterance) {
      setPlayback("idle");
      setCurrentSection(-1);
      return;
    }
    setCurrentSection(index.current);
    utterance.onstart = () => setPlayback("playing");
    utterance.onend = () => {
      index.current += 1;
      speakNext();
    };
    utterance.onerror = (event) => {
      if (event.error !== "canceled" && event.error !== "interrupted") {
        toast.error(`Speech playback failed (${event.error}). Try opening RailKural in a normal Chrome tab.`);
      }
      setPlayback("idle");
    };
    window.speechSynthesis.speak(utterance);
  };

  const play = () => {
    if (!generated || isStale) {
      toast.error("Generate a fresh announcement before playing it.");
      return;
    }
    if (typeof window === "undefined" || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
      toast.error("This preview environment does not provide browser speech. Open the app in Chrome to test speech playback.");
      return;
    }
    const synthesis = window.speechSynthesis;
    synthesis.cancel();
    const availableVoices = synthesis.getVoices();
    setVoices(availableVoices);
    queue.current = generated.script.sections.map((section) => {
      const utterance = new SpeechSynthesisUtterance(section.text);
      utterance.lang = languageTag(section.id);
      utterance.rate = 0.88;
      utterance.pitch = 1;
      utterance.volume = Math.max(0, Math.min(1, volume / 100));
      const voice = chooseVoice(availableVoices, utterance.lang, generated.form.voice);
      if (voice) utterance.voice = voice;
      return utterance;
    });
    if (queue.current.length === 0) {
      toast.error("No announcement language is selected. Select at least one language and generate again.");
      return;
    }
    index.current = 0;
    setPlayback("starting");
    speakNext();
  };

  const pause = () => {
    window.speechSynthesis.pause();
    setPlayback("paused");
  };
  const resume = () => {
    window.speechSynthesis.resume();
    setPlayback("playing");
  };

  const copy = async () => {
    if (!generated) return;
    try {
      await navigator.clipboard.writeText(generated.script.fullText);
      toast.success("Script copied.");
    } catch {
      toast.error("Copying is blocked in this browser. Select the text to copy it.");
    }
  };

  const active = generated?.script.sections[currentSection];
  const status = !generated
    ? { dot: "bg-steel", text: "Waiting for details", detail: "Generate an announcement to enable speech playback." }
    : isStale
      ? { dot: "bg-led", text: "Details changed", detail: "Generate again before playback." }
      : playback === "starting"
        ? { dot: "bg-led", text: "Starting audio", detail: "Waiting for the browser speech engine." }
        : playback === "playing"
          ? { dot: "bg-go", text: "Speaking announcement", detail: active ? `Now speaking: ${active.label}` : "Playing announcement sections." }
          : playback === "paused"
            ? { dot: "bg-led", text: "Playback paused", detail: "Resume to continue." }
            : { dot: "bg-go", text: "Ready to speak", detail: "Press Play to use voices installed on this device." };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-6">
      <Panel title="Announcement script preview" aside={
        <Button type="button" variant="outline" size="sm" disabled={!generated} onClick={copy}><Copy aria-hidden="true" /> Copy</Button>
      }>
        {generated ? (
          <div className="grid gap-4" data-testid="script-preview">
            <p className="text-xs text-muted-foreground">
              {typeInfo(generated.form.type).label} · {generated.form.trainNumber} {generated.form.trainName} · {generated.form.voice === "male" ? "Male" : "Female"} voice preference
            </p>
            {generated.script.sections.map((section, sectionIndex) => {
              const isActive = playback === "playing" && currentSection === sectionIndex;
              return (
                <div
                  key={section.id}
                  aria-current={isActive ? "true" : undefined}
                  data-speaking={isActive ? "true" : "false"}
                  className={`rounded-xl border p-4 transition-all duration-200 ${isActive ? "border-primary bg-primary/10 ring-2 ring-primary shadow-md" : "bg-secondary/40"}`}
                >
                  <p className="mb-2 flex items-center gap-2 font-display text-[11px] font-semibold tracking-[0.2em] text-primary uppercase">
                    {isActive ? <span className="size-2 animate-pulse rounded-full bg-primary" aria-hidden="true" /> : null}
                    {section.label}{isActive ? " · NOW SPEAKING" : ""}
                  </p>
                  <p lang={section.id === "ad" ? "en" : section.id} className="text-base leading-relaxed">{section.text}</p>
                </div>
              );
            })}
          </div>
        ) : <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">Your announcement script appears here once you press Generate Announcement.</p>}
      </Panel>

      <Panel title="Audio player">
        <div role="status" className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-xl border bg-secondary/40 p-3">
          <span className={`mt-1.5 size-2.5 rounded-full ${status.dot}`} />
          <div className="min-w-0"><p className="text-sm font-semibold">{status.text}</p><p className="text-xs text-muted-foreground">{status.detail}</p></div>
        </div>
        <div className="mt-4 rounded-xl border bg-secondary/30 p-3">
          <p className="text-xs font-medium text-muted-foreground">BROWSER VOICE ENGINE</p>
          <p className="mt-1 text-sm">{voices.length ? `${voices.length} browser voices available` : "No browser voices reported yet; press Play to refresh the voice list."}</p>
          <p className="mt-1 text-xs text-muted-foreground">{generated?.form.voice === "female" ? "Female" : "Male"} is a preference; actual gender selection depends on installed voice metadata.</p>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button type="button" size="icon" disabled={!generated || isStale || playback === "starting" || playback === "playing"} onClick={playback === "paused" ? resume : play} aria-label={playback === "paused" ? "Resume" : "Play"}><Play aria-hidden="true" /></Button>
          <Button type="button" size="icon" variant="secondary" disabled={playback !== "playing"} onClick={pause} aria-label="Pause"><Pause aria-hidden="true" /></Button>
          <Button type="button" size="icon" variant="secondary" disabled={playback === "idle"} onClick={stop} aria-label="Stop"><Square aria-hidden="true" /></Button>
          <div className="grid min-w-40 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 pl-2">
            <Volume2 className="size-4 text-muted-foreground" aria-hidden="true" />
            <Slider aria-label="Volume" value={[volume]} min={0} max={100} step={5} onValueChange={(value) => setVolume(value[0] ?? 0)} />
            <span className="w-9 text-right font-mono text-xs text-muted-foreground">{volume}%</span>
          </div>
        </div>
        <p className="mt-4 rounded-xl border border-dashed p-3 text-xs leading-relaxed text-muted-foreground">
          This milestone uses built-in browser speech synthesis. Tamil, English and Hindi voices vary by device and browser. MP3 export and premium AI voices need a dedicated speech service and secure server-side credentials.
        </p>
      </Panel>
    </div>
  );
}
