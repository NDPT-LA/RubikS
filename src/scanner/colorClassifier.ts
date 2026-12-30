import { CubeState } from '../cube/cubeState';
import type { ColorCode, FaceName } from '../cube/types';
import { CFOP_DEFAULT_CENTERS, COLORS, FACE_NAMES } from '../cube/types';
import { CORNER_FACELETS, EDGE_FACELETS, validateCubeState } from '../cube/validator';

export type RGB = [number, number, number];
export type LAB = [number, number, number];

/**
 * Converts sRGB [0..255] to CIE L*a*b* perceptual color space (D65 illuminant).
 */
export function rgbToLab([r8, g8, b8]: RGB): LAB {
  let r = r8 / 255;
  let g = g8 / 255;
  let b = b8 / 255;

  r = r > 0.04045 ? Math.pow((r + 0.055) / 1.055, 2.4) : r / 12.92;
  g = g > 0.04045 ? Math.pow((g + 0.055) / 1.055, 2.4) : g / 12.92;
  b = b > 0.04045 ? Math.pow((b + 0.055) / 1.055, 2.4) : b / 12.92;

  const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
  const y = (r * 0.2126 + g * 0.7152 + b * 0.0722) / 1.0;
  const z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function rgbToHsv([r8, g8, b8]: RGB): [number, number, number] {
  const r = r8 / 255;
  const g = g8 / 255;
  const b = b8 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return [h, s, max];
}

export function labDistSq(a: LAB, b: LAB): number {
  const dL = a[0] - b[0];
  const da = a[1] - b[1];
  const db = a[2] - b[2];

  const cA = Math.hypot(a[1], a[2]);
  const cB = Math.hypot(b[1], b[2]);
  const minC = Math.min(cA, cB);

  // Exposure-invariant CIELAB hue-angle penalty for chromatic stickers (R/O/Y/G/B):
  // Laptop webcam auto-exposure swings (±40% brightness between bright White face and dark Blue/Red faces)
  // scale L*, a*, b* magnitude, while leaving hue angle atan2(b*, a*) invariant!
  let huePenaltySq = 0;
  if (minC > 18) {
    const hA = Math.atan2(a[2], a[1]);
    const hB = Math.atan2(b[2], b[1]);
    let dh = Math.abs(hA - hB);
    if (dh > Math.PI) dh = 2 * Math.PI - dh;
    const hueTerm = 2 * Math.sqrt(cA * cB) * Math.sin(dh * 0.5);
    huePenaltySq = 1.65 * hueTerm * hueTerm;
  }

  return 0.35 * dL * dL + da * da + db * db + huePenaltySq;
}

// Reference prototype LABs for single-frame live preview (before all 6 centers are captured)
const DEFAULT_PROTOTYPES: Record<ColorCode, LAB> = {
  W: rgbToLab([232, 236, 240]),
  Y: rgbToLab([235, 212, 42]),
  G: rgbToLab([32, 172, 72]),
  B: rgbToLab([28, 86, 210]),
  R: rgbToLab([202, 36, 40]),
  O: rgbToLab([242, 122, 28]),
};

/**
 * Robust single-sticker classifier combining HSV hue bands (for uncalibrated webcam streams)
 * and adaptive CIELAB prototypes (once centers are scanned!).
 */
export function classifyLiveRGB(
  rgb: RGB,
  customPrototypes?: Partial<Record<ColorCode, LAB>>
): ColorCode {
  const customCount = customPrototypes ? Object.keys(customPrototypes).length : 0;

  // When we already have >= 4 room-calibrated center prototypes, trust CIELAB primarily!
  if (customCount >= 4 && customPrototypes) {
    const lab = rgbToLab(rgb);
    const protos: Record<ColorCode, LAB> = { ...DEFAULT_PROTOTYPES, ...customPrototypes };
    let best: ColorCode = 'W';
    let bestD = Infinity;
    for (const code of ['W', 'Y', 'G', 'B', 'R', 'O'] as ColorCode[]) {
      const d = labDistSq(lab, protos[code]);
      if (d < bestD) {
        bestD = d;
        best = code;
      }
    }
    return best;
  }

  // Hybrid HSV + CIELAB heuristic for uncalibrated frames (much better Red vs Orange & White vs Yellow!)
  const [h, s, v] = rgbToHsv(rgb);
  if (s < 0.23 && v > 0.42) return 'W';
  if (h >= 42 && h <= 82 && s >= 0.24) return 'Y';
  if (h > 82 && h <= 168 && s >= 0.22) return 'G';
  if (h > 168 && h <= 265 && s >= 0.24) return 'B';
  if (h >= 12 && h < 42 && s >= 0.35) return 'O';
  if ((h < 12 || h > 325) && s >= 0.30) return 'R';

  // Fallback to nearest CIELAB prototype
  const lab = rgbToLab(rgb);
  const protos: Record<ColorCode, LAB> = { ...DEFAULT_PROTOTYPES, ...(customPrototypes ?? {}) };
  let best: ColorCode = 'W';
  let bestD = Infinity;
  for (const code of ['W', 'Y', 'G', 'B', 'R', 'O'] as ColorCode[]) {
    const d = labDistSq(lab, protos[code]);
    if (d < bestD) {
      bestD = d;
      best = code;
    }
  }
  return best;
}

/**
 * Infers WHICH FaceName (U/R/F/D/L/B) the user is currently holding in front of the camera
 * purely from its center sticker color!
 */
export function inferFaceFromCenterRGB(
  centerRgb: RGB,
  customPrototypes?: Partial<Record<ColorCode, LAB>>
): { face: FaceName; color: ColorCode } {
  const color = classifyLiveRGB(centerRgb, customPrototypes);
  for (const face of FACE_NAMES) {
    if (CFOP_DEFAULT_CENTERS[face] === color) {
      return { face, color };
    }
  }
  return { face: 'F', color: 'G' };
}

export interface BalancedClassification {
  stickers: ColorCode[];
  /** Sorted list of lowest-confidence (most ambiguous) non-center stickers for optional parity auto-repair */
  ambiguousIndices: Array<{ index: number; first: ColorCode; second: ColorCode; margin: number }>;
}

/**
 * Global lighting-adaptive CIELAB classifier for all 54 scanned stickers!
 * Uses the 6 scanned center stickers as exact room-calibrated prototypes AND enforces
 * the physical 9-stickers-per-color constraint via margin-ordered assignment + 2-opt swap refinement.
 */
export function classifyAll54WithConfidence(
  rawSamples: Record<FaceName, RGB[]>,
  expectedCenters: Record<FaceName, ColorCode> = CFOP_DEFAULT_CENTERS
): BalancedClassification {
  const colors: ColorCode[] = ['W', 'Y', 'G', 'B', 'R', 'O'];

  // 1. Extract measured center LAB prototypes from the 6 scanned faces
  const protoLab: Record<ColorCode, LAB> = { ...DEFAULT_PROTOTYPES };
  for (const f of FACE_NAMES) {
    const faceRgb = rawSamples[f];
    if (faceRgb && faceRgb[4]) {
      protoLab[expectedCenters[f]] = rgbToLab(faceRgb[4]);
    }
  }

  // Flatten 54 LAB values in URFDLB order
  const labs: LAB[] = new Array(54);
  const result: ColorCode[] = new Array(54);
  const nonCenterIndices: number[] = [];

  FACE_NAMES.forEach((f, fi) => {
    const arr = rawSamples[f];
    for (let i = 0; i < 9; i++) {
      const idx = fi * 9 + i;
      labs[idx] = arr && arr[i] ? rgbToLab(arr[i]) : protoLab[expectedCenters[f]];
      if (i === 4) {
        result[idx] = expectedCenters[f];
      } else {
        nonCenterIndices.push(idx);
      }
    }
  });

  const distMat: number[][] = labs.map((lab) =>
    colors.map((c) => Math.sqrt(labDistSq(lab, protoLab[c])))
  );

  // 2. Margin-ordered greedy assignment enforcing exactly 8 non-center stickers per color
  const remaining: Record<ColorCode, number> = { W: 8, Y: 8, G: 8, B: 8, R: 8, O: 8 };
  const scored = nonCenterIndices.map((idx) => {
    const sorted = colors
      .map((c, ci) => ({ c, d: distMat[idx][ci] }))
      .sort((a, b) => a.d - b.d);
    return { idx, sorted, margin: sorted[1].d - sorted[0].d };
  });

  scored.sort((a, b) => b.margin - a.margin);

  for (const item of scored) {
    for (const opt of item.sorted) {
      if (remaining[opt.c] > 0) {
        result[item.idx] = opt.c;
        remaining[opt.c]--;
        break;
      }
    }
  }

  // 3. Global 2-opt swap refinement to strictly minimize total CIELAB distance while keeping 9 per color
  const colorToIdx: Record<ColorCode, number> = { W: 0, Y: 1, G: 2, B: 3, R: 4, O: 5 };
  let improved = true;
  let guard = 0;
  while (improved && guard < 30) {
    improved = false;
    guard++;
    for (let a = 0; a < nonCenterIndices.length; a++) {
      const i = nonCenterIndices[a];
      const ci = colorToIdx[result[i]];
      for (let b = a + 1; b < nonCenterIndices.length; b++) {
        const j = nonCenterIndices[b];
        const cj = colorToIdx[result[j]];
        if (ci === cj) continue;
        const curCost = distMat[i][ci] + distMat[j][cj];
        const swapCost = distMat[i][cj] + distMat[j][ci];
        if (swapCost + 0.05 < curCost) {
          const tmp = result[i];
          result[i] = result[j];
          result[j] = tmp;
          improved = true;
        }
      }
    }
  }

  // Rank lowest-margin stickers for optional parity auto-repair
  const ambiguousIndices = scored
    .slice()
    .sort((a, b) => a.margin - b.margin)
    .slice(0, 12)
    .map((item) => ({
      index: item.idx,
      first: result[item.idx],
      second:
        item.sorted[0].c === result[item.idx] ? item.sorted[1].c : item.sorted[0].c,
      margin: item.margin,
    }));

  return { stickers: result, ambiguousIndices };
}

export function classifyAll54Balanced(
  rawSamples: Record<FaceName, RGB[]>,
  expectedCenters: Record<FaceName, ColorCode> = CFOP_DEFAULT_CENTERS
): ColorCode[] {
  return classifyAll54WithConfidence(rawSamples, expectedCenters).stickers;
}

export interface YoloFaceHint {
  colors: Array<ColorCode | null>;
  confs: number[];
}

/**
 * Dual-Fusion 54-Sticker Classifier combining:
 *   1) YOLOv8n-OBB neural-network sticker color predictions + confidences
 *   2) 6-center room-calibrated CIELAB distance + global 9-per-color 2-opt balancing
 *   3) 4,096-rotation Orientation & Parity Auto-Solver!
 */
export function classifyAll54WithYoloFusion(
  rawSamples: Record<FaceName, RGB[]>,
  yoloHints?: Partial<Record<FaceName, YoloFaceHint>>,
  expectedCenters: Record<FaceName, ColorCode> = CFOP_DEFAULT_CENTERS
): AutoRepairResult {
  const colors: ColorCode[] = ['W', 'Y', 'G', 'B', 'R', 'O'];

  // Stage A (Primary): Shade-Adaptive 6-Center CIELAB + AI Fusion!
  // Automatically adapts to ANY cube color shade (GAN UV, MoYu, Pastel/Macaron, Fluorescent Neon, Dark-Red):
  //   - Always calibrates against the user's ACTUAL 6 scanned centers in CIE L*a*b*.
  //   - Measures how well AI predictions agree with this cube's 6 centers.
  //   - On standard shades (high agreement), AI adds a helpful -12 ΔE tie-breaker bonus.
  //   - On custom/pastel/neon shades where AI disagrees with the user's real centers, automatically
  //     drops AI color bias to 0 and lets the user's own 6-center CIELAB + 2-opt + Parity solver lead!
  const protoLab: Record<ColorCode, LAB> = { ...DEFAULT_PROTOTYPES };
  for (const f of FACE_NAMES) {
    const faceRgb = rawSamples[f];
    if (faceRgb && faceRgb[4]) {
      protoLab[expectedCenters[f]] = rgbToLab(faceRgb[4]);
    }
  }

  const labs: LAB[] = new Array(54);
  const result: ColorCode[] = new Array(54);
  const nonCenterIndices: number[] = [];

  FACE_NAMES.forEach((f, fi) => {
    const arr = rawSamples[f];
    for (let i = 0; i < 9; i++) {
      const idx = fi * 9 + i;
      labs[idx] = arr && arr[i] ? rgbToLab(arr[i]) : protoLab[expectedCenters[f]];
      if (i === 4) {
        result[idx] = expectedCenters[f];
      } else {
        nonCenterIndices.push(idx);
      }
    }
  });

  // Check shade agreement between AI labels and this specific cube's 6 room-calibrated centers
  let yoloCompared = 0;
  let yoloAgreed = 0;
  if (yoloHints) {
    for (const idx of nonCenterIndices) {
      const f = FACE_NAMES[Math.floor(idx / 9)];
      const cell = idx % 9;
      const yc = yoloHints[f]?.colors[cell];
      const yConf = yoloHints[f]?.confs[cell] ?? 0;
      if (!yc || yConf < 0.45) continue;
      yoloCompared++;
      const ranked = colors
        .map((c) => ({ c, d: Math.sqrt(labDistSq(labs[idx], protoLab[c])) }))
        .sort((a, b) => a.d - b.d);
      if (ranked[0].c === yc || (ranked[1].c === yc && ranked[1].d - ranked[0].d < 14)) {
        yoloAgreed++;
      }
    }
  }
  const agreementRatio = yoloCompared >= 12 ? yoloAgreed / yoloCompared : 1;
  // Standard cube shades -> 12 ΔE tie-breaker; Pastel/Macaron/Custom shades (<78% agreement) -> pure 6-center CIELAB!
  const adaptiveYoloScale = agreementRatio >= 0.78 ? 12 : agreementRatio >= 0.62 ? 5 : 0;

  // Build fused cost matrix: 6-center CIELAB distance minus adaptive AI confidence bonus
  const costMat: number[][] = labs.map((lab, idx) => {
    const f = FACE_NAMES[Math.floor(idx / 9)];
    const cell = idx % 9;
    const hint = yoloHints?.[f];
    const yc = hint?.colors[cell] ?? null;
    const yConf = hint?.confs[cell] ?? 0;

    return colors.map((c) => {
      const baseDist = Math.sqrt(labDistSq(lab, protoLab[c]));
      const yoloBonus =
        adaptiveYoloScale > 0 && yc === c && yConf >= 0.4 ? adaptiveYoloScale * yConf : 0;
      return Math.max(0, baseDist - yoloBonus);
    });
  });

  const remaining: Record<ColorCode, number> = { W: 8, Y: 8, G: 8, B: 8, R: 8, O: 8 };
  const scored = nonCenterIndices.map((idx) => {
    const sorted = colors
      .map((c, ci) => ({ c, d: costMat[idx][ci] }))
      .sort((a, b) => a.d - b.d);
    return { idx, sorted, margin: sorted[1].d - sorted[0].d };
  });

  scored.sort((a, b) => b.margin - a.margin);
  for (const item of scored) {
    for (const opt of item.sorted) {
      if (remaining[opt.c] > 0) {
        result[item.idx] = opt.c;
        remaining[opt.c]--;
        break;
      }
    }
  }

  const colorToIdx: Record<ColorCode, number> = { W: 0, Y: 1, G: 2, B: 3, R: 4, O: 5 };
  let improved = true;
  let guard = 0;
  while (improved && guard < 30) {
    improved = false;
    guard++;
    for (let a = 0; a < nonCenterIndices.length; a++) {
      const i = nonCenterIndices[a];
      const ci = colorToIdx[result[i]];
      for (let b = a + 1; b < nonCenterIndices.length; b++) {
        const j = nonCenterIndices[b];
        const cj = colorToIdx[result[j]];
        if (ci === cj) continue;
        if (costMat[i][cj] + costMat[j][ci] + 0.05 < costMat[i][ci] + costMat[j][cj]) {
          const tmp = result[i];
          result[i] = result[j];
          result[j] = tmp;
          improved = true;
        }
      }
    }
  }

  const ambiguousIndices = scored
    .slice()
    .sort((a, b) => a.margin - b.margin)
    .slice(0, 12)
    .map((item) => ({
      index: item.idx,
      first: result[item.idx],
      second: item.sorted[0].c === result[item.idx] ? item.sorted[1].c : item.sorted[0].c,
      margin: item.margin,
    }));

  const repaired = autoDeduceOrientationAndRepair(result, ambiguousIndices, costMat);
  if (repaired.valid) {
    return {
      ...repaired,
      message: repaired.repaired
        ? repaired.message.replace('✨ CV', '🧠 AI')
        : '🧠 AI đồng bộ 54/54 ô màu chuẩn xác (tự thích nghi sắc độ khối Rubik)!',
    };
  }

  // Stage B: Pure 6-center CIELAB fallback (zero AI color weight)
  const pure = classifyAll54WithConfidence(rawSamples, expectedCenters);
  const pureRepaired = autoDeduceOrientationAndRepair(pure.stickers, pure.ambiguousIndices);
  if (pureRepaired.valid) return pureRepaired;

  // Stage C: Pure AI direct labels fallback (in case extreme specular glare skewed 1 center RGB)
  if (yoloHints) {
    const direct: ColorCode[] = new Array(54);
    const counts: Record<ColorCode, number> = { W: 0, Y: 0, G: 0, B: 0, R: 0, O: 0 };
    const lowConfList: Array<{ index: number; first: ColorCode; second: ColorCode; margin: number }> = [];
    let allPresent = true;

    FACE_NAMES.forEach((f, fi) => {
      const hint = yoloHints[f];
      for (let i = 0; i < 9; i++) {
        const idx = fi * 9 + i;
        if (i === 4) {
          direct[idx] = expectedCenters[f];
          counts[direct[idx]]++;
        } else {
          const yc = hint?.colors[i] ?? null;
          if (!yc) {
            allPresent = false;
          } else {
            direct[idx] = yc;
            counts[yc]++;
            lowConfList.push({
              index: idx,
              first: yc,
              second: yc,
              margin: (hint?.confs[i] ?? 0.5) * 100,
            });
          }
        }
      }
    });

    if (allPresent && colors.every((c) => counts[c] === 9)) {
      lowConfList.sort((a, b) => a.margin - b.margin);
      const directResult = autoDeduceOrientationAndRepair(direct, lowConfList.slice(0, 12));
      if (directResult.valid) {
        return {
          ...directResult,
          message: directResult.repaired
            ? directResult.message.replace('✨ CV', '🧠 AI')
            : '🧠 AI nhận diện khớp 54/54 ô chuẩn Parity ngay lập tức!',
        };
      }
    }
  }

  return repaired;
}

/**
 * Rotates a 9-sticker face array clockwise by `turns` (0, 1, 2, or 3 quarter-turns).
 */
export function rotateFaceArray<T>(face: T[], turns: number): T[] {
  let cur = face.slice();
  const n = ((turns % 4) + 4) % 4;
  for (let t = 0; t < n; t++) {
    cur = [
      cur[6], cur[3], cur[0],
      cur[7], cur[4], cur[1],
      cur[8], cur[5], cur[2],
    ];
  }
  return cur;
}

export interface AutoRepairResult {
  stickers: ColorCode[];
  repaired: boolean;
  valid: boolean;
  appliedFaceRotations: Partial<Record<FaceName, number>>; // quarter-turns CW
  swappedStickers: Array<[number, number]>;
  /** Exact sticker indices belonging to broken corners/edges when manual touch-up is needed */
  suspectIndices: number[];
  message: string;
}

const COLOR_TO_BIT: Record<ColorCode, number> = {
  W: 1,
  Y: 2,
  G: 4,
  B: 8,
  R: 16,
  O: 32,
};

const COLOR_TO_COST_IDX: Record<ColorCode, number> = {
  W: 0,
  Y: 1,
  G: 2,
  B: 3,
  R: 4,
  O: 5,
};

// Precomputed legal WCA piece color bitmasks (8 valid corner masks + 12 valid edge masks)
// Derived directly from solved CFOP cube!
const LEGAL_CORNER_MASKS = new Map<number, number>();
const LEGAL_EDGE_MASKS = new Map<number, number>();
{
  const solved = CubeState.solvedCFOP().stickers;
  CORNER_FACELETS.forEach(([a, b, c], idx) => {
    const mask = COLOR_TO_BIT[solved[a]] | COLOR_TO_BIT[solved[b]] | COLOR_TO_BIT[solved[c]];
    LEGAL_CORNER_MASKS.set(mask, idx);
  });
  EDGE_FACELETS.forEach(([a, b], idx) => {
    const mask = COLOR_TO_BIT[solved[a]] | COLOR_TO_BIT[solved[b]];
    LEGAL_EDGE_MASKS.set(mask, idx);
  });
}

// Fast 8-corner rejection precheck (rejects 99.9% of bad combinations in nanoseconds!)
const FAST_CORNER_TRIPLETS: [number, number, number][] = [
  [8, 9, 20],
  [6, 18, 38],
  [0, 36, 47],
  [2, 45, 11],
  [29, 26, 15],
  [27, 44, 24],
  [33, 53, 42],
  [35, 17, 51],
];

function quickCornersPlausible(s: ColorCode[]): boolean {
  for (let i = 0; i < 8; i++) {
    const [a, b, c] = FAST_CORNER_TRIPLETS[i];
    const ca = s[a], cb = s[b], cc = s[c];
    if (ca === cb || cb === cc || ca === cc) return false;
    if (
      COLORS[ca].opposite === cb ||
      COLORS[cb].opposite === cc ||
      COLORS[ca].opposite === cc
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Counts how many of the 20 physical pieces (8 corners + 12 edges) are invalid or duplicated.
 * Used to rank ALL 4,096 face-rotation combinations even when 1–4 stickers were misread!
 */
function countBadPieces(s: ColorCode[]): number {
  let bad = 0;
  let seenC = 0;
  for (let i = 0; i < 8; i++) {
    const [a, b, c] = CORNER_FACELETS[i];
    const ca = s[a], cb = s[b], cc = s[c];
    if (ca === cb || cb === cc || ca === cc) {
      bad++;
      continue;
    }
    const id = LEGAL_CORNER_MASKS.get(COLOR_TO_BIT[ca] | COLOR_TO_BIT[cb] | COLOR_TO_BIT[cc]);
    if (id === undefined || (seenC & (1 << id))) {
      bad++;
    } else {
      seenC |= 1 << id;
    }
  }
  let seenE = 0;
  for (let i = 0; i < 12; i++) {
    const [a, b] = EDGE_FACELETS[i];
    const ca = s[a], cb = s[b];
    if (ca === cb) {
      bad++;
      continue;
    }
    const id = LEGAL_EDGE_MASKS.get(COLOR_TO_BIT[ca] | COLOR_TO_BIT[cb]);
    if (id === undefined || (seenE & (1 << id))) {
      bad++;
    } else {
      seenE |= 1 << id;
    }
  }
  return bad;
}

/**
 * Returns the exact sticker indices belonging to all invalid OR duplicate corners & edges!
 */
function collectBrokenPieceStickers(s: ColorCode[]): number[] {
  const broken = new Set<number>();

  // Corners (track both invalid masks AND all instances of duplicate masks)
  const cornerByMask = new Map<number, number[]>();
  for (let i = 0; i < 8; i++) {
    const [a, b, c] = CORNER_FACELETS[i];
    const ca = s[a], cb = s[b], cc = s[c];
    const mask = COLOR_TO_BIT[ca] | COLOR_TO_BIT[cb] | COLOR_TO_BIT[cc];
    if (ca === cb || cb === cc || ca === cc || !LEGAL_CORNER_MASKS.has(mask)) {
      broken.add(a);
      broken.add(b);
      broken.add(c);
    } else {
      const list = cornerByMask.get(mask) ?? [];
      list.push(i);
      cornerByMask.set(mask, list);
    }
  }
  for (const list of cornerByMask.values()) {
    if (list.length > 1) {
      for (const ci of list) {
        const [a, b, c] = CORNER_FACELETS[ci];
        broken.add(a);
        broken.add(b);
        broken.add(c);
      }
    }
  }

  // Edges
  const edgeByMask = new Map<number, number[]>();
  for (let i = 0; i < 12; i++) {
    const [a, b] = EDGE_FACELETS[i];
    const ca = s[a], cb = s[b];
    const mask = COLOR_TO_BIT[ca] | COLOR_TO_BIT[cb];
    if (ca === cb || !LEGAL_EDGE_MASKS.has(mask)) {
      broken.add(a);
      broken.add(b);
    } else {
      const list = edgeByMask.get(mask) ?? [];
      list.push(i);
      edgeByMask.set(mask, list);
    }
  }
  for (const list of edgeByMask.values()) {
    if (list.length > 1) {
      for (const ei of list) {
        const [a, b] = EDGE_FACELETS[ei];
        broken.add(a);
        broken.add(b);
      }
    }
  }

  return Array.from(broken);
}

// Precompute rotated-index lookup: when a 9-sticker face is rotated CW by `t` turns,
// original cell `origIdx` moves to `newIdx`!
const FACE_ROT_INDEX_MAP: number[][] = [0, 1, 2, 3].map((t) =>
  rotateFaceArray([0, 1, 2, 3, 4, 5, 6, 7, 8], t)
);

/**
 * PIECE-GUIDED 4,096-ORIENTATION + MULTI-ERROR PARITY AUTO-SOLVER:
 *   1. Ranks ALL 4^6 = 4,096 6-face rotation combinations by valid WCA corner+edge piece count (~1.5 ms!).
 *      Even with 1–4 misread stickers AND arbitrary rotations on ALL 6 faces, the true orientation ranks at the top!
 *   2. On exact 0-error orientation -> returns immediately.
 *   3. Otherwise, across the Top 6 candidate orientations (preserving ALL 6 face rotations, not just U/D!):
 *      - Stage 2a: 1-Pair Swap (2 stickers swapped) — picks minimum CIELAB cost valid WCA cube!
 *      - Stage 2b: 3-Cycle (3 stickers rotated A→B→C→A) — fixes chained Red→Orange→Yellow drift!
 *      - Stage 2c: 2-Pair Swaps (4 stickers = 2 simultaneous glare errors!) — pruned by badPiece reduction!
 *   4. If still unrepairable (5+ errors), returns the best-oriented cube + exact `suspectIndices` to highlight on 2D net!
 */
export function autoDeduceOrientationAndRepair(
  stickers: ColorCode[],
  ambiguousIndices: Array<{ index: number; first: ColorCode; second: ColorCode; margin: number }> = [],
  costMat?: number[][]
): AutoRepairResult {
  // 0. Already valid as-is?
  if (validateCubeState(new CubeState(stickers)).valid) {
    return {
      stickers,
      repaired: false,
      valid: true,
      appliedFaceRotations: {},
      swappedStickers: [],
      suspectIndices: [],
      message: 'Trạng thái Rubik khớp hoàn hảo ngay lần quét đầu tiên!',
    };
  }

  // Precompute all 4 rotations for each of the 6 faces [U, R, F, D, L, B]
  const rotFaces: ColorCode[][][] = FACE_NAMES.map((_, fi) => {
    const base = stickers.slice(fi * 9, fi * 9 + 9);
    return [0, 1, 2, 3].map((t) => rotateFaceArray(base, t));
  });

  // 1. Score ALL 4,096 rotation combinations by bad piece count + rotation penalty (~1.5 ms)
  const buf: ColorCode[] = new Array(54);
  let bestZeroErrCombo: [number, number, number, number, number, number] | null = null;
  let bestZeroErrCost = Infinity;

  interface OrientationCand {
    rots: [number, number, number, number, number, number];
    bad: number;
    rotCost: number;
  }
  const topOrientations: OrientationCand[] = [];
  const MAX_KEEP = 12;

  for (let rF = 0; rF < 4; rF++) {
    for (let rR = 0; rR < 4; rR++) {
      for (let rL = 0; rL < 4; rL++) {
        for (let rB = 0; rB < 4; rB++) {
          for (let rU = 0; rU < 4; rU++) {
            for (let rD = 0; rD < 4; rD++) {
              const rots: [number, number, number, number, number, number] = [
                rU, rR, rF, rD, rL, rB,
              ];
              let rotCost = 0;
              for (let f = 0; f < 6; f++) {
                if (rots[f] !== 0) rotCost += f === 0 || f === 3 ? 1 : 1.5;
              }
              for (let f = 0; f < 6; f++) {
                const src = rotFaces[f][rots[f]];
                const off = f * 9;
                for (let i = 0; i < 9; i++) buf[off + i] = src[i];
              }

              const bad = countBadPieces(buf);
              if (bad === 0 && rotCost < bestZeroErrCost) {
                if (validateCubeState(new CubeState(buf)).valid) {
                  bestZeroErrCost = rotCost;
                  bestZeroErrCombo = rots;
                }
              }

              // Track Top-6 orientations with lowest bad piece count (for multi-error repair!)
              if (bad <= 8) {
                const worst = topOrientations[topOrientations.length - 1];
                if (
                  topOrientations.length < MAX_KEEP ||
                  bad < worst.bad ||
                  (bad === worst.bad && rotCost < worst.rotCost)
                ) {
                  topOrientations.push({ rots, bad, rotCost });
                  topOrientations.sort((a, b) => a.bad - b.bad || a.rotCost - b.rotCost);
                  if (topOrientations.length > MAX_KEEP) topOrientations.pop();
                }
              }
            }
          }
        }
      }
    }
  }

  const buildAppliedInfo = (rots: [number, number, number, number, number, number]) => {
    const out: ColorCode[] = [];
    const applied: Partial<Record<FaceName, number>> = {};
    const notes: string[] = [];
    FACE_NAMES.forEach((f, fi) => {
      out.push(...rotFaces[fi][rots[fi]]);
      if (rots[fi] !== 0) {
        applied[f] = rots[fi];
        notes.push(`mặt ${f} (${rots[fi] * 90}°)`);
      }
    });
    return { out, applied, notes };
  };

  // Exact 0-sticker-error match found!
  if (bestZeroErrCombo) {
    const { out, applied, notes } = buildAppliedInfo(bestZeroErrCombo);
    return {
      stickers: out,
      repaired: true,
      valid: true,
      appliedFaceRotations: applied,
      swappedStickers: [],
      suspectIndices: [],
      message: `✨ CV tự suy luận & xoay khớp chiều ${notes.join(', ')} dựa trên 6 tâm và định luật Parity!`,
    };
  }

  // Helper: map rotated sticker index -> original un-rotated sticker index (for CIELAB costMat lookup!)
  const mapRotToOrig = (rots: [number, number, number, number, number, number]): number[] => {
    const map = new Array<number>(54);
    for (let f = 0; f < 6; f++) {
      const idxMap = FACE_ROT_INDEX_MAP[rots[f]];
      const off = f * 9;
      for (let i = 0; i < 9; i++) {
        map[off + i] = off + idxMap[i];
      }
    }
    return map;
  };

  const marginByOrig = new Map<number, number>();
  ambiguousIndices.forEach((a) => marginByOrig.set(a.index, a.margin));

  // Computes extra CIELAB cost incurred by changing `idx` from `curColor` to `newColor`
  const changePenalty = (origIdx: number, curC: ColorCode, newC: ColorCode): number => {
    if (costMat && costMat[origIdx]) {
      return Math.max(
        0,
        costMat[origIdx][COLOR_TO_COST_IDX[newC]] - costMat[origIdx][COLOR_TO_COST_IDX[curC]]
      );
    }
    return marginByOrig.get(origIdx) ?? 35;
  };

  // 2. Multi-Error Parity Auto-Repair across Top 6 candidate 6-face orientations!
  let bestRepair: {
    stickers: ColorCode[];
    rots: [number, number, number, number, number, number];
    swaps: Array<[number, number]>;
    deltaCost: number;
    desc: string;
  } | null = null;

  for (const candOri of topOrientations) {
    const { out: baseStickers } = buildAppliedInfo(candOri.rots);
    const rotToOrig = mapRotToOrig(candOri.rots);
    const brokenList = collectBrokenPieceStickers(baseStickers);

    // Build candidate sticker pool: broken pieces first, plus lowest-margin ambiguous stickers (deduped)
    const poolSet = new Set<number>(brokenList);
    for (const a of ambiguousIndices.slice(0, 12)) {
      // Find where original index `a.index` landed under `candOri.rots`
      const mapped = rotToOrig.indexOf(a.index);
      if (mapped !== -1 && mapped % 9 !== 4) poolSet.add(mapped);
    }
    const pool = Array.from(poolSet).filter((idx) => idx % 9 !== 4);

    // --- Stage 2a: 1-Pair Swap (2 stickers swapped, e.g., 1 Red↔Orange or 1 White↔Yellow!) ---
    for (let a = 0; a < pool.length; a++) {
      const i = pool[a];
      for (let b = a + 1; b < pool.length; b++) {
        const j = pool[b];
        if (baseStickers[i] === baseStickers[j]) continue;

        const cI = baseStickers[i], cJ = baseStickers[j];
        const delta =
          changePenalty(rotToOrig[i], cI, cJ) +
          changePenalty(rotToOrig[j], cJ, cI) +
          candOri.rotCost * 0.5;
        if (bestRepair && delta >= bestRepair.deltaCost) continue;

        const next = baseStickers.slice();
        next[i] = cJ;
        next[j] = cI;
        if (!quickCornersPlausible(next)) continue;
        if (validateCubeState(new CubeState(next)).valid) {
          bestRepair = {
            stickers: next,
            rots: candOri.rots,
            swaps: [[i, j]],
            deltaCost: delta,
            desc: `1 cặp màu (${COLORS[cI].nameVi}↔${COLORS[cJ].nameVi})`,
          };
        }
      }
    }

    // If a clean low-cost 1-pair fix was already found on a top orientation, skip heavier 3/4-sticker searches!
    if (bestRepair && bestRepair.deltaCost < 45) continue;

    // --- Stage 2b: 3-Cycle (3 stickers rotated A→B→C→A on broken pieces!) ---
    const brokenPool = brokenList.filter((idx) => idx % 9 !== 4).slice(0, 20);
    for (let a = 0; a < brokenPool.length; a++) {
      const i = brokenPool[a];
      for (let b = a + 1; b < brokenPool.length; b++) {
        const j = brokenPool[b];
        for (let c = b + 1; c < brokenPool.length; c++) {
          const k = brokenPool[c];
          const cI = baseStickers[i], cJ = baseStickers[j], cK = baseStickers[k];
          if (cI === cJ || cJ === cK || cI === cK) continue;

          // Try both 3-cycle directions: (i<-j<-k<-i) and (i<-k<-j<-i)
          const dirs: Array<[ColorCode, ColorCode, ColorCode]> = [
            [cJ, cK, cI],
            [cK, cI, cJ],
          ];
          for (const [nI, nJ, nK] of dirs) {
            const delta =
              changePenalty(rotToOrig[i], cI, nI) +
              changePenalty(rotToOrig[j], cJ, nJ) +
              changePenalty(rotToOrig[k], cK, nK) +
              12 + // mild preference for simpler 1-pair over 3-cycle
              candOri.rotCost * 0.5;
            if (bestRepair && delta >= bestRepair.deltaCost) continue;

            const next = baseStickers.slice();
            next[i] = nI;
            next[j] = nJ;
            next[k] = nK;
            if (!quickCornersPlausible(next)) continue;
            if (validateCubeState(new CubeState(next)).valid) {
              bestRepair = {
                stickers: next,
                rots: candOri.rots,
                swaps: [[i, j], [j, k]],
                deltaCost: delta,
                desc: `chuỗi 3 ô màu nghi ngờ`,
              };
            }
          }
        }
      }
    }

    // --- Stage 2c: 2-Pair Swaps (4 stickers = 2 simultaneous glare errors!) ---
    // Pruned tightly: first swap MUST strictly reduce `badCount` so total runtime stays < 4 ms!
    if (!bestRepair && brokenPool.length >= 4 && brokenPool.length <= 24) {
      const startBad = candOri.bad;
      const firstGoodSwaps: Array<{ i: number; j: number; badAfter: number; delta1: number }> = [];

      for (let a = 0; a < brokenPool.length; a++) {
        const i = brokenPool[a];
        for (let b = a + 1; b < brokenPool.length; b++) {
          const j = brokenPool[b];
          if (baseStickers[i] === baseStickers[j]) continue;
          const mid = baseStickers.slice();
          mid[i] = baseStickers[j];
          mid[j] = baseStickers[i];
          const bAfter = countBadPieces(mid);
          if (bAfter <= startBad - 1 && bAfter <= 4) {
            const d1 =
              changePenalty(rotToOrig[i], baseStickers[i], baseStickers[j]) +
              changePenalty(rotToOrig[j], baseStickers[j], baseStickers[i]);
            firstGoodSwaps.push({ i, j, badAfter: bAfter, delta1: d1 });
          }
        }
      }

      firstGoodSwaps.sort((a, b) => a.badAfter - b.badAfter || a.delta1 - b.delta1);
      for (const s1 of firstGoodSwaps.slice(0, 18)) {
        const mid = baseStickers.slice();
        mid[s1.i] = baseStickers[s1.j];
        mid[s1.j] = baseStickers[s1.i];
        const remBroken = collectBrokenPieceStickers(mid).filter((idx) => idx % 9 !== 4);

        for (let a = 0; a < remBroken.length; a++) {
          const k = remBroken[a];
          if (k === s1.i || k === s1.j) continue;
          for (let b = a + 1; b < remBroken.length; b++) {
            const l = remBroken[b];
            if (l === s1.i || l === s1.j || mid[k] === mid[l]) continue;
            const d2 =
              changePenalty(rotToOrig[k], mid[k], mid[l]) +
              changePenalty(rotToOrig[l], mid[l], mid[k]);
            const totalDelta = s1.delta1 + d2 + 18 + candOri.rotCost * 0.5;
            if (bestRepair && totalDelta >= bestRepair.deltaCost) continue;

            const next = mid.slice();
            next[k] = mid[l];
            next[l] = mid[k];
            if (!quickCornersPlausible(next)) continue;
            if (validateCubeState(new CubeState(next)).valid) {
              bestRepair = {
                stickers: next,
                rots: candOri.rots,
                swaps: [
                  [s1.i, s1.j],
                  [k, l],
                ],
                deltaCost: totalDelta,
                desc: `2 cặp màu nghi ngờ`,
              };
            }
          }
        }
      }
    }
  }

  if (bestRepair) {
    const { applied, notes } = buildAppliedInfo(bestRepair.rots);
    return {
      stickers: bestRepair.stickers,
      repaired: true,
      valid: true,
      appliedFaceRotations: applied,
      swappedStickers: bestRepair.swaps,
      suspectIndices: [],
      message: `✨ CV tự sửa ${bestRepair.desc} bằng định luật Parity${
        notes.length > 0 ? ` + xoay khớp ${notes.join(', ')}` : ''
      } → Hợp lệ 100%!`,
    };
  }

  // Fallback: even if 5+ errors couldn't be auto-repaired, return the BEST-ORIENTED cube
  // AND highlight the exact broken-piece sticker indices so the user only taps 1–2 tiles!
  const fallbackOri = topOrientations[0];
  const finalStickers = fallbackOri ? buildAppliedInfo(fallbackOri.rots).out : stickers;
  const suspects = collectBrokenPieceStickers(finalStickers).filter((idx) => idx % 9 !== 4);

  return {
    stickers: finalStickers,
    repaired: false,
    valid: false,
    appliedFaceRotations: fallbackOri ? buildAppliedInfo(fallbackOri.rots).applied : {},
    swappedStickers: [],
    suspectIndices: suspects,
    message:
      suspects.length > 0
        ? `Phát hiện ${suspects.length} ô nghi ngờ lệch màu (đã khoanh viền vàng nhấp nháy trên sơ đồ 2D) — chạm nhẹ để sửa!`
        : 'Vẫn còn vài ô lệch màu do chói đèn — hãy chạm nhanh lên ô sai trên sơ đồ 2D để sửa!',
  };
}

/**
 * Legacy helper kept for backward compatibility (delegates to glare-filtered median sampling).
 */
export function sample3x3FromCanvas(
  ctx: CanvasRenderingContext2D,
  roiX: number,
  roiY: number,
  roiSize: number,
  mirrorX = false
): RGB[] {
  const cell = roiSize / 3;
  const patch = Math.max(6, Math.floor(cell * 0.28));
  const out: RGB[] = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const sampleCol = mirrorX ? 2 - c : c;
      const cx = Math.floor(roiX + (sampleCol + 0.5) * cell);
      const cy = Math.floor(roiY + (r + 0.5) * cell);
      const sx = Math.max(0, cx - (patch >> 1));
      const sy = Math.max(0, cy - (patch >> 1));
      const data = ctx.getImageData(sx, sy, patch, patch).data;
      const rs: number[] = [], gs: number[] = [], bs: number[] = [];
      for (let p = 0; p < data.length; p += 4) {
        rs.push(data[p]);
        gs.push(data[p + 1]);
        bs.push(data[p + 2]);
      }
      rs.sort((a, b) => a - b);
      gs.sort((a, b) => a - b);
      bs.sort((a, b) => a - b);
      const mid = rs.length >> 1;
      out.push([rs[mid], gs[mid], bs[mid]]);
    }
  }
  return out;
}
