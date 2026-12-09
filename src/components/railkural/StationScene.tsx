import { RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";

import { parseList } from "@/lib/railkural/announcements";
import { localizeName } from "@/lib/railkural/sample-data";
import { statusFor } from "@/lib/railkural/status";
import type { AnnouncementForm } from "@/lib/railkural/types";

const COACH_X = [186, 344, 502, 660, 818];
const PILLARS = [130, 410, 690];
const PASSENGERS = [
  { x: 215, tone: "fill-primary" },
  { x: 250, tone: "fill-coach" },
  { x: 345, tone: "fill-go" },
  { x: 470, tone: "fill-cream" },
  { x: 530, tone: "fill-steel" },
];

function Clock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  const hours = now ? now.getHours() % 12 : 10;
  const minutes = now ? now.getMinutes() : 10;
  const seconds = now ? now.getSeconds() : 0;
  const hand = (angle: number, length: number, width: number, cls: string) => (
    <line x1="270" y1="114" x2="270" y2={114 - length} strokeWidth={width} strokeLinecap="round" className={cls} transform={`rotate(${angle} 270 114)`} />
  );
  return (
    <g>
      <line x1="270" y1="78" x2="270" y2="92" strokeWidth="3" className="stroke-steel" />
      <circle cx="270" cy="114" r="22" strokeWidth="3" className="fill-cream stroke-steel" />
      {hand((hours + minutes / 60) * 30, 11, 3, "stroke-board-ink")}
      {hand(minutes * 6, 16, 2, "stroke-board-ink")}
      {hand(seconds * 6, 18, 1, "stroke-primary")}
    </g>
  );
}

export function StationScene({ form }: { form: AnnouncementForm }) {
  const [replay, setReplay] = useState(0);
  const status = statusFor(form);
  const coaches = parseList(form.coaches);
  const motion = form.type === "arriving" ? "train-arrive" : form.type === "departing" ? "train-depart" : "train-idle";
  const station = form.station.trim() || "Station";
  const tamil = localizeName(station, "ta");
  const hindi = localizeName(station, "hi");
  const lamp = (tone: string) => (status.tone === tone ? 1 : 0.15);

  return (
    <div className="relative overflow-hidden rounded-2xl border bg-card">
      <svg viewBox="0 0 800 420" role="img" aria-label={`Illustration of ${station} station, train status ${status.text.toLowerCase()}`} className="block w-full">
        <defs>
          <linearGradient id="rk-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "var(--sky)" }} />
            <stop offset="1" style={{ stopColor: "var(--sky-low)" }} />
          </linearGradient>
        </defs>
        <rect width="800" height="420" fill="url(#rk-sky)" />
        <circle cx="700" cy="118" r="16" className="fill-cream" opacity="0.85" />
        <path d="M0 240 Q120 180 240 222 T480 208 T800 226 V300 H0Z" className="fill-hill" />

        {[60, 330, 600].map((x) => (
          <g key={x} className="fill-steel">
            <rect x={x} y="128" width="5" height="172" />
            <rect x={x} y="136" width="42" height="3" />
          </g>
        ))}
        <path d="M-20 142 Q195 172 330 142 Q465 172 600 142 Q735 172 870 142" fill="none" strokeWidth="1" className="stroke-steel" />
        <line x1="0" y1="174" x2="800" y2="174" strokeWidth="1.5" className="stroke-steel" />

        <g>
          <rect x="775" y="190" width="4" height="110" className="fill-steel" />
          <rect x="767" y="150" width="20" height="46" rx="5" strokeWidth="1.5" className="fill-background stroke-steel" />
          <circle cx="777" cy="161" r="5" className={`fill-stop ${status.tone === "stop" ? "lamp-pulse" : ""}`} opacity={lamp("stop")} />
          <circle cx="777" cy="173" r="5" className="fill-led" opacity={lamp("caution")} />
          <circle cx="777" cy="185" r="5" className="fill-go" opacity={lamp("go")} />
        </g>

        <rect x="0" y="296" width="800" height="3" className="fill-rail" />

        {status.trainPresent ? (
          <g key={`${form.type}-${replay}`} className={motion} data-testid="train">
            <polygon points="42,262 -50,238 -50,292" className="fill-lamp" opacity="0.12" />
            <path d="M38 282 V226 Q38 207 60 205 H180 V282 Z" className="fill-loco" />
            <rect x="38" y="250" width="142" height="9" className="fill-cream" />
            <path d="M48 224 Q50 214 62 213 H86 V238 H46 Z" className="fill-lamp" opacity="0.85" />
            {[104, 128, 152].map((x) => (
              <rect key={x} x={x} y="216" width="16" height="14" rx="2" className="fill-background" opacity="0.7" />
            ))}
            <rect x="70" y="200" width="92" height="5" rx="2" className="fill-steel" />
            <path d="M104 200 L120 188 L108 175 M98 175 H134" fill="none" strokeWidth="2" className="stroke-steel" />
            <circle cx="42" cy="262" r="4" className="fill-lamp" />
            <text x="112" y="275" textAnchor="middle" className="fill-cream font-mono text-[9px] font-semibold">RK 26001</text>
            {[60, 84, 136, 160].map((x) => (
              <circle key={x} cx={x} cy="289" r="7" strokeWidth="2" className="fill-ballast stroke-steel" />
            ))}
            {COACH_X.map((x, index) => (
              <g key={x}>
                <rect x={x - 6} y="262" width="6" height="5" className="fill-steel" />
                <rect x={x + 4} y="203" width="144" height="6" rx="3" className="fill-steel" />
                <rect x={x} y="208" width="152" height="74" rx="6" className="fill-coach" />
                <rect x={x} y="248" width="152" height="5" className="fill-cream" />
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <rect key={n} x={x + 26 + n * 17} y="221" width="12" height="18" rx="2" className="fill-lamp" opacity="0.9" />
                ))}
                <rect x={x + 6} y="216" width="12" height="62" rx="2" className="fill-background" opacity="0.4" />
                <rect x={x + 134} y="216" width="12" height="62" rx="2" className="fill-background" opacity="0.4" />
                <text x={x + 76} y="272" textAnchor="middle" className="fill-cream font-mono text-[11px] font-semibold">
                  {coaches[index] ?? ""}
                </text>
                {form.type === "coach_position" && coaches[index] ? (
                  <g>
                    <rect x={x + 50} y="180" width="52" height="18" rx="3" strokeWidth="1" className="fill-led-bg stroke-led" />
                    <text x={x + 76} y="193" textAnchor="middle" className="fill-led font-mono text-[11px] font-semibold">
                      {index + 1}·{coaches[index]}
                    </text>
                  </g>
                ) : null}
                {[24, 44, 108, 128].map((w) => (
                  <circle key={w} cx={x + w} cy="289" r="7" strokeWidth="2" className="fill-ballast stroke-steel" />
                ))}
              </g>
            ))}
          </g>
        ) : null}

        <rect x="0" y="300" width="800" height="52" className="fill-platform" />
        <rect x="0" y="304" width="800" height="4" className="fill-board" opacity="0.9" />
        <rect x="0" y="352" width="800" height="22" className="fill-platform-edge" />
        <rect x="0" y="374" width="800" height="46" className="fill-ballast" />
        {Array.from({ length: 29 }, (_, i) => (
          <rect key={i} x={i * 28 + 4} y="388" width="14" height="22" className="fill-hill" />
        ))}
        <rect x="0" y="390" width="800" height="4" className="fill-rail" />
        <rect x="0" y="406" width="800" height="4" className="fill-rail" />

        <g>
          <rect x="585" y="292" width="5" height="50" className="fill-steel" />
          <rect x="730" y="292" width="5" height="50" className="fill-steel" />
          <rect x="566" y="236" width="188" height="62" rx="4" strokeWidth="2.5" className="fill-board stroke-board-ink" />
          {tamil !== station ? (
            <>
              <text x="660" y="254" textAnchor="middle" className="fill-board-ink text-[12px] font-semibold">{tamil}</text>
              <text x="660" y="270" textAnchor="middle" className="fill-board-ink text-[12px] font-semibold">{hindi}</text>
              <text x="660" y="288" textAnchor="middle" className="fill-board-ink font-display text-[13px] font-bold uppercase">{station.slice(0, 22)}</text>
            </>
          ) : (
            <text x="660" y="273" textAnchor="middle" className="fill-board-ink font-display text-[16px] font-bold uppercase">{station.slice(0, 18)}</text>
          )}
        </g>

        <rect x="290" y="322" width="76" height="5" rx="2" className="fill-steel" />
        <rect x="296" y="327" width="4" height="16" className="fill-steel" />
        <rect x="356" y="327" width="4" height="16" className="fill-steel" />
        {PASSENGERS.map((p) => (
          <g key={p.x}>
            <rect x={p.x - 5} y="322" width="10" height="22" rx="2" className="fill-board-ink" />
            <rect x={p.x - 8} y="296" width="16" height="30" rx="6" className={p.tone} />
            <circle cx={p.x} cy="288" r="7" className="fill-cream" />
            <rect x={p.x + 10} y="330" width="12" height="14" rx="2" className="fill-hill" />
          </g>
        ))}

        {PILLARS.map((x) => (
          <g key={x} className="fill-steel">
            <rect x={x - 4} y="70" width="8" height="232" />
            <rect x={x - 9} y="296" width="18" height="8" />
          </g>
        ))}
        <polygon points="20,44 780,44 800,70 0,70" className="fill-platform-edge" />
        <rect x="0" y="70" width="800" height="8" className="fill-steel" />
        {[190, 470, 610].map((x) => (
          <rect key={x} x={x} y="78" width="40" height="4" rx="2" className="fill-lamp" />
        ))}
        <Clock />
        <g>
          <line x1="560" y1="78" x2="560" y2="92" strokeWidth="3" className="stroke-steel" />
          <rect x="516" y="92" width="88" height="32" rx="4" strokeWidth="2" className="fill-led-bg stroke-steel" />
          <text x="560" y="114" textAnchor="middle" className="fill-led font-mono text-[15px] font-semibold">
            PF {form.platform !== null && form.type !== "cancelled" ? form.platform : "--"}
          </text>
        </g>
      </svg>
      <div className="absolute right-3 bottom-3 left-3 flex items-center justify-between gap-2">
        <span className="rounded-full bg-background/80 px-2.5 py-1 text-[11px] text-muted-foreground">Illustration · not a live feed</span>
        {status.trainPresent ? (
          <button
            type="button"
            onClick={() => setReplay((n) => n + 1)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-background/80 px-2.5 py-1 text-[11px] text-foreground hover:text-primary"
          >
            <RotateCcw className="size-3" aria-hidden="true" /> Replay movement
          </button>
        ) : null}
      </div>
    </div>
  );
}
