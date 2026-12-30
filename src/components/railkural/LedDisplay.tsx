import { memo } from "react";

import { parseList } from "@/lib/railkural/announcements";
import { useOptionalPublicConfig } from "@/lib/railkural/public-config";
import { TONE_TEXT, statusFor } from "@/lib/railkural/status";
import { useOptionalRailKural } from "@/lib/railkural/store";
import type { AnnouncementForm } from "@/lib/railkural/types";

export const LedDisplay = memo(function LedDisplay({ form }: { form: AnnouncementForm }) {
  const publicConfig = useOptionalPublicConfig();
  const ledEnabled = publicConfig?.settings.features.ledBoardsEnabled ?? true;
  const status = statusFor(form);
  const via = parseList(form.via);
  const showPlatform = form.platform !== null && form.type !== "cancelled";
  const playbackState = useOptionalRailKural()?.playbackState;
  const activeLanguageLabel =
    playbackState?.status === "playing" && playbackState.activeSectionId
      ? playbackState.activeSectionId.toUpperCase()
      : null;

  if (!ledEnabled) {
    return (
      <div
        role="status"
        data-testid="led-display-disabled"
        className="rounded-lg border border-border bg-card px-4 py-3 text-xs text-muted-foreground"
      >
        LED train information display is temporarily disabled by the administrator.
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label="LED train information display"
      className="relative overflow-hidden rounded-lg border-2 border-border bg-led-bg p-3.5 sm:p-4"
    >
      <div className="grid grid-cols-[4.25rem_minmax(0,1fr)_auto] gap-x-3 gap-y-2 sm:grid-cols-[5.5rem_minmax(0,1fr)_8.5rem_3rem] sm:gap-x-4">
        <p className="led-text text-[10px] opacity-60">TRAIN NO</p>
        <p className="led-text text-[10px] opacity-60">TRAIN NAME</p>
        <p className="led-text hidden text-[10px] opacity-60 sm:block">STATUS</p>
        <p className="led-text text-right text-[10px] opacity-60">PF</p>

        <p className="led-text text-base font-semibold sm:text-xl">{form.trainNumber || "-----"}</p>
        <p className="led-text truncate text-base font-semibold uppercase sm:text-xl">
          {form.trainName || "—"}
        </p>
        <p
          className={`led-text hidden text-lg font-semibold sm:block sm:text-xl ${TONE_TEXT[status.tone]} ${status.tone === "stop" ? "lamp-pulse" : ""}`}
        >
          {status.text}
        </p>
        <p className="led-text text-right text-base font-semibold sm:text-xl">
          {showPlatform ? form.platform : "--"}
        </p>
      </div>
      <p className={`led-text mt-2 text-sm font-semibold sm:hidden ${TONE_TEXT[status.tone]}`}>
        {status.text}
      </p>
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-led/20 pt-3">
        <p className="led-text truncate text-xs uppercase opacity-90">
          TO {form.destination || "—"}
          {via.length > 0 ? ` · VIA ${via.join(" · ")}` : ""}
        </p>
        {activeLanguageLabel ? (
          <span
            data-testid="led-pa-live"
            className="led-text shrink-0 rounded border border-led/40 px-1.5 py-0.5 text-[10px] font-semibold"
          >
            PA LIVE · {activeLanguageLabel}
          </span>
        ) : null}
      </div>
      <div className="led-grid pointer-events-none absolute inset-0" aria-hidden="true" />
    </div>
  );
});
