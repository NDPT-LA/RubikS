import React, { useMemo } from 'react';
import { CubeState } from '../cube/cubeState';
import { COLORS } from '../cube/types';
import type { ColorCode, FaceName } from '../cube/types';

interface LLDiagramProps {
  /** Setup algorithm applied from a solved cube (or pass stickers directly!) */
  setup?: string;
  stickers?: ColorCode[];
  mode: 'oll' | 'pll' | 'zbll' | 'coll';
  size?: number;
  className?: string;
}

// Compute PLL permutation arrows between U-layer pieces by inspecting where each corner/edge wants to go!
function computePLLArrows(cube: CubeState): Array<{ from: [number, number]; to: [number, number]; isCorner: boolean }> {
  // Align U layer best to minimize moves or use current centers (standard PLL setup has centers aligned)
  const s = cube.stickers;
  // Find best U-alignment (0..3) that fixes the most pieces (usually 0)
  const bestCube = cube.clone();
  let bestMatches = -1;
  let bestAligned = cube.clone();
  for (let k = 0; k < 4; k++) {
    const cs = bestCube.stickers;
    const f = cs[22], r = cs[13], b = cs[49], l = cs[40];
    let matches = 0;
    if (cs[19] === f) matches++;
    if (cs[10] === r) matches++;
    if (cs[46] === b) matches++;
    if (cs[37] === l) matches++;
    if (cs[20] === f && cs[9] === r) matches++;
    if (cs[18] === f && cs[38] === l) matches++;
    if (cs[47] === b && cs[36] === l) matches++;
    if (cs[45] === b && cs[11] === r) matches++;
    if (matches > bestMatches) {
      bestMatches = matches;
      bestAligned = bestCube.clone();
    }
    bestCube.applyMove('U', 1);
  }

  // Wait: draw arrows on the ORIGINAL cube's sticker positions relative to bestAligned's color mapping!
  const cs = bestAligned.stickers;
  const f = cs[22], r = cs[13], b = cs[49], l = cs[40];
  // Grid coordinates for U cells (col 0..2, row 0..2) in SVG 100x100 space:
  // Top grid spans x=[18..82], y=[18..82], cell size ~21.33, centers at 28.6, 50, 71.3
  const cellCenter = (row: number, col: number): [number, number] => [
    28.6 + col * 21.4,
    28.6 + row * 21.4,
  ];

  // Edges: UB(0,1)=B1(46), UR(1,2)=R1(10), UF(2,1)=F1(19), UL(1,0)=L1(37)
  const edgePos: Array<{ coord: [number, number]; curColor: ColorCode; targetColor: ColorCode }> = [
    { coord: cellCenter(0, 1), curColor: s[46], targetColor: b },
    { coord: cellCenter(1, 2), curColor: s[10], targetColor: r },
    { coord: cellCenter(2, 1), curColor: s[19], targetColor: f },
    { coord: cellCenter(1, 0), curColor: s[37], targetColor: l },
  ];

  // Compute cyclic shift between `cube` and `bestAligned` so targets match the un-AUF'd orientation
  // Actually simpler: map each color to the face where that color belongs in `bestAligned` relative to `cube`!
  // Let's compare `s` directly to the solved U-layer rotated by `shift` that maximizes fixed pieces on `s`!
  const sideRing: ColorCode[] = [f, r, b, l];
  let bestShift = 0;
  let maxFixed = -1;
  for (let shift = 0; shift < 4; shift++) {
    const tf = sideRing[shift];
    const tr = sideRing[(shift + 1) % 4];
    const tb = sideRing[(shift + 2) % 4];
    const tl = sideRing[(shift + 3) % 4];
    let fixed = 0;
    if (s[19] === tf) fixed++;
    if (s[10] === tr) fixed++;
    if (s[46] === tb) fixed++;
    if (s[37] === tl) fixed++;
    if (s[20] === tf && s[9] === tr) fixed += 2;
    if (s[18] === tf && s[38] === tl) fixed += 2;
    if (s[47] === tb && s[36] === tl) fixed += 2;
    if (s[45] === tb && s[11] === tr) fixed += 2;
    if (fixed > maxFixed) {
      maxFixed = fixed;
      bestShift = shift;
    }
  }

  const tf = sideRing[bestShift];
  const tr = sideRing[(bestShift + 1) % 4];
  const tb = sideRing[(bestShift + 2) % 4];
  const tl = sideRing[(bestShift + 3) % 4];

  const arrows: Array<{ from: [number, number]; to: [number, number]; isCorner: boolean }> = [];

  const edgeTargetCoord = new Map<ColorCode, [number, number]>([
    [tb, cellCenter(0, 1)],
    [tr, cellCenter(1, 2)],
    [tf, cellCenter(2, 1)],
    [tl, cellCenter(1, 0)],
  ]);

  for (const e of edgePos) {
    const dest = edgeTargetCoord.get(e.curColor);
    if (dest && (dest[0] !== e.coord[0] || dest[1] !== e.coord[1])) {
      arrows.push({ from: e.coord, to: dest, isCorner: false });
    }
  }

  // Corners: ULB(0,0), UBR(0,2), URF(2,2), UFL(2,0)
  const cornerKey = (c1: ColorCode, c2: ColorCode) => [c1, c2].sort().join('');
  const cornerSlots: Array<{ coord: [number, number]; curKey: string; goalKey: string }> = [
    { coord: cellCenter(0, 0), curKey: cornerKey(s[36], s[47]), goalKey: cornerKey(tl, tb) },
    { coord: cellCenter(0, 2), curKey: cornerKey(s[45], s[11]), goalKey: cornerKey(tb, tr) },
    { coord: cellCenter(2, 2), curKey: cornerKey(s[9], s[20]), goalKey: cornerKey(tr, tf) },
    { coord: cellCenter(2, 0), curKey: cornerKey(s[18], s[38]), goalKey: cornerKey(tf, tl) },
  ];
  const cornerGoalMap = new Map(cornerSlots.map((c) => [c.goalKey, c.coord]));
  for (const c of cornerSlots) {
    const dest = cornerGoalMap.get(c.curKey);
    if (dest && (dest[0] !== c.coord[0] || dest[1] !== c.coord[1])) {
      arrows.push({ from: c.coord, to: dest, isCorner: true });
    }
  }

  return arrows;
}

export const LLDiagramSVG: React.FC<LLDiagramProps> = ({
  setup,
  stickers,
  mode,
  size = 96,
  className = '',
}) => {
  const cube = useMemo(() => {
    if (stickers) return new CubeState(stickers);
    return CubeState.solvedCFOP().applyAlg(setup || '');
  }, [setup, stickers]);

  const s = cube.stickers;
  const uColor = s[4];
  const arrows = useMemo(() => (mode === 'pll' ? computePLLArrows(cube) : []), [cube, mode]);

  const fillOf = (col: ColorCode, isTop: boolean): string => {
    if (mode === 'oll') {
      return col === uColor ? COLORS[uColor].hex : isTop ? '#242c3b' : '#181e2a';
    }
    return COLORS[col]?.hex ?? '#334155';
  };

  // U face grid: 3x3 starting at (18, 18), cell=20, gap=2 => total 64x64 (18..82)
  const cell = 19.5;
  const gap = 2.5;
  const start = 18;

  // Side stickers mapped to top-down view:
  // Top bar (B face): B2=47 (left), B1=46 (mid), B0=45 (right)
  // Bottom bar (F face): F0=18 (left), F1=19 (mid), F2=20 (right)
  // Left bar (L face): L0=36 (top), L1=37 (mid), L2=38 (bottom)
  // Right bar (R face): R2=11 (top), R1=10 (mid), R0=9 (bottom)
  const topBar = [47, 46, 45];
  const bottomBar = [18, 19, 20];
  const leftBar = [36, 37, 38];
  const rightBar = [11, 10, 9];

  const barThick = 7.5;
  const barOffset = 4;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={`shrink-0 ${className}`}
      aria-label={`${mode.toUpperCase()} diagram`}
    >
      <defs>
        <marker id="arrow-c" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.5" markerHeight="4.5" orient="auto-start-reverse">
          <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#0f172a" />
        </marker>
        <marker id="arrow-e" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.5" markerHeight="4.5" orient="auto-start-reverse">
          <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#0369a1" />
        </marker>
      </defs>

      {/* Dark rounded cube backing */}
      <rect x="14" y="14" width="72" height="72" rx="7" fill="#0b0f17" stroke="#1e293b" strokeWidth="1.5" />

      {/* 3x3 U face */}
      {[0, 1, 2].map((r) =>
        [0, 1, 2].map((c) => {
          const idx = r * 3 + c;
          return (
            <rect
              key={idx}
              x={start + c * (cell + gap)}
              y={start + r * (cell + gap)}
              width={cell}
              height={cell}
              rx="3"
              fill={fillOf(s[idx], true)}
            />
          );
        })
      )}

      {/* Side bars */}
      {[0, 1, 2].map((i) => {
        const pos = start + i * (cell + gap);
        return (
          <React.Fragment key={i}>
            {/* Top (B) */}
            <rect
              x={pos}
              y={start - barOffset - barThick}
              width={cell}
              height={barThick}
              rx="2"
              fill={fillOf(s[topBar[i]], false)}
            />
            {/* Bottom (F) */}
            <rect
              x={pos}
              y={start + 3 * cell + 2 * gap + barOffset}
              width={cell}
              height={barThick}
              rx="2"
              fill={fillOf(s[bottomBar[i]], false)}
            />
            {/* Left (L) */}
            <rect
              x={start - barOffset - barThick}
              y={pos}
              width={barThick}
              height={cell}
              rx="2"
              fill={fillOf(s[leftBar[i]], false)}
            />
            {/* Right (R) */}
            <rect
              x={start + 3 * cell + 2 * gap + barOffset}
              y={pos}
              width={barThick}
              height={cell}
              rx="2"
              fill={fillOf(s[rightBar[i]], false)}
            />
          </React.Fragment>
        );
      })}

      {/* PLL permutation arrows */}
      {arrows.map((a, idx) => {
        // Shorten line slightly so arrowhead lands cleanly inside target cell
        const dx = a.to[0] - a.from[0];
        const dy = a.to[1] - a.from[1];
        const len = Math.hypot(dx, dy) || 1;
        const pad = 4.2;
        const x1 = a.from[0] + (dx / len) * pad;
        const y1 = a.from[1] + (dy / len) * pad;
        const x2 = a.to[0] - (dx / len) * (pad + 1.5);
        const y2 = a.to[1] - (dy / len) * (pad + 1.5);
        return (
          <line
            key={idx}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={a.isCorner ? '#0f172a' : '#0369a1'}
            strokeWidth={a.isCorner ? '2.8' : '2.3'}
            strokeLinecap="round"
            markerEnd={a.isCorner ? 'url(#arrow-c)' : 'url(#arrow-e)'}
          />
        );
      })}
    </svg>
  );
};

interface F2LDiagramProps {
  setup?: string;
  stickers?: ColorCode[];
  size?: number;
  highlightEO?: boolean;
  className?: string;
}

/**
 * Clean Isometric 3-face (U, F, R) SVG diagram for F2L / ZBLS / WV / VHLS cases!
 */
export const F2LDiagramSVG: React.FC<F2LDiagramProps> = ({
  setup,
  stickers,
  size = 96,
  highlightEO = false,
  className = '',
}) => {
  const cube = useMemo(() => {
    if (stickers) return new CubeState(stickers);
    return CubeState.solvedCFOP().applyAlg(setup || '');
  }, [setup, stickers]);

  const s = cube.stickers;
  const uCenter = s[4];

  // Isometric projection of 3x3x3 cube looking at U, F (left-front), R (right-front)
  const cx = 50;
  const cy = 50;
  const vx = 13.5; // horizontal step per unit
  const vy = 7.6;  // vertical iso step per unit
  const vz = 14.5; // vertical height step per unit

  // Project point (x in [0..3] left-to-right along F, y in [0..3] front-to-back along R, z in [0..3] bottom-to-top)
  // Wait: let's put Front-Right corner (F2/R0/U8) right at the front center ridge!
  // F face goes left-upwards from center ridge: x in [0..3] (0=left, 3=front-center ridge)
  // R face goes right-upwards from center ridge: y in [0..3] (0=front-center ridge, 3=right-back)
  const proj = (fCol: number, rCol: number, h: number): [number, number] => {
    // Center ridge at (fCol=3, rCol=0)
    const dx = (fCol - 3) * vx + rCol * vx;
    const dy = -(fCol - 3) * vy - rCol * vy - (h - 1.5) * vz;
    return [cx + dx, cy + dy];
  };

  const poly = (pts: [number, number][]) => pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');

  const quads: Array<{ pts: string; color: string; key: string; dim?: boolean }> = [];

  // U face (h = 3): row r in 0..2 (0=back, 2=front), col c in 0..2 (0=left, 2=right)
  // In proj coords: fCol = c (0..3), rCol = 2 - r (0=front -> rCol=0..1, back -> rCol=2..3)
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = r * 3 + c;
      const rc = 2 - r;
      const col = s[idx];
      const p1 = proj(c + 0.08, rc + 0.08, 3);
      const p2 = proj(c + 0.92, rc + 0.08, 3);
      const p3 = proj(c + 0.92, rc + 0.92, 3);
      const p4 = proj(c + 0.08, rc + 0.92, 3);
      // In ZBLS highlightEO mode, brighten yellow edges on U
      const isUEdge = idx === 1 || idx === 3 || idx === 5 || idx === 7;
      const fill =
        highlightEO && isUEdge && col !== uCenter
          ? '#334155'
          : COLORS[col]?.hex ?? '#334155';
      quads.push({ pts: poly([p1, p2, p3, p4]), color: fill, key: `U${idx}` });
    }
  }

  // F face (rCol = 0): row r in 0..2 (0=top -> h=2..3, 2=bottom -> h=0..1), col c in 0..2
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = 18 + r * 3 + c;
      const h = 2 - r;
      const p1 = proj(c + 0.08, 0, h + 0.08);
      const p2 = proj(c + 0.92, 0, h + 0.08);
      const p3 = proj(c + 0.92, 0, h + 0.92);
      const p4 = proj(c + 0.08, 0, h + 0.92);
      quads.push({ pts: poly([p1, p2, p3, p4]), color: COLORS[s[idx]]?.hex ?? '#334155', key: `F${idx}` });
    }
  }

  // R face (fCol = 3): row r in 0..2 (h=2-r), col c in 0..2 (0=front -> rCol=0..1, 2=back -> rCol=2..3)
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = 9 + r * 3 + c;
      const h = 2 - r;
      const p1 = proj(3, c + 0.08, h + 0.08);
      const p2 = proj(3, c + 0.92, h + 0.08);
      const p3 = proj(3, c + 0.92, h + 0.92);
      const p4 = proj(3, c + 0.08, h + 0.92);
      quads.push({ pts: poly([p1, p2, p3, p4]), color: COLORS[s[idx]]?.hex ?? '#334155', key: `R${idx}` });
    }
  }

  // Cube silhouette outline polygon
  const outline = poly([
    proj(0, 3, 3),
    proj(3, 3, 3),
    proj(3, 3, 0),
    proj(3, 0, 0),
    proj(0, 0, 0),
    proj(0, 0, 3),
  ]);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={`shrink-0 ${className}`}
      aria-label="F2L isometric diagram"
    >
      <polygon points={outline} fill="#0b0f17" stroke="#1e293b" strokeWidth="2.5" strokeLinejoin="round" />
      {quads.map((q) => (
        <polygon key={q.key} points={q.pts} fill={q.color} stroke="#0b0f17" strokeWidth="0.9" strokeLinejoin="round" />
      ))}
    </svg>
  );
};

interface CubeNet2DProps {
  stickers: ColorCode[];
  onStickerClick?: (index: number) => void;
  activeFace?: FaceName | null;
  suspectIndices?: number[];
  compact?: boolean;
}

const NET_LAYOUT: Array<{ face: FaceName; fi: number; gridCol: number; gridRow: number; label: string }> = [
  { face: 'U', fi: 0, gridCol: 1, gridRow: 0, label: 'U' },
  { face: 'L', fi: 4, gridCol: 0, gridRow: 1, label: 'L' },
  { face: 'F', fi: 2, gridCol: 1, gridRow: 1, label: 'F' },
  { face: 'R', fi: 1, gridCol: 2, gridRow: 1, label: 'R' },
  { face: 'B', fi: 5, gridCol: 3, gridRow: 1, label: 'B' },
  { face: 'D', fi: 3, gridCol: 1, gridRow: 2, label: 'D' },
];

export const CubeNet2D: React.FC<CubeNet2DProps> = ({
  stickers,
  onStickerClick,
  activeFace = null,
  suspectIndices,
  compact = false,
}) => {
  const cellSize = compact ? 'w-5 h-5' : 'w-7 h-7 sm:w-8 sm:h-8';
  const suspectSet = suspectIndices && suspectIndices.length > 0 ? new Set(suspectIndices) : null;
  return (
    <div className="inline-grid grid-cols-4 grid-rows-3 gap-1.5 select-none">
      {NET_LAYOUT.map(({ face, fi, gridCol, gridRow, label }) => {
        const isActive = activeFace === face;
        return (
          <div
            key={face}
            style={{ gridColumnStart: gridCol + 1, gridRowStart: gridRow + 1 }}
            className={`p-1 rounded-lg bg-[#0d111a] border transition-colors ${
              isActive ? 'border-cyan-400 ring-1 ring-cyan-400/50' : 'border-slate-800'
            }`}
          >
            <div className="grid grid-cols-3 gap-0.5">
              {Array.from({ length: 9 }, (_, i) => {
                const idx = fi * 9 + i;
                const col = stickers[idx];
                const isCenter = i === 4;
                const isSuspect = Boolean(suspectSet?.has(idx));
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={!onStickerClick}
                    onClick={() => onStickerClick?.(idx)}
                    title={
                      isSuspect
                        ? `${face}${i + 1} (${COLORS[col]?.nameVi ?? col}) — Nghi ngờ lệch màu, chạm để sửa!`
                        : `${face}${i + 1} (${COLORS[col]?.nameVi ?? col})`
                    }
                    style={{ backgroundColor: COLORS[col]?.hex ?? '#334155' }}
                    className={`${cellSize} rounded-[4px] flex items-center justify-center text-[10px] font-bold transition-transform ${
                      onStickerClick ? 'hover:scale-105 cursor-pointer active:scale-95' : 'cursor-default'
                    } ${COLORS[col]?.textClass ?? 'text-white'} ${
                      isSuspect ? 'ring-2 ring-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.9)] animate-pulse' : ''
                    }`}
                  >
                    {isCenter ? label : isSuspect ? '?' : ''}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};
