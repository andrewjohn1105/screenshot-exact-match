import { describe, expect, it } from "vitest";

import {
  generateAnnouncement,
  getOrderedLanguages,
  isValidTrainNumber,
  normalizeTrainNumber,
  spellDigits,
  validateForm,
  validateTrainNumber,
} from "@/lib/railkural/announcements";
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
      "May I have your attention please. Train number one two six three one, Nellai Express, from Chennai Egmore to Tirunelveli via Tambaram and Madurai, is arriving shortly on platform number five.",
    );
  });

  it("matches the exact Train 12634 Kanyakumari Superfast Express reference in Tamil -> Hindi -> English order", () => {
    const kanyakumari12634: AnnouncementForm = {
      ...DEFAULT_FORM,
      trainNumber: "12634",
      trainName: "Kanyakumari Superfast Express",
      type: "arriving",
      platform: 3,
      station: "Kanyakumari",
      destination: "Chennai Egmore",
      via: "Nagercoil, Tirunelveli, Madurai, Tiruchchirappalli, Villupuram, Tambaram",
      // Deliberately provide unordered selection to verify mandatory order enforcement
      languages: ["en", "hi", "ta"],
      playAd: false,
    };

    const script = generateAnnouncement(kanyakumari12634);
    expect(script.sections.map((section) => section.id)).toEqual(["ta", "hi", "en"]);

    expect(script.sections[0]?.text).toBe(
      "பயணிகளின் கனிவான கவனத்திற்கு. வண்டி எண் ஒன்று, இரண்டு, ஆறு, மூன்று, நான்கு, கன்னியாகுமரியில் இருந்து, நாகர்கோவில், திருநெல்வேலி, மதுரை, திருச்சிராப்பள்ளி, விழுப்புரம், தாம்பரம் வழியாக சென்னை எழும்பூர் வரை செல்லும் கன்னியாகுமரி சூப்பர் பாஸ்ட் எக்ஸ்பிரஸ். இன்னும் சற்று நேரத்தில் மூன்றாவது நடைமேடைக்கு வந்து சேரும்.",
    );

    expect(script.sections[1]?.text).toBe(
      "यात्रीगण कृपया ध्यान दें। गाड़ी संख्या एक दो छह तीन चार, कन्याकुमारी सुपरफास्ट एक्सप्रेस, कन्याकुमारी से नागरकोविल, तिरुनेलवेली, मदुरै, तिरुच्चिराप्पल्ली, विलुप्पुरम और ताम्बरम होते हुए चेन्नई एगमोर जाने वाली, थोड़ी ही देर में कन्याकुमारी के प्लेटफ़ॉर्म क्रमांक तीन पर आ रही है।",
    );
    expect(script.sections[1]?.text).toContain("कन्याकुमारी के प्लेटफ़ॉर्म क्रमांक तीन पर आ रही है।");

    expect(script.sections[2]?.text).toBe(
      "May I have your attention please. Train number one two six three four, Kanyakumari Superfast Express, from Kanyakumari to Chennai Egmore via Nagercoil, Tirunelveli, Madurai, Tiruchchirappalli, Villupuram and Tambaram, is arriving shortly on platform number three.",
    );
  });

  it("generates dynamic scripts for other trains, types, and missing optional via stations without fabricating details", () => {
    const dynamicDeparting = generateAnnouncement({
      ...DEFAULT_FORM,
      trainNumber: "12636",
      trainName: "Vaigai Express",
      type: "departing",
      platform: 1,
      station: "Madurai",
      destination: "Chennai Egmore",
      via: "",
      languages: ["en", "ta", "hi"],
      playAd: false,
    });

    expect(dynamicDeparting.sections.map((s) => s.id)).toEqual(["ta", "hi", "en"]);
    expect(dynamicDeparting.sections[0]?.text).toContain(
      "மதுரையில் இருந்து, சென்னை எழும்பூர் வரை செல்லும்",
    );
    expect(dynamicDeparting.sections[0]?.text).not.toContain("வழியாக");
    expect(dynamicDeparting.sections[1]?.text).toContain(
      "मदुरै से चेन्नई एगमोर जाने वाली, मदुरै के प्लेटफ़ॉर्म क्रमांक एक से रवाना होने के लिए तैयार है।",
    );
    expect(dynamicDeparting.sections[2]?.text).toContain(
      "from Madurai to Chennai Egmore, is ready to depart from platform number one.",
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

  it("enforces TAMIL -> HINDI -> ENGLISH relative order for partial or full selections with advertisement first", () => {
    expect(getOrderedLanguages(["en", "ta"])).toEqual(["ta", "en"]);
    expect(getOrderedLanguages(["en", "hi"])).toEqual(["hi", "en"]);
    expect(getOrderedLanguages(["hi", "ta"])).toEqual(["ta", "hi"]);

    const script = generateAnnouncement({
      ...base,
      type: "departing",
      languages: ["en", "hi", "ta"],
      playAd: true,
    });
    expect(script.sections.map((section) => section.id)).toEqual(["ad", "ta", "hi", "en"]);
    expect(script.sections[1]?.text).toContain("நெல்லை எக்ஸ்பிரஸ்");
    expect(script.sections[2]?.text).toContain("प्लेटफ़ॉर्म क्रमांक पांच");
    expect(script.sections[3]?.text).toContain("platform number five");
  });

  it("spells train numbers digit by digit in Tamil, Hindi, and English including leading zeros", () => {
    expect(spellDigits("12634", "ta")).toBe("ஒன்று, இரண்டு, ஆறு, மூன்று, நான்கு");
    expect(spellDigits("12634", "hi")).toBe("एक दो छह तीन चार");
    expect(spellDigits("12634", "en")).toBe("one two six three four");
    expect(spellDigits("06001", "ta")).toBe("பூஜ்ஜியம், ஆறு, பூஜ்ஜியம், பூஜ்ஜியம், ஒன்று");
    expect(spellDigits("06001", "hi")).toBe("शून्य छह शून्य शून्य एक");
    expect(spellDigits("06001", "en")).toBe("zero six zero zero one");
  });

  it("generates grammatically accurate Hindi scripts across all announcement types", () => {
    const hiForm: AnnouncementForm = {
      ...base,
      trainNumber: "02631",
      trainName: "Nellai Express",
      station: "Chennai Egmore",
      destination: "Tirunelveli",
      via: "Tambaram, Madurai",
      platform: 5,
      languages: ["hi"],
      playAd: false,
      delayMinutes: "25",
      coaches: "SLR, GS, S1, B1",
    };

    const onPlatform = generateAnnouncement({ ...hiForm, type: "on_platform" }).sections[0]?.text;
    expect(onPlatform).toBe(
      "यात्रीगण कृपया ध्यान दें। गाड़ी संख्या शून्य दो छह तीन एक, नेल्लै एक्सप्रेस, चेन्नई एगमोर से ताम्बरम और मदुरै होते हुए तिरुनेलवेली जाने वाली, प्लेटफ़ॉर्म क्रमांक पांच पर खड़ी है।",
    );

    const arriving = generateAnnouncement({ ...hiForm, type: "arriving" }).sections[0]?.text;
    expect(arriving).toBe(
      "यात्रीगण कृपया ध्यान दें। गाड़ी संख्या शून्य दो छह तीन एक, नेल्लै एक्सप्रेस, चेन्नई एगमोर से ताम्बरम और मदुरै होते हुए तिरुनेलवेली जाने वाली, थोड़ी ही देर में चेन्नई एगमोर के प्लेटफ़ॉर्म क्रमांक पांच पर आ रही है।",
    );

    const departing = generateAnnouncement({ ...hiForm, type: "departing" }).sections[0]?.text;
    expect(departing).toBe(
      "यात्रीगण कृपया ध्यान दें। गाड़ी संख्या शून्य दो छह तीन एक, नेल्लै एक्सप्रेस, चेन्नई एगमोर से ताम्बरम और मदुरै होते हुए तिरुनेलवेली जाने वाली, चेन्नई एगमोर के प्लेटफ़ॉर्म क्रमांक पांच से रवाना होने के लिए तैयार है। यात्रियों से अनुरोध है कि वे अपना स्थान ग्रहण करें।",
    );

    const late = generateAnnouncement({ ...hiForm, type: "late" }).sections[0]?.text;
    expect(late).toBe(
      "यात्रीगण कृपया ध्यान दें। गाड़ी संख्या शून्य दो छह तीन एक, नेल्लै एक्सप्रेस, चेन्नई एगमोर से ताम्बरम और मदुरै होते हुए तिरुनेलवेली जाने वाली, अपने निर्धारित समय से 25 मिनट की देरी से चल रही है। आपको हुई असुविधा के लिए हमें खेद है।",
    );

    const cancelled = generateAnnouncement({ ...hiForm, type: "cancelled" }).sections[0]?.text;
    expect(cancelled).toBe(
      "यात्रीगण कृपया ध्यान दें। गाड़ी संख्या शून्य दो छह तीन एक, नेल्लै एक्सप्रेस, चेन्नई एगमोर से ताम्बरम और मदुरै होते हुए तिरुनेलवेली जाने वाली, आज रद्द कर दी गई है। आपको हुई असुविधा के लिए हमें खेद है।",
    );

    const coachPos = generateAnnouncement({ ...hiForm, type: "coach_position" }).sections[0]?.text;
    expect(coachPos).toBe(
      "यात्रीगण कृपया ध्यान दें। प्लेटफ़ॉर्म क्रमांक पांच पर, चेन्नई एगमोर से ताम्बरम और मदुरै होते हुए तिरुनेलवेली जाने वाली, गाड़ी संख्या शून्य दो छह तीन एक, नेल्लै एक्सप्रेस के डिब्बों की स्थिति इंजन से पीछे की ओर इस प्रकार है: SLR, GS, S1, B1।",
    );
    expect(coachPos).not.toContain("जाने वाली के डिब्बों");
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
          .map(
            (digit) =>
              ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"][
                Number(digit)
              ],
          )
          .join(" "),
      );
    }
  });

  it("accepts leading-zero train numbers without stripping zeros and rejects all-zero or malformed values", () => {
    for (const leadingZero of ["06001", "02631", "00412", " 06001 "]) {
      expect(validateTrainNumber(leadingZero)).toBeUndefined();
      expect(isValidTrainNumber(leadingZero)).toBe(true);
      expect(validateForm({ ...base, trainNumber: leadingZero })).toEqual({});
    }
    expect(normalizeTrainNumber(" 06001 ")).toBe("06001");

    for (const invalid of ["", "123", "1234567", "12A34", "12 34", "0000", "00000", "000000"]) {
      expect(isValidTrainNumber(invalid)).toBe(false);
      expect(validateTrainNumber(invalid)).toBeDefined();
      expect(validateForm({ ...base, trainNumber: invalid })).toHaveProperty("trainNumber");
    }
    expect(validateTrainNumber("00000")).toMatch(/all zeros/i);
  });

  it("rejects train numbers outside the four-to-six digit range", () => {
    expect(validateForm({ ...base, trainNumber: "123" })).toHaveProperty("trainNumber");
    expect(validateForm({ ...base, trainNumber: "1234567" })).toHaveProperty("trainNumber");
  });

  it("rejects a bad train number, a missing platform and no language", () => {
    const errors = validateForm({
      ...base,
      type: "arriving",
      trainNumber: "126",
      platform: null,
      languages: [],
    });
    expect(Object.keys(errors).sort()).toEqual(["languages", "platform", "trainNumber"]);
  });

  it("needs no platform for a cancelled train but needs a delay for a late one", () => {
    expect(validateForm({ ...base, type: "cancelled", platform: null })).toEqual({});
    expect(
      validateForm({ ...base, type: "late", platform: null, delayMinutes: "" }),
    ).toHaveProperty("delayMinutes");
  });
});
