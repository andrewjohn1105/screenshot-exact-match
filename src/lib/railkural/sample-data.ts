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

const ORIGINAL_SAMPLE_TRAINS: SampleTrain[] = [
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

// Built-in demonstration catalogue only (not live or officially verified timetable data).
// Timings, platforms and coach compositions are intentionally left unspecified where not provided.
// Note: 12631, 12633 and 12635 are already present in ORIGINAL_SAMPLE_TRAINS and are deduplicated below.
const TAMIL_NADU_CATALOGUE_TRAINS: SampleTrain[] = [
  {
    number: "12635",
    name: "Vaigai Express",
    origin: "Chennai",
    destination: "Madurai",
    via: ["Villupuram", "Vriddhachalam", "Tiruchirappalli", "Dindigul"],
    departs: "--:--",
    arrives: "--:--",
    platform: null,
    coaches: [],
  },
  {
    number: "12637",
    name: "Pandian Express",
    origin: "Chennai",
    destination: "Madurai",
    via: ["Villupuram", "Vriddhachalam", "Tiruchirappalli", "Dindigul"],
    departs: "--:--",
    arrives: "--:--",
    platform: null,
    coaches: [],
  },
  {
    number: "12631",
    name: "Nellai Express",
    origin: "Chennai",
    destination: "Tirunelveli",
    via: [
      "Villupuram",
      "Vriddhachalam",
      "Tiruchirappalli",
      "Dindigul",
      "Madurai",
      "Virudhunagar",
      "Kovilpatti",
    ],
    departs: "--:--",
    arrives: "--:--",
    platform: null,
    coaches: [],
  },
  {
    number: "12633",
    name: "Kanyakumari Express",
    origin: "Chennai",
    destination: "Kanyakumari",
    via: [
      "Villupuram",
      "Vriddhachalam",
      "Tiruchirappalli",
      "Dindigul",
      "Madurai",
      "Virudhunagar",
      "Tirunelveli",
      "Nagercoil",
    ],
    departs: "--:--",
    arrives: "--:--",
    platform: null,
    coaches: [],
  },
  {
    number: "12673",
    name: "Cheran Express",
    origin: "Chennai",
    destination: "Coimbatore",
    via: ["Arakkonam", "Katpadi", "Jolarpettai", "Salem", "Erode", "Tiruppur"],
    departs: "--:--",
    arrives: "--:--",
    platform: null,
    coaches: [],
  },
  {
    number: "12675",
    name: "Kovai Express",
    origin: "Chennai",
    destination: "Coimbatore",
    via: ["Arakkonam", "Katpadi", "Jolarpettai", "Salem", "Erode", "Tiruppur"],
    departs: "--:--",
    arrives: "--:--",
    platform: null,
    coaches: [],
  },
  {
    number: "12653",
    name: "Rockfort Express",
    origin: "Chennai",
    destination: "Tiruchirappalli",
    via: ["Villupuram", "Vriddhachalam", "Ariyalur"],
    departs: "--:--",
    arrives: "--:--",
    platform: null,
    coaches: [],
  },
  {
    number: "12661",
    name: "Pothigai Express",
    origin: "Chennai",
    destination: "Sengottai",
    via: ["Villupuram", "Tiruchirappalli", "Dindigul", "Madurai", "Virudhunagar", "Tenkasi"],
    departs: "--:--",
    arrives: "--:--",
    platform: null,
    coaches: [],
  },
  {
    number: "12693",
    name: "Pearl City Express",
    origin: "Chennai",
    destination: "Tuticorin",
    via: ["Villupuram", "Tiruchirappalli", "Dindigul", "Madurai", "Kovilpatti"],
    departs: "--:--",
    arrives: "--:--",
    platform: null,
    coaches: [],
  },
  {
    number: "16105",
    name: "Tiruchendur Express",
    origin: "Chennai",
    destination: "Tiruchendur",
    via: ["Villupuram", "Tiruchirappalli", "Madurai", "Tirunelveli"],
    departs: "--:--",
    arrives: "--:--",
    platform: null,
    coaches: [],
  },
  {
    number: "16101",
    name: "Rameswaram Express",
    origin: "Chennai",
    destination: "Rameswaram",
    via: ["Villupuram", "Tiruchirappalli", "Madurai", "Manamadurai", "Ramanathapuram"],
    departs: "--:--",
    arrives: "--:--",
    platform: null,
    coaches: [],
  },
  {
    number: "16183",
    name: "Uzhavan Express",
    origin: "Chennai",
    destination: "Thanjavur",
    via: ["Villupuram", "Cuddalore", "Chidambaram", "Mayiladuthurai", "Kumbakonam"],
    departs: "--:--",
    arrives: "--:--",
    platform: null,
    coaches: [],
  },
  {
    number: "16179",
    name: "Mannai Express",
    origin: "Chennai",
    destination: "Mannargudi",
    via: ["Villupuram", "Cuddalore", "Chidambaram", "Mayiladuthurai", "Thiruvarur"],
    departs: "--:--",
    arrives: "--:--",
    platform: null,
    coaches: [],
  },
  {
    number: "16175",
    name: "Karaikal Express",
    origin: "Chennai",
    destination: "Karaikal",
    via: ["Villupuram", "Cuddalore", "Chidambaram", "Mayiladuthurai", "Thiruvarur", "Nagapattinam"],
    departs: "--:--",
    arrives: "--:--",
    platform: null,
    coaches: [],
  },
  {
    number: "12671",
    name: "Nilagiri Express",
    origin: "Chennai",
    destination: "Mettupalayam",
    via: ["Katpadi", "Jolarpettai", "Salem", "Erode", "Tiruppur", "Coimbatore"],
    departs: "--:--",
    arrives: "--:--",
    platform: null,
    coaches: [],
  },
  {
    number: "22649",
    name: "Yercaud Express",
    origin: "Chennai",
    destination: "Erode",
    via: ["Katpadi", "Jolarpettai", "Salem"],
    departs: "--:--",
    arrives: "--:--",
    platform: null,
    coaches: [],
  },
];

function dedupeTrainsByNumber(trains: readonly SampleTrain[]): SampleTrain[] {
  const seen = new Set<string>();
  const result: SampleTrain[] = [];
  for (const train of trains) {
    const cleanNumber = train.number.trim();
    if (!cleanNumber || seen.has(cleanNumber)) continue;
    seen.add(cleanNumber);
    result.push({ ...train, number: cleanNumber });
  }
  return result;
}

export const SAMPLE_TRAINS: SampleTrain[] = dedupeTrainsByNumber([
  ...ORIGINAL_SAMPLE_TRAINS,
  ...TAMIL_NADU_CATALOGUE_TRAINS,
]);

export interface MergedTrainCatalogue {
  /** Shared catalogue where published admin trains override built-in trains on matching numbers. */
  catalogueTrains: SampleTrain[];
  /** Shared catalogue followed by browser-local custom trains (preserves distinct custom entries). */
  allTrains: SampleTrain[];
  /** Deterministic lookup map: built-in < published < custom. */
  trainByNumber: Map<string, SampleTrain>;
  /** Normalized train numbers present in the published admin list. */
  publishedNumberSet: Set<string>;
}

/**
 * Deterministically merges built-in demonstration trains, published admin database trains,
 * and browser-local custom trains.
 *
 * Precedence on overlapping train numbers:
 * - Within the shared catalogue, published admin records override built-in demonstration records
 *   while preserving the built-in slot order; new published numbers are appended in input order.
 * - Custom browser-local trains are appended separately in `allTrains` so users can continue
 *   managing their own records; in `trainByNumber` lookup, precedence is built-in < published < custom.
 */
export function mergeTrainCatalogue(params: {
  builtInTrains?: readonly SampleTrain[];
  publishedTrains?: readonly SampleTrain[];
  customTrains?: readonly SampleTrain[];
}): MergedTrainCatalogue {
  const builtInTrains = params.builtInTrains ?? SAMPLE_TRAINS;
  const publishedTrains = params.publishedTrains ?? [];
  const customTrains = params.customTrains ?? [];

  const catalogueMap = new Map<string, SampleTrain>();
  const catalogueOrder: string[] = [];
  const publishedNumberSet = new Set<string>();

  for (const train of builtInTrains) {
    const cleanNumber = train.number.trim();
    if (!cleanNumber || catalogueMap.has(cleanNumber)) continue;
    catalogueMap.set(cleanNumber, { ...train, number: cleanNumber });
    catalogueOrder.push(cleanNumber);
  }

  for (const train of publishedTrains) {
    const cleanNumber = train.number.trim();
    if (!cleanNumber) continue;
    const normalized: SampleTrain = { ...train, number: cleanNumber };
    publishedNumberSet.add(cleanNumber);
    if (!catalogueMap.has(cleanNumber)) {
      catalogueOrder.push(cleanNumber);
    }
    catalogueMap.set(cleanNumber, normalized);
  }

  const catalogueTrains: SampleTrain[] = catalogueOrder.map((num) => catalogueMap.get(num)!);
  const trainByNumber = new Map<string, SampleTrain>(catalogueMap);

  const acceptedCustomTrains: SampleTrain[] = [];
  const customNumberSet = new Set<string>();

  for (const train of customTrains) {
    const cleanNumber = train.number.trim();
    if (!cleanNumber || catalogueMap.has(cleanNumber) || customNumberSet.has(cleanNumber)) {
      continue;
    }
    const normalized: SampleTrain = { ...train, number: cleanNumber };
    acceptedCustomTrains.push(normalized);
    customNumberSet.add(cleanNumber);
    trainByNumber.set(cleanNumber, normalized);
  }

  return {
    catalogueTrains,
    allTrains: [...catalogueTrains, ...acceptedCustomTrains],
    trainByNumber,
    publishedNumberSet,
  };
}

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
