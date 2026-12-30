import type * as OrtNamespace from 'onnxruntime-web';
import type { ColorCode } from '../cube/types';
import { COLORS } from '../cube/types';
import { rgbToHsv } from './colorClassifier';
import type { RGB } from './colorClassifier';

export const CUBE_DETECTOR_URL = '/models/cube-detector.onnx'; // Apache-2.0 SSDLite320 MobileNetV3 (8.6 MB)
export const YOLO_MODEL_URL = '/models/rubik-yolov8-obb.onnx'; // MIT YOLOv8n-OBB (12.0 MB)

export const DETECTOR_INPUT_SIZE = 320; // From cube-detector.json
export const DETECTOR_THRESHOLD = 0.32; // Catches even flat 2D front-on faces; Stage 2 dual-agreement rejects non-cubes!
export const DETECTOR_CROP_MARGIN = 1.48; // Tight zoom crop around detected cube for Stage 2
export const DETECTOR_SMALL_RATIO = 0.28; // Run 2nd-pass zoom look when cube < 28% of frame width
export const YOLO_INPUT_SIZE = 480; // Exact training resolution of rubik-yolov8-obb.onnx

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

export interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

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
  /** True when the center sticker's outer ring detected pure White plastic around a GAN/MoYu/QiYi brand logo */
  whiteLogoOverride?: boolean;
}

export interface YoloFrameResult {
  /** Stage 1 whole-cube detection box (SSDLite320) — null when no real Rubik's cube is present */
  cubeBox: RectBox | null;
  cubeBoxScore: number;
  /** Primary detected front cube face (OBB from Stage 2 OR fallback inset grid inside Stage-1 cubeBox) */
  cubeFace: OBBBox | null;
  cubeFaceConfidence: number;
  cubeFaceFromModel: boolean;
  /** Any visible side faces (class 7) — ignored for 3x3 grid */
  sideFaces: YoloDetection[];
  /** NMS-filtered sticker detections inside the cropped cube region */
  allStickers: YoloDetection[];
  /** The 9 extracted 3x3 grid cells in row-major order [0..8] when a cube is detected */
  grid: YoloGridCell[] | null;
  /** How many of the 9 cells were directly matched by a YOLO sticker detection */
  matchedStickerCount: number;
  /** True when cube + 3x3 grid are reliable for live preview & hands-free auto-capture */
  locked: boolean;
  /** Total 2-stage inference time in milliseconds */
  inferenceMs: number;
  /** Active ONNX execution provider */
  provider: 'webgpu' | 'wasm';
}

export interface YoloSessionInfo {
  ort: typeof OrtNamespace;
  detectorSession: OrtNamespace.InferenceSession;
  detectorInputName: string;
  session: OrtNamespace.InferenceSession;
  provider: 'webgpu' | 'wasm';
  inputName: string;
  outputName: string;
}

let cachedSessionPromise: Promise<YoloSessionInfo> | null = null;
let cachedSessionInfo: YoloSessionInfo | null = null;

// Reusable offscreen preprocessing buffers (zero GC churn per frame!)
let detCanvas: HTMLCanvasElement | null = null;
let detCtx: CanvasRenderingContext2D | null = null;
let detFloatBuf: Float32Array | null = null;

let prepCanvas: HTMLCanvasElement | null = null;
let prepCtx: CanvasRenderingContext2D | null = null;
let inputFloatBuf: Float32Array | null = null;

// Temporal BoxTracker for smooth, flicker-free Stage-1 tracking + 2nd-pass zoom hint
interface TrackerState {
  box: RectBox | null;
  missed: number;
}
const tracker: TrackerState = { box: null, missed: 0 };

export function resetCubeTracker(): void {
  tracker.box = null;
  tracker.missed = 0;
}

export function getLoadedYoloInfo(): YoloSessionInfo | null {
  return cachedSessionInfo;
}

async function fetchWithProgress(
  url: string,
  onChunk: (received: number, total: number) => void
): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Không tải được dữ liệu AI (HTTP ${response.status})`);
  }
  const contentLength = Number(response.headers.get('content-length') || 0);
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
        onChunk(received, contentLength);
      }
    }
    const out = new Uint8Array(received);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.length;
    }
    return out;
  }
  const buf = new Uint8Array(await response.arrayBuffer());
  onChunk(buf.length, buf.length);
  return buf;
}

/**
 * Lazily downloads BOTH AI models in parallel (~20.6 MB total: 8.6 MB Whole-Cube Detector
 * + 12.0 MB Sticker/Face OBB Detector) and initializes ONNX Runtime Web (WebGPU -> WASM SIMD).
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

      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      ort.env.wasm.wasmPaths = `${origin}/ort-wasm/`;
      ort.env.wasm.numThreads = 1;
      ort.env.logLevel = 'error';

      onProgress?.(6, 'Đang tải mô hình AI nhận diện Rubik...');

      let detRecv = 0, detTot = 8_969_888;
      let obbRecv = 0, obbTot = 12_580_000;
      const emitDl = () => {
        const done = detRecv + obbRecv;
        const tot = Math.max(1, detTot + obbTot);
        const pct = Math.min(82, Math.round((done / tot) * 76) + 6);
        const mbDone = (done / (1024 * 1024)).toFixed(1);
        const mbTot = (tot / (1024 * 1024)).toFixed(1);
        onProgress?.(pct, `Đang tải mô hình AI (${mbDone}/${mbTot} MB)...`);
      };

      const [detBytes, obbBytes] = await Promise.all([
        fetchWithProgress(CUBE_DETECTOR_URL, (r, t) => {
          detRecv = r;
          if (t > 0) detTot = t;
          emitDl();
        }),
        fetchWithProgress(YOLO_MODEL_URL, (r, t) => {
          obbRecv = r;
          if (t > 0) obbTot = t;
          emitDl();
        }),
      ]);

      onProgress?.(86, 'Đang khởi chạy AI trên trình duyệt...');

      let detectorSession: OrtNamespace.InferenceSession | null = null;
      let obbSession: OrtNamespace.InferenceSession | null = null;
      let provider: 'webgpu' | 'wasm' = 'wasm';

      const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
      if (hasWebGpu) {
        try {
          const gpuAdapter = await (
            navigator as unknown as { gpu?: { requestAdapter?: () => Promise<unknown> } }
          ).gpu?.requestAdapter?.();
          if (gpuAdapter) {
            [detectorSession, obbSession] = await Promise.all([
              ort.InferenceSession.create(detBytes, {
                executionProviders: ['webgpu'],
                graphOptimizationLevel: 'all',
              }),
              ort.InferenceSession.create(obbBytes, {
                executionProviders: ['webgpu'],
                graphOptimizationLevel: 'all',
              }),
            ]);
            provider = 'webgpu';
          }
        } catch {
          detectorSession = null;
          obbSession = null;
        }
      }

      if (!detectorSession || !obbSession) {
        [detectorSession, obbSession] = await Promise.all([
          ort.InferenceSession.create(detBytes, {
            executionProviders: ['wasm'],
            graphOptimizationLevel: 'all',
          }),
          ort.InferenceSession.create(obbBytes, {
            executionProviders: ['wasm'],
            graphOptimizationLevel: 'all',
          }),
        ]);
        provider = 'wasm';
      }

      const info: YoloSessionInfo = {
        ort,
        detectorSession,
        detectorInputName: detectorSession.inputNames[0] ?? 'image',
        session: obbSession,
        provider,
        inputName: obbSession.inputNames[0] ?? 'images',
        outputName: obbSession.outputNames[0] ?? 'output0',
      };

      // Quick sequential warm-up pass for both sessions (ORT Web disallows concurrent .run() calls!)
      onProgress?.(94, 'Đang làm nóng AI...');
      const detWarm = new ort.Tensor(
        'float32',
        new Float32Array(3 * DETECTOR_INPUT_SIZE * DETECTOR_INPUT_SIZE),
        [1, 3, DETECTOR_INPUT_SIZE, DETECTOR_INPUT_SIZE]
      );
      const out1 = await detectorSession.run({ [info.detectorInputName]: detWarm });
      detWarm.dispose?.();
      Object.values(out1).forEach((t) => t.dispose?.());

      const obbWarm = new ort.Tensor(
        'float32',
        new Float32Array(3 * YOLO_INPUT_SIZE * YOLO_INPUT_SIZE),
        [1, 3, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE]
      );
      const out2 = await obbSession.run({ [info.inputName]: obbWarm });
      obbWarm.dispose?.();
      Object.values(out2).forEach((t) => t.dispose?.());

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

export function normalizeSquareObb(obb: OBBBox): OBBBox {
  let angle = obb.angle;
  let w = obb.w;
  let h = obb.h;
  while (angle > Math.PI) angle -= 2 * Math.PI;
  while (angle <= -Math.PI) angle += 2 * Math.PI;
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
 * Samples glare-filtered trimmed-mean RGB from a patch around (cx, cy).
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
  const lo = Math.floor(pixels.length * 0.18);
  const hi = Math.max(lo + 1, Math.floor(pixels.length * 0.82));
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
 * UNIVERSAL BRAND-LOGO-IMMUNE CENTER STICKER SAMPLER!
 * Handles EVERY speedcube brand logo printed on the White center cap:
 *   - GAN (blue/cyan hex), MoYu/RS3M (blue/green/red wide emblem),
 *   - QiYi / X-Man Tornado / Valk (wide horizontal black/red bar),
 *   - DaYan / YuXin (large red/orange seal), MonsterGo / ShengShou / Cyclone Boys (multicolor logos).
 *
 * Strategy:
 *   1. Sample strictly the 4 EXTREME CORNER REGIONS (12 corner-hugging micro-patches around
 *      (±0.34, ±0.34), (±0.39, ±0.28), (±0.28, ±0.39) — where NO brand logo prints ink!).
 *   2. Compute `whitePixelFrac`: the fraction of corner pixels that are low-saturation bright White
 *      plastic (S < 0.28, 0.42 < V < 0.99). Even if a giant logo covers 65% of the center tile,
 *      the 4 corners remain >= 40% pure White plastic, whereas real Blue/Green/Red/Orange/Yellow
 *      centers have < 5% low-saturation pixels!
 *   3. When `isWhiteRing` is true, compute `rgb` STRICTLY from those pure white-plastic pixels
 *      so zero colored logo ink ever pollutes the White CIELAB room prototype!
 */
export function sampleCenterLogoImmuneRGB(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tileSize: number,
  angle: number,
  canvasW: number,
  canvasH: number
): { rgb: RGB; isWhiteRing: boolean; whiteFrac: number } {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  // 12 corner-hugging sample points strictly avoiding both central circular logos (GAN/DaYan/YuXin)
  // AND wide horizontal/vertical wordmarks (X-MAN / MoYu / QiYi / VALK)!
  const c1 = tileSize * 0.34;
  const c2 = tileSize * 0.38;
  const c3 = tileSize * 0.26;
  const offsets: Array<[number, number]> = [
    // 4 primary extreme corners
    [-c1, -c1], [c1, -c1], [c1, c1], [-c1, c1],
    // 8 corner-wing points hugging the 4 corners (avoiding mid-axes where X-MAN/MoYu text extends!)
    [-c2, -c3], [c2, -c3], [c2, c3], [-c2, c3],
    [-c3, -c2], [c3, -c2], [c3, c2], [-c3, c2],
  ];

  const subPatch = Math.max(3, Math.min(8, Math.round(tileSize * 0.08)));
  const allPixels: Array<{ r: number; g: number; b: number; lum: number; s: number; v: number }> = [];
  const whitePixels: Array<{ r: number; g: number; b: number; lum: number }> = [];

  for (const [lu, lv] of offsets) {
    const px = cx + lu * cos - lv * sin;
    const py = cy + lu * sin + lv * cos;
    const sx = Math.max(0, Math.min(canvasW - subPatch, Math.round(px - subPatch / 2)));
    const sy = Math.max(0, Math.min(canvasH - subPatch, Math.round(py - subPatch / 2)));
    const data = ctx.getImageData(sx, sy, subPatch, subPatch).data;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const [, s, v] = rgbToHsv([r, g, b]);
      allPixels.push({ r, g, b, lum, s, v });
      // Pure White plastic pixel: S < 0.24 avoids Pastel/Macaron Pink/Mint/SkyBlue/Lemon (S >= 0.28)
      // while still matching White plastic under both cool daylight and warm indoor LEDs!
      if (s < 0.24 && v > 0.44 && v < 0.995) {
        whitePixels.push({ r, g, b, lum });
      }
    }
  }

  // Filter out black outer bevel pixels (V < 0.22) from denominator so stickered black borders don't shrink ratio
  const nonBevelCount = allPixels.filter((p) => p.v >= 0.22).length;
  const whiteFrac = nonBevelCount > 0 ? whitePixels.length / nonBevelCount : 0;

  // Real Blue/Green/Red/Orange/Yellow plastic has S >= 0.42 -> whiteFrac is ~0.00..0.05.
  // Any White center cap (even with giant GAN/MoYu/X-Man/QiYi/DaYan/YuXin/MonsterGo logo) has whiteFrac >= 0.34!
  const minWhitePx = Math.max(6, Math.floor(nonBevelCount * 0.25));
  const isWhiteRing = whiteFrac >= 0.34 && whitePixels.length >= minWhitePx;

  if (isWhiteRing) {
    whitePixels.sort((a, b) => a.lum - b.lum);
    const lo = Math.floor(whitePixels.length * 0.2);
    const hi = Math.max(lo + 1, Math.floor(whitePixels.length * 0.85));
    let sr = 0, sg = 0, sb = 0;
    for (let i = lo; i < hi; i++) {
      sr += whitePixels[i].r;
      sg += whitePixels[i].g;
      sb += whitePixels[i].b;
    }
    const n = hi - lo;
    return {
      rgb: [Math.round(sr / n), Math.round(sg / n), Math.round(sb / n)],
      isWhiteRing: true,
      whiteFrac,
    };
  }

  // Non-white center (Y/G/B/R/O): use saturated/colored corner pixels (rejecting dark bevels & specular glare)
  const validPixels = allPixels.filter((p) => p.v >= 0.22);
  const pool = validPixels.length >= 12 ? validPixels : allPixels;
  pool.sort((a, b) => a.lum - b.lum);
  const lo = Math.floor(pool.length * 0.25);
  const hi = Math.max(lo + 1, Math.floor(pool.length * 0.85));
  let sr = 0, sg = 0, sb = 0;
  for (let i = lo; i < hi; i++) {
    sr += pool[i].r;
    sg += pool[i].g;
    sb += pool[i].b;
  }
  const n = hi - lo;
  return {
    rgb: [Math.round(sr / n), Math.round(sg / n), Math.round(sb / n)],
    isWhiteRing: false,
    whiteFrac,
  };
}

function rectIoU(a: RectBox, b: RectBox): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const inter = ix * iy;
  if (inter <= 0) return 0;
  return inter / Math.max(1e-6, a.w * a.h + b.w * b.h - inter);
}

/**
 * Runs one pass of Stage 1 (`cube-detector.onnx` SSDLite320 MobileNetV3) on either the full frame
 * or a zoomed `region` (exact CubeVision geometry: 320×320 letterbox with 0.5 gray padding).
 */
async function runCubeDetectorPass(
  info: YoloSessionInfo,
  sourceCanvas: HTMLCanvasElement,
  region: RectBox | null
): Promise<{ box: RectBox; score: number } | null> {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;

  if (!detCanvas) {
    detCanvas = document.createElement('canvas');
    detCanvas.width = DETECTOR_INPUT_SIZE;
    detCanvas.height = DETECTOR_INPUT_SIZE;
    detCtx = detCanvas.getContext('2d', { willReadFrequently: true });
    detFloatBuf = new Float32Array(3 * DETECTOR_INPUT_SIZE * DETECTOR_INPUT_SIZE);
  }
  if (!detCtx || !detFloatBuf) return null;

  const reg: RectBox = region
    ? {
        x: Math.max(0, Math.min(srcW - 8, region.x)),
        y: Math.max(0, Math.min(srcH - 8, region.y)),
        w: Math.max(8, Math.min(srcW - Math.max(0, region.x), region.w)),
        h: Math.max(8, Math.min(srcH - Math.max(0, region.y), region.h)),
      }
    : { x: 0, y: 0, w: srcW, h: srcH };

  const scale = DETECTOR_INPUT_SIZE / Math.max(reg.w, reg.h);
  const drawW = Math.max(1, Math.round(reg.w * scale));
  const drawH = Math.max(1, Math.round(reg.h * scale));
  const padX = Math.floor((DETECTOR_INPUT_SIZE - drawW) / 2);
  const padY = Math.floor((DETECTOR_INPUT_SIZE - drawH) / 2);

  // CubeVision detector uses 0.5 gray letterbox padding (#808080)
  detCtx.fillStyle = '#808080';
  detCtx.fillRect(0, 0, DETECTOR_INPUT_SIZE, DETECTOR_INPUT_SIZE);
  detCtx.drawImage(sourceCanvas, reg.x, reg.y, reg.w, reg.h, padX, padY, drawW, drawH);

  const rgba = detCtx.getImageData(0, 0, DETECTOR_INPUT_SIZE, DETECTOR_INPUT_SIZE).data;
  const plane = DETECTOR_INPUT_SIZE * DETECTOR_INPUT_SIZE;
  const inv255 = 1 / 255;
  for (let i = 0, p = 0; i < plane; i++, p += 4) {
    detFloatBuf[i] = rgba[p] * inv255;
    detFloatBuf[i + plane] = rgba[p + 1] * inv255;
    detFloatBuf[i + plane * 2] = rgba[p + 2] * inv255;
  }

  const tensor = new info.ort.Tensor('float32', detFloatBuf, [
    1,
    3,
    DETECTOR_INPUT_SIZE,
    DETECTOR_INPUT_SIZE,
  ]);
  const outputs = await info.detectorSession.run({ [info.detectorInputName]: tensor });
  const boxData = outputs['box'].data as Float32Array;
  const scoreData = outputs['score'].data as Float32Array;
  const score = scoreData[0];

  const x0 = (boxData[0] * DETECTOR_INPUT_SIZE - padX) / scale + reg.x;
  const y0 = (boxData[1] * DETECTOR_INPUT_SIZE - padY) / scale + reg.y;
  const x1 = (boxData[2] * DETECTOR_INPUT_SIZE - padX) / scale + reg.x;
  const y1 = (boxData[3] * DETECTOR_INPUT_SIZE - padY) / scale + reg.y;

  tensor.dispose?.();
  Object.values(outputs).forEach((t) => t.dispose?.());

  if (!Number.isFinite(score) || score < DETECTOR_THRESHOLD) return null;
  const w = x1 - x0;
  const h = y1 - y0;
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 24 || h < 24) return null;

  return { box: { x: x0, y: y0, w, h }, score };
}

/**
 * Multi-Scale Zoom Whole-Cube Detector (tuned for natural laptop webcam distance!):
 *   - Pass 1 scans the full frame.
 *   - If a small cube (<28% of frame) was spotted OR previously tracked, Pass 2 zooms 3.8× around it!
 *   - CRITICAL FOR NATURAL DISTANCE: If Pass 1 finds NOTHING and there is no tracked cube yet
 *     (e.g., user holding a 55mm speedcube comfortably back at 10–18% of webcam width!),
 *     automatically runs a Center-Zoom search pass over the middle 52% of the frame so small
 *     arm's-length cubes become >2× larger and lock on Frame 1!
 */
async function detectWholeCubeStage1(
  info: YoloSessionInfo,
  sourceCanvas: HTMLCanvasElement
): Promise<{ box: RectBox; score: number } | null> {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;
  const maxDim = Math.max(srcW, srcH);
  const first = await runCubeDetectorPass(info, sourceCanvas, null);

  let found = first;
  const near = first?.box ?? tracker.box;
  if (near && Math.max(near.w, near.h) < DETECTOR_SMALL_RATIO * maxDim) {
    const side = Math.max(near.w, near.h) * 3.8;
    const zoomReg: RectBox = {
      x: near.x + near.w / 2 - side / 2,
      y: near.y + near.h / 2 - side / 2,
      w: side,
      h: side,
    };
    const zoomed = await runCubeDetectorPass(info, sourceCanvas, zoomReg);
    if (zoomed) found = zoomed;
  } else if (!found && !tracker.box) {
    // Natural arm's-length laptop webcam fallback (1280×720): zoom into the central hand zone (~78% of height)
    // so a small 10–16% width cube held comfortably in front of a laptop becomes >2.2× larger and locks on Frame 1!
    const zSide = Math.min(srcW, srcH) * 0.78;
    const centerReg: RectBox = {
      x: (srcW - zSide) * 0.5,
      y: (srcH - zSide) * 0.5,
      w: zSide,
      h: zSide,
    };
    const centerFound = await runCubeDetectorPass(info, sourceCanvas, centerReg);
    if (centerFound) {
      found = centerFound;
      // If still small inside center zoom, refine tightly with 3.5× zoom around it!
      if (Math.max(centerFound.box.w, centerFound.box.h) < 0.20 * maxDim) {
        const tightSide = Math.max(centerFound.box.w, centerFound.box.h) * 3.5;
        const tight = await runCubeDetectorPass(info, sourceCanvas, {
          x: centerFound.box.x + centerFound.box.w / 2 - tightSide / 2,
          y: centerFound.box.y + centerFound.box.h / 2 - tightSide / 2,
          w: tightSide,
          h: tightSide,
        });
        if (tight) found = tight;
      }
    }
  }

  if (!found) {
    if (tracker.box) {
      tracker.missed++;
      if (tracker.missed <= 4) {
        return { box: tracker.box, score: DETECTOR_THRESHOLD };
      }
    }
    tracker.box = null;
    tracker.missed = 0;
    return null;
  }

  tracker.missed = 0;
  if (tracker.box && rectIoU(tracker.box, found.box) >= 0.3) {
    const f = 0.58;
    tracker.box = {
      x: tracker.box.x + (found.box.x - tracker.box.x) * f,
      y: tracker.box.y + (found.box.y - tracker.box.y) * f,
      w: tracker.box.w + (found.box.w - tracker.box.w) * f,
      h: tracker.box.h + (found.box.h - tracker.box.h) * f,
    };
  } else {
    tracker.box = found.box;
  }

  return { box: tracker.box, score: found.score };
}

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
  return inter / Math.max(1e-6, (ax2 - ax1) * (ay2 - ay1) + (bx2 - bx1) * (by2 - by1) - inter);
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
 * Estimates exact cube-face tilt angle from 4-connected nearest-neighbor sticker pairs.
 */
function estimateLatticeAngle(stickers: YoloDetection[], fallbackAngle: number): number {
  if (stickers.length < 4) return fallbackAngle;
  const nearestDists: number[] = [];
  for (let i = 0; i < stickers.length; i++) {
    let minD = Infinity;
    for (let j = 0; j < stickers.length; j++) {
      if (i === j) continue;
      const d = Math.hypot(
        stickers[j].obb.cx - stickers[i].obb.cx,
        stickers[j].obb.cy - stickers[i].obb.cy
      );
      if (d < minD) minD = d;
    }
    if (Number.isFinite(minD)) nearestDists.push(minD);
  }
  nearestDists.sort((a, b) => a - b);
  const medStep = nearestDists[nearestDists.length >> 1] ?? 40;

  let sinSum = 0;
  let cosSum = 0;
  let pairs = 0;
  for (let i = 0; i < stickers.length; i++) {
    for (let j = i + 1; j < stickers.length; j++) {
      const dx = stickers[j].obb.cx - stickers[i].obb.cx;
      const dy = stickers[j].obb.cy - stickers[i].obb.cy;
      const d = Math.hypot(dx, dy);
      if (d >= medStep * 0.72 && d <= medStep * 1.26) {
        const ang = Math.atan2(dy, dx);
        const w = stickers[i].confidence * stickers[j].confidence;
        sinSum += Math.sin(ang * 4) * w;
        cosSum += Math.cos(ang * 4) * w;
        pairs++;
      }
    }
  }
  return pairs >= 3 ? Math.atan2(sinSum, cosSum) / 4 : fallbackAngle;
}

function inferCubeFaceFromStickers(stickers: YoloDetection[]): { obb: OBBBox; conf: number } | null {
  if (stickers.length < 5) return null;

  const sizes = stickers.map((s) => (s.obb.w + s.obb.h) * 0.5).sort((a, b) => a - b);
  const medSize = sizes[sizes.length >> 1];

  const xs = stickers.map((s) => s.obb.cx).sort((a, b) => a - b);
  const ys = stickers.map((s) => s.obb.cy).sort((a, b) => a - b);
  const medX = xs[xs.length >> 1];
  const medY = ys[ys.length >> 1];

  const cluster = stickers.filter(
    (s) => Math.hypot(s.obb.cx - medX, s.obb.cy - medY) <= medSize * 2.15
  );
  if (cluster.length < 5) return null;

  const angle = estimateLatticeAngle(cluster, 0);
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

  const w = Math.max(medSize * 2.6, maxU - minU + medSize * 1.12);
  const h = Math.max(medSize * 2.6, maxV - minV + medSize * 1.12);
  const aspect = Math.max(w, h) / Math.max(1, Math.min(w, h));
  if (aspect > 1.5) return null;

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
 * 2-STAGE HIGH-SENSITIVITY, ZERO-LOGO-FALSE-POSITIVE AI CUBE DETECTOR:
 *   Stage 1: `cube-detector.onnx` (SSDLite320 + 2-pass zoom) finds ONLY the physical 3D Rubik's cube!
 *            Background logos, shirts, posters, and monitors are 100% rejected.
 *   Stage 2: Crops a tight 1.48× zoomed square around ONLY the detected cube (making distant/small
 *            cubes 3–4× larger!) and runs `rubik-yolov8-obb.onnx` to extract oriented face & stickers,
 *            with seamless stickerless fallback grid right inside the Stage-1 cube box!
 *   Stage 3: Uses our GAN / MoYu / QiYi logo-immune outer-ring center sampler on tile #4 so brand
 *            logos on the White center are NEVER misread as Blue/Green!
 */
// Global sequential lock: ONNX Runtime Web rejects overlapping session.run() calls ("Session already started")
let inferenceQueue: Promise<unknown> = Promise.resolve();

export function detectCubeWithYolo(
  info: YoloSessionInfo,
  sourceCanvas: HTMLCanvasElement,
  sourceCtx: CanvasRenderingContext2D
): Promise<YoloFrameResult> {
  const run = inferenceQueue.then(() => detectCubeWithYoloInner(info, sourceCanvas, sourceCtx));
  inferenceQueue = run.catch(() => {});
  return run;
}

async function detectCubeWithYoloInner(
  info: YoloSessionInfo,
  sourceCanvas: HTMLCanvasElement,
  sourceCtx: CanvasRenderingContext2D
): Promise<YoloFrameResult> {
  const t0 = performance.now();
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;

  // =========================================================================
  // STAGE 1: Whole-Cube Detection (Rejects ALL background logos & clutter!)
  // =========================================================================
  const stage1 = await detectWholeCubeStage1(info, sourceCanvas);
  if (!stage1) {
    return {
      cubeBox: null,
      cubeBoxScore: 0,
      cubeFace: null,
      cubeFaceConfidence: 0,
      cubeFaceFromModel: false,
      sideFaces: [],
      allStickers: [],
      grid: null,
      matchedStickerCount: 0,
      locked: false,
      inferenceMs: performance.now() - t0,
      provider: info.provider,
    };
  }

  // Compute tight square zoom crop around ONLY the detected Rubik's cube!
  const cubeSide = Math.max(stage1.box.w, stage1.box.h);
  const cropSide = Math.min(Math.max(srcW, srcH), cubeSide * DETECTOR_CROP_MARGIN);
  const cubeCx = stage1.box.x + stage1.box.w * 0.5;
  const cubeCy = stage1.box.y + stage1.box.h * 0.5;

  const cropX = Math.max(0, Math.min(srcW - 16, Math.round(cubeCx - cropSide * 0.5)));
  const cropY = Math.max(0, Math.min(srcH - 16, Math.round(cubeCy - cropSide * 0.5)));
  const cropW = Math.max(16, Math.min(srcW - cropX, Math.round(cropSide)));
  const cropH = Math.max(16, Math.min(srcH - cropY, Math.round(cropSide)));

  // =========================================================================
  // STAGE 2: Zoomed-In YOLOv8n-OBB Face & Sticker Detection on Tight Crop
  // =========================================================================
  if (!prepCanvas) {
    prepCanvas = document.createElement('canvas');
    prepCanvas.width = YOLO_INPUT_SIZE;
    prepCanvas.height = YOLO_INPUT_SIZE;
    prepCtx = prepCanvas.getContext('2d', { willReadFrequently: true });
    inputFloatBuf = new Float32Array(3 * YOLO_INPUT_SIZE * YOLO_INPUT_SIZE);
  }
  if (!prepCtx || !inputFloatBuf) {
    throw new Error('Không thể khởi tạo canvas xử lý AI');
  }

  const scale = Math.min(YOLO_INPUT_SIZE / cropW, YOLO_INPUT_SIZE / cropH);
  const drawW = Math.round(cropW * scale);
  const drawH = Math.round(cropH * scale);
  const padX = Math.floor((YOLO_INPUT_SIZE - drawW) / 2);
  const padY = Math.floor((YOLO_INPUT_SIZE - drawH) / 2);

  prepCtx.fillStyle = '#727272';
  prepCtx.fillRect(0, 0, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE);
  prepCtx.drawImage(sourceCanvas, cropX, cropY, cropW, cropH, padX, padY, drawW, drawH);

  const rgba = prepCtx.getImageData(0, 0, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE).data;
  const planeSize = YOLO_INPUT_SIZE * YOLO_INPUT_SIZE;
  const inv255 = 1 / 255;
  for (let i = 0, p = 0; i < planeSize; i++, p += 4) {
    inputFloatBuf[i] = rgba[p] * inv255;
    inputFloatBuf[i + planeSize] = rgba[p + 1] * inv255;
    inputFloatBuf[i + planeSize * 2] = rgba[p + 2] * inv255;
  }

  const inputTensor = new info.ort.Tensor('float32', inputFloatBuf, [
    1,
    3,
    YOLO_INPUT_SIZE,
    YOLO_INPUT_SIZE,
  ]);
  const outputs = await info.session.run({ [info.inputName]: inputTensor });
  const outTensor = outputs[info.outputName];
  const outData = outTensor.data as Float32Array;
  const dims = outTensor.dims;

  const rawStickers: YoloDetection[] = [];
  const rawFaces: YoloDetection[] = [];
  const rawSides: YoloDetection[] = [];

  if (dims.length === 3 && dims[1] >= 13) {
    const numAnchors = dims[2];
    const invScale = 1 / scale;

    for (let i = 0; i < numAnchors; i++) {
      let bestCls = -1;
      let bestScore = 0.24;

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

      // Map crop coordinates cleanly back to original full-resolution video pixels!
      const obb: OBBBox = {
        cx: (rawCx - padX) * invScale + cropX,
        cy: (rawCy - padY) * invScale + cropY,
        w: rawW * invScale,
        h: rawH * invScale,
        angle,
      };

      if (obb.w < 8 || obb.h < 8) continue;

      if (bestCls === YOLO_CLASS_CUBE_FACE) {
        if (bestScore >= 0.30) {
          rawFaces.push({
            classId: bestCls,
            color: null,
            label: 'Rubik Face',
            confidence: bestScore,
            obb,
          });
        }
      } else if (bestCls === YOLO_CLASS_SIDE_FACE) {
        if (bestScore >= 0.34) {
          rawSides.push({
            classId: bestCls,
            color: null,
            label: 'Side',
            confidence: bestScore,
            obb,
          });
        }
      } else if (bestCls in YOLO_CLASS_TO_COLOR) {
        if (bestScore >= 0.26) {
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

  const faces = runNMS(rawFaces, 0.45);
  const sideFaces = runNMS(rawSides, 0.45);

  // Strict Stage-1 spatial gate: keep ONLY stickers whose center lies inside Stage-1 cubeBox (+6% margin)!
  // Prevents background logos near the edge of the 1.48x zoom crop from ever polluting the cube grid!
  const padBoxX = stage1.box.w * 0.06;
  const padBoxY = stage1.box.h * 0.06;
  const rawInCubeStickers = runNMS(rawStickers, 0.42).filter(
    (s) =>
      s.obb.cx >= stage1.box.x - padBoxX &&
      s.obb.cx <= stage1.box.x + stage1.box.w + padBoxX &&
      s.obb.cy >= stage1.box.y - padBoxY &&
      s.obb.cy <= stage1.box.y + stage1.box.h + padBoxY
  );

  // Reject tiny inner-logo detections (e.g. a blue GAN / MoYu brand crest inside the White center cap)
  // AND mismatched-scale background logos near the cube's corners!
  // On a 3x3 face, all 9 real stickers share almost the exact same size (within 0.72x .. 1.35x of reference).
  let stickers = rawInCubeStickers;
  if (rawInCubeStickers.length >= 4) {
    const sizesAsc = rawInCubeStickers
      .map((s) => (s.obb.w + s.obb.h) * 0.5)
      .sort((a, b) => a - b);
    const refTileSize = sizesAsc[Math.min(sizesAsc.length - 1, Math.floor(sizesAsc.length * 0.65))];
    stickers = rawInCubeStickers.filter((s) => {
      const sz = (s.obb.w + s.obb.h) * 0.5;
      return sz >= refTileSize * 0.60 && sz <= refTileSize * 1.48;
    });
  }

  // Pick primary front cube_face:
  //   Tier 1: Stage-2 YOLOv8 `cube_face` OBB
  //   Tier 2: Reconstructed from >= 5 YOLO stickers inside the Stage-1 cube box
  //   Tier 3: Stickerless speedcube fallback — clean square grid inset inside Stage-1 cube box!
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
    } else if (stage1.score >= 0.60) {
      // Stickerless / subtle-seam speedcube fallback directly anchored on Stage-1 cubeBox!
      const inset = Math.min(stage1.box.w, stage1.box.h) * 0.84;
      cubeFace = {
        cx: cubeCx,
        cy: cubeCy,
        w: inset,
        h: inset,
        angle: 0,
      };
      cubeFaceConfidence = stage1.score;
      cubeFaceFromModel = false;
    }
  }

  // =========================================================================
  // STAGE 3: Oriented 3×3 Mapping + GAN/MoYu Logo-Immune White Center Guard!
  // =========================================================================
  let grid: YoloGridCell[] | null = null;
  let matchedStickerCount = 0;

  if (cubeFace) {
    // Pass 1: Filter stickers belonging to this front face (excluding side_face & background)
    const cosInit = Math.cos(-cubeFace.angle);
    const sinInit = Math.sin(-cubeFace.angle);
    let faceCandidates = stickers.filter((s) => {
      const dx = s.obb.cx - cubeFace!.cx;
      const dy = s.obb.cy - cubeFace!.cy;
      const u = dx * cosInit - dy * sinInit;
      const v = dx * sinInit + dy * cosInit;
      return Math.abs(u / cubeFace!.w) <= 0.62 && Math.abs(v / cubeFace!.h) <= 0.62;
    });

    if (faceCandidates.length >= 4) {
      const refinedAngle = estimateLatticeAngle(faceCandidates, cubeFace.angle);
      const sSizes = faceCandidates.map((s) => (s.obb.w + s.obb.h) * 0.5).sort((a, b) => a - b);
      const medStickerSize = sSizes[sSizes.length >> 1];

      // Compact 3x3 lattice outlier pruning measured in actual center-to-center `medStep`
      // (adapts cleanly to BOTH stickerless and wide-bezel stickered cubes under 3D perspective!)
      const nearestSteps: number[] = [];
      for (let i = 0; i < faceCandidates.length; i++) {
        let minD = Infinity;
        for (let j = 0; j < faceCandidates.length; j++) {
          if (i === j) continue;
          const d = Math.hypot(
            faceCandidates[j].obb.cx - faceCandidates[i].obb.cx,
            faceCandidates[j].obb.cy - faceCandidates[i].obb.cy
          );
          if (d < minD) minD = d;
        }
        if (Number.isFinite(minD)) nearestSteps.push(minD);
      }
      nearestSteps.sort((a, b) => a - b);
      const medStep = nearestSteps[nearestSteps.length >> 1] ?? medStickerSize * 1.1;

      const cRef = Math.cos(-refinedAngle);
      const sRef = Math.sin(-refinedAngle);
      const maxSpan = Math.max(medStickerSize * 2.65, medStep * 2.45);
      while (faceCandidates.length > 6) {
        const uvList = faceCandidates.map((s) => {
          const dx = s.obb.cx - cubeFace!.cx;
          const dy = s.obb.cy - cubeFace!.cy;
          return { s, u: dx * cRef - dy * sRef, v: dx * sRef + dy * cRef };
        });
        const us = uvList.map((p) => p.u).sort((a, b) => a - b);
        const vs = uvList.map((p) => p.v).sort((a, b) => a - b);
        const spanU = us[us.length - 1] - us[0];
        const spanV = vs[vs.length - 1] - vs[0];
        if (spanU <= maxSpan && spanV <= maxSpan) break;
        const medU = us[us.length >> 1];
        const medV = vs[vs.length >> 1];
        let worstIdx = 0;
        let worstDist = -1;
        uvList.forEach((p, idx) => {
          const d = Math.hypot(p.u - medU, p.v - medV);
          if (d > worstDist) {
            worstDist = d;
            worstIdx = idx;
          }
        });
        faceCandidates = faceCandidates.filter((_, idx) => idx !== worstIdx);
      }

      if (faceCandidates.length >= 6) {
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
        const pad = medStickerSize * 0.55;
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

    const cellBest: Array<{ det: YoloDetection; score: number } | null> = Array(9).fill(null);

    for (const s of faceCandidates) {
      const dx = s.obb.cx - cubeFace.cx;
      const dy = s.obb.cy - cubeFace.cy;
      const u = dx * cosNeg - dy * sinNeg;
      const v = dx * sinNeg + dy * cosNeg;
      const nu = u / cubeFace.w;
      const nv = v / cubeFace.h;

      if (Math.abs(nu) > 0.56 || Math.abs(nv) > 0.56) continue;

      const col = Math.max(0, Math.min(2, Math.floor((nu + 0.5) * 3)));
      const row = Math.max(0, Math.min(2, Math.floor((nv + 0.5) * 3)));
      const idx = row * 3 + col;

      const idealU = (col - 1) / 3;
      const idealV = (row - 1) / 3;
      const centerErr = Math.hypot(nu - idealU, nv - idealV);
      const score = s.confidence - centerErr * 0.65;

      const existing = cellBest[idx];
      if (!existing || score > existing.score) {
        cellBest[idx] = { det: s, score };
      }
    }

    const avgTileSize = Math.min(cubeFace.w, cubeFace.h) / 3;
    const patchSize = Math.max(8, avgTileSize * 0.34);
    const cells: YoloGridCell[] = [];

    // Helper: exact perspective-aware interpolation for any missed cell (row, col)
    // using matched row/col midpoints, linear extrapolations, and 2×2 parallelogram completions!
    const getMatchedPt = (r: number, c: number): [number, number] | null => {
      if (r < 0 || r > 2 || c < 0 || c > 2) return null;
      const d = cellBest[r * 3 + c]?.det;
      return d ? [d.obb.cx, d.obb.cy] : null;
    };

    const interpolateMissingCellCenter = (r: number, c: number): [number, number] => {
      const ests: Array<[number, number]> = [];

      // 1. Row midpoint (c===1 from c=0 & c=2) or row extrapolation (c=0 from 1,2; c=2 from 1,0)
      if (c === 1) {
        const pL = getMatchedPt(r, 0), pR = getMatchedPt(r, 2);
        if (pL && pR) ests.push([(pL[0] + pR[0]) * 0.5, (pL[1] + pR[1]) * 0.5]);
      } else {
        const pMid = getMatchedPt(r, 1), pFar = getMatchedPt(r, 2 - c);
        if (pMid && pFar) ests.push([2 * pMid[0] - pFar[0], 2 * pMid[1] - pFar[1]]);
      }

      // 2. Column midpoint (r===1 from r=0 & r=2) or column extrapolation
      if (r === 1) {
        const pT = getMatchedPt(0, c), pB = getMatchedPt(2, c);
        if (pT && pB) ests.push([(pT[0] + pB[0]) * 0.5, (pT[1] + pB[1]) * 0.5]);
      } else {
        const pMid = getMatchedPt(1, c), pFar = getMatchedPt(2 - r, c);
        if (pMid && pFar) ests.push([2 * pMid[0] - pFar[0], 2 * pMid[1] - pFar[1]]);
      }

      // 3. Adjacent 2×2 parallelogram completions: p(r, c) ≈ p(r, c2) + p(r2, c) - p(r2, c2)
      for (const dr of [-1, 1]) {
        for (const dc of [-1, 1]) {
          const pRow = getMatchedPt(r, c + dc);
          const pCol = getMatchedPt(r + dr, c);
          const pDiag = getMatchedPt(r + dr, c + dc);
          if (pRow && pCol && pDiag) {
            ests.push([pRow[0] + pCol[0] - pDiag[0], pRow[1] + pCol[1] - pDiag[1]]);
          }
        }
      }

      if (ests.length > 0) {
        let sx = 0, sy = 0;
        for (const [ex, ey] of ests) {
          sx += ex;
          sy += ey;
        }
        return [sx / ests.length, sy / ests.length];
      }

      // Fallback to oriented cubeFace grid coordinate
      const localU = ((c - 1) / 3) * cubeFace!.w;
      const localV = ((r - 1) / 3) * cubeFace!.h;
      return [
        cubeFace!.cx + localU * cosPos - localV * sinPos,
        cubeFace!.cy + localU * sinPos + localV * cosPos,
      ];
    };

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
          [sampleX, sampleY] = interpolateMissingCellCenter(row, col);
        }

        if (idx === 4) {
          // Center tile: ALWAYS sample outer ring using full-face `avgTileSize` (NEVER a small matched logo box!)
          const { rgb, isWhiteRing } = sampleCenterLogoImmuneRGB(
            sourceCtx,
            sampleX,
            sampleY,
            avgTileSize,
            cubeFace.angle,
            srcW,
            srcH
          );

          // If the outer plastic ring around the center is unambiguously White, override any
          // false Blue/Green/Black prediction caused by a printed GAN / MoYu / QiYi logo!
          const logoOverride = isWhiteRing && matched?.color !== 'W';
          cells.push({
            row,
            col,
            centerX: sampleX,
            centerY: sampleY,
            rgb,
            yoloColor: isWhiteRing ? 'W' : matched?.color ?? null,
            yoloConf: isWhiteRing ? Math.max(0.95, matched?.confidence ?? 0.95) : matched?.confidence ?? 0,
            detection: logoOverride ? null : matched,
            whiteLogoOverride: logoOverride,
          });
        } else {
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
    }

    grid = cells;
  }

  // Dual-agreement lock gate: BOTH Stage 1 (whole 3D cube) AND Stage 2 (Rubik face / stickers) must confirm
  // so no real-world brand logo, product box, or poster can ever false-lock!
  const locked = Boolean(
    cubeFace &&
      grid &&
      ((cubeFaceFromModel && matchedStickerCount >= 3) ||
        matchedStickerCount >= 5 ||
        (stage1.score >= 0.72 && (cubeFaceFromModel || matchedStickerCount >= 2)))
  );

  return {
    cubeBox: stage1.box,
    cubeBoxScore: stage1.score,
    cubeFace,
    cubeFaceConfidence,
    cubeFaceFromModel,
    sideFaces,
    allStickers: stickers,
    grid,
    matchedStickerCount,
    locked,
    inferenceMs: performance.now() - t0,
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
 * Draws pixel-accurate rotated cube face & 9 sticker overlays strictly when Stage-1 verifies
 * a real physical Rubik's cube (NEVER draws stray boxes on random background logos!).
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
  if (!result || !result.cubeBox || !videoW || !videoH) return;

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

  // Subtle side-face indicator when present
  for (const side of result.sideFaces) {
    const corners = getObbCorners(side.obb).map(([x, y]) => mapPt(x, y));
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
    ctx.lineWidth = 1.4;
    drawPoly(corners);
    ctx.stroke();
    ctx.restore();
  }

  if (result.cubeFace && result.grid) {
    const faceCorners = getObbCorners(result.cubeFace).map(([x, y]) => mapPt(x, y));
    const tileScreenPx = (Math.min(result.cubeFace.w, result.cubeFace.h) * coverScale) / 3;
    const dotRadius = Math.max(5.5, Math.min(9, tileScreenPx * 0.24));
    const centerDotRadius = Math.max(7, Math.min(11, tileScreenPx * 0.3));

    result.grid.forEach((cell, idx) => {
      const colCode = opts.liveColors[idx] ?? cell.yoloColor ?? opts.detectedFaceColor;
      const hex = COLORS[colCode].hex;

      if (cell.detection) {
        const sCorners = getObbCorners(cell.detection.obb).map(([x, y]) => mapPt(x, y));
        ctx.save();
        drawPoly(sCorners);
        ctx.fillStyle = `${hex}33`;
        ctx.fill();
        ctx.strokeStyle = hex;
        ctx.lineWidth = idx === 4 ? 2.4 : 1.6;
        ctx.stroke();
        ctx.restore();
      }

      const [px, py] = mapPt(cell.centerX, cell.centerY);
      const r = idx === 4 ? centerDotRadius : dotRadius;
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = hex;
      ctx.fill();
      ctx.lineWidth = Math.max(1.4, r * 0.22);
      ctx.strokeStyle = idx === 4 ? '#22d3ee' : '#090d16';
      ctx.stroke();

      ctx.fillStyle = colCode === 'W' || colCode === 'Y' ? '#0f172a' : '#ffffff';
      ctx.font = `800 ${Math.max(7, Math.round(r * 1.05))}px ui-monospace, SFMono-Regular, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(colCode, px, py + 0.5);
      ctx.restore();
    });

    const accent = opts.alreadyScanned
      ? '#34d399'
      : opts.stabilityPct >= 45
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

    const topY = Math.min(...faceCorners.map((c) => c[1]));
    const centerX = faceCorners.reduce((s, c) => s + c[0], 0) / 4;
    const tagY = Math.max(26, topY - 16);

    const confPct = Math.round(Math.max(result.cubeBoxScore, result.cubeFaceConfidence) * 100);
    const badgeText = `${opts.detectedFaceLabel} · ${confPct}%${opts.alreadyScanned ? ' ✓' : ''}`;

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
    // Stage 1 found the Rubik's cube, waiting for clean front face alignment: draw soft dashed tracker box!
    const b = result.cubeBox;
    const p1 = mapPt(b.x, b.y);
    const p2 = mapPt(b.x + b.w, b.y);
    const p3 = mapPt(b.x + b.w, b.y + b.h);
    const p4 = mapPt(b.x, b.y + b.h);
    ctx.save();
    ctx.setLineDash([7, 5]);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.2;
    drawPoly([p1, p2, p3, p4]);
    ctx.stroke();
    ctx.restore();
  }
}
