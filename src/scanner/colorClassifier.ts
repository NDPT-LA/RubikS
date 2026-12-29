import type { ColorCode, FaceName } from '../cube/types';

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

export function labDistSq(a: LAB, b: LAB): number {
  const dL = a[0] - b[0];
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  // Slightly down-weight L* vs chromaticity (a*, b*) for shadow resilience
  return 0.65 * dL * dL + da * da + db * db;
}

// Reference prototype LABs for single-frame live preview (before all 6 centers are captured)
const DEFAULT_PROTOTYPES: Record<ColorCode, LAB> = {
  W: rgbToLab([235, 238, 242]),
  Y: rgbToLab([235, 215, 45]),
  G: rgbToLab([35, 175, 75]),
  B: rgbToLab([30, 85, 210]),
  R: rgbToLab([205, 38, 42]),
  O: rgbToLab([240, 125, 30]),
};

/**
 * Fast single-sticker classification for real-time camera preview overlay.
 */
export function classifyLiveRGB(
  rgb: RGB,
  customPrototypes?: Partial<Record<ColorCode, LAB>>
): ColorCode {
  const lab = rgbToLab(rgb);
  const protos: Record<ColorCode, LAB> = {
    ...DEFAULT_PROTOTYPES,
    ...(customPrototypes ?? {}),
  };

  // Extra HSV white check if no custom white prototype yet
  if (!customPrototypes?.W) {
    const [r, g, b] = rgb;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max === 0 ? 0 : (max - min) / max;
    if (sat < 0.22 && max > 125) return 'W';
  }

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
 * Global lighting-adaptive CIELAB classifier for all 54 scanned stickers!
 * Uses the 6 scanned center stickers as exact room-calibrated prototypes AND enforces
 * the physical 9-stickers-per-color constraint via margin-ordered assignment + 2-opt swap refinement!
 */
export function classifyAll54Balanced(
  rawSamples: Record<FaceName, RGB[]>,
  expectedCenters: Record<FaceName, ColorCode>
): ColorCode[] {
  const faces: FaceName[] = ['U', 'R', 'F', 'D', 'L', 'B'];
  const colors: ColorCode[] = ['W', 'Y', 'G', 'B', 'R', 'O'];

  // 1. Extract measured center LAB prototypes from the 6 scanned faces
  const protoLab: Record<ColorCode, LAB> = { ...DEFAULT_PROTOTYPES };
  for (const f of faces) {
    const faceRgb = rawSamples[f];
    if (faceRgb && faceRgb[4]) {
      protoLab[expectedCenters[f]] = rgbToLab(faceRgb[4]);
    }
  }

  // Flatten 54 LAB values in URFDLB order
  const labs: LAB[] = new Array(54);
  const result: ColorCode[] = new Array(54);
  const nonCenterIndices: number[] = [];

  faces.forEach((f, fi) => {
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

  // Compute distance matrix [54][6]
  const distMat: number[][] = labs.map((lab) => colors.map((c) => Math.sqrt(labDistSq(lab, protoLab[c]))));

  // 2. Margin-ordered greedy assignment enforcing exactly 8 non-center stickers per color
  const remaining: Record<ColorCode, number> = { W: 8, Y: 8, G: 8, B: 8, R: 8, O: 8 };

  const scored = nonCenterIndices.map((idx) => {
    const sorted = colors
      .map((c, ci) => ({ c, d: distMat[idx][ci] }))
      .sort((a, b) => a.d - b.d);
    return {
      idx,
      sorted,
      margin: sorted[1].d - sorted[0].d,
    };
  });

  // Highest confidence stickers pick first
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

  // 3. Global 2-opt swap refinement to strictly minimize total CIELAB distance while keeping 9 per color!
  const colorToIdx: Record<ColorCode, number> = { W: 0, Y: 1, G: 2, B: 3, R: 4, O: 5 };
  let improved = true;
  let guard = 0;
  while (improved && guard < 25) {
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

  return result;
}

/**
 * Samples median RGB from a central patch of each of the 9 cells inside a square ROI on a canvas.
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
      const sx = Math.max(0, cx - Math.floor(patch / 2));
      const sy = Math.max(0, cy - Math.floor(patch / 2));
      const data = ctx.getImageData(sx, sy, patch, patch).data;

      const rs: number[] = [];
      const gs: number[] = [];
      const bs: number[] = [];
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
