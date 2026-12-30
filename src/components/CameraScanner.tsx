import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  FlipHorizontal2,
  Focus,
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
  classifyAll54WithConfidence,
  classifyLiveRGB,
  inferFaceFromCenterRGB,
  rgbToLab,
} from '../scanner/colorClassifier';
import type { LAB, RGB } from '../scanner/colorClassifier';
import {
  detectCubeFaceROI,
  maxFrameLabDelta,
  playShutterBeep,
  sample3x3Clean,
} from '../scanner/cvDetector';
import type { DetectedROI } from '../scanner/cvDetector';
import { Cube3D } from './Cube3D';
import { CubeNet2D } from './CaseDiagrams';

interface CameraScannerProps {
  onCubeReady: (cube: CubeState, sourceLabel: string) => void;
}

const FACE_ORDER_DISPLAY: FaceName[] = ['F', 'R', 'B', 'L', 'U', 'D'];
const COLOR_CYCLE: ColorCode[] = ['W', 'Y', 'G', 'B', 'R', 'O'];

type InputTab = 'camera' | 'scramble' | 'manual';

export const CameraScanner: React.FC<CameraScannerProps> = ({ onCubeReady }) => {
  const [tab, setTab] = useState<InputTab>('camera');
  const [stickers, setStickers] = useState<ColorCode[]>(() => CubeState.solvedCFOP().stickers);
  const [selectedPaint, setSelectedPaint] = useState<ColorCode>('W');

  // Camera & CV refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fullCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const prevRoiRef = useRef<DetectedROI | null>(null);
  const prevRgbRef = useRef<RGB[]>([]);
  const stableFramesRef = useRef<number>(0);
  const cooldownUntilRef = useRef<number>(0);
  const frameCounterRef = useRef<number>(0);

  // Scanner settings
  const [camActive, setCamActive] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const [mirrorView, setMirrorView] = useState(true);
  const [cvAutoTrack, setCvAutoTrack] = useState(true);
  const [autoCapture, setAutoCapture] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [gridScalePct, setGridScalePct] = useState(52); // 34..72% when fixed reticle

  // Free-order center inference OR manually locked face (for re-scanning a specific face!)
  const [lockedFace, setLockedFace] = useState<FaceName | null>(null);
  const [detectedFace, setDetectedFace] = useState<FaceName>('F');
  const [roiOverlay, setRoiOverlay] = useState<{
    leftPct: number;
    topPct: number;
    widthPct: number;
    heightPct: number;
    tracked: boolean;
    confidence: number;
  }>({ leftPct: 24, topPct: 16, widthPct: 52, heightPct: 68, tracked: false, confidence: 0 });

  // Live sampling & capture progress
  const [livePreview, setLivePreview] = useState<ColorCode[]>(Array(9).fill('G'));
  const [liveRgb, setLiveRgb] = useState<RGB[]>([]);
  const [stabilityPct, setStabilityPct] = useState(0); // 0..100% hold-still progress
  const [flashSuccess, setFlashSuccess] = useState(false);
  const [cooldownActive, setCooldownActive] = useState(false);
  const [capturedFaces, setCapturedFaces] = useState<Partial<Record<FaceName, RGB[]>>>({});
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

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCamActive(false);
    setStabilityPct(0);
    stableFramesRef.current = 0;
  }, []);

  const startCamera = useCallback(async () => {
    setCamError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 960 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      prevRoiRef.current = null;
      stableFramesRef.current = 0;
      cooldownUntilRef.current = performance.now() + 900;
      setCamActive(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCamError(
        `Không thể mở camera (${msg}). Hãy cấp quyền Camera cho trình duyệt hoặc chuyển sang tab Scramble / Tô màu.`
      );
      setCamActive(false);
    }
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  /**
   * Runs full 6-center CIELAB classification + 4,096-rotation Orientation & Parity Auto-Solver!
   */
  const finalizeAll6Faces = useCallback(
    (allCaptured: Record<FaceName, RGB[]>) => {
      const { stickers: balanced, ambiguousIndices } = classifyAll54WithConfidence(
        allCaptured,
        CFOP_DEFAULT_CENTERS
      );
      const repaired = autoDeduceOrientationAndRepair(balanced, ambiguousIndices);
      setStickers(repaired.stickers);
      setRepairBanner({ ok: repaired.valid, text: repaired.message });
      if (soundEnabled) playShutterBeep(repaired.valid);
    },
    [soundEnabled]
  );

  /**
   * Commits a captured 9-RGB face for `targetFace` (either auto-inferred from center or manually locked).
   */
  const commitFaceCapture = useCallback(
    (targetFace: FaceName, rgbs: RGB[], classifiedPreview: ColorCode[]) => {
      const nextCaptured: Partial<Record<FaceName, RGB[]>> = {
        ...capturedFaces,
        [targetFace]: rgbs,
      };
      setCapturedFaces(nextCaptured);

      // Update live stickers immediately for instant 2D/3D visual feedback
      const fi = FACE_NAMES.indexOf(targetFace);
      const nextStickers = stickers.slice();
      for (let i = 0; i < 9; i++) {
        nextStickers[fi * 9 + i] = i === 4 ? CFOP_DEFAULT_CENTERS[targetFace] : classifiedPreview[i];
      }

      // Flash + cooldown so user has smooth time to turn cube to next face!
      setFlashSuccess(true);
      setTimeout(() => setFlashSuccess(false), 320);
      stableFramesRef.current = 0;
      setStabilityPct(0);
      cooldownUntilRef.current = performance.now() + 1450;
      setCooldownActive(true);
      setTimeout(() => setCooldownActive(false), 1450);

      // Release manual re-scan lock after capturing
      if (lockedFace === targetFace) {
        setLockedFace(null);
      }

      const allSixReady = FACE_NAMES.every((f) => Boolean(nextCaptured[f]));
      if (allSixReady) {
        finalizeAll6Faces(nextCaptured as Record<FaceName, RGB[]>);
      } else {
        setStickers(nextStickers);
        if (soundEnabled) playShutterBeep(false);
      }
    },
    [capturedFaces, stickers, lockedFace, finalizeAll6Faces, soundEnabled]
  );

  const manualCaptureNow = useCallback(() => {
    if (!camActive || liveRgb.length !== 9) return;
    const target = lockedFace ?? detectedFace;
    commitFaceCapture(target, liveRgb, livePreview);
  }, [camActive, liveRgb, lockedFace, detectedFace, commitFaceCapture, livePreview]);

  // =========================================================================
  // MAIN REAL-TIME CV TRACKING + CENTER INFERENCE + HOLD-STILL AUTO-CAPTURE LOOP
  // =========================================================================
  useEffect(() => {
    if (!camActive || tab !== 'camera') return;

    const REQUIRED_STABLE_FRAMES = 7; // ~0.75s steady hold at ~10fps

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      const fullCanvas = fullCanvasRef.current;
      const workCanvas = workCanvasRef.current;
      if (!video || !fullCanvas || !workCanvas || video.readyState < 2) return;

      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return;

      fullCanvas.width = vw;
      fullCanvas.height = vh;
      const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
      if (!fullCtx) return;
      fullCtx.drawImage(video, 0, 0, vw, vh);

      // 1. Determine ROI: either CV Auto-Track OR Fixed Adjustable Grid
      let roi: DetectedROI;
      if (cvAutoTrack) {
        // Run CV locator every 2nd tick (~5fps) and reuse EMA-smoothed box between ticks for silky speed
        frameCounterRef.current++;
        if (frameCounterRef.current % 2 === 1 || !prevRoiRef.current) {
          const ww = 160;
          const wh = Math.max(90, Math.round((vh / vw) * ww));
          workCanvas.width = ww;
          workCanvas.height = wh;
          const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
          if (wCtx) {
            wCtx.drawImage(video, 0, 0, ww, wh);
            roi = detectCubeFaceROI(wCtx, ww, wh, vw, vh, prevRoiRef.current);
            prevRoiRef.current = roi;
          } else {
            const s = Math.min(vw, vh) * (gridScalePct / 100);
            roi = { x: (vw - s) / 2, y: (vh - s) / 2, size: s, confidence: 0.8, tracked: false };
          }
        } else {
          roi = prevRoiRef.current;
        }
      } else {
        const s = Math.min(vw, vh) * (gridScalePct / 100);
        roi = { x: (vw - s) / 2, y: (vh - s) / 2, size: s, confidence: 1, tracked: true };
        prevRoiRef.current = roi;
      }

      // Compute overlay CSS percentages (mirroring X visually if mirrorView is ON!)
      const rawLeftPct = (roi.x / vw) * 100;
      const widthPct = (roi.size / vw) * 100;
      const topPct = (roi.y / vh) * 100;
      const heightPct = (roi.size / vh) * 100;
      const leftPct = mirrorView ? 100 - rawLeftPct - widthPct : rawLeftPct;
      setRoiOverlay({
        leftPct,
        topPct,
        widthPct,
        heightPct,
        tracked: roi.tracked,
        confidence: roi.confidence,
      });

      // 2. Glare-filtered clean RGB sampling (always true physical non-mirrored coordinates!)
      const { rgbs, avgVariance } = sample3x3Clean(fullCtx, roi.x, roi.y, roi.size);
      setLiveRgb(rgbs);

      // 3. Infer face automatically from CENTER sticker (unless user explicitly locked a face to re-scan!)
      const inferred = inferFaceFromCenterRGB(rgbs[4], knownProtos);
      const activeFace: FaceName = lockedFace ?? inferred.face;
      setDetectedFace(activeFace);

      const classified = rgbs.map((rgb, idx) =>
        idx === 4 ? CFOP_DEFAULT_CENTERS[activeFace] : classifyLiveRGB(rgb, knownProtos)
      );
      setLivePreview(classified);

      // 4. Hands-Free Hold-Still Auto-Capture logic
      const now = performance.now();
      const inCooldown = now < cooldownUntilRef.current;
      const alreadyScanned = Boolean(capturedFaces[activeFace]) && lockedFace !== activeFace;

      if (!autoCapture || inCooldown || alreadyScanned) {
        stableFramesRef.current = 0;
        setStabilityPct(0);
        prevRgbRef.current = rgbs;
        return;
      }

      // Require: CV sees a clean sticker face (low blur/variance) AND consecutive frames match closely in LAB!
      const delta = maxFrameLabDelta(prevRgbRef.current, rgbs);
      prevRgbRef.current = rgbs;

      const looksLikeCube = (!cvAutoTrack || roi.tracked) && avgVariance < 36;
      if (looksLikeCube && delta < 11.5) {
        stableFramesRef.current = Math.min(REQUIRED_STABLE_FRAMES, stableFramesRef.current + 1);
      } else {
        stableFramesRef.current = Math.max(0, stableFramesRef.current - 2);
      }

      const pct = Math.round((stableFramesRef.current / REQUIRED_STABLE_FRAMES) * 100);
      setStabilityPct(pct);

      if (stableFramesRef.current >= REQUIRED_STABLE_FRAMES) {
        commitFaceCapture(activeFace, rgbs, classified);
      }
    }, 105);

    return () => window.clearInterval(timer);
  }, [
    camActive,
    tab,
    cvAutoTrack,
    gridScalePct,
    mirrorView,
    knownProtos,
    lockedFace,
    capturedFaces,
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
      finalizeAll6Faces(capturedFaces as Record<FaceName, RGB[]>);
    } else {
      const res = autoDeduceOrientationAndRepair(stickers, []);
      setStickers(res.stickers);
      setRepairBanner({ ok: res.valid, text: res.message });
    }
  };

  const resetAllScans = () => {
    setCapturedFaces({});
    setLockedFace(null);
    setRepairBanner(null);
    setStickers(CubeState.solvedCFOP().stickers);
    stableFramesRef.current = 0;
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
    // If clicking a sticker that ALREADY has `selectedPaint`, cycle to the next color for super-fast 1-tap fixing!
    if (next[idx] === selectedPaint) {
      const ci = COLOR_CYCLE.indexOf(next[idx]);
      next[idx] = COLOR_CYCLE[(ci + 1) % COLOR_CYCLE.length];
    } else {
      next[idx] = selectedPaint;
    }
    setStickers(next);
  };

  const cubeState = useMemo(() => new CubeState(stickers), [stickers]);
  const validation = useMemo(() => validateCubeState(cubeState), [cubeState]);

  const handleSolveNow = () => {
    if (!validation.valid) return;
    stopCamera();
    const label =
      tab === 'camera'
        ? 'Quét Camera CV'
        : tab === 'scramble'
        ? `Scramble: ${scrambleText.trim().slice(0, 32)}`
        : 'Tô màu thủ công';
    onCubeReady(cubeState.clone(), label);
  };

  const activeFaceColor = CFOP_DEFAULT_CENTERS[lockedFace ?? detectedFace];
  const isCurrentFaceAlreadyDone =
    Boolean(capturedFaces[detectedFace]) && lockedFace !== detectedFace;

  // Dynamic smart prompt shown right inside camera frame
  const livePromptText = !camActive
    ? ''
    : scannedCount === 6 && !lockedFace
    ? '🎉 Đủ 6/6 mặt! Kiểm tra mô hình 3D bên phải hoặc bấm vào 1 mặt bên dưới để chụp lại.'
    : cooldownActive
    ? '✓ Đã chụp! Hãy xoay Rubik sang mặt khác chưa quét...'
    : isCurrentFaceAlreadyDone
    ? `✓ Mặt tâm ${COLORS[activeFaceColor].nameVi} đã quét xong — hãy xoay sang mặt còn thiếu (${missingFacesList
        .map((f) => COLORS[CFOP_DEFAULT_CENTERS[f]].nameVi)
        .join(', ')})`
    : stabilityPct > 15
    ? `Giữ yên mặt tâm ${COLORS[activeFaceColor].nameVi} (${lockedFace ?? detectedFace})... ${stabilityPct}%`
    : lockedFace
    ? `Đang khóa quét lại mặt ${lockedFace} (tâm ${COLORS[CFOP_DEFAULT_CENTERS[lockedFace]].nameVi}) — giữ yên vào khung`
    : `Đưa BẤT KỲ mặt nào chưa quét vào khung — hệ thống tự nhận từ tâm & tự chụp!`;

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
            Quét Camera CV (Tự nhận từ tâm)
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
        {/* Left: CV Camera / Scramble / Manual */}
        <div className="lg:col-span-7 space-y-4">
          {tab === 'camera' && (
            <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-3.5">
              {/* Top Feature Strip: Free-Order Center Inference Banner */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0b0e14] border border-slate-800 rounded-xl px-3.5 py-2.5">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-100">
                    <Sparkles className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>Quét tự do 6 mặt bất kỳ — CV tự suy luận từ màu tâm!</span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Không cần nhớ thứ tự hay sợ xoay ngược U/D — cứ đưa từng mặt vào khung &amp; giữ yên ~0.8s, máy tự chụp và tự xoay khớp 4,096 chiều bằng định luật Parity!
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

              {/* Live Camera Viewport with Dynamic CV Tracking Box & Auto-Capture Ring */}
              <div className="relative aspect-[4/3] w-full bg-[#070a10] rounded-2xl overflow-hidden border border-slate-800 flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`absolute inset-0 w-full h-full object-cover ${mirrorView ? 'scale-x-[-1]' : ''} ${
                    camActive ? 'opacity-100' : 'opacity-0 pointer-events-none'
                  }`}
                />
                <canvas ref={fullCanvasRef} className="hidden" />
                <canvas ref={workCanvasRef} className="hidden" />

                {/* Capture flash feedback */}
                {flashSuccess && (
                  <div className="pointer-events-none absolute inset-0 z-30 bg-emerald-400/35 border-4 border-emerald-400 rounded-2xl transition-opacity" />
                )}

                {camActive ? (
                  <>
                    {/* Dynamic CV-Tracked OR Fixed Adjustable 3x3 Reticle */}
                    <div
                      className="pointer-events-none absolute z-10 transition-[left,top,width,height] duration-100 ease-out"
                      style={{
                        left: `${roiOverlay.leftPct}%`,
                        top: `${roiOverlay.topPct}%`,
                        width: `${roiOverlay.widthPct}%`,
                        height: `${roiOverlay.heightPct}%`,
                      }}
                    >
                      {/* Top Floating Detected Center Badge right above the box */}
                      <div className="absolute -top-8 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-950/90 backdrop-blur-md border border-cyan-400/50 shadow-lg text-[11px] font-bold whitespace-nowrap">
                        <span
                          className="w-3.5 h-3.5 rounded-sm border border-white/50 shrink-0"
                          style={{ backgroundColor: COLORS[activeFaceColor].hex }}
                        />
                        <span className="text-white">
                          {lockedFace ? `Khóa: ${lockedFace}` : `Tâm ${COLORS[activeFaceColor].nameVi} (${detectedFace})`}
                        </span>
                        {isCurrentFaceAlreadyDone && (
                          <span className="text-emerald-300 font-extrabold">· Đã quét ✓</span>
                        )}
                      </div>

                      {/* 3x3 Live Color + Raw RGB Ring Grid */}
                      <div
                        className={`w-full h-full grid grid-cols-3 grid-rows-3 gap-1.5 p-1.5 rounded-2xl border-2 transition-colors shadow-[0_0_0_9999px_rgba(6,9,15,0.42)] ${
                          stabilityPct >= 60
                            ? 'border-emerald-400'
                            : roiOverlay.tracked
                            ? 'border-cyan-400'
                            : 'border-slate-500/70 border-dashed'
                        }`}
                      >
                        {Array.from({ length: 9 }, (_, visualIdx) => {
                          const r = Math.floor(visualIdx / 3);
                          const c = visualIdx % 3;
                          const sampleIdx = r * 3 + (mirrorView ? 2 - c : c);
                          const col = livePreview[sampleIdx] ?? activeFaceColor;
                          const rawRgb = liveRgb[sampleIdx];
                          const rawCss = rawRgb ? `rgb(${rawRgb[0]},${rawRgb[1]},${rawRgb[2]})` : '#1e293b';
                          const isCenter = visualIdx === 4;

                          return (
                            <div
                              key={visualIdx}
                              className={`relative rounded-lg border flex items-center justify-center ${
                                isCenter ? 'border-cyan-300/90' : 'border-white/35'
                              }`}
                              style={{ backgroundColor: `${COLORS[col].hex}26` }}
                            >
                              {/* Outer ring = actual raw camera RGB, inner dot = classified color */}
                              <div
                                className="rounded-full p-[3px] shadow-md"
                                style={{ backgroundColor: rawCss }}
                              >
                                <div
                                  className={`${isCenter ? 'w-5 h-5' : 'w-4 h-4'} rounded-full border border-slate-950`}
                                  style={{ backgroundColor: COLORS[col].hex }}
                                />
                              </div>

                              {/* Circular SVG Stability Lock Progress Ring on Center Cell! */}
                              {isCenter && autoCapture && stabilityPct > 0 && (
                                <svg
                                  className="absolute inset-0 w-full h-full -rotate-90 p-0.5"
                                  viewBox="0 0 36 36"
                                >
                                  <circle
                                    cx="18"
                                    cy="18"
                                    r="15"
                                    fill="none"
                                    stroke="rgba(16,185,129,0.22)"
                                    strokeWidth="2.5"
                                  />
                                  <circle
                                    cx="18"
                                    cy="18"
                                    r="15"
                                    fill="none"
                                    stroke="#34d399"
                                    strokeWidth="3"
                                    strokeLinecap="round"
                                    strokeDasharray={94.25}
                                    strokeDashoffset={94.25 * (1 - stabilityPct / 100)}
                                  />
                                </svg>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Top-left CV Status Pill */}
                    <div className="absolute top-2.5 left-2.5 z-20 flex items-center gap-2 bg-slate-950/80 backdrop-blur px-2.5 py-1 rounded-full text-[11px] font-bold text-cyan-200 border border-cyan-500/35">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          roiOverlay.tracked ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                        }`}
                      />
                      <span>
                        {cvAutoTrack
                          ? roiOverlay.tracked
                            ? `CV Bám khối (${Math.round(roiOverlay.confidence * 100)}%)`
                            : 'CV đang tìm khối Rubik...'
                          : `Khung cố định (${gridScalePct}%)`}
                      </span>
                    </div>

                    {/* Top-right Missing Faces Pill */}
                    <div className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5 bg-slate-950/80 backdrop-blur px-2.5 py-1 rounded-full text-[11px] font-bold border border-slate-700/80">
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

                    {/* Bottom Dynamic Smart Status Bar */}
                    <div className="pointer-events-none absolute bottom-2.5 inset-x-3 z-20 flex justify-center">
                      <div
                        className={`px-3.5 py-1.5 rounded-full backdrop-blur-md border text-[11px] font-bold shadow-lg text-center ${
                          cooldownActive || scannedCount === 6
                            ? 'bg-emerald-950/85 border-emerald-400/50 text-emerald-200'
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
                    <div className="flex items-center justify-center gap-3">
                      <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shadow-lg shadow-cyan-500/10">
                        <ScanLine className="w-7 h-7" />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <p className="text-base font-extrabold text-white">
                        Quét Rubik Rảnh Tay bằng Computer Vision
                      </p>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Chỉ cần cầm Rubik đưa lần lượt <strong>6 mặt bất kỳ</strong> vào camera và giữ yên <strong>0.8 giây</strong>. Hệ thống tự bám khối, tự nhận diện mặt từ viên tâm, tự chụp và tự xoay khớp chiều bằng CIELAB + định luật Parity!
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-semibold">
                      <span className="px-2.5 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-200">
                        🤖 CV Bám khối 3×3
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-200">
                        ⚡ Tự chụp khi giữ yên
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
                      Bật Camera CV ngay
                    </button>
                  </div>
                )}
              </div>

              {/* Clean Camera & CV Controls Toolbar */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {camActive ? (
                      <>
                        <button
                          type="button"
                          onClick={manualCaptureNow}
                          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          Chụp ngay ({lockedFace ?? detectedFace})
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

                    <button
                      type="button"
                      onClick={() => setCvAutoTrack((v) => !v)}
                      className={`flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                        cvAutoTrack
                          ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-200'
                          : 'bg-[#0b0e14] border-slate-800 text-slate-400'
                      }`}
                    >
                      <Focus className="w-3.5 h-3.5" />
                      CV Bám khối: {cvAutoTrack ? 'BẬT' : 'TẮT'}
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
                      {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {/* Adjustable Reticle Size Slider (shown when Fixed Grid mode is selected!) */}
                {!cvAutoTrack && (
                  <div className="flex items-center gap-3 bg-[#0b0e14] border border-slate-800 rounded-xl px-3.5 py-2 text-xs">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="text-slate-400 font-semibold whitespace-nowrap">Cỡ khung lưới:</span>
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
                        {/* Mini 3x3 grid preview */}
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
                <h3 className="text-base font-bold text-slate-100">Nhập công thức Scramble thực tế</h3>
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
                  Scramble chuẩn WCA (Trắng trên U, Xanh lá trước F → tự lật <code className="text-cyan-300">z2</code> sang đáy Trắng để giải CFOP)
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
