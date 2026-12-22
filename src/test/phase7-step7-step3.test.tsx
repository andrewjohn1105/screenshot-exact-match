import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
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
      activeOptions: _activeOptions,
      ...rest
    }: {
      to: string;
      children: ReactNode;
      activeOptions?: unknown;
      [key: string]: unknown;
    }) => {
      void _activeOptions;
      return (
        <a href={to} {...rest}>
          {children}
        </a>
      );
    },
  };
});

import { AppShell } from "@/components/railkural/AppShell";
import { ControlPanel } from "@/components/railkural/ControlPanel";
import { OutputPanel } from "@/components/railkural/OutputPanel";
import { QueuePanel } from "@/components/railkural/QueuePanel";
import { QuickTrainAccess } from "@/components/railkural/QuickTrainAccess";
import { StatusBoard } from "@/components/railkural/StatusBoard";
import { TrainDatabase } from "@/components/railkural/TrainDatabase";
import { DEFAULT_FORM } from "@/lib/railkural/sample-data";
import { RailKuralProvider, useRailKural } from "@/lib/railkural/store";
import { HistoryPage } from "@/routes/history";
import { PreferencesPage } from "@/routes/preferences";
import { TemplatesPage } from "@/routes/templates";

function QueueSeedHelper() {
  const { enqueueForm, saveTemplate, generate } = useRailKural();
  return (
    <div className="sr-only">
      <button
        type="button"
        data-testid="seed-cancelled-queue"
        onClick={() =>
          enqueueForm({
            ...DEFAULT_FORM,
            trainNumber: "12602",
            trainName: "Mail Express",
            type: "cancelled",
            platform: null,
          })
        }
      >
        Seed cancelled queue
      </button>
      <button
        type="button"
        data-testid="seed-cancelled-history"
        onClick={() =>
          generate({
            ...DEFAULT_FORM,
            trainNumber: "16101",
            trainName: "Boat Mail",
            type: "cancelled",
            platform: null,
          })
        }
      >
        Seed cancelled history
      </button>
      <button
        type="button"
        data-testid="seed-cancelled-template"
        onClick={() =>
          saveTemplate("Cancelled Notice", {
            form: {
              ...DEFAULT_FORM,
              trainNumber: "22675",
              trainName: "Cholan Express",
              type: "cancelled",
              platform: null,
            },
          })
        }
      >
        Seed cancelled template
      </button>
    </div>
  );
}

describe("Phase 7 Step 7 Step 3 — UI, Copy & Accessibility Fixes", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockNavigate.mockClear();
  });

  afterEach(() => {
    cleanup();
  });

  it("provides distinct navigation landmarks, skip link, keyboard focus rings, updated offline label, and avoids duplicate desktop Install buttons", async () => {
    render(
      <RailKuralProvider>
        <AppShell>
          <div>Dashboard body</div>
        </AppShell>
      </RailKuralProvider>,
    );

    const skipLink = screen.getByRole("link", { name: "Skip to main content" });
    expect(skipLink).toHaveAttribute("href", "#main-content");

    const mainEl = screen.getByRole("main");
    expect(mainEl).toHaveAttribute("id", "main-content");
    expect(mainEl).toHaveAttribute("tabIndex", "-1");

    const primaryNav = screen.getByRole("navigation", { name: "Primary navigation" });
    const mobileNav = screen.getByRole("navigation", { name: "Mobile navigation" });
    expect(primaryNav).toBeInTheDocument();
    expect(mobileNav).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Sections" })).not.toBeInTheDocument();

    // Outdated phase badge copy replaced cleanly
    expect(screen.getByText(/Offline Ready · PWA/i)).toBeInTheDocument();
    expect(screen.queryByText(/Phase 6/i)).not.toBeInTheDocument();

    // Nav links and home/disclaimer links expose focus-visible rings
    const dashboardLinks = within(primaryNav).getAllByRole("link");
    for (const link of dashboardLinks) {
      expect(link.className).toContain("focus-visible:ring-2");
    }
    expect(
      within(screen.getByRole("contentinfo")).getByRole("link", { name: "Disclaimer" }).className,
    ).toContain("focus-visible:ring-2");

    // Fire beforeinstallprompt: banner renders ONE Install RailKural button, NOT a duplicate Install App button above it
    const installEvent = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(installEvent, {
      prompt: vi.fn(async () => undefined),
      userChoice: Promise.resolve({ outcome: "dismissed" as const, platform: "web" }),
    });
    act(() => {
      window.dispatchEvent(installEvent);
    });

    expect(screen.getByTestId("pwa-install-banner")).toBeInTheDocument();
    expect(screen.getByTestId("pwa-install-btn")).toHaveTextContent("Install RailKural");
    expect(screen.queryByRole("button", { name: "Install App" })).not.toBeInTheDocument();

    // Dismissing banner leaves compact desktop Install App available without losing access
    fireEvent.click(screen.getByRole("button", { name: "Dismiss install banner" }));
    expect(screen.queryByTestId("pwa-install-banner")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Install App" })).toBeInTheDocument();
  });

  it("supports WAI-ARIA radiogroup arrow-key navigation and roving tabIndex across ControlPanel radiogroups (including null platform)", () => {
    function NullPlatformTrigger() {
      const { updateForm } = useRailKural();
      return (
        <button type="button" onClick={() => updateForm({ platform: null })}>
          Test clear platform
        </button>
      );
    }

    render(
      <RailKuralProvider>
        <NullPlatformTrigger />
        <ControlPanel />
      </RailKuralProvider>,
    );

    const typeGroup = screen.getByRole("radiogroup", { name: "Announcement type" });
    const arrivingRadio = within(typeGroup).getByRole("radio", { name: "Arriving" });
    const departingRadio = within(typeGroup).getByRole("radio", { name: "Departing" });
    const coachPositionRadio = within(typeGroup).getByRole("radio", { name: "Coach Position" });

    expect(arrivingRadio).toHaveAttribute("aria-checked", "true");
    expect(arrivingRadio).toHaveAttribute("tabIndex", "0");
    expect(departingRadio).toHaveAttribute("tabIndex", "-1");

    arrivingRadio.focus();
    fireEvent.keyDown(typeGroup, { key: "ArrowRight" });
    expect(document.activeElement).toBe(departingRadio);
    expect(departingRadio).toHaveAttribute("aria-checked", "true");
    expect(departingRadio).toHaveAttribute("tabIndex", "0");
    expect(arrivingRadio).toHaveAttribute("tabIndex", "-1");

    fireEvent.keyDown(typeGroup, { key: "End" });
    expect(document.activeElement).toBe(coachPositionRadio);
    expect(coachPositionRadio).toHaveAttribute("aria-checked", "true");

    // Default platform (PF 5) has roving tabIndex="0" and arrows move selection to PF 6
    const platformGroup = screen.getByRole("radiogroup", { name: /Platform number/i });
    const pf1 = within(platformGroup).getByRole("radio", { name: "Platform 1" });
    const pf2 = within(platformGroup).getByRole("radio", { name: "Platform 2" });
    const pf5 = within(platformGroup).getByRole("radio", { name: "Platform 5" });
    const pf6 = within(platformGroup).getByRole("radio", { name: "Platform 6" });
    expect(pf5).toHaveAttribute("tabIndex", "0");
    expect(pf1).toHaveAttribute("tabIndex", "-1");

    pf5.focus();
    fireEvent.keyDown(platformGroup, { key: "ArrowRight" });
    expect(document.activeElement).toBe(pf6);
    expect(pf6).toHaveAttribute("aria-checked", "true");

    // When platform is null, Platform 1 keeps tabIndex="0" so keyboard entry still works
    fireEvent.click(screen.getByRole("button", { name: "Test clear platform" }));
    expect(pf1).toHaveAttribute("aria-checked", "false");
    expect(pf1).toHaveAttribute("tabIndex", "0");

    pf1.focus();
    fireEvent.keyDown(platformGroup, { key: "ArrowRight" });
    expect(document.activeElement).toBe(pf2);
    expect(pf2).toHaveAttribute("aria-checked", "true");

    // Voice radiogroup also supports Left/Right arrow navigation
    const voiceGroup = screen.getByRole("radiogroup", { name: "Voice" });
    const maleRadio = within(voiceGroup).getByRole("radio", { name: "Male" });
    const femaleRadio = within(voiceGroup).getByRole("radio", { name: "Female" });
    expect(femaleRadio).toHaveAttribute("aria-checked", "true");
    femaleRadio.focus();
    fireEvent.keyDown(voiceGroup, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(maleRadio);
    expect(maleRadio).toHaveAttribute("aria-checked", "true");
  });

  it("exposes visible form labels and radiogroup keyboard navigation in TrainDatabase (Add & Edit)", () => {
    render(
      <RailKuralProvider>
        <TrainDatabase />
      </RailKuralProvider>,
    );

    // Add train form displays visible labels linked via htmlFor to inputs
    const pfLabel = screen.getByText("Platform number (1–12)");
    expect(pfLabel.tagName).toBe("LABEL");
    const pfInput = document.getElementById(pfLabel.getAttribute("for") ?? "");
    expect(pfInput).toBeInstanceOf(HTMLInputElement);
    expect(pfInput).toHaveAttribute("type", "number");

    fireEvent.change(screen.getByLabelText("Train number"), { target: { value: "12699" } });
    fireEvent.change(screen.getByLabelText("Train name"), { target: { value: "Test Express" } });
    fireEvent.change(screen.getByLabelText("Origin station"), { target: { value: "Chennai" } });
    fireEvent.change(screen.getByLabelText("Destination station"), {
      target: { value: "Coimbatore" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save train/i }));

    fireEvent.click(screen.getByTestId("edit-train-12699"));
    const editForm = screen.getByTestId("edit-form-12699");
    const editPlatformLabel = within(editForm).getByText("Platform");
    expect(editPlatformLabel.tagName).toBe("LABEL");
    expect(document.getElementById(editPlatformLabel.getAttribute("for") ?? "")).toHaveAttribute(
      "aria-label",
      "Edit platform number",
    );

    // Filter trains radiogroup arrow-key navigation
    const filterGroup = screen.getByRole("radiogroup", { name: "Filter trains" });
    const allRadio = within(filterGroup).getByRole("radio", { name: /^All/i });
    const favRadio = within(filterGroup).getByRole("radio", { name: /^Favourites/i });
    allRadio.focus();
    fireEvent.keyDown(filterGroup, { key: "ArrowRight" });
    expect(document.activeElement).toBe(favRadio);
    expect(favRadio).toHaveAttribute("aria-checked", "true");
  });

  it("fixes QueuePanel null platform select option, linked labels, workflow radiogroup, and focus indicators", () => {
    render(
      <RailKuralProvider>
        <QueueSeedHelper />
        <QueuePanel />
      </RailKuralProvider>,
    );

    fireEvent.click(screen.getByTestId("seed-cancelled-queue"));

    const editBtn = screen.getByRole("button", { name: /^Edit$/i });
    fireEvent.click(editBtn);

    const platformSelect = screen.getByLabelText("Edit queued platform") as HTMLSelectElement;
    expect(platformSelect.value).toBe("");
    const noneOption = within(platformSelect).getByRole("option", { name: "-- (None)" });
    expect(noneOption).toBeInTheDocument();

    // Linked schedule & repeat labels point via htmlFor to actual inputs/switches
    const scheduleLabel = screen.getByText("Local scheduled date & time");
    expect(scheduleLabel.tagName).toBe("LABEL");
    const scheduleId = scheduleLabel.getAttribute("for");
    expect(scheduleId).toBeTruthy();
    expect(document.getElementById(scheduleId!)).toBe(
      screen.getByLabelText("Edit scheduled local date and time"),
    );

    const repeatLabel = screen.getByText("Repeat playback");
    expect(repeatLabel.tagName).toBe("LABEL");
    const repeatId = repeatLabel.getAttribute("for");
    expect(repeatId).toBeTruthy();
    expect(document.getElementById(repeatId!)).toBe(screen.getByLabelText("Edit repeat enabled"));

    // Status filter and inline language buttons have focus-visible rings
    expect(screen.getByTestId("queue-filter-all").className).toContain("focus-visible:ring-2");
    expect(screen.getByLabelText("Edit queued language Tamil").className).toContain(
      "focus-visible:ring-2",
    );
    expect(screen.getByLabelText("Edit queued voice Female").className).toContain(
      "focus-visible:ring-2",
    );

    // Workflow presets radiogroup supports keyboard arrow navigation
    fireEvent.click(screen.getByTestId("queue-toggle-workflow-builder"));
    const presetGroup = screen.getByRole("radiogroup", { name: "Workflow presets" });
    const arrivalCycle = within(presetGroup).getByRole("radio", {
      name: "Arriving → On platform → Departing",
    });
    const delayNotice = within(presetGroup).getByRole("radio", {
      name: "Delayed → Updated delay",
    });
    arrivalCycle.focus();
    fireEvent.keyDown(presetGroup, { key: "ArrowRight" });
    expect(document.activeElement).toBe(delayNotice);
    expect(delayNotice).toHaveAttribute("aria-checked", "true");
  });

  it("fixes OutputPanel and PreferencesPage focus indicators, accessible voice names, and voice preference copy", () => {
    render(
      <RailKuralProvider>
        <OutputPanel />
        <PreferencesPage />
      </RailKuralProvider>,
    );

    // Before generating any script, OutputPanel accurately reflects effectiveVoice ("Female") instead of "Male"
    expect(
      screen.getByText(
        /Female is a preference; browser fallback gender depends on installed voice metadata/i,
      ),
    ).toBeInTheDocument();

    // Distinct accessible names for Default (v4) buttons across languages + focus-visible ring classes
    const taDefaultV4 = screen.getByTestId("audition-ta-default");
    const hiDefaultV4 = screen.getByTestId("audition-hi-default");
    const enDefaultV4 = screen.getByTestId("audition-en-default");
    expect(taDefaultV4).toHaveAttribute("aria-label", "Tamil (ta-IN) female voice Default (v4)");
    expect(hiDefaultV4).toHaveAttribute("aria-label", "Hindi (hi-IN) female voice Default (v4)");
    expect(enDefaultV4).toHaveAttribute("aria-label", "English (en-IN) female voice Default (v4)");
    expect(taDefaultV4.className).toContain("focus-visible:ring-2");
    expect(screen.getByTestId("audition-ta-simran").className).toContain("focus-visible:ring-2");

    // PreferencesPage voice and cache buttons have focus rings and distinct labels
    expect(screen.getByTestId("pref-voice-ta-simran")).toHaveAttribute(
      "aria-label",
      "Tamil (ta-IN) default female voice Simran",
    );
    expect(screen.getByTestId("pref-voice-ta-default").className).toContain("focus-visible:ring-2");
    expect(screen.getByTestId("pref-cache-limit-50").className).toContain("focus-visible:ring-2");

    // Preferences default voice radiogroup arrow navigation
    const prefVoiceGroup = screen.getByRole("radiogroup", { name: "Default voice gender" });
    const prefMale = within(prefVoiceGroup).getByRole("radio", { name: "Default voice Male" });
    const prefFemale = within(prefVoiceGroup).getByRole("radio", { name: "Default voice Female" });
    prefFemale.focus();
    fireEvent.keyDown(prefVoiceGroup, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(prefMale);
    expect(prefMale).toHaveAttribute("aria-checked", "true");
  });

  it("supports null-platform option and visible labels in HistoryPage and TemplatesPage, and accessible controls on dashboard tables", () => {
    render(
      <RailKuralProvider>
        <QueueSeedHelper />
        <HistoryPage />
        <TemplatesPage />
        <QuickTrainAccess />
        <StatusBoard form={DEFAULT_FORM} />
      </RailKuralProvider>,
    );

    fireEvent.click(screen.getByTestId("seed-cancelled-history"));
    fireEvent.click(screen.getByRole("button", { name: /Clone & edit/i }));

    const clonePlatformSelect = screen.getByLabelText("Clone platform number") as HTMLSelectElement;
    expect(clonePlatformSelect.value).toBe("");
    expect(within(clonePlatformSelect).getByRole("option", { name: "-- (None)" })).toBeTruthy();

    fireEvent.click(screen.getByTestId("seed-cancelled-template"));
    const editTemplateBtn = screen.getByRole("button", { name: /^Edit$/i });
    fireEvent.click(editTemplateBtn);

    const tplPlatformSelect = screen.getByLabelText("Edit template platform") as HTMLSelectElement;
    expect(tplPlatformSelect.value).toBe("");
    expect(within(tplPlatformSelect).getByRole("option", { name: "-- (None)" })).toBeTruthy();

    const tplLangGroup = screen.getByRole("group", { name: "Edit template languages" });
    const taLangBtn = within(tplLangGroup).getByRole("button", { name: "Tamil" });
    expect(taLangBtn).toHaveAttribute("aria-pressed", "true");

    // Verify QuickTrainAccess & StatusBoard accessible buttons & links
    expect(screen.getByRole("link", { name: /Manage trains & favourites/i }).className).toContain(
      "focus-visible:ring-2",
    );
    expect(
      screen.getByRole("button", { name: `Generate and play train ${DEFAULT_FORM.trainNumber}` }),
    ).toBeInTheDocument();
  });
});
