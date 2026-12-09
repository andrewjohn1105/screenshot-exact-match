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

const VP_X = 780;
const VP_Y = 248;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

const SLEEPER_STEPS = Array.from({ length: 18 }, (_, index) => {
  const t = Math.pow(index / 17, 2.0);
  const y = lerp(256, 496, t);
  const left = lerp(772, 345, t);
  const right = lerp(798, 720, t);
  const h = lerp(1.5, 9.5, t);
  return { y, left, right, h };
});

export function PassengerPerspectiveView({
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

  const animClass =
    motion === "arriving"
      ? "rk-pov-arrive"
      : motion === "departing"
        ? "rk-pov-depart"
        : "rk-pov-idle";

  return (
    <svg
      viewBox="0 0 960 504"
      role="img"
      aria-label={`Passenger perspective from ${form.station || "Station"} platform, train status ${status.text.toLowerCase()}`}
      className="block h-full w-full select-none"
    >
      <SceneDefs prefix="pov" />

      {/* Sky & twilight horizon beyond platform shelter */}
      <rect width="960" height="504" fill="url(#pov-sky)" />
      <path
        d="M520 250 Q660 198 790 226 T960 220 V260 H520 Z"
        className="fill-hill"
        opacity="0.88"
      />
      <rect x="330" y="248" width="630" height="256" className="fill-ballast" />

      {/* Track 1 sleepers & converging rails right next to the platform coping */}
      {SLEEPER_STEPS.map((s, idx) => (
        <rect
          key={idx}
          x={s.left}
          y={s.y}
          width={s.right - s.left}
          height={s.h}
          rx="1"
          className="fill-hill"
          opacity="0.9"
        />
      ))}
      <line x1="775" y1="248" x2="366" y2="504" strokeWidth="3.5" className="stroke-rail" />
      <line x1="794" y1="248" x2="652" y2="504" strokeWidth="3.5" className="stroke-rail" />

      {/* OHE catenary masts along far side of track */}
      {[
        { x: 806, top: 185, bot: 266, w: 3 },
        { x: 862, top: 108, bot: 332, w: 5 },
        { x: 928, top: 22, bot: 422, w: 7 },
      ].map((m, idx) => (
        <g key={idx} className="fill-steel">
          <rect x={m.x} y={m.top} width={m.w} height={m.bot - m.top} />
          <line
            x1={m.x}
            y1={m.top + 14}
            x2={m.x - 90}
            y2={m.top + 20}
            strokeWidth="2"
            className="stroke-steel"
          />
        </g>
      ))}
      <SignalPost x={838} y={168} height={110} tone={status.tone} scale={0.78} />

      {/* Eye-level towering 2.5D Train alongside platform */}
      {status.trainPresent ? (
        <g
          key={`${form.type}-${replayKey}`}
          className={animClass}
          style={{ transformOrigin: `${VP_X}px ${VP_Y}px` }}
          data-testid="train"
        >
          {/* Rearward coaches disappearing toward vanishing point (780, 248) */}
          {[0.72, 0.52, 0.37].map((scaleFactor, idx) => {
            const coachCode = coaches[idx + 2] ?? "";
            return (
              <g
                key={idx}
                transform={`translate(${VP_X} ${VP_Y}) scale(${scaleFactor}) translate(${-VP_X} ${-VP_Y})`}
              >
                <polygon points="392,130 622,174 622,388 392,438" fill="url(#pov-coach-body)" />
                <polygon points="392,130 622,174 636,162 414,108" className="fill-steel" />
                <polygon points="392,318 622,304 622,315 392,332" className="fill-cream" />
                {coachCode && form.type === "coach_position" ? (
                  <g>
                    <rect
                      x="476"
                      y="88"
                      width="76"
                      height="22"
                      rx="4"
                      strokeWidth="1.5"
                      className="fill-led-bg stroke-led"
                    />
                    <text
                      x="514"
                      y="103"
                      textAnchor="middle"
                      className="fill-led font-mono text-[12px] font-semibold"
                    >
                      {idx + 3}·{coachCode}
                    </text>
                  </g>
                ) : null}
              </g>
            );
          })}

          {/* Primary Eye-Level Coach Wall towering right beside the viewer */}
          <g>
            {/* Volumetric headlight glow from locomotive ahead */}
            <polygon
              points="410,335 280,504 520,504 452,335"
              fill="url(#pov-beam-down)"
              opacity="0.55"
            />

            {/* Underframe bogie shadow right beside platform coping */}
            <polygon
              points="370,438 618,386 632,402 382,456"
              className="fill-background"
              opacity="0.72"
            />

            {/* Curved 2.5D roof overhang */}
            <polygon points="384,116 618,168 648,158 424,96" className="fill-steel" />
            <rect
              x="478"
              y="114"
              width="48"
              height="12"
              rx="3"
              transform="skewY(11)"
              className="fill-platform-edge"
            />

            {/* Coach side wall facing platform passenger in eye-level perspective */}
            <polygon
              points="384,116 618,168 618,386 384,442"
              fill="url(#pov-coach-body)"
              strokeWidth="1.5"
              className="stroke-board-ink"
            />
            {/* Cream belt stripe & orange doorway accent */}
            <polygon points="384,312 618,302 618,314 384,328" className="fill-cream" />
            <polygon
              points="396,138 430,145 430,420 396,428"
              className="fill-background"
              opacity="0.52"
            />
            <line
              x1="412"
              y1="155"
              x2="412"
              y2="412"
              strokeWidth="2.5"
              className="stroke-primary"
              opacity="0.8"
            />

            {/* Large warm-lit passenger windows with Indian Railways horizontal safety bars */}
            {[
              { x1: 444, x2: 492, yTop: 170, yBot: 266 },
              { x1: 506, x2: 548, yTop: 184, yBot: 268 },
              { x1: 560, x2: 596, yTop: 196, yBot: 270 },
            ].map((w, idx) => (
              <g key={idx}>
                <polygon
                  points={`${w.x1},${w.yTop} ${w.x2},${w.yTop + 10} ${w.x2},${w.yBot} ${w.x1},${w.yBot + 2}`}
                  className="fill-lamp"
                  opacity="0.9"
                />
                {[0.33, 0.66].map((frac) => {
                  const yl = lerp(w.yTop, w.yBot + 2, frac);
                  const yr = lerp(w.yTop + 10, w.yBot, frac);
                  return (
                    <line
                      key={frac}
                      x1={w.x1}
                      y1={yl}
                      x2={w.x2}
                      y2={yr}
                      strokeWidth="1.5"
                      className="stroke-board-ink"
                      opacity="0.45"
                    />
                  );
                })}
              </g>
            ))}

            {/* Coach number plate & illuminated train destination board */}
            <polygon
              points="444,336 530,328 530,350 444,360"
              className="fill-led-bg stroke-steel"
              strokeWidth="1"
            />
            <text
              x="487"
              y="348"
              textAnchor="middle"
              transform="skewY(-5)"
              className="fill-led font-mono text-[10px] font-semibold"
            >
              {form.trainNumber || "22631"} · {coaches[1] ?? coaches[0] ?? "S1"}
            </text>

            {/* Front angled locomotive nose cap visible at the foreground-left of the rake */}
            <polygon points="348,142 384,116 384,442 344,412" fill="url(#pov-loco-body)" />
            <polygon points="350,298 384,312 384,328 348,314" className="fill-cream" />
            <ellipse cx="366" cy="340" rx="7" ry="10" className="fill-lamp" />

            {form.type === "coach_position" && (coaches[1] || coaches[0]) ? (
              <g>
                <rect
                  x="444"
                  y="72"
                  width="96"
                  height="24"
                  rx="4"
                  strokeWidth="1.5"
                  className="fill-led-bg stroke-led"
                />
                <text
                  x="492"
                  y="89"
                  textAnchor="middle"
                  className="fill-led font-mono text-[13px] font-semibold"
                >
                  {coaches[1] ? `2·${coaches[1]}` : `1·${coaches[0]}`}
                </text>
              </g>
            ) : null}
          </g>
        </g>
      ) : null}

      {/* Foreground Platform Deck & Coping (viewer standing behind yellow tactile line) */}
      <polygon points="0,254 770,248 334,504 0,504" fill="url(#pov-platform-deck)" />
      {/* Vertical platform concrete drop wall */}
      <polygon points="770,248 773,250 364,504 334,504" className="fill-platform-edge" />
      {/* Tactile yellow safety strip running right past viewer's feet */}
      <polygon points="758,248 762,248 286,504 260,504" className="fill-board" opacity="0.94" />
      {/* Platform paving lines */}
      <line
        x1="120"
        y1="504"
        x2="732"
        y2="248"
        strokeWidth="1.2"
        className="stroke-platform-edge"
        opacity="0.55"
      />
      <line
        x1="18"
        y1="436"
        x2="405"
        y2="436"
        strokeWidth="1"
        className="stroke-platform-edge"
        opacity="0.45"
      />

      {/* Platform bench & waiting passenger looking down the track */}
      <g>
        <rect x="155" y="346" width="84" height="6" rx="2" className="fill-steel" />
        <rect x="164" y="352" width="4.5" height="22" className="fill-platform-edge" />
        <rect x="224" y="352" width="4.5" height="22" className="fill-platform-edge" />
        {[
          { x: 218, y: 316, tone: "fill-primary", s: 1.08 },
          { x: 266, y: 318, tone: "fill-go", s: 1.02 },
          { x: 470, y: 274, tone: "fill-cream", s: 0.56 },
        ].map((p, idx) => (
          <g key={idx} transform={`translate(${p.x} ${p.y}) scale(${p.s})`}>
            <rect x="-5" y="24" width="10" height="28" rx="2" className="fill-board-ink" />
            <rect x="-9" y="-3" width="18" height="31" rx="6" className={p.tone} />
            <circle cx="0" cy="-13" r="7.5" className="fill-cream" />
            <rect x="11" y="34" width="14" height="16" rx="2" className="fill-hill" />
          </g>
        ))}
      </g>

      {/* Overhead Shelter Canopy, Pillars, Clock & Hanging PF LED Sign */}
      {[
        { x: 96, top: 44, bot: 408, w: 12 },
        { x: 420, top: 132, bot: 312, w: 7 },
        { x: 632, top: 192, bot: 268, w: 4.5 },
      ].map((col, idx) => (
        <g key={idx} className="fill-steel">
          <rect x={col.x} y={col.top} width={col.w} height={col.bot - col.top} />
          <rect
            x={col.x - 5}
            y={col.bot - 5}
            width={col.w + 10}
            height="6"
            className="fill-platform-edge"
          />
        </g>
      ))}
      <polygon points="0,0 440,0 778,224 762,232 0,58" className="fill-platform-edge" />
      <polygon points="0,48 420,0 778,224 778,230 420,14 0,62" className="fill-steel" />
      {/* Warm under-canopy lighting */}
      <line
        x1="78"
        y1="54"
        x2="290"
        y2="36"
        strokeWidth="5"
        strokeLinecap="round"
        className="stroke-lamp"
      />
      <line
        x1="450"
        y1="74"
        x2="570"
        y2="128"
        strokeWidth="3.5"
        strokeLinecap="round"
        className="stroke-lamp"
      />

      <line x1="210" y1="42" x2="210" y2="96" strokeWidth="3.5" className="stroke-steel" />
      <StationClock cx={210} cy={122} r={24} />

      <line x1="348" y1="30" x2="348" y2="94" strokeWidth="3" className="stroke-steel" />
      <PlatformLedSign x={348} y={94} platformText={platformText} />

      {/* Foreground Trilingual Station Nameboard on left platform */}
      <g>
        <rect x="34" y="346" width="5.5" height="92" className="fill-steel" />
        <rect x="186" y="324" width="5.5" height="92" className="fill-steel" />
        <TrilingualBoard station={form.station} x={16} y={264} width={190} height={62} skewY={-7} />
      </g>
    </svg>
  );
}
