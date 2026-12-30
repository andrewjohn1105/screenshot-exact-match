import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

import { OutputPanel } from "@/components/railkural/OutputPanel";
import { QueuePanel } from "@/components/railkural/QueuePanel";
import { QuickTrainAccess } from "@/components/railkural/QuickTrainAccess";
import { StatusBoard } from "@/components/railkural/StatusBoard";
import { TrainDatabase } from "@/components/railkural/TrainDatabase";
import { INTRO_SOUND_PATH } from "@/lib/railkural/audio-engine";
import { validateWorkflowStages } from "@/lib/railkural/queue";
import { DEFAULT_FORM, SAMPLE_TRAINS, applySampleTrain } from "@/lib/railkural/sample-data";
import { STORAGE_KEYS } from "@/lib/railkural/storage";
import { RailKuralProvider, useRailKural } from "@/lib/railkural/store";
import type { SampleTrain, WorkflowStageDraft } from "@/lib/railkural/types";
import { QuickPicks } from "@/routes/quick-picks";

interface MockBufferSource {
  buffer: AudioBuffer | null;
  loop: boolean;
  onended: (() => void) | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

function createMockAudioContext() {
  const sources: MockBufferSource[] = [];
  let state: AudioContextState = "running";

  const makeAudioParam = (initial = 0) => {
    let val = initial;
    return {
      get value() {
        return val;
      },
      set value(next: number) {
        val = next;
      },
      setValueAtTime: vi.fn((next: number) => {
        val = next;
      }),
      linearRampToValueAtTime: vi.fn((next: number) => {
        val = next;
      }),
      setTargetAtTime: vi.fn((next: number) => {
        val = next;
      }),
      cancelScheduledValues: vi.fn(),
    };
  };

  const makeNode = (extra: Record<string, unknown> = {}) => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
    ...extra,
  });

  const ctx = {
    sampleRate: 44100,
    currentTime: 0,
    destination: makeNode(),
    get state() {
      return state;
    },
    suspend: vi.fn(async () => {
      state = "suspended";
    }),
    resume: vi.fn(async () => {
      state = "running";
    }),
    close: vi.fn(async () => {
      state = "closed";
    }),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => {
      const channelBuffers = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData: (channel: number) => channelBuffers[channel] ?? new Float32Array(length),
      };
    }),
    decodeAudioData: vi.fn(async () => ({
      duration: 1.5,
      numberOfChannels: 1,
      length: 36000,
      sampleRate: 24000,
      getChannelData: () => new Float32Array(36000),
    })),
    createGain: vi.fn(() => makeNode({ gain: makeAudioParam(1) })),
    createBiquadFilter: vi.fn(() =>
      makeNode({
        type: "lowpass",
        frequency: makeAudioParam(1000),
        Q: makeAudioParam(1),
        gain: makeAudioParam(0),
      }),
    ),
    createDynamicsCompressor: vi.fn(() =>
      makeNode({
        threshold: makeParamValue(-24),
        knee: makeAudioParam(30),
        ratio: makeAudioParam(12),
        attack: makeAudioParam(0.003),
        release: makeAudioParam(0.25),
      }),
    ),
    createConvolver: vi.fn(() => makeNode({ buffer: null, normalize: true })),
    createBufferSource: vi.fn(() => {
      const source: MockBufferSource = {
        buffer: null,
        loop: false,
        onended: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      sources.push(source);
      return source;
    }),
  };

  function makeParamValue(initial: number) {
    return makeAudioParam(initial);
  }

  const Ctor = vi.fn(function () {
    return ctx;
  }) as unknown as typeof AudioContext;

  return { Ctor, ctx, sources };
}

class MockHtmlAudio {
  static instances: MockHtmlAudio[] = [];
  src: string;
  currentTime = 0;
  volume = 1;
  paused = true;
  ended = false;
  preload = "";
  private listeners = new Map<string, Set<() => void>>();

  constructor(src = "") {
    this.src = src;
    MockHtmlAudio.instances.push(this);
  }

  private emit(type: string) {
    if (type === "ended") {
      this.paused = true;
      this.ended = true;
    }
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of Array.from(set)) {
      fn();
    }
  }

  addEventListener = vi.fn((type: string, fn: () => void) => {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type)!.add(fn);
  });

  removeEventListener = vi.fn((type: string, fn: () => void) => {
    this.listeners.get(type)?.delete(fn);
  });

  play = vi.fn(async () => {
    this.paused = false;
    this.ended = false;
    this.emit("playing");
  });

  pause = vi.fn(() => {
    this.paused = true;
  });

  finish() {
    this.emit("ended");
  }

  static reset() {
    MockHtmlAudio.instances = [];
  }
}

function makeFakeFetch() {
  const requestedLanguages: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes(INTRO_SOUND_PATH) || url.endsWith("TRAN.mp3")) {
      return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 });
    }
    if (url.includes("/api/tts")) {
      const body = init?.body ? (JSON.parse(String(init.body)) as { languageCode?: string }) : {};
      requestedLanguages.push(body.languageCode ?? "");
      return new Response(
        JSON.stringify({
          audioBase64: "AAAA",
          audioMimeType: "audio/wav",
          provider: "bulbul:v3",
          speaker: "simran",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("", { status: 404 });
  });
  return { fetchMock, requestedLanguages };
}

function StoreHarness({ onReady }: { onReady: (store: ReturnType<typeof useRailKural>) => void }) {
  const store = useRailKural();
  onReady(store);
  return null;
}

async function flushAsyncSteps() {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve();
  }
}

describe("Phase 7 Step 2 — Queue Editing, Workflow Offsets, Quick Picks & Preference Consistency", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockNavigate.mockClear();
    MockHtmlAudio.reset();
    vi.stubGlobal("Audio", MockHtmlAudio);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("edits all applicable queue fields reliably, preserves identity & leading zeros, rejects invalid/all-zero train numbers, and isolates duplicates", async () => {
    let storeApi!: ReturnType<typeof useRailKural>;
    render(
      <RailKuralProvider>
        <StoreHarness onReady={(s) => (storeApi = s)} />
        <QueuePanel />
      </RailKuralProvider>,
    );

    let id1 = "";
    let id2 = "";
    act(() => {
      id1 = storeApi.enqueueForm(DEFAULT_FORM)!.item!.id;
      id2 = storeApi.enqueueForm(DEFAULT_FORM)!.item!.id;
    });
    expect(id1).not.toBe(id2);
    expect(storeApi.queue).toHaveLength(2);

    // Open inline editor on first item ONLY
    fireEvent.click(screen.getByTestId(`queue-edit-${id1}`));

    // Rejects all-zero and malformed train numbers
    fireEvent.change(screen.getByLabelText("Edit queued train number"), {
      target: { value: "00000" },
    });
    fireEvent.click(screen.getByTestId(`save-queue-edit-${id1}`));
    expect(screen.getByTestId(`edit-queue-error-${id1}`).textContent).toMatch(/all zeros/i);

    fireEvent.change(screen.getByLabelText("Edit queued train number"), {
      target: { value: "123" },
    });
    fireEvent.click(screen.getByTestId(`save-queue-edit-${id1}`));
    expect(screen.getByTestId(`edit-queue-error-${id1}`).textContent).toMatch(/4 to 6 digits/i);

    // Rejects invalid delay minutes and insufficient coach entries before saving
    fireEvent.change(screen.getByLabelText("Edit queued train number"), {
      target: { value: "06001" },
    });
    fireEvent.change(screen.getByLabelText("Edit queued announcement type"), {
      target: { value: "late" },
    });
    fireEvent.change(screen.getByLabelText("Edit queued delay minutes"), {
      target: { value: "0" },
    });
    fireEvent.click(screen.getByTestId(`save-queue-edit-${id1}`));
    expect(screen.getByTestId(`edit-queue-error-${id1}`).textContent).toMatch(/delay/i);

    fireEvent.change(screen.getByLabelText("Edit queued announcement type"), {
      target: { value: "coach_position" },
    });
    fireEvent.change(screen.getByLabelText("Edit queued coaches"), {
      target: { value: "GS" },
    });
    fireEvent.click(screen.getByTestId(`save-queue-edit-${id1}`));
    expect(screen.getByTestId(`edit-queue-error-${id1}`).textContent).toMatch(
      /at least two coaches/i,
    );

    // Valid edit with leading zero + coaches + via + languages + voice + custom ad
    fireEvent.change(screen.getByLabelText("Edit queued train name"), {
      target: { value: "Tambaram Special" },
    });
    fireEvent.change(screen.getByLabelText("Edit queued origin station"), {
      target: { value: "Tambaram" },
    });
    fireEvent.change(screen.getByLabelText("Edit queued destination"), {
      target: { value: "Madurai" },
    });
    fireEvent.change(screen.getByLabelText("Edit queued via stations"), {
      target: { value: "Villupuram, Dindigul" },
    });
    fireEvent.change(screen.getByLabelText("Edit queued platform"), {
      target: { value: "9" },
    });
    fireEvent.change(screen.getByLabelText("Edit queued coaches"), {
      target: { value: "SLR, GS, S1, B1, A1" },
    });
    // Toggle Hindi off -> leaves Tamil & English in ta -> en order; voice control is removed
    fireEvent.click(screen.getByLabelText("Edit queued language Hindi"));
    expect(screen.queryByLabelText("Edit queued voice Male")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Edit queued voice Female")).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Edit queued play advertisement"));
    fireEvent.change(screen.getByLabelText("Edit queued custom advertisement text"), {
      target: { value: "Keep station platforms clean." },
    });

    fireEvent.click(screen.getByTestId(`save-queue-edit-${id1}`));

    await waitFor(() => {
      expect(screen.queryByTestId(`queue-editor-${id1}`)).toBeNull();
    });

    const edited = storeApi.queue.find((q) => q.id === id1)!;
    const untouchedDuplicate = storeApi.queue.find((q) => q.id === id2)!;

    expect(edited.id).toBe(id1);
    expect(edited.form).toMatchObject({
      trainNumber: "06001",
      trainName: "Tambaram Special",
      type: "coach_position",
      platform: 9,
      station: "Tambaram",
      destination: "Madurai",
      via: "Villupuram, Dindigul",
      coaches: "SLR, GS, S1, B1, A1",
      languages: ["ta", "en"],
      voice: "female",
      playAd: true,
      customAdText: "Keep station platforms clean.",
    });

    // Duplicate item must be untouched
    expect(untouchedDuplicate.form.trainNumber).toBe(DEFAULT_FORM.trainNumber);
    expect(untouchedDuplicate.form.trainName).toBe(DEFAULT_FORM.trainName);
    expect(untouchedDuplicate.form.type).toBe(DEFAULT_FORM.type);

    // Failed item edited cleanly returns to pending ("Ready") and clears lastError
    let failedId = "";
    act(() => {
      failedId = storeApi.enqueueForm(DEFAULT_FORM)!.item!.id;
      storeApi.updateQueueItem(failedId, { status: "failed", lastError: "Speaker invalid" });
    });
    expect(screen.getByTestId(`queue-status-badge-${failedId}`)).toHaveTextContent("Failed");
    fireEvent.click(screen.getByTestId(`queue-edit-${failedId}`));
    fireEvent.change(screen.getByLabelText("Edit queued platform"), {
      target: { value: "5" },
    });
    fireEvent.click(screen.getByTestId(`save-queue-edit-${failedId}`));
    expect(storeApi.queue.find((q) => q.id === failedId)?.status).toBe("pending");
    expect(storeApi.queue.find((q) => q.id === failedId)?.lastError).toBeUndefined();
    expect(screen.getByTestId(`queue-status-badge-${failedId}`)).toHaveTextContent("Ready");
  });

  it("exposes editable offsets on all workflow stages including Running Late, validates offsets strictly, and executes stages sequentially without overlap", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2028, 3, 15, 10, 0, 0));

    const badStages: WorkflowStageDraft[] = [
      {
        id: "s1",
        stageLabel: "Stage 1",
        type: "late",
        platform: 1,
        delayMinutes: "15",
        coaches: "",
        offsetMinutes: 5,
      },
      {
        id: "s2",
        stageLabel: "Stage 2",
        type: "late",
        platform: 1,
        delayMinutes: "30",
        coaches: "",
        offsetMinutes: 2,
      },
    ];
    expect(validateWorkflowStages(badStages)).toMatch(/cannot be earlier/i);
    expect(validateWorkflowStages([{ ...badStages[0]!, offsetMinutes: -1 }])).toMatch(
      /between 0 and 1440/i,
    );
    expect(validateWorkflowStages([{ ...badStages[0]!, offsetMinutes: 2000 }])).toMatch(
      /between 0 and 1440/i,
    );
    expect(validateWorkflowStages([{ ...badStages[0]!, offsetMinutes: Number.NaN }])).toMatch(
      /whole-number delay offset/i,
    );

    const { Ctor, sources } = createMockAudioContext();
    vi.stubGlobal("AudioContext", Ctor);
    const { fetchMock } = makeFakeFetch();
    vi.stubGlobal("fetch", fetchMock);

    let storeApi!: ReturnType<typeof useRailKural>;
    render(
      <RailKuralProvider>
        <StoreHarness onReady={(s) => (storeApi = s)} />
        <OutputPanel />
        <QueuePanel />
      </RailKuralProvider>,
    );

    fireEvent.click(screen.getByTestId("queue-toggle-workflow-builder"));
    fireEvent.click(screen.getByTestId("workflow-preset-delay_update"));

    // Both "Running Late" stages MUST expose delay minutes AND offset minutes inputs
    const stage0Offset = screen.getByTestId("workflow-stage-0-offset") as HTMLInputElement;
    const stage1Offset = screen.getByTestId("workflow-stage-1-offset") as HTMLInputElement;
    expect(stage0Offset.value).toBe("0");
    expect(stage1Offset.value).toBe("5");
    expect(screen.getByTestId("workflow-stage-0-delay")).toBeTruthy();
    expect(screen.getByTestId("workflow-stage-1-delay")).toBeTruthy();

    // Negative offset triggers clear validation alert instead of silently scheduling
    fireEvent.change(stage1Offset, { target: { value: "-2" } });
    fireEvent.click(screen.getByTestId("workflow-add-queue-btn"));
    expect(screen.getByTestId("workflow-error").textContent).toMatch(/between 0 and 1440/i);
    expect(storeApi.queue).toHaveLength(0);

    // Valid sequential offsets: Stage 1 = 0m, Stage 2 = 2m
    fireEvent.change(stage1Offset, { target: { value: "2" } });
    fireEvent.click(screen.getByTestId("workflow-start-btn"));

    // Stage 1 starts immediately; Stage 2 is scheduled for +2m; scheduler is armed automatically
    expect(storeApi.queue).toHaveLength(2);
    expect(storeApi.queue[0]?.status).toBe("playing");
    expect(storeApi.queue[1]?.status).toBe("pending");
    expect(storeApi.queue[1]?.scheduledAt).not.toBeNull();
    expect(storeApi.schedulerArmed).toBe(true);

    // Let async AudioContext resume + intro start settle, then finish Stage 1 intro + 3 voices
    await act(async () => {
      await flushAsyncSteps();
    });
    expect(MockHtmlAudio.instances.length).toBeGreaterThanOrEqual(1);
    await act(async () => {
      MockHtmlAudio.instances[0]?.finish();
      await flushAsyncSteps();
    });
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        await flushAsyncSteps();
        const nonLoop = sources.filter((s) => !s.loop);
        nonLoop[i]?.onended?.();
        await flushAsyncSteps();
      });
    }
    expect(storeApi.queue[0]?.status).toBe("completed");
    expect(storeApi.queue[1]?.status).toBe("pending");

    // Advance 2 minutes -> Stage 2 fires cleanly without overlapping Stage 1
    await act(async () => {
      vi.advanceTimersByTime(2 * 60_000 + 1500);
      await flushAsyncSteps();
    });
    expect(storeApi.queue[1]?.status).toBe("playing");
    expect(MockHtmlAudio.instances).toHaveLength(2);
  });

  it("integrates Quick Picks with queue, honours saved preference defaults, preserves queue & favourites across refresh, and keeps custom train edits synchronized", async () => {
    const customTrain: SampleTrain = {
      number: "06001",
      name: "Tambaram Special",
      origin: "Chennai Egmore",
      destination: "Madurai",
      via: ["Tambaram", "Villupuram"],
      departs: "10:15",
      arrives: "18:30",
      platform: 4,
      coaches: ["SLR", "GS", "S1", "B1"],
    };

    window.localStorage.setItem(STORAGE_KEYS.customTrains, JSON.stringify([customTrain]));
    window.localStorage.setItem(
      STORAGE_KEYS.favouriteTrains,
      JSON.stringify(["06001", "12635", "06001"]),
    );
    window.localStorage.setItem(STORAGE_KEYS.recentTrains, JSON.stringify(["06001", "06001"]));
    window.localStorage.setItem(
      STORAGE_KEYS.preferences,
      JSON.stringify({
        volume: 65,
        introEnabled: false,
        formPreferences: { languages: ["ta", "en"], voice: "male", playAd: true },
      }),
    );

    let storeApi!: ReturnType<typeof useRailKural>;
    const first = render(
      <RailKuralProvider>
        <StoreHarness onReady={(s) => (storeApi = s)} />
        <QuickTrainAccess />
        <StatusBoard form={DEFAULT_FORM} />
        <TrainDatabase />
        <QuickPicks />
        <QueuePanel />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("quick-synced-card-06001")).toBeInTheDocument();
    });

    // Duplicate saved favourites/recents were deduplicated cleanly while preserving leading zero
    expect(storeApi.favouriteTrains).toEqual(["06001", "12635"]);
    expect(storeApi.recentTrains).toEqual(["06001"]);

    // Queue a Quick Pick directly -> uses saved preference defaults (ta, en / locked female / playAd=true)
    fireEvent.click(screen.getByTestId("quick-pick-queue-12631"));
    expect(storeApi.queue).toHaveLength(1);
    const queuedFromQuickPick = storeApi.queue[0]!;
    expect(queuedFromQuickPick.form.languages).toEqual(["ta", "en"]);
    expect(queuedFromQuickPick.form.voice).toBe("female");
    expect(queuedFromQuickPick.form.playAd).toBe(true);
    expect(queuedFromQuickPick.sourceLabel).toBe("Quick Picks");

    // Queue synced custom/favourite train from Quick Picks
    fireEvent.click(screen.getByTestId("quick-synced-queue-06001"));
    expect(storeApi.queue).toHaveLength(2);
    expect(storeApi.queue[1]?.form.trainNumber).toBe("06001");
    expect(storeApi.queue[1]?.form.languages).toEqual(["ta", "en"]);
    expect(storeApi.queue[1]?.form.voice).toBe("female");

    // Existing queued announcements MUST NOT silently change when preferences are modified
    act(() => {
      storeApi.updatePreferences({
        formPreferences: { languages: ["hi"], voice: "female", playAd: false },
      });
    });
    expect(storeApi.queue[0]?.form.languages).toEqual(["ta", "en"]);
    expect(storeApi.queue[0]?.form.voice).toBe("female");
    expect(storeApi.queue[0]?.form.playAd).toBe(true);

    // Explicitly passing an override (like a Template with Tamil only) must NOT clobber user saved formPreferences
    const explicitTemplateForm = {
      ...applySampleTrain(DEFAULT_FORM, SAMPLE_TRAINS[1]!),
      languages: ["ta"] as const,
      voice: "female" as const,
      playAd: false,
    };
    act(() => {
      storeApi.generate({
        ...explicitTemplateForm,
        languages: [...explicitTemplateForm.languages],
      });
    });
    expect(storeApi.preferences.formPreferences).toEqual({
      languages: ["hi"],
      voice: "female",
      playAd: false,
    });

    // Editing custom train 06001 -> 06009 syncs TrainDatabase, QuickTrainAccess, StatusBoard, and QuickPicks
    fireEvent.click(screen.getByTestId("edit-train-06001"));
    const editForm = screen.getByTestId("edit-form-06001");
    fireEvent.change(within(editForm).getByLabelText("Edit train number"), {
      target: { value: "06009" },
    });
    fireEvent.change(within(editForm).getByLabelText("Edit train name"), {
      target: { value: "Kaveri Special" },
    });
    fireEvent.click(within(editForm).getByRole("button", { name: /Save changes/i }));

    await waitFor(() => {
      expect(screen.getByTestId("quick-favourite-06009")).toBeInTheDocument();
      expect(screen.getByTestId("quick-recent-06009")).toBeInTheDocument();
      expect(screen.getByTestId("status-row-06009")).toBeInTheDocument();
      expect(screen.getByTestId("quick-synced-card-06009")).toBeInTheDocument();
    });
    expect(
      within(screen.getByTestId("quick-synced-card-06009")).getByText("Kaveri Special"),
    ).toBeInTheDocument();

    // Unmount and remount to confirm reload persistence
    first.unmount();

    render(
      <RailKuralProvider>
        <StoreHarness onReady={(s) => (storeApi = s)} />
        <QuickTrainAccess />
        <QuickPicks />
        <QueuePanel />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("quick-favourite-06009")).toBeInTheDocument();
      expect(screen.getByTestId("quick-synced-card-06009")).toBeInTheDocument();
      expect(storeApi.queue).toHaveLength(2);
    });
    expect(storeApi.preferences.formPreferences).toEqual({
      languages: ["hi"],
      voice: "female",
      playAd: false,
    });

    // Resetting preferences restores defaults without mutating existing queued items
    act(() => {
      storeApi.resetPreferences();
    });
    expect(storeApi.queue[0]?.form.languages).toEqual(["ta", "en"]);
    expect(storeApi.queue[0]?.form.voice).toBe("female");
    expect(storeApi.queue[0]?.form.playAd).toBe(true);
  });

  it("distinguishes Ready, Scheduled, Overdue, Failed, and Completed queue statuses with clear badges, status filters, and overdue schedule clearing", async () => {
    const now = Date.now();
    // Seed a genuinely overdue item in persisted storage so hydration marks/loads it as overdue
    window.localStorage.setItem(
      STORAGE_KEYS.queue,
      JSON.stringify([
        {
          id: "overdue-seeded",
          form: DEFAULT_FORM,
          sourceLabel: "Manual Console",
          createdAt: now - 900_000,
          scheduledAt: now - 600_000,
          repeat: { enabled: false, intervalMinutes: 5, maxCount: 0, completedCount: 0 },
          status: "pending",
        },
      ]),
    );

    let storeApi!: ReturnType<typeof useRailKural>;
    render(
      <RailKuralProvider>
        <StoreHarness onReady={(s) => (storeApi = s)} />
        <QueuePanel />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("queue-status-badge-overdue-seeded")).toHaveTextContent("Overdue");
    });

    let readyId = "";
    let scheduledId = "";
    let failedId = "";

    act(() => {
      readyId = storeApi.enqueueForm(DEFAULT_FORM)!.item!.id;
      scheduledId = storeApi.enqueueForm(DEFAULT_FORM, { scheduledAt: now + 600_000 })!.item!.id;
      failedId = storeApi.enqueueForm(DEFAULT_FORM)!.item!.id;
      storeApi.updateQueueItem(failedId, { status: "failed", lastError: "Network timeout" });
    });

    expect(screen.getByTestId(`queue-status-badge-${readyId}`)).toHaveTextContent("Ready");
    expect(screen.getByTestId(`queue-status-badge-${scheduledId}`)).toHaveTextContent("Scheduled");
    expect(screen.getByTestId("queue-status-badge-overdue-seeded")).toHaveTextContent("Overdue");
    expect(screen.getByTestId(`queue-status-badge-${failedId}`)).toHaveTextContent("Failed");
    expect(screen.getByTestId("queue-summary-count").textContent).toContain("Scheduled: 1");
    expect(screen.getByTestId("queue-summary-count").textContent).toContain("Overdue: 1");
    expect(screen.getByTestId("queue-summary-count").textContent).toContain("Failed: 1");

    // Filter to Scheduled only
    fireEvent.click(screen.getByTestId("queue-filter-scheduled"));
    expect(screen.queryByTestId(`queue-item-${readyId}`)).toBeNull();
    expect(screen.getByTestId(`queue-item-${scheduledId}`)).toBeInTheDocument();

    // Filter to Overdue and clear schedule -> item recovers to Ready (pending, scheduledAt: null)
    fireEvent.click(screen.getByTestId("queue-filter-overdue"));
    expect(screen.getByTestId("queue-item-overdue-seeded")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("queue-edit-overdue-seeded"));
    fireEvent.click(within(screen.getByTestId("queue-editor-overdue-seeded")).getByText("Clear"));
    fireEvent.click(screen.getByTestId("save-queue-edit-overdue-seeded"));
    expect(storeApi.queue.find((q) => q.id === "overdue-seeded")?.status).toBe("pending");
    expect(storeApi.queue.find((q) => q.id === "overdue-seeded")?.scheduledAt).toBeNull();

    // Filter back to All -> recovered item now shows Ready badge
    fireEvent.click(screen.getByTestId("queue-filter-all"));
    expect(screen.getByTestId(`queue-item-${readyId}`)).toBeInTheDocument();
    expect(screen.getByTestId("queue-status-badge-overdue-seeded")).toHaveTextContent("Ready");
  });
});
