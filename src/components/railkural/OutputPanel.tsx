import { Copy, Pause, Play, RefreshCw, Square, Volume2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import {
  getOrderedLanguages,
  LANGUAGE_ORDER,
  LANGUAGES,
  typeInfo,
} from "@/lib/railkural/announcements";
import { StationAudioEngine } from "@/lib/railkural/audio-engine";
import {
  chooseVoice,
  getTamilVoices,
  languageTag,
  refreshBrowserVoices,
  TAMIL_UNAVAILABLE_MESSAGE,
} from "@/lib/railkural/speech";
import {
  FEMALE_AUDITION_CATALOG,
  fetchSarvamSpeech,
  SarvamClientError,
  type SarvamModelId,
  type VoiceEngineMode,
} from "@/lib/railkural/speech-engine";
import { useRailKural } from "@/lib/railkural/store";
import type { HistoryEntry, Language } from "@/lib/railkural/types";

import { Panel } from "./ui-bits";

type PlaybackState = "idle" | "starting" | "playing" | "paused";

interface QueuedUtterance {
  utterance: SpeechSynthesisUtterance;
  sectionIndex: number;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function getSpeechSynthesis(): SpeechSynthesis | null {
  if (typeof window === "undefined") return null;
  return window.speechSynthesis ?? null;
}

export function OutputPanel() {
  const { form, generated, isStale, volume, setVolume, setPlaybackState } = useRailKural();
  const [playback, setPlayback] = useState<PlaybackState>("idle");
  const [engineMode, setEngineMode] = useState<VoiceEngineMode>("idle");
  const [activeProvider, setActiveProvider] = useState<SarvamModelId | null>(null);
  const [engineDetail, setEngineDetail] = useState<string | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [currentSection, setCurrentSection] = useState(-1);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [auditionVoices, setAuditionVoices] = useState<Record<Language, string>>({
    ta: "simran",
    en: "simran",
    hi: "simran",
  });

  const audioEngineRef = useRef<StationAudioEngine | null>(null);
  const queueRef = useRef<QueuedUtterance[]>([]);
  const indexRef = useRef(0);
  const sessionIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const engineModeRef = useRef<VoiceEngineMode>("idle");
  const volumeRef = useRef(volume);

  const getAudioEngine = () => {
    audioEngineRef.current ??= new StationAudioEngine();
    return audioEngineRef.current;
  };

  useEffect(() => {
    volumeRef.current = volume;
    audioEngineRef.current?.setVolume(volume / 100);
  }, [volume]);

  const cancelPlayback = useCallback((clearError = true) => {
    sessionIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    queueRef.current = [];
    indexRef.current = 0;
    audioEngineRef.current?.stopAll();
    getSpeechSynthesis()?.cancel();
    setCurrentSection(-1);
    setPlayback("idle");
    if (clearError) {
      setSpeechError(null);
    }
  }, []);

  useEffect(() => {
    const synthesis = getSpeechSynthesis();
    if (!synthesis) return;
    const load = () => setVoices(synthesis.getVoices());
    load();
    synthesis.addEventListener("voiceschanged", load);
    return () => {
      synthesis.removeEventListener("voiceschanged", load);
    };
  }, []);

  useEffect(() => {
    return () => {
      cancelPlayback(true);
      audioEngineRef.current?.dispose();
      audioEngineRef.current = null;
    };
  }, [cancelPlayback]);

  const languagesKey = form.languages.join(",");
  useEffect(() => {
    cancelPlayback(true);
  }, [generated, isStale, languagesKey, form.voice, cancelPlayback]);

  const activeSectionId =
    playback === "playing" || playback === "paused"
      ? (generated?.script.sections[currentSection]?.id ?? null)
      : null;

  useEffect(() => {
    setPlaybackState((prev) => ({
      status: playback,
      activeSectionId,
      sectionIndex: currentSection,
      sessionCounter:
        playback === "starting" && prev.status !== "starting"
          ? prev.sessionCounter + 1
          : prev.sessionCounter,
    }));
  }, [playback, currentSection, activeSectionId, setPlaybackState]);

  const stop = () => {
    cancelPlayback(true);
  };

  const selectAuditionVoice = (lang: Language, speakerId: string) => {
    cancelPlayback(true);
    setAuditionVoices((prev) => (prev[lang] === speakerId ? prev : { ...prev, [lang]: speakerId }));
  };

  const refreshVoices = () => {
    const synthesis = getSpeechSynthesis();
    if (!synthesis) return;
    setVoices(synthesis.getVoices());
  };

  const speakNextBrowser = (sessionId: number) => {
    if (sessionIdRef.current !== sessionId) return;
    const item = queueRef.current[indexRef.current];
    if (!item) {
      queueRef.current = [];
      indexRef.current = 0;
      audioEngineRef.current?.stopAll();
      setPlayback("idle");
      setCurrentSection(-1);
      return;
    }

    const { utterance, sectionIndex } = item;
    utterance.volume = Math.max(0, Math.min(1, volumeRef.current / 100));
    setCurrentSection(sectionIndex);

    utterance.onstart = () => {
      if (sessionIdRef.current !== sessionId) return;
      setPlayback("playing");
      if (audioEngineRef.current?.isSupported()) {
        void audioEngineRef.current.startAmbience().catch((error) => {
          const detail = error instanceof Error ? error.message : String(error);
          console.warn("[RailKural Audio] Ambience failed to start:", detail);
        });
      }
    };

    utterance.onend = () => {
      if (sessionIdRef.current !== sessionId) return;
      indexRef.current += 1;
      speakNextBrowser(sessionId);
    };

    utterance.onerror = (event) => {
      const errorCode = event?.error || "unknown-error";
      utterance.onstart = null;
      utterance.onend = null;
      utterance.onerror = null;
      if (sessionIdRef.current !== sessionId) return;

      if (errorCode !== "canceled" && errorCode !== "interrupted") {
        const message = `Speech synthesis error: ${errorCode}`;
        setSpeechError(message);
        toast.error(message);
      }
      audioEngineRef.current?.stopAll();
      getSpeechSynthesis()?.cancel();
      queueRef.current = [];
      indexRef.current = 0;
      setCurrentSection(-1);
      setPlayback("idle");
    };

    const synthesis = getSpeechSynthesis();
    if (!synthesis) {
      if (sessionIdRef.current !== sessionId) return;
      audioEngineRef.current?.stopAll();
      setSpeechError("Browser speech synthesis is not available.");
      setPlayback("idle");
      setCurrentSection(-1);
      return;
    }

    try {
      synthesis.speak(utterance);
    } catch (error) {
      if (sessionIdRef.current !== sessionId) return;
      const detail = error instanceof Error ? error.message : String(error);
      const message = `Speech synthesis error: ${detail}`;
      setSpeechError(message);
      toast.error(message);
      audioEngineRef.current?.stopAll();
      queueRef.current = [];
      indexRef.current = 0;
      setCurrentSection(-1);
      setPlayback("idle");
    }
  };

  const startBrowserFallback = async (
    entry: HistoryEntry,
    sessionId: number,
    signal: AbortSignal,
    startIndex: number,
    fallbackReason: string | null,
  ) => {
    engineModeRef.current = "browser-fallback";
    setEngineMode("browser-fallback");
    setEngineDetail(
      fallbackReason
        ? `Browser SpeechSynthesis fallback (${fallbackReason})`
        : "Browser SpeechSynthesis fallback",
    );

    const synthesis = getSpeechSynthesis();
    if (!synthesis || typeof SpeechSynthesisUtterance === "undefined") {
      if (sessionIdRef.current !== sessionId) return;
      const message =
        fallbackReason ??
        "This browser environment does not provide speech synthesis. Set SARVAM_API_KEY on the server or open the app in Chrome.";
      audioEngineRef.current?.stopAll();
      setSpeechError(message);
      toast.error(message);
      setPlayback("idle");
      setCurrentSection(-1);
      return;
    }

    synthesis.cancel();

    const availableVoices = await refreshBrowserVoices(synthesis);
    if (sessionIdRef.current !== sessionId || signal.aborted) return;
    setVoices(availableVoices);

    const nextQueue: QueuedUtterance[] = [];
    let missingTamilVoice = false;

    for (let i = startIndex; i < entry.script.sections.length; i++) {
      const section = entry.script.sections[i];
      if (!section) continue;
      const lang = languageTag(section.id);
      const voice = chooseVoice(availableVoices, lang, entry.form.voice);

      if (section.id === "ta" && !voice) {
        missingTamilVoice = true;
        continue;
      }

      const utterance = new SpeechSynthesisUtterance(section.text);
      utterance.lang = lang;
      utterance.rate = 0.88;
      utterance.pitch = 1;
      utterance.volume = Math.max(0, Math.min(1, volumeRef.current / 100));
      if (voice) utterance.voice = voice;
      nextQueue.push({ utterance, sectionIndex: i });
    }

    if (missingTamilVoice) {
      setSpeechError(TAMIL_UNAVAILABLE_MESSAGE);
      toast.error(TAMIL_UNAVAILABLE_MESSAGE);
    }

    if (nextQueue.length === 0) {
      audioEngineRef.current?.stopAll();
      queueRef.current = [];
      indexRef.current = 0;
      setCurrentSection(-1);
      setPlayback("idle");
      if (!missingTamilVoice) {
        toast.error(
          "No announcement language is selected. Select at least one language and generate again.",
        );
      }
      return;
    }

    queueRef.current = nextQueue;
    indexRef.current = 0;
    speakNextBrowser(sessionId);
  };

  const play = async () => {
    if (!generated || isStale) {
      toast.error("Generate a fresh announcement before playing it.");
      return;
    }
    if (generated.script.sections.length === 0) {
      toast.error(
        "No announcement language is selected. Select at least one language and generate again.",
      );
      return;
    }

    cancelPlayback(true);
    const sessionId = ++sessionIdRef.current;
    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    const engine = getAudioEngine();
    engine.setVolume(volumeRef.current / 100);
    setPlayback("starting");
    setEngineDetail(null);

    const entry = generated;

    if (!engine.isSupported()) {
      await startBrowserFallback(
        entry,
        sessionId,
        abortController.signal,
        0,
        "Web Audio unavailable",
      );
      return;
    }

    try {
      await engine.ensureRunning();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn("[RailKural Audio] AudioContext resume failed on Play:", detail);
      await startBrowserFallback(entry, sessionId, abortController.signal, 0, detail);
      return;
    }

    for (const [sectionIndex, section] of entry.script.sections.entries()) {
      if (sessionIdRef.current !== sessionId || abortController.signal.aborted) {
        return;
      }

      try {
        const sectionLang: Language = section.id === "ad" ? "en" : section.id;
        const requestedPersona =
          entry.form.voice === "female" ? auditionVoices[sectionLang] : "male-default";
        const useBulbulV4Alternative =
          entry.form.voice === "female" && requestedPersona === "default";
        const useBulbulV3Female = entry.form.voice === "female" && requestedPersona !== "default";

        if (useBulbulV3Female) {
          const isValidForLanguage = FEMALE_AUDITION_CATALOG[sectionLang].some(
            (opt) => opt.id === requestedPersona,
          );
          if (!isValidForLanguage) {
            const invalidMsg = `Speaker "${requestedPersona}" is not valid for ${languageTag(section.id)} on bulbul:v3.`;
            setSpeechError(invalidMsg);
            toast.error(invalidMsg);
            engine.stopAll();
            setCurrentSection(-1);
            setPlayback("idle");
            return;
          }
        }

        const sarvamResult = await fetchSarvamSpeech({
          text: section.text,
          languageCode: languageTag(section.id),
          voice: entry.form.voice,
          ...(useBulbulV3Female
            ? { model: "bulbul:v3" as const, speaker: requestedPersona }
            : useBulbulV4Alternative
              ? { model: "bulbul:v4-flash" as const }
              : {}),
          signal: abortController.signal,
        });

        if (sessionIdRef.current !== sessionId || abortController.signal.aborted) {
          return;
        }

        const audioBuffer = await engine.decodeAudio(sarvamResult.audioData);
        if (sessionIdRef.current !== sessionId || abortController.signal.aborted) {
          return;
        }

        const providerModel: SarvamModelId =
          sarvamResult.provider === "bulbul:v3" ? "bulbul:v3" : "bulbul:v4-flash";
        engineModeRef.current = "sarvam";
        setEngineMode("sarvam");
        setActiveProvider(providerModel);
        setEngineDetail(
          providerModel === "bulbul:v3"
            ? `Sarvam Bulbul v3 · ${languageTag(section.id)} · speaker: ${sarvamResult.speaker} · pace 0.90 · temp 0.40 · Classic Railway PA`
            : `Sarvam Bulbul V4 Flash · ${languageTag(section.id)} · speaker: ${sarvamResult.speaker} · Classic Railway PA`,
        );
        setCurrentSection(sectionIndex);

        await engine.playVoiceBuffer(audioBuffer, {
          signal: abortController.signal,
          onStart: () => {
            if (sessionIdRef.current === sessionId) {
              setPlayback("playing");
            }
          },
        });
      } catch (error) {
        if (isAbortError(error) || sessionIdRef.current !== sessionId) {
          return;
        }
        if (
          error instanceof SarvamClientError &&
          (error.code === "UNSUPPORTED_SPEAKER" || error.status === 400)
        ) {
          setSpeechError(error.message);
          toast.error(error.message);
          engine.stopAll();
          setCurrentSection(-1);
          setPlayback("idle");
          return;
        }
        const reason =
          error instanceof SarvamClientError
            ? error.message
            : error instanceof Error
              ? error.message
              : "Sarvam TTS unavailable";

        if (!(error instanceof SarvamClientError && error.code === "SARVAM_UNCONFIGURED")) {
          setSpeechError(reason);
          toast.error(reason);
        }

        setActiveProvider(null);
        await startBrowserFallback(entry, sessionId, abortController.signal, sectionIndex, reason);
        return;
      }
    }

    if (sessionIdRef.current === sessionId) {
      engine.stopAll();
      setCurrentSection(-1);
      setPlayback("idle");
    }
  };

  const pause = () => {
    if (playback !== "playing") return;
    void audioEngineRef.current?.pause().catch((error) => {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn("[RailKural Audio] AudioContext pause failed:", detail);
      setSpeechError(`Audio pause error: ${detail}`);
    });
    if (engineModeRef.current === "browser-fallback") {
      getSpeechSynthesis()?.pause();
    }
    setPlayback("paused");
  };

  const resume = () => {
    if (playback !== "paused") return;
    void audioEngineRef.current?.resume().catch((error) => {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn("[RailKural Audio] AudioContext resume failed:", detail);
      setSpeechError(`Audio resume error: ${detail}`);
    });
    if (engineModeRef.current === "browser-fallback") {
      getSpeechSynthesis()?.resume();
    }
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

  const tamilVoices = getTamilVoices(voices);
  const active = generated?.script.sections[currentSection];
  const effectiveVoice = generated && !isStale ? generated.form.voice : form.voice;
  const activeLanguages = new Set<Language>(
    generated && !isStale
      ? generated.script.sections
          .map((section) => section.id)
          .filter((id): id is Language => id === "ta" || id === "en" || id === "hi")
      : form.languages,
  );
  const orderedLanguages = getOrderedLanguages(Array.from(activeLanguages));
  const sequenceDisplay =
    orderedLanguages.length > 0
      ? orderedLanguages
          .map((lang) => (LANGUAGES.find((item) => item.id === lang)?.label ?? lang).toUpperCase())
          .join(" → ")
      : "No language selected";
  const allFemaleSimranDefault =
    effectiveVoice === "female" &&
    auditionVoices.ta === "simran" &&
    auditionVoices.en === "simran" &&
    auditionVoices.hi === "simran";
  const hasAnyBulbulV4Selected =
    effectiveVoice === "female" &&
    (auditionVoices.ta === "default" ||
      auditionVoices.en === "default" ||
      auditionVoices.hi === "default");

  const status = !generated
    ? {
        dot: "bg-steel",
        text: "Waiting for details",
        detail: "Generate an announcement to enable speech playback.",
      }
    : isStale
      ? { dot: "bg-led", text: "Details changed", detail: "Generate again before playback." }
      : playback === "starting"
        ? {
            dot: "bg-led",
            text: "Starting audio",
            detail: "Preparing station PA voice and platform ambience.",
          }
        : playback === "playing"
          ? {
              dot: "bg-go",
              text: "Speaking announcement",
              detail: active ? `Now speaking: ${active.label}` : "Playing announcement sections.",
            }
          : playback === "paused"
            ? { dot: "bg-led", text: "Playback paused", detail: "Resume to continue." }
            : {
                dot: "bg-go",
                text: "Ready to speak",
                detail:
                  effectiveVoice === "female"
                    ? "Press Play for Sarvam Bulbul v3 (Simran) PA audio or browser voice fallback."
                    : "Press Play for Sarvam Bulbul V4 Flash PA audio or browser voice fallback.",
              };

  const engineModeLabel =
    engineMode === "sarvam"
      ? activeProvider === "bulbul:v3"
        ? "Active engine: Sarvam Bulbul v3 · Railway PA"
        : "Active engine: Sarvam Bulbul V4 Flash · Railway PA"
      : engineMode === "browser-fallback"
        ? "Active engine: Browser SpeechSynthesis fallback"
        : effectiveVoice === "female"
          ? allFemaleSimranDefault
            ? "Primary: Sarvam Bulbul v3 (Simran) · Browser fallback ready"
            : "Primary: Sarvam Bulbul v3 / v4 Flash · Browser fallback ready"
          : "Primary: Sarvam Bulbul V4 Flash · Browser fallback ready";

  const configuredSpeakerSummary =
    effectiveVoice === "female"
      ? LANGUAGE_ORDER.filter((lang) => activeLanguages.size === 0 || activeLanguages.has(lang))
          .map((lang) => {
            const persona = auditionVoices[lang];
            const langCode = languageTag(lang);
            return persona === "default"
              ? `${langCode}: default (bulbul:v4-flash)`
              : `${langCode}: ${persona} (bulbul:v3)`;
          })
          .join(" · ")
      : "Male profile (bulbul:v4-flash)";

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
              {typeInfo(generated.form.type).label} · {generated.form.trainNumber}{" "}
              {generated.form.trainName} · {generated.form.voice === "male" ? "Male" : "Female"}{" "}
              voice preference · {sequenceDisplay}
            </p>
            {generated.script.sections.map((section, sectionIndex) => {
              const isActive = playback === "playing" && currentSection === sectionIndex;
              return (
                <div
                  key={section.id}
                  aria-current={isActive ? "true" : undefined}
                  data-speaking={isActive ? "true" : "false"}
                  className={`rounded-xl border p-4 transition-all duration-200 ${
                    isActive
                      ? "border-primary bg-primary/10 ring-2 ring-primary shadow-md"
                      : "bg-secondary/40"
                  }`}
                >
                  <p className="mb-2 flex items-center gap-2 font-display text-[11px] font-semibold tracking-[0.2em] text-primary uppercase">
                    {isActive ? (
                      <span
                        className="size-2 animate-pulse rounded-full bg-primary"
                        aria-hidden="true"
                      />
                    ) : null}
                    {section.label}
                    {isActive ? " · NOW SPEAKING" : ""}
                  </p>
                  <p
                    lang={section.id === "ad" ? "en" : section.id}
                    className="text-base leading-relaxed"
                  >
                    {section.text}
                  </p>
                </div>
              );
            })}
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

        <div
          data-testid="language-sequence"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-secondary/30 px-3 py-2"
        >
          <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            Language sequence
          </span>
          <span className="font-display text-xs font-semibold tracking-wider text-primary">
            {sequenceDisplay}
          </span>
        </div>

        {speechError ? (
          <div
            role="alert"
            data-testid="speech-error"
            className="mt-3 rounded-xl border border-destructive/50 bg-destructive/10 p-3 text-xs font-medium text-destructive"
          >
            {speechError}
          </div>
        ) : null}

        <div className="mt-4 rounded-xl border bg-secondary/30 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">VOICE ENGINE</p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs"
              onClick={refreshVoices}
              aria-label="Refresh browser voices"
            >
              <RefreshCw className="mr-1 size-3" aria-hidden="true" />
              Refresh
            </Button>
          </div>
          <p className="mt-1 text-sm font-medium" data-testid="voice-engine-mode">
            {engineModeLabel}
          </p>
          {engineDetail ? (
            <p className="mt-0.5 text-xs text-muted-foreground" data-testid="voice-engine-detail">
              {engineDetail}
            </p>
          ) : null}
          <p
            className="mt-1 font-mono text-[11px] text-muted-foreground"
            data-testid="active-speaker-diagnostics"
          >
            {configuredSpeakerSummary}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            {voices.length
              ? `${voices.length} browser fallback voices available`
              : "No browser fallback voices reported yet; press Play or Refresh to inspect."}
          </p>
          <div
            className="mt-2 border-t border-border/60 pt-2"
            data-testid="tamil-voice-diagnostics"
          >
            <p className="text-[11px] font-medium text-muted-foreground">
              Available Tamil voices ({tamilVoices.length})
            </p>
            {tamilVoices.length > 0 ? (
              <ul className="mt-1 space-y-1 text-xs">
                {tamilVoices.map((voice) => (
                  <li
                    key={`${voice.voiceURI}-${voice.name}-${voice.lang}`}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="truncate font-medium">{voice.name}</span>
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                      {voice.lang}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">
                {voices.length > 0
                  ? TAMIL_UNAVAILABLE_MESSAGE
                  : "Press Play or Refresh to inspect installed Tamil voices."}
              </p>
            )}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {generated?.form.voice === "female" ? "Female" : "Male"} is a preference; browser
            fallback gender depends on installed voice metadata.
          </p>
        </div>

        <div
          className="mt-3 rounded-xl border bg-secondary/30 p-3"
          data-testid="female-voice-audition"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">
              SIMRAN – DEFAULT FEMALE VOICE
            </p>
            <span className="font-mono text-[11px] text-muted-foreground">
              {hasAnyBulbulV4Selected
                ? "Alternative · includes Default (v4)"
                : "Bulbul v3 · pace 0.90 · temp 0.40"}
            </span>
          </div>
          {effectiveVoice === "male" ? (
            <p className="mt-1.5 text-xs text-muted-foreground">
              Male voice is active — existing Sarvam male configuration is preserved. Switch Voice
              to Female in the console to use Simran or audition other female personas.
            </p>
          ) : (
            <div className="mt-2 space-y-2">
              {(
                [
                  { lang: "ta", title: "Tamil (ta-IN)" },
                  { lang: "hi", title: "Hindi (hi-IN)" },
                  { lang: "en", title: "English (en-IN)" },
                ] as const
              ).map(({ lang, title }) => {
                const selected = auditionVoices[lang];
                const isEnabled = activeLanguages.has(lang);
                return (
                  <div
                    key={lang}
                    className={`flex flex-wrap items-center justify-between gap-1.5 ${
                      isEnabled ? "" : "opacity-60"
                    }`}
                  >
                    <span className="text-xs font-medium text-muted-foreground">{title}</span>
                    <div className="flex flex-wrap gap-1">
                      {FEMALE_AUDITION_CATALOG[lang].map((option) => {
                        const isSelected = selected === option.id;
                        const isDefault = option.id === "simran";
                        return (
                          <button
                            key={option.id}
                            type="button"
                            title={`${option.label} — ${option.styleHint} (Bulbul v3)`}
                            aria-pressed={isSelected}
                            aria-label={`${title} female voice ${option.label}`}
                            data-testid={`audition-${lang}-${option.id}`}
                            onClick={() => selectAuditionVoice(lang, option.id)}
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                              isSelected
                                ? "border-primary bg-primary/15 text-primary"
                                : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {isDefault ? `${option.label} (Default)` : option.label}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        aria-pressed={selected === "default"}
                        data-testid={`audition-${lang}-default`}
                        onClick={() => selectAuditionVoice(lang, "default")}
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          selected === "default"
                            ? "border-primary bg-primary/15 text-primary"
                            : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Default (v4)
                      </button>
                    </div>
                  </div>
                );
              })}
              <p className="text-[11px] text-muted-foreground">
                {allFemaleSimranDefault
                  ? "Simran (Bulbul v3) is selected automatically for Tamil, English and Hindi. Switch to Default (v4) or another persona anytime."
                  : "Alternative female persona or Default (v4) active — click Simran to restore the default female voice."}
              </p>
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="icon"
            disabled={!generated || isStale || playback === "starting" || playback === "playing"}
            onClick={playback === "paused" ? resume : () => void play()}
            aria-label={playback === "paused" ? "Resume" : "Play"}
          >
            <Play aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="secondary"
            disabled={playback !== "playing"}
            onClick={pause}
            aria-label="Pause"
          >
            <Pause aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="secondary"
            disabled={playback === "idle"}
            onClick={stop}
            aria-label="Stop"
          >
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
            <span className="w-9 text-right font-mono text-xs text-muted-foreground">
              {volume}%
            </span>
          </div>
        </div>

        <p className="mt-4 rounded-xl border border-dashed p-3 text-xs leading-relaxed text-muted-foreground">
          Server-side Sarvam Bulbul v3 (Simran default female) and Bulbul V4 Flash audio is
          processed through a Web Audio railway PA chain with procedural station ambience while
          speaking, with built-in browser speech synthesis as an automatic fallback.
        </p>
      </Panel>
    </div>
  );
}
