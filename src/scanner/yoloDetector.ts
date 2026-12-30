import type * as OrtNamespace from 'onnxruntime-web';
import type { ColorCode } from '../cube/types';
import { COLORS } from '../cube/types';
import type { RGB } from './colorClassifier';

export const YOLO_MODEL_URL = '/models/rubik-yolov8-obb.onnx';
export const YOLO_INPUT_SIZE = 480; // Exact training resolution from rubik-yolov8-obb.onnx metadata

// Class mapping from rubik-yolov8-obb.onnx metadata:
// {0: 'Blue', 1: 'Green', 2: 'Orange', 3: 'Red', 4: 'White', 5: 'Yellow', 6: 'cube face', 7: 'side_face'}
export const YOLO_CLASS_TO_COLOR: Record<number, ColorCode> = {
  0: 'B',
  1: 'G',
  2: 'O',
  3: 'R',
  4: 'W',
  5: 'Y',
};

export const YOLO_CLASS_CUBE_FACE = 6;
export const YOLO_CLASS_SIDE_FACE = 7;

export interface OBBBox {
  cx: number; // video pixel coordinates
  cy: number;
  w: number;
  h: number;
  angle: number; // radians
}

export interface YoloDetection {
  classId: number;
  color: ColorCode | null; // non-null for classes 0..5
  label: string;
  confidence: number;
  obb: OBBBox;
}

export interface YoloGridCell {
  row: number;
  col: number;
  centerX: number; // video pixels
  centerY: number;
  rgb: RGB;
  yoloColor: ColorCode | null;
  yoloConf: number;
  detection: YoloDetection | null;
}

export interface YoloFrameResult {
  /** Primary detected front cube face (real YOLO class 6 OR reconstructed from >=7 sticker cluster) */
  cubeFace: OBBBox | null;
  cubeFaceConfidence: number;
  cubeFaceFromModel: boolean;
  /** Any visible side faces (class 7) — drawn dimly to show 3D awareness & ignored for 3x3 grid */
  sideFaces: YoloDetection[];
  /** All NMS-filtered sticker detections across the frame */
  allStickers: YoloDetection[];
  /** The 9 extracted 3x3 grid cells in row-major order [0..8] when a cube face is locked */
  grid: YoloGridCell[] | null;
  /** How many of the 9 cells were directly matched by a YOLO sticker detection */
  matchedStickerCount: number;
  /** True when face + stickers are reliable enough for live preview & auto-capture */
  locked: boolean;
  /** Inference time in milliseconds */
  inferenceMs: number;
  /** Active ONNX execution provider */
  provider: 'webgpu' | 'wasm';
}

export interface YoloSessionInfo {
  ort: typeof OrtNamespace;
  session: OrtNamespace.InferenceSession;
  provider: 'webgpu' | 'wasm';
  inputName: string;
  outputName: string;
}

let cachedSessionPromise: Promise<YoloSessionInfo> | null = null;
let cachedSessionInfo: YoloSessionInfo | null = null;

// Reusable offscreen preprocessing buffers (zero GC churn per frame!)
let prepCanvas: HTMLCanvasElement | null = null;
let prepCtx: CanvasRenderingContext2D | null = null;
let inputFloatBuf: Float32Array | null = null;

export function getLoadedYoloInfo(): YoloSessionInfo | null {
  return cachedSessionInfo;
}

/**
 * Lazily downloads `/models/rubik-yolov8-obb.onnx` (12 MB) with progress callback
 * and initializes an in-browser ONNX Runtime Web session (WebGPU with automatic WASM SIMD fallback).
 */
export async function loadYoloSession(
  onProgress?: (pct: number, detail: string) => void
): Promise<YoloSessionInfo> {
  if (cachedSessionInfo) {
    onProgress?.(100, 'AI nhận diện sẵn sàng');
    return cachedSessionInfo;
  }
  if (cachedSessionPromise) return cachedSessionPromise;

  cachedSessionPromise = (async () => {
    try {
      onProgress?.(3, 'Đang khởi tạo AI nhận diện...');
      const ort = await import('onnxruntime-web');

      // Configure local Vite-served /ort-wasm/ path (works in dev, preview, and static builds!)
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      ort.env.wasm.wasmPaths = `${origin}/ort-wasm/`;
      ort.env.wasm.numThreads = 1; // Reliable without COOP/COEP headers
      ort.env.logLevel = 'error'; // Keep browser console clean of verbose EP-partition warnings

      onProgress?.(5, 'Đang tải mô hình AI nhận diện Rubik...');
      const response = await fetch(YOLO_MODEL_URL);
      if (!response.ok) {
        throw new Error(`Không tải được mô hình AI (HTTP ${response.status})`);
      }

      const contentLength = Number(response.headers.get('content-length') || 0);
      let modelBytes: Uint8Array;

      if (response.body && contentLength > 0) {
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.length;
            const dlPct = Math.min(82, Math.round((received / contentLength) * 80) + 5);
            const mbDone = (received / (1024 * 1024)).toFixed(1);
            const mbTot = (contentLength / (1024 * 1024)).toFixed(1);
            onProgress?.(dlPct, `Đang tải mô hình AI (${mbDone}/${mbTot} MB)...`);
          }
        }
        modelBytes = new Uint8Array(received);
        let offset = 0;
        for (const chunk of chunks) {
          modelBytes.set(chunk, offset);
          offset += chunk.length;
        }
      } else {
        modelBytes = new Uint8Array(await response.arrayBuffer());
      }

      onProgress?.(88, 'Đang khởi chạy AI trên trình duyệt...');

      let session: OrtNamespace.InferenceSession | null = null;
      let provider: 'webgpu' | 'wasm' = 'wasm';

      // Prefer WebGPU when available (super fast on Apple Silicon & modern GPUs), fallback cleanly to WASM SIMD
      const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
      if (hasWebGpu) {
        try {
          const gpuAdapter = await (
            navigator as unknown as { gpu?: { requestAdapter?: () => Promise<unknown> } }
          ).gpu?.requestAdapter?.();
          if (gpuAdapter) {
            session = await ort.InferenceSession.create(modelBytes, {
              executionProviders: ['webgpu'],
              graphOptimizationLevel: 'all',
            });
            provider = 'webgpu';
          }
        } catch {
          session = null;
        }
      }

      if (!session) {
        session = await ort.InferenceSession.create(modelBytes, {
          executionProviders: ['wasm'],
          graphOptimizationLevel: 'all',
        });
        provider = 'wasm';
      }

      const info: YoloSessionInfo = {
        ort,
        session,
        provider,
        inputName: session.inputNames[0] ?? 'images',
        outputName: session.outputNames[0] ?? 'output0',
      };

      // Quick warm-up dummy run so the first live camera frame has low jitter
      onProgress?.(96, 'Đang làm nóng AI...');
      const warmupBuf = new Float32Array(3 * YOLO_INPUT_SIZE * YOLO_INPUT_SIZE);
      const warmupTensor = new ort.Tensor('float32', warmupBuf, [1, 3, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE]);
      const warmupOut = await session.run({ [info.inputName]: warmupTensor });
      warmupTensor.dispose?.();
      Object.values(warmupOut).forEach((t) => t.dispose?.());

      cachedSessionInfo = info;
      onProgress?.(100, 'AI nhận diện sẵn sàng');
      return info;
    } catch (err) {
      cachedSessionPromise = null;
      throw err;
    }
  })();

  return cachedSessionPromise;
}

/**
 * Returns the 4 corners of an Oriented Bounding Box (Ultralytics xywhr convention).
 */
export function getObbCorners(obb: OBBBox): Array<[number, number]> {
  const cos = Math.cos(obb.angle);
  const sin = Math.sin(obb.angle);
  const vx = (obb.w / 2) * cos;
  const vy = (obb.w / 2) * sin;
  const hx = -(obb.h / 2) * sin;
  const hy = (obb.h / 2) * cos;
  return [
    [obb.cx - vx - hx, obb.cy - vy - hy], // top-left
    [obb.cx + vx - hx, obb.cy + vy - hy], // top-right
    [obb.cx + vx + hx, obb.cy + vy + hy], // bottom-right
    [obb.cx - vx + hx, obb.cy - vy + hy], // bottom-left
  ];
}

/**
 * Normalizes an OBB angle into [-pi/4, +pi/4), swapping w/h on odd 90-degree shifts
 * so top-to-bottom and left-to-right of the 3x3 face align intuitively with screen orientation!
 */
export function normalizeSquareObb(obb: OBBBox): OBBBox {
  let angle = obb.angle;
  let w = obb.w;
  let h = obb.h;

  // Wrap into (-pi, pi]
  while (angle > Math.PI) angle -= 2 * Math.PI;
  while (angle <= -Math.PI) angle += 2 * Math.PI;

  // Shift by multiples of pi/2 into [-pi/4, pi/4)
  while (angle >= Math.PI / 4) {
    angle -= Math.PI / 2;
    const tmp = w;
    w = h;
    h = tmp;
  }
  while (angle < -Math.PI / 4) {
    angle += Math.PI / 2;
    const tmp = w;
    w = h;
    h = tmp;
  }

  return { cx: obb.cx, cy: obb.cy, w, h, angle };
}

/**
 * Samples glare-filtered trimmed-mean RGB from a small patch around (cx, cy) on `ctx`.
 */
export function samplePatchCleanRGB(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  patchSize: number,
  canvasW: number,
  canvasH: number
): RGB {
  const p = Math.max(6, Math.min(28, Math.round(patchSize)));
  const sx = Math.max(0, Math.min(canvasW - p, Math.round(cx - p / 2)));
  const sy = Math.max(0, Math.min(canvasH - p, Math.round(cy - p / 2)));
  const data = ctx.getImageData(sx, sy, p, p).data;

  const pixels: Array<{ r: number; g: number; b: number; lum: number }> = [];
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    pixels.push({ r, g, b, lum: 0.299 * r + 0.587 * g + 0.114 * b });
  }
  pixels.sort((a, b) => a.lum - b.lum);
  const lo = Math.floor(pixels.length * 0.15);
  const hi = Math.max(lo + 1, Math.floor(pixels.length * 0.8));
  let sr = 0, sg = 0, sb = 0;
  for (let i = lo; i < hi; i++) {
    sr += pixels[i].r;
    sg += pixels[i].g;
    sb += pixels[i].b;
  }
  const n = hi - lo;
  return [Math.round(sr / n), Math.round(sg / n), Math.round(sb / n)];
}

/**
 * Axis-aligned bounding box IoU approximation + center proximity check for fast OBB NMS.
 */
function obbFastIoU(a: OBBBox, b: OBBBox): number {
  const ca = getObbCorners(a);
  const cb = getObbCorners(b);
  const ax1 = Math.min(ca[0][0], ca[1][0], ca[2][0], ca[3][0]);
  const ax2 = Math.max(ca[0][0], ca[1][0], ca[2][0], ca[3][0]);
  const ay1 = Math.min(ca[0][1], ca[1][1], ca[2][1], ca[3][1]);
  const ay2 = Math.max(ca[0][1], ca[1][1], ca[2][1], ca[3][1]);

  const bx1 = Math.min(cb[0][0], cb[1][0], cb[2][0], cb[3][0]);
  const bx2 = Math.max(cb[0][0], cb[1][0], cb[2][0], cb[3][0]);
  const by1 = Math.min(cb[0][1], cb[1][1], cb[2][1], cb[3][1]);
  const by2 = Math.max(cb[0][1], cb[1][1], cb[2][1], cb[3][1]);

  const ix = Math.max(0, Math.min(ax2, bx2) - Math.max(ax1, bx1));
  const iy = Math.max(0, Math.min(ay2, by2) - Math.max(ay1, by1));
  const inter = ix * iy;
  if (inter <= 0) return 0;
  const areaA = (ax2 - ax1) * (ay2 - ay1);
  const areaB = (bx2 - bx1) * (by2 - by1);
  return inter / Math.max(1e-6, areaA + areaB - inter);
}

function runNMS(detections: YoloDetection[], iouThreshold: number): YoloDetection[] {
  const sorted = detections.slice().sort((a, b) => b.confidence - a.confidence);
  const kept: YoloDetection[] = [];

  for (const det of sorted) {
    let suppressed = false;
    for (const prev of kept) {
      if (obbFastIoU(det.obb, prev.obb) > iouThreshold) {
        suppressed = true;
        break;
      }
      // Also suppress duplicate sticker detections whose centers are almost identical
      const avgSide = (det.obb.w + det.obb.h + prev.obb.w + prev.obb.h) * 0.25;
      const dist = Math.hypot(det.obb.cx - prev.obb.cx, det.obb.cy - prev.obb.cy);
      if (dist < avgSide * 0.42) {
        suppressed = true;
        break;
      }
    }
    if (!suppressed) kept.push(det);
  }

  return kept;
}

/**
 * Reconstructs a virtual `cube_face` OBB when YOLO sees >= 7 stickers directly
 * even if the class-6 `cube_face` box didn't fire on that frame.
 */
function inferCubeFaceFromStickers(stickers: YoloDetection[]): { obb: OBBBox; conf: number } | null {
  if (stickers.length < 7) return null;

  const sizes: number[] = stickers.map((s) => (s.obb.w + s.obb.h) * 0.5).sort((a, b) => a - b);
  const medSize = sizes[sizes.length >> 1];

  // Compute median center to filter stray outlier stickers far from the main cluster
  const xs = stickers.map((s) => s.obb.cx).sort((a, b) => a - b);
  const ys = stickers.map((s) => s.obb.cy).sort((a, b) => a - b);
  const medX = xs[xs.length >> 1];
  const medY = ys[ys.length >> 1];

  const cluster = stickers.filter(
    (s) => Math.hypot(s.obb.cx - medX, s.obb.cy - medY) <= medSize * 2.15
  );
  if (cluster.length < 7) return null;

  // Estimate lattice tilt angle from 4-connected nearest-neighbor sticker pairs
  const nearestDists: number[] = [];
  for (let i = 0; i < cluster.length; i++) {
    let minD = Infinity;
    for (let j = 0; j < cluster.length; j++) {
      if (i === j) continue;
      const d = Math.hypot(cluster[j].obb.cx - cluster[i].obb.cx, cluster[j].obb.cy - cluster[i].obb.cy);
      if (d < minD) minD = d;
    }
    if (Number.isFinite(minD)) nearestDists.push(minD);
  }
  nearestDists.sort((a, b) => a - b);
  const medStep = nearestDists.length > 0 ? nearestDists[nearestDists.length >> 1] : medSize * 1.1;

  let sinSum = 0;
  let cosSum = 0;
  for (let i = 0; i < cluster.length; i++) {
    for (let j = i + 1; j < cluster.length; j++) {
      const dx = cluster[j].obb.cx - cluster[i].obb.cx;
      const dy = cluster[j].obb.cy - cluster[i].obb.cy;
      const d = Math.hypot(dx, dy);
      if (d >= medStep * 0.72 && d <= medStep * 1.26) {
        const ang = Math.atan2(dy, dx);
        const w = cluster[i].confidence * cluster[j].confidence;
        sinSum += Math.sin(ang * 4) * w;
        cosSum += Math.cos(ang * 4) * w;
      }
    }
  }
  const angle = sinSum !== 0 || cosSum !== 0 ? Math.atan2(sinSum, cosSum) / 4 : 0;

  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  let confSum = 0;
  for (const s of cluster) {
    const dx = s.obb.cx - medX;
    const dy = s.obb.cy - medY;
    const u = dx * cos - dy * sin;
    const v = dx * sin + dy * cos;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
    confSum += s.confidence;
  }

  const w = maxU - minU + medSize * 1.12;
  const h = maxV - minV + medSize * 1.12;
  // Sanity check: must be reasonably square-ish
  const aspect = Math.max(w, h) / Math.max(1, Math.min(w, h));
  if (aspect > 1.55) return null;

  const midU = (minU + maxU) * 0.5;
  const midV = (minV + maxV) * 0.5;
  const cx = medX + midU * Math.cos(angle) - midV * Math.sin(angle);
  const cy = medY + midU * Math.sin(angle) + midV * Math.cos(angle);

  return {
    obb: { cx, cy, w, h, angle },
    conf: confSum / cluster.length,
  };
}

/**
 * Runs real-time YOLOv8n-OBB inference on `sourceCanvas` (raw un-mirrored camera frame),
 * extracts the oriented `cube_face` + individual stickers, projects them cleanly onto an
 * oriented 3×3 grid (filtering out `side_face` and clutter!), and samples clean RGB per cell.
 */
export async function detectCubeWithYolo(
  info: YoloSessionInfo,
  sourceCanvas: HTMLCanvasElement,
  sourceCtx: CanvasRenderingContext2D
): Promise<YoloFrameResult> {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;

  // 1. Aspect-preserving Ultralytics letterbox into reusable 480x480 canvas
  if (!prepCanvas) {
    prepCanvas = document.createElement('canvas');
    prepCanvas.width = YOLO_INPUT_SIZE;
    prepCanvas.height = YOLO_INPUT_SIZE;
    prepCtx = prepCanvas.getContext('2d', { willReadFrequently: true });
    inputFloatBuf = new Float32Array(3 * YOLO_INPUT_SIZE * YOLO_INPUT_SIZE);
  }
  if (!prepCtx || !inputFloatBuf) {
    throw new Error('Không thể khởi tạo canvas tiền xử lý YOLO');
  }

  const scale = Math.min(YOLO_INPUT_SIZE / srcW, YOLO_INPUT_SIZE / srcH);
  const drawW = Math.round(srcW * scale);
  const drawH = Math.round(srcH * scale);
  const padX = Math.floor((YOLO_INPUT_SIZE - drawW) / 2);
  const padY = Math.floor((YOLO_INPUT_SIZE - drawH) / 2);

  prepCtx.fillStyle = '#727272'; // Ultralytics standard 114/255 letterbox gray
  prepCtx.fillRect(0, 0, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE);
  prepCtx.drawImage(sourceCanvas, 0, 0, srcW, srcH, padX, padY, drawW, drawH);

  // Convert RGBA -> CHW Float32 [0..1] in-place
  const rgba = prepCtx.getImageData(0, 0, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE).data;
  const planeSize = YOLO_INPUT_SIZE * YOLO_INPUT_SIZE;
  const inv255 = 1 / 255;
  for (let i = 0, p = 0; i < planeSize; i++, p += 4) {
    inputFloatBuf[i] = rgba[p] * inv255;
    inputFloatBuf[i + planeSize] = rgba[p + 1] * inv255;
    inputFloatBuf[i + planeSize * 2] = rgba[p + 2] * inv255;
  }

  // 2. Run ONNX Runtime Web inference
  const t0 = performance.now();
  const inputTensor = new info.ort.Tensor('float32', inputFloatBuf, [
    1,
    3,
    YOLO_INPUT_SIZE,
    YOLO_INPUT_SIZE,
  ]);
  const outputs = await info.session.run({ [info.inputName]: inputTensor });
  const inferenceMs = performance.now() - t0;

  const outTensor = outputs[info.outputName];
  const outData = outTensor.data as Float32Array;
  const dims = outTensor.dims;

  // 3. Decode YOLOv8-OBB output [1, 13, N] -> raw detections in original video pixel coordinates
  const rawStickers: YoloDetection[] = [];
  const rawFaces: YoloDetection[] = [];
  const rawSides: YoloDetection[] = [];

  if (dims.length === 3 && dims[1] >= 13) {
    const numAnchors = dims[2];
    const invScale = 1 / scale;

    for (let i = 0; i < numAnchors; i++) {
      let bestCls = -1;
      let bestScore = 0.25; // Fast early reject threshold

      for (let c = 0; c < 8; c++) {
        const sc = outData[(4 + c) * numAnchors + i];
        if (sc > bestScore) {
          bestScore = sc;
          bestCls = c;
        }
      }
      if (bestCls === -1) continue;

      const rawCx = outData[i];
      const rawCy = outData[numAnchors + i];
      const rawW = outData[2 * numAnchors + i];
      const rawH = outData[3 * numAnchors + i];
      const angle = outData[12 * numAnchors + i];

      const obb: OBBBox = {
        cx: (rawCx - padX) * invScale,
        cy: (rawCy - padY) * invScale,
        w: rawW * invScale,
        h: rawH * invScale,
        angle,
      };

      // Reject degenerate or tiny boxes
      if (obb.w < 8 || obb.h < 8) continue;

      if (bestCls === YOLO_CLASS_CUBE_FACE) {
        if (bestScore >= 0.34) {
          rawFaces.push({
            classId: bestCls,
            color: null,
            label: 'Rubik Face',
            confidence: bestScore,
            obb,
          });
        }
      } else if (bestCls === YOLO_CLASS_SIDE_FACE) {
        if (bestScore >= 0.36) {
          rawSides.push({
            classId: bestCls,
            color: null,
            label: 'Side',
            confidence: bestScore,
            obb,
          });
        }
      } else if (bestCls in YOLO_CLASS_TO_COLOR) {
        if (bestScore >= 0.27) {
          const color = YOLO_CLASS_TO_COLOR[bestCls];
          rawStickers.push({
            classId: bestCls,
            color,
            label: color,
            confidence: bestScore,
            obb,
          });
        }
      }
    }
  }

  inputTensor.dispose?.();
  outTensor.dispose?.();

  // 4. NMS per group (class-agnostic for stickers so 1 tile never gets 2 overlapping color boxes!)
  const faces = runNMS(rawFaces, 0.45);
  const sideFaces = runNMS(rawSides, 0.45);
  const stickers = runNMS(rawStickers, 0.42);

  // Pick primary front cube_face (prefer highest confidence * area preference)
  let cubeFace: OBBBox | null = null;
  let cubeFaceConfidence = 0;
  let cubeFaceFromModel = false;

  if (faces.length > 0) {
    faces.sort((a, b) => b.confidence - a.confidence);
    cubeFace = normalizeSquareObb(faces[0].obb);
    cubeFaceConfidence = faces[0].confidence;
    cubeFaceFromModel = true;
  } else {
    const inferred = inferCubeFaceFromStickers(stickers);
    if (inferred) {
      cubeFace = normalizeSquareObb(inferred.obb);
      cubeFaceConfidence = inferred.conf;
      cubeFaceFromModel = false;
    }
  }

  // 5. Project detected stickers into the oriented cube_face 3×3 coordinate space!
  //    First gather candidate stickers inside cube_face (generous margin for steep hand tilts),
  //    then refine cube_face's rotation angle & tight bounds from the stickers' exact OBBs!
  let grid: YoloGridCell[] | null = null;
  let matchedStickerCount = 0;

  if (cubeFace) {
    // Pass 1: Filter stickers belonging to this front face (excluding side_face & background)
    const cosInit = Math.cos(-cubeFace.angle);
    const sinInit = Math.sin(-cubeFace.angle);
    const faceCandidates = stickers.filter((s) => {
      const dx = s.obb.cx - cubeFace!.cx;
      const dy = s.obb.cy - cubeFace!.cy;
      const u = dx * cosInit - dy * sinInit;
      const v = dx * sinInit + dy * cosInit;
      return Math.abs(u / cubeFace!.w) <= 0.62 && Math.abs(v / cubeFace!.h) <= 0.62;
    });

    // Pass 2: Estimate exact cube-face tilt angle from the 3×3 nearest-neighbor sticker lattice!
    // Every 4-connected horizontal/vertical neighbor pair shares angle θ or θ+90°, so the
    // 4-fold circular mean recovers true physical cube rotation to <0.5° across [-45°, +45°]!
    if (faceCandidates.length >= 4) {
      const sSizes: number[] = [];
      const nearestDists: number[] = [];

      for (let i = 0; i < faceCandidates.length; i++) {
        const a = faceCandidates[i];
        sSizes.push((a.obb.w + a.obb.h) * 0.5);
        let minD = Infinity;
        for (let j = 0; j < faceCandidates.length; j++) {
          if (i === j) continue;
          const b = faceCandidates[j];
          const d = Math.hypot(b.obb.cx - a.obb.cx, b.obb.cy - a.obb.cy);
          if (d < minD) minD = d;
        }
        if (Number.isFinite(minD)) nearestDists.push(minD);
      }

      sSizes.sort((a, b) => a - b);
      nearestDists.sort((a, b) => a - b);
      const medStickerSize = sSizes[sSizes.length >> 1];
      const medStep = nearestDists.length > 0 ? nearestDists[nearestDists.length >> 1] : medStickerSize * 1.1;

      let sinSum = 0;
      let cosSum = 0;
      let pairCount = 0;

      for (let i = 0; i < faceCandidates.length; i++) {
        const a = faceCandidates[i];
        for (let j = i + 1; j < faceCandidates.length; j++) {
          const b = faceCandidates[j];
          const dx = b.obb.cx - a.obb.cx;
          const dy = b.obb.cy - a.obb.cy;
          const d = Math.hypot(dx, dy);
          // Pure 4-connected lattice neighbors (excludes diagonals at sqrt(2) ≈ 1.414 * medStep)
          if (d >= medStep * 0.72 && d <= medStep * 1.26) {
            const ang = Math.atan2(dy, dx);
            const w = a.confidence * b.confidence;
            sinSum += Math.sin(ang * 4) * w;
            cosSum += Math.cos(ang * 4) * w;
            pairCount++;
          }
        }
      }

      const refinedAngle =
        pairCount >= 3 ? Math.atan2(sinSum, cosSum) / 4 : cubeFace.angle;

      if (faceCandidates.length >= 7) {
        // Fit a crisp, tight oriented cube_face polygon directly around the front-face stickers!
        const cRef = Math.cos(-refinedAngle);
        const sRef = Math.sin(-refinedAngle);
        let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
        for (const s of faceCandidates) {
          const dx = s.obb.cx - cubeFace.cx;
          const dy = s.obb.cy - cubeFace.cy;
          const u = dx * cRef - dy * sRef;
          const v = dx * sRef + dy * cRef;
          if (u < minU) minU = u;
          if (u > maxU) maxU = u;
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
        const pad = medStickerSize * 0.56;
        const fitW = maxU - minU + pad * 2;
        const fitH = maxV - minV + pad * 2;
        const aspect = Math.max(fitW, fitH) / Math.max(1, Math.min(fitW, fitH));
        if (aspect <= 1.38) {
          const midU = (minU + maxU) * 0.5;
          const midV = (minV + maxV) * 0.5;
          cubeFace = {
            cx: cubeFace.cx + midU * Math.cos(refinedAngle) - midV * Math.sin(refinedAngle),
            cy: cubeFace.cy + midU * Math.sin(refinedAngle) + midV * Math.cos(refinedAngle),
            w: fitW,
            h: fitH,
            angle: refinedAngle,
          };
        } else {
          cubeFace = { ...cubeFace, angle: refinedAngle };
        }
      } else {
        cubeFace = { ...cubeFace, angle: refinedAngle };
      }
    }

    const cosNeg = Math.cos(-cubeFace.angle);
    const sinNeg = Math.sin(-cubeFace.angle);
    const cosPos = Math.cos(cubeFace.angle);
    const sinPos = Math.sin(cubeFace.angle);

    // Map each cell [0..8] to its best-matching YOLO sticker inside refined cubeFace
    const cellBest: Array<{ det: YoloDetection; score: number } | null> = Array(9).fill(null);

    for (const s of faceCandidates) {
      const dx = s.obb.cx - cubeFace.cx;
      const dy = s.obb.cy - cubeFace.cy;
      const u = dx * cosNeg - dy * sinNeg;
      const v = dx * sinNeg + dy * cosNeg;
      const nu = u / cubeFace.w; // [-0.5 .. +0.5] inside cube_face
      const nv = v / cubeFace.h;

      // Reject stickers outside the refined front face (e.g., side_face stickers or background clutter!)
      if (Math.abs(nu) > 0.56 || Math.abs(nv) > 0.56) continue;

      const col = Math.max(0, Math.min(2, Math.floor((nu + 0.5) * 3)));
      const row = Math.max(0, Math.min(2, Math.floor((nv + 0.5) * 3)));
      const idx = row * 3 + col;

      // Rank candidates by confidence minus distance from ideal cell center
      const idealU = (col - 1) / 3;
      const idealV = (row - 1) / 3;
      const centerErr = Math.hypot(nu - idealU, nv - idealV);
      const score = s.confidence - centerErr * 0.65;

      const existing = cellBest[idx];
      if (!existing || score > existing.score) {
        cellBest[idx] = { det: s, score };
      }
    }

    const patchSize = Math.max(8, Math.min(cubeFace.w, cubeFace.h) * 0.11);
    const cells: YoloGridCell[] = [];

    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const idx = row * 3 + col;
        const matched = cellBest[idx]?.det ?? null;
        if (matched) matchedStickerCount++;

        let sampleX: number;
        let sampleY: number;
        if (matched) {
          sampleX = matched.obb.cx;
          sampleY = matched.obb.cy;
        } else {
          // Exact oriented 3x3 cell center fallback when 1-2 tiles had glare
          const localU = ((col - 1) / 3) * cubeFace.w;
          const localV = ((row - 1) / 3) * cubeFace.h;
          sampleX = cubeFace.cx + localU * cosPos - localV * sinPos;
          sampleY = cubeFace.cy + localU * sinPos + localV * cosPos;
        }

        const rgb = samplePatchCleanRGB(sourceCtx, sampleX, sampleY, patchSize, srcW, srcH);
        cells.push({
          row,
          col,
          centerX: sampleX,
          centerY: sampleY,
          rgb,
          yoloColor: matched?.color ?? null,
          yoloConf: matched?.confidence ?? 0,
          detection: matched,
        });
      }
    }

    grid = cells;
  }

  // Reliable lock: model saw cube_face + at least 6 stickers, OR sticker-cluster found >= 8 stickers
  const locked = Boolean(
    cubeFace &&
      grid &&
      ((cubeFaceFromModel && cubeFaceConfidence >= 0.38 && matchedStickerCount >= 6) ||
        matchedStickerCount >= 8)
  );

  return {
    cubeFace,
    cubeFaceConfidence,
    cubeFaceFromModel,
    sideFaces,
    allStickers: stickers,
    grid,
    matchedStickerCount,
    locked,
    inferenceMs,
    provider: info.provider,
  };
}

export interface YoloOverlayDrawOptions {
  videoW: number;
  videoH: number;
  mirrorView: boolean;
  result: YoloFrameResult | null;
  liveColors: ColorCode[];
  detectedFaceLabel: string;
  detectedFaceColor: ColorCode;
  alreadyScanned: boolean;
  stabilityPct: number;
}

/**
 * Draws crisp real-time YOLOv8-OBB rotated bounding boxes, sticker confidence tags,
 * side-face indicators, and hold-still auto-capture progress directly onto the overlay canvas,
 * accurately compensating for CSS `object-cover` aspect-ratio crop AND `mirrorView`!
 */
export function drawYoloOverlay(
  canvas: HTMLCanvasElement,
  opts: YoloOverlayDrawOptions
): void {
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  if (!cw || !ch) return;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const targetW = Math.round(cw * dpr);
  const targetH = Math.round(ch * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);

  const { videoW, videoH, mirrorView, result } = opts;
  if (!result || !videoW || !videoH) return;

  // Match CSS `object-cover` transform identically -> 0px drift on 16:9, 4:3, 1:1, portrait cams!
  const coverScale = Math.max(cw / videoW, ch / videoH);
  const offX = (cw - videoW * coverScale) / 2;
  const offY = (ch - videoH * coverScale) / 2;

  const mapPt = (vx: number, vy: number): [number, number] => {
    const rx = vx * coverScale + offX;
    const ry = vy * coverScale + offY;
    return [mirrorView ? cw - rx : rx, ry];
  };

  const drawPoly = (pts: Array<[number, number]>) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => {
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
  };

  // 1. Draw side_face detections subtly (shows user that YOLO understands 3D side faces and ignores them!)
  for (const side of result.sideFaces) {
    const corners = getObbCorners(side.obb).map(([x, y]) => mapPt(x, y));
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.lineWidth = 1.5;
    drawPoly(corners);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Draw individual detected stickers (or 9 grid cells when cube_face is locked)
  if (result.cubeFace && result.grid) {
    const faceCorners = getObbCorners(result.cubeFace).map(([x, y]) => mapPt(x, y));

    // Draw each of the 9 cells (detected YOLO OBB OR interpolated cell center dot)
    result.grid.forEach((cell, idx) => {
      const colCode = opts.liveColors[idx] ?? cell.yoloColor ?? opts.detectedFaceColor;
      const hex = COLORS[colCode].hex;

      if (cell.detection) {
        const sCorners = getObbCorners(cell.detection.obb).map(([x, y]) => mapPt(x, y));
        ctx.save();
        drawPoly(sCorners);
        ctx.fillStyle = `${hex}38`;
        ctx.fill();
        ctx.strokeStyle = hex;
        ctx.lineWidth = idx === 4 ? 2.6 : 1.8;
        ctx.stroke();
        ctx.restore();
      }

      // Draw crisp color pill + YOLO confidence right at each sticker center
      const [px, py] = mapPt(cell.centerX, cell.centerY);
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, idx === 4 ? 11 : 8.5, 0, Math.PI * 2);
      ctx.fillStyle = hex;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = idx === 4 ? '#22d3ee' : '#090d16';
      ctx.stroke();

      // Letter tag inside dot
      ctx.fillStyle = colCode === 'W' || colCode === 'Y' ? '#0f172a' : '#ffffff';
      ctx.font = `800 ${idx === 4 ? 10 : 8.5}px ui-monospace, SFMono-Regular, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(colCode, px, py + 0.5);

      // Tiny YOLO confidence badge underneath sticker dot
      if (cell.detection) {
        const pctText = `${Math.round(cell.yoloConf * 100)}%`;
        ctx.font = '700 8px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
        ctx.fillRect(px - 12, py + (idx === 4 ? 13 : 10), 24, 11);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(pctText, px, py + (idx === 4 ? 18.5 : 15.5));
      }
      ctx.restore();
    });

    // 3. Draw glowing main oriented bounding polygon around the front Rubik's cube face!
    const accent = opts.alreadyScanned
      ? '#34d399'
      : opts.stabilityPct >= 50
      ? '#34d399'
      : result.locked
      ? '#22d3ee'
      : '#fbbf24';

    ctx.save();
    drawPoly(faceCorners);
    ctx.strokeStyle = accent;
    ctx.lineWidth = result.locked ? 3.2 : 2.2;
    ctx.shadowColor = accent;
    ctx.shadowBlur = result.locked ? 14 : 6;
    ctx.stroke();
    ctx.restore();

    // 4. Floating Header Tag above the topmost corner of the detected cube face
    const topY = Math.min(...faceCorners.map((c) => c[1]));
    const centerX = faceCorners.reduce((s, c) => s + c[0], 0) / 4;
    const tagY = Math.max(26, topY - 16);

    const badgeText = `${opts.detectedFaceLabel} · ${result.matchedStickerCount}/9 · ${Math.round(
      result.cubeFaceConfidence * 100
    )}%${opts.alreadyScanned ? ' ✓' : ''}`;

    ctx.save();
    ctx.font = '700 11px system-ui, -apple-system, sans-serif';
    const textW = ctx.measureText(badgeText).width;
    const pillW = textW + 28;
    const pillH = 22;
    const pillX = Math.max(8, Math.min(cw - pillW - 8, centerX - pillW / 2));
    const pillY = tagY - pillH / 2;

    ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 999);
    ctx.fill();
    ctx.stroke();

    // Center color swatch dot
    ctx.fillStyle = COLORS[opts.detectedFaceColor].hex;
    ctx.beginPath();
    ctx.roundRect(pillX + 7, pillY + 5, 12, 12, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, pillX + 24, pillY + pillH / 2 + 0.5);

    // 5. Hold-still Auto-Capture progress bar right beneath the cube face!
    if (opts.stabilityPct > 0 && !opts.alreadyScanned) {
      const botY = Math.min(ch - 36, Math.max(...faceCorners.map((c) => c[1])) + 10);
      const barW = Math.min(180, Math.max(100, result.cubeFace.w * coverScale * 0.72));
      const barX = Math.max(10, Math.min(cw - barW - 10, centerX - barW / 2));

      ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
      ctx.beginPath();
      ctx.roundRect(barX, botY, barW, 8, 999);
      ctx.fill();

      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.roundRect(barX, botY, barW * (opts.stabilityPct / 100), 8, 999);
      ctx.fill();
    }
    ctx.restore();
  } else {
    // Even before a full 3x3 face locks, draw any individual YOLO stickers spotted in the frame!
    for (const det of result.allStickers) {
      if (!det.color) continue;
      const corners = getObbCorners(det.obb).map(([x, y]) => mapPt(x, y));
      const hex = COLORS[det.color].hex;
      ctx.save();
      drawPoly(corners);
      ctx.fillStyle = `${hex}28`;
      ctx.fill();
      ctx.strokeStyle = hex;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }
  }
}
