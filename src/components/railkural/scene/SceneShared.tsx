import { useEffect, useState } from "react";

import { localizeName } from "@/lib/railkural/sample-data";
import type { SignalTone } from "@/lib/railkural/status";

/** Shared gradients for twilight atmosphere, headlight cones, steel bevels, and canopy pools. */
export function SceneDefs({ prefix }: { prefix: string }) {
  return (
    <defs>
      <linearGradient id={`${prefix}-sky`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" style={{ stopColor: "var(--sky)" }} />
        <stop offset="0.65" style={{ stopColor: "var(--sky-low)" }} />
        <stop offset="1" style={{ stopColor: "var(--hill)" }} />
      </linearGradient>

      <linearGradient id={`${prefix}-beam`} x1="0" y1="0.5" x2="1" y2="0.5">
        <stop offset="0" style={{ stopColor: "var(--lamp)", stopOpacity: 0.42 }} />
        <stop offset="0.55" style={{ stopColor: "var(--lamp)", stopOpacity: 0.14 }} />
        <stop offset="1" style={{ stopColor: "var(--lamp)", stopOpacity: 0 }} />
      </linearGradient>

      <linearGradient id={`${prefix}-beam-down`} x1="0.5" y1="0" x2="0.5" y2="1">
        <stop offset="0" style={{ stopColor: "var(--lamp)", stopOpacity: 0.34 }} />
        <stop offset="0.6" style={{ stopColor: "var(--lamp)", stopOpacity: 0.12 }} />
        <stop offset="1" style={{ stopColor: "var(--lamp)", stopOpacity: 0 }} />
      </linearGradient>

      <linearGradient id={`${prefix}-platform-deck`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" style={{ stopColor: "var(--platform)" }} />
        <stop offset="1" style={{ stopColor: "var(--platform-edge)" }} />
      </linearGradient>

      <linearGradient id={`${prefix}-canopy-glow`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" style={{ stopColor: "var(--lamp)", stopOpacity: 0.2 }} />
        <stop offset="1" style={{ stopColor: "var(--lamp)", stopOpacity: 0 }} />
      </linearGradient>

      <radialGradient id={`${prefix}-tail-glow`} cx="50%" cy="50%" r="50%">
        <stop offset="0" style={{ stopColor: "var(--destructive)", stopOpacity: 0.7 }} />
        <stop offset="0.45" style={{ stopColor: "var(--destructive)", stopOpacity: 0.22 }} />
        <stop offset="1" style={{ stopColor: "var(--destructive)", stopOpacity: 0 }} />
      </radialGradient>

      <linearGradient id={`${prefix}-loco-body`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" style={{ stopColor: "var(--loco)" }} />
        <stop offset="1" style={{ stopColor: "oklch(0.42 0.14 35)" }} />
      </linearGradient>

      <linearGradient id={`${prefix}-coach-body`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" style={{ stopColor: "var(--coach)" }} />
        <stop offset="1" style={{ stopColor: "oklch(0.31 0.1 258)" }} />
      </linearGradient>
    </defs>
  );
}

export function StationClock({ cx, cy, r = 20 }: { cx: number; cy: number; r?: number }) {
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
    <line
      x1={cx}
      y1={cy}
      x2={cx}
      y2={cy - length}
      strokeWidth={width}
      strokeLinecap="round"
      className={cls}
      transform={`rotate(${angle} ${cx} ${cy})`}
    />
  );

  return (
    <g>
      <circle cx={cx} cy={cy} r={r + 2} className="fill-steel" />
      <circle cx={cx} cy={cy} r={r} strokeWidth="2.5" className="fill-cream stroke-board-ink" />
      {[0, 90, 180, 270].map((deg) => (
        <line
          key={deg}
          x1={cx}
          y1={cy - r + 2}
          x2={cx}
          y2={cy - r + 5}
          strokeWidth="1.5"
          className="stroke-board-ink"
          transform={`rotate(${deg} ${cx} ${cy})`}
        />
      ))}
      {hand((hours + minutes / 60) * 30, r * 0.52, 2.5, "stroke-board-ink")}
      {hand(minutes * 6, r * 0.74, 1.8, "stroke-board-ink")}
      {hand(seconds * 6, r * 0.82, 1, "stroke-primary")}
      <circle cx={cx} cy={cy} r="1.8" className="fill-board-ink" />
    </g>
  );
}

/** Authentic Indian Railways yellow-and-black trilingual station nameboard. */
export function TrilingualBoard({
  station,
  x,
  y,
  width = 186,
  height = 60,
  skewY = 0,
}: {
  station: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  skewY?: number;
}) {
  const clean = station.trim() || "Station";
  const tamil = localizeName(clean, "ta");
  const hindi = localizeName(clean, "hi");
  const hasNative = tamil !== clean || hindi !== clean;
  const cx = x + width / 2;

  return (
    <g
      transform={
        skewY !== 0 ? `translate(${x} ${y}) skewY(${skewY}) translate(${-x} ${-y})` : undefined
      }
    >
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx="4"
        strokeWidth="2.5"
        className="fill-board stroke-board-ink"
      />
      <rect
        x={x + 4}
        y={y + 4}
        width={width - 8}
        height={height - 8}
        rx="2"
        fill="none"
        strokeWidth="1"
        className="stroke-board-ink"
        opacity="0.35"
      />
      {hasNative ? (
        <>
          <text
            x={cx}
            y={y + 18}
            textAnchor="middle"
            className="fill-board-ink text-[11px] font-semibold"
          >
            {tamil.slice(0, 24)}
          </text>
          <text
            x={cx}
            y={y + 34}
            textAnchor="middle"
            className="fill-board-ink text-[11px] font-semibold"
          >
            {hindi.slice(0, 24)}
          </text>
          <text
            x={cx}
            y={y + 51}
            textAnchor="middle"
            className="fill-board-ink font-display text-[12px] font-bold uppercase"
          >
            {clean.slice(0, 22)}
          </text>
        </>
      ) : (
        <text
          x={cx}
          y={y + height / 2 + 5}
          textAnchor="middle"
          className="fill-board-ink font-display text-[15px] font-bold uppercase"
        >
          {clean.slice(0, 18)}
        </text>
      )}
    </g>
  );
}

/** 3-aspect Indian Railways colour-light starter signal post. */
export function SignalPost({
  x,
  y,
  height = 128,
  tone,
  scale = 1,
}: {
  x: number;
  y: number;
  height?: number;
  tone: SignalTone;
  scale?: number;
}) {
  const lampOpacity = (target: SignalTone) => (tone === target ? 1 : 0.16);
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <rect x="-2.5" y="42" width="5" height={height} className="fill-steel" />
      <rect
        x="-8"
        y={42 + height - 6}
        width="16"
        height="6"
        rx="1"
        className="fill-platform-edge"
      />
      <rect
        x="-12"
        y="-6"
        width="24"
        height="54"
        rx="8"
        strokeWidth="1.5"
        className="fill-background stroke-steel"
      />
      <circle
        cx="0"
        cy="7"
        r="5.5"
        className={`fill-stop ${tone === "stop" ? "lamp-pulse" : ""}`}
        opacity={lampOpacity("stop")}
      />
      <circle cx="0" cy="21" r="5.5" className="fill-led" opacity={lampOpacity("caution")} />
      <circle cx="0" cy="35" r="5.5" className="fill-go" opacity={lampOpacity("go")} />
    </g>
  );
}

export function PlatformLedSign({
  x,
  y,
  platformText,
  scale = 1,
}: {
  x: number;
  y: number;
  platformText: string;
  scale?: number;
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <rect
        x="-46"
        y="0"
        width="92"
        height="32"
        rx="4"
        strokeWidth="2"
        className="fill-led-bg stroke-steel"
      />
      <text
        x="0"
        y="21"
        textAnchor="middle"
        className="fill-led font-mono text-[14px] font-semibold"
      >
        PF {platformText}
      </text>
    </g>
  );
}
