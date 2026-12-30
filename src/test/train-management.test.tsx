import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
import { MAX_RECENT_TRAINS, STORAGE_KEYS } from "@/lib/railkural/storage";
import { RailKuralProvider, useRailKural } from "@/lib/railkural/store";
import type { SampleTrain } from "@/lib/railkural/types";
import { PreferencesPage } from "@/routes/preferences";
import { RequestsPage } from "@/routes/requests";

function makeCustomTrain(number: string, name = `Special ${number}`): SampleTrain {
  return {
    number,
    name,
    origin: "Chennai Egmore",
    destination: "Madurai",
    via: ["Tambaram", "Villupuram"],
    departs: "10:15",
    arrives: "18:30",
    platform: 4,
    coaches: ["SLR", "GS", "S1", "B1"],
  };
}

function StoreHarness({ onReady }: { onReady?: (store: ReturnType<typeof useRailKural>) => void }) {
  const store = useRailKural();
  onReady?.(store);
  return (
    <div>
      <span data-testid="active-train-number">{store.form.trainNumber}</span>
      <span data-testid="active-train-name">{store.form.trainName}</span>
      <span data-testid="favs-json">{JSON.stringify(store.favouriteTrains)}</span>
      <span data-testid="recents-json">{JSON.stringify(store.recentTrains)}</span>
      <span data-testid="customs-json">{JSON.stringify(store.customTrains)}</span>
    </div>
  );
}

describe("Phase 6 Step 3: Favourite & Recent Trains + Train Editor", () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    vi.spyOn(toast, "error").mockImplementation(() => "");
    vi.spyOn(toast, "success").mockImplementation(() => "");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("adds/removes favourites without duplicates and persists via railkural.favourite-trains.v1", async () => {
    const first = render(
      <RailKuralProvider>
        <TrainDatabase />
      </RailKuralProvider>,
    );

    const star12631 = screen.getByTestId("favourite-toggle-12631");
    expect(star12631).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(star12631);
    fireEvent.click(screen.getByTestId("favourite-toggle-12635"));
    expect(screen.getByTestId("favourite-toggle-12631")).toHaveAttribute("aria-pressed", "true");

    // Stored in exact key without duplicates
    const saved = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.favouriteTrains) ?? "[]",
    ) as string[];
    expect(saved).toEqual(["12635", "12631"]);

    // Unmount & remount to simulate browser reload
    first.unmount();

    render(
      <RailKuralProvider>
        <TrainDatabase />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("favourite-toggle-12631")).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByTestId("favourite-toggle-12635")).toHaveAttribute("aria-pressed", "true");
    });

    // Remove 12631 from favourites
    fireEvent.click(screen.getByTestId("favourite-toggle-12631"));
    expect(screen.getByTestId("favourite-toggle-12631")).toHaveAttribute("aria-pressed", "false");
    const afterRemove = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.favouriteTrains) ?? "[]",
    ) as string[];
    expect(afterRemove).toEqual(["12635"]);
  });

  it("tracks recent trains newest-first, deduplicates/reorders, and caps at 10 entries", async () => {
    let latestStore!: ReturnType<typeof useRailKural>;
    const customList = Array.from({ length: 8 }, (_, idx) =>
      makeCustomTrain(String(16901 + idx), `Express ${16901 + idx}`),
    );
    window.localStorage.setItem(STORAGE_KEYS.customTrains, JSON.stringify(customList));

    render(
      <RailKuralProvider>
        <StoreHarness
          onReady={(s) => {
            latestStore = s;
          }}
        />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(latestStore.customTrains).toHaveLength(8);
    });

    expect(MAX_RECENT_TRAINS).toBe(10);

    // Select 12 distinct trains -> only newest 10 should remain, newest first
    const sequence = [
      "12631",
      "12632",
      "12633",
      "12634",
      "12635",
      "12636",
      "16901",
      "16902",
      "16903",
      "16904",
      "16905",
      "16906",
    ];
    for (const num of sequence) {
      const target =
        latestStore.customTrains.find((t) => t.number === num) ??
        makeCustomTrain(num, `Train ${num}`);
      act(() => {
        latestStore.selectTrain(target);
      });
    }

    expect(latestStore.recentTrains).toHaveLength(10);
    expect(latestStore.recentTrains[0]).toBe("16906");
    expect(latestStore.recentTrains).not.toContain("12631");
    expect(latestStore.recentTrains).not.toContain("12632");

    // Re-selecting an earlier recent train moves it to the top without creating duplicates
    act(() => {
      latestStore.selectTrain(makeCustomTrain("12633", "Kanyakumari Express"));
    });
    expect(latestStore.recentTrains).toHaveLength(10);
    expect(latestStore.recentTrains[0]).toBe("12633");
    expect(latestStore.recentTrains.filter((n) => n === "12633")).toHaveLength(1);

    const persisted = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.recentTrains) ?? "[]",
    ) as string[];
    expect(persisted).toHaveLength(10);
    expect(persisted[0]).toBe("12633");
  });

  it("filters Train Finder by All, Favourites, Recent, and Custom combined with search", async () => {
    const custom1 = makeCustomTrain("16901", "Boat Mail");
    const custom2 = makeCustomTrain("16902", "Sethu Express");
    window.localStorage.setItem(STORAGE_KEYS.customTrains, JSON.stringify([custom1, custom2]));
    window.localStorage.setItem(STORAGE_KEYS.favouriteTrains, JSON.stringify(["16901", "12635"]));
    window.localStorage.setItem(STORAGE_KEYS.recentTrains, JSON.stringify(["16902", "12631"]));

    render(
      <RailKuralProvider>
        <TrainDatabase />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Boat Mail")).toBeInTheDocument();
    });

    // All shows demo + custom
    expect(screen.getAllByText("Nellai Express")).toHaveLength(2);
    expect(screen.getByText("Sethu Express")).toBeInTheDocument();

    // Favourites filter + search
    fireEvent.click(screen.getByRole("radio", { name: /Favourites/i }));
    expect(screen.getByText("Boat Mail")).toBeInTheDocument();
    expect(screen.getByText("Vaigai Express")).toBeInTheDocument();
    expect(screen.queryByText("Sethu Express")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search trains"), { target: { value: "Vaigai" } });
    expect(screen.getByText("Vaigai Express")).toBeInTheDocument();
    expect(screen.queryByText("Boat Mail")).not.toBeInTheDocument();

    // Recent filter + search
    fireEvent.change(screen.getByLabelText("Search trains"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("radio", { name: /Recent/i }));
    expect(screen.getByText("Sethu Express")).toBeInTheDocument();
    expect(screen.getByText("12631")).toBeInTheDocument();
    expect(screen.queryByText("Boat Mail")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search trains"), { target: { value: "16902" } });
    expect(screen.getByText("Sethu Express")).toBeInTheDocument();
    expect(screen.queryByText("12631")).not.toBeInTheDocument();

    // Custom filter + search
    fireEvent.change(screen.getByLabelText("Search trains"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("radio", { name: /Custom/i }));
    expect(screen.getByText("Boat Mail")).toBeInTheDocument();
    expect(screen.getByText("Sethu Express")).toBeInTheDocument();
    expect(screen.queryByText("Vaigai Express")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search trains"), { target: { value: "Boat" } });
    expect(screen.getByText("Boat Mail")).toBeInTheDocument();
    expect(screen.queryByText("Sethu Express")).not.toBeInTheDocument();
  });

  it("edits and persists custom trains, supports Cancel, and prevents duplicate or built-in collisions", async () => {
    const custom1 = makeCustomTrain("16901", "Boat Mail");
    const custom2 = makeCustomTrain("16902", "Sethu Express");
    window.localStorage.setItem(STORAGE_KEYS.customTrains, JSON.stringify([custom1, custom2]));
    window.localStorage.setItem(STORAGE_KEYS.favouriteTrains, JSON.stringify(["16901"]));
    window.localStorage.setItem(STORAGE_KEYS.recentTrains, JSON.stringify(["16901"]));

    const first = render(
      <RailKuralProvider>
        <TrainDatabase />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("edit-train-16901")).toBeInTheDocument();
    });

    // Built-in demo trains have NO edit or delete buttons
    expect(screen.queryByTestId("edit-train-12631")).not.toBeInTheDocument();
    expect(screen.queryByTestId("delete-train-12631")).not.toBeInTheDocument();

    // Duplicate check on Add a train
    fireEvent.change(screen.getByLabelText("Train number"), { target: { value: "16901" } });
    fireEvent.change(screen.getByLabelText("Train name"), { target: { value: "Dup Train" } });
    fireEvent.change(screen.getByLabelText("Origin station"), { target: { value: "A" } });
    fireEvent.change(screen.getByLabelText("Destination station"), { target: { value: "B" } });
    fireEvent.click(screen.getByRole("button", { name: /Save train/i }));
    expect(screen.getByTestId("add-train-error")).toHaveTextContent("already exists");

    // Open inline editor for 16901 -> Cancel without saving
    fireEvent.click(screen.getByTestId("edit-train-16901"));
    const editForm = screen.getByTestId("edit-form-16901");
    fireEvent.change(within(editForm).getByLabelText("Edit train name"), {
      target: { value: "Temporary Name" },
    });
    fireEvent.click(within(editForm).getByRole("button", { name: /Cancel/i }));
    expect(screen.getByText("Boat Mail")).toBeInTheDocument();
    expect(screen.queryByText("Temporary Name")).not.toBeInTheDocument();

    // Edit 16901 -> try duplicate 16902 -> rejected
    fireEvent.click(screen.getByTestId("edit-train-16901"));
    const editForm2 = screen.getByTestId("edit-form-16901");
    fireEvent.change(within(editForm2).getByLabelText("Edit train number"), {
      target: { value: "16902" },
    });
    fireEvent.click(within(editForm2).getByRole("button", { name: /Save changes/i }));
    expect(screen.getByTestId("edit-train-error")).toHaveTextContent("already exists");

    // Edit 16901 -> try built-in 12631 -> rejected
    fireEvent.change(within(editForm2).getByLabelText("Edit train number"), {
      target: { value: "12631" },
    });
    fireEvent.click(within(editForm2).getByRole("button", { name: /Save changes/i }));
    expect(screen.getByTestId("edit-train-error")).toHaveTextContent("reserved");

    // Valid edit updating number 16901 -> 16909 and name/origin/via/coaches/platform
    fireEvent.change(within(editForm2).getByLabelText("Edit train number"), {
      target: { value: "16909" },
    });
    fireEvent.change(within(editForm2).getByLabelText("Edit train name"), {
      target: { value: "Coastal Test Express" },
    });
    fireEvent.change(within(editForm2).getByLabelText("Edit origin station"), {
      target: { value: "Tambaram" },
    });
    fireEvent.change(within(editForm2).getByLabelText("Edit destination station"), {
      target: { value: "Rameswaram" },
    });
    fireEvent.change(within(editForm2).getByLabelText("Edit via stations"), {
      target: { value: "Villupuram, Madurai, Mandapam" },
    });
    fireEvent.change(within(editForm2).getByLabelText("Edit platform number"), {
      target: { value: "8" },
    });
    fireEvent.click(within(editForm2).getByRole("button", { name: /Save changes/i }));

    expect(screen.getByText("Coastal Test Express")).toBeInTheDocument();
    expect(screen.getByText("16909")).toBeInTheDocument();

    // Reload and verify custom train edit + migrated favourite/recent numbers persisted
    first.unmount();

    render(
      <RailKuralProvider>
        <TrainDatabase />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Coastal Test Express")).toBeInTheDocument();
    });
    expect(screen.getByTestId("favourite-toggle-16909")).toHaveAttribute("aria-pressed", "true");
    const recents = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.recentTrains) ?? "[]",
    ) as string[];
    expect(recents).toContain("16909");
    expect(recents).not.toContain("16901");
  });

  it("protects built-in trains in store and deletes custom trains with confirmation while cleaning favourites/recents", async () => {
    const custom1 = makeCustomTrain("16901", "Boat Mail");
    window.localStorage.setItem(STORAGE_KEYS.customTrains, JSON.stringify([custom1]));
    window.localStorage.setItem(STORAGE_KEYS.favouriteTrains, JSON.stringify(["16901", "12635"]));
    window.localStorage.setItem(STORAGE_KEYS.recentTrains, JSON.stringify(["16901", "12635"]));

    let storeRef!: ReturnType<typeof useRailKural>;
    render(
      <RailKuralProvider>
        <StoreHarness
          onReady={(s) => {
            storeRef = s;
          }}
        />
        <TrainDatabase />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Boat Mail")).toBeInTheDocument();
    });

    // Built-in protection at store level
    expect(storeRef.deleteCustomTrain("12631")).toBe(false);
    expect(storeRef.updateCustomTrain("12631", makeCustomTrain("12631", "Tampered")).ok).toBe(
      false,
    );

    // Click Delete -> shows confirmation step; Cancel keeps train
    fireEvent.click(screen.getByTestId("delete-train-16901"));
    const dialog = screen.getByRole("alertdialog", { name: /Confirm delete train 16901/i });
    fireEvent.click(within(dialog).getByRole("button", { name: /Cancel/i }));
    expect(screen.getByText("Boat Mail")).toBeInTheDocument();

    // Confirm delete removes custom train + cleans its favourite & recent entries while keeping demo train 12635
    fireEvent.click(screen.getByTestId("delete-train-16901"));
    const dialog2 = screen.getByRole("alertdialog", { name: /Confirm delete train 16901/i });
    fireEvent.click(within(dialog2).getByRole("button", { name: /Confirm delete/i }));

    expect(screen.queryByText("Boat Mail")).not.toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEYS.customTrains) ?? "[]")).toEqual([]);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEYS.favouriteTrains) ?? "[]")).toEqual([
      "12635",
    ]);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEYS.recentTrains) ?? "[]")).toEqual([
      "12635",
    ]);
  });

  it("loads favourite and recent trains in one click from Dashboard QuickTrainAccess and ControlPanel", async () => {
    window.localStorage.setItem(STORAGE_KEYS.favouriteTrains, JSON.stringify(["12635"]));
    window.localStorage.setItem(STORAGE_KEYS.recentTrains, JSON.stringify(["12633"]));

    render(
      <RailKuralProvider>
        <QuickTrainAccess />
        <ControlPanel />
        <StoreHarness />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("quick-favourite-12635")).toBeInTheDocument();
      expect(screen.getByTestId("quick-recent-12633")).toBeInTheDocument();
    });

    // Click favourite 12635 -> loads form & puts 12635 at top of Recent
    fireEvent.click(screen.getByTestId("quick-favourite-12635"));
    expect(screen.getByTestId("active-train-number")).toHaveTextContent("12635");
    expect(screen.getByTestId("active-train-name")).toHaveTextContent("Vaigai Express");
    expect(JSON.parse(screen.getByTestId("recents-json").textContent ?? "[]")[0]).toBe("12635");

    // Star demo train 12634 via ControlPanel quick pick -> appears in Dashboard favourites immediately
    fireEvent.click(screen.getByRole("button", { name: /Add demo train 12634 to favourites/i }));
    expect(screen.getByTestId("quick-favourite-12634")).toBeInTheDocument();
  });

  it("keeps favourites, recents, and custom trains consistent during SSR hydration and Preferences factory reset", async () => {
    const custom1 = makeCustomTrain("16901", "Boat Mail");
    window.localStorage.setItem(STORAGE_KEYS.customTrains, JSON.stringify([custom1]));
    window.localStorage.setItem(STORAGE_KEYS.favouriteTrains, JSON.stringify(["16901"]));
    window.localStorage.setItem(STORAGE_KEYS.recentTrains, JSON.stringify(["12635"]));
    window.localStorage.setItem(STORAGE_KEYS.preferences, JSON.stringify({ volume: 50 }));

    // SSR render without window
    const realWindow = globalThis.window;
    let ssrHtml = "";
    try {
      // @ts-expect-error Simulate server render without window
      delete globalThis.window;
      ssrHtml = renderToString(
        <RailKuralProvider>
          <QuickTrainAccess />
          <PreferencesPage />
        </RailKuralProvider>,
      );
    } finally {
      globalThis.window = realWindow;
    }

    expect(ssrHtml).toContain("Quick-access trains");
    expect(ssrHtml).not.toContain("Boat Mail");

    const container = document.createElement("div");
    container.innerHTML = ssrHtml;
    document.body.appendChild(container);

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const root = hydrateRoot(
      container,
      <RailKuralProvider>
        <QuickTrainAccess />
        <PreferencesPage />
      </RailKuralProvider>,
    );

    try {
      await waitFor(() => {
        expect(container.querySelector('[data-testid="quick-favourite-16901"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="quick-recent-12635"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="pref-volume-value"]')?.textContent).toBe(
          "50%",
        );
      });
      expect(errorSpy).not.toHaveBeenCalled();

      // Factory reset restores preference defaults without breaking or erasing saved train library/pins
      const resetButton = Array.from(container.querySelectorAll("button")).find((btn) =>
        btn.textContent?.includes("Reset to factory defaults"),
      );
      expect(resetButton).toBeDefined();
      fireEvent.click(resetButton!);

      expect(container.querySelector('[data-testid="pref-volume-value"]')?.textContent).toBe("80%");
      expect(container.querySelector('[data-testid="quick-favourite-16901"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="quick-recent-12635"]')).not.toBeNull();
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("preserves leading zeros and rejects malformed or all-zero train numbers across TrainDatabase, Requests, favourites, and recents", async () => {
    let storeRef!: ReturnType<typeof useRailKural>;
    const first = render(
      <RailKuralProvider>
        <StoreHarness
          onReady={(s) => {
            storeRef = s;
          }}
        />
        <TrainDatabase />
        <RequestsPage />
      </RailKuralProvider>,
    );

    const addTrainForm = screen.getByRole("button", { name: /Save train/i }).closest("form")!;

    // Rejects all-zero train number in TrainDatabase
    fireEvent.change(within(addTrainForm).getByLabelText("Train number"), {
      target: { value: "00000" },
    });
    fireEvent.change(within(addTrainForm).getByLabelText("Train name"), {
      target: { value: "Bad Special" },
    });
    fireEvent.change(within(addTrainForm).getByLabelText("Origin station"), {
      target: { value: "Chennai" },
    });
    fireEvent.change(within(addTrainForm).getByLabelText("Destination station"), {
      target: { value: "Madurai" },
    });
    fireEvent.click(within(addTrainForm).getByRole("button", { name: /Save train/i }));
    expect(screen.getByTestId("add-train-error")).toHaveTextContent(/all zeros/i);

    // Accepts leading-zero train number 06001 and preserves exact string
    fireEvent.change(within(addTrainForm).getByLabelText("Train number"), {
      target: { value: "06001" },
    });
    fireEvent.change(within(addTrainForm).getByLabelText("Train name"), {
      target: { value: "Tambaram Special" },
    });
    fireEvent.click(within(addTrainForm).getByRole("button", { name: /Save train/i }));
    expect(screen.getByText("06001")).toBeInTheDocument();
    expect(screen.getByText("Tambaram Special")).toBeInTheDocument();

    // Favourites/recents reject malformed & preserve leading zeros
    act(() => {
      storeRef.toggleFavouriteTrain("00000");
      storeRef.toggleFavouriteTrain("06001");
      storeRef.recordRecentTrain("123");
      storeRef.recordRecentTrain("06001");
    });
    expect(storeRef.favouriteTrains).toEqual(["06001"]);
    expect(storeRef.recentTrains).toEqual(["06001"]);

    // RequestsPage uses canonical 4-6 digit validation and preserves leading zeros
    const requestForm = screen.getByRole("button", { name: /Add request/i }).closest("form")!;
    const reqNumInput = within(requestForm).getByLabelText(/Train number/i);
    const reqNameInput = within(requestForm).getByLabelText(/Train name/i);

    fireEvent.change(reqNumInput, { target: { value: "0000" } });
    fireEvent.change(reqNameInput, { target: { value: "Invalid Request" } });
    fireEvent.click(within(requestForm).getByRole("button", { name: /Add request/i }));
    expect(within(requestForm).getByRole("alert")).toHaveTextContent(/all zeros/i);

    fireEvent.change(reqNumInput, { target: { value: "06001" } });
    fireEvent.change(reqNameInput, { target: { value: "Tambaram Special" } });
    fireEvent.click(within(requestForm).getByRole("button", { name: /Add request/i }));
    expect(screen.getAllByText("06001").length).toBeGreaterThanOrEqual(2);

    first.unmount();

    // Verify 06001 custom train, favourite, recent, and request survive reload with leading zero intact
    render(
      <RailKuralProvider>
        <StoreHarness />
      </RailKuralProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("favs-json")).toHaveTextContent('["06001"]');
      expect(screen.getByTestId("recents-json")).toHaveTextContent('["06001"]');
      expect(screen.getByTestId("customs-json")).toHaveTextContent('"number":"06001"');
    });
  });
});
