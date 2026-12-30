import * as THREE from "three";

import { getOrderedLanguages, parseList } from "@/lib/railkural/announcements";
import { findSampleTrain, localizeName } from "@/lib/railkural/sample-data";
import { statusFor, type SignalTone } from "@/lib/railkural/status";
import type { AnnouncementForm, AnnouncementType, Language } from "@/lib/railkural/types";

import { LED_FONT_FAMILIES } from "./ledFonts";

export const LED_LANGUAGE_CYCLE_SEC = 4.5;
export const LED_CANVAS_WIDTH = 1024;
export const LED_CANVAS_HEIGHT = 512;

export interface TrilingualBoardPayload {
  tamil: string;
  hindi: string;
  english: string;
  hasNative: boolean;
}

export interface PlatformLedPayload {
  trainNumber: string;
  trainName: string;
  platformText: string;
  statusText: string;
  tone: SignalTone;
  speakingTag: string | null;
}

export interface StationLedBoardData {
  language: Language;
  languageTag: string;
  trainNumber: string;
  trainName: string;
  origin: string;
  destination: string;
  viaText: string;
  hasVia: boolean;
  fromLabel: string;
  toLabel: string;
  viaLabel: string;
  platformLabel: string;
  platformText: string;
  statusLabel: string;
  statusText: string;
  tone: SignalTone;
  scheduleText: string | null;
  delayText: string | null;
  coachesSummary: string | null;
  demoNotice: string;
  speakingTag: string | null;
  shouldBlinkStatus: boolean;
}

export interface LedAnimationState {
  elapsedSeconds: number;
  transitionProgress: number;
  reducedMotion: boolean;
  fontsReady?: boolean;
  fontError?: string | null;
  ledCycleSec?: number;
}

const LANGUAGE_BADGES: Record<Language, string> = {
  ta: "தமிழ் · TA",
  hi: "हिन्दी · HI",
  en: "ENGLISH · EN",
};

const LOCALIZED_BOARD_LABELS: Record<
  Language,
  {
    from: string;
    to: string;
    via: string;
    platform: string;
    status: string;
    arr: string;
    dep: string;
    delay: (mins: number) => string;
    coaches: string;
    demo: string;
    statuses: Record<AnnouncementType, string>;
  }
> = {
  en: {
    from: "FROM",
    to: "TO",
    via: "VIA",
    platform: "PF",
    status: "STATUS",
    arr: "ARR",
    dep: "DEP",
    delay: (mins) => `DELAY +${mins} MIN`,
    coaches: "COACHES",
    demo: "ATTENTION PLEASE",
    statuses: {
      arriving: "ARRIVING SHORTLY",
      on_platform: "ON PLATFORM",
      departing: "READY TO DEPART",
      late: "RUNNING LATE",
      cancelled: "CANCELLED TODAY",
      coach_position: "COACH POSITION",
    },
  },
  ta: {
    from: "புறப்படும் இடம்",
    to: "சேருமிடம்",
    via: "வழி",
    platform: "நடைமேடை",
    status: "நிலை",
    arr: "வருகை",
    dep: "புறப்பாடு",
    delay: (mins) => `தாமதம் +${mins} நிமி.`,
    coaches: "பெட்டிகள்",
    demo: "பயணிகளின் கனிவான கவனத்திற்கு",
    statuses: {
      arriving: "இன்னும் சற்று நேரத்தில் வருகிறது",
      on_platform: "நடைமேடையில் நிற்கிறது",
      departing: "புறப்படத் தயாராக உள்ளது",
      late: "தாமதமாக இயங்குகிறது",
      cancelled: "இன்று ரத்து செய்யப்பட்டது",
      coach_position: "பெட்டிகளின் வரிசை",
    },
  },
  hi: {
    from: "प्रस्थान",
    to: "गंतव्य",
    via: "वाया",
    platform: "प्लेटफ़ॉर्म",
    status: "स्थिति",
    arr: "आगमन",
    dep: "प्रस्थान",
    delay: (mins) => `विलंब +${mins} मि.`,
    coaches: "डिब्बे",
    demo: "यात्रीगण कृपया ध्यान दें।",
    statuses: {
      arriving: "शीघ्र आगमन",
      on_platform: "प्लेटफ़ॉर्म पर खड़ी",
      departing: "प्रस्थान के लिए तैयार",
      late: "विलंब से चल रही है",
      cancelled: "आज रद्द",
      coach_position: "डिब्बों की स्थिति",
    },
  },
};

const TONE_HEX: Record<SignalTone, string> = {
  go: "#4ade80",
  caution: "#ffbe2e",
  stop: "#ff5c5c",
};

/**
 * Picks which RailKural language the 3D station LED board renders right now:
 * 1) Locks onto the actively spoken language when PA playback is active.
 * 2) Cycles cleanly across selected languages in Tamil -> Hindi -> English order when idle.
 */
export function resolveLedDisplayLanguage(
  selectedLanguages: readonly Language[],
  activeSectionId: Language | "ad" | null | undefined,
  elapsedSeconds: number,
  cycleIntervalSec = LED_LANGUAGE_CYCLE_SEC,
): Language {
  if (activeSectionId === "ta" || activeSectionId === "hi" || activeSectionId === "en") {
    return activeSectionId;
  }
  const ordered = getOrderedLanguages(selectedLanguages);
  if (ordered.length === 0) return "en";
  if (ordered.length === 1) return ordered[0]!;
  const step = Math.floor(Math.max(0, elapsedSeconds) / Math.max(1, cycleIntervalSec));
  return ordered[step % ordered.length]!;
}

export function formatTrilingualBoardPayload(station: string): TrilingualBoardPayload {
  const clean = station.trim() || "Station";
  const tamil = localizeName(clean, "ta");
  const hindi = localizeName(clean, "hi");
  return {
    tamil: tamil.slice(0, 26),
    hindi: hindi.slice(0, 26),
    english: clean.toUpperCase().slice(0, 24),
    hasNative: tamil !== clean || hindi !== clean,
  };
}

export function formatPlatformLedPayload(
  form: AnnouncementForm,
  activeSectionId?: Language | "ad" | null,
): PlatformLedPayload {
  const status = statusFor(form);
  const platformText =
    form.platform !== null && form.type !== "cancelled" ? String(form.platform) : "--";
  const speakingTag =
    activeSectionId === "ta"
      ? "TA · தமிழ்"
      : activeSectionId === "hi"
        ? "HI · हिन्दी"
        : activeSectionId === "en"
          ? "EN · ENGLISH"
          : activeSectionId === "ad"
            ? "NOTICE"
            : null;

  return {
    trainNumber: (form.trainNumber || "-----").slice(0, 6),
    trainName: (form.trainName || "RAILWAY EXPRESS").toUpperCase().slice(0, 20),
    platformText,
    statusText: status.text,
    tone: status.tone,
    speakingTag,
  };
}

/**
 * Builds complete, localized Indian Railway LED board data directly from RailKural form state
 * and the Phase 2 sample train database (scheduled times when matching a known train).
 */
export function formatStationLedBoardData(
  form: AnnouncementForm,
  language: Language,
  activeSectionId?: Language | "ad" | null,
): StationLedBoardData {
  const labels = LOCALIZED_BOARD_LABELS[language];
  const baseStatus = statusFor(form);
  const sample = findSampleTrain(form.trainNumber);
  const rawTrainName = form.trainName.trim() || sample?.name || "Railway Express";
  const localizedTrainName = localizeName(rawTrainName, language);
  const trainName = language === "en" ? localizedTrainName.toUpperCase() : localizedTrainName;

  const rawOrigin = form.station.trim() || sample?.origin || "Station";
  const rawDest = form.destination.trim() || sample?.destination || "Destination";
  const localizedOrigin = localizeName(rawOrigin, language);
  const localizedDest = localizeName(rawDest, language);
  const origin = language === "en" ? localizedOrigin.toUpperCase() : localizedOrigin;
  const destination = language === "en" ? localizedDest.toUpperCase() : localizedDest;

  const viaList = parseList(form.via).map((stop) => {
    const loc = localizeName(stop, language);
    return language === "en" ? loc.toUpperCase() : loc;
  });

  const platformNum = form.platform;
  const platformText =
    platformNum !== null && form.type !== "cancelled" ? String(platformNum).padStart(2, "0") : "--";

  const delayNum = Math.max(0, Number(form.delayMinutes) || 0);
  const delayText = form.type === "late" && delayNum > 0 ? labels.delay(delayNum) : null;

  let scheduleText: string | null = null;
  if (sample && form.type !== "cancelled") {
    const scheduledTime = form.type === "departing" ? sample.departs : sample.arrives;
    if (scheduledTime && scheduledTime !== "--:--") {
      scheduleText =
        form.type === "departing"
          ? `${labels.dep} ${scheduledTime}`
          : `${labels.arr} ${scheduledTime}`;
    }
  }

  const coachItems = parseList(form.coaches);
  const coachesSummary =
    form.type === "coach_position" && coachItems.length > 0
      ? `${labels.coaches}: ${coachItems.join(" · ")}`
      : null;

  const statusText =
    form.type === "late" && delayNum > 0
      ? `${labels.statuses.late} · +${delayNum} ${language === "en" ? "MIN" : language === "ta" ? "நிமி." : "मि."}`
      : labels.statuses[form.type];

  const speakingTag =
    activeSectionId === "ta"
      ? "PA · தமிழ்"
      : activeSectionId === "hi"
        ? "PA · हिन्दी"
        : activeSectionId === "en"
          ? "PA · EN"
          : activeSectionId === "ad"
            ? "PA · NOTICE"
            : null;

  return {
    language,
    languageTag: LANGUAGE_BADGES[language],
    trainNumber: (form.trainNumber.trim() || "-----").slice(0, 6),
    trainName,
    origin,
    destination,
    viaText: viaList.join(" – "),
    hasVia: viaList.length > 0,
    fromLabel: labels.from,
    toLabel: labels.to,
    viaLabel: labels.via,
    platformLabel: labels.platform,
    platformText,
    statusLabel: labels.status,
    statusText,
    tone: baseStatus.tone,
    scheduleText,
    delayText,
    coachesSummary,
    demoNotice: labels.demo,
    speakingTag,
    shouldBlinkStatus:
      form.type === "arriving" ||
      form.type === "departing" ||
      form.type === "late" ||
      form.type === "cancelled",
  };
}

export function formatCoachBadgeLabel(index: number, code: string): string {
  return `${index + 1}·${code.trim().toUpperCase().slice(0, 4)}`;
}

/**
 * Pure scrolling-offset solver with initial dwell pause + seamless circular wrap gap.
 */
export function computeMarqueeOffsetPx(
  textWidthPx: number,
  viewportWidthPx: number,
  elapsedSeconds: number,
  speedPxPerSec = 52,
  gapPx = 110,
  holdSec = 1.4,
): number {
  if (textWidthPx <= viewportWidthPx + 4) return 0;
  const span = textWidthPx + gapPx;
  const moveSec = span / Math.max(12, speedPxPerSec);
  const cycleSec = holdSec + moveSec;
  const localT = Math.max(0, elapsedSeconds) % cycleSec;
  if (localT <= holdSec) return 0;
  return (localT - holdSec) * speedPxPerSec;
}

/**
 * Subtle high-frequency electrical LED shimmer (kept in [0.92, 1.04] so text stays crisp).
 */
export function computeLedFlickerFactor(elapsedSeconds: number, reducedMotion = false): number {
  if (reducedMotion) return 1;
  const wave = 0.6 * Math.sin(elapsedSeconds * 31.7) + 0.4 * Math.sin(elapsedSeconds * 53.1 + 1.1);
  return 0.96 + 0.045 * wave;
}

/**
 * Status indicator blink state (~1.15 Hz authentic railway LED flasher).
 */
export function computeLedBlinkOn(elapsedSeconds: number, reducedMotion = false): boolean {
  if (reducedMotion) return true;
  return Math.sin(elapsedSeconds * Math.PI * 2.3) > -0.25;
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");
  return [canvas, ctx];
}

function finalizeSrgbTexture(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function configureComplexScriptContext(ctx: CanvasRenderingContext2D): void {
  if ("direction" in ctx) {
    ctx.direction = "ltr";
  }
  const spacingCtx = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ("letterSpacing" in spacingCtx) {
    spacingCtx.letterSpacing = "0px";
  }
}

function scriptFontStack(lang: Language, weight: number, sizePx: number): string {
  if (lang === "ta") {
    return `${weight} ${sizePx}px "${LED_FONT_FAMILIES.ta}", "Noto Sans Tamil", sans-serif`;
  }
  if (lang === "hi") {
    return `${weight} ${sizePx}px "${LED_FONT_FAMILIES.hi}", "Noto Sans Devanagari", sans-serif`;
  }
  return `${weight} ${sizePx}px "${LED_FONT_FAMILIES.en}", "IBM Plex Mono", monospace`;
}

function drawScrollingLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  elapsedSeconds: number,
  reducedMotion: boolean,
  speedPxPerSec = 54,
): void {
  configureComplexScriptContext(ctx);
  const width = ctx.measureText(text).width;
  if (width <= maxWidth) {
    ctx.fillText(text, x, y);
    return;
  }

  const gapPx = 96;
  const offset = reducedMotion
    ? 0
    : computeMarqueeOffsetPx(width, maxWidth, elapsedSeconds, speedPxPerSec, gapPx, 1.3);

  ctx.save();
  ctx.beginPath();
  // Tall vertical clip window preserves Tamil and Devanagari upper/lower vowel marks
  ctx.rect(x - 2, y - 38, maxWidth + 4, 76);
  ctx.clip();
  ctx.fillText(text, x - offset, y);
  if (!reducedMotion) {
    ctx.fillText(text, x - offset + width + gapPx, y);
  }
  ctx.restore();
}

/**
 * Pre-renders a subtle LED pixel louver mask once so per-frame redraws
 * preserve fine Tamil and Devanagari ligature strokes without breaking curves.
 */
function buildLedDotMatrixMask(width: number, height: number): HTMLCanvasElement {
  const [maskCanvas, mctx] = makeCanvas(width, height);
  mctx.clearRect(0, 0, width, height);

  const pitch = 6;
  mctx.fillStyle = "rgba(4, 3, 2, 0.15)";
  for (let x = 0; x < width; x += pitch) {
    mctx.fillRect(x, 0, 1, height);
  }
  for (let y = 0; y < height; y += pitch) {
    mctx.fillRect(0, y, width, 1);
  }

  return maskCanvas;
}

export interface PlatformLedRenderer {
  texture: THREE.CanvasTexture;
  renderFrame: (
    form: AnnouncementForm,
    activeSectionId: Language | "ad" | null,
    anim: LedAnimationState,
  ) => number;
  dispose: () => void;
}

/**
 * Persistent high-performance 2D-canvas renderer driving a single shared Three.js CanvasTexture.
 * Supports smooth horizontal scrolling, blinking status indicators, subtle LED voltage flicker,
 * transition cross-fade, and live Tamil / Hindi / English synchronization.
 */
export function createPlatformLedRenderer(maxAnisotropy: number): PlatformLedRenderer {
  const [canvas, ctx] = makeCanvas(LED_CANVAS_WIDTH, LED_CANVAS_HEIGHT);
  const dotMask = buildLedDotMatrixMask(LED_CANVAS_WIDTH, LED_CANVAS_HEIGHT);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;

  const renderFrame = (
    form: AnnouncementForm,
    activeSectionId: Language | "ad" | null,
    anim: LedAnimationState,
  ): number => {
    const W = LED_CANVAS_WIDTH;
    const H = LED_CANVAS_HEIGHT;
    const fontsReady = anim.fontsReady !== false;
    const flicker = computeLedFlickerFactor(anim.elapsedSeconds, anim.reducedMotion);

    // 1. Matte black LED display cabinet interior
    ctx.fillStyle = "#060503";
    ctx.fillRect(0, 0, W, H);
    configureComplexScriptContext(ctx);

    if (!fontsReady) {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = anim.fontError ? "#f87171" : "#fbbf24";
      ctx.font = `700 28px "${LED_FONT_FAMILIES.en}", "IBM Plex Mono", monospace`;
      ctx.fillText(
        anim.fontError
          ? "FONT LOAD ERROR · CHECK LED DISPLAY FONTS"
          : "INITIALIZING LED DISPLAY FONTS...",
        W / 2,
        H / 2,
      );
      ctx.drawImage(dotMask, 0, 0);
      ctx.strokeStyle = "#3e4659";
      ctx.lineWidth = 10;
      ctx.strokeRect(5, 5, W - 10, H - 10);
      texture.needsUpdate = true;
      return flicker;
    }

    const displayLang = resolveLedDisplayLanguage(
      form.languages,
      activeSectionId,
      anim.elapsedSeconds,
      anim.ledCycleSec,
    );
    const data = formatStationLedBoardData(form, displayLang, activeSectionId);
    const blinkOn = data.shouldBlinkStatus
      ? computeLedBlinkOn(anim.elapsedSeconds, anim.reducedMotion)
      : true;
    const fadeAlpha =
      anim.reducedMotion || anim.transitionProgress >= 1
        ? 1
        : 0.55 + 0.45 * anim.transitionProgress;

    ctx.save();
    ctx.globalAlpha = fadeAlpha * Math.min(1, flicker);

    // 2. Top Header Strip: Train Number + Train Name (scrolling if long) + Language & Schedule
    ctx.fillStyle = "rgba(255, 175, 25, 0.08)";
    ctx.fillRect(18, 16, W - 36, 114);
    ctx.strokeStyle = "rgba(255, 184, 38, 0.45)";
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 16, W - 36, 114);

    // Train Number highlight box on board
    ctx.fillStyle = "rgba(255, 176, 26, 0.16)";
    ctx.fillRect(32, 30, 178, 86);
    ctx.strokeStyle = "#ffd15c";
    ctx.lineWidth = 2.5;
    ctx.strokeRect(32, 30, 178, 86);

    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.shadowColor = "rgba(255, 184, 28, 0.55)";
    ctx.shadowBlur = 4;
    ctx.fillStyle = "#ffe169";
    ctx.font = `700 48px "${LED_FONT_FAMILIES.en}", "IBM Plex Mono", monospace`;
    ctx.fillText(data.trainNumber, 121, 74);

    // Train Name (large high-contrast LED header, clipped horizontal scroll when long)
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffec9e";
    ctx.shadowBlur = 3;
    ctx.font = scriptFontStack(data.language, 700, data.language === "en" ? 42 : 40);
    drawScrollingLine(
      ctx,
      data.trainName,
      228,
      54,
      556,
      anim.elapsedSeconds,
      anim.reducedMotion,
      56,
    );

    // Sub-row in header: Schedule time + traditional railway attention notice
    ctx.shadowBlur = 2;
    ctx.fillStyle = "#fbbf24";
    const metaSub = [data.scheduleText, data.demoNotice].filter(Boolean).join("  ·  ");
    let metaSubSize = 20;
    for (let s = 20; s >= 15; s -= 1) {
      ctx.font = scriptFontStack(data.language, 600, s);
      metaSubSize = s;
      if (ctx.measureText(metaSub).width <= 576) break;
    }
    ctx.font = scriptFontStack(data.language, 600, metaSubSize);
    drawScrollingLine(ctx, metaSub, 228, 102, 576, anim.elapsedSeconds, anim.reducedMotion, 46);

    // Right side of header: Active Display Language badge + PA Live indicator
    ctx.textAlign = "right";
    ctx.fillStyle = data.speakingTag ? "#fb923c" : "#ffd15c";
    ctx.font = scriptFontStack(data.language, 700, 23);
    ctx.fillText(data.languageTag, W - 32, 54);
    if (data.speakingTag) {
      ctx.fillStyle = blinkOn ? "#ffe169" : "#d97706";
      ctx.font = scriptFontStack(data.language, 700, 20);
      ctx.fillText(`● ${data.speakingTag}`, W - 32, 100);
    }

    // 3. Middle Route Block: FROM / TO + VIA (dynamically spaced so Tamil/Hindi labels never collide)
    ctx.strokeStyle = "rgba(255, 180, 32, 0.35)";
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 144, W - 36, 184);

    const fromPrefix = `${data.fromLabel}:`;
    const toPrefix = `${data.toLabel}:`;
    ctx.textAlign = "left";
    ctx.shadowBlur = 2;
    ctx.font = scriptFontStack(data.language, 600, data.language === "en" ? 24 : 22);
    const prefixMaxWidth = Math.max(
      ctx.measureText(fromPrefix).width,
      ctx.measureText(toPrefix).width,
    );
    const labelColX = Math.max(
      data.language === "en" ? 136 : 204,
      34 + Math.ceil(prefixMaxWidth) + 20,
    );

    // FROM row
    ctx.fillStyle = "#fbbf24";
    ctx.fillText(fromPrefix, 34, 178);
    ctx.fillStyle = "#ffe894";
    ctx.shadowBlur = 3;
    ctx.font = scriptFontStack(data.language, 700, data.language === "en" ? 36 : 36);
    drawScrollingLine(
      ctx,
      data.origin,
      labelColX,
      178,
      W - labelColX - 36,
      anim.elapsedSeconds,
      anim.reducedMotion,
      48,
    );

    // TO row
    ctx.shadowBlur = 2;
    ctx.fillStyle = "#fbbf24";
    ctx.font = scriptFontStack(data.language, 600, data.language === "en" ? 24 : 22);
    ctx.fillText(toPrefix, 34, 232);
    ctx.fillStyle = "#ffe894";
    ctx.shadowBlur = 3;
    ctx.font = scriptFontStack(data.language, 700, data.language === "en" ? 36 : 36);
    drawScrollingLine(
      ctx,
      data.destination,
      labelColX,
      232,
      W - labelColX - 36,
      anim.elapsedSeconds,
      anim.reducedMotion,
      48,
    );

    // VIA / COACHES scrolling ticker row
    ctx.fillStyle = "rgba(255, 170, 24, 0.08)";
    ctx.fillRect(26, 266, W - 52, 50);
    ctx.shadowBlur = 2;
    ctx.fillStyle = "#fb923c";
    ctx.font = scriptFontStack(data.language, 700, 22);
    const showViaPrefix = data.hasVia || !data.coachesSummary;
    const tickerLabel = showViaPrefix ? `${data.viaLabel}:` : "";
    const tickerLabelW = tickerLabel ? ctx.measureText(tickerLabel).width : 0;
    if (tickerLabel) {
      ctx.fillText(tickerLabel, 36, 291);
    }

    const tickerBody = data.coachesSummary
      ? [data.hasVia ? data.viaText : "", data.coachesSummary].filter(Boolean).join("   ·   ")
      : data.hasVia
        ? data.viaText
        : "---";
    const viaStartX = showViaPrefix ? Math.max(108, 36 + Math.ceil(tickerLabelW) + 16) : 36;
    ctx.fillStyle = "#fef08a";
    ctx.shadowBlur = 2;
    ctx.font = scriptFontStack(data.language, 600, 25);
    drawScrollingLine(
      ctx,
      tickerBody,
      viaStartX,
      291,
      W - viaStartX - 36,
      anim.elapsedSeconds,
      anim.reducedMotion,
      62,
    );

    // 4. Bottom Status + Highlighted Platform Number Section
    const statusBoxW = 736;
    const pfBoxX = 18 + statusBoxW + 16;
    const pfBoxW = W - pfBoxX - 18;

    // Status panel (left)
    const toneColor = TONE_HEX[data.tone];
    ctx.fillStyle = "rgba(18, 12, 5, 0.94)";
    ctx.fillRect(18, 342, statusBoxW, 152);
    ctx.strokeStyle = blinkOn ? toneColor : "rgba(255, 180, 32, 0.45)";
    ctx.lineWidth = 3;
    ctx.strokeRect(18, 342, statusBoxW, 152);

    // Blinking circular LED status beacon
    ctx.save();
    ctx.beginPath();
    ctx.arc(54, 396, 13, 0, Math.PI * 2);
    ctx.fillStyle = blinkOn ? toneColor : "rgba(120, 80, 20, 0.35)";
    ctx.shadowColor = toneColor;
    ctx.shadowBlur = blinkOn ? 14 : 0;
    ctx.fill();
    ctx.restore();

    ctx.textAlign = "left";
    ctx.shadowBlur = 2;
    ctx.fillStyle = "#fbbf24";
    ctx.font = scriptFontStack(data.language, 600, 22);
    ctx.fillText(data.statusLabel, 82, 376);

    ctx.fillStyle = blinkOn ? toneColor : "rgba(251, 191, 36, 0.55)";
    ctx.shadowColor = toneColor;
    ctx.shadowBlur = blinkOn ? 6 : 1;
    const statusMaxW = statusBoxW - 102;
    const baseStatusSize = data.language === "en" ? 38 : 35;
    ctx.font = scriptFontStack(data.language, 700, baseStatusSize);
    if (ctx.measureText(data.statusText).width > statusMaxW) {
      ctx.font = scriptFontStack(data.language, 700, 30);
    }
    drawScrollingLine(
      ctx,
      data.statusText,
      82,
      430,
      statusMaxW,
      anim.elapsedSeconds,
      anim.reducedMotion,
      46,
    );

    if (data.delayText) {
      ctx.fillStyle = "#ff8585";
      ctx.font = scriptFontStack(data.language, 700, 22);
      ctx.fillText(data.delayText, 82, 470);
    }

    // Highlighted Platform Number Box (right)
    const pfGlow = data.platformText !== "--";
    ctx.fillStyle = pfGlow ? "rgba(255, 178, 28, 0.20)" : "rgba(40, 28, 12, 0.55)";
    ctx.fillRect(pfBoxX, 342, pfBoxW, 152);
    ctx.strokeStyle = pfGlow ? "#ffd15c" : "#785828";
    ctx.lineWidth = 3.5;
    ctx.strokeRect(pfBoxX, 342, pfBoxW, 152);

    ctx.textAlign = "center";
    ctx.shadowBlur = 2;
    ctx.fillStyle = "#fbbf24";
    ctx.font = scriptFontStack(data.language, 700, data.language === "en" ? 22 : 20);
    ctx.fillText(data.platformLabel, pfBoxX + pfBoxW / 2, 374);

    ctx.fillStyle = pfGlow ? "#ffe885" : "#a17c3c";
    ctx.shadowColor = "rgba(255, 196, 45, 0.65)";
    ctx.shadowBlur = pfGlow ? 10 : 0;
    ctx.font = `700 80px "${LED_FONT_FAMILIES.en}", "IBM Plex Mono", monospace`;
    ctx.fillText(data.platformText, pfBoxX + pfBoxW / 2, 440);

    ctx.restore();

    // 5. Composite subtle dot-matrix pixel louver mask & outer metallic bezel
    ctx.drawImage(dotMask, 0, 0);

    ctx.strokeStyle = "#3e4659";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, W - 10, H - 10);
    ctx.strokeStyle = "#64708a";
    ctx.lineWidth = 2;
    ctx.strokeRect(12, 12, W - 24, H - 24);

    texture.needsUpdate = true;
    return flicker;
  };

  return {
    texture,
    renderFrame,
    dispose: () => {
      texture.dispose();
    },
  };
}

/** Indian Railways yellow-and-black trilingual station nameboard texture (high-DPI 1024x320). */
export function createTrilingualBoardTexture(
  station: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 320);
  const payload = formatTrilingualBoardPayload(station);
  configureComplexScriptContext(ctx);

  ctx.fillStyle = "#eab308";
  ctx.fillRect(0, 0, 1024, 320);

  ctx.strokeStyle = "#161a24";
  ctx.lineWidth = 12;
  ctx.strokeRect(10, 10, 1004, 300);

  ctx.strokeStyle = "rgba(22, 26, 36, 0.35)";
  ctx.lineWidth = 4;
  ctx.strokeRect(26, 26, 972, 268);

  ctx.fillStyle = "#12151e";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (payload.hasNative) {
    ctx.font = `700 48px "${LED_FONT_FAMILIES.ta}", "Noto Sans Tamil", sans-serif`;
    ctx.fillText(payload.tamil, 512, 82);
    ctx.font = `700 48px "${LED_FONT_FAMILIES.hi}", "Noto Sans Devanagari", sans-serif`;
    ctx.fillText(payload.hindi, 512, 162);
    ctx.font = `700 50px "${LED_FONT_FAMILIES.en}", "IBM Plex Mono", sans-serif`;
    ctx.fillText(payload.english, 512, 244);
  } else {
    ctx.font = `700 66px "${LED_FONT_FAMILIES.en}", "IBM Plex Mono", sans-serif`;
    ctx.fillText(payload.english, 512, 164);
  }

  return finalizeSrgbTexture(canvas, maxAnisotropy);
}

/** Legacy static snapshot helper preserved for unit tests & one-off texture generation. */
export function createPlatformLedTexture(
  form: AnnouncementForm,
  activeSectionId: Language | "ad" | null,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const renderer = createPlatformLedRenderer(maxAnisotropy);
  renderer.renderFrame(form, activeSectionId, {
    elapsedSeconds: 0,
    transitionProgress: 1,
    reducedMotion: true,
  });
  return renderer.texture;
}

/** Locomotive side & front train numberplate texture. */
export function createLocoNumberplateTexture(
  trainNumber: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 80);
  ctx.fillStyle = "#991b1b";
  ctx.fillRect(0, 0, 256, 80);
  ctx.strokeStyle = "#f5ead4";
  ctx.lineWidth = 5;
  ctx.strokeRect(5, 5, 246, 70);

  ctx.fillStyle = "#fff7e6";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 36px "${LED_FONT_FAMILIES.en}", "IBM Plex Mono", monospace`;
  ctx.fillText((trainNumber || "12634").slice(0, 6), 128, 42);

  return finalizeSrgbTexture(canvas, maxAnisotropy);
}

/** Coach designation badge texture (e.g. "3·S1"). */
export function createCoachBadgeTexture(
  index: number,
  code: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 80);
  ctx.fillStyle = "#110d08";
  ctx.fillRect(0, 0, 256, 80);
  ctx.strokeStyle = "#fbbf24";
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 72);

  ctx.fillStyle = "#fbbf24";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 32px "${LED_FONT_FAMILIES.en}", "IBM Plex Mono", monospace`;
  ctx.fillText(formatCoachBadgeLabel(index, code), 128, 42);

  return finalizeSrgbTexture(canvas, maxAnisotropy);
}
