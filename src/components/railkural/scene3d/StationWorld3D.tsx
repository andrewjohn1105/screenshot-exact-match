import { useEffect, useRef, useState } from "react";
import type * as THREE from "three";

import {
  DEFAULT_CAMERA_STEP_SEC,
  DEFAULT_PLATFORM_WAIT_SEC,
  WHEEL_RADIUS,
  evaluateAutoCameraSequence,
  evaluateTrainKinematics,
  resolveCoachCodes,
  resolveDynamicCameraPose,
} from "@/lib/railkural/simulation";
import { statusFor } from "@/lib/railkural/status";
import type { AnnouncementForm, Language } from "@/lib/railkural/types";

import { cameraForAnnouncement, type CameraAngleId } from "../scene/camera";
import type { StationEnvironmentRig } from "./buildStationEnvironment";
import type { TrainRakeRig } from "./buildTrainRake";
import { ensureLedFontsLoaded, getLedFontState, type LedFontStatus } from "./ledFonts";
import type { PlatformLedRenderer } from "./LedSignTextures";

const DEFAULT_LED_CYCLE_SEC = 4.5;

interface LoadedSceneModules {
  STATION_SKY_COLOR: number;
  buildStationEnvironment: typeof import("./buildStationEnvironment").buildStationEnvironment;
  buildTrainRake: typeof import("./buildTrainRake").buildTrainRake;
  createCoachBadgeTexture: typeof import("./LedSignTextures").createCoachBadgeTexture;
  createLocoNumberplateTexture: typeof import("./LedSignTextures").createLocoNumberplateTexture;
  createPlatformLedRenderer: typeof import("./LedSignTextures").createPlatformLedRenderer;
  createTrilingualBoardTexture: typeof import("./LedSignTextures").createTrilingualBoardTexture;
  disposeObjectTree: typeof import("./materials").disposeObjectTree;
}

export const WEBGL_CONTEXT_RESTORE_TIMEOUT_MS = 3500;

export interface StationWorld3DProps {
  form: AnnouncementForm;
  activeCamera: CameraAngleId;
  autoCamera?: boolean;
  waitDurationSec?: number;
  cameraStepSec?: number;
  ledCycleSec?: number;
  paused: boolean;
  replayKey: number;
  activeSectionId?: Language | "ad" | null;
  onAutoCameraChange?: (cameraId: CameraAngleId) => void;
  onUnsupported?: () => void;
  onReady?: () => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function detectSoftwareWebGL(): { supported: boolean; isSoftwareGl: boolean } {
  if (typeof document === "undefined") {
    return { supported: false, isSoftwareGl: true };
  }
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) {
    return { supported: false, isSoftwareGl: true };
  }
  try {
    const probeCanvas = document.createElement("canvas");
    const gl = probeCanvas.getContext("webgl2") ?? probeCanvas.getContext("webgl");
    if (!gl) {
      return { supported: false, isSoftwareGl: true };
    }
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return { supported: true, isSoftwareGl };
  } catch {
    return { supported: false, isSoftwareGl: true };
  }
}

export function StationWorld3D({
  form,
  activeCamera,
  autoCamera = false,
  waitDurationSec = DEFAULT_PLATFORM_WAIT_SEC,
  cameraStepSec = DEFAULT_CAMERA_STEP_SEC,
  ledCycleSec = DEFAULT_LED_CYCLE_SEC,
  paused,
  replayKey,
  activeSectionId = null,
  onAutoCameraChange,
  onUnsupported,
  onReady,
}: StationWorld3DProps) {
  const [fontStatus, setFontStatus] = useState<LedFontStatus>(() => getLedFontState().status);
  const [fontError, setFontError] = useState<string | null>(() => getLedFontState().error);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const formRef = useRef(form);
  const cameraIdRef = useRef<CameraAngleId>(activeCamera);
  const autoCameraRef = useRef(autoCamera);
  const waitDurationRef = useRef(waitDurationSec);
  const cameraStepRef = useRef(cameraStepSec);
  const ledCycleRef = useRef(ledCycleSec);
  const pausedRef = useRef(paused);
  const activeSectionRef = useRef<Language | "ad" | null>(activeSectionId);
  const onAutoCameraChangeRef = useRef(onAutoCameraChange);
  const onUnsupportedRef = useRef(onUnsupported);
  const onReadyRef = useRef(onReady);
  const rigRef = useRef<StationEnvironmentRig | null>(null);
  const trainRigRef = useRef<TrainRakeRig | null>(null);
  const ledRendererRef = useRef<PlatformLedRenderer | null>(null);
  const sceneModulesRef = useRef<LoadedSceneModules | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const maxAnisotropyRef = useRef(4);
  const fontsReadyRef = useRef(getLedFontState().status === "ready");
  const fontErrorRef = useRef<string | null>(getLedFontState().error);
  const simElapsedRef = useRef(0);
  const autoCamElapsedRef = useRef(0);
  const ledElapsedRef = useRef(0);
  const ledTransitionElapsedRef = useRef(1);
  const ledDirtyRef = useRef(true);
  const lastLedDrawElapsedRef = useRef(-1);
  const autoAnchorRef = useRef<CameraAngleId>(activeCamera);
  const lastAutoStepCameraRef = useRef<CameraAngleId>(activeCamera);
  const wheelAngleRef = useRef(0);

  formRef.current = form;
  cameraIdRef.current = activeCamera;
  autoCameraRef.current = autoCamera;
  waitDurationRef.current = waitDurationSec;
  cameraStepRef.current = cameraStepSec;
  ledCycleRef.current = ledCycleSec;
  pausedRef.current = paused;
  activeSectionRef.current = activeSectionId;
  onAutoCameraChangeRef.current = onAutoCameraChange;
  onUnsupportedRef.current = onUnsupported;
  onReadyRef.current = onReady;

  const coachesSignature = resolveCoachCodes(form.coaches).join(",");

  const applySignageTextures = (
    stationRig: StationEnvironmentRig | null,
    trainRig: TrainRakeRig | null,
    currentForm: AnnouncementForm,
    maxAniso: number,
  ) => {
    const modules = sceneModulesRef.current;
    if (!modules) return;

    if (stationRig) {
      const prevBoard = stationRig.trilingualBoardMaterial.map;
      stationRig.trilingualBoardMaterial.map = modules.createTrilingualBoardTexture(
        currentForm.station,
        maxAniso,
      );
      stationRig.trilingualBoardMaterial.color.setHex(0xffffff);
      stationRig.trilingualBoardMaterial.needsUpdate = true;
      prevBoard?.dispose();
    }

    if (trainRig) {
      const prevPlate = trainRig.locoNumberMaterial.map;
      trainRig.locoNumberMaterial.map = modules.createLocoNumberplateTexture(
        currentForm.trainNumber,
        maxAniso,
      );
      trainRig.locoNumberMaterial.color.setHex(0xffffff);
      trainRig.locoNumberMaterial.needsUpdate = true;
      prevPlate?.dispose();

      trainRig.coachBadgeMaterials.forEach((mat, idx) => {
        const code = trainRig.coachCodes[idx] ?? `C${idx + 1}`;
        const prevBadge = mat.map;
        const nextBadge = modules.createCoachBadgeTexture(idx, code, maxAniso);
        mat.map = nextBadge;
        mat.emissiveMap = nextBadge;
        mat.color.setHex(0xffffff);
        mat.emissive.setHex(0xffffff);
        mat.emissiveIntensity = 0.85;
        mat.needsUpdate = true;
        prevBadge?.dispose();
      });
    }
  };

  // Update signal aspect, static boards & flag animated LED board refresh whenever form, language, or LED cycle changes
  useEffect(() => {
    ledDirtyRef.current = true;
    ledTransitionElapsedRef.current = 0;
    const rig = rigRef.current;
    if (!rig) return;
    rig.setSignalTone(statusFor(form).tone);
    applySignageTextures(
      fontsReadyRef.current ? rig : null,
      trainRigRef.current,
      form,
      maxAnisotropyRef.current,
    );
  }, [form, activeSectionId, ledCycleSec]);

  // Reset kinematic timeline only when announcement type or explicit replay changes (never on camera changes)
  useEffect(() => {
    simElapsedRef.current = 0;
    if (autoCameraRef.current) {
      const leadAngle = cameraForAnnouncement(form.type);
      const changed = lastAutoStepCameraRef.current !== leadAngle;
      autoAnchorRef.current = leadAngle;
      autoCamElapsedRef.current = 0;
      lastAutoStepCameraRef.current = leadAngle;
      if (changed) {
        onAutoCameraChangeRef.current?.(leadAngle);
      }
    }
    rigRef.current?.updateClock(new Date());
  }, [form.type, replayKey]);

  // Resume automatic camera sequence smoothly from current view when Auto is re-enabled
  useEffect(() => {
    if (autoCamera) {
      autoAnchorRef.current = cameraIdRef.current;
      autoCamElapsedRef.current = 0;
      lastAutoStepCameraRef.current = cameraIdRef.current;
    }
  }, [autoCamera]);

  // Rebuild train rake cleanly only when coach list changes (without recreating WebGLRenderer)
  useEffect(() => {
    const scene = sceneRef.current;
    const modules = sceneModulesRef.current;
    if (!scene || !modules) return;
    const previousTrain = trainRigRef.current;
    if (previousTrain) {
      scene.remove(previousTrain.root);
      previousTrain.dispose();
      modules.disposeObjectTree(previousTrain.root);
    }
    const nextTrain = modules.buildTrainRake(coachesSignature ? coachesSignature.split(",") : []);
    trainRigRef.current = nextTrain;
    scene.add(nextTrain.root);
    applySignageTextures(null, nextTrain, formRef.current, maxAnisotropyRef.current);
  }, [coachesSignature]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const probe = detectSoftwareWebGL();
    if (!probe.supported) {
      onUnsupportedRef.current?.();
      return;
    }

    let disposed = false;
    let contextLost = false;
    let rafId = 0;
    let timeoutId = 0;
    let recoveryTimer = 0;
    let resizeObserver: ResizeObserver | null = null;
    let renderer: THREE.WebGLRenderer | null = null;
    let scene: THREE.Scene | null = null;
    let envRenderTarget: THREE.WebGLRenderTarget | null = null;
    let canvasElement: HTMLCanvasElement | null = null;
    let cleanupContextListeners: (() => void) | null = null;
    let cleanupVisibilityListener: (() => void) | null = null;

    void (async () => {
      try {
        const [THREE, { RoomEnvironment }, stationEnvMod, trainRakeMod, ledSignMod, materialsMod] =
          await Promise.all([
            import("three"),
            import("three/addons/environments/RoomEnvironment.js"),
            import("./buildStationEnvironment"),
            import("./buildTrainRake"),
            import("./LedSignTextures"),
            import("./materials"),
          ]);

        if (disposed || !container.isConnected) return;

        const modules: LoadedSceneModules = {
          STATION_SKY_COLOR: stationEnvMod.STATION_SKY_COLOR,
          buildStationEnvironment: stationEnvMod.buildStationEnvironment,
          buildTrainRake: trainRakeMod.buildTrainRake,
          createCoachBadgeTexture: ledSignMod.createCoachBadgeTexture,
          createLocoNumberplateTexture: ledSignMod.createLocoNumberplateTexture,
          createPlatformLedRenderer: ledSignMod.createPlatformLedRenderer,
          createTrilingualBoardTexture: ledSignMod.createTrilingualBoardTexture,
          disposeObjectTree: materialsMod.disposeObjectTree,
        };
        sceneModulesRef.current = modules;
        const {
          STATION_SKY_COLOR,
          buildStationEnvironment,
          buildTrainRake,
          createPlatformLedRenderer,
        } = modules;

        const { isSoftwareGl } = probe;
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          powerPreference: "high-performance",
        });
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.1;
        renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
        renderer.shadowMap.enabled = !isSoftwareGl;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.setClearColor(STATION_SKY_COLOR, 1);

        const initialWidth = Math.max(container.clientWidth || 960, 1);
        const initialHeight = Math.max(container.clientHeight || 504, 1);
        renderer.setSize(initialWidth, initialHeight, false);
        canvasElement = renderer.domElement;
        canvasElement.style.width = "100%";
        canvasElement.style.height = "100%";
        canvasElement.style.display = "block";
        canvasElement.setAttribute("aria-label", "3D Indian railway station simulation");
        container.replaceChildren(canvasElement);

        scene = new THREE.Scene();
        sceneRef.current = scene;
        scene.background = new THREE.Color(STATION_SKY_COLOR);
        scene.fog = new THREE.FogExp2(STATION_SKY_COLOR, 0.011);

        // Mandatory RoomEnvironment studio reflections on every device
        const pmremGenerator = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        envRenderTarget = pmremGenerator.fromScene(roomEnv, 0.04);
        scene.environment = envRenderTarget.texture;
        roomEnv.dispose();
        pmremGenerator.dispose();

        const reducedMotion = prefersReducedMotion();
        const initialKin = evaluateTrainKinematics(formRef.current, simElapsedRef.current);
        const initialPose = resolveDynamicCameraPose(
          cameraIdRef.current,
          initialKin,
          reducedMotion,
        );
        const camera = new THREE.PerspectiveCamera(
          initialPose.fov,
          initialWidth / initialHeight,
          0.1,
          260,
        );
        camera.position.set(...initialPose.position);
        camera.lookAt(...initialPose.target);

        const maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
        maxAnisotropyRef.current = maxAnisotropy;
        const stationRig = buildStationEnvironment(maxAnisotropy, isSoftwareGl);
        rigRef.current = stationRig;
        stationRig.setSignalTone(statusFor(formRef.current).tone);
        scene.add(stationRig.root);

        // Load bundled Tamil, Devanagari, and IBM Plex Mono fonts before first multilingual draw
        const fontLoadPromise = ensureLedFontsLoaded().then((res) => {
          if (disposed || !container.isConnected) return;
          const isReady = res.status === "ready";
          fontsReadyRef.current = isReady;
          fontErrorRef.current = res.error;
          setFontStatus(res.status);
          setFontError(res.error);
          if (isReady) {
            applySignageTextures(stationRig, null, formRef.current, maxAnisotropy);
            ledDirtyRef.current = true;
            ledTransitionElapsedRef.current = 0;
          } else {
            ledDirtyRef.current = true;
          }
        });
        void fontLoadPromise;

        // Persistent animated dot-matrix LED renderer shared across all mounted 3D LED boards
        const ledRenderer = createPlatformLedRenderer(maxAnisotropy);
        ledRendererRef.current = ledRenderer;
        stationRig.platformLedMaterial.map = ledRenderer.texture;
        stationRig.platformLedMaterial.emissiveMap = ledRenderer.texture;
        stationRig.platformLedMaterial.needsUpdate = true;

        ledRenderer.renderFrame(formRef.current, activeSectionRef.current, {
          elapsedSeconds: ledElapsedRef.current,
          transitionProgress: 1,
          reducedMotion,
          fontsReady: fontsReadyRef.current,
          fontError: fontErrorRef.current,
          ledCycleSec: ledCycleRef.current,
        });
        ledDirtyRef.current = false;
        lastLedDrawElapsedRef.current = ledElapsedRef.current;

        const trainRig = buildTrainRake(resolveCoachCodes(formRef.current.coaches));
        trainRigRef.current = trainRig;
        scene.add(trainRig.root);

        applySignageTextures(
          fontsReadyRef.current ? stationRig : null,
          trainRig,
          formRef.current,
          maxAnisotropy,
        );

        if (!isSoftwareGl) {
          renderer.compile(scene, camera);
        }

        const camPosVec = new THREE.Vector3(...initialPose.position);
        const camLookVec = new THREE.Vector3(...initialPose.target);
        const targetPosVec = new THREE.Vector3();
        const targetLookVec = new THREE.Vector3();
        const clock = new THREE.Clock();
        let lastClockTick = 0;
        let lastWallMs = performance.now();

        const resizeRenderer = () => {
          if (!renderer || !container) return;
          const w = Math.max(container.clientWidth, 1);
          const h = Math.max(container.clientHeight, 1);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h, false);
        };

        resizeObserver = new ResizeObserver(resizeRenderer);
        resizeObserver.observe(container);

        const afterDraw = (cb: () => void) => {
          if (!renderer) return;
          const gl = renderer.getContext() as WebGL2RenderingContext;
          if (typeof gl.fenceSync === "function") {
            const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
            gl.flush();
            const poll = () => {
              if (disposed) {
                if (sync) gl.deleteSync(sync);
                return;
              }
              const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
              if (state === gl.UNSIGNALED) {
                timeoutId = window.setTimeout(poll, 5);
              } else {
                if (sync) gl.deleteSync(sync);
                timeoutId = window.setTimeout(cb, 80);
              }
            };
            timeoutId = window.setTimeout(poll, 5);
          } else {
            timeoutId = window.setTimeout(cb, 80);
          }
        };

        const pauseRenderingForContextLoss = () => {
          if (disposed || contextLost) return;
          contextLost = true;
          window.cancelAnimationFrame(rafId);
          rafId = 0;
          window.clearTimeout(timeoutId);
          timeoutId = 0;
          window.clearTimeout(recoveryTimer);
          recoveryTimer = window.setTimeout(() => {
            if (!disposed && contextLost) {
              onUnsupportedRef.current?.();
            }
          }, WEBGL_CONTEXT_RESTORE_TIMEOUT_MS);
        };

        const handleContextLost = (event: Event) => {
          event.preventDefault();
          pauseRenderingForContextLoss();
        };

        const handleContextRestored = () => {
          window.clearTimeout(recoveryTimer);
          recoveryTimer = 0;
          if (disposed || !contextLost || !renderer || !scene) return;
          contextLost = false;

          try {
            renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
            renderer.setClearColor(STATION_SKY_COLOR, 1);
            resizeRenderer();

            envRenderTarget?.dispose();
            const restorePmrem = new THREE.PMREMGenerator(renderer);
            const restoreRoomEnv = new RoomEnvironment();
            envRenderTarget = restorePmrem.fromScene(restoreRoomEnv, 0.04);
            scene.environment = envRenderTarget.texture;
            restoreRoomEnv.dispose();
            restorePmrem.dispose();

            stationRig.platformLedMaterial.map = ledRenderer.texture;
            stationRig.platformLedMaterial.emissiveMap = ledRenderer.texture;
            stationRig.platformLedMaterial.needsUpdate = true;
            applySignageTextures(
              fontsReadyRef.current ? stationRig : null,
              trainRigRef.current,
              formRef.current,
              maxAnisotropy,
            );
            ledDirtyRef.current = true;
            ledTransitionElapsedRef.current = 1;

            if (!isSoftwareGl) {
              renderer.compile(scene, camera);
            }

            clock.getDelta();
            lastWallMs = performance.now();
            window.cancelAnimationFrame(rafId);
            rafId = 0;
            window.clearTimeout(timeoutId);
            timeoutId = 0;
            tick();
          } catch {
            if (!disposed) {
              onUnsupportedRef.current?.();
            }
          }
        };

        canvasElement.addEventListener("webglcontextlost", handleContextLost);
        canvasElement.addEventListener("webglcontextrestored", handleContextRestored);
        cleanupContextListeners = () => {
          canvasElement?.removeEventListener("webglcontextlost", handleContextLost);
          canvasElement?.removeEventListener("webglcontextrestored", handleContextRestored);
          canvasElement = null;
        };

        const tick = () => {
          if (disposed || contextLost || !renderer || !scene) return;
          if (typeof document !== "undefined" && document.hidden) return;
          window.cancelAnimationFrame(rafId);
          window.clearTimeout(timeoutId);

          const glContext = renderer.getContext?.() as WebGLRenderingContext | undefined;
          if (
            glContext &&
            typeof glContext.isContextLost === "function" &&
            glContext.isContextLost()
          ) {
            pauseRenderingForContextLoss();
            return;
          }

          const rawDelta = Math.min(clock.getDelta(), 0.1);
          const activeDelta = pausedRef.current || reducedMotion ? 0 : rawDelta;
          simElapsedRef.current += activeDelta;

          // 1. Evaluate continuous repeating train kinematics and update procedural train rake
          const activeForm = formRef.current;
          const kin = evaluateTrainKinematics(
            activeForm,
            reducedMotion ? 8.5 : simElapsedRef.current,
            { waitDurationSec: waitDurationRef.current },
          );
          const currentTrain = trainRigRef.current;
          if (currentTrain) {
            currentTrain.root.visible = kin.trainPresent;
            currentTrain.root.position.x = kin.leadX;
            currentTrain.headlightBeamMat.opacity = 0.14 * kin.headlightIntensity;
            currentTrain.headlightLampMat.emissiveIntensity = 1.6 + 1.4 * kin.headlightIntensity;
            currentTrain.tailLampMat.emissiveIntensity = 0.6 + 2.1 * kin.tailLampPulse;

            if (activeDelta > 0 && kin.speedMetersPerSec > 0.01) {
              wheelAngleRef.current -= (kin.speedMetersPerSec / WHEEL_RADIUS) * activeDelta;
              for (const wheel of currentTrain.wheels) {
                wheel.rotation.y = wheelAngleRef.current;
              }
            }
          }

          // 2. Determine target camera (continuous auto cycle vs. manual selection)
          let targetCameraId = cameraIdRef.current;
          if (autoCameraRef.current && !reducedMotion) {
            autoCamElapsedRef.current += activeDelta;
            const autoSnap = evaluateAutoCameraSequence(
              autoCamElapsedRef.current,
              autoAnchorRef.current,
              cameraStepRef.current,
            );
            targetCameraId = autoSnap.cameraId;
            if (targetCameraId !== lastAutoStepCameraRef.current) {
              lastAutoStepCameraRef.current = targetCameraId;
              onAutoCameraChangeRef.current?.(targetCameraId);
            }
          }

          // 3. Smooth exponential damping for camera transitions across all 5 presets
          const pose = resolveDynamicCameraPose(targetCameraId, kin, reducedMotion);
          targetPosVec.set(...pose.position);
          targetLookVec.set(...pose.target);

          if (reducedMotion || rawDelta <= 0) {
            camPosVec.copy(targetPosVec);
            camLookVec.copy(targetLookVec);
            camera.fov = pose.fov;
            camera.updateProjectionMatrix();
          } else {
            camPosVec.set(
              THREE.MathUtils.damp(camPosVec.x, targetPosVec.x, 4.6, rawDelta),
              THREE.MathUtils.damp(camPosVec.y, targetPosVec.y, 4.6, rawDelta),
              THREE.MathUtils.damp(camPosVec.z, targetPosVec.z, 4.6, rawDelta),
            );
            camLookVec.set(
              THREE.MathUtils.damp(camLookVec.x, targetLookVec.x, 4.6, rawDelta),
              THREE.MathUtils.damp(camLookVec.y, targetLookVec.y, 4.6, rawDelta),
              THREE.MathUtils.damp(camLookVec.z, targetLookVec.z, 4.6, rawDelta),
            );
            if (Math.abs(camera.fov - pose.fov) > 0.05) {
              camera.fov = THREE.MathUtils.damp(camera.fov, pose.fov, 4.6, rawDelta);
              camera.updateProjectionMatrix();
            }
          }

          camera.position.copy(camPosVec);
          camera.lookAt(camLookVec);

          // 4. Update animated dot-matrix LED display using real wall time (~24Hz throttle, immediate on data/language switch)
          const nowMs = performance.now();
          const wallDeltaSec = Math.min(Math.max((nowMs - lastWallMs) / 1000, 0), 0.5);
          lastWallMs = nowMs;
          const activeWallDelta = pausedRef.current || reducedMotion ? 0 : wallDeltaSec;

          ledElapsedRef.current += activeWallDelta;
          ledTransitionElapsedRef.current = Math.min(
            1,
            ledTransitionElapsedRef.current + wallDeltaSec / 0.25,
          );
          const ledRendererNow = ledRendererRef.current;
          const timeSinceLedDraw = ledElapsedRef.current - lastLedDrawElapsedRef.current;
          const needsTransitionRedraw = !reducedMotion && ledTransitionElapsedRef.current < 1;
          if (
            ledRendererNow &&
            (ledDirtyRef.current ||
              needsTransitionRedraw ||
              (!reducedMotion &&
                !pausedRef.current &&
                fontsReadyRef.current &&
                timeSinceLedDraw >= 0.042))
          ) {
            const flicker = ledRendererNow.renderFrame(activeForm, activeSectionRef.current, {
              elapsedSeconds: ledElapsedRef.current,
              transitionProgress: ledTransitionElapsedRef.current,
              reducedMotion,
              fontsReady: fontsReadyRef.current,
              fontError: fontErrorRef.current,
              ledCycleSec: ledCycleRef.current,
            });
            stationRig.platformLedMaterial.emissiveIntensity = 1.38 * flicker;
            stationRig.ledGlowMaterial.opacity = 0.12 * flicker;
            stationRig.ledSpillLight.intensity = 1.1 * flicker;
            ledDirtyRef.current = false;
            lastLedDrawElapsedRef.current = ledElapsedRef.current;
          }

          if (nowMs - lastClockTick > 1000) {
            lastClockTick = nowMs;
            stationRig.updateClock(new Date());
          }

          renderer.render(scene, camera);

          if (isSoftwareGl) {
            afterDraw(tick);
          } else {
            rafId = window.requestAnimationFrame(tick);
          }
        };

        const handleVisibilityChange = () => {
          if (disposed || contextLost) return;
          if (document.hidden) {
            window.cancelAnimationFrame(rafId);
            rafId = 0;
            window.clearTimeout(timeoutId);
            timeoutId = 0;
          } else {
            clock.getDelta();
            lastWallMs = performance.now();
            tick();
          }
        };
        document.addEventListener("visibilitychange", handleVisibilityChange);
        cleanupVisibilityListener = () => {
          document.removeEventListener("visibilitychange", handleVisibilityChange);
        };

        onReadyRef.current?.();
        tick();
      } catch {
        if (!disposed) {
          onUnsupportedRef.current?.();
        }
      }
    })();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timeoutId);
      window.clearTimeout(recoveryTimer);
      cleanupVisibilityListener?.();
      cleanupVisibilityListener = null;
      cleanupContextListeners?.();
      cleanupContextListeners = null;
      resizeObserver?.disconnect();
      ledRendererRef.current?.dispose();
      ledRendererRef.current = null;
      trainRigRef.current?.dispose();
      trainRigRef.current = null;
      rigRef.current?.dispose();
      rigRef.current = null;
      if (scene && sceneModulesRef.current) {
        sceneModulesRef.current.disposeObjectTree(scene);
      }
      sceneModulesRef.current = null;
      sceneRef.current = null;
      envRenderTarget?.dispose();
      renderer?.dispose();
      container.replaceChildren();
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className="h-full w-full"
      data-testid="station-world-3d"
      data-camera={activeCamera}
      data-paused={paused ? "true" : "false"}
      data-fonts-loaded={fontStatus === "ready" ? "true" : "false"}
      data-font-status={fontStatus}
      data-font-error={fontError ?? undefined}
    />
  );
}
