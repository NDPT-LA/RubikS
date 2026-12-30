import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  FlipHorizontal2,
  Paintbrush,
  RotateCcw,
  Shuffle,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { CubeState, generateScramble } from '../cube/cubeState';
import { CFOP_DEFAULT_CENTERS, COLORS } from '../cube/types';
import type { ColorCode, FaceName } from '../cube/types';
import { validateCubeState } from '../cube/validator';
import {
  classifyAll54Balanced,
  classifyLiveRGB,
  rgbToLab,
  sample3x3FromCanvas,
} from '../scanner/colorClassifier';
import type { LAB, RGB } from '../scanner/colorClassifier';
import { Cube3D } from './Cube3D';
import { CubeNet2D } from './CaseDiagrams';

interface CameraScannerProps {
  onCubeReady: (cube: CubeState, sourceLabel: string) => void;
}

interface ScanStepDef {
  face: FaceName;
  centerColor: ColorCode;
  topColor: ColorCode;
  bottomColor: ColorCode;
  camLeftColor: ColorCode;  // Color on camera's left (col 0 of true face)
  camRightColor: ColorCode; // Color on camera's right (col 2 of true face)
  title: string;
  instruction: string;
  turnCue: string;
}

const SCAN_SEQUENCE: ScanStepDef[] = [
  {
    face: 'F',
    centerColor: CFOP_DEFAULT_CENTERS.F, // G
    topColor: CFOP_DEFAULT_CENTERS.U,    // Y
    bottomColor: CFOP_DEFAULT_CENTERS.D, // W
    camLeftColor: CFOP_DEFAULT_CENTERS.L,  // R
    camRightColor: CFOP_DEFAULT_CENTERS.R, // O
    title: '1. Mặt Trước (F · Xanh lá)',
    instruction: 'Đưa tâm XANH LÁ hướng thẳng vào camera · giữ tâm VÀNG ở phía TRÊN',
    turnCue: 'Bắt đầu: đưa mặt tâm XANH LÁ thẳng vào khung lưới 3×3',
  },
  {
    face: 'R',
    centerColor: CFOP_DEFAULT_CENTERS.R, // O
    topColor: CFOP_DEFAULT_CENTERS.U,    // Y
    bottomColor: CFOP_DEFAULT_CENTERS.D, // W
    camLeftColor: CFOP_DEFAULT_CENTERS.F,  // G
    camRightColor: CFOP_DEFAULT_CENTERS.B, // B
    title: '2. Mặt Phải (R · Cam)',
    instruction: 'Từ mặt Xanh lá xoay ngang đưa mặt CAM hướng vào camera · giữ VÀNG ở TRÊN',
    turnCue: '↺ Từ F (Xanh lá): xoay ngang 90° đưa mặt tâm CAM vào cam (Vàng vẫn ở trên)',
  },
  {
    face: 'B',
    centerColor: CFOP_DEFAULT_CENTERS.B, // B
    topColor: CFOP_DEFAULT_CENTERS.U,    // Y
    bottomColor: CFOP_DEFAULT_CENTERS.D, // W
    camLeftColor: CFOP_DEFAULT_CENTERS.R,  // O
    camRightColor: CFOP_DEFAULT_CENTERS.L, // R
    title: '3. Mặt Sau (B · Xanh dương)',
    instruction: 'Tiếp tục xoay ngang cùng chiều 90° (tâm XANH DƯƠNG vào cam) · giữ VÀNG ở TRÊN',
    turnCue: '↺ Từ R (Cam): xoay ngang tiếp 90° đưa mặt tâm XANH DƯƠNG vào cam',
  },
  {
    face: 'L',
    centerColor: CFOP_DEFAULT_CENTERS.L, // R
    topColor: CFOP_DEFAULT_CENTERS.U,    // Y
    bottomColor: CFOP_DEFAULT_CENTERS.D, // W
    camLeftColor: CFOP_DEFAULT_CENTERS.B,  // B
    camRightColor: CFOP_DEFAULT_CENTERS.F, // G
    title: '4. Mặt Trái (L · Đỏ)',
    instruction: 'Tiếp tục xoay ngang cùng chiều 90° (tâm ĐỎ vào cam) · giữ VÀNG ở TRÊN',
    turnCue: '↺ Từ B (Xanh dương): xoay ngang tiếp 90° đưa mặt tâm ĐỎ vào cam',
  },
  {
    face: 'U',
    centerColor: CFOP_DEFAULT_CENTERS.U, // Y
    topColor: CFOP_DEFAULT_CENTERS.B,    // B
    bottomColor: CFOP_DEFAULT_CENTERS.F, // G
    camLeftColor: CFOP_DEFAULT_CENTERS.L,  // R
    camRightColor: CFOP_DEFAULT_CENTERS.R, // O
    title: '5. Mặt Đỉnh (U · Vàng)',
    instruction: 'Quay lại mặt Xanh lá rồi cúi mặt VÀNG vào cam · XANH DƯƠNG ở TRÊN, Xanh lá ở DƯỚI',
    turnCue: '⬇ Từ F (Xanh lá): cúi mặt VÀNG xuống vào cam (Xanh dương ở trên · Xanh lá ở dưới)',
  },
  {
    face: 'D',
    centerColor: CFOP_DEFAULT_CENTERS.D, // W
    topColor: CFOP_DEFAULT_CENTERS.F,    // G
    bottomColor: CFOP_DEFAULT_CENTERS.B, // B
    camLeftColor: CFOP_DEFAULT_CENTERS.L,  // R
    camRightColor: CFOP_DEFAULT_CENTERS.R, // O
    title: '6. Mặt Đáy (D · Trắng)',
    instruction: 'Từ mặt Xanh lá ngửa mặt TRẮNG vào cam · XANH LÁ ở TRÊN, Xanh dương ở DƯỚI',
    turnCue: '⬆ Từ F (Xanh lá): ngửa mặt TRẮNG lên vào cam (Xanh lá ở trên · Xanh dương ở dưới)',
  },
];

type InputTab = 'camera' | 'scramble' | 'manual';

export const CameraScanner: React.FC<CameraScannerProps> = ({ onCubeReady }) => {
  const [tab, setTab] = useState<InputTab>('camera');
  const [stickers, setStickers] = useState<ColorCode[]>(() => CubeState.solvedCFOP().stickers);
  const [selectedPaint, setSelectedPaint] = useState<ColorCode>('W');

  // Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hiddenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [camActive, setCamActive] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const [mirrorView, setMirrorView] = useState(true);
  const [scanIdx, setScanIdx] = useState(0);
  const [capturedFaces, setCapturedFaces] = useState<Partial<Record<FaceName, RGB[]>>>({});
  const [livePreview, setLivePreview] = useState<ColorCode[]>(Array(9).fill('G'));
  const [liveRgb, setLiveRgb] = useState<RGB[]>([]);
  const [autoCalibrated, setAutoCalibrated] = useState(false);

  // Scramble input state
  const [scrambleText, setScrambleText] = useState<string>(
    "R U2 B' D2 F R2 D2 B2 L2 F' R2 U' L' D2 U' F' D R' U2 F"
  );
  const [wcaOrientation, setWcaOrientation] = useState(true);

  const currentStep = SCAN_SEQUENCE[scanIdx];

  // Build custom prototypes from already-scanned centers for better live preview!
  const knownProtos = useMemo(() => {
    const p: Partial<Record<ColorCode, LAB>> = {};
    for (const def of SCAN_SEQUENCE) {
      const rgbArr = capturedFaces[def.face];
      if (rgbArr && rgbArr[4]) {
        p[def.centerColor] = rgbToLab(rgbArr[4]);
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
      setCamActive(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCamError(
        `Không thể mở camera (${msg}). Hãy cấp quyền Camera cho trình duyệt hoặc chuyển sang tab Nhập Scramble / Tô màu thủ công.`
      );
      setCamActive(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  // Live 3x3 sampling loop at ~10fps when camera is active
  useEffect(() => {
    if (!camActive || tab !== 'camera') return;
    const interval = window.setInterval(() => {
      const video = videoRef.current;
      const canvas = hiddenCanvasRef.current;
      if (!video || !canvas || video.readyState < 2) return;

      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return;
      canvas.width = vw;
      canvas.height = vh;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, vw, vh);
      const roiSize = Math.floor(Math.min(vw, vh) * 0.56);
      const roiX = Math.floor((vw - roiSize) / 2);
      const roiY = Math.floor((vh - roiSize) / 2);

      // Always sample TRUE un-mirrored camera coordinates so physical face chirality stays 100% valid WCA!
      // (When mirrorView is ON, we visually mirror only the preview dots & Left/Right HUD labels.)
      const samples = sample3x3FromCanvas(ctx, roiX, roiY, roiSize, false);
      setLiveRgb(samples);
      const classified = samples.map((rgb, i) =>
        i === 4 ? currentStep.centerColor : classifyLiveRGB(rgb, knownProtos)
      );
      setLivePreview(classified);
    }, 100);

    return () => window.clearInterval(interval);
  }, [camActive, tab, currentStep, knownProtos]);

  const captureCurrentFace = useCallback(() => {
    if (!camActive || liveRgb.length !== 9) return;
    const face = currentStep.face;
    const nextCaptured: Partial<Record<FaceName, RGB[]>> = {
      ...capturedFaces,
      [face]: liveRgb,
    };
    setCapturedFaces(nextCaptured);

    // Update stickers for this face right away
    const fi = ['U', 'R', 'F', 'D', 'L', 'B'].indexOf(face);
    const updated = stickers.slice();
    for (let i = 0; i < 9; i++) {
      updated[fi * 9 + i] = i === 4 ? currentStep.centerColor : livePreview[i];
    }

    // If ALL 6 faces are now captured -> run global CIELAB center-calibrated balanced classifier!
    const allSix = SCAN_SEQUENCE.every((s) => Boolean(nextCaptured[s.face]));
    if (allSix) {
      const balanced = classifyAll54Balanced(
        nextCaptured as Record<FaceName, RGB[]>,
        CFOP_DEFAULT_CENTERS
      );
      setStickers(balanced);
      setAutoCalibrated(true);
    } else {
      setStickers(updated);
      if (scanIdx < SCAN_SEQUENCE.length - 1) {
        setScanIdx(scanIdx + 1);
      }
    }
  }, [camActive, liveRgb, currentStep, capturedFaces, stickers, livePreview, scanIdx]);

  // Keyboard shortcut: Space / Enter to capture when camera is live
  useEffect(() => {
    if (!camActive || tab !== 'camera') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        captureCurrentFace();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [camActive, tab, captureCurrentFace]);

  const recalibrateAll = () => {
    const allSix = SCAN_SEQUENCE.every((s) => Boolean(capturedFaces[s.face]));
    if (!allSix) return;
    const balanced = classifyAll54Balanced(
      capturedFaces as Record<FaceName, RGB[]>,
      CFOP_DEFAULT_CENTERS
    );
    setStickers(balanced);
    setAutoCalibrated(true);
  };

  const applyScrambleToState = (alg: string, isWca = wcaOrientation) => {
    const base = isWca ? CubeState.solvedWCA() : CubeState.solvedCFOP();
    base.applyAlg(alg);
    if (isWca) {
      // Flip z2 so White is on D, Yellow on U, Green on F (matching CFOP view!)
      base.applyAlg('z2');
    }
    setStickers(base.stickers);
  };

  const handleRandomScramble = () => {
    const sc = generateScramble(20);
    setScrambleText(sc);
    applyScrambleToState(sc, wcaOrientation);
  };

  const handleStickerPaint = (idx: number) => {
    // Prevent overwriting centers accidentally so orientation stays valid
    if (idx % 9 === 4) return;
    const next = stickers.slice();
    next[idx] = selectedPaint;
    setStickers(next);
  };

  const cubeState = useMemo(() => new CubeState(stickers), [stickers]);
  const validation = useMemo(() => validateCubeState(cubeState), [cubeState]);
  const scannedCount = Object.keys(capturedFaces).length;

  const visualLeftColor = mirrorView ? currentStep.camRightColor : currentStep.camLeftColor;
  const visualRightColor = mirrorView ? currentStep.camLeftColor : currentStep.camRightColor;

  const renderDirBadge = (arrow: string, dirLabel: string, col: ColorCode) => (
    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-950/85 backdrop-blur-md border border-slate-700/80 shadow-lg text-[11px] font-bold text-slate-100 whitespace-nowrap">
      <span className="text-cyan-400">{arrow}</span>
      <span className="text-slate-400 font-semibold">{dirLabel}:</span>
      <span
        className="w-3.5 h-3.5 rounded-sm border border-white/40 shrink-0"
        style={{ backgroundColor: COLORS[col].hex }}
      />
      <span>{COLORS[col].nameVi}</span>
    </div>
  );

  const handleSolveNow = () => {
    if (!validation.valid) return;
    stopCamera();
    const label =
      tab === 'camera'
        ? 'Quét Camera'
        : tab === 'scramble'
        ? `Scramble: ${scrambleText.trim().slice(0, 32)}`
        : 'Tô màu thủ công';
    onCubeReady(cubeState.clone(), label);
  };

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
            <Camera className="w-4 h-4" />
            Quét bằng Camera (6 mặt)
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
        {/* Left: Camera / Scramble / Manual Controls */}
        <div className="lg:col-span-7 space-y-4">
          {tab === 'camera' && (
            <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-4">
              {/* Step selector pills */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {SCAN_SEQUENCE.map((step, idx) => {
                  const done = Boolean(capturedFaces[step.face]);
                  const active = idx === scanIdx;
                  return (
                    <button
                      key={step.face}
                      type="button"
                      onClick={() => setScanIdx(idx)}
                      className={`flex flex-col items-center gap-1 py-2 px-1 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? 'bg-cyan-500/15 border-cyan-400 text-cyan-200'
                          : done
                          ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                          : 'bg-[#0b0e14] border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <span
                        className="w-4 h-4 rounded-sm border border-black/30"
                        style={{ backgroundColor: COLORS[step.centerColor].hex }}
                      />
                      <span>
                        {step.face} {done ? '✓' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Holding Instruction Banner */}
              <div className="flex items-center justify-between gap-3 bg-[#0b0e14] border border-slate-800 rounded-xl px-3.5 py-2.5">
                <div className="space-y-0.5">
                  <div className="text-sm font-bold text-slate-100">{currentStep.title}</div>
                  <div className="text-xs text-slate-400">{currentStep.instruction}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0 text-[11px] text-slate-400">
                  <div className="flex flex-col items-center">
                    <span>Trên</span>
                    <span
                      className="w-5 h-5 rounded border border-black/40 mt-0.5"
                      style={{ backgroundColor: COLORS[currentStep.topColor].hex }}
                    />
                  </div>
                  <div className="flex flex-col items-center">
                    <span>Tâm</span>
                    <span
                      className="w-5 h-5 rounded border border-black/40 mt-0.5"
                      style={{ backgroundColor: COLORS[currentStep.centerColor].hex }}
                    />
                  </div>
                </div>
              </div>

              {/* Live Video Viewport with 3x3 Guide Overlay + 4-Direction Position Compass HUD */}
              <div className="relative aspect-[4/3] w-full bg-[#070a10] rounded-2xl overflow-hidden border border-slate-800 flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`absolute inset-0 w-full h-full object-cover ${mirrorView ? 'scale-x-[-1]' : ''} ${
                    camActive ? 'opacity-100' : 'opacity-0 pointer-events-none'
                  }`}
                />
                <canvas ref={hiddenCanvasRef} className="hidden" />

                {camActive ? (
                  <>
                    {/* Centered 3x3 Alignment Grid with 4-Side Orientation Compass */}
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="relative w-[54%] aspect-square">
                        {/* TOP Direction Badge */}
                        <div className="absolute -top-9 left-1/2 -translate-x-1/2">
                          {renderDirBadge('▲', 'TRÊN', currentStep.topColor)}
                        </div>

                        {/* BOTTOM Direction Badge */}
                        <div className="absolute -bottom-9 left-1/2 -translate-x-1/2">
                          {renderDirBadge('▼', 'DƯỚI', currentStep.bottomColor)}
                        </div>

                        {/* LEFT Direction Badge */}
                        <div className="absolute top-1/2 -left-3 -translate-x-full -translate-y-1/2 hidden sm:block">
                          <div className="flex flex-col items-center gap-1 px-2 py-1.5 rounded-xl bg-slate-950/85 backdrop-blur-md border border-slate-700/80 shadow-lg text-[10px] font-bold text-slate-100">
                            <span className="text-cyan-400">◀ TRÁI</span>
                            <span
                              className="w-4 h-4 rounded-sm border border-white/40"
                              style={{ backgroundColor: COLORS[visualLeftColor].hex }}
                            />
                            <span>{COLORS[visualLeftColor].nameVi}</span>
                          </div>
                        </div>

                        {/* RIGHT Direction Badge */}
                        <div className="absolute top-1/2 -right-3 translate-x-full -translate-y-1/2 hidden sm:block">
                          <div className="flex flex-col items-center gap-1 px-2 py-1.5 rounded-xl bg-slate-950/85 backdrop-blur-md border border-slate-700/80 shadow-lg text-[10px] font-bold text-slate-100">
                            <span className="text-cyan-400">PHẢI ▶</span>
                            <span
                              className="w-4 h-4 rounded-sm border border-white/40"
                              style={{ backgroundColor: COLORS[visualRightColor].hex }}
                            />
                            <span>{COLORS[visualRightColor].nameVi}</span>
                          </div>
                        </div>

                        {/* 3x3 Live Sampling Grid */}
                        <div className="w-full h-full grid grid-cols-3 grid-rows-3 gap-1.5 p-1.5 rounded-xl border-2 border-cyan-400/95 shadow-[0_0_0_9999px_rgba(7,10,16,0.48)]">
                          {Array.from({ length: 9 }, (_, visualIdx) => {
                            const r = Math.floor(visualIdx / 3);
                            const c = visualIdx % 3;
                            const sampleIdx = r * 3 + (mirrorView ? 2 - c : c);
                            const col = livePreview[sampleIdx] ?? currentStep.centerColor;
                            const isCenter = visualIdx === 4;
                            return (
                              <div
                                key={visualIdx}
                                className={`relative rounded-lg border flex flex-col items-center justify-center ${
                                  isCenter ? 'border-cyan-300 bg-cyan-500/10' : 'border-white/45'
                                }`}
                              >
                                <span
                                  className={`${
                                    isCenter ? 'w-6 h-6 ring-2 ring-cyan-300/80' : 'w-5 h-5'
                                  } rounded-full border-2 border-slate-950 shadow-md`}
                                  style={{ backgroundColor: COLORS[col].hex }}
                                />
                                {isCenter && (
                                  <span className="mt-0.5 text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-black/80 text-cyan-200 whitespace-nowrap">
                                    Tâm {currentStep.face} · {COLORS[currentStep.centerColor].nameVi}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Top-left progress pill */}
                    <div className="absolute top-2.5 left-2.5 flex items-center gap-2 bg-black/75 backdrop-blur px-2.5 py-1 rounded-full text-[11px] font-semibold text-cyan-200 border border-cyan-500/35">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      {scannedCount}/6 mặt · Space để chụp
                    </div>

                    {/* Top-right mirror indicator */}
                    <div className="absolute top-2.5 right-2.5 bg-black/75 backdrop-blur px-2.5 py-1 rounded-full text-[10px] font-semibold text-slate-300 border border-slate-700/70">
                      {mirrorView ? 'Góc nhìn gương (trái/phải theo tay bạn)' : 'Góc nhìn thẳng camera'}
                    </div>

                    {/* Bottom turn-direction instruction bar right inside camera viewport */}
                    <div className="pointer-events-none absolute bottom-2 inset-x-3 flex justify-center">
                      <div className="px-3 py-1 rounded-full bg-slate-950/85 backdrop-blur-md border border-cyan-500/35 text-[11px] font-semibold text-cyan-100 text-center shadow-lg">
                        {currentStep.turnCue}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="relative z-10 w-full h-full flex flex-col items-center justify-between p-4 sm:p-5 text-center">
                    {/* Top visual compass indicator */}
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {renderDirBadge('▲', 'TRÊN', currentStep.topColor)}
                      {renderDirBadge('◀', 'TRÁI', visualLeftColor)}
                      {renderDirBadge('▶', 'PHẢI', visualRightColor)}
                      {renderDirBadge('▼', 'DƯỚI', currentStep.bottomColor)}
                    </div>

                    {/* Center CTA + Expected Center Visual */}
                    <div className="space-y-3 my-auto py-2">
                      <div className="flex items-center justify-center gap-3">
                        <div className="w-14 h-14 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                          <Camera className="w-7 h-7" />
                        </div>
                        <div className="grid grid-cols-3 gap-1 p-1.5 rounded-xl bg-slate-950 border border-cyan-400/50">
                          {Array.from({ length: 9 }, (_, i) => (
                            <span
                              key={i}
                              className="w-3.5 h-3.5 rounded-[3px] border border-slate-700/80 flex items-center justify-center text-[8px] font-black"
                              style={{
                                backgroundColor:
                                  i === 4 ? COLORS[currentStep.centerColor].hex : '#131926',
                                color: i === 4 ? '#0f172a' : 'transparent',
                              }}
                            >
                              {i === 4 ? currentStep.face : ''}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="text-sm font-bold text-slate-100">
                          Bật Webcam để quét trực tiếp Rubik của bạn
                        </p>
                        <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                          Khi bật cam, la bàn 4 hướng (Trên / Dưới / Trái / Phải) và tâm mục tiêu sẽ hiện trực tiếp quanh khung 3×3 để bạn căn đặt Rubik cực dễ.
                        </p>
                      </div>
                      {camError && (
                        <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl p-2.5 max-w-md mx-auto">
                          {camError}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={startCamera}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                        Bật Camera ngay
                      </button>
                    </div>

                    {/* Bottom turn guide preview */}
                    <div className="px-3 py-1 rounded-full bg-slate-900/90 border border-slate-800 text-[11px] font-medium text-cyan-200/90">
                      {currentStep.turnCue}
                    </div>
                  </div>
                )}
              </div>

              {/* Camera Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  {camActive ? (
                    <>
                      <button
                        type="button"
                        onClick={captureCurrentFace}
                        className="flex items-center gap-2 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-sm cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                        Chụp mặt {currentStep.face} (Space)
                      </button>
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium cursor-pointer"
                      >
                        <CameraOff className="w-3.5 h-3.5" />
                        Tắt Cam
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={startCamera}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 text-xs font-semibold cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Mở Camera
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setMirrorView((m) => !m)}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border cursor-pointer ${
                      mirrorView
                        ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    Lật gương: {mirrorView ? 'BẬT' : 'TẮT'}
                  </button>
                </div>

                {scannedCount === 6 && (
                  <button
                    type="button"
                    onClick={recalibrateAll}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-semibold hover:bg-emerald-500/25 cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    Cân bằng màu CIELAB (6 tâm)
                  </button>
                )}
              </div>

              {autoCalibrated && (
                <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3.5 py-2">
                  ✓ Đã tự động cân bằng ánh sáng 54 ô bằng 6 tâm màu CIELAB! Nếu có ô nào lệch màu do chói đèn, bạn chỉ cần chạm trực tiếp vào ô đó trên sơ đồ bên phải để chỉnh nhanh.
                </div>
              )}
            </div>
          )}

          {tab === 'scramble' && (
            <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-5 space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-100">Nhập công thức Scramble thực tế</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Dán scramble từ csTimer / WCA hoặc tạo scramble ngẫu nhiên để nghiệm lời giải CFOP, X-Cross, Keyhole & ZBLL!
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
                    Chọn màu ở bảng dưới rồi bấm vào các ô trên sơ đồ 2D bên phải (6 ô tâm được cố định chuẩn WCA).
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
                {(['W', 'Y', 'G', 'B', 'R', 'O'] as ColorCode[]).map((code) => (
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

          {/* Quick Color Palette for quick touch-up even in Camera mode! */}
          {tab === 'camera' && (
            <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-400">
                Sửa nhanh sticker (chọn màu rồi chạm vào ô trên lưới 2D):
              </span>
              <div className="flex items-center gap-1.5">
                {(['W', 'Y', 'G', 'B', 'R', 'O'] as ColorCode[]).map((code) => (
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
            </div>
          )}
        </div>

        {/* Right: Live 3D Preview + Interactive 2D Net + Validation + Solve Button */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Xem trước 3D & Sơ đồ 2D (chạm để sửa màu)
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
                activeFace={tab === 'camera' ? currentStep.face : null}
                compact
              />
            </div>

            {/* Validation Status */}
            {validation.valid ? (
              <div className="flex items-center gap-2.5 bg-emerald-500/10 border border-emerald-500/35 rounded-xl px-3.5 py-2.5 text-emerald-300 text-xs font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Trạng thái Rubik hợp lệ 100% (đủ 9 ô/màu, đúng parity góc & cạnh) — sẵn sàng giải CFOP / ZBLL!
                </span>
              </div>
            ) : (
              <div className="bg-rose-500/10 border border-rose-500/35 rounded-xl p-3 space-y-1">
                <div className="flex items-center gap-1.5 text-rose-300 text-xs font-bold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Trạng thái Rubik chưa hợp lệ — vui lòng kiểm tra lại:
                </div>
                <ul className="list-disc pl-5 text-xs text-rose-200/90 space-y-0.5">
                  {validation.errors.slice(0, 4).map((e, i) => (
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
