import { parseList } from "@/lib/railkural/announcements";
import { statusFor } from "@/lib/railkural/status";
import type { AnnouncementForm } from "@/lib/railkural/types";

import { motionModeFor } from "../camera";
import { PlatformLedSign, SceneDefs, SignalPost, TrilingualBoard } from "../SceneShared";

const VP_X = 310;
const VP_Y = 212;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

const SLEEPER_STEPS = Array.from({ length: 20 }, (_, index) => {
  const t = Math.pow(index / 19, 2.05);
  const y = lerp(220, 496, t);
  const left = lerp(296, 250, t);
  const right = lerp(324, 622, t);
  const h = lerp(1.5, 9, t);
  return { y, left, right, h };
});

const OHE_MASTS = [0.16, 0.44, 0.74, 0.96].map((t) => ({
  t,
  x: lerp(338, 765, t),
  baseY: lerp(214, 494, t),
  topY: lerp(146, 26, t),
  armLeft: lerp(306, 405, t),
  width: lerp(2, 7.5, t),
}));

const LEAD_COACH_DEPTHS = [0.76, 0.58, 0.44, 0.34];

export function RearDepartureView({
  form,
  replayKey,
}: {
  form: AnnouncementForm;
  replayKey: number;
}) {
  const status = statusFor(form);
  const motion = motionModeFor(form.type);
  const coaches = parseList(form.coaches);
  const lastCoach = coaches[coaches.length - 1] ?? "SLR";
  const platformText =
    form.platform !== null && form.type !== "cancelled" ? String(form.platform) : "--";

  const animClass =
    motion === "departing"
      ? "rk-rear-depart"
      : motion === "arriving"
        ? "rk-rear-arrive"
        : "rk-rear-idle";

  return (
    <svg
      viewBox="0 0 960 504"
      role="img"
      aria-label={`Rear departure view from ${form.station || "Station"}, train status ${status.text.toLowerCase()}`}
      className="block h-full w-full select-none"
    >
      <SceneDefs prefix="rear" />

      {/* Twilight sky & horizon */}
      <rect width="960" height="504" fill="url(#rear-sky)" />
      <circle cx="145" cy="94" r="17" className="fill-cream" opacity="0.8" />
      <circle cx="151" cy="89" r="14" className="fill-sky" />
      {[
        [240, 56],
        [375, 42],
        [520, 62],
        [680, 44],
        [835, 68],
      ].map(([sx, sy], idx) => (
        <circle key={idx} cx={sx} cy={sy} r="1.3" className="fill-cream" opacity="0.45" />
      ))}

      {/* Distant ridge & ground */}
      <path
        d="M0 212 Q210 168 410 194 T780 182 T960 198 V226 H0 Z"
        className="fill-hill"
        opacity="0.86"
      />
      <rect x="0" y="212" width="960" height="292" className="fill-ballast" />

      {/* Adjacent right-side mainline track */}
      <polygon points="326,212 344,212 960,504 680,504" className="fill-ballast" />
      <line x1="330" y1="212" x2="720" y2="504" strokeWidth="2.5" className="stroke-steel" />
      <line x1="342" y1="212" x2="945" y2="504" strokeWidth="2.5" className="stroke-steel" />

      {/* Main departing Track 1 ballast & perspective sleepers */}
      <polygon points="296,212 326,212 630,504 240,504" className="fill-ballast" />
      {SLEEPER_STEPS.map((s, idx) => (
        <rect
          key={idx}
          x={s.left}
          y={s.y}
          width={s.right - s.left}
          height={s.h}
          rx="1"
          className="fill-hill"
          opacity="0.88"
        />
      ))}

      {/* Main Track 1 converging steel rails */}
      <polygon points="301,212 304,212 300,504 282,504" className="fill-steel" />
      <line x1="302" y1="212" x2="291" y2="504" strokeWidth="3" className="stroke-rail" />
      <polygon points="317,212 320,212 586,504 568,504" className="fill-steel" />
      <line x1="318" y1="212" x2="577" y2="504" strokeWidth="3" className="stroke-rail" />

      {/* Platform end & ramp (left side) */}
      <polygon points="0,236 290,212 268,504 0,504" fill="url(#rear-platform-deck)" />
      <polygon points="290,212 294,214 282,504 268,504" className="fill-platform-edge" />
      {/* Tactile yellow edge + platform end boundary stripe */}
      <polygon points="282,212 286,212 248,504 234,504" className="fill-board" opacity="0.92" />
      <line
        x1="18"
        y1="452"
        x2="246"
        y2="452"
        strokeWidth="4"
        className="stroke-primary"
        opacity="0.7"
      />

      {/* Platform end canopy corner & signage */}
      <polygon points="0,12 260,118 242,130 0,68" className="fill-platform-edge" />
      <rect x="86" y="106" width="8" height="284" className="fill-steel" />
      <PlatformLedSign x={144} y={122} platformText={platformText} scale={0.92} />

      <g>
        <rect x="26" y="346" width="5" height="72" className="fill-steel" />
        <rect x="168" y="328" width="5" height="72" className="fill-steel" />
        <TrilingualBoard station={form.station} x={10} y={274} width={178} height={58} skewY={-5} />
      </g>

      {/* Starter Signal at platform end (green on departing!) */}
      <SignalPost x={218} y={168} height={176} tone={status.tone} scale={1.08} />

      {/* OHE masts on the right receding down the corridor */}
      {OHE_MASTS.map((m, idx) => (
        <g key={idx}>
          <rect
            x={m.x}
            y={m.topY}
            width={m.width}
            height={m.baseY - m.topY}
            className="fill-steel"
          />
          <line
            x1={m.x}
            y1={m.topY + 12}
            x2={m.armLeft}
            y2={m.topY + 16}
            strokeWidth={Math.max(1.5, m.width * 0.6)}
            className="stroke-steel"
          />
        </g>
      ))}
      <line
        x1="405"
        y1="38"
        x2="306"
        y2="160"
        strokeWidth="1.4"
        className="stroke-rail"
        opacity="0.75"
      />
      <path
        d="M405,18 Q355,102 306,154"
        fill="none"
        strokeWidth="1"
        className="stroke-steel"
        opacity="0.8"
      />

      {/* 2.5D Receding Train Rake + Iconic Rear SLR Guard Coach */}
      {status.trainPresent ? (
        <g
          key={`${form.type}-${replayKey}`}
          className={animClass}
          style={{ transformOrigin: `${VP_X}px ${VP_Y}px` }}
          data-testid="train"
        >
          {/* Foreshortened leading coaches extending forward toward the horizon */}
          {LEAD_COACH_DEPTHS.map((scaleFactor, idx) => {
            const coachIndex = Math.max(0, coaches.length - 2 - idx);
            const code = coaches[coachIndex] ?? "";
            return (
              <g
                key={idx}
                transform={`translate(${VP_X} ${VP_Y}) scale(${scaleFactor}) translate(${-VP_X} ${-VP_Y})`}
              >
                <polygon points="338,244 514,244 522,404 330,404" fill="url(#rear-coach-body)" />
                <polygon points="338,244 514,244 500,224 352,224" className="fill-steel" />
                <rect x="334" y="330" width="184" height="8" className="fill-cream" />
                {code && form.type === "coach_position" ? (
                  <g>
                    <rect
                      x="386"
                      y="192"
                      width="80"
                      height="22"
                      rx="4"
                      strokeWidth="1.5"
                      className="fill-led-bg stroke-led"
                    />
                    <text
                      x="426"
                      y="208"
                      textAnchor="middle"
                      className="fill-led font-mono text-[13px] font-semibold"
                    >
                      {coachIndex + 1}·{code}
                    </text>
                  </g>
                ) : null}
              </g>
            );
          })}

          {/* Foreground 2.5D Rear Guard Coach (SLR / EOG) */}
          <g>
            {/* Track shadow */}
            <polygon
              points="326,432 536,432 522,374 342,374"
              className="fill-background"
              opacity="0.65"
            />

            {/* Right flank receding toward horizon */}
            <polygon
              points="514,242 548,232 548,376 514,406"
              className="fill-coach"
              opacity="0.85"
            />
            <polygon
              points="514,334 548,314 548,324 514,344"
              className="fill-cream"
              opacity="0.9"
            />
            <polygon points="520,264 542,256 542,286 520,295" className="fill-lamp" opacity="0.7" />

            {/* Roof bevel & AC unit */}
            <polygon points="338,242 514,242 548,232 368,224" className="fill-steel" />
            <rect x="394" y="218" width="64" height="8" rx="2" className="fill-platform-edge" />

            {/* Rear end wall */}
            <rect
              x="338"
              y="242"
              width="176"
              height="164"
              rx="6"
              fill="url(#rear-coach-body)"
              strokeWidth="1.5"
              className="stroke-board-ink"
            />
            {/* Cream belt & vestibule gangway frame */}
            <rect x="338" y="332" width="176" height="8" className="fill-cream" />
            <rect
              x="394"
              y="264"
              width="64"
              height="122"
              rx="4"
              className="fill-platform-edge stroke-board-ink"
              strokeWidth="1.5"
            />

            {/* Signature Indian Railways Yellow 'X' Last-Vehicle Mark */}
            <line
              x1="364"
              y1="264"
              x2="488"
              y2="388"
              strokeWidth="12"
              strokeLinecap="round"
              className="stroke-board"
            />
            <line
              x1="488"
              y1="264"
              x2="364"
              y2="388"
              strokeWidth="12"
              strokeLinecap="round"
              className="stroke-board"
            />
            <line
              x1="364"
              y1="264"
              x2="488"
              y2="388"
              strokeWidth="4"
              strokeLinecap="round"
              className="stroke-board-ink"
              opacity="0.25"
            />
            <line
              x1="488"
              y1="264"
              x2="364"
              y2="388"
              strokeWidth="4"
              strokeLinecap="round"
              className="stroke-board-ink"
              opacity="0.25"
            />

            {/* Twin rear red marker lights */}
            <circle cx="358" cy="256" r="5" className="fill-stop" />
            <circle cx="494" cy="256" r="5" className="fill-stop" />

            {/* Flashing Red Tail Lamp (LV) with atmospheric glow halo */}
            <g className="rk-tail-blink">
              <circle cx="426" cy="368" r="30" fill="url(#rear-tail-glow)" />
              <rect
                x="414"
                y="356"
                width="24"
                height="24"
                rx="4"
                className="fill-background stroke-steel"
                strokeWidth="1.5"
              />
              <circle cx="426" cy="368" r="6.5" className="fill-stop" />
            </g>

            {/* Rear coach destination / train number board */}
            <rect
              x="386"
              y="246"
              width="80"
              height="14"
              rx="2"
              className="fill-led-bg stroke-steel"
            />
            <text
              x="426"
              y="256"
              textAnchor="middle"
              className="fill-led font-mono text-[9px] font-semibold"
            >
              {form.trainNumber || "22631"} · {lastCoach}
            </text>

            {/* Buffers & bogie wheels */}
            <circle cx="358" cy="400" r="6" className="fill-steel stroke-board-ink" />
            <circle cx="494" cy="400" r="6" className="fill-steel stroke-board-ink" />
            <ellipse
              cx="356"
              cy="426"
              rx="10"
              ry="6"
              className="fill-ballast stroke-steel"
              strokeWidth="2"
            />
            <ellipse
              cx="496"
              cy="426"
              rx="10"
              ry="6"
              className="fill-ballast stroke-steel"
              strokeWidth="2"
            />

            {form.type === "coach_position" ? (
              <g>
                <rect
                  x="376"
                  y="180"
                  width="100"
                  height="24"
                  rx="4"
                  strokeWidth="1.5"
                  className="fill-led-bg stroke-led"
                />
                <text
                  x="426"
                  y="197"
                  textAnchor="middle"
                  className="fill-led font-mono text-[13px] font-semibold"
                >
                  {coaches.length || 1}·{lastCoach}
                </text>
              </g>
            ) : null}
          </g>
        </g>
      ) : null}
    </svg>
  );
}
