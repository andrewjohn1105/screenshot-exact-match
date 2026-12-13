import type { AnnouncementForm, Language, SampleTrain } from "./types";

// Demonstration data only: routes are simplified and timings are illustrative.
const NIGHT_RAKE = [
  "SLR",
  "GS",
  "GS",
  "S1",
  "S2",
  "S3",
  "S4",
  "S5",
  "S6",
  "B1",
  "B2",
  "A1",
  "GS",
  "SLR",
];
const DAY_RAKE = ["SLR", "GS", "GS", "D1", "D2", "D3", "D4", "D5", "D6", "C1", "C2", "GS", "SLR"];

const NELLAI_VIA = ["Tambaram", "Villupuram", "Tiruchchirappalli", "Madurai", "Kovilpatti"];
const KANYAKUMARI_VIA = [
  "Tambaram",
  "Villupuram",
  "Tiruchchirappalli",
  "Madurai",
  "Tirunelveli",
  "Nagercoil",
];
const VAIGAI_VIA = ["Tambaram", "Villupuram", "Vriddhachalam", "Tiruchchirappalli", "Dindigul"];

export const SAMPLE_TRAINS: SampleTrain[] = [
  {
    number: "12631",
    name: "Nellai Express",
    origin: "Chennai Egmore",
    destination: "Tirunelveli",
    via: NELLAI_VIA,
    departs: "20:10",
    arrives: "06:40",
    platform: 5,
    coaches: NIGHT_RAKE,
  },
  {
    number: "12632",
    name: "Nellai Express",
    origin: "Tirunelveli",
    destination: "Chennai Egmore",
    via: [...NELLAI_VIA].reverse(),
    departs: "19:50",
    arrives: "06:35",
    platform: 3,
    coaches: NIGHT_RAKE,
  },
  {
    number: "12633",
    name: "Kanyakumari Express",
    origin: "Chennai Egmore",
    destination: "Kanyakumari",
    via: KANYAKUMARI_VIA,
    departs: "17:20",
    arrives: "06:10",
    platform: 6,
    coaches: NIGHT_RAKE,
  },
  {
    number: "12634",
    name: "Kanyakumari Express",
    origin: "Kanyakumari",
    destination: "Chennai Egmore",
    via: [...KANYAKUMARI_VIA].reverse(),
    departs: "17:45",
    arrives: "06:25",
    platform: 2,
    coaches: NIGHT_RAKE,
  },
  {
    number: "12635",
    name: "Vaigai Express",
    origin: "Chennai Egmore",
    destination: "Madurai",
    via: VAIGAI_VIA,
    departs: "13:50",
    arrives: "21:15",
    platform: 4,
    coaches: DAY_RAKE,
  },
  {
    number: "12636",
    name: "Vaigai Express",
    origin: "Madurai",
    destination: "Chennai Egmore",
    via: [...VAIGAI_VIA].reverse(),
    departs: "07:10",
    arrives: "14:30",
    platform: 1,
    coaches: DAY_RAKE,
  },
];

export const PLATFORM_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** Native-script spellings for the names used in the demo data. Other names stay as typed. */
const NAME_DICTIONARY: Record<string, { ta: string; hi: string }> = {
  "chennai egmore": { ta: "சென்னை எழும்பூர்", hi: "चेन्नई एगमोर" },
  tambaram: { ta: "தாம்பரம்", hi: "ताम्बरम" },
  chengalpattu: { ta: "செங்கல்பட்டு", hi: "चेंगलपट्टु" },
  villupuram: { ta: "விழுப்புரம்", hi: "विलुप्पुरम" },
  vriddhachalam: { ta: "விருத்தாசலம்", hi: "वृद्धाचलम" },
  tiruchchirappalli: { ta: "திருச்சிராப்பள்ளி", hi: "तिरुच्चिराप्पल्ली" },
  dindigul: { ta: "திண்டுக்கல்", hi: "डिंडीगुल" },
  madurai: { ta: "மதுரை", hi: "मदुरै" },
  kovilpatti: { ta: "கோவில்பட்டி", hi: "कोविलपट्टी" },
  tirunelveli: { ta: "திருநெல்வேலி", hi: "तिरुनेलवेली" },
  nagercoil: { ta: "நாகர்கோவில்", hi: "नागरकोविल" },
  kanyakumari: { ta: "கன்னியாகுமரி", hi: "कन्याकुमारी" },
  "nellai express": { ta: "நெல்லை எக்ஸ்பிரஸ்", hi: "नेल्लै एक्सप्रेस" },
  "kanyakumari express": { ta: "கன்னியாகுமரி எக்ஸ்பிரஸ்", hi: "कन्याकुमारी एक्सप्रेस" },
  "kanyakumari superfast express": {
    ta: "கன்னியாகுமரி சூப்பர் பாஸ்ட் எக்ஸ்பிரஸ்",
    hi: "कन्याकुमारी सुपरफास्ट एक्सप्रेस",
  },
  "vaigai express": { ta: "வைகை எக்ஸ்பிரஸ்", hi: "वैगै एक्सप्रेस" },
};

export function localizeName(name: string, lang: Language): string {
  const trimmed = name.trim();
  if (lang === "en") return trimmed;
  const entry = NAME_DICTIONARY[trimmed.toLowerCase()];
  return entry ? entry[lang] : trimmed;
}

export function findSampleTrain(trainNumber: string): SampleTrain | undefined {
  return SAMPLE_TRAINS.find((train) => train.number === trainNumber.trim());
}

/** Fills the train-specific fields from a demo train, keeping the user's other choices. */
export function applySampleTrain(form: AnnouncementForm, train: SampleTrain): AnnouncementForm {
  return {
    ...form,
    trainNumber: train.number,
    trainName: train.name,
    station: train.origin,
    destination: train.destination,
    via: train.via.join(", "),
    platform: train.platform,
    coaches: train.coaches.join(", "),
  };
}

const FIRST_TRAIN = SAMPLE_TRAINS[0];

export const DEFAULT_FORM: AnnouncementForm = {
  trainNumber: FIRST_TRAIN?.number ?? "12631",
  trainName: FIRST_TRAIN?.name ?? "Nellai Express",
  type: "arriving",
  platform: 5,
  station: "Chennai Egmore",
  destination: "Tirunelveli",
  via: NELLAI_VIA.join(", "),
  languages: ["ta", "hi", "en"],
  voice: "female",
  playAd: false,
  delayMinutes: "30",
  coaches: NIGHT_RAKE.join(", "),
};
