export type NetworkConnectionStatus = "online" | "offline" | "reconnecting";

export type PwaUpdateStatus = "idle" | "available" | "deferred" | "updating";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export interface PwaRuntimeSnapshot {
  networkStatus: NetworkConnectionStatus;
  isStandalone: boolean;
  canInstallPrompt: boolean;
  isIosSafari: boolean;
  installDismissed: boolean;
  swSupported: boolean;
  swRegistered: boolean;
  updateStatus: PwaUpdateStatus;
  updateMessage: string | null;
}

export interface OfflineRuntimeDiagnostics {
  swSupported: boolean;
  swRegistered: boolean;
  networkStatus: NetworkConnectionStatus;
  updateStatus: PwaUpdateStatus;
  deferredCount: number;
  lastUpdateCheckAt: number | null;
  lastRegistrationError: string | null;
}

type PwaListener = (snapshot: PwaRuntimeSnapshot) => void;

const INSTALL_DISMISSED_KEY = "railkural.pwa-install-dismissed.v1";

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let swRegistration: ServiceWorkerRegistration | null = null;
let isInitialized = false;
let cleanupListeners: (() => void) | null = null;
let waitingWorker: ServiceWorker | null = null;
let reloadOnControllerChange = false;
let reconnectingTimer: ReturnType<typeof setTimeout> | null = null;
let deferredCount = 0;
let lastUpdateCheckAt: number | null = null;
let lastRegistrationError: string | null = null;

function formatSafeSwError(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`.replace(/[\r\n]+/g, " ").slice(0, 180);
  }
  return String(error ?? "Unknown service worker error")
    .replace(/[\r\n]+/g, " ")
    .slice(0, 180);
}

function logPwaWarning(message: string, error?: unknown): void {
  if (typeof console === "undefined" || typeof console.warn !== "function") return;
  const isDev = Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
  if (error !== undefined) {
    const safeReason = formatSafeSwError(error);
    if (isDev) {
      console.warn(`[RailKural PWA] ${message} (${safeReason})`, error);
    } else {
      console.warn(`[RailKural PWA] ${message} (${safeReason})`);
    }
    return;
  }
  console.warn(`[RailKural PWA] ${message}`);
}

const listeners = new Set<PwaListener>();

let state: PwaRuntimeSnapshot = {
  networkStatus: "online",
  isStandalone: false,
  canInstallPrompt: false,
  isIosSafari: false,
  installDismissed: false,
  swSupported: false,
  swRegistered: false,
  updateStatus: "idle",
  updateMessage: null,
};

function emit(): void {
  const snapshot = getPwaSnapshot();
  for (const listener of listeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function getPwaSnapshot(): PwaRuntimeSnapshot {
  return { ...state };
}

export function getOfflineRuntimeDiagnostics(): OfflineRuntimeDiagnostics {
  return {
    swSupported: state.swSupported,
    swRegistered: state.swRegistered,
    networkStatus: getNetworkStatus(),
    updateStatus: state.updateStatus,
    deferredCount,
    lastUpdateCheckAt,
    lastRegistrationError,
  };
}

export function subscribePwaSnapshot(listener: PwaListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function detectStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.matchMedia?.("(display-mode: standalone)").matches) {
      return true;
    }
  } catch {
    // Ignore matchMedia errors
  }
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true;
}

export function detectIosSafari(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const isWebKit = /WebKit/.test(ua);
  const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return isIos && isWebKit && !isOtherIosBrowser;
}

export function isNavigatorOffline(): boolean {
  if (typeof navigator === "undefined") return false;
  return navigator.onLine === false;
}

export function getNetworkStatus(): NetworkConnectionStatus {
  if (isNavigatorOffline()) return "offline";
  return state.networkStatus;
}

export function reportNetworkFailure(): void {
  if (reconnectingTimer) {
    clearTimeout(reconnectingTimer);
    reconnectingTimer = null;
  }

  const next: NetworkConnectionStatus = isNavigatorOffline() ? "offline" : "reconnecting";
  if (state.networkStatus !== next) {
    state = { ...state, networkStatus: next };
    emit();
  }

  if (next === "reconnecting" && typeof setTimeout !== "undefined") {
    reconnectingTimer = setTimeout(() => {
      reconnectingTimer = null;
      if (state.networkStatus === "reconnecting") {
        const recovered: NetworkConnectionStatus = isNavigatorOffline() ? "offline" : "online";
        state = { ...state, networkStatus: recovered };
        emit();
      }
    }, 8000);
  }
}

export function reportNetworkSuccess(): void {
  if (reconnectingTimer) {
    clearTimeout(reconnectingTimer);
    reconnectingTimer = null;
  }
  if (!isNavigatorOffline() && state.networkStatus !== "online") {
    state = { ...state, networkStatus: "online" };
    emit();
  }
}

function readInstallDismissed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(INSTALL_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function dismissPwaInstallBanner(): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(INSTALL_DISMISSED_KEY, "1");
    } catch {
      // Ignore storage restrictions
    }
  }
  if (!state.installDismissed) {
    state = { ...state, installDismissed: true };
    emit();
  }
}

export async function promptPwaInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  if (!deferredInstallPrompt) return "unavailable";
  const promptEvent = deferredInstallPrompt;
  deferredInstallPrompt = null;

  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    state = {
      ...state,
      canInstallPrompt: false,
      isStandalone: choice.outcome === "accepted" ? true : state.isStandalone,
    };
    emit();
    return choice.outcome;
  } catch {
    state = { ...state, canInstallPrompt: false };
    emit();
    return "dismissed";
  }
}

function attachRegistrationListeners(reg: ServiceWorkerRegistration): void {
  swRegistration = reg;

  if (reg.waiting && typeof navigator !== "undefined" && navigator.serviceWorker?.controller) {
    waitingWorker = reg.waiting;
    state = {
      ...state,
      swRegistered: true,
      updateStatus: state.updateStatus === "deferred" ? "deferred" : "available",
      updateMessage: "A new version of RailKural is ready to install.",
    };
    emit();
  } else {
    state = { ...state, swRegistered: true };
    emit();
  }

  reg.addEventListener("updatefound", () => {
    const installing = reg.installing;
    if (!installing) return;
    installing.addEventListener("statechange", () => {
      if (
        installing.state === "installed" &&
        typeof navigator !== "undefined" &&
        navigator.serviceWorker?.controller
      ) {
        waitingWorker = reg.waiting ?? installing;
        state = {
          ...state,
          updateStatus: state.updateStatus === "deferred" ? "deferred" : "available",
          updateMessage: "A new version of RailKural is ready to install.",
        };
        emit();
      }
    });
  });
}

export async function registerRailKuralServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }

  try {
    const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    lastRegistrationError = null;
    attachRegistrationListeners(registration);
    return registration;
  } catch (error) {
    lastRegistrationError = formatSafeSwError(error);
    logPwaWarning("Service worker registration failed; offline support may be unavailable.", error);
    state = { ...state, swRegistered: false };
    emit();
    return null;
  }
}

export async function checkForServiceWorkerUpdate(): Promise<boolean> {
  if (isNavigatorOffline()) {
    return false;
  }
  if (!swRegistration) {
    const reg = await registerRailKuralServiceWorker();
    if (!reg) return false;
    swRegistration = reg;
  }
  lastUpdateCheckAt = Date.now();
  try {
    await swRegistration.update();
    if (swRegistration.waiting && navigator.serviceWorker?.controller) {
      waitingWorker = swRegistration.waiting;
      state = {
        ...state,
        updateStatus: state.updateStatus === "deferred" ? "deferred" : "available",
        updateMessage: "A new version of RailKural is ready to install.",
      };
      emit();
      return true;
    }
    return state.updateStatus === "available" || state.updateStatus === "deferred";
  } catch (error) {
    logPwaWarning("Service worker update check failed.", error);
    return false;
  }
}

export function markUpdateDeferredForActivePlayback(): void {
  if (!waitingWorker) return;
  if (state.updateStatus !== "deferred") {
    deferredCount += 1;
    state = {
      ...state,
      updateStatus: "deferred",
      updateMessage:
        "Update downloaded. Automatic reload is paused until announcement playback finishes.",
    };
    emit();
  }
}

export function restoreDeferredUpdateToAvailable(): void {
  if (state.updateStatus !== "deferred") return;
  const pending = waitingWorker ?? swRegistration?.waiting ?? null;
  if (pending) {
    waitingWorker = pending;
    state = {
      ...state,
      updateStatus: "available",
      updateMessage: "A new version of RailKural is ready to install.",
    };
  } else {
    state = {
      ...state,
      updateStatus: "idle",
      updateMessage: null,
    };
  }
  emit();
}

export function applyServiceWorkerUpdate(options: {
  isPlaybackBusy: boolean;
  onReload?: () => void;
}): { applied: boolean; deferred: boolean; reason?: string } {
  if (options.isPlaybackBusy) {
    markUpdateDeferredForActivePlayback();
    return {
      applied: false,
      deferred: true,
      reason: "Finish or stop the active announcement or queue before applying the update.",
    };
  }

  const targetWorker = waitingWorker ?? swRegistration?.waiting ?? null;
  if (!targetWorker) {
    return {
      applied: false,
      deferred: false,
      reason: "No pending update is waiting.",
    };
  }

  reloadOnControllerChange = true;
  state = {
    ...state,
    updateStatus: "updating",
    updateMessage: "Applying RailKural update...",
  };
  emit();

  try {
    targetWorker.postMessage({ type: "SKIP_WAITING" });
  } catch {
    // Fallback if worker messaging fails
    reloadOnControllerChange = false;
    state = {
      ...state,
      updateStatus: "available",
      updateMessage: "Could not reach the waiting service worker. Reload the page to update.",
    };
    emit();
    return {
      applied: false,
      deferred: false,
      reason: "Could not reach waiting service worker.",
    };
  }

  if (options.onReload) {
    options.onReload();
  }

  return { applied: true, deferred: false };
}

export function initializePwaLifecycle(options?: { onControllerChange?: () => void }): () => void {
  if (typeof window === "undefined") return () => {};
  if (isInitialized && cleanupListeners) return cleanupListeners;
  isInitialized = true;

  state = {
    networkStatus: isNavigatorOffline() ? "offline" : "online",
    isStandalone: detectStandaloneMode(),
    canInstallPrompt: deferredInstallPrompt !== null && !detectStandaloneMode(),
    isIosSafari: detectIosSafari(),
    installDismissed: readInstallDismissed(),
    swSupported: typeof navigator !== "undefined" && "serviceWorker" in navigator,
    swRegistered: swRegistration !== null,
    updateStatus: waitingWorker ? "available" : "idle",
    updateMessage: waitingWorker ? "A new version of RailKural is ready to install." : null,
  };
  emit();

  const onOnline = () => {
    if (reconnectingTimer) {
      clearTimeout(reconnectingTimer);
      reconnectingTimer = null;
    }
    state = { ...state, networkStatus: "online" };
    emit();
  };

  const onOffline = () => {
    if (reconnectingTimer) {
      clearTimeout(reconnectingTimer);
      reconnectingTimer = null;
    }
    state = { ...state, networkStatus: "offline" };
    emit();
  };

  const onBeforeInstallPrompt = (event: Event) => {
    event.preventDefault();
    deferredInstallPrompt = event as BeforeInstallPromptEvent;
    state = {
      ...state,
      canInstallPrompt: !detectStandaloneMode(),
    };
    emit();
  };

  const onAppInstalled = () => {
    deferredInstallPrompt = null;
    state = {
      ...state,
      isStandalone: true,
      canInstallPrompt: false,
    };
    emit();
  };

  const onControllerChange = () => {
    waitingWorker = null;
    state = {
      ...state,
      updateStatus: "idle",
      updateMessage: null,
    };
    emit();
    if (reloadOnControllerChange) {
      reloadOnControllerChange = false;
      if (options?.onControllerChange) {
        options.onControllerChange();
      } else {
        window.location.reload();
      }
      return;
    }
    try {
      navigator.serviceWorker?.controller?.postMessage({ type: "CLEANUP_LEGACY_CACHES" });
    } catch (error) {
      logPwaWarning("Could not request legacy cache cleanup after activation.", error);
    }
  };

  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
  window.addEventListener("appinstalled", onAppInstalled);

  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    void registerRailKuralServiceWorker();
  }

  cleanupListeners = () => {
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.removeEventListener("appinstalled", onAppInstalled);
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    }
    if (reconnectingTimer) {
      clearTimeout(reconnectingTimer);
      reconnectingTimer = null;
    }
    isInitialized = false;
    cleanupListeners = null;
  };

  return cleanupListeners;
}

export function __resetPwaForTests(): void {
  if (cleanupListeners) cleanupListeners();
  deferredInstallPrompt = null;
  swRegistration = null;
  waitingWorker = null;
  reloadOnControllerChange = false;
  deferredCount = 0;
  lastUpdateCheckAt = null;
  lastRegistrationError = null;
  state = {
    networkStatus: isNavigatorOffline() ? "offline" : "online",
    isStandalone: false,
    canInstallPrompt: false,
    isIosSafari: false,
    installDismissed: false,
    swSupported: typeof navigator !== "undefined" && "serviceWorker" in navigator,
    swRegistered: false,
    updateStatus: "idle",
    updateMessage: null,
  };
  emit();
}
