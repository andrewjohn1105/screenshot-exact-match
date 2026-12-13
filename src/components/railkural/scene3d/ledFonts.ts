export type LedFontStatus = "loading" | "ready" | "error";

export interface LedFontLoadResult {
  status: LedFontStatus;
  loadedFamilies: string[];
  tamilSupported: boolean;
  devanagariSupported: boolean;
  englishSupported: boolean;
  error: string | null;
}

export const LED_FONT_FAMILIES = {
  ta: "RailKural Tamil",
  hi: "RailKural Devanagari",
  en: "RailKural Mono",
} as const;

interface BundledFontSpec {
  family: string;
  url: string;
  weight: string;
}

const BUNDLED_LED_FONTS: readonly BundledFontSpec[] = [
  { family: LED_FONT_FAMILIES.ta, url: "/fonts/NotoSansTamil-Regular.ttf", weight: "400" },
  { family: LED_FONT_FAMILIES.ta, url: "/fonts/NotoSansTamil-Bold.ttf", weight: "600" },
  { family: LED_FONT_FAMILIES.ta, url: "/fonts/NotoSansTamil-Bold.ttf", weight: "700" },
  { family: LED_FONT_FAMILIES.hi, url: "/fonts/NotoSansDevanagari-Regular.ttf", weight: "400" },
  { family: LED_FONT_FAMILIES.hi, url: "/fonts/NotoSansDevanagari-Bold.ttf", weight: "600" },
  { family: LED_FONT_FAMILIES.hi, url: "/fonts/NotoSansDevanagari-Bold.ttf", weight: "700" },
  { family: LED_FONT_FAMILIES.en, url: "/fonts/IBMPlexMono-Regular.woff2", weight: "400" },
  { family: LED_FONT_FAMILIES.en, url: "/fonts/IBMPlexMono-SemiBold.woff2", weight: "600" },
  { family: LED_FONT_FAMILIES.en, url: "/fonts/IBMPlexMono-Bold.woff2", weight: "700" },
];

const SCRIPT_VERIFICATION_SAMPLES = {
  ta: {
    family: LED_FONT_FAMILIES.ta,
    text: "பயணிகளின் கனிவான கவனத்திற்கு",
  },
  hi: {
    family: LED_FONT_FAMILIES.hi,
    text: "यात्रीगण कृपया ध्यान दें।",
  },
  en: {
    family: LED_FONT_FAMILIES.en,
    text: "MAY I HAVE YOUR ATTENTION PLEASE",
  },
} as const;

let cachedPromise: Promise<LedFontLoadResult> | null = null;
let currentState: LedFontLoadResult = {
  status: "loading",
  loadedFamilies: [],
  tamilSupported: false,
  devanagariSupported: false,
  englishSupported: false,
  error: null,
};

export function getLedFontState(): LedFontLoadResult {
  return currentState;
}

export function resetLedFontLoaderForTests(): void {
  cachedPromise = null;
  currentState = {
    status: "loading",
    loadedFamilies: [],
    tamilSupported: false,
    devanagariSupported: false,
    englishSupported: false,
    error: null,
  };
}

/**
 * Verifies on an actual 2D canvas that complex-script glyphs draw visible pixels
 * and shape cleanly (instead of empty glyphs or missing font fallback).
 */
export function verifyCanvasGlyphRendering(family: string, text: string): boolean {
  if (typeof document === "undefined") return false;
  const canvas = document.createElement("canvas");
  canvas.width = 560;
  canvas.height = 72;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = `700 28px "${family}"`;
  const metrics = ctx.measureText(text);
  if (!(metrics.width > 12)) {
    canvas.width = 0;
    canvas.height = 0;
    return false;
  }

  ctx.fillText(text, 8, 36);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let inkedPixels = 0;
  for (let i = 3; i < data.length; i += 4) {
    if ((data[i] ?? 0) > 24) {
      inkedPixels += 1;
      if (inkedPixels >= 40) break;
    }
  }

  canvas.width = 0;
  canvas.height = 0;
  return inkedPixels >= 40;
}

async function loadFontsInternal(): Promise<LedFontLoadResult> {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof FontFace === "undefined" ||
    !document.fonts
  ) {
    currentState = {
      status: "error",
      loadedFamilies: [],
      tamilSupported: false,
      devanagariSupported: false,
      englishSupported: false,
      error: "Browser FontFace API unavailable in this environment.",
    };
    return currentState;
  }

  try {
    const loadedFaces = await Promise.all(
      BUNDLED_LED_FONTS.map(async (spec) => {
        const face = new FontFace(spec.family, `url("${spec.url}")`, {
          weight: spec.weight,
          style: "normal",
          display: "block",
        });
        const resolved = await face.load();
        document.fonts.add(resolved);
        return spec.family;
      }),
    );

    await document.fonts.ready;

    await Promise.all([
      document.fonts.load(
        `700 32px "${LED_FONT_FAMILIES.ta}"`,
        SCRIPT_VERIFICATION_SAMPLES.ta.text,
      ),
      document.fonts.load(
        `700 32px "${LED_FONT_FAMILIES.hi}"`,
        SCRIPT_VERIFICATION_SAMPLES.hi.text,
      ),
      document.fonts.load(
        `700 32px "${LED_FONT_FAMILIES.en}"`,
        SCRIPT_VERIFICATION_SAMPLES.en.text,
      ),
    ]);

    const tamilChecked = document.fonts.check(
      `700 32px "${LED_FONT_FAMILIES.ta}"`,
      SCRIPT_VERIFICATION_SAMPLES.ta.text,
    );
    const devanagariChecked = document.fonts.check(
      `700 32px "${LED_FONT_FAMILIES.hi}"`,
      SCRIPT_VERIFICATION_SAMPLES.hi.text,
    );
    const englishChecked = document.fonts.check(
      `700 32px "${LED_FONT_FAMILIES.en}"`,
      SCRIPT_VERIFICATION_SAMPLES.en.text,
    );

    const tamilSupported =
      tamilChecked &&
      verifyCanvasGlyphRendering(LED_FONT_FAMILIES.ta, SCRIPT_VERIFICATION_SAMPLES.ta.text);
    const devanagariSupported =
      devanagariChecked &&
      verifyCanvasGlyphRendering(LED_FONT_FAMILIES.hi, SCRIPT_VERIFICATION_SAMPLES.hi.text);
    const englishSupported =
      englishChecked &&
      verifyCanvasGlyphRendering(LED_FONT_FAMILIES.en, SCRIPT_VERIFICATION_SAMPLES.en.text);

    if (!tamilSupported || !devanagariSupported || !englishSupported) {
      const missing = [
        !tamilSupported ? "Tamil (Noto Sans Tamil)" : null,
        !devanagariSupported ? "Devanagari (Noto Sans Devanagari)" : null,
        !englishSupported ? "English (IBM Plex Mono)" : null,
      ]
        .filter(Boolean)
        .join(", ");
      const errMsg = `LED font glyph verification failed for: ${missing}`;
      console.error("[RailKural LED Fonts]", errMsg);
      currentState = {
        status: "error",
        loadedFamilies: Array.from(new Set(loadedFaces)),
        tamilSupported,
        devanagariSupported,
        englishSupported,
        error: errMsg,
      };
      return currentState;
    }

    currentState = {
      status: "ready",
      loadedFamilies: Array.from(new Set(loadedFaces)),
      tamilSupported,
      devanagariSupported,
      englishSupported,
      error: null,
    };
    return currentState;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("[RailKural LED Fonts] Failed to load bundled fonts:", detail);
    currentState = {
      status: "error",
      loadedFamilies: [],
      tamilSupported: false,
      devanagariSupported: false,
      englishSupported: false,
      error: detail,
    };
    return currentState;
  }
}

export function ensureLedFontsLoaded(): Promise<LedFontLoadResult> {
  if (!cachedPromise) {
    currentState = {
      ...currentState,
      status: "loading",
      error: null,
    };
    cachedPromise = loadFontsInternal().then((result) => {
      if (result.status === "error") {
        // Allow future retry if transient load failed
        cachedPromise = null;
      }
      return result;
    });
  }
  return cachedPromise;
}
