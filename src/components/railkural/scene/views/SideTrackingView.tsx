import { parseList } from "@/lib/railkural/announcements";
import { statusFor } from "@/lib/railkural/status";
import type { AnnouncementForm } from "@/lib/railkural/types";

import { motionModeFor } from "../camera";
import {
  PlatformLedSign,
  SceneDefs,
  SignalPost,
  StationClock,
  TrilingualBoard,
} from "../SceneShared";

const COACH_X = [238, 410, 582, 754, 926];
const SHELTER_PILLARS = [148, 468, 788];
const OHE_MASTS = [72, 312, 552, 792];
const PASSENGERS = [
  { x: 256, tone: "fill-primary" },
  { x: 294, tone: "fill-coach" },
  { x: 405, tone: "fill-go" },
  { x: 525, tone: "fill-cream" },
  { x: 590, tone: "fill-steel" },
];

function BogieWheel({ cx, cy, spinning }: { cx: number; cy: number; spinning: boolean }) {
  return (
    <g transform={`translate(${cx} ${cy})`}>
      <g className={spinning ? "rk-wheel-spin" : undefined}>
        <circle cx="0" cy="0" r="8" strokeWidth="2.2" className="fill-ballast stroke-steel" />
        <line x1="-5.5" y1="0" x2="5.5" y2="0" strokeWidth="1.2" className="stroke-rail" />
        <line x1="0" y1="-5.5" x2="0" y2="5.5" strokeWidth="1.2" className="stroke-rail" />
        <circle cx="0" cy="0" r="2" className="fill-rail" />
      </g>
    </g>
  );
}

export function SideTrackingView({
  form,
  replayKey,
}: {
  form: AnnouncementForm;
  replayKey: number;
}) {
  const status = statusFor(form);
  const motion = motionModeFor(form.type);
  const coaches = parseList(form.coaches);
  const platformText =
    form.platform !== null && form.type !== "cancelled" ? String(form.platform) : "--";
  const isMoving = motion === "arriving" || motion === "departing";

  const trainAnimClass =
    motion === "arriving"
      ? "rk-side-arrive"
      : motion === "departing"
        ? "rk-side-depart"
        : motion === "coach_scan"
          ? "rk-side-scan"
          : "rk-side-idle";

  const cameraParallaxClass =
    motion === "arriving" || motion === "departing"
      ? "rk-side-cam-track"
      : motion === "coach_scan"
        ? "rk-side-cam-scan"
        : "";

  return (
    <svg
      viewBox="0 0 960 504"
      role="img"
      aria-label={`Side tracking view of ${form.station || "Station"}, train status ${status.text.toLowerCase()}`}
      className="block h-full w-full select-none"
    >
      <SceneDefs prefix="side" />

      {/* Sky & moon */}
      <rect width="960" height="504" fill="url(#side-sky)" />
      <circle cx="842" cy="108" r="18" className="fill-cream" opacity="0.82" />
      <circle cx="849" cy="103" r="15" className="fill-sky" />

      {/* Distant Ghats terrain with subtle tracking parallax */}
      <g key={`bg-${form.type}-${replayKey}`} className={cameraParallaxClass}>
        <path d="M-60 278 Q140 205 320 250 T680 232 T1040 252 V345 H-60 Z" className="fill-hill" />
        {/* OHE masts & overhead catenary */}
        {OHE_MASTS.map((x) => (
          <g key={x} className="fill-steel">
            <rect x={x} y="138" width="6" height="202" />
            <rect x={x} y="146" width="48" height="3.5" />
            <line
              x1={x + 6}
              y1="168"
              x2={x + 36}
              y2="148"
              strokeWidth="1.5"
              className="stroke-steel"
            />
          </g>
        ))}
        <path
          d="M-60 152 Q192 184 312 152 Q432 184 552 152 Q672 184 792 152 Q912 184 1032 152"
          fill="none"
          strokeWidth="1.2"
          className="stroke-steel"
        />
        <line
          x1="-60"
          y1="188"
          x2="1040"
          y2="188"
          strokeWidth="1.6"
          className="stroke-rail"
          opacity="0.75"
        />
      </g>

      {/* Main track bed & running rail */}
      <rect x="0" y="328" width="960" height="16" className="fill-ballast" />
      <rect x="0" y="330" width="960" height="3.5" className="fill-rail" />

      {/* Starter signal on right approach */}
      <SignalPost x={918} y={176} height={154} tone={status.tone} />

      {/* 2.5D WAP-style Electric Locomotive & LHB Coach Rake */}
      {status.trainPresent ? (
        <g key={`${form.type}-${replayKey}`} className={trainAnimClass} data-testid="train">
          {/* Volumetric headlight cone */}
          <polygon
            points="56,302 -96,268 -96,336 56,312"
            fill="url(#side-beam)"
            transform="rotate(180 -20 302)"
          />
          <polygon points="56,302 -92,272 -92,334" className="fill-lamp" opacity="0.16" />

          {/* Locomotive body */}
          <path
            d="M54,322 V252 Q56,232 80,230 H218 Q226,232 228,244 V322 Z"
            fill="url(#side-loco-body)"
          />
          {/* 2.5D beveled roof & dynamic braking shroud */}
          <polygon points="74,230 220,230 212,220 86,220" className="fill-steel" />
          <rect x="108" y="216" width="84" height="5" rx="2" className="fill-platform-edge" />
          {/* Raised rear diamond pantograph touching OHE wire at y=188 */}
          <path
            d="M168,216 L186,201 L172,188 M194,216 L186,201 L198,188 M158,188 H212"
            fill="none"
            strokeWidth="2.2"
            strokeLinecap="round"
            className="stroke-rail"
          />
          {/* Cream & orange nose band */}
          <rect x="54" y="286" width="174" height="10" className="fill-cream" />
          <path d="M54,286 L74,274 V296 H54 Z" className="fill-primary" />
          {/* Cab windshield & side crew windows */}
          <path d="M62,254 Q66,240 80,239 H104 V266 H58 Z" className="fill-lamp" opacity="0.88" />
          {[116, 142, 168, 194].map((wx) => (
            <rect
              key={wx}
              x={wx}
              y="244"
              width="18"
              height="16"
              rx="2"
              className="fill-background"
              opacity="0.72"
            />
          ))}
          {/* Underframe equipment & couplers */}
          <rect x="114" y="322" width="56" height="8" rx="2" className="fill-platform-edge" />
          <circle cx="56" cy="303" r="4.5" className="fill-lamp" />
          <text
            x="144"
            y="313"
            textAnchor="middle"
            className="fill-cream font-mono text-[10px] font-semibold"
          >
            RK 26001 · {form.trainNumber || "22631"}
          </text>
          {[76, 100, 182, 206].map((wx) => (
            <BogieWheel key={wx} cx={wx} cy={328} spinning={isMoving} />
          ))}

          {/* LHB-inspired Coaches */}
          {COACH_X.map((x, index) => {
            const code = coaches[index] ?? "";
            return (
              <g key={x}>
                {/* Vestibule gangway bellows */}
                <rect
                  x={x - 10}
                  y="242"
                  width="10"
                  height="72"
                  rx="2"
                  className="fill-platform-edge"
                />
                {/* 2.5D beveled coach roof + AC condensers */}
                <polygon
                  points={`${x + 4},232 ${x + 158},232 ${x + 152},224 ${x + 10},224`}
                  className="fill-steel"
                />
                <rect
                  x={x + 28}
                  y="220"
                  width="24"
                  height="4"
                  rx="1.5"
                  className="fill-platform-edge"
                />
                <rect
                  x={x + 108}
                  y="220"
                  width="24"
                  height="4"
                  rx="1.5"
                  className="fill-platform-edge"
                />

                {/* Coach main shell */}
                <rect x={x} y="232" width="162" height="90" rx="5" fill="url(#side-coach-body)" />
                {/* Cream belt & signal orange door accent */}
                <rect x={x} y="284" width="162" height="6" className="fill-cream" />
                <rect
                  x={x + 6}
                  y="240"
                  width="14"
                  height="76"
                  rx="2"
                  className="fill-background"
                  opacity="0.52"
                />
                <rect
                  x={x + 142}
                  y="240"
                  width="14"
                  height="76"
                  rx="2"
                  className="fill-background"
                  opacity="0.52"
                />
                <rect
                  x={x + 21}
                  y="242"
                  width="3"
                  height="74"
                  className="fill-primary"
                  opacity="0.7"
                />
                <rect
                  x={x + 138}
                  y="242"
                  width="3"
                  height="74"
                  className="fill-primary"
                  opacity="0.7"
                />

                {/* Warm-lit passenger windows */}
                {[0, 1, 2, 3, 4].map((n) => (
                  <g key={n}>
                    <rect
                      x={x + 32 + n * 21}
                      y="248"
                      width="14"
                      height="22"
                      rx="2.5"
                      className="fill-lamp"
                      opacity="0.88"
                    />
                    <line
                      x1={x + 32 + n * 21}
                      y1="259"
                      x2={x + 46 + n * 21}
                      y2="259"
                      strokeWidth="1"
                      className="stroke-board-ink"
                      opacity="0.4"
                    />
                  </g>
                ))}

                {/* Underframe battery box */}
                <rect
                  x={x + 58}
                  y="322"
                  width="46"
                  height="7"
                  rx="1.5"
                  className="fill-platform-edge"
                />
                <text
                  x={x + 81}
                  y="310"
                  textAnchor="middle"
                  className="fill-cream font-mono text-[11px] font-semibold"
                >
                  {code}
                </text>

                {/* Coach Position overhead LED indicator */}
                {form.type === "coach_position" && code ? (
                  <g className="rk-coach-badge" style={{ animationDelay: `${index * 0.35}s` }}>
                    <line
                      x1={x + 81}
                      y1="214"
                      x2={x + 81}
                      y2="224"
                      strokeWidth="1.5"
                      className="stroke-led"
                    />
                    <rect
                      x={x + 51}
                      y="192"
                      width="60"
                      height="22"
                      rx="4"
                      strokeWidth="1.5"
                      className="fill-led-bg stroke-led"
                    />
                    <text
                      x={x + 81}
                      y="207"
                      textAnchor="middle"
                      className="fill-led font-mono text-[12px] font-semibold"
                    >
                      {index + 1}·{code}
                    </text>
                  </g>
                ) : null}

                {/* Bogie wheels */}
                {[24, 46, 116, 138].map((wx) => (
                  <BogieWheel key={wx} cx={x + wx} cy={328} spinning={isMoving} />
                ))}
              </g>
            );
          })}
        </g>
      ) : null}

      {/* 2.5D Platform Apron, Yellow Safety Strip & Foreground Track */}
      <rect x="0" y="340" width="960" height="72" fill="url(#side-platform-deck)" />
      <rect x="0" y="344" width="960" height="5" className="fill-board" opacity="0.92" />
      <rect x="0" y="412" width="960" height="28" className="fill-platform-edge" />
      <rect x="0" y="440" width="960" height="64" className="fill-ballast" />
      {Array.from({ length: 34 }, (_, i) => (
        <polygon
          key={i}
          points={`${i * 29 + 2},458 ${i * 29 + 16},458 ${i * 29 + 12},492 ${i * 29 - 2},492`}
          className="fill-hill"
        />
      ))}
      <rect x="0" y="460" width="960" height="4.5" className="fill-rail" />
      <rect x="0" y="482" width="960" height="4.5" className="fill-rail" />

      {/* Station Bench & Waiting Passengers */}
      <rect x="332" y="366" width="90" height="6" rx="2" className="fill-steel" />
      <rect x="340" y="372" width="4.5" height="20" className="fill-platform-edge" />
      <rect x="410" y="372" width="4.5" height="20" className="fill-platform-edge" />
      {PASSENGERS.map((p) => (
        <g key={p.x}>
          <rect x={p.x - 5} y="366" width="10" height="26" rx="2" className="fill-board-ink" />
          <rect x={p.x - 8.5} y="338" width="17" height="32" rx="6" className={p.tone} />
          <circle cx={p.x} cy="329" r="7.5" className="fill-cream" />
          <rect x={p.x + 11} y="374" width="13" height="16" rx="2" className="fill-hill" />
        </g>
      ))}

      {/* Trilingual Yellow Station Nameboard */}
      <g>
        <rect x="698" y="340" width="5" height="58" className="fill-steel" />
        <rect x="854" y="340" width="5" height="58" className="fill-steel" />
        <TrilingualBoard station={form.station} x={684} y={280} width={190} height={62} />
      </g>

      {/* Platform Canopy Pillars, Roof Overhang, Clock & PF Sign */}
      {SHELTER_PILLARS.map((x) => (
        <g key={x} className="fill-steel">
          <rect x={x - 4.5} y="76" width="9" height="300" />
          <rect x={x - 10} y="370" width="20" height="8" className="fill-platform-edge" />
        </g>
      ))}
      <polygon points="24,42 936,42 960,74 0,74" className="fill-platform-edge" />
      <rect x="0" y="74" width="960" height="9" className="fill-steel" />
      {[210, 520, 700].map((x) => (
        <g key={x}>
          <rect x={x} y="83" width="52" height="4.5" rx="2" className="fill-lamp" />
          <polygon
            points={`${x - 18},88 ${x + 70},88 ${x + 115},340 ${x - 63},340`}
            fill="url(#side-canopy-glow)"
            opacity="0.45"
          />
        </g>
      ))}

      <line x1="316" y1="83" x2="316" y2="100" strokeWidth="3" className="stroke-steel" />
      <StationClock cx={316} cy={124} r={23} />

      <line x1="654" y1="83" x2="654" y2="100" strokeWidth="3" className="stroke-steel" />
      <PlatformLedSign x={654} y={100} platformText={platformText} />
    </svg>
  );
}
