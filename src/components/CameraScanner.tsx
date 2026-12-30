import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Cpu,
  FlipHorizontal2,
  Grid3X3,
  Loader2,
  Paintbrush,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
  Wand2,
  Zap,
} from 'lucide-react';
import { CubeState, generateScramble } from '../cube/cubeState';
import { CFOP_DEFAULT_CENTERS, COLORS, FACE_NAMES } from '../cube/types';
import type { ColorCode, FaceName } from '../cube/types';
import { validateCubeState } from '../cube/validator';
import {
  autoDeduceOrientationAndRepair,
  classifyAll54WithYoloFusion,
  classifyLiveRGB,
  inferFaceFromCenterRGB,
  rgbToLab,
  rotateFaceArray,
} from '../scanner/colorClassifier';
import type { LAB, RGB, YoloFaceHint } from '../scanner/colorClassifier';
import { maxFrameLabDelta, playShutterBeep, sample3x3Clean } from '../scanner/cvDetector';
import {
  detectCubeWithYolo,
  drawYoloOverlay,
  getLoadedYoloInfo,
  loadYoloSession,
  resetCubeTracker,
} from '../scanner/yoloDetector';
import type { YoloSessionInfo } from '../scanner/yoloDetector';
import { Cube3D } from './Cube3D';
import { CubeNet2D } from './CaseDiagrams';

interface CameraScannerProps {
  onCubeReady: (cube: CubeState, sourceLabel: string) => void;
}

const FACE_ORDER_DISPLAY: FaceName[] = ['F', 'R', 'B', 'L', 'U', 'D'];
const COLOR_CYCLE: ColorCode[] = ['W', 'Y', 'G', 'B', 'R', 'O'];

type InputTab = 'camera' | 'scramble' | 'manual';
type ScanEngine = 'yolo' | 'grid';

function faceFromColor(color: ColorCode): FaceName {
  for (const face of FACE_NAMES) {
    if (CFOP_DEFAULT_CENTERS[face] === color) return face;
  }
  return 'F';
}

/**
 * Computes minimum non-center sticker differences between two 9-sticker faces across all 4
 * rotations (0°/90°/180°/270°). Returns 0 when it is the exact same face pattern (just rotated),
 * or >= 1 when the user re-scrambled the cube or fixed a sticker!
 */
function minFaceRotationDiff(a: ColorCode[], b: ColorCode[]): number {
  if (a.length !== 9 || b.length !== 9) return 8;
  let minDiff = 8;
  for (let rot = 0; rot < 4; rot++) {
    const rb = rotateFaceArray(b, rot);
    let diff = 0;
    for (let i = 0; i < 9; i++) {
      if (i === 4) continue;
      if (a[i] !== rb[i]) diff++;
    }
    if (diff < minDiff) minDiff = diff;
  }
  return minDiff;
}

/**
 * Computes per-sticker temporal median RGB across multiple steady webcam frames
 * to cancel CMOS noise, 50/60Hz lamp flicker, and momentary specular glare spikes!
 */
function medianRgbAcrossFrames(frames: RGB[][], fallback: RGB[]): RGB[] {
  if (frames.length === 0) return fallback;
  if (frames.length === 1) return frames[0];
  const out: RGB[] = [];
  for (let i = 0; i < 9; i++) {
    const rs = frames.map((f) => f[i][0]).sort((a, b) => a - b);
    const gs = frames.map((f) => f[i][1]).sort((a, b) => a - b);
    const bs = frames.map((f) => f[i][2]).sort((a, b) => a - b);
    const mid = rs.length >> 1;
    out.push([rs[mid], gs[mid], bs[mid]]);
  }
  return out;
}

/**
 * Computes temporal consensus AI color + average confidence across multiple steady frames.
 */
function consensusYoloHint(frames: YoloFaceHint[], fallback: YoloFaceHint | null): YoloFaceHint | null {
  if (frames.length === 0) return fallback;
  const colors: Array<ColorCode | null> = [];
  const confs: number[] = [];
  for (let i = 0; i < 9; i++) {
    const scoreByColor = new Map<ColorCode, { sum: number; count: number }>();
    for (const f of frames) {
      const c = f.colors[i];
      if (!c) continue;
      const cur = scoreByColor.get(c) ?? { sum: 0, count: 0 };
      cur.sum += f.confs[i];
      cur.count += 1;
      scoreByColor.set(c, cur);
    }
    let bestC: ColorCode | null = null;
    let bestScore = -1;
    let bestAvg = 0;
    for (const [c, stat] of scoreByColor.entries()) {
      if (stat.sum > bestScore) {
        bestScore = stat.sum;
        bestC = c;
        bestAvg = stat.sum / stat.count;
      }
    }
    colors.push(bestC);
    confs.push(bestAvg);
  }
  return { colors, confs };
}

export const CameraScanner: React.FC<CameraScannerProps> = ({ onCubeReady }) => {
  const [tab, setTab] = useState<InputTab>('camera');
  const [stickers, setStickers] = useState<ColorCode[]>(() => CubeState.solvedCFOP().stickers);
  const [selectedPaint, setSelectedPaint] = useState<ColorCode>('W');

  // Camera & Canvas refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fullCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Real-time tracking refs (mutated inside async RAF/timer loop without re-renders)
  const prevRgbRef = useRef<RGB[]>([]);
  const prevColorsRef = useRef<ColorCode[]>([]);
  const recentColorFramesRef = useRef<ColorCode[][]>([]);
  const steadyRgbFramesRef = useRef<RGB[][]>([]);
  const steadyHintFramesRef = useRef<YoloFaceHint[]>([]);
  const lastCapturedFaceRef = useRef<FaceName | null>(null);
  const stableFramesRef = useRef<number>(0);
  const cooldownUntilRef = useRef<number>(0);
  const yoloSessionRef = useRef<YoloSessionInfo | null>(getLoadedYoloInfo());

  // Engine & Model loading state
  const [scanEngine, setScanEngine] = useState<ScanEngine>('yolo');
  const [yoloStatus, setYoloStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>(() =>
    getLoadedYoloInfo() ? 'ready' : 'idle'
  );
  const [yoloLoadPct, setYoloLoadPct] = useState<number>(() => (getLoadedYoloInfo() ? 100 : 0));
  const [yoloLoadDetail, setYoloLoadDetail] = useState<string>(() =>
    getLoadedYoloInfo() ? 'AI nhận diện sẵn sàng' : 'Chưa khởi tạo'
  );
  const [yoloError, setYoloError] = useState<string | null>(null);
  const [yoloStats, setYoloStats] = useState<{
    ms: number;
    matched: number;
    faceConf: number;
    locked: boolean;
    provider: 'webgpu' | 'wasm';
  }>({ ms: 0, matched: 0, faceConf: 0, locked: false, provider: 'wasm' });

  // Camera settings
  const [camActive, setCamActive] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const [mirrorView, setMirrorView] = useState(true);
  const [autoCapture, setAutoCapture] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [gridScalePct, setGridScalePct] = useState(52); // Used in fallback Fixed Grid mode

  // Free-order center inference OR manually locked face (for re-scanning a specific face!)
  const [lockedFace, setLockedFace] = useState<FaceName | null>(null);
  const [detectedFace, setDetectedFace] = useState<FaceName>('F');

  // Live sampling & capture progress
  const [livePreview, setLivePreview] = useState<ColorCode[]>(Array(9).fill('G'));
  const [liveRgb, setLiveRgb] = useState<RGB[]>([]);
  const [liveYoloHint, setLiveYoloHint] = useState<YoloFaceHint | null>(null);
  const [stabilityPct, setStabilityPct] = useState(0);
  const [flashSuccess, setFlashSuccess] = useState(false);
  const [cooldownActive, setCooldownActive] = useState(false);
  const [capturedFaces, setCapturedFaces] = useState<Partial<Record<FaceName, RGB[]>>>({});
  const [capturedColors, setCapturedColors] = useState<Partial<Record<FaceName, ColorCode[]>>>({});
  const [capturedYoloHints, setCapturedYoloHints] = useState<Partial<Record<FaceName, YoloFaceHint>>>({});
  const [overwritingFace, setOverwritingFace] = useState(false);
  const [suspectIndices, setSuspectIndices] = useState<number[]>([]);
  const [repairBanner, setRepairBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // Scramble tab state
  const [scrambleText, setScrambleText] = useState<string>(
    "R U2 B' D2 F R2 D2 B2 L2 F' R2 U' L' D2 U' F' D R' U2 F"
  );
  const [wcaOrientation, setWcaOrientation] = useState(true);

  const scannedFacesList = useMemo(
    () => FACE_ORDER_DISPLAY.filter((f) => Boolean(capturedFaces[f])),
    [capturedFaces]
  );
  const missingFacesList = useMemo(
    () => FACE_ORDER_DISPLAY.filter((f) => !capturedFaces[f]),
    [capturedFaces]
  );
  const scannedCount = scannedFacesList.length;

  // Build room-calibrated LAB prototypes from all already-captured center stickers!
  const knownProtos = useMemo(() => {
    const p: Partial<Record<ColorCode, LAB>> = {};
    for (const face of FACE_NAMES) {
      const rgbArr = capturedFaces[face];
      if (rgbArr && rgbArr[4]) {
        p[CFOP_DEFAULT_CENTERS[face]] = rgbToLab(rgbArr[4]);
      }
    }
    return p;
  }, [capturedFaces]);

  const ensureYoloLoaded = useCallback(async () => {
    if (yoloSessionRef.current) {
      setYoloStatus('ready');
      setYoloLoadPct(100);
      return yoloSessionRef.current;
    }
    setYoloStatus('loading');
    setYoloError(null);
    try {
      const info = await loadYoloSession((pct, detail) => {
        setYoloLoadPct(pct);
        setYoloLoadDetail(detail);
      });
      yoloSessionRef.current = info;
      setYoloStatus('ready');
      setYoloStats((prev) => ({ ...prev, provider: info.provider }));
      return info;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setYoloStatus('error');
      setYoloError(`Không khởi chạy được AI nhận diện (${msg}). Bạn có thể chuyển sang Khung cố định.`);
      return null;
    }
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCamActive(false);
    setStabilityPct(0);
    stableFramesRef.current = 0;
    recentColorFramesRef.current = [];
    steadyRgbFramesRef.current = [];
    steadyHintFramesRef.current = [];
    lastCapturedFaceRef.current = null;
    resetCubeTracker();
    const ov = overlayCanvasRef.current;
    if (ov) {
      const ctx = ov.getContext('2d');
      ctx?.clearRect(0, 0, ov.width, ov.height);
    }
  }, []);

  const startCamera = useCallback(async () => {
    setCamError(null);
    // Start loading YOLOv8n-OBB in parallel with camera permission prompt!
    if (scanEngine === 'yolo' && !yoloSessionRef.current) {
      void ensureYoloLoaded();
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      stableFramesRef.current = 0;
      prevRgbRef.current = [];
      prevColorsRef.current = [];
      recentColorFramesRef.current = [];
      steadyRgbFramesRef.current = [];
      steadyHintFramesRef.current = [];
      lastCapturedFaceRef.current = null;
      resetCubeTracker();
      cooldownUntilRef.current = performance.now() + 700;
      setCamActive(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCamError(
        `Không thể mở camera (${msg}). Hãy cấp quyền Camera cho trình duyệt hoặc chuyển sang tab Scramble / Tô màu.`
      );
      setCamActive(false);
    }
  }, [scanEngine, ensureYoloLoaded]);

  useEffect(() => () => stopCamera(), [stopCamera]);

  // If user switches back to YOLO while camera is already running, load model automatically
  useEffect(() => {
    if (camActive && scanEngine === 'yolo' && yoloStatus === 'idle') {
      void ensureYoloLoaded();
    }
  }, [camActive, scanEngine, yoloStatus, ensureYoloLoaded]);

  /**
   * Runs Dual-Fusion (AI neural hints + 6-Center CIELAB 2-opt + 4,096-rotation Parity Solver)!
   * When overwriting faces from a new scramble partway through (so parity doesn't match the old faces yet),
   * preserves the user's fresh face update visually on 3D/2D instead of clobbering it with stale faces!
   */
  const finalizeAll6Faces = useCallback(
    (
      allCaptured: Record<FaceName, RGB[]>,
      allYoloHints: Partial<Record<FaceName, YoloFaceHint>>,
      fallbackStickers?: ColorCode[],
      overwrittenFace?: FaceName
    ) => {
      const repaired = classifyAll54WithYoloFusion(
        allCaptured,
        Object.keys(allYoloHints).length > 0 ? allYoloHints : undefined,
        CFOP_DEFAULT_CENTERS
      );

      if (repaired.valid) {
        setStickers(repaired.stickers);
        setSuspectIndices([]);
        const syncedColors: Partial<Record<FaceName, ColorCode[]>> = {};
        FACE_NAMES.forEach((f, fi) => {
          syncedColors[f] = repaired.stickers.slice(fi * 9, fi * 9 + 9);
        });
        setCapturedColors(syncedColors);
        setRepairBanner({ ok: true, text: repaired.message });
        if (soundEnabled) playShutterBeep(true);
      } else if (fallbackStickers && overwrittenFace) {
        setStickers(fallbackStickers);
        setSuspectIndices([]);
        setRepairBanner({
          ok: false,
          text: `🔄 Đã ghi đè mặt tâm ${COLORS[CFOP_DEFAULT_CENTERS[overwrittenFace]].nameVi} (${overwrittenFace}) — tiếp tục đưa các mặt khác đã thay đổi vào cam để cập nhật hết!`,
        });
        if (soundEnabled) playShutterBeep(false);
      } else {
        setStickers(repaired.stickers);
        setSuspectIndices(repaired.suspectIndices);
        setRepairBanner({ ok: false, text: repaired.message });
        if (soundEnabled) playShutterBeep(false);
      }
    },
    [soundEnabled]
  );

  /**
   * Commits (or overwrites!) a captured 9-sticker face for `targetFace`.
   */
  const commitFaceCapture = useCallback(
    (
      targetFace: FaceName,
      rgbs: RGB[],
      classifiedPreview: ColorCode[],
      yoloHint: YoloFaceHint | null
    ) => {
      const wasAlreadyCaptured = Boolean(capturedFaces[targetFace]);
      const normalizedFaceCols: ColorCode[] = classifiedPreview.map((c, i) =>
        i === 4 ? CFOP_DEFAULT_CENTERS[targetFace] : c
      );

      const nextCaptured: Partial<Record<FaceName, RGB[]>> = {
        ...capturedFaces,
        [targetFace]: rgbs,
      };
      const nextColors: Partial<Record<FaceName, ColorCode[]>> = {
        ...capturedColors,
        [targetFace]: normalizedFaceCols,
      };
      const nextHints: Partial<Record<FaceName, YoloFaceHint>> = yoloHint
        ? { ...capturedYoloHints, [targetFace]: yoloHint }
        : { ...capturedYoloHints };

      setCapturedFaces(nextCaptured);
      setCapturedColors(nextColors);
      setCapturedYoloHints(nextHints);

      // Update live stickers immediately for instant 2D/3D visual feedback
      const fi = FACE_NAMES.indexOf(targetFace);
      const nextStickers = stickers.slice();
      for (let i = 0; i < 9; i++) {
        nextStickers[fi * 9 + i] = normalizedFaceCols[i];
      }

      // Flash + short cooldown (immediately released early if user rotates to a different face!)
      setFlashSuccess(true);
      setTimeout(() => setFlashSuccess(false), 280);
      stableFramesRef.current = 0;
      recentColorFramesRef.current = [];
      steadyRgbFramesRef.current = [];
      steadyHintFramesRef.current = [];
      lastCapturedFaceRef.current = targetFace;
      setStabilityPct(0);
      setOverwritingFace(false);
      cooldownUntilRef.current = performance.now() + 1150;
      setCooldownActive(true);
      setTimeout(() => setCooldownActive(false), 1150);

      if (lockedFace === targetFace) {
        setLockedFace(null);
      }

      const allSixReady = FACE_NAMES.every((f) => Boolean(nextCaptured[f]));
      if (allSixReady) {
        finalizeAll6Faces(
          nextCaptured as Record<FaceName, RGB[]>,
          nextHints,
          wasAlreadyCaptured ? nextStickers : undefined,
          wasAlreadyCaptured ? targetFace : undefined
        );
      } else {
        setStickers(nextStickers);
        if (wasAlreadyCaptured) {
          setRepairBanner({
            ok: true,
            text: `🔄 Đã ghi đè mặt tâm ${COLORS[CFOP_DEFAULT_CENTERS[targetFace]].nameVi} (${targetFace})!`,
          });
        }
        if (soundEnabled) playShutterBeep(false);
      }
    },
    [
      capturedFaces,
      capturedColors,
      capturedYoloHints,
      stickers,
      lockedFace,
      finalizeAll6Faces,
      soundEnabled,
    ]
  );

  const manualCaptureNow = useCallback(() => {
    if (!camActive || liveRgb.length !== 9) return;
    const target = lockedFace ?? detectedFace;
    commitFaceCapture(target, liveRgb, livePreview, liveYoloHint);
  }, [camActive, liveRgb, lockedFace, detectedFace, commitFaceCapture, livePreview, liveYoloHint]);

  // =========================================================================
  // MAIN NON-OVERLAPPING REAL-TIME LOOP: YOLOv8n-OBB AI OR FIXED GRID FALLBACK
  // =========================================================================
  useEffect(() => {
    if (!camActive || tab !== 'camera') return;

    let cancelled = false;
    let timerId = 0;

    const REQUIRED_YOLO_STABLE = 4; // ~0.40–0.55s snappy lock in AI mode
    const REQUIRED_GRID_STABLE = 6; // ~0.60s steady lock in Manual Grid mode

    const tick = async () => {
      if (cancelled) return;

      const video = videoRef.current;
      const fullCanvas = fullCanvasRef.current;
      const overlayCanvas = overlayCanvasRef.current;

      if (!video || !fullCanvas || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
        timerId = window.setTimeout(tick, 120);
        return;
      }

      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (fullCanvas.width !== vw || fullCanvas.height !== vh) {
        fullCanvas.width = vw;
        fullCanvas.height = vh;
      }
      const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
      if (!fullCtx) {
        timerId = window.setTimeout(tick, 120);
        return;
      }

      // Always draw un-mirrored physical video coordinates so cube chirality stays 100% WCA accurate!
      fullCtx.drawImage(video, 0, 0, vw, vh);

      // -----------------------------------------------------------------
      // MODE A: REAL-TIME YOLOv8n-OBB OBJECT DETECTION (Hold cube anywhere!)
      // -----------------------------------------------------------------
      if (scanEngine === 'yolo') {
        const sessionInfo = yoloSessionRef.current;
        if (!sessionInfo) {
          // Model still downloading/initializing -> clear overlay and wait smoothly
          if (overlayCanvas) {
            const ovCtx = overlayCanvas.getContext('2d');
            ovCtx?.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
          }
          timerId = window.setTimeout(tick, 150);
          return;
        }

        try {
          const yoloRes = await detectCubeWithYolo(sessionInfo, fullCanvas, fullCtx);
          if (cancelled) return;

          setYoloStats({
            ms: Math.round(yoloRes.inferenceMs),
            matched: yoloRes.matchedStickerCount,
            faceConf: yoloRes.cubeFaceConfidence,
            locked: yoloRes.locked,
            provider: yoloRes.provider,
          });

          let activeFace: FaceName = lockedFace ?? detectedFace;
          let liveCols: ColorCode[] = livePreview;
          let rgbs: RGB[] = [];
          let yoloHint: YoloFaceHint | null = null;
          let alreadyDone = false;

          if (yoloRes.grid && yoloRes.grid.length === 9) {
            rgbs = yoloRes.grid.map((c) => c.rgb);

            // Infer active face from center sticker with GAN/MoYu/QiYi logo immunity!
            // Outer-ring RGB already avoids the central brand logo; if outer ring is White -> always 'W' (face D)!
            const centerCell = yoloRes.grid[4];
            if (!lockedFace) {
              const outerRingInferred = inferFaceFromCenterRGB(centerCell.rgb, knownProtos);
              if (centerCell.whiteLogoOverride || outerRingInferred.color === 'W') {
                activeFace = 'D'; // White center (CFOP bottom)
              } else if (centerCell.yoloColor && centerCell.yoloConf >= 0.55) {
                activeFace = faceFromColor(centerCell.yoloColor);
              } else {
                activeFace = outerRingInferred.face;
              }
            } else {
              activeFace = lockedFace;
            }
            setDetectedFace(activeFace);

            // Shade-adaptive color fusion:
            // Once >= 4 real centers from THIS cube are scanned (handles Pastel/Macaron/Neon/Custom shades!),
            // prefer room-calibrated CIELAB prototypes from the user's own cube; before 4 centers, trust AI!
            const knownCount = Object.keys(knownProtos).length;
            const rawCols: ColorCode[] = yoloRes.grid.map((cell, idx) => {
              if (idx === 4) return CFOP_DEFAULT_CENTERS[activeFace];
              if (knownCount >= 4) {
                return classifyLiveRGB(cell.rgb, knownProtos);
              }
              if (cell.yoloColor && cell.yoloConf >= 0.5) return cell.yoloColor;
              return classifyLiveRGB(cell.rgb, knownProtos);
            });

            // 3-frame temporal majority vote suppresses 1-frame specular flicker so lock stays super responsive!
            const history = recentColorFramesRef.current;
            history.push(rawCols);
            if (history.length > 3) history.shift();
            liveCols = rawCols.map((fallback, idx) => {
              if (idx === 4) return CFOP_DEFAULT_CENTERS[activeFace];
              const counts: Partial<Record<ColorCode, number>> = {};
              let best = fallback;
              let bestN = 0;
              for (const frame of history) {
                const c = frame[idx];
                const n = (counts[c] ?? 0) + 1;
                counts[c] = n;
                if (n > bestN) {
                  bestN = n;
                  best = c;
                }
              }
              return best;
            });

            yoloHint = {
              colors: yoloRes.grid.map((c) => c.yoloColor),
              confs: yoloRes.grid.map((c) => c.yoloConf),
            };

            setLiveRgb(rgbs);
            setLivePreview(liveCols);
            setLiveYoloHint(yoloHint);

            // Smart Auto-Overwrite: if this face was already scanned BEFORE, compare live pattern vs stored
            // across all 4 rotations! If unchanged -> skip spam-recapture; if CHANGED (e.g. re-scrambled!)
            // -> automatically allow overwrite!
            const savedCols = capturedColors[activeFace];
            const patternChanged =
              Boolean(savedCols) && minFaceRotationDiff(liveCols, savedCols!) >= 1;
            const isOverwriteMode =
              Boolean(savedCols) && (lockedFace === activeFace || patternChanged);
            alreadyDone = Boolean(savedCols) && !isOverwriteMode;
            setOverwritingFace(isOverwriteMode);

            const requiredFrames = isOverwriteMode ? REQUIRED_YOLO_STABLE + 1 : REQUIRED_YOLO_STABLE;

            // Hands-Free Auto-Capture (immediately releases cooldown if user already rotated to a NEW face!)
            const now = performance.now();
            const switchedToNewFace =
              lastCapturedFaceRef.current !== null && activeFace !== lastCapturedFaceRef.current;
            if (switchedToNewFace && now < cooldownUntilRef.current) {
              cooldownUntilRef.current = now;
              setCooldownActive(false);
            }
            const inCooldown = now < cooldownUntilRef.current;

            if (!autoCapture || inCooldown || alreadyDone || !yoloRes.locked) {
              stableFramesRef.current = Math.max(0, stableFramesRef.current - 1);
              if (stableFramesRef.current === 0) {
                steadyRgbFramesRef.current = [];
                steadyHintFramesRef.current = [];
              }
              setStabilityPct(Math.round((stableFramesRef.current / requiredFrames) * 100));
              prevRgbRef.current = rgbs;
              prevColorsRef.current = liveCols;
            } else {
              const sameCount =
                prevColorsRef.current.length === 9
                  ? prevColorsRef.current.filter((c, i) => c === liveCols[i]).length
                  : 0;
              const labDelta = maxFrameLabDelta(prevRgbRef.current, rgbs);

              // Overwrite requires strict 9/9 steady agreement so 1-frame glare never overwrites a good face
              const frameSteady = isOverwriteMode
                ? sameCount === 9 && labDelta < 18
                : (sameCount >= 8 && labDelta < 20) || labDelta < 13;

              if (frameSteady) {
                stableFramesRef.current = Math.min(requiredFrames, stableFramesRef.current + 1);
                steadyRgbFramesRef.current.push(rgbs);
                if (yoloHint) steadyHintFramesRef.current.push(yoloHint);
              } else {
                stableFramesRef.current = Math.max(0, stableFramesRef.current - 1);
                if (stableFramesRef.current === 0) {
                  steadyRgbFramesRef.current = [];
                  steadyHintFramesRef.current = [];
                }
              }

              prevRgbRef.current = rgbs;
              prevColorsRef.current = liveCols;

              const pct = Math.round((stableFramesRef.current / requiredFrames) * 100);
              setStabilityPct(pct);

              if (stableFramesRef.current >= requiredFrames) {
                // Fuse all accumulated steady frames via per-channel temporal median RGB + consensus AI votes!
                const fusedRgbs = medianRgbAcrossFrames(steadyRgbFramesRef.current, rgbs);
                const fusedHint = consensusYoloHint(steadyHintFramesRef.current, yoloHint);
                commitFaceCapture(activeFace, fusedRgbs, liveCols, fusedHint);
              }
            }
          } else {
            stableFramesRef.current = 0;
            recentColorFramesRef.current = [];
            steadyRgbFramesRef.current = [];
            steadyHintFramesRef.current = [];
            setStabilityPct(0);
            setOverwritingFace(false);
          }

          // Render pixel-accurate rotated polygons directly onto overlay canvas!
          if (overlayCanvas) {
            const faceColor = CFOP_DEFAULT_CENTERS[activeFace];
            const overlayReq =
              Boolean(capturedColors[activeFace]) && !alreadyDone
                ? REQUIRED_YOLO_STABLE + 1
                : REQUIRED_YOLO_STABLE;
            drawYoloOverlay(overlayCanvas, {
              videoW: vw,
              videoH: vh,
              mirrorView,
              result: yoloRes,
              liveColors: liveCols,
              detectedFaceLabel: lockedFace
                ? `Khóa: ${lockedFace}`
                : Boolean(capturedColors[activeFace]) && !alreadyDone
                ? `Ghi đè ${COLORS[faceColor].nameVi} (${activeFace})`
                : `Tâm ${COLORS[faceColor].nameVi} (${activeFace})`,
              detectedFaceColor: faceColor,
              alreadyScanned: alreadyDone,
              stabilityPct: Math.round((stableFramesRef.current / overlayReq) * 100),
            });
          }
        } catch (err) {
          console.error('YOLO frame error:', err);
        }

        // Aim for snappy real-time loop (~30ms breathing room for browser paint)
        timerId = window.setTimeout(tick, 30);
        return;
      }

      // -----------------------------------------------------------------
      // MODE B: FIXED ADJUSTABLE 3x3 GRID FALLBACK (Zero-ML ultra-light mode)
      // -----------------------------------------------------------------
      if (overlayCanvas) {
        const ovCtx = overlayCanvas.getContext('2d');
        ovCtx?.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
      }

      const size = Math.min(vw, vh) * (gridScalePct / 100);
      const roiX = (vw - size) / 2;
      const roiY = (vh - size) / 2;
      const { rgbs, avgVariance } = sample3x3Clean(fullCtx, roiX, roiY, size);
      setLiveRgb(rgbs);
      setLiveYoloHint(null);

      const inferred = inferFaceFromCenterRGB(rgbs[4], knownProtos);
      const activeFace: FaceName = lockedFace ?? inferred.face;
      setDetectedFace(activeFace);

      const classified = rgbs.map((rgb, idx) =>
        idx === 4 ? CFOP_DEFAULT_CENTERS[activeFace] : classifyLiveRGB(rgb, knownProtos)
      );
      setLivePreview(classified);

      const now = performance.now();
      const switchedToNewFace =
        lastCapturedFaceRef.current !== null && activeFace !== lastCapturedFaceRef.current;
      if (switchedToNewFace && now < cooldownUntilRef.current) {
        cooldownUntilRef.current = now;
        setCooldownActive(false);
      }
      const inCooldown = now < cooldownUntilRef.current;

      const savedGridCols = capturedColors[activeFace];
      const gridChanged =
        Boolean(savedGridCols) && minFaceRotationDiff(classified, savedGridCols!) >= 1;
      const isGridOverwrite =
        Boolean(savedGridCols) && (lockedFace === activeFace || gridChanged);
      const alreadyDone = Boolean(savedGridCols) && !isGridOverwrite;
      setOverwritingFace(isGridOverwrite);

      if (!autoCapture || inCooldown || alreadyDone) {
        stableFramesRef.current = 0;
        steadyRgbFramesRef.current = [];
        setStabilityPct(0);
        prevRgbRef.current = rgbs;
      } else {
        const delta = maxFrameLabDelta(prevRgbRef.current, rgbs);
        prevRgbRef.current = rgbs;
        if (avgVariance < 36 && delta < 11.5) {
          stableFramesRef.current = Math.min(REQUIRED_GRID_STABLE, stableFramesRef.current + 1);
          steadyRgbFramesRef.current.push(rgbs);
        } else {
          stableFramesRef.current = Math.max(0, stableFramesRef.current - 2);
          if (stableFramesRef.current === 0) steadyRgbFramesRef.current = [];
        }
        const pct = Math.round((stableFramesRef.current / REQUIRED_GRID_STABLE) * 100);
        setStabilityPct(pct);
        if (stableFramesRef.current >= REQUIRED_GRID_STABLE) {
          const fusedRgbs = medianRgbAcrossFrames(steadyRgbFramesRef.current, rgbs);
          commitFaceCapture(activeFace, fusedRgbs, classified, null);
        }
      }

      timerId = window.setTimeout(tick, 100);
    };

    timerId = window.setTimeout(tick, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [
    camActive,
    tab,
    scanEngine,
    gridScalePct,
    mirrorView,
    knownProtos,
    lockedFace,
    detectedFace,
    livePreview,
    capturedFaces,
    capturedColors,
    autoCapture,
    commitFaceCapture,
  ]);

  // Optional Space/Enter manual capture shortcut
  useEffect(() => {
    if (!camActive || tab !== 'camera') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        manualCaptureNow();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [camActive, tab, manualCaptureNow]);

  const handleAutoRepairNow = () => {
    if (scannedCount === 6) {
      finalizeAll6Faces(capturedFaces as Record<FaceName, RGB[]>, capturedYoloHints);
    } else {
      const res = autoDeduceOrientationAndRepair(stickers, []);
      setStickers(res.stickers);
      setSuspectIndices(res.valid ? [] : res.suspectIndices);
      setRepairBanner({ ok: res.valid, text: res.message });
    }
  };

  const resetAllScans = () => {
    setCapturedFaces({});
    setCapturedColors({});
    setCapturedYoloHints({});
    setLockedFace(null);
    setOverwritingFace(false);
    setSuspectIndices([]);
    setRepairBanner(null);
    setStickers(CubeState.solvedCFOP().stickers);
    stableFramesRef.current = 0;
    recentColorFramesRef.current = [];
    steadyRgbFramesRef.current = [];
    steadyHintFramesRef.current = [];
    lastCapturedFaceRef.current = null;
    setStabilityPct(0);
  };

  const applyScrambleToState = (alg: string, isWca = wcaOrientation) => {
    const base = isWca ? CubeState.solvedWCA() : CubeState.solvedCFOP();
    base.applyAlg(alg);
    if (isWca) base.applyAlg('z2');
    setStickers(base.stickers);
    setRepairBanner(null);
  };

  const handleRandomScramble = () => {
    const sc = generateScramble(20);
    setScrambleText(sc);
    applyScrambleToState(sc, wcaOrientation);
  };

  const handleStickerPaint = (idx: number) => {
    if (idx % 9 === 4) return;
    const next = stickers.slice();
    if (next[idx] === selectedPaint) {
      const ci = COLOR_CYCLE.indexOf(next[idx]);
      next[idx] = COLOR_CYCLE[(ci + 1) % COLOR_CYCLE.length];
    } else {
      next[idx] = selectedPaint;
    }
    setStickers(next);
    setSuspectIndices((prev) => prev.filter((s) => s !== idx));
  };

  const cubeState = useMemo(() => new CubeState(stickers), [stickers]);
  const validation = useMemo(() => validateCubeState(cubeState), [cubeState]);

  const handleSolveNow = () => {
    if (!validation.valid) return;
    stopCamera();
    const label =
      tab === 'camera'
        ? scanEngine === 'yolo'
          ? 'Quét Camera AI'
          : 'Quét Camera Khung lưới'
        : tab === 'scramble'
        ? `Scramble: ${scrambleText.trim().slice(0, 32)}`
        : 'Tô màu thủ công';
    onCubeReady(cubeState.clone(), label);
  };

  const activeFaceColor = CFOP_DEFAULT_CENTERS[lockedFace ?? detectedFace];
  const isCurrentFaceAlreadyDone =
    Boolean(capturedFaces[detectedFace]) && lockedFace !== detectedFace && !overwritingFace;

  const livePromptText = !camActive
    ? ''
    : scanEngine === 'yolo' && yoloStatus === 'loading'
    ? `⏳ ${yoloLoadDetail}`
    : cooldownActive
    ? '✓ Đã cập nhật! Xoay Rubik sang mặt khác...'
    : scanEngine === 'yolo' && !yoloStats.locked
    ? scannedCount === 6 && !lockedFace
      ? '🎉 Đủ 6/6 mặt! Đưa mặt mới sau khi xáo lại vào cam để tự ghi đè, hoặc bấm Giải ngay.'
      : '👋 Giơ cục Rubik lên trước camera ở BẤT KỲ ĐÂU — AI sẽ tự tìm mặt & 9 ô màu!'
    : overwritingFace
    ? `🔄 Phát hiện mặt tâm ${COLORS[activeFaceColor].nameVi} đã thay đổi — giữ yên để tự ghi đè... ${stabilityPct}%`
    : isCurrentFaceAlreadyDone
    ? scannedCount === 6
      ? `✓ Đủ 6/6 mặt (mặt ${COLORS[activeFaceColor].nameVi} giống lần quét cũ) — xáo mới rồi giơ lên sẽ tự ghi đè!`
      : `✓ Mặt tâm ${COLORS[activeFaceColor].nameVi} đã quét xong — hãy xoay sang mặt còn thiếu (${missingFacesList
          .map((f) => COLORS[CFOP_DEFAULT_CENTERS[f]].nameVi)
          .join(', ')})`
    : stabilityPct > 15
    ? `Giữ yên mặt tâm ${COLORS[activeFaceColor].nameVi} (${lockedFace ?? detectedFace})... ${stabilityPct}%`
    : lockedFace
    ? `Đang khóa quét lại mặt ${lockedFace} (tâm ${COLORS[CFOP_DEFAULT_CENTERS[lockedFace]].nameVi}) — giữ yên để ghi đè`
    : `Đã khóa mặt tâm ${COLORS[activeFaceColor].nameVi} — giữ yên ~0.5s để tự chụp!`;

  return (
    <div className="space-y-5">
      {/* Top Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111622] border border-slate-800/90 rounded-2xl p-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setTab('camera')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all cursor-pointer ${
              tab === 'camera'
                ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
                : 'text-slate-300 hover:bg-slate-800/80'
            }`}
          >
            <ScanLine className="w-4 h-4" />
            Quét Camera AI
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              setTab('scramble');
            }}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all cursor-pointer ${
              tab === 'scramble'
                ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
                : 'text-slate-300 hover:bg-slate-800/80'
            }`}
          >
            <Shuffle className="w-4 h-4" />
            Nhập / Random Scramble
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              setTab('manual');
            }}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all cursor-pointer ${
              tab === 'manual'
                ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
                : 'text-slate-300 hover:bg-slate-800/80'
            }`}
          >
            <Paintbrush className="w-4 h-4" />
            Tô màu thủ công
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            const sc = generateScramble(20);
            setScrambleText(sc);
            const c = CubeState.solvedWCA().applyAlg(sc).applyAlg('z2');
            setStickers(c.stickers);
            onCubeReady(c, `Scramble nhanh: ${sc.slice(0, 26)}...`);
          }}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 transition-colors cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Thử giải ngay 1 cục ngẫu nhiên
        </button>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: YOLOv8-OBB Camera / Scramble / Manual */}
        <div className="lg:col-span-7 space-y-4">
          {tab === 'camera' && (
            <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-3.5">
              {/* Top Engine Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0b0e14] border border-slate-800 rounded-xl px-3.5 py-2.5">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-100">
                    <Cpu className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>
                      {scanEngine === 'yolo'
                        ? 'Quét Rubik bằng AI — Giơ Rubik lên ở bất kỳ đâu!'
                        : 'Chế độ Khung lưới cố định (Nhẹ máy)'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {scanEngine === 'yolo'
                      ? 'AI chạy 100% trên trình duyệt — tự phát hiện khối Rubik dù cầm nghiêng, lọc mặt hông, đọc 9 ô màu & tự xoay khớp 4,096 chiều Parity!'
                      : 'Căn mặt Rubik vào khung 3×3 ở giữa màn hình và giữ yên ~0.8s để tự động chụp.'}
                  </p>
                </div>
                {scannedCount > 0 && (
                  <button
                    type="button"
                    onClick={resetAllScans}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-300 shrink-0 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Quét lại 0/6
                  </button>
                )}
              </div>

              {/* YOLO Loading Progress Bar (shown while downloading/initializing 12MB ONNX model) */}
              {scanEngine === 'yolo' && yoloStatus === 'loading' && (
                <div className="bg-cyan-500/10 border border-cyan-500/35 rounded-xl px-3.5 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-cyan-200">
                    <span className="flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                      {yoloLoadDetail}
                    </span>
                    <span className="font-mono">{yoloLoadPct}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-900 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-200"
                      style={{ width: `${yoloLoadPct}%` }}
                    />
                  </div>
                </div>
              )}

              {yoloError && scanEngine === 'yolo' && (
                <div className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/35 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span>{yoloError}</span>
                  <button
                    type="button"
                    onClick={() => setScanEngine('grid')}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-bold shrink-0 cursor-pointer"
                  >
                    Dùng Khung cố định
                  </button>
                </div>
              )}

              {/* Live Camera Viewport with Pixel-Accurate YOLOv8-OBB Overlay Canvas */}
              <div className="relative aspect-[4/3] w-full bg-[#070a10] rounded-2xl overflow-hidden border border-slate-800 flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`absolute inset-0 w-full h-full object-cover ${
                    mirrorView ? 'scale-x-[-1]' : ''
                  } ${camActive ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
                />
                <canvas ref={fullCanvasRef} className="hidden" />

                {/* Live YOLOv8-OBB Rotated Bounding Box & Sticker Detection Canvas Overlay */}
                <canvas
                  ref={overlayCanvasRef}
                  className={`pointer-events-none absolute inset-0 w-full h-full z-10 ${
                    camActive && scanEngine === 'yolo' ? 'opacity-100' : 'opacity-0'
                  }`}
                />

                {/* Capture flash feedback */}
                {flashSuccess && (
                  <div className="pointer-events-none absolute inset-0 z-30 bg-emerald-400/35 border-4 border-emerald-400 rounded-2xl transition-opacity" />
                )}

                {camActive ? (
                  <>
                    {/* Fallback Fixed 3x3 Reticle (ONLY shown when user switches to Fixed Grid mode!) */}
                    {scanEngine === 'grid' && (
                      <div
                        className="pointer-events-none absolute z-10"
                        style={{
                          width: `${gridScalePct * 0.75}%`,
                          aspectRatio: '1 / 1',
                        }}
                      >
                        <div
                          className={`w-full h-full grid grid-cols-3 grid-rows-3 gap-1.5 p-1.5 rounded-2xl border-2 shadow-[0_0_0_9999px_rgba(6,9,15,0.42)] ${
                            stabilityPct >= 60 ? 'border-emerald-400' : 'border-cyan-400'
                          }`}
                        >
                          {Array.from({ length: 9 }, (_, visualIdx) => {
                            const r = Math.floor(visualIdx / 3);
                            const c = visualIdx % 3;
                            const sampleIdx = r * 3 + (mirrorView ? 2 - c : c);
                            const col = livePreview[sampleIdx] ?? activeFaceColor;
                            const isCenter = visualIdx === 4;
                            return (
                              <div
                                key={visualIdx}
                                className={`rounded-lg border flex items-center justify-center ${
                                  isCenter ? 'border-cyan-300' : 'border-white/35'
                                }`}
                                style={{ backgroundColor: `${COLORS[col].hex}28` }}
                              >
                                <span
                                  className={`${
                                    isCenter ? 'w-5 h-5' : 'w-4 h-4'
                                  } rounded-full border-2 border-slate-950 shadow`}
                                  style={{ backgroundColor: COLORS[col].hex }}
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Top-left AI Telemetry Pill */}
                    <div className="absolute top-2.5 left-2.5 z-20 flex items-center gap-2 bg-slate-950/85 backdrop-blur px-2.5 py-1 rounded-full text-[11px] font-bold text-cyan-200 border border-cyan-500/40">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          scanEngine === 'yolo'
                            ? yoloStatus !== 'ready'
                              ? 'bg-amber-400 animate-ping'
                              : yoloStats.locked
                              ? 'bg-emerald-400 animate-pulse'
                              : 'bg-cyan-400'
                            : 'bg-emerald-400'
                        }`}
                      />
                      <span>
                        {scanEngine === 'yolo'
                          ? yoloStatus !== 'ready'
                            ? `Đang tải AI (${yoloLoadPct}%)`
                            : yoloStats.locked
                            ? `AI Đã khóa · ${yoloStats.matched}/9 ô · ${yoloStats.ms}ms`
                            : `AI đang tìm Rubik · ${yoloStats.ms}ms`
                          : `Khung cố định (${gridScalePct}%)`}
                      </span>
                    </div>

                    {/* Top-right Missing Faces Pill */}
                    <div className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5 bg-slate-950/85 backdrop-blur px-2.5 py-1 rounded-full text-[11px] font-bold border border-slate-700/80">
                      <span className="text-slate-300">{scannedCount}/6</span>
                      {missingFacesList.length > 0 ? (
                        <div className="flex items-center gap-1 pl-1 border-l border-slate-700">
                          <span className="text-[10px] text-slate-400">Thiếu:</span>
                          {missingFacesList.map((f) => (
                            <span
                              key={f}
                              title={`Còn thiếu mặt ${COLORS[CFOP_DEFAULT_CENTERS[f]].nameVi}`}
                              className="w-3 h-3 rounded-sm border border-white/40"
                              style={{ backgroundColor: COLORS[CFOP_DEFAULT_CENTERS[f]].hex }}
                            />
                          ))}
                        </div>
                      ) : (
                        <span className="text-emerald-300">Đủ 6 mặt ✓</span>
                      )}
                    </div>

                    {/* Live Mini 3x3 Extracted Face HUD (bottom-right when YOLO locks onto cube!) */}
                    {scanEngine === 'yolo' && yoloStats.locked && (
                      <div className="pointer-events-none absolute bottom-12 right-3 z-20 bg-slate-950/88 backdrop-blur-md border border-cyan-400/45 rounded-xl p-2 shadow-xl flex flex-col items-center gap-1">
                        <span className="text-[9px] font-bold uppercase tracking-wider text-cyan-300">
                          Mặt {lockedFace ?? detectedFace}
                        </span>
                        <div className="grid grid-cols-3 gap-0.5">
                          {livePreview.map((col, idx) => (
                            <span
                              key={idx}
                              className={`w-4 h-4 rounded-[3px] border ${
                                idx === 4 ? 'border-cyan-300' : 'border-black/40'
                              }`}
                              style={{ backgroundColor: COLORS[col].hex }}
                            />
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Bottom Dynamic Smart Status Bar */}
                    <div className="pointer-events-none absolute bottom-2.5 inset-x-3 z-20 flex justify-center">
                      <div
                        className={`px-3.5 py-1.5 rounded-full backdrop-blur-md border text-[11px] font-bold shadow-lg text-center ${
                          cooldownActive || scannedCount === 6
                            ? 'bg-emerald-950/88 border-emerald-400/50 text-emerald-200'
                            : stabilityPct > 15
                            ? 'bg-cyan-950/90 border-cyan-400/60 text-cyan-100'
                            : 'bg-slate-950/85 border-slate-700/80 text-slate-200'
                        }`}
                      >
                        {livePromptText}
                      </div>
                    </div>
                  </>
                ) : (
                  /* Camera OFF Hero Launch State */
                  <div className="relative z-10 text-center px-6 py-8 space-y-4 max-w-md">
                    <div className="flex items-center justify-center">
                      <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shadow-lg shadow-cyan-500/10">
                        <Cpu className="w-7 h-7" />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <p className="text-base font-extrabold text-white">
                        Nhận diện Rubik bằng AI trực tiếp trên trình duyệt
                      </p>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Không cần canh khung cố định! Chỉ cần <strong>giơ cục Rubik lên trước camera ở bất kỳ vị trí nào</strong> — AI sẽ tự vẽ khung bám theo khối Rubik dù cầm nghiêng, đọc 9 ô màu, tự nhận mặt từ tâm và tự chụp!
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-semibold">
                      <span className="px-2.5 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-200">
                        🧠 AI tự nhận diện khối
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-200">
                        📐 Bám khối xoay nghiêng
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-200">
                        🪄 Tự xoay khớp 4,096 chiều
                      </span>
                    </div>
                    {camError && (
                      <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl p-3">
                        {camError}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={startCamera}
                      className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-slate-950 font-extrabold text-sm shadow-lg shadow-cyan-500/25 transition-all cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      Bật Camera AI
                    </button>
                  </div>
                )}
              </div>

              {/* Clean Camera & Engine Controls Toolbar */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {camActive ? (
                      <>
                        <button
                          type="button"
                          onClick={manualCaptureNow}
                          disabled={liveRgb.length !== 9}
                          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold text-xs cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          {capturedFaces[lockedFace ?? detectedFace]
                            ? `Ghi đè mặt (${lockedFace ?? detectedFace})`
                            : `Chụp ngay (${lockedFace ?? detectedFace})`}
                        </button>
                        <button
                          type="button"
                          onClick={stopCamera}
                          className="flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium cursor-pointer"
                        >
                          <CameraOff className="w-3.5 h-3.5" />
                          Tắt Cam
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={startCamera}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 text-xs font-bold cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        Mở Camera
                      </button>
                    )}

                    {/* Engine Toggle: YOLOv8-OBB AI vs Fixed Grid */}
                    <button
                      type="button"
                      onClick={() => setScanEngine((e) => (e === 'yolo' ? 'grid' : 'yolo'))}
                      className={`flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                        scanEngine === 'yolo'
                          ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-200'
                          : 'bg-[#0b0e14] border-slate-700 text-slate-300'
                      }`}
                    >
                      {scanEngine === 'yolo' ? (
                        <>
                          <Cpu className="w-3.5 h-3.5" />
                          AI Tự nhận
                        </>
                      ) : (
                        <>
                          <Grid3X3 className="w-3.5 h-3.5" />
                          Khung cố định
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setAutoCapture((v) => !v)}
                      className={`flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                        autoCapture
                          ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-200'
                          : 'bg-[#0b0e14] border-slate-800 text-slate-400'
                      }`}
                    >
                      <Zap className="w-3.5 h-3.5" />
                      Tự chụp: {autoCapture ? 'BẬT' : 'TẮT'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setMirrorView((m) => !m)}
                      className={`flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                        mirrorView
                          ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-200'
                          : 'bg-[#0b0e14] border-slate-800 text-slate-400'
                      }`}
                    >
                      <FlipHorizontal2 className="w-3.5 h-3.5" />
                      Gương: {mirrorView ? 'BẬT' : 'TẮT'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setSoundEnabled((s) => !s)}
                      title="Âm thanh chụp tách khi tự khóa mặt"
                      className="p-2 rounded-xl bg-[#0b0e14] border border-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      {soundEnabled ? (
                        <Volume2 className="w-3.5 h-3.5" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Adjustable Reticle Size Slider (shown ONLY in Fixed Grid fallback mode!) */}
                {scanEngine === 'grid' && (
                  <div className="flex items-center gap-3 bg-[#0b0e14] border border-slate-800 rounded-xl px-3.5 py-2 text-xs">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="text-slate-400 font-semibold whitespace-nowrap">
                      Cỡ khung lưới:
                    </span>
                    <input
                      type="range"
                      min={32}
                      max={72}
                      value={gridScalePct}
                      onChange={(e) => setGridScalePct(Number(e.target.value))}
                      className="flex-1 accent-cyan-500 cursor-pointer"
                    />
                    <span className="font-mono text-cyan-300 font-bold w-9 text-right">
                      {gridScalePct}%
                    </span>
                  </div>
                )}
              </div>

              {/* 6-Face Visual Filmstrip (Live Mini 3x3 Thumbnails — Click Any Face to Lock & Re-scan!) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span className="font-semibold">
                    Tiến độ 6 mặt ({scannedCount}/6) — bấm vào bất kỳ mặt nào để khóa &amp; quét lại mặt đó:
                  </span>
                  {lockedFace && (
                    <button
                      type="button"
                      onClick={() => setLockedFace(null)}
                      className="text-cyan-300 hover:underline font-semibold cursor-pointer"
                    >
                      Mở lại tự nhận tâm
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {FACE_ORDER_DISPLAY.map((face) => {
                    const done = Boolean(capturedFaces[face]);
                    const isLocked = lockedFace === face;
                    const isDetectedNow = camActive && !lockedFace && detectedFace === face;
                    const fi = FACE_NAMES.indexOf(face);
                    const faceStickers = stickers.slice(fi * 9, fi * 9 + 9);
                    const centerCol = CFOP_DEFAULT_CENTERS[face];

                    return (
                      <button
                        key={face}
                        type="button"
                        onClick={() => setLockedFace(isLocked ? null : face)}
                        className={`p-2 rounded-xl border transition-all cursor-pointer flex flex-col items-center gap-1.5 ${
                          isLocked
                            ? 'bg-amber-500/15 border-amber-400 ring-1 ring-amber-400/40'
                            : isDetectedNow
                            ? 'bg-cyan-500/15 border-cyan-400'
                            : done
                            ? 'bg-emerald-500/10 border-emerald-500/40'
                            : 'bg-[#0b0e14] border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded bg-slate-950 border border-slate-800">
                          {Array.from({ length: 9 }, (_, i) => (
                            <span
                              key={i}
                              className="w-2.5 h-2.5 rounded-[2px]"
                              style={{
                                backgroundColor:
                                  done || i === 4
                                    ? COLORS[i === 4 ? centerCol : faceStickers[i]].hex
                                    : '#1e293b',
                              }}
                            />
                          ))}
                        </div>
                        <div className="text-[10px] font-bold flex items-center gap-1">
                          <span className={done ? 'text-emerald-300' : 'text-slate-300'}>
                            {COLORS[centerCol].nameVi}
                          </span>
                          {done && <span className="text-emerald-400">✓</span>}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Auto-Repair Result Banner */}
              {repairBanner && (
                <div
                  className={`text-xs rounded-xl px-3.5 py-2.5 border flex items-center justify-between gap-2 ${
                    repairBanner.ok
                      ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                      : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                  }`}
                >
                  <span>{repairBanner.text}</span>
                </div>
              )}
            </div>
          )}

          {tab === 'scramble' && (
            <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-5 space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-100">
                  Nhập công thức Scramble thực tế
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Dán scramble từ csTimer / WCA hoặc tạo scramble ngẫu nhiên để nghiệm lời giải CFOP, X-Cross, Keyhole &amp; ZBLL!
                </p>
              </div>

              <textarea
                rows={3}
                value={scrambleText}
                onChange={(e) => setScrambleText(e.target.value)}
                placeholder="VD: R U2 B' D2 F R2 D2 B2 L2 F' R2 U' L' D2..."
                className="w-full rounded-xl bg-[#0b0e14] border border-slate-700 focus:border-cyan-400 focus:outline-none p-3 font-mono text-sm text-cyan-100"
              />

              <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={wcaOrientation}
                  onChange={(e) => setWcaOrientation(e.target.checked)}
                  className="rounded accent-cyan-500"
                />
                <span>
                  Scramble chuẩn WCA (Trắng trên U, Xanh lá trước F → tự lật{' '}
                  <code className="text-cyan-300">z2</code> sang đáy Trắng để giải CFOP)
                </span>
              </label>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => applyScrambleToState(scrambleText, wcaOrientation)}
                  className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-sm cursor-pointer"
                >
                  Áp dụng Scramble lên Rubik
                </button>
                <button
                  type="button"
                  onClick={handleRandomScramble}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-sm cursor-pointer"
                >
                  <Shuffle className="w-4 h-4" />
                  Tạo Scramble WCA mới (20 nước)
                </button>
              </div>
            </div>
          )}

          {tab === 'manual' && (
            <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-slate-100">Tô màu thủ công từng ô</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Chọn màu ở bảng dưới rồi chạm vào các ô trên sơ đồ 2D bên phải (chạm liên tiếp 1 ô để xoay vòng 6 màu cực nhanh!).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setStickers(CubeState.solvedCFOP().stickers)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Về trạng thái đã giải
                </button>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {COLOR_CYCLE.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setSelectedPaint(code)}
                    className={`flex flex-col items-center gap-1.5 p-2.5 rounded-xl border transition-all cursor-pointer ${
                      selectedPaint === code
                        ? 'border-cyan-400 bg-cyan-500/15 ring-2 ring-cyan-400/40'
                        : 'border-slate-800 bg-[#0b0e14] hover:border-slate-700'
                    }`}
                  >
                    <span
                      className="w-7 h-7 rounded-md border border-black/30 shadow-inner"
                      style={{ backgroundColor: COLORS[code].hex }}
                    />
                    <span className="text-xs font-semibold text-slate-200">
                      {COLORS[code].nameVi} ({validation.colorCounts[code]}/9)
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Quick Touch-Up Palette + Auto-Fix Button under Camera */}
          {tab === 'camera' && (
            <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-400 mr-1">Chỉnh nhanh 2D:</span>
                {COLOR_CYCLE.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setSelectedPaint(code)}
                    title={`${COLORS[code].nameVi} (${validation.colorCounts[code]}/9)`}
                    className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      selectedPaint === code
                        ? 'border-cyan-400 bg-cyan-500/20 text-white'
                        : 'border-slate-800 bg-[#0b0e14] text-slate-400'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-sm border border-black/30"
                      style={{ backgroundColor: COLORS[code].hex }}
                    />
                    <span>{validation.colorCounts[code]}</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleAutoRepairNow}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/35 text-xs font-bold cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" />
                Tự xoay khớp chiều &amp; sửa màu
              </button>
            </div>
          )}
        </div>

        {/* Right: Live 3D Preview + Interactive 2D Net + Validation + Solve Button */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Xem trước 3D &amp; Sơ đồ 2D (chạm để sửa nhanh)
              </span>
              <span className="text-[11px] text-slate-500">Kéo chuột để xoay 3D</span>
            </div>

            <div className="rounded-xl bg-[#090c12] border border-slate-800/80 overflow-hidden">
              <Cube3D stickers={stickers} height={220} />
            </div>

            <div className="flex justify-center overflow-x-auto py-1">
              <CubeNet2D
                stickers={stickers}
                onStickerClick={handleStickerPaint}
                activeFace={tab === 'camera' ? (lockedFace ?? detectedFace) : null}
                suspectIndices={validation.valid ? undefined : suspectIndices}
                compact
              />
            </div>

            {/* Validation Status */}
            {validation.valid ? (
              <div className="flex items-center gap-2.5 bg-emerald-500/10 border border-emerald-500/35 rounded-xl px-3.5 py-2.5 text-emerald-300 text-xs font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Trạng thái Rubik hợp lệ 100% (đủ 9 ô/màu, đúng parity góc &amp; cạnh) — sẵn sàng giải CFOP / ZBLL!
                </span>
              </div>
            ) : (
              <div className="bg-rose-500/10 border border-rose-500/35 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-rose-300 text-xs font-bold">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    Trạng thái chưa khớp parity:
                  </div>
                  <button
                    type="button"
                    onClick={handleAutoRepairNow}
                    className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/40 text-[11px] font-bold cursor-pointer"
                  >
                    <Wand2 className="w-3 h-3" />
                    Tự sửa chiều xoay
                  </button>
                </div>
                <ul className="list-disc pl-5 text-xs text-rose-200/90 space-y-0.5">
                  {validation.errors.slice(0, 3).map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>
            )}

            <button
              type="button"
              disabled={!validation.valid}
              onClick={handleSolveNow}
              className={`w-full py-3 rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 transition-all ${
                validation.valid
                  ? 'bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-slate-950 shadow-lg shadow-cyan-500/20 cursor-pointer'
                  : 'bg-slate-800 text-slate-500 cursor-not-allowed'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              Giải CFOP + Tricks / ZBLS / ZBLL ngay!
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
