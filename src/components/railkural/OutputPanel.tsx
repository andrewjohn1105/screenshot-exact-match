import {
  Copy,
  Download,
  FileText,
  Link2,
  Pause,
  Play,
  RefreshCw,
  Square,
  Volume2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  getOrderedLanguages,
  LANGUAGE_ORDER,
  LANGUAGES,
  typeInfo,
  validateForm,
} from "@/lib/railkural/announcements";
import { INTRO_SOUND_PATH, StationAudioEngine } from "@/lib/railkural/audio-engine";
import {
  type AudioExportScope,
  buildTextFilename,
  createTextExportBlob,
  exportAnnouncementWav,
  triggerBlobDownload,
} from "@/lib/railkural/export";
import { buildSharePresetUrl } from "@/lib/railkural/share";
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
  const {
    form,
    generated,
    isStale,
    volume,
    setVolume,
    introEnabled,
    setIntroEnabled,
    ambienceEnabled,
    ambienceLevel,
    paEffectsEnabled,
    auditionVoices,
    setAuditionVoice,
    setPlaybackState,
    pendingPlayRequest,
    consumePlayRequest,
    registerPlaybackController,
    notifyPlaybackOutcome,
    pwaStatus,
  } = useRailKural();
  const [playback, setPlayback] = useState<PlaybackState>("idle");
  const [isPlayingIntro, setIsPlayingIntro] = useState(false);
  const [engineMode, setEngineMode] = useState<VoiceEngineMode>("idle");
  const [activeProvider, setActiveProvider] = useState<SarvamModelId | null>(null);
  const [engineDetail, setEngineDetail] = useState<string | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [currentSection, setCurrentSection] = useState(-1);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [exportingScopes, setExportingScopes] = useState<
    Partial<Record<AudioExportScope, boolean>>
  >({});
  const [exportError, setExportError] = useState<string | null>(null);

  const audioEngineRef = useRef<StationAudioEngine | null>(null);
  const exportControllersRef = useRef<Set<AbortController>>(new Set());
  const queueRef = useRef<QueuedUtterance[]>([]);
  const indexRef = useRef(0);
  const sessionIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const engineModeRef = useRef<VoiceEngineMode>("idle");
  const volumeRef = useRef(volume);
  const introEnabledRef = useRef(introEnabled);
  const ambienceEnabledRef = useRef(ambienceEnabled);
  const ambienceLevelRef = useRef(ambienceLevel);
  const paEffectsEnabledRef = useRef(paEffectsEnabled);
  const playbackRef = useRef<PlaybackState>("idle");
  const activeEntryIdRef = useRef<string | null>(null);
  const playRef = useRef<() => Promise<void>>(async () => {});
  const pauseRef = useRef<() => void>(() => {});
  const resumeRef = useRef<() => void>(() => {});
  const stopControllerRef = useRef<(options?: { silent?: boolean }) => void>(() => {});
  const cancelPlaybackRef = useRef<(clearError?: boolean, options?: { silent?: boolean }) => void>(
    () => {},
  );

  const updatePlayback = useCallback((next: PlaybackState) => {
    playbackRef.current = next;
    setPlayback(next);
  }, []);

  const finishActiveEntry = useCallback(
    (outcome: "completed" | "failed" | "cancelled", error?: string) => {
      const entryId = activeEntryIdRef.current;
      activeEntryIdRef.current = null;
      if (entryId) {
        notifyPlaybackOutcome({
          entryId,
          outcome,
          ...(error ? { error } : {}),
        });
      }
    },
    [notifyPlaybackOutcome],
  );

  const getAudioEngine = () => {
    const engine = (audioEngineRef.current ??= new StationAudioEngine());
    engine.setVolume(volumeRef.current / 100);
    engine.setAmbienceSettings({
      enabled: ambienceEnabledRef.current,
      level: ambienceLevelRef.current / 100,
    });
    engine.setPaEffectsEnabled(paEffectsEnabledRef.current);
    return engine;
  };

  useEffect(() => {
    volumeRef.current = volume;
    audioEngineRef.current?.setVolume(volume / 100);
  }, [volume]);

  useEffect(() => {
    introEnabledRef.current = introEnabled;
  }, [introEnabled]);

  useEffect(() => {
    ambienceEnabledRef.current = ambienceEnabled;
    ambienceLevelRef.current = ambienceLevel;
    audioEngineRef.current?.setAmbienceSettings({
      enabled: ambienceEnabled,
      level: ambienceLevel / 100,
    });
  }, [ambienceEnabled, ambienceLevel]);

  useEffect(() => {
    paEffectsEnabledRef.current = paEffectsEnabled;
    audioEngineRef.current?.setPaEffectsEnabled(paEffectsEnabled);
  }, [paEffectsEnabled]);

  const cancelPlayback = useCallback(
    (clearError = true, options?: { silent?: boolean }) => {
      const pendingEntryId = activeEntryIdRef.current;
      activeEntryIdRef.current = null;
      sessionIdRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      queueRef.current = [];
      indexRef.current = 0;
      audioEngineRef.current?.stopAll();
      getSpeechSynthesis()?.cancel();
      setIsPlayingIntro(false);
      setCurrentSection(-1);
      updatePlayback("idle");
      if (clearError) {
        setSpeechError(null);
      }
      if (!options?.silent && pendingEntryId) {
        notifyPlaybackOutcome({ entryId: pendingEntryId, outcome: "cancelled" });
      }
    },
    [notifyPlaybackOutcome, updatePlayback],
  );

  cancelPlaybackRef.current = cancelPlayback;

  useEffect(() => {
    const controller = {
      pause: () => pauseRef.current(),
      resume: () => resumeRef.current(),
      stop: (options?: { silent?: boolean }) => stopControllerRef.current(options),
    };
    registerPlaybackController(controller);
    return () => {
      registerPlaybackController(null);
    };
  }, [registerPlaybackController]);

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
    const exportControllers = exportControllersRef.current;
    return () => {
      cancelPlaybackRef.current(true);
      audioEngineRef.current?.dispose();
      audioEngineRef.current = null;
      for (const controller of exportControllers) {
        controller.abort();
      }
      exportControllers.clear();
    };
  }, []);

  const languagesKey = form.languages.join(",");
  useEffect(() => {
    cancelPlaybackRef.current(true);
  }, [generated, isStale, languagesKey, form.voice]);

  useEffect(() => {
    setExportError(null);
  }, [generated, isStale]);

  useEffect(() => {
    if (!pendingPlayRequest || !generated) return;
    if (isStale || pendingPlayRequest.entryId !== generated.id) {
      consumePlayRequest(pendingPlayRequest.token);
      return;
    }
    consumePlayRequest(pendingPlayRequest.token);
    void playRef.current();
  }, [pendingPlayRequest, generated, isStale, consumePlayRequest]);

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
  stopControllerRef.current = (options?: { silent?: boolean }) => cancelPlayback(true, options);

  const selectAuditionVoice = (lang: Language, speakerId: string) => {
    cancelPlayback(true);
    setAuditionVoice(lang, speakerId);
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
      updatePlayback("idle");
      setCurrentSection(-1);
      finishActiveEntry("completed");
      return;
    }

    const { utterance, sectionIndex } = item;
    utterance.volume = Math.max(0, Math.min(1, volumeRef.current / 100));
    setCurrentSection(sectionIndex);

    utterance.onstart = () => {
      if (sessionIdRef.current !== sessionId) return;
      updatePlayback("playing");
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

      const isCancelled = errorCode === "canceled" || errorCode === "interrupted";
      const message = isCancelled ? "Playback cancelled." : `Speech synthesis error: ${errorCode}`;
      if (!isCancelled) {
        setSpeechError(message);
        toast.error(message);
      }
      audioEngineRef.current?.stopAll();
      getSpeechSynthesis()?.cancel();
      queueRef.current = [];
      indexRef.current = 0;
      setCurrentSection(-1);
      updatePlayback("idle");
      finishActiveEntry(isCancelled ? "cancelled" : "failed", isCancelled ? undefined : message);
    };

    const synthesis = getSpeechSynthesis();
    if (!synthesis) {
      if (sessionIdRef.current !== sessionId) return;
      const msg = "Browser speech synthesis is not available.";
      audioEngineRef.current?.stopAll();
      setSpeechError(msg);
      updatePlayback("idle");
      setCurrentSection(-1);
      finishActiveEntry("failed", msg);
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
      updatePlayback("idle");
      finishActiveEntry("failed", message);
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
      updatePlayback("idle");
      setCurrentSection(-1);
      finishActiveEntry("failed", message);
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
      updatePlayback("idle");
      const failMsg = missingTamilVoice
        ? TAMIL_UNAVAILABLE_MESSAGE
        : "No announcement language is selected. Select at least one language and generate again.";
      if (!missingTamilVoice) {
        toast.error(failMsg);
      }
      finishActiveEntry("failed", failMsg);
      return;
    }

    queueRef.current = nextQueue;
    indexRef.current = 0;
    speakNextBrowser(sessionId);
  };

  const play = async () => {
    if (playbackRef.current === "starting" || playbackRef.current === "playing") {
      return;
    }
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

    cancelPlayback(true, { silent: true });
    const sessionId = ++sessionIdRef.current;
    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    const engine = getAudioEngine();
    engine.setVolume(volumeRef.current / 100);
    updatePlayback("starting");
    setEngineDetail(null);

    const entry = generated;
    activeEntryIdRef.current = entry.id;

    let webAudioReady = false;
    let webAudioFallbackReason: string | null = null;

    if (!engine.isSupported()) {
      webAudioFallbackReason = "Web Audio unavailable";
    } else {
      try {
        await engine.ensureRunning();
        if (sessionIdRef.current !== sessionId || abortController.signal.aborted) {
          return;
        }
        await engine.startAmbience();
        if (sessionIdRef.current !== sessionId || abortController.signal.aborted) {
          return;
        }
        webAudioReady = true;
      } catch (error) {
        if (sessionIdRef.current !== sessionId || abortController.signal.aborted) {
          return;
        }
        webAudioFallbackReason = error instanceof Error ? error.message : String(error);
        console.warn(
          "[RailKural Audio] AudioContext resume failed on Play:",
          webAudioFallbackReason,
        );
      }
    }

    type PreparedSection =
      | {
          ok: true;
          audioBuffer: AudioBuffer;
          speaker: string;
          providerModel: SarvamModelId;
          languageCode: string;
          cacheStatus: "hit" | "miss";
        }
      | {
          ok: false;
          kind: "speaker-error" | "offline-miss" | "fallback";
          message: string;
          isUnconfigured?: boolean;
          aborted?: boolean;
        };

    const preparedCache = new Map<number, Promise<PreparedSection>>();

    const prepareSection = async (sectionIndex: number): Promise<PreparedSection> => {
      const section = entry.script.sections[sectionIndex];
      if (!section || sessionIdRef.current !== sessionId || abortController.signal.aborted) {
        return { ok: false, kind: "fallback", message: "Playback aborted", aborted: true };
      }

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
          return {
            ok: false,
            kind: "speaker-error",
            message: `Speaker "${requestedPersona}" is not valid for ${languageTag(section.id)} on bulbul:v3.`,
          };
        }
      }

      try {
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
          return { ok: false, kind: "fallback", message: "Playback aborted", aborted: true };
        }

        const audioBuffer = await engine.decodeAudio(sarvamResult.audioData);
        if (sessionIdRef.current !== sessionId || abortController.signal.aborted) {
          return { ok: false, kind: "fallback", message: "Playback aborted", aborted: true };
        }

        const providerModel: SarvamModelId =
          sarvamResult.provider === "bulbul:v3" ? "bulbul:v3" : "bulbul:v4-flash";

        return {
          ok: true,
          audioBuffer,
          speaker: sarvamResult.speaker,
          providerModel,
          languageCode: languageTag(section.id),
          cacheStatus: sarvamResult.cacheStatus,
        };
      } catch (error) {
        if (isAbortError(error) || sessionIdRef.current !== sessionId) {
          return { ok: false, kind: "fallback", message: "Playback aborted", aborted: true };
        }
        if (error instanceof SarvamClientError && error.code === "OFFLINE_CACHE_MISS") {
          return { ok: false, kind: "offline-miss", message: error.message };
        }
        if (
          error instanceof SarvamClientError &&
          (error.code === "UNSUPPORTED_SPEAKER" || error.status === 400)
        ) {
          return { ok: false, kind: "speaker-error", message: error.message };
        }
        const reason =
          error instanceof SarvamClientError
            ? error.message
            : error instanceof Error
              ? error.message
              : "Sarvam TTS unavailable";
        return {
          ok: false,
          kind: "fallback",
          message: reason,
          isUnconfigured:
            error instanceof SarvamClientError && error.code === "SARVAM_UNCONFIGURED",
        };
      }
    };

    const getPreparedSection = (sectionIndex: number): Promise<PreparedSection> => {
      let cached = preparedCache.get(sectionIndex);
      if (!cached) {
        cached = prepareSection(sectionIndex);
        preparedCache.set(sectionIndex, cached);
      }
      return cached;
    };

    // Start TRAN.mp3 intro and simultaneously preload + decode the first announcement section (Tamil)
    if (introEnabledRef.current) {
      const introPromise = engine.playIntroSound(INTRO_SOUND_PATH, {
        signal: abortController.signal,
        onStart: () => {
          if (sessionIdRef.current === sessionId) {
            setIsPlayingIntro(true);
            updatePlayback("playing");
          }
        },
      });

      if (webAudioReady && entry.script.sections.length > 0) {
        void getPreparedSection(0);
      }

      try {
        await introPromise;
      } catch (error) {
        if (isAbortError(error) || sessionIdRef.current !== sessionId) {
          return;
        }
      } finally {
        if (sessionIdRef.current === sessionId) {
          setIsPlayingIntro(false);
        }
      }
      if (sessionIdRef.current !== sessionId || abortController.signal.aborted) {
        return;
      }
    }

    if (!webAudioReady) {
      await startBrowserFallback(
        entry,
        sessionId,
        abortController.signal,
        0,
        webAudioFallbackReason,
      );
      return;
    }

    for (let sectionIndex = 0; sectionIndex < entry.script.sections.length; sectionIndex++) {
      if (sessionIdRef.current !== sessionId || abortController.signal.aborted) {
        return;
      }

      const prepared = await getPreparedSection(sectionIndex);
      if (sessionIdRef.current !== sessionId || abortController.signal.aborted) {
        return;
      }

      if (!prepared.ok) {
        if (prepared.aborted) {
          return;
        }
        if (prepared.kind === "speaker-error" || prepared.kind === "offline-miss") {
          setSpeechError(prepared.message);
          toast.error(prepared.message);
          engine.stopAll();
          setCurrentSection(-1);
          updatePlayback("idle");
          finishActiveEntry("failed", prepared.message);
          return;
        }
        if (!prepared.isUnconfigured) {
          setSpeechError(prepared.message);
          toast.error(prepared.message);
        }
        setActiveProvider(null);
        await startBrowserFallback(
          entry,
          sessionId,
          abortController.signal,
          sectionIndex,
          prepared.message,
        );
        return;
      }

      try {
        engineModeRef.current = "sarvam";
        setEngineMode("sarvam");
        setActiveProvider(prepared.providerModel);
        const audioChainLabel = paEffectsEnabledRef.current
          ? "Classic Railway PA"
          : "Clean Studio Audio";
        const cacheTag = prepared.cacheStatus === "hit" ? " · Cached offline" : "";
        setEngineDetail(
          prepared.providerModel === "bulbul:v3"
            ? `Sarvam Bulbul v3 · ${prepared.languageCode} · speaker: ${prepared.speaker} · pace 0.90 · temp 0.40 · ${audioChainLabel}${cacheTag}`
            : `Sarvam Bulbul V4 Flash · ${prepared.languageCode} · speaker: ${prepared.speaker} · ${audioChainLabel}${cacheTag}`,
        );
        setCurrentSection(sectionIndex);

        await engine.playVoiceBuffer(prepared.audioBuffer, {
          signal: abortController.signal,
          onStart: () => {
            if (sessionIdRef.current === sessionId) {
              updatePlayback("playing");
            }
          },
        });
      } catch (error) {
        if (isAbortError(error) || sessionIdRef.current !== sessionId) {
          return;
        }
        const reason = error instanceof Error ? error.message : "Audio playback error";
        setSpeechError(reason);
        toast.error(reason);
        setActiveProvider(null);
        await startBrowserFallback(entry, sessionId, abortController.signal, sectionIndex, reason);
        return;
      }
    }

    if (sessionIdRef.current === sessionId) {
      engine.stopAll();
      setCurrentSection(-1);
      updatePlayback("idle");
      finishActiveEntry("completed");
    }
  };
  playRef.current = play;

  const pause = () => {
    if (playbackRef.current !== "playing") return;
    void audioEngineRef.current?.pause().catch((error) => {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn("[RailKural Audio] AudioContext pause failed:", detail);
      setSpeechError(`Audio pause error: ${detail}`);
    });
    if (engineModeRef.current === "browser-fallback") {
      getSpeechSynthesis()?.pause();
    }
    updatePlayback("paused");
  };
  pauseRef.current = pause;

  const resume = () => {
    if (playbackRef.current !== "paused") return;
    void audioEngineRef.current?.resume().catch((error) => {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn("[RailKural Audio] AudioContext resume failed:", detail);
      setSpeechError(`Audio resume error: ${detail}`);
    });
    if (engineModeRef.current === "browser-fallback") {
      getSpeechSynthesis()?.resume();
    }
    updatePlayback("playing");
  };
  resumeRef.current = resume;

  const copy = async () => {
    if (!generated) return;
    try {
      await navigator.clipboard.writeText(generated.script.fullText);
      toast.success("Script copied.");
    } catch {
      toast.error("Copying is blocked in this browser. Select the text to copy it.");
    }
  };

  const handleAudioExport = async (scope: AudioExportScope) => {
    if (!generated || isStale) {
      const msg = "Generate a fresh announcement before exporting audio.";
      setExportError(msg);
      toast.error(msg);
      return;
    }
    if (exportingScopes[scope]) return;

    setExportError(null);
    setExportingScopes((prev) => ({ ...prev, [scope]: true }));
    const controller = new AbortController();
    exportControllersRef.current.add(controller);

    try {
      const result = await exportAnnouncementWav({
        entry: generated,
        scope,
        introEnabled,
        volume,
        ambienceEnabled,
        ambienceLevel,
        paEffectsEnabled,
        auditionVoices,
        signal: controller.signal,
      });
      triggerBlobDownload(result.blob, result.filename);
      toast.success(`Downloaded ${result.filename}`);
    } catch (error) {
      if (isAbortError(error)) return;
      const message = error instanceof Error ? error.message : "Could not export announcement WAV.";
      setExportError(message);
      toast.error(message);
    } finally {
      exportControllersRef.current.delete(controller);
      setExportingScopes((prev) => {
        if (!prev[scope]) return prev;
        const next = { ...prev };
        delete next[scope];
        return next;
      });
    }
  };

  const handleTextExport = () => {
    if (!generated || isStale) {
      const msg = "Generate a fresh announcement before downloading scripts.";
      setExportError(msg);
      toast.error(msg);
      return;
    }
    setExportError(null);
    const filename = buildTextFilename(generated.form.trainNumber);
    const blob = createTextExportBlob(generated);
    triggerBlobDownload(blob, filename);
    toast.success(`Downloaded ${filename}`);
  };

  const handleCopyShareLink = async () => {
    const targetForm = generated && !isStale ? generated.form : form;
    const validationErrors = validateForm(targetForm);
    const firstError = Object.values(validationErrors).find(Boolean);
    if (firstError) {
      const msg = `Complete the announcement details before copying a share link: ${firstError}`;
      setExportError(msg);
      toast.error(msg);
      return;
    }

    setExportError(null);
    try {
      const origin =
        typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
      const url = buildSharePresetUrl(targetForm, origin, auditionVoices);
      await navigator.clipboard.writeText(url);
      toast.success("Share link copied.");
    } catch (error) {
      const message =
        error instanceof Error && error.message.includes("too long")
          ? error.message
          : "Copying is blocked in this browser. Allow clipboard permission to copy the share link.";
      setExportError(message);
      toast.error(message);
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
          ? isPlayingIntro
            ? {
                dot: "bg-go",
                text: "Playing announcement intro",
                detail: "Playing 2-second station announcement chime before voice playback.",
              }
            : {
                dot: "bg-go",
                text: active ? "Speaking announcement" : "Preparing announcement voice",
                detail: active
                  ? `Now speaking: ${active.label}`
                  : "Loading station PA voice audio...",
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

        {pwaStatus.networkStatus === "offline" ? (
          <div
            data-testid="offline-audio-notice"
            className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-foreground"
          >
            <strong className="font-semibold">Offline mode:</strong> Cached Sarvam audio, TRAN
            chime, station ambience, and <code className="font-mono">.txt</code> script export work
            offline. Synthesizing new uncached voices requires internet access.
          </div>
        ) : null}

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

        <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border bg-secondary/30 p-3">
          <label htmlFor="announcement-intro-sound" className="min-w-0 text-sm">
            <span className="font-medium">Announcement Intro Sound</span>
            <span className="block text-xs text-muted-foreground">
              Plays the 2-second station chime before the voice sequence starts.
            </span>
          </label>
          <Switch
            id="announcement-intro-sound"
            checked={introEnabled}
            onCheckedChange={setIntroEnabled}
          />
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

        <div
          className="mt-4 grid gap-2.5 rounded-xl border bg-secondary/30 p-3"
          data-testid="export-share-section"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">EXPORT &amp; SHARE</p>
            <span className="font-mono text-[11px] text-muted-foreground">
              16-bit PCM WAV · 44.1 kHz
            </span>
          </div>

          <Button
            type="button"
            size="sm"
            data-testid="export-full-wav"
            disabled={
              !generated ||
              isStale ||
              generated.script.sections.length === 0 ||
              Boolean(exportingScopes.full)
            }
            onClick={() => void handleAudioExport("full")}
          >
            <Download className="size-3.5" aria-hidden="true" />
            {exportingScopes.full
              ? "Exporting Full (.wav)..."
              : "Download Full Announcement (.wav)"}
          </Button>

          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label="Individual language WAV downloads"
          >
            {orderedLanguages.map((lang) => {
              const langLabel = LANGUAGES.find((item) => item.id === lang)?.label ?? lang;
              const isExporting = Boolean(exportingScopes[lang]);
              return (
                <Button
                  key={lang}
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 flex-1 text-xs"
                  data-testid={`export-wav-${lang}`}
                  disabled={!generated || isStale || isExporting}
                  onClick={() => void handleAudioExport(lang)}
                >
                  <Download className="size-3" aria-hidden="true" />
                  {isExporting ? `${langLabel}...` : `${langLabel} (.wav)`}
                </Button>
              );
            })}
          </div>

          <div className="grid gap-1.5 sm:grid-cols-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              data-testid="export-scripts-txt"
              disabled={!generated || isStale}
              onClick={handleTextExport}
            >
              <FileText className="size-3.5" aria-hidden="true" />
              Download Scripts (.txt)
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="copy-share-link"
              onClick={() => void handleCopyShareLink()}
            >
              <Link2 className="size-3.5" aria-hidden="true" />
              Copy Share Link
            </Button>
          </div>

          {exportError ? (
            <div
              role="alert"
              data-testid="export-error"
              className="rounded-lg border border-destructive/50 bg-destructive/10 p-2.5 text-xs font-medium text-destructive"
            >
              {exportError}
            </div>
          ) : null}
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
