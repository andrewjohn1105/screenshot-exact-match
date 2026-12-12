import { describe, expect, it } from "vitest";

import { generateAnnouncement, validateForm } from "@/lib/railkural/announcements";
import { DEFAULT_FORM } from "@/lib/railkural/sample-data";
import type { AnnouncementForm } from "@/lib/railkural/types";

const base: AnnouncementForm = {
  ...DEFAULT_FORM,
  trainNumber: "12631",
  trainName: "Nellai Express",
  station: "Chennai Egmore",
  destination: "Tirunelveli",
  via: "Tambaram, Madurai",
  platform: 5,
  languages: ["en"],
  playAd: false,
};

describe("announcement script", () => {
  it("writes an arriving announcement from the entered details", () => {
    const script = generateAnnouncement({ ...base, type: "arriving" });
    expect(script.fullText).toBe(
      "May I have your attention please. Train number one two six three one, Nellai Express, to Tirunelveli via Tambaram and Madurai, is arriving shortly at Chennai Egmore on platform number five.",
    );
  });

  it("states the delay for a late train and never mentions a platform when cancelled", () => {
    expect(generateAnnouncement({ ...base, type: "late", delayMinutes: "45" }).fullText).toContain(
      "running late by 45 minutes",
    );
    const cancelled = generateAnnouncement({ ...base, type: "cancelled" }).fullText;
    expect(cancelled).toContain("has been cancelled");
    expect(cancelled).not.toContain("platform");
  });

  it("produces one section per chosen language, with the advertisement first", () => {
    const script = generateAnnouncement({ ...base, type: "departing", languages: ["hi", "ta", "en"], playAd: true });
    expect(script.sections.map((section) => section.id)).toEqual(["ad", "ta", "en", "hi"]);
    expect(script.sections[1]?.text).toContain("நெல்லை எக்ஸ்பிரஸ்");
    expect(script.sections[3]?.text).toContain("प्लेटफ़ॉर्म क्रमांक पांच");
  });
});

describe("form validation", () => {
  it("accepts the demo train", () => {
    expect(validateForm({ ...base, type: "arriving" })).toEqual({});
  });

  it("accepts custom train numbers with four to six digits and reads every digit separately", () => {
    for (const number of ["1234", "12345", "123456"]) {
      expect(validateForm({ ...base, trainNumber: number })).toEqual({});
      expect(generateAnnouncement({ ...base, trainNumber: number }).fullText).toContain(
        [...number]
          .map((digit) => ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"][Number(digit)])
          .join(" "),
      );
    }
  });

  it("rejects train numbers outside the four-to-six digit range", () => {
    expect(validateForm({ ...base, trainNumber: "123" })).toHaveProperty("trainNumber");
    expect(validateForm({ ...base, trainNumber: "1234567" })).toHaveProperty("trainNumber");
  });

  it("rejects a bad train number, a missing platform and no language", () => {
    const errors = validateForm({ ...base, type: "arriving", trainNumber: "126", platform: null, languages: [] });
    expect(Object.keys(errors).sort()).toEqual(["languages", "platform", "trainNumber"]);
  });

  it("needs no platform for a cancelled train but needs a delay for a late one", () => {
    expect(validateForm({ ...base, type: "cancelled", platform: null })).toEqual({});
    expect(validateForm({ ...base, type: "late", platform: null, delayMinutes: "" })).toHaveProperty("delayMinutes");
  });
});
