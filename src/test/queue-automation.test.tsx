import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockToastError = vi.hoisted(() => vi.fn());

vi.mock("sonner", async (importOriginal) => {
  const actual = await importOriginal<typeof import("sonner")>();
  return {
    ...actual,
    toast: { ...actual.toast, error: mockToastError },
  };
});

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
import { OutputPanel } from "@/components/railkural/OutputPanel";
import { QueuePanel } from "@/components/railkural/QueuePanel";
import { QuickTrainAccess } from "@/components/railkural/QuickTrainAccess";
import { TrainDatabase } from "@/components/railkural/TrainDatabase";
import { generateAnnouncement } from "@/lib/railkural/announcements";
import { INTRO_SOUND_PATH } from "@/lib/railkural/audio-engine";
import {
  applyHydrationOverdueCheck,
  buildQueueItemsFromWorkflow,
  buildWorkflowStageDrafts,
  createQueuedAnnouncement,
  duplicateQueuedAnnouncement,
  formatCountdown,
  formatLocalDateTimeInput,
  moveQueueItem,
  parseLocalDateTimeInput,
  validateRepeatConfig,
  validateScheduleInput,
} from "@/lib/railkural/queue";
import { DEFAULT_FORM, SAMPLE_TRAINS, applySampleTrain } from "@/lib/railkural/sample-data";
import { STORAGE_KEYS, loadPersistedQueue, sanitizeQueueItems } from "@/lib/railkural/storage";
import { RailKuralProvider, useRailKural } from "@/lib/railkural/store";
import type { HistoryEntry, QueuedAnnouncement } from "@/lib/railkural/types";
import { HistoryPage } from "@/routes/history";
import { QueuePage } from "@/routes/queue";
import { TemplatesPage } from "@/routes/templates";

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
        threshold: makeAudioParam(-24),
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

function makeFakeFetch(options: { failOnCall?: number } = {}) {
  let ttsCalls = 0;
  const requestedLanguages: string[] = [];

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

    if (url.includes(INTRO_SOUND_PATH) || url.endsWith("TRAN.mp3")) {
      return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 });
    }

    if (url.includes("/api/tts")) {
      ttsCalls += 1;
      const body = init?.body ? (JSON.parse(String(init.body)) as { languageCode?: string }) : {};
      requestedLanguages.push(body.languageCode ?? "");
      if (options.failOnCall && ttsCalls === options.failOnCall) {
        return new Response(
          JSON.stringify({ error: "Invalid speaker", code: "UNSUPPORTED_SPEAKER" }),
          {
            status: 400,
            headers: { "content-type": "application/json" },
          },
        );
      }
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

describe("Phase 6 Step 6 — Announcement Queue, Scheduling, Repeats & Workflows", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockToastError.mockClear();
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

  it("keeps queue changes in memory and warns when browser storage rejects persistence", () => {
    const originalSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
      if (key === STORAGE_KEYS.queue) {
        throw new DOMException("Storage quota exceeded", "QuotaExceededError");
      }
      return originalSetItem.call(this, key, value);
    });

    let storeApi!: ReturnType<typeof useRailKural>;
    render(
      <RailKuralProvider>
        <StoreHarness onReady={(store) => (storeApi = store)} />
      </RailKuralProvider>,
    );

    let enqueueOk = false;
    act(() => {
      enqueueOk = storeApi.enqueueForm(DEFAULT_FORM).ok;
    });

    expect(enqueueOk).toBe(true);
    expect(mockToastError).toHaveBeenCalledWith(
      "Queue changes are available for this visit, but browser storage could not save them. They may be lost after a refresh.",
      { duration: 8000 },
    );
    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(storeApi.queue).toHaveLength(1);
    act(() => {
      storeApi.enqueueForm(DEFAULT_FORM);
    });
    expect(storeApi.queue).toHaveLength(2);
    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(STORAGE_KEYS.queue)).toBeNull();
  });

  it("validates local date+time strictly without silent calendar rollover, validates repeat bounds, and builds workflow stages", () => {
    expect(parseLocalDateTimeInput("2027-02-30T10:30")).toBeNull();
    expect(parseLocalDateTimeInput("not-a-date")).toBeNull();
    const validTs = parseLocalDateTimeInput("2028-04-15T14:25");
    expect(validTs).not.toBeNull();
    expect(formatLocalDateTimeInput(validTs!)).toBe("2028-04-15T14:25");

    const nowMs = Date.UTC(2027, 0, 1, 10, 0, 0);
    expect(validateScheduleInput("", nowMs).ok).toBe(false);
    expect(validateScheduleInput("2026-12-31T10:00", nowMs).ok).toBe(false);
    expect(validateScheduleInput("2028-01-01T10:00", nowMs).ok).toBe(true);

    expect(formatCountdown(nowMs + 65_000, nowMs)).toBe("01m 05s");
    expect(formatCountdown(nowMs - 1000, nowMs)).toBe("Due now");

    expect(
      validateRepeatConfig({ enabled: true, intervalMinutes: 0, maxCount: 2, completedCount: 0 }),
    ).not.toBeNull();
    expect(
      validateRepeatConfig({ enabled: true, intervalMinutes: 5, maxCount: 51, completedCount: 0 }),
    ).not.toBeNull();
    expect(
      validateRepeatConfig({ enabled: true, intervalMinutes: 10, maxCount: 4, completedCount: 0 }),
    ).toBeNull();

    const item1 = createQueuedAnnouncement(DEFAULT_FORM);
    const item2 = duplicateQueuedAnnouncement(item1);
    expect(item2.id).not.toBe(item1.id);
    expect(item2.form.trainNumber).toBe(item1.form.trainNumber);
    const reordered = moveQueueItem([item1, item2], item2.id, "up");
    expect(reordered.map((i) => i.id)).toEqual([item2.id, item1.id]);

    const arrivalDrafts = buildWorkflowStageDrafts("arrival_cycle", DEFAULT_FORM);
    expect(arrivalDrafts.map((d) => d.type)).toEqual(["arriving", "on_platform", "departing"]);
    const delayDrafts = buildWorkflowStageDrafts("delay_update", DEFAULT_FORM);
    expect(delayDrafts.map((d) => d.type)).toEqual(["late", "late"]);
    const pfDrafts = buildWorkflowStageDrafts("platform_change", DEFAULT_FORM);
    expect(pfDrafts.map((d) => d.type)).toEqual(["arriving", "on_platform"]);
    const built = buildQueueItemsFromWorkflow(
      "Arrival cycle",
      arrivalDrafts,
      DEFAULT_FORM,
      1_700_000_000_000,
    );
    expect(built).toHaveLength(3);
    expect(built[0]?.workflow?.stageIndex).toBe(0);
    expect(built[2]?.workflow?.stageCount).toBe(3);
  });

  it("persists queue to railkural.queue.v1, handles corrupted storage cleanly, hydrates SSR-safely, and marks missed scheduled items as overdue without auto-playing", async () => {
    window.localStorage.setItem(STORAGE_KEYS.queue, "{broken json");
    expect(loadPersistedQueue()).toBeUndefined();

    expect(sanitizeQueueItems([{ id: "bad" }, "x"])).toEqual([]);

    const pastMs = Date.now() - 600_000;
    const overdueItem: QueuedAnnouncement = createQueuedAnnouncement(DEFAULT_FORM, {
      scheduledAt: pastMs,
      status: "pending",
      sourceLabel: "Saved earlier",
    });
    const overdueItem2: QueuedAnnouncement = createQueuedAnnouncement(DEFAULT_FORM, {
      scheduledAt: pastMs,
      status: "pending",
      sourceLabel: "Overdue play test",
    });
    const duplicateSameId: QueuedAnnouncement = { ...overdueItem };
    window.localStorage.setItem(
      STORAGE_KEYS.queue,
      JSON.stringify([overdueItem, duplicateSameId, overdueItem2]),
    );

    // Preserved unrelated persisted data check
    window.localStorage.setItem(STORAGE_KEYS.favouriteTrains, JSON.stringify(["12635"]));
    const tree = (
      <RailKuralProvider>
        <OutputPanel />
        <QueuePanel />
      </RailKuralProvider>
    );
    const html = renderToString(tree);
    expect(html).toContain("Announcement Queue &amp; Scheduler");

    const { Ctor, sources } = createMockAudioContext();
    vi.stubGlobal("AudioContext", Ctor);
    const { fetchMock } = makeFakeFetch();
    vi.stubGlobal("fetch", fetchMock);
    const container = document.createElement("div");
    container.innerHTML = html;
    document.body.appendChild(container);
    const root = hydrateRoot(container, tree);

    try {
      await waitFor(() => {
        expect(screen.getByTestId(`queue-item-${overdueItem.id}`).getAttribute("data-status")).toBe(
          "overdue",
        );
        expect(
          screen.getByTestId(`queue-item-${overdueItem2.id}`).getAttribute("data-status"),
        ).toBe("overdue");
      });

      // Must NOT auto-play overdue items without explicit confirmation
      expect(fetchMock).not.toHaveBeenCalled();

      // Verify existing favourites were untouched and queue was sanitized (deduped + overdue)
      const persistedAfter = loadPersistedQueue();
      expect(persistedAfter).toHaveLength(2);
      expect(persistedAfter?.[0]?.status).toBe("overdue");
      expect(window.localStorage.getItem(STORAGE_KEYS.favouriteTrains)).toBe('["12635"]');

      // Rescheduling an overdue item clears overdue status back to pending
      fireEvent.click(screen.getByTestId(`queue-edit-${overdueItem.id}`));
      const futureStr = formatLocalDateTimeInput(Date.now() + 3_600_000);
      fireEvent.change(screen.getByLabelText("Edit scheduled local date and time"), {
        target: { value: futureStr },
      });
      fireEvent.click(screen.getByTestId(`save-queue-edit-${overdueItem.id}`));
      await waitFor(() => {
        expect(screen.getByTestId(`queue-item-${overdueItem.id}`).getAttribute("data-status")).toBe(
          "pending",
        );
      });

      // Cancelling a scheduled item marks it cancelled
      fireEvent.click(screen.getByTestId(`queue-cancel-${overdueItem.id}`));
      await waitFor(() => {
        expect(screen.getByTestId(`queue-item-${overdueItem.id}`).getAttribute("data-status")).toBe(
          "cancelled",
        );
      });

      // Manual confirmation ("Play now") on an overdue item starts playback cleanly
      fireEvent.click(screen.getByTestId(`queue-play-now-${overdueItem2.id}`));
      await waitFor(() => {
        expect(
          screen.getByTestId(`queue-item-${overdueItem2.id}`).getAttribute("data-status"),
        ).toBe("playing");
        expect(MockHtmlAudio.instances.length).toBeGreaterThanOrEqual(1);
      });
      await act(async () => {
        MockHtmlAudio.instances[0]!.finish();
      });
      for (let langStep = 0; langStep < 3; langStep++) {
        await waitFor(() => {
          expect(sources.filter((s) => !s.loop).length).toBeGreaterThan(langStep);
        });
        await act(async () => {
          sources.filter((s) => !s.loop)[langStep]!.onended?.();
        });
      }
      await waitFor(() => {
        expect(
          screen.getByTestId(`queue-item-${overdueItem2.id}`).getAttribute("data-status"),
        ).toBe("completed");
      });

      // Verify applyHydrationOverdueCheck handles interrupted "playing" entries safely
      const playingOverdue = applyHydrationOverdueCheck(
        [createQueuedAnnouncement(DEFAULT_FORM, { scheduledAt: pastMs, status: "playing" })],
        Date.now(),
      );
      expect(playingOverdue[0]?.status).toBe("overdue");
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("supports queue CRUD, inline editing, duplicate entries with same train/type, reordering, and two-step clear confirmation", async () => {
    render(
      <RailKuralProvider>
        <ControlPanel />
        <QueuePanel />
      </RailKuralProvider>,
    );

    // Add current announcement twice (duplicates allowed with unique IDs)
    fireEvent.click(screen.getByTestId("queue-add-current-btn"));
    fireEvent.click(screen.getByTestId("queue-add-current-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("queue-summary-count").textContent).toContain("Total: 2");
    });

    const itemsContainer = screen.getByTestId("queue-items-list");
    const firstId = itemsContainer.children[0]!.getAttribute("data-testid")!.replace(
      "queue-item-",
      "",
    );
    const secondId = itemsContainer.children[1]!.getAttribute("data-testid")!.replace(
      "queue-item-",
      "",
    );
    expect(firstId).not.toBe(secondId);

    // Edit second item train name & type
    fireEvent.click(screen.getByTestId(`queue-edit-${secondId}`));
    fireEvent.change(screen.getByLabelText("Edit queued train name"), {
      target: { value: "Pallavan Express" },
    });
    fireEvent.change(screen.getByLabelText("Edit queued announcement type"), {
      target: { value: "departing" },
    });
    fireEvent.click(screen.getByTestId(`save-queue-edit-${secondId}`));

    await waitFor(() => {
      expect(
        within(screen.getByTestId(`queue-item-${secondId}`)).getByText("Pallavan Express"),
      ).toBeTruthy();
    });

    // Reorder second item UP
    fireEvent.click(screen.getByTestId(`queue-move-up-${secondId}`));
    await waitFor(() => {
      expect(screen.getByTestId("queue-items-list").children[0]!.getAttribute("data-testid")).toBe(
        `queue-item-${secondId}`,
      );
    });

    // Duplicate item
    fireEvent.click(screen.getByTestId(`queue-duplicate-${secondId}`));
    await waitFor(() => {
      expect(screen.getByTestId("queue-summary-count").textContent).toContain("Total: 3");
    });

    // Remove one item
    fireEvent.click(screen.getByTestId(`queue-remove-${firstId}`));
    await waitFor(() => {
      expect(screen.getByTestId("queue-summary-count").textContent).toContain("Total: 2");
    });

    // Clear with confirmation
    fireEvent.click(screen.getByTestId("queue-clear-btn"));
    fireEvent.click(screen.getByTestId("queue-confirm-clear-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("queue-empty-state")).toBeTruthy();
    });
  });

  it("plays queue sequentially using OutputPanel with TRAN.mp3 intro + Tamil preload, guards duplicate clicks, pauses/resumes, skips, and handles errors with retry", async () => {
    const { Ctor, ctx, sources } = createMockAudioContext();
    vi.stubGlobal("AudioContext", Ctor);
    const { fetchMock, requestedLanguages } = makeFakeFetch({ failOnCall: 4 });
    vi.stubGlobal("fetch", fetchMock);

    let storeApi!: ReturnType<typeof useRailKural>;
    render(
      <RailKuralProvider>
        <StoreHarness onReady={(s) => (storeApi = s)} />
        <OutputPanel />
        <QueuePanel />
      </RailKuralProvider>,
    );

    const trainA = SAMPLE_TRAINS[0]!;
    const trainB = SAMPLE_TRAINS[1]!;

    let idA = "";
    let idB = "";
    act(() => {
      idA = storeApi.enqueueTrain(trainA)!.item!.id;
      idB = storeApi.enqueueTrain(trainB)!.item!.id;
    });

    // Click Play Queue and immediately click a second time (duplicate guard)
    fireEvent.click(screen.getByTestId("queue-play-btn"));
    let secondClickOk = true;
    act(() => {
      secondClickOk = storeApi.playQueue().ok;
    });
    expect(secondClickOk).toBe(false);

    // Wait for TRAN.mp3 intro to start and verify Tamil TTS was concurrently preloaded
    await waitFor(() => {
      expect(MockHtmlAudio.instances.length).toBeGreaterThanOrEqual(1);
    });
    const intro1 = MockHtmlAudio.instances[0]!;
    expect(intro1.src).toContain("TRAN.mp3");
    await waitFor(() => {
      expect(requestedLanguages[0]).toBe("ta-IN");
    });

    // Finish intro -> Tamil plays
    await act(async () => {
      intro1.finish();
    });
    await waitFor(() => {
      expect(sources.some((s) => !s.loop)).toBe(true);
    });

    // Pause and resume queue playback preserves position
    fireEvent.click(screen.getByTestId("queue-pause-btn"));
    expect(storeApi.playbackState.status).toBe("paused");
    expect(ctx.suspend).toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("queue-resume-btn"));
    expect(storeApi.playbackState.status).toBe("playing");
    expect(ctx.resume).toHaveBeenCalled();

    // Complete Tamil, Hindi, English buffers for Item A
    for (let langStep = 0; langStep < 3; langStep++) {
      await waitFor(() => {
        const nonLoop = sources.filter((s) => !s.loop);
        expect(nonLoop.length).toBeGreaterThan(langStep);
      });
      const currentVoice = sources.filter((s) => !s.loop)[langStep]!;
      await act(async () => {
        currentVoice.onended?.();
      });
    }

    // Item A completed -> Item B auto-started; Call #4 (Tamil for Item B) returns 400 UNSUPPORTED_SPEAKER -> failed state
    await waitFor(() => {
      expect(screen.getByTestId(`queue-item-${idA}`).getAttribute("data-status")).toBe("completed");
    });
    await waitFor(() => {
      expect(MockHtmlAudio.instances.length).toBeGreaterThanOrEqual(2);
    });
    const intro2 = MockHtmlAudio.instances[1]!;
    await act(async () => {
      intro2.finish();
    });
    await waitFor(() => {
      expect(screen.getByTestId(`queue-item-${idB}`).getAttribute("data-status")).toBe("failed");
      expect(screen.getByTestId(`queue-item-error-${idB}`)).toBeTruthy();
    });

    // Retry Item B now succeeds (Call #5 returns 200)
    fireEvent.click(screen.getByTestId(`queue-retry-${idB}`));
    await waitFor(() => {
      expect(screen.getByTestId(`queue-item-${idB}`).getAttribute("data-status")).toBe("playing");
    });
    await waitFor(() => {
      expect(MockHtmlAudio.instances.length).toBeGreaterThanOrEqual(3);
    });
    const intro3 = MockHtmlAudio.instances[2]!;
    await act(async () => {
      intro3.finish();
    });

    // Test Skip Current during active playback
    expect(storeApi.queue.find((q) => q.id === idB)?.lastError).toBeUndefined();
    fireEvent.click(screen.getByTestId("queue-skip-btn"));
    await waitFor(() => {
      expect(screen.getByTestId(`queue-item-${idB}`).getAttribute("data-status")).toBe("cancelled");
      expect(storeApi.playbackState.status).toBe("idle");
    });
  });

  it("handles repeat intervals without overlap, tab visibility pause, scheduled playback when armed, and timer cleanup", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2028, 3, 15, 10, 0, 0));

    const { Ctor, sources } = createMockAudioContext();
    vi.stubGlobal("AudioContext", Ctor);
    const { fetchMock } = makeFakeFetch();
    vi.stubGlobal("fetch", fetchMock);

    let storeApi!: ReturnType<typeof useRailKural>;
    const { unmount } = render(
      <RailKuralProvider>
        <StoreHarness onReady={(s) => (storeApi = s)} />
        <OutputPanel />
        <QueuePanel />
      </RailKuralProvider>,
    );

    const clearIntervalSpy = vi.spyOn(window, "clearInterval");

    const scheduleStr = "2028-04-15T10:01";
    fireEvent.click(screen.getByTestId("queue-toggle-schedule-add"));
    fireEvent.change(screen.getByLabelText("Scheduled local date and time"), {
      target: { value: scheduleStr },
    });
    fireEvent.click(screen.getByLabelText("Repeat announcement automatically"));
    fireEvent.change(screen.getByLabelText("Custom repeat interval minutes"), {
      target: { value: "5" },
    });
    fireEvent.change(screen.getByLabelText("Maximum repeat count"), {
      target: { value: "2" },
    });
    fireEvent.click(screen.getByTestId("confirm-add-scheduled-btn"));

    const queuedId = storeApi.queue[0]!.id;
    expect(storeApi.queue[0]?.repeat).toMatchObject({
      enabled: true,
      intervalMinutes: 5,
      maxCount: 2,
      completedCount: 0,
    });
    expect(screen.getByTestId("next-scheduled-countdown").textContent).toContain("01m 00s");

    // Simulate hidden tab: due item must wait and show visibility notice even if armed
    fireEvent.click(screen.getByTestId("toggle-scheduler-arm"));
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));

    await act(async () => {
      vi.advanceTimersByTime(61_000);
    });
    expect(screen.getByTestId("scheduler-blocked-alert").textContent).toContain("Tab is inactive");
    expect(storeApi.queue[0]?.status).toBe("pending");

    // Tab becomes visible -> scheduled item starts playback
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    document.dispatchEvent(new Event("visibilitychange"));

    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(storeApi.queue[0]?.status).toBe("playing");

    // Finish intro + all 3 voice segments -> completedCount increments to 1/2 and reschedules for +5m without overlap
    await act(async () => {
      await Promise.resolve();
      MockHtmlAudio.instances[0]?.finish();
      await Promise.resolve();
    });
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        const nonLoop = sources.filter((s) => !s.loop);
        nonLoop[i]?.onended?.();
        await Promise.resolve();
      });
    }

    expect(storeApi.queue[0]?.status).toBe("pending");
    expect(storeApi.queue[0]?.repeat.completedCount).toBe(1);
    expect(screen.getByTestId(`queue-repeat-indicator-${queuedId}`).textContent).toContain(
      "Repeat 1/2 · Every 5m",
    );

    // Advance 5 minutes for final repeat run (2/2) -> transitions to completed without scheduling 3rd run
    await act(async () => {
      vi.advanceTimersByTime(5 * 60_000 + 1500);
    });
    expect(storeApi.queue[0]?.status).toBe("playing");

    await act(async () => {
      await Promise.resolve();
      MockHtmlAudio.instances[1]?.finish();
      await Promise.resolve();
    });
    for (let i = 3; i < 6; i++) {
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        const nonLoop = sources.filter((s) => !s.loop);
        nonLoop[i]?.onended?.();
        await Promise.resolve();
      });
    }

    expect(storeApi.queue[0]?.lastError).toBeUndefined();
    expect(storeApi.queue[0]?.status).toBe("completed");
    expect(storeApi.queue[0]?.repeat.completedCount).toBe(2);

    // Reject past date in Schedule / Repeat drawer
    fireEvent.click(screen.getByTestId("queue-toggle-schedule-add"));
    fireEvent.change(screen.getByLabelText("Scheduled local date and time"), {
      target: { value: "2027-01-01T08:00" },
    });
    fireEvent.click(screen.getByTestId("confirm-add-scheduled-btn"));
    expect(screen.getByTestId("add-schedule-error").textContent).toContain("future");

    unmount();
    expect(clearIntervalSpy).toHaveBeenCalled();
  });

  it("preserves a scheduled item when Play now is rejected while another item is active", async () => {
    const { Ctor } = createMockAudioContext();
    vi.stubGlobal("AudioContext", Ctor);
    const { fetchMock } = makeFakeFetch();
    vi.stubGlobal("fetch", fetchMock);

    let storeApi!: ReturnType<typeof useRailKural>;
    const { unmount } = render(
      <RailKuralProvider>
        <StoreHarness onReady={(s) => (storeApi = s)} />
        <OutputPanel />
      </RailKuralProvider>,
    );

    const scheduledAt = Date.now() + 60_000;
    let activeId = "";
    let scheduledId = "";
    let rejected: ReturnType<typeof storeApi.playQueueItemNow> | undefined;

    act(() => {
      activeId = storeApi.enqueueTrain(SAMPLE_TRAINS[0]!).item!.id;
      scheduledId = storeApi.enqueueTrain(SAMPLE_TRAINS[1]!, { scheduledAt }).item!.id;
      expect(storeApi.playQueueItemNow(activeId).ok).toBe(true);
      rejected = storeApi.playQueueItemNow(scheduledId);
    });

    expect(rejected?.ok).toBe(false);
    expect(storeApi.queue.find((item) => item.id === activeId)?.status).toBe("playing");
    expect(storeApi.queue.find((item) => item.id === scheduledId)).toMatchObject({
      status: "pending",
      scheduledAt,
    });

    unmount();
  });

  it("supports Play Next (single item without auto-advance), Stop Queue, and disabling repeat", async () => {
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

    let id1 = "";
    let id2 = "";
    act(() => {
      id1 = storeApi.enqueueTrain(SAMPLE_TRAINS[0]!)!.item!.id;
      id2 = storeApi.enqueueTrain(SAMPLE_TRAINS[1]!)!.item!.id;
      storeApi.enqueueTrain(SAMPLE_TRAINS[2]!);
      storeApi.updateQueueItem(id2, {
        repeat: { enabled: true, intervalMinutes: 10, maxCount: 3, completedCount: 0 },
      });
    });

    // Disable repeat on item 2 via inline edit
    fireEvent.click(screen.getByTestId(`queue-edit-${id2}`));
    fireEvent.click(screen.getByLabelText("Edit repeat enabled"));
    fireEvent.click(screen.getByTestId(`save-queue-edit-${id2}`));
    expect(storeApi.queue.find((q) => q.id === id2)?.repeat.enabled).toBe(false);

    // Play Next plays only Item 1 and does NOT auto-advance to Item 2
    fireEvent.click(screen.getByTestId("queue-play-next-btn"));
    await waitFor(() => {
      expect(MockHtmlAudio.instances.length).toBeGreaterThanOrEqual(1);
    });
    await act(async () => {
      MockHtmlAudio.instances[0]!.finish();
    });
    for (let langStep = 0; langStep < 3; langStep++) {
      await waitFor(() => {
        expect(sources.filter((s) => !s.loop).length).toBeGreaterThan(langStep);
      });
      await act(async () => {
        sources.filter((s) => !s.loop)[langStep]!.onended?.();
      });
    }

    await waitFor(() => {
      expect(screen.getByTestId(`queue-item-${id1}`).getAttribute("data-status")).toBe("completed");
    });
    expect(screen.getByTestId(`queue-item-${id2}`).getAttribute("data-status")).toBe("pending");
    expect(storeApi.playbackState.status).toBe("idle");

    // Play Queue starts Item 2, then Stop Queue stops Item 2 cleanly (returns to pending) without advancing to Item 3
    fireEvent.click(screen.getByTestId("queue-play-btn"));
    await waitFor(() => {
      expect(screen.getByTestId(`queue-item-${id2}`).getAttribute("data-status")).toBe("playing");
    });
    fireEvent.click(screen.getByTestId("queue-stop-btn"));
    await waitFor(() => {
      expect(screen.getByTestId(`queue-item-${id2}`).getAttribute("data-status")).toBe("pending");
      expect(storeApi.playbackState.status).toBe("idle");
    });
    expect(storeApi.queue.find((q) => q.id === id2)?.statusNote).toContain("Stopped by operator");
    expect(storeApi.queue[2]?.status).toBe("pending");
  });

  it("builds, customises, and queues automated workflows for all 3 workflow presets", async () => {
    let storeApi!: ReturnType<typeof useRailKural>;
    render(
      <RailKuralProvider>
        <StoreHarness onReady={(s) => (storeApi = s)} />
        <QueuePanel />
      </RailKuralProvider>,
    );

    fireEvent.click(screen.getByTestId("queue-toggle-workflow-builder"));
    expect(screen.getByTestId("workflow-stage-0")).toBeTruthy();
    expect(screen.getByTestId("workflow-stage-2")).toBeTruthy();

    // Remove Stage 2 from arrival cycle and add remaining stages
    fireEvent.click(screen.getByLabelText("Remove stage 2"));
    expect(screen.queryByTestId("workflow-stage-2")).toBeNull();
    fireEvent.click(screen.getByTestId("workflow-add-queue-btn"));

    await waitFor(() => {
      expect(storeApi.queue).toHaveLength(2);
      expect(storeApi.queue[0]?.form.type).toBe("arriving");
      expect(storeApi.queue[1]?.form.type).toBe("departing");
    });

    // Switch to Delay update & Platform change presets
    fireEvent.click(screen.getByTestId("queue-toggle-workflow-builder"));
    fireEvent.click(screen.getByTestId("workflow-preset-delay_update"));
    fireEvent.click(screen.getByTestId("workflow-add-queue-btn"));

    await waitFor(() => {
      expect(storeApi.queue).toHaveLength(4);
      expect(storeApi.queue[2]?.form.type).toBe("late");
      expect(storeApi.queue[3]?.form.type).toBe("late");
    });

    fireEvent.click(screen.getByTestId("queue-toggle-workflow-builder"));
    fireEvent.click(screen.getByTestId("workflow-preset-platform_change"));
    fireEvent.click(screen.getByTestId("workflow-add-queue-btn"));

    await waitFor(() => {
      expect(storeApi.queue).toHaveLength(6);
      expect(storeApi.queue[4]?.form.type).toBe("arriving");
      expect(storeApi.queue[5]?.form.type).toBe("on_platform");
    });
  });

  it("enqueues announcements from ControlPanel, QuickTrainAccess (Favourites/Recents), TrainDatabase, TemplatesPage, HistoryPage, and preserves queue across resetPreferences", async () => {
    const train = SAMPLE_TRAINS[0]!;
    const formFromTrain = applySampleTrain(DEFAULT_FORM, train);
    const historyEntry: HistoryEntry = {
      id: "hist-queue-test",
      createdAt: Date.now() - 10_000,
      form: formFromTrain,
      script: generateAnnouncement(formFromTrain),
    };

    window.localStorage.setItem(STORAGE_KEYS.favouriteTrains, JSON.stringify([train.number]));
    window.localStorage.setItem(STORAGE_KEYS.recentTrains, JSON.stringify([train.number]));
    window.localStorage.setItem(STORAGE_KEYS.history, JSON.stringify([historyEntry]));

    let storeApi!: ReturnType<typeof useRailKural>;
    render(
      <RailKuralProvider>
        <StoreHarness onReady={(s) => (storeApi = s)} />
        <QuickTrainAccess />
        <ControlPanel />
        <TrainDatabase />
        <TemplatesPage />
        <HistoryPage />
        <QueuePage />
      </RailKuralProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId(`quick-favourite-queue-${train.number}`)).toBeTruthy();
    });

    // 1. ControlPanel "Add to queue"
    fireEvent.click(screen.getByTestId("control-add-to-queue"));
    // 2. QuickTrainAccess Favourite & Recent queue buttons
    fireEvent.click(screen.getByTestId(`quick-favourite-queue-${train.number}`));
    fireEvent.click(screen.getByTestId(`quick-recent-queue-${train.number}`));
    // 3. TrainDatabase card "Add to queue"
    fireEvent.click(screen.getByTestId(`queue-train-${SAMPLE_TRAINS[1]!.number}`));
    // 4. Saved Template card "Add to queue"
    fireEvent.click(screen.getByTestId("queue-template-demo-vaigai-departing"));
    // 5. History card "Add to queue"
    fireEvent.click(screen.getByTestId(`queue-history-${historyEntry.id}`));

    await waitFor(() => {
      expect(storeApi.queue).toHaveLength(6);
    });

    // Factory reset preferences must NOT delete queue
    act(() => {
      storeApi.resetPreferences();
    });
    expect(storeApi.queue).toHaveLength(6);
    expect(loadPersistedQueue()).toHaveLength(6);
  });
});
