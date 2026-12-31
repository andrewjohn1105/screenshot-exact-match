import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mockNavigate = vi.fn(async () => {});

vi.mock("@tanstack/react-router", async () => {
  const actual =
    await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    Link: ({
      to,
      children,
      ...rest
    }: {
      to: string;
      children: ReactNode;
      [key: string]: unknown;
    }) => (
      <a href={to} {...rest}>
        {children}
      </a>
    ),
  };
});

import { ControlPanel } from "@/components/railkural/ControlPanel";
import { QuickTrainAccess } from "@/components/railkural/QuickTrainAccess";
import { TrainDatabase } from "@/components/railkural/TrainDatabase";
import { DEFAULT_FEATURE_FLAGS, DEFAULT_PUBLIC_SETTINGS } from "@/lib/railkural/admin-types";
import { generateAnnouncement } from "@/lib/railkural/announcements";
import { PublicConfigProvider } from "@/lib/railkural/public-config";
import {
  DEFAULT_FORM,
  SAMPLE_TRAINS,
  applySampleTrain,
  findSampleTrain,
  mergeTrainCatalogue,
} from "@/lib/railkural/sample-data";
import { STORAGE_KEYS, sanitizeCustomTrains } from "@/lib/railkural/storage";
import { RailKuralProvider } from "@/lib/railkural/store";
import { QuickPicks } from "@/routes/quick-picks";

const ORIGINAL_NUMBERS = ["12631", "12632", "12633", "12634", "12635", "12636"];
const REQUESTED_16_NUMBERS = [
  "12635",
  "12637",
  "12631",
  "12633",
  "12673",
  "12675",
  "12653",
  "12661",
  "12693",
  "16105",
  "16101",
  "16183",
  "16179",
  "16175",
  "12671",
  "22649",
];
const NEW_13_NUMBERS = [
  "12637",
  "12673",
  "12675",
  "12653",
  "12661",
  "12693",
  "16105",
  "16101",
  "16183",
  "16179",
  "16175",
  "12671",
  "22649",
];

describe("Stage 5 – Tamil Nadu Train Catalogue", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    vi.restoreAllMocks();
    mockNavigate.mockClear();
  });

  it("keeps all 6 original sample trains, adds all 13 non-overlapping catalogue trains, and prevents duplicates", () => {
    expect(SAMPLE_TRAINS).toHaveLength(19);

    const numbers = SAMPLE_TRAINS.map((train) => train.number);
    expect(new Set(numbers).size).toBe(SAMPLE_TRAINS.length);

    for (const num of ORIGINAL_NUMBERS) {
      expect(findSampleTrain(num)).toBeDefined();
    }
    for (const num of REQUESTED_16_NUMBERS) {
      expect(findSampleTrain(num)).toBeDefined();
    }

    // All 13 newly added entries use safe unspecified values without invented timings, platforms, or coaches
    for (const num of NEW_13_NUMBERS) {
      const train = findSampleTrain(num)!;
      expect(train.departs).toBe("--:--");
      expect(train.arrives).toBe("--:--");
      expect(train.platform).toBeNull();
      expect(train.coaches).toEqual([]);
    }

    // Spot-check exact routes and names for new entries
    expect(findSampleTrain("12637")).toMatchObject({
      number: "12637",
      name: "Pandian Express",
      origin: "Chennai",
      destination: "Madurai",
      via: ["Villupuram", "Vriddhachalam", "Tiruchirappalli", "Dindigul"],
    });
    expect(findSampleTrain("16175")).toMatchObject({
      number: "16175",
      name: "Karaikal Express",
      origin: "Chennai",
      destination: "Karaikal",
      via: [
        "Villupuram",
        "Cuddalore",
        "Chidambaram",
        "Mayiladuthurai",
        "Thiruvarur",
        "Nagapattinam",
      ],
    });
    expect(findSampleTrain("22649")).toMatchObject({
      number: "22649",
      name: "Yercaud Express",
      origin: "Chennai",
      destination: "Erode",
      via: ["Katpadi", "Jolarpettai", "Salem"],
    });
  });

  it("populates announcement forms and generates Tamil, Hindi, and English scripts for all 16 requested trains", () => {
    for (const num of REQUESTED_16_NUMBERS) {
      const train = findSampleTrain(num)!;
      const form = {
        ...applySampleTrain(DEFAULT_FORM, train),
        type: "late" as const,
        delayMinutes: "30",
        languages: ["ta", "hi", "en"] as Array<"ta" | "hi" | "en">,
      };

      expect(form.trainNumber).toBe(num);
      expect(form.trainName).toBe(train.name);
      expect(form.station).toBe(train.origin);
      expect(form.destination).toBe(train.destination);
      expect(form.via).toBe(train.via.join(", "));

      const script = generateAnnouncement(form);
      expect(script.sections.map((s) => s.id)).toEqual(["ta", "hi", "en"]);
      for (const section of script.sections) {
        expect(section.text.trim().length).toBeGreaterThan(20);
      }
      // Native scripts appear for Tamil and Hindi entries
      expect(script.sections[0]!.text).toMatch(/[\u0B80-\u0BFF]/);
      expect(script.sections[1]!.text).toMatch(/[\u0900-\u097F]/);
    }
  });

  it("renders built-in catalogue entries in Train Finder with PF -- for unspecified platforms and protects them from duplicate custom additions", () => {
    window.localStorage.setItem(
      STORAGE_KEYS.customTrains,
      JSON.stringify([
        {
          number: "09999",
          name: "My Local Special",
          origin: "Chennai",
          destination: "Salem",
          via: ["Katpadi"],
          departs: "--:--",
          arrives: "--:--",
          platform: null,
          coaches: [],
        },
      ]),
    );

    render(
      <RailKuralProvider>
        <TrainDatabase />
      </RailKuralProvider>,
    );

    expect(screen.getByText(/19 built-in/i)).toBeInTheDocument();
    expect(screen.getByText("Pandian Express")).toBeInTheDocument();
    expect(screen.getByText("Yercaud Express")).toBeInTheDocument();
    expect(screen.getByText("My Local Special")).toBeInTheDocument();
    expect(screen.getAllByText(/Dep --:-- · Arr --:-- · PF --/).length).toBeGreaterThanOrEqual(13);

    // Attempting to add a custom train with a built-in catalogue number is rejected
    fireEvent.change(screen.getByLabelText("Train number"), { target: { value: "12673" } });
    fireEvent.change(screen.getByLabelText("Train name"), { target: { value: "Dup Cheran" } });
    fireEvent.change(screen.getByLabelText("Origin station"), { target: { value: "Chennai" } });
    fireEvent.change(screen.getByLabelText("Destination station"), {
      target: { value: "Coimbatore" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save train/i }));
    expect(screen.getByTestId("add-train-error")).toHaveTextContent(/reserved/i);
  });

  it("rejects invalid custom train times and platform values instead of silently changing them", () => {
    render(
      <RailKuralProvider>
        <TrainDatabase />
      </RailKuralProvider>,
    );

    fireEvent.change(screen.getByLabelText("Train number"), { target: { value: "09998" } });
    fireEvent.change(screen.getByLabelText("Train name"), { target: { value: "Local Test" } });
    fireEvent.change(screen.getByLabelText("Origin station"), { target: { value: "Chennai" } });
    fireEvent.change(screen.getByLabelText("Destination station"), { target: { value: "Salem" } });
    fireEvent.change(screen.getByLabelText("Departure time"), { target: { value: "25:90" } });
    fireEvent.click(screen.getByRole("button", { name: /Save train/i }));
    expect(screen.getByTestId("add-train-error")).toHaveTextContent(/HH:MM times/i);
    expect(window.localStorage.getItem(STORAGE_KEYS.customTrains)).toBeNull();

    fireEvent.change(screen.getByLabelText("Departure time"), { target: { value: "09:30" } });
    fireEvent.change(screen.getByLabelText("Platform number"), { target: { value: "13" } });
    fireEvent.click(screen.getByRole("button", { name: /Save train/i }));
    expect(screen.getByTestId("add-train-error")).toHaveTextContent(/platform from 1 to 12/i);
    expect(window.localStorage.getItem(STORAGE_KEYS.customTrains)).toBeNull();
  });

  it("rejects malformed timetable fields when hydrating older browser-saved custom trains", () => {
    const base = {
      name: "Saved Local",
      origin: "Chennai",
      destination: "Salem",
      via: [],
      arrives: "--:--",
      coaches: [],
    };

    const sanitized = sanitizeCustomTrains([
      { ...base, number: "09991", departs: "09:30", platform: 12 },
      { ...base, number: "09992", departs: "25:90", platform: 2 },
      { ...base, number: "09993", departs: "10:00", platform: 13 },
      { ...base, number: "09994", departs: "10:00", platform: 2.5 },
      { ...base, number: "09995", departs: "10:00", platform: null },
      { ...base, number: "09996" },
    ]);

    expect(sanitized?.map((train) => train.number)).toEqual(["09991", "09995", "09996"]);
    expect(sanitized?.[0]).toMatchObject({ departs: "09:30", platform: 12 });
    expect(sanitized?.[1]).toMatchObject({ departs: "10:00", platform: null });
    expect(sanitized?.[2]).toMatchObject({ departs: "--:--", platform: 1 });
  });

  it("rejects custom train numbers already used by published administrator trains", async () => {
    const publishedTrain = {
      number: "22999",
      name: "Coastal Express",
      origin: "Chennai",
      destination: "Nagercoil",
      via: ["Madurai"],
      departs: "--:--",
      arrives: "--:--",
      platform: null,
      coaches: [],
    };
    const existingCustom = {
      number: "16901",
      name: "My Local Special",
      origin: "Chennai",
      destination: "Salem",
      via: [],
      departs: "--:--",
      arrives: "--:--",
      platform: null,
      coaches: [],
    };
    window.localStorage.setItem(STORAGE_KEYS.customTrains, JSON.stringify([existingCustom]));
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          configured: true,
          adsEnabled: false,
          settings: {
            ...DEFAULT_PUBLIC_SETTINGS,
            features: { ...DEFAULT_FEATURE_FLAGS },
          },
          trains: [publishedTrain],
          announcements: [],
          fetchedAt: new Date().toISOString(),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(
      <PublicConfigProvider>
        <RailKuralProvider>
          <TrainDatabase />
        </RailKuralProvider>
      </PublicConfigProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/19 built-in · 1 published/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Train number"), { target: { value: "22999" } });
    fireEvent.change(screen.getByLabelText("Train name"), {
      target: { value: "Duplicate Coastal" },
    });
    fireEvent.change(screen.getByLabelText("Origin station"), { target: { value: "Chennai" } });
    fireEvent.change(screen.getByLabelText("Destination station"), {
      target: { value: "Nagercoil" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save train/i }));
    expect(screen.getByTestId("add-train-error")).toHaveTextContent(/administrator-published/i);

    fireEvent.click(screen.getByTestId("edit-train-16901"));
    const editForm = screen.getByTestId("edit-form-16901");
    fireEvent.change(within(editForm).getByLabelText("Edit train number"), {
      target: { value: "22999" },
    });
    fireEvent.click(within(editForm).getByRole("button", { name: /Save changes/i }));
    expect(screen.getByTestId("edit-train-error")).toHaveTextContent(/administrator-published/i);
    expect(within(editForm).getByLabelText("Edit train name")).toHaveValue("My Local Special");
  });

  it("renders Quick Picks and ControlPanel for all 19 built-in catalogue trains without PF null", () => {
    const { container } = render(
      <RailKuralProvider>
        <QuickPicks />
        <ControlPanel />
      </RailKuralProvider>,
    );

    for (const train of SAMPLE_TRAINS) {
      expect(screen.getByTestId(`quick-pick-card-${train.number}`)).toBeInTheDocument();
      const chip = container.querySelector(
        `button[aria-label="Load demo train ${train.number} ${train.name}"]`,
      );
      expect(chip).not.toBeNull();
    }

    const pandianCard = screen.getByTestId("quick-pick-card-12637");
    expect(within(pandianCard).getByText(/PF --/)).toBeInTheDocument();
    expect(pandianCard.textContent).not.toContain("PF null");

    // Selecting a catalogue train from ControlPanel updates the form fields cleanly
    const uzhavanBtn = container.querySelector(
      'button[aria-label="Load demo train 16183 Uzhavan Express"]',
    )!;
    fireEvent.click(uzhavanBtn);
    expect(screen.getByLabelText("Train number")).toHaveValue("16183");
    expect(screen.getByLabelText("Train name")).toHaveValue("Uzhavan Express");
  });

  it("merges built-in, published admin, and custom trains deterministically with mergeTrainCatalogue", () => {
    const builtInIndex12637 = SAMPLE_TRAINS.findIndex((t) => t.number === "12637");
    expect(builtInIndex12637).toBeGreaterThanOrEqual(0);

    const publishedOverride12637 = {
      number: " 12637 ",
      name: "Pandian Superfast Updated",
      origin: "Chennai Egmore",
      destination: "Madurai Jn",
      via: ["Tambaram", "Villupuram", "Dindigul"],
      departs: "21:40",
      arrives: "05:45",
      platform: 2,
      coaches: ["S1", "B1"],
    };
    const publishedNew22999 = {
      number: "22999",
      name: "Coastal Express",
      origin: "Chennai",
      destination: "Nagercoil",
      via: ["Madurai"],
      departs: "--:--",
      arrives: "--:--",
      platform: null,
      coaches: [],
    };
    const custom09999 = {
      number: "09999",
      name: "My Local Special",
      origin: "Chennai",
      destination: "Salem",
      via: ["Katpadi"],
      departs: "--:--",
      arrives: "--:--",
      platform: null,
      coaches: [],
    };
    const customOverlap12637 = {
      number: "12637",
      name: "My Custom Pandian",
      origin: "Chennai",
      destination: "Madurai",
      via: [],
      departs: "--:--",
      arrives: "--:--",
      platform: null,
      coaches: [],
    };
    const customOverlapBuiltIn = {
      number: "12635",
      name: "My Duplicate Vaigai",
      origin: "Chennai",
      destination: "Madurai",
      via: [],
      departs: "--:--",
      arrives: "--:--",
      platform: null,
      coaches: [],
    };

    const merged = mergeTrainCatalogue({
      builtInTrains: SAMPLE_TRAINS,
      publishedTrains: [publishedOverride12637, publishedNew22999],
      customTrains: [custom09999, customOverlap12637, customOverlapBuiltIn],
    });

    // Built-in SAMPLE_TRAINS remains immutable with 19 trains
    expect(SAMPLE_TRAINS).toHaveLength(19);
    expect(SAMPLE_TRAINS[builtInIndex12637]!.name).toBe("Pandian Express");

    // Published record overrides built-in in its original slot order, with no duplicates
    expect(merged.catalogueTrains).toHaveLength(20);
    expect(new Set(merged.catalogueTrains.map((t) => t.number)).size).toBe(20);
    expect(merged.catalogueTrains[builtInIndex12637]).toMatchObject({
      number: "12637",
      name: "Pandian Superfast Updated",
      platform: 2,
    });

    // New published train is appended
    expect(merged.catalogueTrains[19]).toMatchObject({
      number: "22999",
      name: "Coastal Express",
    });
    expect(merged.publishedNumberSet.has("12637")).toBe(true);
    expect(merged.publishedNumberSet.has("22999")).toBe(true);

    // Unique custom entries remain available, but cannot override built-in or published records.
    expect(merged.allTrains).toContainEqual(custom09999);
    expect(merged.allTrains).not.toContain(customOverlap12637);
    expect(merged.allTrains).not.toContain(customOverlapBuiltIn);
    expect(merged.trainByNumber.get("09999")?.name).toBe("My Local Special");
    expect(merged.trainByNumber.get("22999")?.name).toBe("Coastal Express");
    expect(merged.trainByNumber.get("12637")?.name).toBe("Pandian Superfast Updated");
    expect(merged.trainByNumber.get("12635")?.name).toBe("Vaigai Express");
  });

  it("resolves overlapping published admin trains identically in Train Finder and Quick Train Access", async () => {
    const publishedOverride12637 = {
      number: "12637",
      name: "Pandian Superfast Updated",
      origin: "Chennai Egmore",
      destination: "Madurai Jn",
      via: ["Tambaram", "Villupuram", "Dindigul"],
      departs: "21:40",
      arrives: "05:45",
      platform: 2,
      coaches: ["S1", "B1"],
    };
    const publishedNew22999 = {
      number: "22999",
      name: "Coastal Express",
      origin: "Chennai",
      destination: "Nagercoil",
      via: ["Madurai"],
      departs: "--:--",
      arrives: "--:--",
      platform: null,
      coaches: [],
    };
    const custom09999 = {
      number: "09999",
      name: "My Local Special",
      origin: "Chennai",
      destination: "Salem",
      via: ["Katpadi"],
      departs: "--:--",
      arrives: "--:--",
      platform: null,
      coaches: [],
    };

    window.localStorage.setItem(STORAGE_KEYS.customTrains, JSON.stringify([custom09999]));
    window.localStorage.setItem(STORAGE_KEYS.favouriteTrains, JSON.stringify(["12637", "09999"]));
    window.localStorage.setItem(STORAGE_KEYS.recentTrains, JSON.stringify(["12637", "22999"]));

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          configured: true,
          adsEnabled: false,
          settings: {
            ...DEFAULT_PUBLIC_SETTINGS,
            features: { ...DEFAULT_FEATURE_FLAGS },
          },
          trains: [publishedOverride12637, publishedNew22999],
          announcements: [],
          fetchedAt: new Date().toISOString(),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(
      <PublicConfigProvider>
        <RailKuralProvider>
          <QuickTrainAccess />
          <TrainDatabase />
        </RailKuralProvider>
      </PublicConfigProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/19 built-in · 2 published/i)).toBeInTheDocument();
    });

    // Quick Train Access favourite and recent buttons show the published override
    const quickFav = screen.getByTestId("quick-favourite-12637");
    const quickRecent = screen.getByTestId("quick-recent-12637");
    const quickRecentNew = screen.getByTestId("quick-recent-22999");
    expect(quickFav.textContent).toContain("Pandian Superfast Updated");
    expect(quickFav.textContent).not.toContain("Pandian Express");
    expect(quickRecent.textContent).toContain("Pandian Superfast Updated");
    expect(quickRecentNew.textContent).toContain("Coastal Express");

    // Train Finder resolves the exact same published override on the 12637 card
    const publishedHeading = screen.getByRole("heading", { name: "Pandian Superfast Updated" });
    expect(screen.queryByRole("heading", { name: "Pandian Express" })).not.toBeInTheDocument();
    const card =
      publishedHeading.closest("section") ?? publishedHeading.parentElement!.parentElement!;
    expect(within(card).getByText("Published catalogue train")).toBeInTheDocument();
    expect(within(card).getByText(/Dep 21:40 · Arr 05:45 · PF 2/)).toBeInTheDocument();

    // Browser-local custom train stays distinct and intact
    const customHeading = screen.getByRole("heading", { name: "My Local Special" });
    const customCard =
      customHeading.closest("section") ?? customHeading.parentElement!.parentElement!;
    expect(within(customCard).getByText("Your saved train")).toBeInTheDocument();
    expect(screen.getByTestId("quick-favourite-09999").textContent).toContain("My Local Special");
  });
});
