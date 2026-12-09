import { parseList } from "@/lib/railkural/announcements";
import { TONE_TEXT, statusFor } from "@/lib/railkural/status";
import type { AnnouncementForm } from "@/lib/railkural/types";

export function LedDisplay({ form }: { form: AnnouncementForm }) {
  const status = statusFor(form);
  const via = parseList(form.via);
  const showPlatform = form.platform !== null && form.type !== "cancelled";

  return (
    <div
      role="group"
      aria-label="LED train information display"
      className="relative overflow-hidden rounded-2xl border-4 border-panel bg-led-bg p-4 shadow-inner"
    >
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] gap-x-4 gap-y-2 sm:grid-cols-[5.5rem_minmax(0,1fr)_8.5rem_3rem]">
        <p className="led-text text-[10px] opacity-60">TRAIN NO</p>
        <p className="led-text text-[10px] opacity-60">TRAIN NAME</p>
        <p className="led-text hidden text-[10px] opacity-60 sm:block">STATUS</p>
        <p className="led-text text-right text-[10px] opacity-60">PF</p>

        <p className="led-text text-lg font-semibold sm:text-xl">{form.trainNumber || "-----"}</p>
        <p className="led-text truncate text-lg font-semibold uppercase sm:text-xl">{form.trainName || "—"}</p>
        <p
          className={`led-text hidden text-lg font-semibold sm:block sm:text-xl ${TONE_TEXT[status.tone]} ${status.tone === "stop" ? "lamp-pulse" : ""}`}
        >
          {status.text}
        </p>
        <p className="led-text text-right text-lg font-semibold sm:text-xl">{showPlatform ? form.platform : "--"}</p>
      </div>
      <p className={`led-text mt-2 text-sm font-semibold sm:hidden ${TONE_TEXT[status.tone]}`}>{status.text}</p>
      <p className="led-text mt-3 truncate border-t border-led/20 pt-3 text-xs uppercase opacity-90">
        TO {form.destination || "—"}
        {via.length > 0 ? ` · VIA ${via.join(" · ")}` : ""}
      </p>
      <div className="led-grid pointer-events-none absolute inset-0" aria-hidden="true" />
    </div>
  );
}
