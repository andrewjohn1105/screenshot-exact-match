import { SAMPLE_TRAINS } from "@/lib/railkural/sample-data";
import { TONE_TEXT, statusFor } from "@/lib/railkural/status";
import type { AnnouncementForm } from "@/lib/railkural/types";

import { DemoTag, Panel } from "./ui-bits";

export function StatusBoard({ form }: { form: AnnouncementForm }) {
  const live = statusFor(form);
  const listed = SAMPLE_TRAINS.some((train) => train.number === form.trainNumber);

  const rows = SAMPLE_TRAINS.map((train) => {
    const current = train.number === form.trainNumber;
    return {
      key: train.number,
      number: train.number,
      name: current ? form.trainName : train.name,
      to: current ? form.destination : train.destination,
      time: train.departs,
      status: current ? live.text : "ON TIME",
      tone: current ? TONE_TEXT[live.tone] : "text-go",
      platform: current ? (form.type === "cancelled" ? null : form.platform) : train.platform,
      current,
    };
  });
  if (!listed && form.trainNumber)
    rows.unshift({
      key: "custom",
      number: form.trainNumber,
      name: form.trainName,
      to: form.destination,
      time: "--:--",
      status: live.text,
      tone: TONE_TEXT[live.tone],
      platform: form.type === "cancelled" ? null : form.platform,
      current: true,
    });

  return (
    <Panel title="Arrivals & departures" aside={<DemoTag />}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[26rem] text-left text-sm">
          <thead className="font-display text-[11px] tracking-[0.15em] text-muted-foreground uppercase">
            <tr>
              <th className="pb-2 font-semibold">No.</th>
              <th className="pb-2 font-semibold">Train</th>
              <th className="hidden pb-2 font-semibold sm:table-cell">To</th>
              <th className="pb-2 font-semibold">Sched.</th>
              <th className="pb-2 font-semibold">Status</th>
              <th className="pb-2 text-right font-semibold">PF</th>
            </tr>
          </thead>
          <tbody className="font-mono text-[13px]">
            {rows.map((row) => (
              <tr
                key={row.key}
                data-current={row.current}
                className="border-t data-[current=true]:bg-primary/10 data-[current=true]:text-foreground"
              >
                <td className="py-2 pr-3 pl-2">{row.number}</td>
                <td className="max-w-40 truncate py-2 pr-3 font-sans">{row.name || "—"}</td>
                <td className="hidden max-w-32 truncate py-2 pr-3 font-sans text-muted-foreground sm:table-cell">
                  {row.to || "—"}
                </td>
                <td className="py-2 pr-3 text-muted-foreground">{row.time}</td>
                <td className={`py-2 pr-3 font-semibold ${row.tone}`}>{row.status}</td>
                <td className="py-2 pr-2 text-right">{row.platform ?? "--"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Illustrative timings for the simulator. The highlighted row follows your announcement controls.
      </p>
    </Panel>
  );
}
