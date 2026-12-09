import { parseList } from "@/lib/railkural/announcements";
import { localizeName } from "@/lib/railkural/sample-data";
import { statusFor } from "@/lib/railkural/status";
import type { AnnouncementForm } from "@/lib/railkural/types";

import { motionModeFor } from "../camera";
import { PlatformLedSign, SceneDefs, SignalPost } from "../SceneShared";

const COACH_X = [258, 412, 566, 720, 874];
const OHE_PORTALS = [148, 412, 676, 904];
const BIRD_PASSENGERS = [
  { x: 215, y: 316, tone: "fill-primary" },
  { x: 245, y: 324, tone: "fill-coach" },
  { x: 356, y: 312, tone: "fill-go" },
  { x: 468, y: 320, tone: "fill-cream" },
  { x: 540, y: 308, tone: "fill-primary" },
  { x: 642, y: 322, tone: "fill-coach" },
];

export function BirdsEyeView({ form, replayKey }: { form: AnnouncementForm; replayKey: number }) {
  const status = statusFor(form);
  const motion = motionModeFor(form.type);
  const coaches = parseList(form.coaches);
  const station = form.station.trim() || "Station";
  const tamil = localizeName(station, "ta");
  const platformText =
    form.platform !== null && form.type !== "cancelled" ? String(form.platform) : "--";

  const animClass =
    motion === "arriving"
      ? "rk-bird-arrive"
      : motion === "departing"
        ? "rk-bird-depart"
        : motion === "coach_scan"
          ? "rk-side-scan"
          : "rk-bird-idle";

  return (
    <svg
      viewBox="0 0 960 504"
      role="img"
      aria-label={`Elevated bird's-eye view of ${station}, train status ${status.text.toLowerCase()}`}
      className="block h-full w-full select-none"
    >
      <SceneDefs prefix="bird" />

      {/* Ground embankment & twilight yard backdrop */}
      <rect width="960" height="504" fill="url(#bird-sky)" />
      <rect x="0" y="72" width="960" height="210" className="fill-hill" opacity="0.88" />
      <rect x="0" y="96" width="960" height="176" className="fill-ballast" />

      {/* Upper Through Track (Track 2) + crossover turnout switch */}
      {Array.from({ length: 40 }, (_, i) => (
        <rect
          key={`s2-${i}`}
          x={i * 25 + 6}
          y="114"
          width="11"
          height="42"
          rx="1"
          className="fill-hill"
          opacity="0.85"
        />
      ))}
      <rect x="0" y="121" width="960" height="3" className="fill-steel" />
      <rect x="0" y="146" width="960" height="3" className="fill-steel" />

      {/* Crossover turnout connecting Track 2 to Platform Track 1 */}
      <line x1="745" y1="121" x2="882" y2="215" strokeWidth="3" className="stroke-steel" />
      <line x1="775" y1="146" x2="912" y2="240" strokeWidth="3" className="stroke-steel" />

      {/* Main Platform Track (Track 1) */}
      {Array.from({ length: 40 }, (_, i) => (
        <rect
          key={`s1-${i}`}
          x={i * 25 + 6}
          y="206"
          width="12"
          height="46"
          rx="1"
          className="fill-hill"
        />
      ))}
      <rect x="0" y="214" width="960" height="3.5" className="fill-rail" />
      <rect x="0" y="241" width="960" height="3.5" className="fill-rail" />

      {/* Platform 2.5D concrete apron, vertical drop wall, & yellow tactile strip */}
      <rect x="0" y="262" width="960" height="14" className="fill-platform-edge" />
      <rect x="0" y="276" width="960" height="228" fill="url(#bird-platform-deck)" />
      <rect x="0" y="284" width="960" height="6" className="fill-board" opacity="0.92" />
      {/* Subtle platform floor paving grid */}
      {[180, 360, 540, 720, 900].map((gx) => (
        <line
          key={gx}
          x1={gx}
          y1="290"
          x2={gx - 28}
          y2="504"
          strokeWidth="1"
          className="stroke-platform-edge"
          opacity="0.45"
        />
      ))}

      {/* 2.5D Oblique Top-Down Train Rake */}
      {status.trainPresent ? (
        <g key={`${form.type}-${replayKey}`} className={animClass} data-testid="train">
          {/* Headlight cone projecting leftward along Track 1 sleepers */}
          <polygon
            points="82,226 -90,190 -90,266"
            fill="url(#bird-beam)"
            transform="rotate(180 -4 226)"
          />

          {/* Oblique WAP Locomotive (roof + south side extrusion) */}
          <g>
            {/* Track drop shadow */}
            <rect
              x="86"
              y="244"
              width="162"
              height="12"
              rx="4"
              className="fill-background"
              opacity="0.55"
            />
            {/* South side-wall extrusion visible from high oblique pitch */}
            <path d="M84,238 H246 V252 H84 Q78,252 78,244 Z" fill="url(#bird-loco-body)" />
            <rect x="84" y="244" width="162" height="3.5" className="fill-cream" />
            {/* Locomotive roof deck */}
            <path d="M82,202 Q76,204 76,220 Q76,236 82,238 H246 V202 Z" className="fill-loco" />
            <rect x="104" y="207" width="128" height="26" rx="4" className="fill-steel" />
            {/* Roof cooling fans & raised diamond pantograph */}
            {[124, 150, 176].map((fx) => (
              <circle
                key={fx}
                cx={fx}
                cy="220"
                r="8"
                className="fill-platform-edge stroke-rail"
                strokeWidth="1"
              />
            ))}
            <path
              d="M204,220 L218,209 L230,220 L218,231 Z"
              fill="none"
              strokeWidth="2"
              className="stroke-cream"
            />
            <line x1="218" y1="204" x2="218" y2="236" strokeWidth="2" className="stroke-rail" />
            <circle cx="80" cy="220" r="3.5" className="fill-lamp" />
            <text
              x="164"
              y="250"
              textAnchor="middle"
              className="fill-cream font-mono text-[7.5px] font-semibold"
            >
              {form.trainNumber || "22631"}
            </text>
          </g>

          {/* LHB Coaches in Oblique Bird's-Eye */}
          {COACH_X.map((x, index) => {
            const code = coaches[index] ?? "";
            return (
              <g key={x}>
                {/* Vestibule connector */}
                <rect x={x - 10} y="208" width="10" height="32" className="fill-platform-edge" />
                {/* Shadow */}
                <rect
                  x={x + 2}
                  y="244"
                  width="144"
                  height="11"
                  rx="3"
                  className="fill-background"
                  opacity="0.5"
                />
                {/* South side extrusion + windows */}
                <rect x={x} y="238" width="144" height="14" rx="2" fill="url(#bird-coach-body)" />
                <rect x={x} y="244" width="144" height="2.5" className="fill-cream" />
                {[0, 1, 2, 3, 4].map((w) => (
                  <rect
                    key={w}
                    x={x + 22 + w * 22}
                    y="239"
                    width="12"
                    height="4"
                    rx="1"
                    className="fill-lamp"
                    opacity="0.85"
                  />
                ))}
                {/* Corrugated coach roof */}
                <rect x={x} y="202" width="144" height="36" rx="4" className="fill-steel" />
                <line
                  x1={x + 6}
                  y1="212"
                  x2={x + 138}
                  y2="212"
                  strokeWidth="1"
                  className="stroke-platform-edge"
                />
                <line
                  x1={x + 6}
                  y1="228"
                  x2={x + 138}
                  y2="228"
                  strokeWidth="1"
                  className="stroke-platform-edge"
                />
                {/* Roof AC condenser pods */}
                <rect
                  x={x + 24}
                  y="210"
                  width="22"
                  height="20"
                  rx="3"
                  className="fill-platform-edge"
                />
                <rect
                  x={x + 98}
                  y="210"
                  width="22"
                  height="20"
                  rx="3"
                  className="fill-platform-edge"
                />

                {/* Coach label readable from above */}
                {code ? (
                  <g>
                    <rect
                      x={x + 48}
                      y="209"
                      width="48"
                      height="22"
                      rx="4"
                      strokeWidth={form.type === "coach_position" ? 1.5 : 1}
                      className={
                        form.type === "coach_position"
                          ? "fill-led-bg stroke-led"
                          : "fill-background/85 stroke-steel"
                      }
                    />
                    <text
                      x={x + 72}
                      y="224"
                      textAnchor="middle"
                      className={
                        form.type === "coach_position"
                          ? "fill-led font-mono text-[11px] font-semibold"
                          : "fill-cream font-mono text-[10px] font-semibold"
                      }
                    >
                      {form.type === "coach_position" ? `${index + 1}·${code}` : code}
                    </text>
                  </g>
                ) : null}
              </g>
            );
          })}
        </g>
      ) : null}

      {/* OHE Portal Gantries spanning across Track 1 & Track 2 */}
      {OHE_PORTALS.map((x) => (
        <g key={x}>
          <rect x={x - 3} y="88" width="6" height="176" className="fill-steel" opacity="0.85" />
          <rect x={x - 6} y="84" width="12" height="8" rx="1" className="fill-platform-edge" />
          <rect x={x - 6} y="256" width="12" height="8" rx="1" className="fill-platform-edge" />
        </g>
      ))}
      <line
        x1="0"
        y1="134"
        x2="960"
        y2="134"
        strokeWidth="1"
        className="stroke-rail"
        opacity="0.55"
      />
      <line
        x1="0"
        y1="220"
        x2="960"
        y2="220"
        strokeWidth="1.2"
        className="stroke-rail"
        opacity="0.7"
      />

      {/* Signal post on platform end / approach */}
      <SignalPost x={846} y={156} height={54} tone={status.tone} scale={0.78} />

      {/* Waiting passengers & benches seen from elevated oblique angle */}
      {[295, 585].map((bx) => (
        <g key={bx}>
          <rect x={bx} y="328" width="68" height="14" rx="2" className="fill-steel" />
          <rect x={bx + 2} y="342" width="64" height="4" className="fill-platform-edge" />
        </g>
      ))}
      {BIRD_PASSENGERS.map((p, idx) => (
        <g key={idx} transform={`translate(${p.x} ${p.y})`}>
          <ellipse cx="2" cy="12" rx="10" ry="5" className="fill-background" opacity="0.45" />
          <rect x="-10" y="-4" width="20" height="12" rx="6" className={p.tone} />
          <circle cx="0" cy="-3" r="6" className="fill-cream" />
          <rect x="12" y="2" width="10" height="8" rx="1.5" className="fill-hill" />
        </g>
      ))}

      {/* Platform Central Shelter Canopy Roof (cutaway/open front so passengers near track stay visible) */}
      <g>
        <polygon points="220,352 780,352 805,498 195,498" className="fill-platform-edge" />
        <polygon points="228,360 772,360 794,490 206,490" className="fill-steel" opacity="0.42" />
        {/* Roof ridge & structural rib trusses */}
        <line
          x1="212"
          y1="422"
          x2="788"
          y2="422"
          strokeWidth="3"
          className="stroke-rail"
          opacity="0.5"
        />
        {[280, 390, 500, 610, 720].map((rx) => (
          <line
            key={rx}
            x1={rx}
            y1="354"
            x2={rx}
            y2="496"
            strokeWidth="2"
            className="stroke-platform-edge"
            opacity="0.65"
          />
        ))}
        {/* Skylight / warm canopy glow strips */}
        {[315, 465, 615].map((lx) => (
          <rect
            key={lx}
            x={lx}
            y="380"
            width="60"
            height="8"
            rx="3"
            className="fill-lamp"
            opacity="0.65"
          />
        ))}
        {/* Roof-mounted LED platform number & station placard */}
        <PlatformLedSign x={500} y={396} platformText={platformText} scale={0.9} />
        <rect
          x="415"
          y="440"
          width="170"
          height="28"
          rx="4"
          strokeWidth="1.5"
          className="fill-board stroke-board-ink"
        />
        <text
          x="500"
          y="458"
          textAnchor="middle"
          className="fill-board-ink font-display text-[12px] font-bold uppercase"
        >
          {(tamil !== station ? `${tamil} · ` : "") + station.slice(0, 18)}
        </text>
      </g>

      {/* Foot-Over-Bridge (FOB) steel truss & stair deck on left */}
      <g>
        <polygon
          points="48,70 116,70 116,450 48,450"
          strokeWidth="2"
          className="fill-steel stroke-board-ink"
        />
        {Array.from({ length: 14 }, (_, i) => (
          <line
            key={i}
            x1="52"
            y1={84 + i * 26}
            x2="112"
            y2={84 + i * 26}
            strokeWidth="1.5"
            className="stroke-board-ink"
            opacity="0.45"
          />
        ))}
        {/* Stairway landing down onto platform */}
        <rect
          x="48"
          y="372"
          width="118"
          height="46"
          rx="3"
          strokeWidth="1.5"
          className="fill-platform stroke-steel"
        />
        {[0, 1, 2, 3, 4].map((s) => (
          <line
            key={s}
            x1={122 + s * 8}
            y1="376"
            x2={122 + s * 8}
            y2="414"
            strokeWidth="2"
            className="stroke-board-ink"
            opacity="0.55"
          />
        ))}
      </g>
    </svg>
  );
}
