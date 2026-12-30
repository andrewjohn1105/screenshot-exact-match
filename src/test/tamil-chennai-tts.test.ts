import { describe, expect, it, vi } from "vitest";

import {
  ANNOUNCEMENT_TYPES,
  generateAnnouncement,
  getOrderedLanguages,
} from "@/lib/railkural/announcements";
import { formatAnnouncementTextExport } from "@/lib/railkural/export";
import {
  applyTamilChennaiTtsReplacement,
  prepareSpeechTextForTts,
  prepareStationForSpeech,
} from "@/lib/railkural/pronunciation";
import { DEFAULT_FORM, localizeName, SAMPLE_TRAINS } from "@/lib/railkural/sample-data";
import { handleTtsPostRequest, SARVAM_TTS_ENDPOINT } from "@/lib/railkural/sarvam.server";
import { fetchSarvamSpeech } from "@/lib/railkural/speech-engine";
import type { AnnouncementForm, HistoryEntry } from "@/lib/railkural/types";

const STANDALONE_CHENNAI_RE = /\bChennai\b(?!யில்)/gi;

function makeAudioResponse(): Response {
  const bytes = Uint8Array.from([82, 73, 70, 70, 1, 2, 3, 4]);
  return new Response(bytes, {
    status: 200,
    headers: { "Content-Type": "audio/wav" },
  });
}

describe("Tamil TTS Chennai -> Chennaiயில் replacement", () => {
  it("replaces every standalone occurrence of Chennai with Chennaiயில் across all announcement types and route positions", () => {
    for (const type of ANNOUNCEMENT_TYPES) {
      const originForm: AnnouncementForm = {
        ...DEFAULT_FORM,
        type: type.id,
        trainNumber: "12637",
        trainName: "Pandian Express",
        station: "Chennai",
        destination: "Madurai",
        via: "Villupuram, Dindigul",
        languages: ["ta", "hi", "en"],
        delayMinutes: "25",
        coaches: "SLR, GS, S1, S2, A1, SLR",
      };
      const originScript = generateAnnouncement(originForm);
      const originTaDisplay = originScript.sections.find((s) => s.id === "ta")?.text ?? "";
      expect(originTaDisplay).toContain("Chennai நிலையத்தில் இருந்து");
      expect(originTaDisplay).not.toContain("Chennaiயில்");

      const originTaTts = prepareSpeechTextForTts(originTaDisplay, "ta-IN");
      expect(originTaTts).toContain("Chennaiயில் இருந்து");
      expect(originTaTts).not.toContain("Chennaiயில் நிலையத்தில்");
      expect(originTaTts.match(STANDALONE_CHENNAI_RE)).toBeNull();

      const destForm: AnnouncementForm = {
        ...originForm,
        station: "Madurai",
        destination: "Chennai",
        via: "Dindigul, Villupuram",
      };
      const destTaDisplay =
        generateAnnouncement(destForm).sections.find((s) => s.id === "ta")?.text ?? "";
      expect(destTaDisplay).toContain("Chennai வரை செல்லும்");
      expect(destTaDisplay).not.toContain("Chennaiயில்");

      const destTaTts = prepareSpeechTextForTts(destTaDisplay, "ta-IN");
      expect(destTaTts).toContain("Chennaiயில் வரை செல்லும்");
      expect(destTaTts.match(STANDALONE_CHENNAI_RE)).toBeNull();

      const viaForm: AnnouncementForm = {
        ...originForm,
        station: "Tambaram",
        destination: "Kanyakumari",
        via: "Chennai, Villupuram",
      };
      const viaTaDisplay =
        generateAnnouncement(viaForm).sections.find((s) => s.id === "ta")?.text ?? "";
      expect(viaTaDisplay).toContain("Chennai,");
      expect(viaTaDisplay).not.toContain("Chennaiயில்");

      const viaTaTts = prepareSpeechTextForTts(viaTaDisplay, "ta-IN");
      expect(viaTaTts).toContain("Chennaiயில்,");
      expect(viaTaTts.match(STANDALONE_CHENNAI_RE)).toBeNull();
    }
  });

  it("replaces repeated, case-variant, and station-level occurrences while staying strictly idempotent", () => {
    expect(prepareSpeechTextForTts("Chennai நிலையத்தில் இருந்து", "ta-IN")).toBe("Chennaiயில் இருந்து");
    expect(prepareSpeechTextForTts("chennai நிலையத்தில் இருந்து", "ta-IN")).toBe("Chennaiயில் இருந்து");
    expect(prepareSpeechTextForTts("CHENNAI நிலையத்தில் இருந்து", "ta-IN")).toBe("Chennaiயில் இருந்து");
    expect(prepareSpeechTextForTts("Chennaiயில் நிலையத்தில் இருந்து", "ta-IN")).toBe(
      "Chennaiயில் இருந்து",
    );

    const repeated =
      "Chennai நிலையத்தில் இருந்து, chennai வழியாக CHENNAI நிலையத்தில் இருந்து Chennai வரை செல்லும் Chennai Express.";
    const spoken = prepareSpeechTextForTts(repeated, "ta-IN");
    expect(spoken).toBe(
      "Chennaiயில் இருந்து, Chennaiயில் வழியாக Chennaiயில் இருந்து Chennaiயில் வரை செல்லும் Chennaiயில் Express.",
    );
    expect(spoken).not.toContain("நிலையத்தில்");
    expect(spoken.match(STANDALONE_CHENNAI_RE)).toBeNull();

    // Idempotent: re-running must never produce Chennaiயில்யில்
    expect(prepareSpeechTextForTts(spoken, "ta-IN")).toBe(spoken);
    expect(prepareSpeechTextForTts("Chennaiயில் இருந்து", "ta-IN")).toBe("Chennaiயில் இருந்து");
    expect(applyTamilChennaiTtsReplacement("Chennaiயில் மற்றும் Chennai")).toBe(
      "Chennaiயில் மற்றும் Chennaiயில்",
    );
    expect(applyTamilChennaiTtsReplacement("Chennai நிலையத்தில்")).toBe("Chennaiயில்");
    expect(prepareStationForSpeech("Chennai", "ta")).toBe("Chennaiயில்");
    expect(prepareStationForSpeech("Chennai Jn", "ta")).toBe("Chennaiயில் ஜங்ஷன்");
  });

  it("converts every built-in Tamil Nadu catalogue train originating from Chennai without altering SAMPLE_TRAINS", () => {
    const chennaiTrains = SAMPLE_TRAINS.filter((train) => train.origin === "Chennai");
    expect(chennaiTrains.length).toBeGreaterThanOrEqual(10);

    for (const train of chennaiTrains) {
      expect(train.origin).toBe("Chennai");
      const form: AnnouncementForm = {
        ...DEFAULT_FORM,
        trainNumber: train.number,
        trainName: train.name,
        station: train.origin,
        destination: train.destination,
        via: train.via.join(", "),
        platform: train.platform ?? 1,
        languages: ["ta", "hi", "en"],
      };
      const taDisplay = generateAnnouncement(form).sections.find((s) => s.id === "ta")?.text ?? "";
      expect(taDisplay).toContain("Chennai");
      expect(taDisplay).not.toContain("Chennaiயில்");

      const taTts = prepareSpeechTextForTts(taDisplay, "ta-IN");
      expect(taTts).toContain("Chennaiயில்");
      expect(taTts.match(STANDALONE_CHENNAI_RE)).toBeNull();
    }
  });

  it("preserves native Tamil names for specific Chennai terminals and leaves display text, localizeName, Hindi, English, and .txt exports untouched", () => {
    expect(prepareStationForSpeech("Chennai Egmore", "ta")).toBe("சென்னை எழும்பூர்");
    expect(prepareStationForSpeech("Chennai Central", "ta")).toBe("சென்னை சென்ட்ரல்");
    expect(prepareStationForSpeech("Chennai Beach", "ta")).toBe("சென்னை கடற்கரை");
    expect(prepareSpeechTextForTts("Chennai Egmore நிலையத்தில் இருந்து", "ta-IN")).toBe(
      "சென்னை எழும்பூரில் இருந்து",
    );

    const form: AnnouncementForm = {
      ...DEFAULT_FORM,
      trainNumber: "12673",
      trainName: "Cheran Express",
      station: "Chennai",
      destination: "Coimbatore",
      via: "Katpadi, Salem",
      languages: ["ta", "hi", "en"],
    };
    const script = generateAnnouncement(form);
    const taSection = script.sections.find((s) => s.id === "ta")?.text ?? "";
    const hiSection = script.sections.find((s) => s.id === "hi")?.text ?? "";
    const enSection = script.sections.find((s) => s.id === "en")?.text ?? "";

    expect(localizeName("Chennai", "ta")).toBe("Chennai");
    expect(taSection).not.toContain("Chennaiயில்");
    expect(hiSection).toContain("Chennai से");
    expect(hiSection).not.toContain("Chennaiயில்");
    expect(enSection).toContain("from Chennai to Coimbatore");
    expect(enSection).not.toContain("Chennaiயில்");

    expect(prepareSpeechTextForTts(hiSection, "hi-IN")).not.toContain("Chennaiயில்");
    expect(prepareSpeechTextForTts(hiSection, "hi-IN")).toContain("Chennai से");
    expect(prepareSpeechTextForTts(enSection, "en-IN")).not.toContain("Chennaiயில்");
    expect(prepareSpeechTextForTts(enSection, "en-IN")).toContain("from Chennai to Coimbatore");

    const historyEntry: HistoryEntry = {
      id: "txt-export-chennai-test",
      createdAt: Date.now(),
      form,
      script,
    };
    const exportedText = formatAnnouncementTextExport(historyEntry);
    expect(exportedText).toContain("Chennai");
    expect(exportedText).not.toContain("Chennaiயில்");

    expect(getOrderedLanguages(["en", "ta", "hi"])).toEqual(["ta", "hi", "en"]);
  });

  it("sends Chennaiயில் to /api/tts for Tamil and applies the same rule server-side before Sarvam AI TTS with locked voice settings", async () => {
    const clientCalls: Array<{ text: string; languageCode: string }> = [];
    const clientFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      clientCalls.push(JSON.parse(String(init?.body)) as { text: string; languageCode: string });
      return makeAudioResponse();
    }) as unknown as typeof fetch;

    await fetchSarvamSpeech({
      text: "பயணிகளின் கனிவான கவனத்திற்கு. Chennai நிலையத்தில் இருந்து, Chennai வழியாக மதுரை.",
      languageCode: "ta-IN",
      voice: "female",
      fetchImpl: clientFetch,
      useCache: false,
    });
    await fetchSarvamSpeech({
      text: "Chennai से Madurai जाने वाली।",
      languageCode: "hi-IN",
      voice: "female",
      fetchImpl: clientFetch,
      useCache: false,
    });
    await fetchSarvamSpeech({
      text: "Train from Chennai to Madurai.",
      languageCode: "en-IN",
      voice: "female",
      fetchImpl: clientFetch,
      useCache: false,
    });

    expect(clientCalls[0]?.text).toContain("Chennaiயில் இருந்து");
    expect(clientCalls[0]?.text).not.toContain("Chennaiயில் நிலையத்தில்");
    expect(clientCalls[0]?.text).toContain("Chennaiயில் வழியாக");
    expect(clientCalls[0]?.text.match(STANDALONE_CHENNAI_RE)).toBeNull();
    expect(clientCalls[1]?.text).toContain("Chennai से");
    expect(clientCalls[1]?.text).not.toContain("Chennaiயில்");
    expect(clientCalls[2]?.text).toContain("from Chennai to Madurai");
    expect(clientCalls[2]?.text).not.toContain("Chennaiயில்");

    const sampleWavBytes = Uint8Array.from([82, 73, 70, 70, 1, 2, 3, 4]);
    const base64Audio = Buffer.from(sampleWavBytes).toString("base64");
    const upstreamFetch = vi.fn(async () => {
      return new Response(JSON.stringify({ request_id: "req-ta-chennai", audios: [base64Audio] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const response = await handleTtsPostRequest(
      new Request("http://localhost:3000/api/tts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          text: "Chennai நிலையத்தில் இருந்து, Chennai வரை செல்லும்.",
          languageCode: "ta-IN",
        }),
      }),
      { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: upstreamFetch },
    );

    expect(response.status).toBe(200);
    const [calledUrl, init] = (upstreamFetch as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0] as [string, RequestInit];
    expect(calledUrl).toBe(SARVAM_TTS_ENDPOINT);
    const sentPayload = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(sentPayload["text"]).toBe("Chennaiயில் இருந்து, Chennaiயில் வரை செல்லும்.");
    expect(String(sentPayload["text"])).not.toContain("நிலையத்தில்");
    expect(String(sentPayload["text"]).match(STANDALONE_CHENNAI_RE)).toBeNull();
    expect(sentPayload["target_language_code"]).toBe("ta-IN");
    expect(sentPayload["model"]).toBe("bulbul:v3");
    expect(sentPayload["speaker"]).toBe("simran");
    expect(sentPayload["pace"]).toBe(0.9);
    expect(sentPayload["temperature"]).toBe(0.4);
  });
});
