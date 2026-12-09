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

const VP_X = 710;
const VP_Y = 216;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

const SLEEPER_STEPS = Array.from({ length: 20 }, (_, index) => {
  const t = Math.pow(index / 19, 2.05);
  const y = lerp(224, 496, t);
  const left = lerp(698, 290, t);
  const right = lerp(722, 636, t);
  const h = lerp(1.5, 9, t);
  return { y, left, right, h };
});

const OHE_MASTS = [0.16, 0.42, 0.72, 0.96].map((t) => ({
  t,
  x: lerp(726, 868, t),
  baseY: lerp(218, 492, t),
  topY: lerp(146, 22, t),
  armLeft: lerp(702, 465, t),
  width: lerp(2, 7, t),
}));

const COACH_DEPTHS = [0.76, 0.57, 0.43, 0.32];

export function FrontThreeQuarterView({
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
      ? "rk-front-arrive"
      : motion === "departing"
        ? "rk-front-depart"
        : "rk-front-idle";

  return (
    <svg
      viewBox="0 0 960 504"
      role="img"
      aria-label={`Front three-quarter view of ${form.station || "Station"}, train status ${status.text.toLowerCase()}`}
      className="block h-full w-full select-none"
    >
      <SceneDefs prefix="f3q" />

      {/* Sky & twilight horizon */}
      <rect width="960" height="504" fill="url(#f3q-sky)" />
      <circle cx="815" cy="96" r="18" className="fill-cream" opacity="0.82" />
      <circle cx="822" cy="91" r="15" className="fill-sky" />
      {[
        [140, 42],
        [240, 68],
        [430, 38],
        [590, 56],
        [755, 44],
        [895, 70],
      ].map(([sx, sy], idx) => (
        <circle key={idx} cx={sx} cy={sy} r="1.3" className="fill-cream" opacity="0.45" />
      ))}

      {/* Distant Ghats hills */}
      <path
        d="M0 218 Q180 165 360 198 T720 184 T960 202 V232 H0 Z"
        className="fill-hill"
        opacity="0.85"
      />
      <rect x="0" y="216" width="960" height="288" className="fill-ballast" />

      {/* Adjacent right-side loop track */}
      <polygon points="724,216 742,216 960,504 700,504" className="fill-ballast" />
      <line x1="726" y1="216" x2="735" y2="504" strokeWidth="2.5" className="stroke-steel" />
      <line x1="738" y1="216" x2="940" y2="504" strokeWidth="2.5" className="stroke-steel" />

      {/* Main Track 1 ballast & perspective sleepers */}
      <polygon points="696,216 726,216 665,504 265,504" className="fill-ballast" />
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
      <polygon points="701,216 704,216 350,504 334,504" className="fill-steel" />
      <line x1="702" y1="216" x2="342" y2="504" strokeWidth="3" className="stroke-rail" />
      <polygon points="717,216 720,216 602,504 584,504" className="fill-steel" />
      <line x1="718" y1="216" x2="593" y2="504" strokeWidth="3" className="stroke-rail" />

      {/* Platform 2.5D concrete apron & deck (left side) */}
      <polygon points="0,224 692,216 312,504 0,504" fill="url(#f3q-platform-deck)" />
      {/* Platform vertical masonry drop wall facing the track */}
      <polygon points="692,216 694,218 336,504 312,504" className="fill-platform-edge" />
      {/* Tactile yellow safety line converging along platform edge */}
      <polygon points="684,216 687,216 292,504 276,504" className="fill-board" opacity="0.92" />

      {/* OHE portal masts & overhead catenary wires */}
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
            x1={m.x + m.width / 2}
            y1={m.topY + 10}
            x2={m.armLeft}
            y2={m.topY + 14}
            strokeWidth={Math.max(1.5, m.width * 0.6)}
            className="stroke-steel"
          />
          <line
            x1={m.x}
            y1={m.topY + 26}
            x2={m.armLeft + 18}
            y2={m.topY + 14}
            strokeWidth="1"
            className="stroke-steel"
            opacity="0.7"
          />
        </g>
      ))}
      <line
        x1="465"
        y1="36"
        x2="706"
        y2="159"
        strokeWidth="1.4"
        className="stroke-rail"
        opacity="0.75"
      />
      <path
        d="M465,16 Q590,104 706,154"
        fill="none"
        strokeWidth="1"
        className="stroke-steel"
        opacity="0.8"
      />

      {/* Platform shelter canopy & stanchions */}
      <polygon points="0,192 678,200 678,217 0,248" className="fill-hill" opacity="0.55" />
      <g>
        {[
          { x: 105, topY: 66, botY: 365, w: 9 },
          { x: 350, topY: 118, botY: 312, w: 7 },
          { x: 525, topY: 158, botY: 266, w: 5 },
          { x: 635, topY: 185, botY: 235, w: 3.5 },
        ].map((col, idx) => (
          <g key={idx} className="fill-steel">
            <rect x={col.x} y={col.topY} width={col.w} height={col.botY - col.topY} />
            <rect
              x={col.x - 4}
              y={col.botY - 4}
              width={col.w + 8}
              height="5"
              className="fill-platform-edge"
            />
          </g>
        ))}
        {/* Canopy roof plane converging to vanishing point */}
        <polygon points="0,8 308,42 695,180 680,192 0,68" className="fill-platform-edge" />
        <polygon points="0,60 308,42 695,180 695,187 308,52 0,72" className="fill-steel" />
        {/* Warm under-canopy tube lights */}
        <line
          x1="48"
          y1="68"
          x2="210"
          y2="74"
          strokeWidth="4"
          strokeLinecap="round"
          className="stroke-lamp"
        />
        <line
          x1="340"
          y1="92"
          x2="455"
          y2="122"
          strokeWidth="3"
          strokeLinecap="round"
          className="stroke-lamp"
        />
        <line
          x1="535"
          y1="142"
          x2="608"
          y2="162"
          strokeWidth="2"
          strokeLinecap="round"
          className="stroke-lamp"
        />
      </g>

      {/* Station clock & LED platform indicator hanging from canopy */}
      <line x1="205" y1="56" x2="205" y2="96" strokeWidth="3" className="stroke-steel" />
      <StationClock cx={205} cy={120} r={22} />

      <line x1="358" y1="68" x2="358" y2="108" strokeWidth="3" className="stroke-steel" />
      <PlatformLedSign x={358} y={108} platformText={platformText} scale={0.95} />

      {/* Platform bench & waiting passengers */}
      <g>
        <rect x="135" y="348" width="92" height="7" rx="2" className="fill-steel" />
        <rect x="144" y="355" width="5" height="22" className="fill-platform-edge" />
        <rect x="212" y="355" width="5" height="22" className="fill-platform-edge" />
        {[
          { x: 162, y: 315, tone: "fill-primary", s: 1 },
          { x: 196, y: 320, tone: "fill-coach", s: 0.96 },
          { x: 248, y: 326, tone: "fill-go", s: 0.92 },
          { x: 405, y: 274, tone: "fill-cream", s: 0.68 },
          { x: 448, y: 266, tone: "fill-primary", s: 0.62 },
        ].map((p, idx) => (
          <g key={idx} transform={`translate(${p.x} ${p.y}) scale(${p.s})`}>
            <rect x="-5" y="24" width="10" height="26" rx="2" className="fill-board-ink" />
            <rect x="-9" y="-2" width="18" height="30" rx="6" className={p.tone} />
            <circle cx="0" cy="-12" r="7.5" className="fill-cream" />
            <rect x="11" y="32" width="14" height="16" rx="2" className="fill-hill" />
          </g>
        ))}
      </g>

      {/* Angled Trilingual Station Nameboard on left platform */}
      <g>
        <rect x="34" y="350" width="5" height="78" className="fill-steel" />
        <rect x="182" y="328" width="5" height="78" className="fill-steel" />
        <TrilingualBoard station={form.station} x={18} y={272} width={186} height={60} skewY={-7} />
      </g>

      {/* Starter signal on right trackside */}
      <SignalPost x={818} y={182} height={158} tone={status.tone} scale={1.1} />

      {/* 2.5D Train Rake converging along vanishing ray */}
      {status.trainPresent ? (
        <g
          key={`${form.type}-${replayKey}`}
          className={animClass}
          style={{ transformOrigin: `${VP_X}px ${VP_Y}px` }}
          data-testid="train"
        >
          {/* Trailing foreshortened LHB coaches behind locomotive */}
          {COACH_DEPTHS.map((scaleFactor, idx) => {
            const coachCode = coaches[idx + 1] ?? "";
            return (
              <g
                key={idx}
                transform={`translate(${VP_X} ${VP_Y}) scale(${scaleFactor}) translate(${-VP_X} ${-VP_Y})`}
              >
                {/* Coach body in 3/4 view */}
                <polygon points="442,248 614,248 622,402 434,402" fill="url(#f3q-coach-body)" />
                <polygon
                  points="434,248 442,248 434,402 426,396"
                  className="fill-steel"
                  opacity="0.6"
                />
                <polygon points="442,248 614,248 602,228 454,228" className="fill-steel" />
                <rect x="438" y="330" width="180" height="8" className="fill-cream" />
                {coachCode && form.type === "coach_position" ? (
                  <g>
                    <rect
                      x="488"
                      y="196"
                      width="80"
                      height="22"
                      rx="4"
                      strokeWidth="1.5"
                      className="fill-led-bg stroke-led"
                    />
                    <text
                      x="528"
                      y="212"
                      textAnchor="middle"
                      className="fill-led font-mono text-[13px] font-semibold"
                    >
                      {idx + 2}·{coachCode}
                    </text>
                  </g>
                ) : null}
              </g>
            );
          })}

          {/* Foreground 2.5D WAP-style Electric Locomotive */}
          <g>
            {/* Track shadow under bogies */}
            <polygon
              points="418,434 624,434 656,374 522,374"
              className="fill-background"
              opacity="0.65"
            />

            {/* Volumetric twin headlight beam sweeping down the rails */}
            <polygon points="478,365 360,504 615,504 562,365" fill="url(#f3q-beam-down)" />

            {/* Left flank (platform side receding in 3/4 depth) */}
            <polygon
              points="598,256 648,242 648,376 598,408"
              className="fill-loco"
              opacity="0.82"
            />
            <polygon
              points="598,342 648,318 648,329 598,354"
              className="fill-cream"
              opacity="0.9"
            />
            {/* Side cab window + ventilation louvres */}
            <polygon
              points="604,274 622,268 622,296 604,304"
              className="fill-lamp"
              opacity="0.65"
            />
            <polygon
              points="628,274 644,268 644,296 628,303"
              className="fill-background"
              opacity="0.6"
            />

            {/* Roof bevel & raised diamond pantograph */}
            <polygon points="444,242 598,242 648,242 612,226 474,226" className="fill-steel" />
            <path
              d="M510,226 L538,196 L516,174 M562,226 L538,196 L558,174 M500,174 H574"
              fill="none"
              strokeWidth="2.5"
              strokeLinecap="round"
              className="stroke-rail"
            />

            {/* Front nose prism */}
            <path
              d="M444,242 H598 L606,334 L598,408 H436 L428,334 Z"
              fill="url(#f3q-loco-body)"
              strokeWidth="1.5"
              className="stroke-board-ink"
            />
            {/* Cream nose chevron band */}
            <polygon
              points="429,334 520,348 606,334 605,348 520,362 430,348"
              className="fill-cream"
            />

            {/* Twin angled cab windshields */}
            <polygon
              points="452,264 514,264 514,304 446,304"
              rx="4"
              className="fill-background"
              opacity="0.88"
            />
            <polygon
              points="526,264 588,264 594,304 526,304"
              rx="4"
              className="fill-background"
              opacity="0.88"
            />
            {/* Subtle warm cab desk glow */}
            <rect
              x="456"
              y="290"
              width="46"
              height="8"
              rx="2"
              className="fill-lamp"
              opacity="0.45"
            />
            <rect
              x="534"
              y="290"
              width="46"
              height="8"
              rx="2"
              className="fill-lamp"
              opacity="0.45"
            />

            {/* Upper marker light & twin LED headlights */}
            <rect
              x="502"
              y="246"
              width="36"
              height="10"
              rx="3"
              className="fill-led-bg stroke-steel"
            />
            <text
              x="520"
              y="254"
              textAnchor="middle"
              className="fill-led font-mono text-[8px] font-semibold"
            >
              {form.trainNumber || "22631"}
            </text>
            <circle cx="482" cy="364" r="7" className="fill-lamp" />
            <circle cx="558" cy="364" r="7" className="fill-lamp" />
            <circle cx="482" cy="364" r="3.5" className="fill-cream" />
            <circle cx="558" cy="364" r="3.5" className="fill-cream" />

            {/* Front numberplate, buffers & cowcatcher */}
            <rect
              x="488"
              y="380"
              width="64"
              height="16"
              rx="2"
              className="fill-board-ink stroke-cream"
            />
            <text
              x="520"
              y="392"
              textAnchor="middle"
              className="fill-cream font-mono text-[10px] font-semibold"
            >
              RK 26001
            </text>
            <circle cx="446" cy="400" r="6" className="fill-steel stroke-board-ink" />
            <circle cx="592" cy="400" r="6" className="fill-steel stroke-board-ink" />
            <polygon points="434,408 600,408 594,428 440,428" className="fill-platform-edge" />
            {[456, 480, 504, 528, 552, 576].map((cx) => (
              <line
                key={cx}
                x1={cx}
                y1="410"
                x2={cx - 2}
                y2="426"
                strokeWidth="2.5"
                className="stroke-primary"
                opacity="0.7"
              />
            ))}

            {/* Visible bogie wheels touching the left & right rails */}
            <ellipse
              cx="448"
              cy="432"
              rx="10"
              ry="6"
              className="fill-ballast stroke-steel"
              strokeWidth="2"
            />
            <ellipse
              cx="586"
              cy="432"
              rx="10"
              ry="6"
              className="fill-ballast stroke-steel"
              strokeWidth="2"
            />

            {form.type === "coach_position" && coaches[0] ? (
              <g>
                <rect
                  x="470"
                  y="138"
                  width="100"
                  height="24"
                  rx="4"
                  strokeWidth="1.5"
                  className="fill-led-bg stroke-led"
                />
                <text
                  x="520"
                  y="155"
                  textAnchor="middle"
                  className="fill-led font-mono text-[13px] font-semibold"
                >
                  1·{coaches[0]}
                </text>
              </g>
            ) : null}
          </g>
        </g>
      ) : null}
    </svg>
  );
}
