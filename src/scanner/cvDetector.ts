import { labDistSq, rgbToLab } from './colorClassifier';
import type { LAB, RGB } from './colorClassifier';

export interface DetectedROI {
  x: number;      // pixel X in source canvas
  y: number;      // pixel Y in source canvas
  size: number;   // square side length in source canvas
  confidence: number; // 0..1
  tracked: boolean;
}

/**
 * Samples 9 clean sticker RGBs from a square ROI on `ctx`, actively rejecting
 * specular glare (top 20% brightest pixels) and dark plastic borders (bottom 15%).
 * Also returns average inner-cell color variance (low = crisp steady sticker, high = motion blur / misaligned).
 */
export function sample3x3Clean(
  ctx: CanvasRenderingContext2D,
  roiX: number,
  roiY: number,
  roiSize: number
): { rgbs: RGB[]; avgVariance: number } {
  const cell = roiSize / 3;
  const patch = Math.max(8, Math.floor(cell * 0.36));
  const rgbs: RGB[] = [];
  let varianceSum = 0;

  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const cx = Math.floor(roiX + (c + 0.5) * cell);
      const cy = Math.floor(roiY + (r + 0.5) * cell);
      const isCenter = r === 1 && c === 1;

      const pixels: Array<{ r: number; g: number; b: number; lum: number }> = [];

      if (isCenter) {
        // Universal brand-logo-immune 12-point extreme-corner sampling (GAN, MoYu, X-Man, QiYi, DaYan, YuXin, MonsterGo)
        const c1 = cell * 0.34;
        const c2 = cell * 0.38;
        const c3 = cell * 0.26;
        const sub = Math.max(3, Math.floor(cell * 0.09));
        const pts: Array<[number, number]> = [
          [-c1, -c1], [c1, -c1], [c1, c1], [-c1, c1],
          [-c2, -c3], [c2, -c3], [c2, c3], [-c2, c3],
          [-c3, -c2], [c3, -c2], [c3, c2], [-c3, c2],
        ];
        const whitePx: Array<{ r: number; g: number; b: number; lum: number }> = [];
        let nonBevel = 0;
        for (const [ox, oy] of pts) {
          const sx = Math.max(0, Math.floor(cx + ox - sub / 2));
          const sy = Math.max(0, Math.floor(cy + oy - sub / 2));
          const data = ctx.getImageData(sx, sy, sub, sub).data;
          for (let p = 0; p < data.length; p += 4) {
            const pr = data[p], pg = data[p + 1], pb = data[p + 2];
            const lum = 0.299 * pr + 0.587 * pg + 0.114 * pb;
            const maxC = Math.max(pr, pg, pb);
            const minC = Math.min(pr, pg, pb);
            const v = maxC / 255;
            const s = maxC === 0 ? 0 : (maxC - minC) / maxC;
            if (v >= 0.22) {
              nonBevel++;
              pixels.push({ r: pr, g: pg, b: pb, lum });
              if (s < 0.28 && v > 0.42 && v < 0.995) {
                whitePx.push({ r: pr, g: pg, b: pb, lum });
              }
            }
          }
        }
        // If >= 35% of corner pixels are pure White plastic, sample exclusively from them (zero logo ink pollution!)
        if (nonBevel > 0 && whitePx.length / nonBevel >= 0.35 && whitePx.length >= 10) {
          pixels.length = 0;
          pixels.push(...whitePx);
        }
      } else {
        const sx = Math.max(0, cx - (patch >> 1));
        const sy = Math.max(0, cy - (patch >> 1));
        const data = ctx.getImageData(sx, sy, patch, patch).data;
        for (let p = 0; p < data.length; p += 4) {
          const pr = data[p];
          const pg = data[p + 1];
          const pb = data[p + 2];
          const lum = 0.299 * pr + 0.587 * pg + 0.114 * pb;
          pixels.push({ r: pr, g: pg, b: pb, lum });
        }
      }
      pixels.sort((a, b) => a.lum - b.lum);

      // Center drops bottom 35% to completely reject GAN/MoYu/QiYi dark/blue logo ink!
      const lo = Math.floor(pixels.length * (isCenter ? 0.35 : 0.15));
      const hi = Math.max(lo + 1, Math.floor(pixels.length * (isCenter ? 0.88 : 0.8)));
      let sr = 0, sg = 0, sb = 0;
      const count = hi - lo;
      for (let i = lo; i < hi; i++) {
        sr += pixels[i].r;
        sg += pixels[i].g;
        sb += pixels[i].b;
      }
      const mr = Math.round(sr / count);
      const mg = Math.round(sg / count);
      const mb = Math.round(sb / count);
      rgbs.push([mr, mg, mb]);

      // Compute RGB spread inside trimmed core (low spread = uniform sticker!)
      let vSum = 0;
      for (let i = lo; i < hi; i++) {
        const dr = pixels[i].r - mr;
        const dg = pixels[i].g - mg;
        const db = pixels[i].b - mb;
        vSum += Math.sqrt(dr * dr + dg * dg + db * db);
      }
      varianceSum += vSum / count;
    }
  }

  return { rgbs, avgVariance: varianceSum / 9 };
}

/**
 * Lightweight real-time Computer Vision Rubik's face locator!
 * Runs on a small downscaled work canvas (~160x120) to locate the strongest 3x3 sticker grid
 * anywhere in the central frame region by scoring:
 *   1) Low color variance inside each of the 9 cell cores (uniform plastic tiles)
 *   2) High gradient/contrast along the 4 internal 3x3 seam lines (1/3 and 2/3 X/Y)
 *   3) Vivid color presence (chromaticity/brightness consistent with cube stickers)
 * Returns the best ROI in full-resolution video coordinates + confidence [0..1].
 */
export function detectCubeFaceROI(
  workCtx: CanvasRenderingContext2D,
  workW: number,
  workH: number,
  videoW: number,
  videoH: number,
  prevRoi: DetectedROI | null
): DetectedROI {
  const img = workCtx.getImageData(0, 0, workW, workH).data;
  const minDim = Math.min(workW, workH);

  // Build integral image of luminance & gradient magnitude? Even faster: direct sparse grid evaluation
  // across candidate scales (36%..68% of minDim) and grid centers!
  const scales = [0.40, 0.48, 0.56, 0.64];
  let bestScore = -Infinity;
  let bestX = (workW - minDim * 0.52) / 2;
  let bestY = (workH - minDim * 0.52) / 2;
  let bestSize = minDim * 0.52;

  const getPx = (px: number, py: number): [number, number, number] => {
    const x = Math.max(0, Math.min(workW - 1, px | 0));
    const y = Math.max(0, Math.min(workH - 1, py | 0));
    const idx = (y * workW + x) * 4;
    return [img[idx], img[idx + 1], img[idx + 2]];
  };

  const colorDiff = (a: [number, number, number], b: [number, number, number]) =>
    Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);

  for (const sc of scales) {
    const size = Math.floor(minDim * sc);
    const cell = size / 3;
    const step = Math.max(6, Math.floor(size * 0.14));
    const marginX = Math.floor((workW - size) * 0.18);
    const marginY = Math.floor((workH - size) * 0.14);
    const maxX = workW - size - marginX;
    const maxY = workH - size - marginY;

    for (let y = marginY; y <= maxY; y += step) {
      for (let x = marginX; x <= maxX; x += step) {
        let uniformPenalty = 0;
        let seamBonus = 0;
        let stickerEnergy = 0;

        // Evaluate 9 cells
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 3; c++) {
            const cx = x + (c + 0.5) * cell;
            const cy = y + (r + 0.5) * cell;
            const d = cell * 0.2;

            const pCenter = getPx(cx, cy);
            const p1 = getPx(cx - d, cy - d);
            const p2 = getPx(cx + d, cy + d);
            const p3 = getPx(cx + d, cy - d);
            const p4 = getPx(cx - d, cy + d);

            // Low internal difference = clean solid sticker!
            const internalDiff =
              (colorDiff(pCenter, p1) +
                colorDiff(pCenter, p2) +
                colorDiff(pCenter, p3) +
                colorDiff(pCenter, p4)) /
              4;
            uniformPenalty += internalDiff;

            // Sticker presence: either saturated color OR bright white (not dark murky background)
            const maxC = Math.max(pCenter[0], pCenter[1], pCenter[2]);
            const minC = Math.min(pCenter[0], pCenter[1], pCenter[2]);
            const chroma = maxC - minC;
            if (chroma > 35 || maxC > 145) stickerEnergy += 1;
          }
        }

        // Evaluate internal 3x3 grid seams (contrast between cell centers and the seam lines at 1/3 and 2/3)
        for (let k = 1; k <= 2; k++) {
          const sx = x + k * cell;
          const sy = y + k * cell;
          for (let j = 0; j < 3; j++) {
            const midY = y + (j + 0.5) * cell;
            const midX = x + (j + 0.5) * cell;
            // Vertical seam contrast
            const vSeam = getPx(sx, midY);
            const vLeft = getPx(sx - cell * 0.28, midY);
            const vRight = getPx(sx + cell * 0.28, midY);
            seamBonus += (colorDiff(vSeam, vLeft) + colorDiff(vSeam, vRight)) * 0.5;
            // Horizontal seam contrast
            const hSeam = getPx(midX, sy);
            const hUp = getPx(midX, sy - cell * 0.28);
            const hDown = getPx(midX, sy + cell * 0.28);
            seamBonus += (colorDiff(hSeam, hUp) + colorDiff(hSeam, hDown)) * 0.5;
          }
        }

        const avgUniform = uniformPenalty / 9;
        const avgSeam = seamBonus / 12;
        // Mild preference for center of screen so it doesn't jump to random furniture in corners
        const distCenter =
          Math.hypot(x + size / 2 - workW / 2, y + size / 2 - workH / 2) / minDim;

        const score =
          avgSeam * 1.15 - avgUniform * 1.65 + stickerEnergy * 11 - distCenter * 28;

        if (score > bestScore) {
          bestScore = score;
          bestX = x;
          bestY = y;
          bestSize = size;
        }
      }
    }
  }

  // Convert back to full video resolution
  const scaleX = videoW / workW;
  const scaleY = videoH / workH;
  const rawX = bestX * scaleX;
  const rawY = bestY * scaleY;
  const rawSize = bestSize * ((scaleX + scaleY) / 2);

  // Normalize heuristic score into 0..1 confidence
  const confidence = Math.max(0, Math.min(1, (bestScore - 20) / 145));
  const tracked = confidence >= 0.35;

  // Smooth box movement with EMA so reticle feels rock-steady like FaceID / QR tracking
  if (prevRoi && tracked) {
    const alpha = 0.28;
    return {
      x: prevRoi.x + (rawX - prevRoi.x) * alpha,
      y: prevRoi.y + (rawY - prevRoi.y) * alpha,
      size: prevRoi.size + (rawSize - prevRoi.size) * alpha,
      confidence,
      tracked: true,
    };
  }

  if (!tracked) {
    // Graceful fallback to centered box when no cube is held up yet
    const fallbackSize = Math.min(videoW, videoH) * 0.52;
    return {
      x: (videoW - fallbackSize) / 2,
      y: (videoH - fallbackSize) / 2,
      size: fallbackSize,
      confidence,
      tracked: false,
    };
  }

  return { x: rawX, y: rawY, size: rawSize, confidence, tracked: true };
}

/**
 * Measures maximum perceptual CIELAB delta between two consecutive 9-sticker frames
 * to detect when the user is holding the cube completely steady for Auto-Capture!
 */
export function maxFrameLabDelta(prev: RGB[], next: RGB[]): number {
  if (prev.length !== 9 || next.length !== 9) return 999;
  let maxD = 0;
  for (let i = 0; i < 9; i++) {
    const a: LAB = rgbToLab(prev[i]);
    const b: LAB = rgbToLab(next[i]);
    const d = Math.sqrt(labDistSq(a, b));
    if (d > maxD) maxD = d;
  }
  return maxD;
}

/**
 * Plays a crisp, subtle WebAudio shutter/lock chime when auto-capture snaps a face!
 */
export function playShutterBeep(successAll = false): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, start: number, dur: number, vol = 0.12) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(vol, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    };

    if (successAll) {
      playTone(660, now, 0.11, 0.14);
      playTone(880, now + 0.09, 0.11, 0.14);
      playTone(1174, now + 0.18, 0.22, 0.15);
    } else {
      playTone(880, now, 0.09, 0.12);
      playTone(1320, now + 0.07, 0.12, 0.1);
    }
    window.setTimeout(() => ctx.close().catch(() => {}), 600);
  } catch {
    // Audio optional
  }
}
