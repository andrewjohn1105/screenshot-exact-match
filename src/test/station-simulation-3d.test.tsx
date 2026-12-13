import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ControlPanel } from "@/components/railkural/ControlPanel";
import { LedDisplay } from "@/components/railkural/LedDisplay";
import { StationScene } from "@/components/railkural/StationScene";
import { CAMERA_ANGLES } from "@/components/railkural/scene/camera";
import {
  LED_LANGUAGE_CYCLE_SEC,
  computeLedBlinkOn,
  computeLedFlickerFactor,
  computeMarqueeOffsetPx,
  createPlatformLedRenderer,
  formatCoachBadgeLabel,
  formatPlatformLedPayload,
  formatStationLedBoardData,
  formatTrilingualBoardPayload,
  resolveLedDisplayLanguage,
} from "@/components/railkural/scene3d/LedSignTextures";
import {
  LED_FONT_FAMILIES,
  ensureLedFontsLoaded,
  getLedFontState,
  resetLedFontLoaderForTests,
} from "@/components/railkural/scene3d/ledFonts";
import { buildStationEnvironment } from "@/components/railkural/scene3d/buildStationEnvironment";
import { disposeObjectTree } from "@/components/railkural/scene3d/materials";
import { DEFAULT_FORM, SAMPLE_TRAINS, applySampleTrain } from "@/lib/railkural/sample-data";
import {
  ARRIVAL_DURATION_SEC,
  ARRIVAL_START_X,
  AUTO_CAMERA_SEQUENCE,
  DEFAULT_CAMERA_STEP_SEC,
  DEFAULT_PLATFORM_WAIT_SEC,
  DEPART_DURATION_SEC,
  PLATFORM_STOP_LEAD_X,
  computeTrainCycleTiming,
  evaluateAutoCameraSequence,
  evaluateTrainKinematics,
  resolveCoachCodes,
  resolveDynamicCameraPose,
} from "@/lib/railkural/simulation";
import { RailKuralProvider, useRailKural } from "@/lib/railkural/store";

describe("Phase 5 continuous train simulation kinematics", () => {
  it("resolves parsed coach compositions with a sensible default fallback", () => {
    expect(resolveCoachCodes("SLR, GS, S1, B1, A1, SLR")).toEqual([
      "SLR",
      "GS",
      "S1",
      "B1",
      "A1",
      "SLR",
    ]);
    expect(resolveCoachCodes("")).toEqual(["SLR", "GS", "S1", "S2", "B1", "A1", "SLR"]);
  });

  it("models arriving train braking deceleration smoothly into platform berth", () => {
    const start = evaluateTrainKinematics({ ...DEFAULT_FORM, type: "arriving" }, 0);
    const mid = evaluateTrainKinematics(
      { ...DEFAULT_FORM, type: "arriving" },
      ARRIVAL_DURATION_SEC * 0.5,
    );
    const stopped = evaluateTrainKinematics(
      { ...DEFAULT_FORM, type: "arriving" },
      ARRIVAL_DURATION_SEC + 1,
    );

    expect(start.trainPresent).toBe(true);
    expect(start.phase).toBe("approaching");
    expect(start.leadX).toBeCloseTo(ARRIVAL_START_X, 3);
    expect(start.speedMetersPerSec).toBeGreaterThan(mid.speedMetersPerSec);
    expect(mid.leadX).toBeGreaterThan(ARRIVAL_START_X);
    expect(mid.leadX).toBeLessThan(PLATFORM_STOP_LEAD_X);
    expect(stopped.phase).toBe("stopped");
    expect(stopped.leadX).toBeCloseTo(PLATFORM_STOP_LEAD_X, 3);
    expect(stopped.speedMetersPerSec).toBe(0);
  });

  it("models departing train clearing the platform and fog before exiting", () => {
    const waitDurationSec = DEFAULT_PLATFORM_WAIT_SEC;
    const dwell = evaluateTrainKinematics({ ...DEFAULT_FORM, type: "departing" }, 0.4, {
      waitDurationSec,
    });
    const accelerating = evaluateTrainKinematics(
      { ...DEFAULT_FORM, type: "departing" },
      1.1 + DEPART_DURATION_SEC * 0.6,
      { waitDurationSec },
    );
    const timing = computeTrainCycleTiming(dwell.rakeLength, waitDurationSec);
    const exiting = evaluateTrainKinematics(
      { ...DEFAULT_FORM, type: "departing" },
      1.1 + DEPART_DURATION_SEC - 0.01,
      { waitDurationSec },
    );
    const cleared = evaluateTrainKinematics(
      { ...DEFAULT_FORM, type: "departing" },
      1.1 + DEPART_DURATION_SEC + 0.2,
      { waitDurationSec },
    );

    expect(dwell.phase).toBe("stopped");
    expect(dwell.leadX).toBeCloseTo(PLATFORM_STOP_LEAD_X, 3);
    expect(dwell.speedMetersPerSec).toBe(0);
    expect(accelerating.phase).toBe("departing");
    expect(accelerating.leadX).toBeGreaterThan(PLATFORM_STOP_LEAD_X);
    expect(accelerating.speedMetersPerSec).toBeGreaterThan(0);
    expect(exiting.leadX).toBeGreaterThan(timing.departEndX - 1);
    expect(exiting.leadX - exiting.rakeLength).toBeGreaterThan(80);
    expect(cleared.phase).toBe("exited");
    expect(cleared.trainPresent).toBe(false);
  });

  it("loops seamlessly through 5+ consecutive approach -> stop -> depart -> exit cycles", () => {
    const waitDurationSec = 3.5;
    const form = { ...DEFAULT_FORM, type: "arriving" as const };
    const sample0 = evaluateTrainKinematics(form, 0, { waitDurationSec });
    const timing = computeTrainCycleTiming(sample0.rakeLength, waitDurationSec);

    for (let cycle = 0; cycle < 6; cycle++) {
      const base = cycle * timing.totalCycleSec;

      const approachStart = evaluateTrainKinematics(form, base + 0.05, { waitDurationSec });
      expect(approachStart.cycleIndex).toBe(cycle);
      expect(approachStart.phase).toBe("approaching");
      expect(approachStart.trainPresent).toBe(true);
      expect(approachStart.speedMetersPerSec).toBeGreaterThan(0);
      expect(approachStart.leadX).toBeLessThan(0);

      const stoppedMid = evaluateTrainKinematics(
        form,
        base + timing.arrivalSec + waitDurationSec * 0.5,
        { waitDurationSec },
      );
      expect(stoppedMid.cycleIndex).toBe(cycle);
      expect(stoppedMid.phase).toBe("stopped");
      expect(stoppedMid.trainPresent).toBe(true);
      expect(stoppedMid.leadX).toBeCloseTo(PLATFORM_STOP_LEAD_X, 3);
      expect(stoppedMid.speedMetersPerSec).toBe(0);

      const departMid = evaluateTrainKinematics(
        form,
        base + timing.arrivalSec + waitDurationSec + timing.departSec * 0.65,
        { waitDurationSec },
      );
      expect(departMid.cycleIndex).toBe(cycle);
      expect(departMid.phase).toBe("departing");
      expect(departMid.trainPresent).toBe(true);
      expect(departMid.leadX).toBeGreaterThan(PLATFORM_STOP_LEAD_X);
      expect(departMid.speedMetersPerSec).toBeGreaterThan(0);

      const exitedGap = evaluateTrainKinematics(
        form,
        base + timing.arrivalSec + waitDurationSec + timing.departSec + 0.25,
        { waitDurationSec },
      );
      expect(exitedGap.cycleIndex).toBe(cycle);
      expect(exitedGap.phase).toBe("exited");
      expect(exitedGap.trainPresent).toBe(false);
    }
  });

  it("honors configurable waiting duration before departing on each cycle", () => {
    const shortWait = 2.0;
    const longWait = 7.5;
    const form = { ...DEFAULT_FORM, type: "arriving" as const };

    const atWaitShort = evaluateTrainKinematics(form, ARRIVAL_DURATION_SEC + 3.0, {
      waitDurationSec: shortWait,
    });
    const atWaitLong = evaluateTrainKinematics(form, ARRIVAL_DURATION_SEC + 3.0, {
      waitDurationSec: longWait,
    });

    expect(atWaitShort.phase).toBe("departing");
    expect(atWaitLong.phase).toBe("stopped");
  });

  it("pans coachScanTargetX across the berthed rake during coach_position announcements", () => {
    const early = evaluateTrainKinematics({ ...DEFAULT_FORM, type: "coach_position" }, 0.2);
    const later = evaluateTrainKinematics({ ...DEFAULT_FORM, type: "coach_position" }, 3.2);

    expect(early.trainPresent).toBe(true);
    expect(early.leadX).toBeCloseTo(PLATFORM_STOP_LEAD_X, 3);
    expect(later.coachScanTargetX).not.toBeCloseTo(early.coachScanTargetX, 1);
  });

  it("hides train on late and cancelled announcements", () => {
    const late = evaluateTrainKinematics({ ...DEFAULT_FORM, type: "late" }, 2);
    const cancelled = evaluateTrainKinematics({ ...DEFAULT_FORM, type: "cancelled" }, 2);

    expect(late.trainPresent).toBe(false);
    expect(late.motionMode).toBe("empty");
    expect(cancelled.trainPresent).toBe(false);
    expect(cancelled.motionMode).toBe("empty");
  });
});

describe("Phase 5 continuous auto camera sequence and 3D presets", () => {
  it("cycles automatically across all 5 views for 3+ consecutive loops", () => {
    const fullCycleSec = AUTO_CAMERA_SEQUENCE.length * DEFAULT_CAMERA_STEP_SEC;
    for (let cycle = 0; cycle < 4; cycle++) {
      AUTO_CAMERA_SEQUENCE.forEach((expectedCamera, idx) => {
        const snap = evaluateAutoCameraSequence(
          cycle * fullCycleSec + idx * DEFAULT_CAMERA_STEP_SEC + 0.5,
          "front_3q",
        );
        expect(snap.cycleIndex).toBe(cycle);
        expect(snap.stepIndex).toBe(idx);
        expect(snap.cameraId).toBe(expectedCamera);
      });
    }
  });

  it("resumes auto camera cycle smoothly starting from any manually selected angle", () => {
    const startAtBirdsEye = evaluateAutoCameraSequence(0.2, "birds_eye");
    const nextStep = evaluateAutoCameraSequence(DEFAULT_CAMERA_STEP_SEC + 0.2, "birds_eye");

    expect(startAtBirdsEye.cameraId).toBe("birds_eye");
    expect(nextStep.cameraId).toBe("rear_departure");
  });

  it("provides valid 3D camera coordinates and targets for all 5 angles", () => {
    const kin = evaluateTrainKinematics({ ...DEFAULT_FORM, type: "on_platform" }, 0);
    for (const angle of CAMERA_ANGLES) {
      const pose = resolveDynamicCameraPose(angle.id, kin, false);
      expect(pose.position).toHaveLength(3);
      expect(pose.target).toHaveLength(3);
      expect(pose.fov).toBeGreaterThan(30);
      expect(pose.fov).toBeLessThan(70);
    }
  });

  it("tracks oncoming locomotive in front_3q and receding tail in rear_departure", () => {
    const arriveEarly = evaluateTrainKinematics({ ...DEFAULT_FORM, type: "arriving" }, 1.2);
    const arriveLate = evaluateTrainKinematics({ ...DEFAULT_FORM, type: "arriving" }, 6.5);
    const frontEarly = resolveDynamicCameraPose("front_3q", arriveEarly, false);
    const frontLate = resolveDynamicCameraPose("front_3q", arriveLate, false);
    expect(frontLate.target[0]).toBeGreaterThan(frontEarly.target[0]);

    const departEarly = evaluateTrainKinematics({ ...DEFAULT_FORM, type: "departing" }, 1.5);
    const departLate = evaluateTrainKinematics({ ...DEFAULT_FORM, type: "departing" }, 6.5);
    const rearEarly = resolveDynamicCameraPose("rear_departure", departEarly, false);
    const rearLate = resolveDynamicCameraPose("rear_departure", departLate, false);
    expect(rearLate.target[0]).toBeGreaterThan(rearEarly.target[0]);
  });

  it("locks camera look offsets when prefers-reduced-motion is enabled", () => {
    const arriveEarly = evaluateTrainKinematics({ ...DEFAULT_FORM, type: "arriving" }, 1.2);
    const arriveLate = evaluateTrainKinematics({ ...DEFAULT_FORM, type: "arriving" }, 6.5);
    const poseA = resolveDynamicCameraPose("front_3q", arriveEarly, true);
    const poseB = resolveDynamicCameraPose("front_3q", arriveLate, true);
    expect(poseA.target).toEqual(poseB.target);
  });

  it("supports manual camera selection during active motion and Auto disable/re-enable without pausing", () => {
    const { rerender } = render(<StationScene form={{ ...DEFAULT_FORM, type: "arriving" }} />);

    const autoBtn = screen.getByRole("button", { name: "Auto" });
    const pauseBtn = screen.getByRole("button", { name: "Pause animation" });
    expect(autoBtn).toHaveAttribute("aria-pressed", "true");
    expect(pauseBtn).toHaveAttribute("aria-pressed", "false");

    // Manual override while running disables Auto without pausing train motion
    fireEvent.click(screen.getByRole("button", { name: "Bird's-Eye" }));
    expect(autoBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Bird's-Eye" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Pause animation" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    // Changing announcement keeps manual angle locked while Auto is off
    rerender(<StationScene form={{ ...DEFAULT_FORM, type: "departing" }} />);
    expect(screen.getByRole("button", { name: "Bird's-Eye" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Re-enabling Auto restores automatic cycling cleanly
    fireEvent.click(autoBtn);
    expect(autoBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Rear Depart" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

describe("Phase 5 3D trilingual station boards and LED signage", () => {
  it("formats Tamil, Hindi, and English station lines for trilingual railway boards", () => {
    const chennai = formatTrilingualBoardPayload("Chennai Egmore");
    expect(chennai.hasNative).toBe(true);
    expect(chennai.tamil).toBe("சென்னை எழும்பூர்");
    expect(chennai.hindi).toBe("चेन्नई एगमोर");
    expect(chennai.english).toBe("CHENNAI EGMORE");

    const fallback = formatTrilingualBoardPayload("");
    expect(fallback.english).toBe("STATION");
  });

  it("formats dynamic LED board payload with platform, signal tone, and spoken language tag", () => {
    const arrivingTa = formatPlatformLedPayload(
      {
        ...DEFAULT_FORM,
        trainNumber: "12634",
        trainName: "Kanyakumari Express",
        platform: 4,
        type: "arriving",
      },
      "ta",
    );
    expect(arrivingTa.trainNumber).toBe("12634");
    expect(arrivingTa.platformText).toBe("4");
    expect(arrivingTa.statusText).toBe("ARRIVING");
    expect(arrivingTa.tone).toBe("caution");
    expect(arrivingTa.speakingTag).toBe("TA · தமிழ்");

    const cancelled = formatPlatformLedPayload(
      { ...DEFAULT_FORM, platform: 4, type: "cancelled" },
      null,
    );
    expect(cancelled.platformText).toBe("--");
    expect(cancelled.tone).toBe("stop");
    expect(cancelled.speakingTag).toBeNull();
  });

  it("formats coach designation LED tags sequentially", () => {
    expect(formatCoachBadgeLabel(0, "slr")).toBe("1·SLR");
    expect(formatCoachBadgeLabel(4, " B1 ")).toBe("5·B1");
  });
});

function AudioSyncHarness() {
  const { form, setPlaybackState } = useRailKural();
  return (
    <div>
      <button
        type="button"
        onClick={() =>
          setPlaybackState((prev) => ({
            status: "playing",
            activeSectionId: "ta",
            sectionIndex: 0,
            sessionCounter: prev.sessionCounter + 1,
          }))
        }
      >
        Start TA
      </button>
      <button
        type="button"
        onClick={() =>
          setPlaybackState((prev) => ({
            ...prev,
            status: "paused",
          }))
        }
      >
        Pause Audio
      </button>
      <button
        type="button"
        onClick={() =>
          setPlaybackState((prev) => ({
            ...prev,
            status: "playing",
            activeSectionId: "hi",
            sectionIndex: 1,
          }))
        }
      >
        Resume HI
      </button>
      <button
        type="button"
        onClick={() =>
          setPlaybackState((prev) => ({
            ...prev,
            status: "idle",
            activeSectionId: null,
            sectionIndex: -1,
          }))
        }
      >
        Stop Audio
      </button>
      <LedDisplay form={form} />
      <StationScene form={form} />
    </div>
  );
}

describe("Phase 5 audio-to-station synchronization", () => {
  it("synchronizes StationScene pause/replay and LedDisplay language status with playbackState", () => {
    render(
      <RailKuralProvider>
        <AudioSyncHarness />
      </RailKuralProvider>,
    );

    expect(screen.queryByTestId("led-pa-live")).not.toBeInTheDocument();
    expect(screen.queryByTestId("scene-pa-sync")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Start TA" }));
    expect(screen.getByTestId("led-pa-live")).toHaveTextContent("PA LIVE · TA");
    expect(screen.getByTestId("scene-pa-sync")).toHaveTextContent("PA · ta");
    expect(screen.getByRole("button", { name: "Pause animation" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    fireEvent.click(screen.getByRole("button", { name: "Pause Audio" }));
    expect(screen.getByTestId("scene-pa-sync")).toHaveTextContent("PA PAUSED · ta");
    expect(screen.getByRole("button", { name: "Resume animation" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    fireEvent.click(screen.getByRole("button", { name: "Resume HI" }));
    expect(screen.getByTestId("led-pa-live")).toHaveTextContent("PA LIVE · HI");
    expect(screen.getByTestId("scene-pa-sync")).toHaveTextContent("PA · hi");
    expect(screen.getByRole("button", { name: "Pause animation" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    fireEvent.click(screen.getByRole("button", { name: "Stop Audio" }));
    expect(screen.queryByTestId("led-pa-live")).not.toBeInTheDocument();
    expect(screen.queryByTestId("scene-pa-sync")).not.toBeInTheDocument();
  });
});

describe("Phase 5 realistic Indian railway LED information board", () => {
  it("synchronizes train number, name, route, via, platform, scheduled time, and delay from form & train DB", () => {
    const kanyakumari = SAMPLE_TRAINS.find((t) => t.number === "12634")!;
    const form12634 = applySampleTrain({ ...DEFAULT_FORM, type: "arriving" }, kanyakumari);

    const enData = formatStationLedBoardData(form12634, "en", null);
    expect(enData.trainNumber).toBe("12634");
    expect(enData.trainName).toBe("KANYAKUMARI EXPRESS");
    expect(enData.origin).toBe("KANYAKUMARI");
    expect(enData.destination).toBe("CHENNAI EGMORE");
    expect(enData.hasVia).toBe(true);
    expect(enData.viaText).toContain("NAGERCOIL");
    expect(enData.viaText).toContain("MADURAI");
    expect(enData.platformText).toBe("02");
    expect(enData.statusText).toBe("ARRIVING SHORTLY");
    expect(enData.scheduleText).toBe("ARR 06:25");
    expect(enData.delayText).toBeNull();
    expect(enData.shouldBlinkStatus).toBe(true);

    const vaigai = SAMPLE_TRAINS.find((t) => t.number === "12635")!;
    const formDeparting = applySampleTrain({ ...DEFAULT_FORM, type: "departing" }, vaigai);
    const depData = formatStationLedBoardData(formDeparting, "en", "en");
    expect(depData.trainNumber).toBe("12635");
    expect(depData.platformText).toBe("04");
    expect(depData.statusText).toBe("READY TO DEPART");
    expect(depData.scheduleText).toBe("DEP 13:50");
    expect(depData.tone).toBe("go");
    expect(depData.speakingTag).toBe("PA · EN");

    const lateData = formatStationLedBoardData(
      { ...form12634, type: "late", delayMinutes: "45", platform: 7 },
      "en",
      null,
    );
    expect(lateData.delayText).toBe("DELAY +45 MIN");
    expect(lateData.statusText).toBe("RUNNING LATE · +45 MIN");
    expect(lateData.platformText).toBe("07");
    expect(lateData.tone).toBe("stop");
  });

  it("renders native Tamil and Hindi scripts cleanly across stations, trains, labels, and statuses", () => {
    const kanyakumari = SAMPLE_TRAINS.find((t) => t.number === "12634")!;
    const form = {
      ...applySampleTrain({ ...DEFAULT_FORM, type: "arriving" }, kanyakumari),
      platform: 3,
    };

    const taData = formatStationLedBoardData(form, "ta", "ta");
    expect(taData.languageTag).toBe("தமிழ் · TA");
    expect(taData.trainName).toBe("கன்னியாகுமரி எக்ஸ்பிரஸ்");
    expect(taData.origin).toBe("கன்னியாகுமரி");
    expect(taData.destination).toBe("சென்னை எழும்பூர்");
    expect(taData.viaText).toContain("நாகர்கோவில்");
    expect(taData.platformLabel).toBe("நடைமேடை");
    expect(taData.platformText).toBe("03");
    expect(taData.statusText).toBe("இன்னும் சற்று நேரத்தில் வருகிறது");
    expect(taData.scheduleText).toBe("வருகை 06:25");
    expect(taData.demoNotice).toBe("பயணிகளின் கனிவான கவனத்திற்கு");
    expect(taData.speakingTag).toBe("PA · தமிழ்");

    const hiData = formatStationLedBoardData(form, "hi", "hi");
    expect(hiData.languageTag).toBe("हिन्दी · HI");
    expect(hiData.trainName).toBe("कन्याकुमारी एक्सप्रेस");
    expect(hiData.origin).toBe("कन्याकुमारी");
    expect(hiData.destination).toBe("चेन्नई एगमोर");
    expect(hiData.viaText).toContain("नागरकोविल");
    expect(hiData.platformLabel).toBe("प्लेटफ़ॉर्म");
    expect(hiData.statusText).toBe("शीघ्र आगमन");
    expect(hiData.scheduleText).toBe("आगमन 06:25");
    expect(hiData.demoNotice).toBe("यात्रीगण कृपया ध्यान दें।");
    expect(hiData.speakingTag).toBe("PA · हिन्दी");

    const enData = formatStationLedBoardData(form, "en", "en");
    expect(enData.demoNotice).toBe("ATTENTION PLEASE");
  });

  it("synchronizes LED display language with active audio section and cycles Tamil -> Hindi -> English when idle", () => {
    expect(resolveLedDisplayLanguage(["ta", "hi", "en"], "hi", 0)).toBe("hi");
    expect(resolveLedDisplayLanguage(["ta", "hi", "en"], "ta", 99)).toBe("ta");
    expect(resolveLedDisplayLanguage(["en"], null, 10)).toBe("en");

    expect(resolveLedDisplayLanguage(["en", "hi", "ta"], null, 0)).toBe("ta");
    expect(resolveLedDisplayLanguage(["en", "hi", "ta"], null, LED_LANGUAGE_CYCLE_SEC + 0.1)).toBe(
      "hi",
    );
    expect(
      resolveLedDisplayLanguage(["en", "hi", "ta"], null, LED_LANGUAGE_CYCLE_SEC * 2 + 0.1),
    ).toBe("en");
    expect(
      resolveLedDisplayLanguage(["en", "hi", "ta"], null, LED_LANGUAGE_CYCLE_SEC * 3 + 0.1),
    ).toBe("ta");
  });

  it("drives horizontal marquee scrolling, blinking indicators, and bounded flicker cleanly", () => {
    expect(computeMarqueeOffsetPx(220, 400, 3.0)).toBe(0);
    expect(computeMarqueeOffsetPx(760, 400, 0.5, 52, 96, 1.4)).toBe(0);
    const scrolled = computeMarqueeOffsetPx(760, 400, 3.4, 52, 96, 1.4);
    expect(scrolled).toBeGreaterThan(90);

    const states = [0, 0.25, 0.5, 0.75].map((t) => computeLedBlinkOn(t, false));
    expect(states).toContain(true);
    expect(states).toContain(false);
    expect(computeLedBlinkOn(0.5, true)).toBe(true);

    for (let t = 0; t < 5; t += 0.17) {
      const f = computeLedFlickerFactor(t, false);
      expect(f).toBeGreaterThanOrEqual(0.9);
      expect(f).toBeLessThanOrEqual(1.02);
    }
    expect(computeLedFlickerFactor(1.2, true)).toBe(1);
  });

  it("mounts synchronized multi-angle LED display housings in the 3D station and disposes cleanly", () => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    const noop = () => {};
    const fakeCtx = {
      fillStyle: "#000",
      strokeStyle: "#000",
      lineWidth: 1,
      clearRect: noop,
      fillRect: noop,
      strokeRect: noop,
      beginPath: noop,
      arc: noop,
      fill: noop,
      moveTo: noop,
      lineTo: noop,
      stroke: noop,
      fillText: noop,
      createRadialGradient: () => ({ addColorStop: noop }),
    } as unknown as CanvasRenderingContext2D;

    HTMLCanvasElement.prototype.getContext = (() =>
      fakeCtx) as unknown as typeof originalGetContext;
    try {
      const rig = buildStationEnvironment(4, false);
      let screenMeshCount = 0;
      rig.root.traverse((obj) => {
        if ("material" in obj && obj.material === rig.platformLedMaterial) {
          screenMeshCount += 1;
        }
      });
      // 3 mounted units (longitudinal canopy-edge, transverse platform-axis, elevated gantry) * 2 faces each
      expect(screenMeshCount).toBe(6);
      expect(rig.ledGlowMaterial).toBeDefined();
      expect(rig.ledSpillLight.intensity).toBeGreaterThan(0);

      rig.dispose();
      disposeObjectTree(rig.root);
    } finally {
      HTMLCanvasElement.prototype.getContext = originalGetContext;
    }
  });

  it("updates StationScene train and platform readouts live when user picks a different train or platform", () => {
    render(
      <RailKuralProvider>
        <ControlPanel />
        <StationSceneWithStore />
      </RailKuralProvider>,
    );

    const hud = screen.getByTestId("station-scene-hud-trn");
    expect(hud).toHaveTextContent("TRN 12631");
    expect(hud).toHaveTextContent("PF 5");

    fireEvent.click(screen.getByRole("button", { name: /Load demo train 12634/i }));
    expect(hud).toHaveTextContent("TRN 12634");
    expect(hud).toHaveTextContent("PF 2");

    fireEvent.click(screen.getByRole("radio", { name: "Platform 8" }));
    expect(hud).toHaveTextContent("PF 8");

    fireEvent.click(screen.getByRole("radio", { name: "Departing" }));
    expect(screen.getByTestId("station-scene-hud-status")).toHaveTextContent("DEPARTING");
  });
});

describe("Phase 5 multilingual LED font loading & canvas gating", () => {
  it("gates multilingual drawing until fontsReady is true and displays explicit initializing/error messages", () => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    const drawnTexts: string[] = [];
    const noop = () => {};
    const fakeCtx = {
      fillStyle: "#000",
      strokeStyle: "#000",
      lineWidth: 1,
      font: "",
      textAlign: "left",
      textBaseline: "middle",
      shadowColor: "",
      shadowBlur: 0,
      globalAlpha: 1,
      direction: "ltr",
      letterSpacing: "0px",
      clearRect: noop,
      fillRect: noop,
      strokeRect: noop,
      beginPath: noop,
      arc: noop,
      rect: noop,
      clip: noop,
      save: noop,
      restore: noop,
      fill: noop,
      drawImage: noop,
      measureText: (txt: string) => ({ width: txt.length * 14 }),
      fillText: (txt: string) => {
        drawnTexts.push(txt);
      },
      createRadialGradient: () => ({ addColorStop: noop }),
      createLinearGradient: () => ({ addColorStop: noop }),
    } as unknown as CanvasRenderingContext2D;

    HTMLCanvasElement.prototype.getContext = (() =>
      fakeCtx) as unknown as typeof originalGetContext;
    try {
      const renderer = createPlatformLedRenderer(4);
      renderer.renderFrame(DEFAULT_FORM, null, {
        elapsedSeconds: 0,
        transitionProgress: 1,
        reducedMotion: true,
        fontsReady: false,
        fontError: null,
      });
      expect(drawnTexts).toEqual(["INITIALIZING LED DISPLAY FONTS..."]);

      drawnTexts.length = 0;
      renderer.renderFrame(DEFAULT_FORM, null, {
        elapsedSeconds: 0,
        transitionProgress: 1,
        reducedMotion: true,
        fontsReady: false,
        fontError: "Missing Tamil font",
      });
      expect(drawnTexts).toEqual(["FONT LOAD ERROR · CHECK LED DISPLAY FONTS"]);

      drawnTexts.length = 0;
      renderer.renderFrame({ ...DEFAULT_FORM, languages: ["ta"] }, "ta", {
        elapsedSeconds: 0,
        transitionProgress: 1,
        reducedMotion: true,
        fontsReady: true,
        fontError: null,
      });
      expect(drawnTexts.some((t) => /தமிழ்|கன்னியாகுமரி|நடைமேடை/.test(t) || t.includes("தமிழ்"))).toBe(
        true,
      );
      renderer.dispose();
    } finally {
      HTMLCanvasElement.prototype.getContext = originalGetContext;
    }
  });

  it("loads bundled Tamil, Devanagari, and Mono FontFace assets and rejects cleanly when FontFace is unavailable", async () => {
    resetLedFontLoaderForTests();
    const initial = getLedFontState();
    expect(initial.status).toBe("loading");

    // In jsdom without FontFace, ensureLedFontsLoaded returns explicit error without silent pass
    const errorRes = await ensureLedFontsLoaded();
    expect(errorRes.status).toBe("error");
    expect(errorRes.error).toBeTruthy();

    // With FontFace + canvas pixel verification mocked cleanly, ensureLedFontsLoaded resolves ready
    resetLedFontLoaderForTests();
    const originalFontFace = globalThis.FontFace;
    const originalFonts = Object.getOwnPropertyDescriptor(document, "fonts");
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    const addedFamilies: string[] = [];

    class MockFontFace {
      family: string;
      weight: string;
      status = "loaded";
      constructor(family: string, _source: string, desc?: { weight?: string }) {
        this.family = family;
        this.weight = desc?.weight ?? "400";
      }
      async load() {
        return this;
      }
    }

    (globalThis as unknown as { FontFace: typeof MockFontFace }).FontFace = MockFontFace;
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: {
        add: (f: { family: string }) => {
          addedFamilies.push(f.family);
        },
        ready: Promise.resolve(),
        load: async () => [],
        check: () => true,
      },
    });
    const fakeData = new Uint8ClampedArray(560 * 72 * 4);
    for (let i = 3; i < 400 * 4; i += 4) fakeData[i] = 255;
    HTMLCanvasElement.prototype.getContext = (() => ({
      clearRect: () => {},
      fillRect: () => {},
      fillText: () => {},
      measureText: () => ({ width: 180 }),
      getImageData: () => ({ data: fakeData }),
      fillStyle: "#fff",
      textBaseline: "middle",
      textAlign: "left",
      font: "",
    })) as unknown as typeof originalGetContext;

    try {
      const okRes = await ensureLedFontsLoaded();
      expect(okRes.status).toBe("ready");
      expect(okRes.tamilSupported).toBe(true);
      expect(okRes.devanagariSupported).toBe(true);
      expect(okRes.englishSupported).toBe(true);
      expect(addedFamilies).toContain(LED_FONT_FAMILIES.ta);
      expect(addedFamilies).toContain(LED_FONT_FAMILIES.hi);
      expect(addedFamilies).toContain(LED_FONT_FAMILIES.en);
    } finally {
      if (originalFontFace) {
        (globalThis as unknown as { FontFace: typeof FontFace }).FontFace = originalFontFace;
      } else {
        delete (globalThis as unknown as { FontFace?: typeof FontFace }).FontFace;
      }
      if (originalFonts) {
        Object.defineProperty(document, "fonts", originalFonts);
      } else {
        delete (document as unknown as { fonts?: FontFaceSet }).fonts;
      }
      HTMLCanvasElement.prototype.getContext = originalGetContext;
      resetLedFontLoaderForTests();
    }
  });
});

function StationSceneWithStore() {
  const { form } = useRailKural();
  return <StationScene form={form} />;
}
