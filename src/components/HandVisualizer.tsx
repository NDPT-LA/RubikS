import React from 'react';
import { GRIP_LABEL_VI } from '../data/fingertricks';
import type { ActiveFingerSpec, FingerId, MoveExecutionStep, WristGrip } from '../data/fingertricks';

interface HandVisualizerProps {
  step: MoveExecutionStep | null;
  idleLabel?: string;
}

interface FingerGeom {
  id: Exclude<FingerId, 'wrist'>;
  shortVi: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rot?: number;
}

// Left Hand geometry (viewBox 0 0 180 185): Pinky (far left) -> Thumb (inner right toward cube)
const LEFT_FINGERS: FingerGeom[] = [
  { id: 'pinky', shortVi: 'Út', x: 18, y: 52, w: 20, h: 66, rot: -8 },
  { id: 'ring', shortVi: 'Áp út', x: 43, y: 30, w: 22, h: 84, rot: -3 },
  { id: 'middle', shortVi: 'Giữa', x: 70, y: 18, w: 23, h: 94, rot: 0 },
  { id: 'index', shortVi: 'Trỏ', x: 98, y: 28, w: 23, h: 84, rot: 4 },
  { id: 'thumb', shortVi: 'Cái', x: 132, y: 84, w: 24, h: 60, rot: 34 },
];

// Right Hand geometry (clean horizontal mirror: Thumb inner left -> Pinky far right)
const RIGHT_FINGERS: FingerGeom[] = [
  { id: 'thumb', shortVi: 'Cái', x: 24, y: 84, w: 24, h: 60, rot: -34 },
  { id: 'index', shortVi: 'Trỏ', x: 59, y: 28, w: 23, h: 84, rot: -4 },
  { id: 'middle', shortVi: 'Giữa', x: 87, y: 18, w: 23, h: 94, rot: 0 },
  { id: 'ring', shortVi: 'Áp út', x: 115, y: 30, w: 22, h: 84, rot: 3 },
  { id: 'pinky', shortVi: 'Út', x: 142, y: 52, w: 20, h: 66, rot: 8 },
];

const MOTION_ARROW: Record<MoveExecutionStep['motion'], string> = {
  'flick-left': '← Kéo sang trái',
  'flick-right': '→ Kéo sang phải',
  push: '↗ Đẩy ngón (Push)',
  pull: '↙ Kéo góc (Pinch/Pull)',
  'double-flick': '⚡ Búng kép 2 ngón (1→2)',
  'wrist-up': '↑ Cổ tay xoay lên',
  'wrist-down': '↓ Cổ tay kéo xuống',
  'wrist-180': '↕ Cổ tay xoay 180°',
  rotate: '↻ Xoay cả khối',
};

function getGripBadgeClass(grip: WristGrip, isRegrip: boolean): string {
  if (isRegrip) return 'bg-amber-500/20 border-amber-400/60 text-amber-200';
  if (grip === 'home') return 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300';
  if (grip === 'thumb-top') return 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200';
  return 'bg-indigo-500/15 border-indigo-500/40 text-indigo-200';
}

interface SingleHandSVGProps {
  side: 'L' | 'R';
  grip: WristGrip;
  activeList: ActiveFingerSpec[];
  motion?: MoveExecutionStep['motion'];
  isRegrip: boolean;
}

const SingleHandSVG: React.FC<SingleHandSVGProps> = ({
  side,
  grip,
  activeList,
  motion,
  isRegrip,
}) => {
  const fingers = side === 'L' ? LEFT_FINGERS : RIGHT_FINGERS;
  const wristActive = activeList.some((a) => a.finger === 'wrist');
  const accent = isRegrip ? '#fbbf24' : side === 'R' ? '#22d3ee' : '#c084fc';
  const accentSoft = isRegrip
    ? 'rgba(251, 191, 36, 0.28)'
    : side === 'R'
    ? 'rgba(34, 211, 238, 0.28)'
    : 'rgba(192, 132, 252, 0.30)';
  const restPalmFill = side === 'R' ? '#17253d' : '#211c3a';
  const restFingerFill = side === 'R' ? '#1c2d4a' : '#282147';
  const restStroke = side === 'R' ? '#47658f' : '#614e94';
  const restTipFill = side === 'R' ? 'rgba(56, 189, 248, 0.55)' : 'rgba(167, 139, 250, 0.55)';
  const handHasActivity = activeList.length > 0;

  const palmX = side === 'L' ? 28 : 42;

  return (
    <div
      className={`flex flex-col items-center gap-1.5 rounded-xl px-2 py-2 border transition-colors ${
        handHasActivity
          ? side === 'R'
            ? 'bg-cyan-500/[0.06] border-cyan-500/35'
            : 'bg-violet-500/[0.06] border-violet-500/35'
          : 'bg-slate-900/40 border-slate-800/70'
      }`}
    >
      <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
        <span
          className="w-2 h-2 rounded-full"
          style={{ backgroundColor: handHasActivity ? accent : restStroke }}
        />
        <span>{side === 'L' ? 'Tay Trái (L)' : 'Tay Phải (R)'}</span>
      </div>

      <svg
        viewBox="0 0 180 192"
        className="w-full max-w-[152px] aspect-[180/192] overflow-visible select-none"
        aria-label={side === 'L' ? 'Sơ đồ bàn tay trái' : 'Sơ đồ bàn tay phải'}
      >
        <defs>
          <filter id={`glow-${side}`} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Palm & Wrist Base */}
        <rect
          x={palmX}
          y={94}
          width={110}
          height={74}
          rx={24}
          fill={wristActive ? accentSoft : restPalmFill}
          stroke={wristActive ? accent : restStroke}
          strokeWidth={wristActive ? 2.6 : 1.7}
          filter={wristActive ? `url(#glow-${side})` : undefined}
        />

        {/* Wrist cuff indicator */}
        <rect
          x={palmX + 18}
          y={162}
          width={74}
          height={20}
          rx={8}
          fill={wristActive ? accent : '#1e293b'}
          fillOpacity={wristActive ? 0.35 : 0.92}
          stroke={wristActive ? accent : restStroke}
          strokeWidth={1.4}
        />
        <text
          x={palmX + 55}
          y={175}
          textAnchor="middle"
          fill={wristActive ? '#f8fafc' : '#cbd5e1'}
          fontSize="9"
          fontWeight="800"
        >
          {wristActive
            ? motion === 'wrist-up'
              ? '↑ XOAY LÊN'
              : motion === 'wrist-down'
              ? '↓ KÉO XUỐNG'
              : motion === 'wrist-180'
              ? '↕ XOAY 180°'
              : '↻ XOAY KHỐI'
            : 'CỔ TAY'}
        </text>

        {/* 5 Individual Fingers */}
        {fingers.map((f) => {
          const hit = activeList.find((a) => a.finger === f.id);
          const isOn = Boolean(hit);
          const cx = f.x + f.w / 2;
          const cy = f.y + f.h / 2;
          const tipY = f.y + 12;

          return (
            <g
              key={f.id}
              transform={f.rot ? `rotate(${f.rot} ${cx} ${cy})` : undefined}
            >
              {/* Outer pulse halo for active finger */}
              {isOn && (
                <rect
                  x={f.x - 3}
                  y={f.y - 3}
                  width={f.w + 6}
                  height={f.h + 6}
                  rx={f.w / 2 + 3}
                  fill="none"
                  stroke={accent}
                  strokeWidth={2}
                  strokeOpacity={0.55}
                  filter={`url(#glow-${side})`}
                />
              )}

              {/* Finger body */}
              <rect
                x={f.x}
                y={f.y}
                width={f.w}
                height={f.h}
                rx={f.w / 2}
                fill={isOn ? accentSoft : restFingerFill}
                stroke={isOn ? accent : restStroke}
                strokeWidth={isOn ? 2.6 : 1.6}
              />

              {/* Fingertip contact pad */}
              <circle
                cx={cx}
                cy={tipY}
                r={isOn ? 6.8 : 4.8}
                fill={isOn ? accent : restTipFill}
              />

              {/* Order badge (1 / 2) on double-flick fingers */}
              {isOn && hit?.order && (
                <text
                  x={cx}
                  y={tipY + 3.2}
                  textAnchor="middle"
                  fill="#090d16"
                  fontSize="9"
                  fontWeight="900"
                >
                  {hit.order}
                </text>
              )}

              {/* Finger label */}
              <text
                x={cx}
                y={f.y + f.h - 11}
                textAnchor="middle"
                fill={isOn ? '#ffffff' : '#cbd5e1'}
                fontSize={f.id === 'ring' ? '7.2' : '8'}
                fontWeight={isOn ? '800' : '700'}
              >
                {f.shortVi}
              </text>
            </g>
          );
        })}

        {/* Palm center grip glyph */}
        <text
          x={palmX + 55}
          y={136}
          textAnchor="middle"
          fill={wristActive ? '#f8fafc' : '#94a3b8'}
          fontSize="11"
          fontWeight="800"
        >
          {side === 'L' ? 'L' : 'R'}
        </text>
      </svg>

      {/* Wrist Grip Status Pill */}
      <span
        className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold ${getGripBadgeClass(
          grip,
          isRegrip && activeList.length > 0
        )}`}
      >
        {GRIP_LABEL_VI[grip]}
      </span>
    </div>
  );
};

export const HandVisualizer: React.FC<HandVisualizerProps> = ({
  step,
  idleLabel = 'Bấm Play hoặc chạm vào 1 nước xoay để xem ngón tay hoạt động!',
}) => {
  const leftActive = step ? step.activeFingers.filter((f) => f.hand === 'L') : [];
  const rightActive = step ? step.activeFingers.filter((f) => f.hand === 'R') : [];
  const leftGrip: WristGrip = step ? step.leftGripAfter : 'home';
  const rightGrip: WristGrip = step ? step.rightGripAfter : 'home';

  return (
    <div className="bg-[#0b0f19] border border-slate-800/90 rounded-2xl p-3.5 space-y-3">
      {/* Top Active Move Readout Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#111827] border border-slate-800 rounded-xl px-3.5 py-2">
        {step ? (
          <>
            <div className="flex items-center gap-2.5">
              <span
                className={`min-w-[38px] text-center px-2.5 py-1 rounded-lg font-mono text-base font-black ${
                  step.isRegrip
                    ? 'bg-amber-500/20 text-amber-200 border border-amber-400/50'
                    : step.hand === 'L'
                    ? 'bg-violet-500/20 text-violet-200 border border-violet-400/50'
                    : 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                }`}
              >
                {step.move}
              </span>
              <div>
                <div className="text-xs font-extrabold text-white flex flex-wrap items-center gap-1.5">
                  <span>{step.techniqueName}</span>
                  {(step.isSimultaneousWithNext || step.isSimultaneousWithPrev) && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px] font-bold">
                      ⚡ Xoay kép đồng thời
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-400">{MOTION_ARROW[step.motion]}</div>
              </div>
            </div>
            <div className="flex flex-wrap gap-1">
              {step.activeFingers.map((af, idx) => (
                <span
                  key={idx}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    af.hand === 'L'
                      ? 'bg-violet-500/15 border-violet-400/40 text-violet-200'
                      : 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                  }`}
                >
                  {af.label}
                </span>
              ))}
            </div>
          </>
        ) : (
          <div className="text-xs text-slate-400 flex items-center gap-2 py-1">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span>{idleLabel}</span>
          </div>
        )}
      </div>

      {/* Dual-Hand 10-Finger SVG Stage */}
      <div className="grid grid-cols-2 gap-2 items-center justify-items-center py-1">
        <SingleHandSVG
          side="L"
          grip={leftGrip}
          activeList={leftActive}
          motion={step?.motion}
          isRegrip={Boolean(step?.isRegrip)}
        />
        <SingleHandSVG
          side="R"
          grip={rightGrip}
          activeList={rightActive}
          motion={step?.motion}
          isRegrip={Boolean(step?.isRegrip)}
        />
      </div>

      {/* Detailed Finger Instruction for Current Move */}
      {step && (
        <div
          className={`text-xs rounded-xl px-3 py-2 border leading-relaxed ${
            step.isRegrip
              ? 'bg-amber-500/10 border-amber-500/35 text-amber-100'
              : 'bg-slate-900/70 border-slate-800 text-slate-300'
          }`}
        >
          {step.detailVi}
        </div>
      )}
    </div>
  );
};
