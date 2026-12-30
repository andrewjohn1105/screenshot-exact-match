import {
  ArrowUpRight,
  Compass,
  Eye,
  Layers,
  MoveHorizontal,
  Pause,
  Play,
  RotateCcw,
  Video,
} from "lucide-react";
import { memo, useEffect, useRef, useState, type ComponentType } from "react";

import { useOptionalPublicConfig } from "@/lib/railkural/public-config";
import { TONE_TEXT, statusFor } from "@/lib/railkural/status";
import { useOptionalRailKural } from "@/lib/railkural/store";
import type { AnnouncementForm } from "@/lib/railkural/types";
import { cn } from "@/lib/utils";

import {
  CAMERA_ANGLES,
  cameraForAnnouncement,
  cameraMeta,
  type CameraAngleId,
} from "./scene/camera";
import { BirdsEyeView } from "./scene/views/BirdsEyeView";
import { FrontThreeQuarterView } from "./scene/views/FrontThreeQuarterView";
import { PassengerPerspectiveView } from "./scene/views/PassengerPerspectiveView";
import { RearDepartureView } from "./scene/views/RearDepartureView";
import { SideTrackingView } from "./scene/views/SideTrackingView";
import { StationWorld3D } from "./scene3d/StationWorld3D";

const CAMERA_ICONS: Record<CameraAngleId, ComponentType<{ className?: string }>> = {
  front_3q: Compass,
  side_tracking: MoveHorizontal,
  birds_eye: Layers,
  rear_departure: ArrowUpRight,
  passenger_pov: Eye,
};

export const StationScene = memo(function StationScene({ form }: { form: AnnouncementForm }) {
  const store = useOptionalRailKural();
  const publicConfig = useOptionalPublicConfig();
  const features = publicConfig?.settings.features;
  const admin3dEnabled = features?.station3dEnabled ?? true;
  const admin2dEnabled = features?.station2dEnabled ?? true;
  const adminAutoCameraEnabled = features?.autoCameraEnabled ?? true;
  const adminDefaultMode = publicConfig?.settings.defaultDisplayMode ?? "3d";

  const simPrefs = store?.simulationPreferences;
  const preferredAutoCamera = adminAutoCameraEnabled
    ? (simPrefs?.autoCameraDefault ?? true)
    : false;
  const [autoCamera, setAutoCamera] = useState(preferredAutoCamera);
  const [camera, setCamera] = useState<CameraAngleId>(() => cameraForAnnouncement(form.type));
  const [autoDisplayCamera, setAutoDisplayCamera] = useState<CameraAngleId>(() =>
    cameraForAnnouncement(form.type),
  );
  const [paused, setPaused] = useState(false);
  const [replay, setReplay] = useState(0);
  const [webglUnsupported, setWebglUnsupported] = useState(false);
  const playbackState = store?.playbackState;
  const lastSessionRef = useRef(playbackState?.sessionCounter ?? 0);
  const lastPlaybackStatusRef = useRef(playbackState?.status ?? "idle");
  const manualCameraInteractedRef = useRef(false);

  const shouldRender3d =
    admin3dEnabled && !webglUnsupported && (adminDefaultMode === "3d" || !admin2dEnabled);
  const shouldRender2d = admin2dEnabled && !shouldRender3d;

  useEffect(() => {
    if (!adminAutoCameraEnabled) {
      setAutoCamera(false);
      return;
    }
    if (!manualCameraInteractedRef.current) {
      setAutoCamera(preferredAutoCamera);
    }
  }, [adminAutoCameraEnabled, preferredAutoCamera]);

  useEffect(() => {
    if (autoCamera) {
      const lead = cameraForAnnouncement(form.type);
      setCamera(lead);
      setAutoDisplayCamera(lead);
    }
  }, [autoCamera, form.type]);

  // Synchronize train kinematics timeline whenever a new audio announcement session begins
  useEffect(() => {
    const nextSession = playbackState?.sessionCounter ?? 0;
    if (nextSession > lastSessionRef.current) {
      lastSessionRef.current = nextSession;
      setPaused(false);
      setReplay((n) => n + 1);
    }
  }, [playbackState?.sessionCounter]);

  // Reflect audio pause/resume transitions on animation playback while preserving manual control
  useEffect(() => {
    const nextStatus = playbackState?.status ?? "idle";
    if (nextStatus !== lastPlaybackStatusRef.current) {
      const prevStatus = lastPlaybackStatusRef.current;
      lastPlaybackStatusRef.current = nextStatus;
      if (nextStatus === "paused") {
        setPaused(true);
      } else if (nextStatus === "playing" && prevStatus === "paused") {
        setPaused(false);
      }
    }
  }, [playbackState?.status]);

  const activeSectionId =
    playbackState?.status === "playing" || playbackState?.status === "paused"
      ? playbackState.activeSectionId
      : null;

  const status = statusFor(form);
  const activeCamera = autoCamera ? autoDisplayCamera : camera;
  const meta = cameraMeta(activeCamera);
  const platformText =
    form.platform !== null && form.type !== "cancelled" ? String(form.platform) : "--";

  const selectCamera = (id: CameraAngleId) => {
    manualCameraInteractedRef.current = true;
    setAutoCamera(false);
    setCamera(id);
  };

  const toggleAuto = () => {
    manualCameraInteractedRef.current = true;
    setAutoCamera((current) => {
      const next = !current;
      if (next) {
        setAutoDisplayCamera(cameraForAnnouncement(form.type));
      } else {
        setCamera(activeCamera);
      }
      return next;
    });
  };

  const triggerReplay = () => {
    setPaused(false);
    setReplay((n) => n + 1);
  };

  return (
    <section
      aria-label="Station simulation viewport and camera controls"
      className="overflow-hidden rounded-lg border border-border bg-card"
    >
      {/* 3D WebGL Simulation Viewport (falls back to 2.5D SVG if WebGL unavailable) */}
      <div
        className={cn(
          "rk-stage relative aspect-[960/504] w-full overflow-hidden bg-background",
          paused && "rk-paused",
        )}
      >
        {shouldRender3d ? (
          <>
            <StationWorld3D
              form={form}
              activeCamera={activeCamera}
              autoCamera={autoCamera && adminAutoCameraEnabled}
              {...(simPrefs
                ? {
                    waitDurationSec: simPrefs.platformWaitSec,
                    cameraStepSec: simPrefs.cameraStepSec,
                    ledCycleSec: simPrefs.ledCycleSec,
                  }
                : {})}
              paused={paused}
              replayKey={replay}
              activeSectionId={activeSectionId}
              onAutoCameraChange={setAutoDisplayCamera}
              onUnsupported={() => setWebglUnsupported(true)}
            />
            {status.trainPresent ? (
              <span
                className="sr-only"
                data-testid="train"
              >{`Train ${form.trainNumber} ${form.trainName} (${status.text})`}</span>
            ) : null}
          </>
        ) : shouldRender2d ? (
          <div
            key={activeCamera}
            data-testid="station-scene-2d-fallback"
            className={cn(
              "rk-cam-frame h-full w-full",
              activeCamera === "birds_eye" && "rk-cam-birds",
            )}
          >
            {activeCamera === "front_3q" ? (
              <FrontThreeQuarterView form={form} replayKey={replay} />
            ) : null}
            {activeCamera === "side_tracking" ? (
              <SideTrackingView form={form} replayKey={replay} />
            ) : null}
            {activeCamera === "birds_eye" ? <BirdsEyeView form={form} replayKey={replay} /> : null}
            {activeCamera === "rear_departure" ? (
              <RearDepartureView form={form} replayKey={replay} />
            ) : null}
            {activeCamera === "passenger_pov" ? (
              <PassengerPerspectiveView form={form} replayKey={replay} />
            ) : null}
          </div>
        ) : (
          <div
            role="status"
            data-testid="station-scene-disabled"
            className="flex h-full w-full items-center justify-center p-6 text-center text-sm text-muted-foreground"
          >
            Station simulation display is temporarily disabled by the administrator.
          </div>
        )}

        {/* Top-left & top-right solid HUD readouts (no backdrop-blur over WebGL) */}
        <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex flex-wrap items-start justify-between gap-2 sm:inset-x-3 sm:top-3">
          <div className="max-w-full rounded-md border border-border bg-background/95 px-2.5 py-1.5 text-[11px] sm:text-xs">
            <span className="font-display font-semibold tracking-wide text-foreground">
              {meta.label}
            </span>
            <span className="mx-1.5 text-muted-foreground" aria-hidden="true">
              ·
            </span>
            <span
              data-testid="station-scene-hud-status"
              className={cn("font-mono font-semibold", TONE_TEXT[status.tone])}
            >
              {status.text}
            </span>
            {activeSectionId ? (
              <>
                <span className="mx-1.5 text-muted-foreground" aria-hidden="true">
                  ·
                </span>
                <span
                  data-testid="scene-pa-sync"
                  className="font-mono font-semibold text-primary uppercase"
                >
                  {playbackState?.status === "paused"
                    ? `PA PAUSED · ${activeSectionId}`
                    : `PA · ${activeSectionId}`}
                </span>
              </>
            ) : null}
          </div>

          <div
            data-testid="station-scene-hud-trn"
            className="hidden rounded-md border border-border bg-background/95 px-2.5 py-1.5 font-mono text-xs tabular-nums sm:block"
          >
            <span className="text-muted-foreground">TRN</span>{" "}
            <span className="font-semibold text-primary">{form.trainNumber || "-----"}</span>
            <span className="mx-1.5 text-muted-foreground" aria-hidden="true">
              ·
            </span>
            <span className="text-muted-foreground">PF</span>{" "}
            <span className="font-semibold text-led">{platformText}</span>
          </div>
        </div>

        {/* Quiet bottom caption inside viewport */}
        <div className="pointer-events-none absolute inset-x-3 bottom-2.5 flex items-center justify-between gap-2">
          <span className="rounded-md border border-border bg-background/95 px-2 py-0.5 text-[11px] text-muted-foreground">
            {shouldRender3d
              ? "3D station simulation · not a live feed"
              : shouldRender2d
                ? "Illustration · not a live feed"
                : "Display disabled"}
          </span>
          <span className="hidden rounded-md border border-border bg-background/95 px-2 py-0.5 text-[11px] text-muted-foreground md:inline">
            {meta.description}
          </span>
        </div>
      </div>

      {/* Manual Camera Controls & Playback Deck */}
      <div className="border-t border-border bg-card p-3 sm:px-4 sm:py-3">
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-display text-[11px] font-semibold tracking-[0.18em] text-muted-foreground uppercase">
              Camera angle
              <span className="ml-2 font-sans text-[11px] font-normal tracking-normal text-muted-foreground/90 normal-case">
                {autoCamera ? "Auto cycle · synced" : "Manual lock"}
              </span>
            </p>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-pressed={autoCamera}
                disabled={!adminAutoCameraEnabled}
                onClick={toggleAuto}
                className={cn(
                  "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8",
                  autoCamera
                    ? "border-primary bg-secondary text-primary"
                    : "border-border bg-secondary text-muted-foreground hover:border-primary/60 hover:text-foreground",
                )}
              >
                <Video className="size-3.5 shrink-0" aria-hidden="true" />
                Auto
              </button>

              {status.trainPresent ? (
                <>
                  <button
                    type="button"
                    aria-pressed={paused}
                    aria-label={paused ? "Resume animation" : "Pause animation"}
                    onClick={() => setPaused((p) => !p)}
                    className={cn(
                      "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden sm:min-h-8",
                      paused
                        ? "border-primary bg-secondary text-primary"
                        : "border-border bg-secondary text-foreground hover:border-primary/60 hover:bg-accent",
                    )}
                  >
                    {paused ? (
                      <>
                        <Play className="size-3.5 shrink-0" aria-hidden="true" /> Resume
                      </>
                    ) : (
                      <>
                        <Pause className="size-3.5 shrink-0" aria-hidden="true" /> Pause
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={triggerReplay}
                    className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-1 text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:border-primary/60 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden sm:min-h-8"
                  >
                    <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" /> Replay
                  </button>
                </>
              ) : null}
            </div>
          </div>

          <div
            role="group"
            aria-label="Camera angles"
            className="grid grid-cols-2 gap-1.5 sm:grid-cols-5"
          >
            {CAMERA_ANGLES.map((angle, index) => {
              const Icon = CAMERA_ICONS[angle.id];
              const selected = activeCamera === angle.id;
              return (
                <button
                  key={angle.id}
                  type="button"
                  aria-pressed={selected}
                  title={angle.description}
                  onClick={() => selectCamera(angle.id)}
                  className={cn(
                    "inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                    index === 4 && "col-span-2 sm:col-span-1",
                    selected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-secondary text-foreground hover:border-primary/60 hover:bg-accent",
                  )}
                >
                  <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{angle.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
});
