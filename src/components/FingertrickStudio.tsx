import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Flame,
  Gauge,
  GraduationCap,
  Hand,
  Pause,
  Play,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  Sparkles,
  Timer,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { CubeState, invertAlg, parseAlg } from '../cube/cubeState';
import {
  COLL_CASES,
  F2L_CASES,
  OLL_CASES,
  PLL_CASES,
  VHLS_CASES,
  WV_CASES,
  ZBLL_CASES,
  ZBLS_CASES,
} from '../data/algDb';
import {
  FINGERTRICK_DRILLS,
  FINGERTRICK_LESSONS,
  TIER_META,
  analyzeAlgFingertricks,
  playMetronomeClick,
} from '../data/fingertricks';
import type {
  FingertrickDrill,
  FingertrickLesson,
  FingertrickTier,
  MoveExecutionStep,
} from '../data/fingertricks';
import {
  HAND_SIZE_PRESETS,
  WRM_V11_NAME,
  WRM_V11_SIZE_MM,
  clampHandDimensions,
  estimatePalmWidthMm,
  getHandFitAdviceVi,
} from '../data/handModel';
import type { HandDimensionsMm } from '../data/handModel';
import { formatDurationMs } from '../store/progressStore';
import type { DrillBestRecord, MasteryLevel } from '../store/progressStore';
import { Cube3D } from './Cube3D';
import type { CubeViewPreset } from './Cube3D';
import { HandVisualizer } from './HandVisualizer';

interface FingertrickStudioProps {
  fingertrickMastery: Record<string, MasteryLevel>;
  drillStats: Record<string, DrillBestRecord>;
  handDimensions: HandDimensionsMm;
  onSetFingertrickMastery: (lessonId: string, level: MasteryLevel) => void;
  onRecordDrillResult: (drillId: string, tps: number, ms: number) => void;
  onSetHandDimensions: (dim: HandDimensionsMm) => void;
}

type StudioSubTab = 'lessons' | 'analyzer' | 'drills';

const SPEED_PRESETS: Array<{ label: string; ms: number }> = [
  { label: '0.25x', ms: 920 },
  { label: '0.5x', ms: 560 },
  { label: '0.75x', ms: 380 },
  { label: '1.0x', ms: 240 },
];

const QUICK_ANALYZE_PRESETS: Array<{ label: string; alg: string }> = [
  { label: 'T-Perm', alg: "R U R' U' R' F R2 U' R' U' R U R' F'" },
  { label: 'Jb-Perm', alg: "R U R' F' R U R' U' R' F R2 U' R' U'" },
  { label: 'RUD V-Perm', alg: "R' U R' U' R D' R' D R' U D' R2 U' R2 D R2" },
  { label: 'RUS Ua (7 STM)', alg: "R2 U' S' U2 S U' R2" },
  { label: 'Yiheng RU Ub', alg: "R' U R' U' R' U' R' U R U R2" },
  { label: 'RUD Ga-Perm', alg: "R2 U R' U R' U' R U' R2 U' D R' U R D'" },
  { label: 'Wide f Back-Slot', alg: "f R f'" },
  { label: 'Sledgehammer', alg: "R' F R F'" },
  { label: 'Sune (Push U)', alg: "R U R' U R U2 R'" },
  { label: 'H-Perm (M2)', alg: 'M2 U M2 U2 M2 U M2' },
];

function buildTimeline(alg: string, startFromSolved: boolean): {
  initialStickers: ReturnType<CubeState['clone']>['stickers'];
  statesAfter: Array<ReturnType<CubeState['clone']>['stickers']>;
  moves: string[];
} {
  const parsed = parseAlg(alg);
  const baseCube = startFromSolved
    ? CubeState.solvedCFOP()
    : CubeState.solvedCFOP().applyAlg(invertAlg(alg));
  const initialStickers = baseCube.stickers.slice();
  const statesAfter: Array<ReturnType<CubeState['clone']>['stickers']> = [];
  const cur = baseCube.clone();
  for (const m of parsed) {
    cur.applyMove(m.base, m.amount);
    statesAfter.push(cur.stickers.slice());
  }
  return {
    initialStickers,
    statesAfter,
    moves: parsed.map((m) => m.raw),
  };
}

function getTpsRank(tps: number, drill: FingertrickDrill): { label: string; badgeClass: string } {
  if (tps >= drill.targetTpsAsian) {
    return {
      label: '👑 Difficulty: Asian!',
      badgeClass: 'bg-rose-500/20 text-rose-200 border-rose-400/50',
    };
  }
  if (tps >= drill.targetTpsPro) {
    return {
      label: '🔥 Cao thủ (Sub-10)',
      badgeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/50',
    };
  }
  if (tps >= drill.targetTpsGood) {
    return {
      label: '⚡ Khá mượt (Sub-15)',
      badgeClass: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50',
    };
  }
  return {
    label: '🌱 Đang rèn nhịp',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
  };
}

export const FingertrickStudio: React.FC<FingertrickStudioProps> = ({
  fingertrickMastery,
  drillStats,
  handDimensions,
  onSetFingertrickMastery,
  onRecordDrillResult,
  onSetHandDimensions,
}) => {
  const [subTab, setSubTab] = useState<StudioSubTab>('lessons');
  const [show3DHands, setShow3DHands] = useState(true);
  const [handsXRay, setHandsXRay] = useState(false);
  const [cubeViewPreset, setCubeViewPreset] = useState<CubeViewPreset>('hands');
  const [lengthInput, setLengthInput] = useState<string>(String(handDimensions.lengthMm));
  const [widthInput, setWidthInput] = useState<string>(String(handDimensions.widthMm));
  const handsOpacity = handsXRay ? 0.5 : 1.0;
  const handFit = useMemo(() => getHandFitAdviceVi(handDimensions), [handDimensions]);

  useEffect(() => {
    setLengthInput(String(handDimensions.lengthMm));
    setWidthInput(String(handDimensions.widthMm));
  }, [handDimensions.lengthMm, handDimensions.widthMm]);

  // =========================================================================
  // SUB-TAB 1: 20-LESSON STRUCTURED CURRICULUM
  // =========================================================================
  const [tierFilter, setTierFilter] = useState<FingertrickTier | 'all'>('all');
  const [selectedLesson, setSelectedLesson] = useState<FingertrickLesson>(FINGERTRICK_LESSONS[0]);
  const [lessonCursor, setLessonCursor] = useState(-1);
  const [lessonPlaying, setLessonPlaying] = useState(false);
  const [lessonSpeedMs, setLessonSpeedMs] = useState(560);
  const [lessonAnim, setLessonAnim] = useState<{ move: string; nonce: number } | null>(null);

  const filteredLessons = useMemo(
    () =>
      tierFilter === 'all'
        ? FINGERTRICK_LESSONS
        : FINGERTRICK_LESSONS.filter((l) => l.tier === tierFilter),
    [tierFilter]
  );

  const masteredLessonCount = useMemo(
    () =>
      FINGERTRICK_LESSONS.filter((l) => fingertrickMastery[l.id] === 'mastered').length,
    [fingertrickMastery]
  );
  const learningLessonCount = useMemo(
    () =>
      FINGERTRICK_LESSONS.filter((l) => fingertrickMastery[l.id] === 'learning').length,
    [fingertrickMastery]
  );

  const lessonAnalysis = useMemo(
    () => analyzeAlgFingertricks(selectedLesson.drillAlg),
    [selectedLesson]
  );
  const lessonTimeline = useMemo(
    () => buildTimeline(selectedLesson.drillAlg, true),
    [selectedLesson]
  );

  useEffect(() => {
    setLessonCursor(-1);
    setLessonPlaying(false);
    setLessonAnim(null);
  }, [selectedLesson]);

  useEffect(() => {
    if (!lessonPlaying) return;
    if (lessonCursor >= lessonTimeline.moves.length - 1) {
      setLessonPlaying(false);
      return;
    }
    const t = window.setTimeout(() => {
      const next = lessonCursor + 1;
      setLessonCursor(next);
      setLessonAnim({ move: lessonTimeline.moves[next], nonce: Date.now() + next });
    }, lessonSpeedMs);
    return () => window.clearTimeout(t);
  }, [lessonPlaying, lessonCursor, lessonTimeline, lessonSpeedMs]);

  const lessonStickers =
    lessonCursor >= 0 && lessonCursor < lessonTimeline.statesAfter.length
      ? lessonTimeline.statesAfter[lessonCursor]
      : lessonTimeline.initialStickers;
  const lessonActiveStep: MoveExecutionStep | null =
    lessonCursor >= 0 && lessonCursor < lessonAnalysis.steps.length
      ? lessonAnalysis.steps[lessonCursor]
      : null;

  // =========================================================================
  // SUB-TAB 2: CUSTOM ALG FINGERTRICK ANALYZER
  // =========================================================================
  const [customAlg, setCustomAlg] = useState("R U R' U' R' F R2 U' R' U' R U R' F'");
  const [caseSearch, setCaseSearch] = useState('');
  const [anCursor, setAnCursor] = useState(-1);
  const [anPlaying, setAnPlaying] = useState(false);
  const [anSpeedMs, setAnSpeedMs] = useState(560);
  const [anAnim, setAnAnim] = useState<{ move: string; nonce: number } | null>(null);

  const anAnalysis = useMemo(() => analyzeAlgFingertricks(customAlg), [customAlg]);
  const anTimeline = useMemo(() => buildTimeline(customAlg, false), [customAlg]);

  const allLibraryAlgs = useMemo<Array<{ id: string; name: string; alg: string }>>(
    () => [
      ...PLL_CASES,
      ...OLL_CASES,
      ...F2L_CASES,
      ...COLL_CASES,
      ...WV_CASES,
      ...VHLS_CASES,
      ...ZBLS_CASES,
      ...ZBLL_CASES,
    ],
    []
  );

  const caseMatches = useMemo(() => {
    const q = caseSearch.trim().toLowerCase();
    if (!q) return [];
    return allLibraryAlgs
      .filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.id.toLowerCase().includes(q) ||
          a.alg.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [caseSearch, allLibraryAlgs]);

  useEffect(() => {
    setAnCursor(-1);
    setAnPlaying(false);
    setAnAnim(null);
  }, [customAlg]);

  useEffect(() => {
    if (!anPlaying) return;
    if (anCursor >= anTimeline.moves.length - 1) {
      setAnPlaying(false);
      return;
    }
    const t = window.setTimeout(() => {
      const next = anCursor + 1;
      setAnCursor(next);
      setAnAnim({ move: anTimeline.moves[next], nonce: Date.now() + next });
    }, anSpeedMs);
    return () => window.clearTimeout(t);
  }, [anPlaying, anCursor, anTimeline, anSpeedMs]);

  const anStickers =
    anCursor >= 0 && anCursor < anTimeline.statesAfter.length
      ? anTimeline.statesAfter[anCursor]
      : anTimeline.initialStickers;
  const anActiveStep: MoveExecutionStep | null =
    anCursor >= 0 && anCursor < anAnalysis.steps.length ? anAnalysis.steps[anCursor] : null;

  // =========================================================================
  // SUB-TAB 3: TPS METRONOME & SPACEBAR DRILL TIMER
  // =========================================================================
  const [selectedDrill, setSelectedDrill] = useState<FingertrickDrill>(FINGERTRICK_DRILLS[0]);
  const [metroActive, setMetroActive] = useState(false);
  const [metroTps, setMetroTps] = useState(5.0);
  const [metroSound, setMetroSound] = useState(true);
  const [metroBeat, setMetroBeat] = useState(0);

  // Drill timer states
  const [timerPhase, setTimerPhase] = useState<'idle' | 'holding' | 'ready' | 'running'>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [lastRun, setLastRun] = useState<{ ms: number; tps: number; isNewPb: boolean } | null>(
    null
  );
  const holdTimerRef = useRef<number | null>(null);
  const runStartRef = useRef<number>(0);
  const rafRef = useRef<number>(0);
  const timerPhaseRef = useRef(timerPhase);
  timerPhaseRef.current = timerPhase;

  // Drill unit demo playback
  const [drillCursor, setDrillCursor] = useState(-1);
  const [drillPlaying, setDrillPlaying] = useState(false);
  const [drillAnim, setDrillAnim] = useState<{ move: string; nonce: number } | null>(null);

  const drillAnalysis = useMemo(
    () => analyzeAlgFingertricks(selectedDrill.unitAlg),
    [selectedDrill]
  );
  const drillTimeline = useMemo(
    () => buildTimeline(selectedDrill.unitAlg, true),
    [selectedDrill]
  );

  useEffect(() => {
    setDrillCursor(-1);
    setDrillPlaying(false);
    setDrillAnim(null);
    setLastRun(null);
    setElapsedMs(0);
  }, [selectedDrill]);

  useEffect(() => {
    if (!drillPlaying) return;
    if (drillCursor >= drillTimeline.moves.length - 1) {
      setDrillPlaying(false);
      return;
    }
    const t = window.setTimeout(() => {
      const next = drillCursor + 1;
      setDrillCursor(next);
      setDrillAnim({ move: drillTimeline.moves[next], nonce: Date.now() + next });
    }, 360);
    return () => window.clearTimeout(t);
  }, [drillPlaying, drillCursor, drillTimeline]);

  // Metronome interval
  useEffect(() => {
    if (!metroActive || subTab !== 'drills') return;
    const intervalMs = Math.max(80, Math.round(1000 / metroTps));
    let beat = 0;
    const id = window.setInterval(() => {
      beat = (beat + 1) % 4;
      setMetroBeat(beat);
      if (metroSound) playMetronomeClick(beat === 0);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [metroActive, metroTps, metroSound, subTab]);

  // Live timer RAF
  useEffect(() => {
    if (timerPhase !== 'running') return;
    const loop = () => {
      setElapsedMs(performance.now() - runStartRef.current);
      rafRef.current = window.requestAnimationFrame(loop);
    };
    rafRef.current = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafRef.current);
  }, [timerPhase]);

  const stopDrillRun = useCallback(() => {
    const finalMs = Math.max(120, performance.now() - runStartRef.current);
    setElapsedMs(finalMs);
    setTimerPhase('idle');
    const tps = Number((selectedDrill.totalMoves / (finalMs / 1000)).toFixed(2));
    const prevBest = drillStats[selectedDrill.id]?.bestTps ?? 0;
    const isNewPb = tps > prevBest;
    setLastRun({ ms: finalMs, tps, isNewPb });
    onRecordDrillResult(selectedDrill.id, tps, finalMs);
  }, [selectedDrill, drillStats, onRecordDrillResult]);

  const beginHold = useCallback(() => {
    if (timerPhaseRef.current === 'running') {
      stopDrillRun();
      return;
    }
    if (timerPhaseRef.current !== 'idle') return;
    setTimerPhase('holding');
    holdTimerRef.current = window.setTimeout(() => {
      setTimerPhase('ready');
    }, 240);
  }, [stopDrillRun]);

  const releaseHold = useCallback(() => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (timerPhaseRef.current === 'ready') {
      runStartRef.current = performance.now();
      setElapsedMs(0);
      setTimerPhase('running');
    } else if (timerPhaseRef.current === 'holding') {
      setTimerPhase('idle');
    }
  }, []);

  // Keyboard WCA Spacebar Timer for Drills tab
  useEffect(() => {
    if (subTab !== 'drills') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (timerPhaseRef.current === 'running') {
        e.preventDefault();
        stopDrillRun();
        return;
      }
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        beginHold();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        releaseHold();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [subTab, beginHold, releaseHold, stopDrillRun]);

  const openLessonDrillInMetronome = (lesson: FingertrickLesson) => {
    const found = FINGERTRICK_DRILLS.find((d) => d.id === lesson.drillId) ?? FINGERTRICK_DRILLS[0];
    setSelectedDrill(found);
    setSubTab('drills');
  };

  const openLessonInAnalyzer = (lesson: FingertrickLesson) => {
    setCustomAlg(lesson.drillAlg);
    setSubTab('analyzer');
  };

  const drillStickers =
    drillCursor >= 0 && drillCursor < drillTimeline.statesAfter.length
      ? drillTimeline.statesAfter[drillCursor]
      : drillTimeline.initialStickers;
  const drillActiveStep: MoveExecutionStep | null =
    drillCursor >= 0 && drillCursor < drillAnalysis.steps.length
      ? drillAnalysis.steps[drillCursor]
      : null;

  const currentDrillRecord = drillStats[selectedDrill.id];

  return (
    <div className="space-y-5">
      {/* Top Hero Header & Sub-Tab Switcher */}
      <div className="bg-gradient-to-br from-[#111829] via-[#101624] to-[#0d1420] border border-cyan-500/25 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300">
                <Hand className="w-4 h-4" />
              </span>
              <h2 className="text-lg sm:text-xl font-black text-white tracking-tight">
                Học Viện Fingertrick <span className="text-cyan-400">· 10 Ngón Tương Tác</span>
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              Mô phỏng trực quan 2 bàn tay đồng bộ 3D từng nước đi · Lộ trình 20 kỹ thuật từ Sub-30 đến Sub-5 · Tự phân tích ngón &amp; Regrip cho mọi công thức · Phòng tập Metronome &amp; TPS!
            </p>
          </div>

          {/* Mastery Progress Pill */}
          <div className="flex items-center gap-3 bg-[#0b0e14] border border-slate-800 rounded-xl px-3.5 py-2">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                Tiến độ 20 kỹ thuật
              </div>
              <div className="text-sm font-black text-emerald-300">
                {masteredLessonCount}/20 Thành thạo{' '}
                {learningLessonCount > 0 && (
                  <span className="text-xs font-semibold text-amber-300">
                    · {learningLessonCount} đang tập
                  </span>
                )}
              </div>
            </div>
            <div className="w-20 h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-emerald-400 to-cyan-400 transition-all"
                style={{ width: `${Math.round((masteredLessonCount / FINGERTRICK_LESSONS.length) * 100)}%` }}
              />
            </div>
          </div>
        </div>

        {/* 3 Sub-Tabs */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubTab('lessons')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              subTab === 'lessons'
                ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
                : 'bg-[#0b0e14] text-slate-300 border border-slate-800 hover:border-slate-700'
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            Lộ trình 20 Kỹ thuật (4 Cấp)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('analyzer')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              subTab === 'analyzer'
                ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
                : 'bg-[#0b0e14] text-slate-300 border border-slate-800 hover:border-slate-700'
            }`}
          >
            <Search className="w-4 h-4" />
            Phân tích Ngón Công thức Bất kỳ
          </button>
          <button
            type="button"
            onClick={() => setSubTab('drills')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              subTab === 'drills'
                ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
                : 'bg-[#0b0e14] text-slate-300 border border-slate-800 hover:border-slate-700'
            }`}
          >
            <Gauge className="w-4 h-4" />
            Phòng tập TPS &amp; Metronome ({FINGERTRICK_DRILLS.length} Drill)
          </button>
        </div>

        {/* Real-World 1:1 Scale Selector: MoYu WeiLong WRM V11 (55.5 mm) vs Human Hand Size */}
        <div className="bg-[#0b0e14]/90 border border-slate-800/90 rounded-xl px-3.5 py-2.5 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/40 text-amber-200 text-[11px] font-extrabold">
                🧊 {WRM_V11_NAME} · {WRM_V11_SIZE_MM} mm
              </span>
              <span className="text-[11px] font-bold text-slate-400">Size tay 3D (Tỷ lệ thật):</span>
              <div className="flex flex-wrap items-center gap-1">
                {HAND_SIZE_PRESETS.map((p) => {
                  const active = handDimensions.preset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      title={p.descVi}
                      onClick={() =>
                        onSetHandDimensions({
                          preset: p.id,
                          lengthMm: p.lengthMm,
                          widthMm: p.widthMm,
                        })
                      }
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                        active
                          ? 'bg-cyan-500 text-slate-950 border-cyan-300'
                          : 'bg-[#111622] text-slate-300 border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      {p.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Exact Custom Millimeter Inputs */}
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <label className="flex items-center gap-1.5 text-slate-300 font-semibold">
                <span>Dài tay:</span>
                <input
                  type="number"
                  min={135}
                  max={235}
                  value={lengthInput}
                  onChange={(e) => {
                    const txt = e.target.value;
                    setLengthInput(txt);
                    const rawL = Number(txt);
                    if (Number.isFinite(rawL) && rawL >= 135 && rawL <= 235) {
                      const estW = estimatePalmWidthMm(rawL);
                      onSetHandDimensions({
                        preset: 'custom',
                        lengthMm: Math.round(rawL),
                        widthMm: estW,
                      });
                    }
                  }}
                  onBlur={() => {
                    const rawL = Number(lengthInput);
                    const clamped = clampHandDimensions(rawL, estimatePalmWidthMm(Number.isFinite(rawL) ? rawL : handDimensions.lengthMm));
                    setLengthInput(String(clamped.lengthMm));
                    setWidthInput(String(clamped.widthMm));
                    onSetHandDimensions({
                      preset: 'custom',
                      lengthMm: clamped.lengthMm,
                      widthMm: clamped.widthMm,
                    });
                  }}
                  className="w-16 px-2 py-1 rounded-lg bg-[#111622] border border-slate-700 focus:border-cyan-400 focus:outline-none font-mono text-xs text-cyan-200 text-center"
                />
                <span className="text-slate-500 font-mono">mm</span>
              </label>
              <label className="flex items-center gap-1.5 text-slate-300 font-semibold">
                <span>Rộng lòng:</span>
                <input
                  type="number"
                  min={60}
                  max={115}
                  value={widthInput}
                  onChange={(e) => {
                    const txt = e.target.value;
                    setWidthInput(txt);
                    const rawW = Number(txt);
                    if (Number.isFinite(rawW) && rawW >= 60 && rawW <= 115) {
                      onSetHandDimensions({
                        preset: 'custom',
                        lengthMm: handDimensions.lengthMm,
                        widthMm: Math.round(rawW),
                      });
                    }
                  }}
                  onBlur={() => {
                    const clamped = clampHandDimensions(handDimensions.lengthMm, Number(widthInput));
                    setWidthInput(String(clamped.widthMm));
                    onSetHandDimensions({
                      preset: 'custom',
                      lengthMm: clamped.lengthMm,
                      widthMm: clamped.widthMm,
                    });
                  }}
                  className="w-15 px-2 py-1 rounded-lg bg-[#111622] border border-slate-700 focus:border-cyan-400 focus:outline-none font-mono text-xs text-cyan-200 text-center"
                />
                <span className="text-slate-500 font-mono">mm</span>
              </label>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-mono text-[10px] font-bold">
                {handFit.ratioLabel}
              </span>
            </div>
          </div>
          <div className="text-[11px] text-slate-400 leading-snug">
            📏 <strong className="text-slate-300">Cách đo tay:</strong> Dài tay = từ nếp gấp cổ tay đến đỉnh ngón giữa · Rộng lòng = ngang 4 khớp gốc ngón tay. {handFit.tipVi}
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* SUB-TAB 1: 20-LESSON STRUCTURED CURRICULUM                            */}
      {/* ===================================================================== */}
      {subTab === 'lessons' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Tier Filters + Lesson List */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex flex-wrap gap-1.5 bg-[#111622] border border-slate-800/90 rounded-2xl p-2">
              <button
                type="button"
                onClick={() => setTierFilter('all')}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer ${
                  tierFilter === 'all'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                Tất cả (20)
              </button>
              {([1, 2, 3, 4] as FingertrickTier[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTierFilter(t)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer ${
                    tierFilter === t
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  Cấp {t}
                </button>
              ))}
            </div>

            <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-2.5 space-y-1.5 max-h-[760px] overflow-y-auto">
              {filteredLessons.map((lesson, idx) => {
                const active = selectedLesson.id === lesson.id;
                const status = fingertrickMastery[lesson.id] ?? 'unlearned';
                const meta = TIER_META[lesson.tier];

                return (
                  <button
                    key={lesson.id}
                    type="button"
                    onClick={() => setSelectedLesson(lesson)}
                    className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                      active
                        ? 'bg-cyan-500/12 border-cyan-400/60 shadow-md shadow-cyan-500/10'
                        : 'bg-[#0b0e14] border-slate-800/80 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${meta.badgeClass}`}
                      >
                        {meta.name} · {meta.goal}
                      </span>
                      <span className="text-[10px] font-bold">
                        {status === 'mastered' ? (
                          <span className="text-emerald-400">✓ Thành thạo</span>
                        ) : status === 'learning' ? (
                          <span className="text-amber-300">● Đang tập</span>
                        ) : (
                          <span className="text-slate-500">#{idx + 1}</span>
                        )}
                      </span>
                    </div>
                    <div className="text-xs sm:text-sm font-extrabold text-white">
                      {lesson.title}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-slate-400">
                      <div className="flex flex-wrap gap-1">
                        {lesson.keyMoves.map((km, ki) => (
                          <span
                            key={ki}
                            className="px-1.5 py-0.5 rounded bg-slate-800/90 text-cyan-300 font-mono text-[10px] font-bold"
                          >
                            {km}
                          </span>
                        ))}
                      </div>
                      <span className="font-mono text-[10px] text-emerald-300 font-bold">
                        {lesson.targetTps}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Interactive 3D + 10-Finger Visualizer + Lesson Guide */}
          <div className="lg:col-span-7 space-y-4">
            <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-4">
              {/* Lesson Title & Mastery Controls */}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${
                        TIER_META[selectedLesson.tier].badgeClass
                      }`}
                    >
                      {TIER_META[selectedLesson.tier].name} · {TIER_META[selectedLesson.tier].goal}
                    </span>
                    <span className="text-[11px] font-mono text-emerald-300 font-bold">
                      Mục tiêu: {selectedLesson.targetTps}
                    </span>
                  </div>
                  <h3 className="text-lg font-black text-white">{selectedLesson.title}</h3>
                  <p className="text-xs text-slate-400">{selectedLesson.subtitle}</p>
                </div>

                {/* Mastery 3-state selector */}
                <div className="flex items-center gap-1 bg-[#0b0e14] border border-slate-800 rounded-xl p-1">
                  {(
                    [
                      { id: 'unlearned', label: 'Chưa tập' },
                      { id: 'learning', label: 'Đang tập' },
                      { id: 'mastered', label: 'Thành thạo ✓' },
                    ] as Array<{ id: MasteryLevel; label: string }>
                  ).map((opt) => {
                    const cur = fingertrickMastery[selectedLesson.id] ?? 'unlearned';
                    const isOn = cur === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onSetFingertrickMastery(selectedLesson.id, opt.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                          isOn
                            ? opt.id === 'mastered'
                              ? 'bg-emerald-500 text-slate-950'
                              : opt.id === 'learning'
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-slate-700 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3D Cube + Articulated 3D Hands + 2D 10-Finger Visualizer */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
                <div className="md:col-span-6 rounded-2xl bg-[#090c12] border border-slate-800 overflow-hidden flex flex-col justify-between">
                  {/* 3D Hands Toggle + X-Ray + Camera Angle Bar */}
                  <div className="px-2.5 py-2 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-1.5 bg-[#0c1018]">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setShow3DHands((v) => !v)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-extrabold border transition-colors cursor-pointer ${
                          show3DHands
                            ? 'bg-cyan-500/20 border-cyan-400/55 text-cyan-200'
                            : 'bg-slate-800/80 border-slate-700 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        🖐️ Tay 3D: {show3DHands ? 'BẬT' : 'TẮT'}
                      </button>
                      {show3DHands && (
                        <button
                          type="button"
                          onClick={() => setHandsXRay((v) => !v)}
                          title="Chế độ bán trong suốt để nhìn xuyên qua ngón tay vào màu mặt cube"
                          className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                            handsXRay
                              ? 'bg-amber-500/20 border-amber-400/55 text-amber-200'
                              : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white'
                          }`}
                        >
                          {handsXRay ? '👁️ X-Ray' : '👁️ Da thật'}
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      {(
                        [
                          { id: 'hands', label: 'Chuẩn' },
                          { id: 'back', label: 'Sau (B)' },
                          { id: 'top', label: 'Đỉnh (U)' },
                          { id: 'bottom', label: 'Đáy (D)' },
                        ] as Array<{ id: CubeViewPreset; label: string }>
                      ).map((vp) => (
                        <button
                          key={vp.id}
                          type="button"
                          onClick={() => setCubeViewPreset(vp.id)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer transition-colors ${
                            cubeViewPreset === vp.id
                              ? 'bg-cyan-500 text-slate-950'
                              : 'bg-slate-800/80 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {vp.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <Cube3D
                    stickers={lessonStickers}
                    activeMove={lessonAnim}
                    animationDurationMs={Math.max(130, Math.min(680, Math.round(lessonSpeedMs * 0.76)))}
                    show3DHands={show3DHands}
                    handDimensions={handDimensions}
                    handsOpacity={handsOpacity}
                    fingerStep={lessonActiveStep}
                    viewPreset={cubeViewPreset}
                    height={300}
                  />
                  <div className="px-3 py-2 border-t border-slate-800/80 bg-[#0c1018] flex flex-wrap items-center justify-between gap-1 text-[10px]">
                    <span className="text-slate-300">
                      Bài lặp:{' '}
                      <strong className="font-mono text-cyan-300">{selectedLesson.drillAlg}</strong>
                      <span className="text-slate-400 ml-1">(×{selectedLesson.cycleOrder})</span>
                    </span>
                    <span className="text-slate-400 font-mono">
                      WRM V11 55.5mm · Tay {handDimensions.lengthMm}×{handDimensions.widthMm}mm
                    </span>
                  </div>
                </div>

                {/* Live 10-Finger 2-Hand Visualizer */}
                <div className="md:col-span-6 flex flex-col justify-between">
                  <HandVisualizer
                    step={lessonActiveStep}
                    idleLabel="Bấm Play hoặc chọn bất kỳ nước nào bên dưới để xem ngón tay!"
                  />
                </div>
              </div>

              {/* Playback Toolbar + Speed Presets */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0b0e14] border border-slate-800 rounded-xl px-3 py-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setLessonPlaying(false);
                      setLessonCursor(-1);
                      setLessonAnim(null);
                    }}
                    className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                    title="Về đầu"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLessonPlaying(false);
                      setLessonAnim(null);
                      setLessonCursor((c) => Math.max(-1, c - 1));
                    }}
                    className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                    title="Lùi 1 nước"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (lessonPlaying) {
                        setLessonPlaying(false);
                      } else {
                        if (lessonCursor >= lessonTimeline.moves.length - 1) setLessonCursor(-1);
                        setLessonPlaying(true);
                      }
                    }}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs cursor-pointer"
                  >
                    {lessonPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5" /> Dừng
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" /> Xem mô phỏng ngón
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLessonPlaying(false);
                      const next = Math.min(lessonTimeline.moves.length - 1, lessonCursor + 1);
                      setLessonCursor(next);
                      if (next >= 0) {
                        setLessonAnim({ move: lessonTimeline.moves[next], nonce: Date.now() });
                      }
                    }}
                    className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                    title="Tiến 1 nước"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Speed Selector */}
                <div className="flex items-center gap-1">
                  <span className="text-[11px] text-slate-400 mr-1">Tốc độ:</span>
                  {SPEED_PRESETS.map((sp) => (
                    <button
                      key={sp.label}
                      type="button"
                      onClick={() => setLessonSpeedMs(sp.ms)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-mono font-bold cursor-pointer ${
                        lessonSpeedMs === sp.ms
                          ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/45'
                          : 'text-slate-400 hover:bg-slate-800'
                      }`}
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Clickable Move Strip */}
              <div className="flex flex-wrap gap-1.5">
                {lessonAnalysis.steps.map((st) => {
                  const isActive = lessonCursor === st.index;
                  const isPast = lessonCursor > st.index;
                  return (
                    <button
                      key={st.index}
                      type="button"
                      onClick={() => {
                        setLessonPlaying(false);
                        setLessonCursor(st.index);
                        setLessonAnim({ move: st.move, nonce: Date.now() });
                      }}
                      className={`px-2.5 py-1.5 rounded-lg font-mono text-xs font-extrabold border transition-all cursor-pointer flex items-center gap-1 ${
                        isActive
                          ? 'bg-cyan-500 text-slate-950 border-cyan-300 scale-105 shadow-lg shadow-cyan-500/25'
                          : st.isRegrip
                          ? 'bg-amber-500/15 text-amber-200 border-amber-500/40'
                          : isPast
                          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                          : 'bg-[#0b0e14] text-slate-200 border-slate-800 hover:border-cyan-500/50'
                      }`}
                    >
                      <span>{st.move}</span>
                      {(st.isSimultaneousWithNext || st.isSimultaneousWithPrev) && (
                        <span className="text-[10px]">⚡</span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Guide & Pro Secret Cards */}
              <div className="space-y-3 pt-1">
                <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                  {selectedLesson.summaryVi}
                </p>

                <div className="bg-[#0b0e14] border border-slate-800 rounded-xl p-3.5 space-y-2">
                  <div className="text-xs font-extrabold text-cyan-300 uppercase tracking-wider">
                    Cách đặt ngón &amp; thao tác từng bước
                  </div>
                  <ol className="list-decimal pl-5 space-y-1.5 text-xs text-slate-300 leading-relaxed">
                    {selectedLesson.stepsVi.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-3 space-y-1">
                    <div className="text-[11px] font-extrabold text-rose-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Lỗi thường gặp cần tránh
                    </div>
                    <p className="text-xs text-rose-100/90 leading-relaxed">
                      {selectedLesson.commonMistakeVi}
                    </p>
                  </div>
                  <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 space-y-1">
                    <div className="text-[11px] font-extrabold text-emerald-300 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      Bí kíp Pro
                    </div>
                    <p className="text-xs text-emerald-100/90 leading-relaxed">
                      {selectedLesson.proSecretVi}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openLessonDrillInMetronome(selectedLesson)}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-slate-950 font-extrabold text-xs cursor-pointer"
                  >
                    <Gauge className="w-3.5 h-3.5" />
                    Tập Drill này với Metronome &amp; Đo TPS
                  </button>
                  <button
                    type="button"
                    onClick={() => openLessonInAnalyzer(selectedLesson)}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                    Xem bảng chi tiết từng ngón
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 2: CUSTOM ALG FINGERTRICK ANALYZER                            */}
      {/* ===================================================================== */}
      {subTab === 'analyzer' && (
        <div className="space-y-4">
          {/* Input + Quick Presets + 992-Case Search */}
          <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-3.5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
              <div className="lg:col-span-8 space-y-1.5">
                <label className="text-xs font-bold text-slate-300">
                  Dán công thức bất kỳ (hỗ trợ R U F D L B, Wide r/f/u, Slice M/S/E, x/y/z):
                </label>
                <input
                  type="text"
                  value={customAlg}
                  onChange={(e) => setCustomAlg(e.target.value)}
                  placeholder="VD: R U R' U' R' F R2 U' R' U' R U R' F'"
                  className="w-full rounded-xl bg-[#0b0e14] border border-slate-700 focus:border-cyan-400 focus:outline-none px-3.5 py-2.5 font-mono text-sm text-cyan-100"
                />
              </div>
              <div className="lg:col-span-4 space-y-1.5 relative">
                <label className="text-xs font-bold text-slate-300">
                  Hoặc nạp nhanh từ Thư viện 992 case:
                </label>
                <input
                  type="text"
                  value={caseSearch}
                  onChange={(e) => setCaseSearch(e.target.value)}
                  placeholder="Tìm VD: T-Perm, OLL 21, ZBLL T..."
                  className="w-full rounded-xl bg-[#0b0e14] border border-slate-700 focus:border-cyan-400 focus:outline-none px-3.5 py-2.5 text-xs text-slate-100"
                />
                {caseMatches.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-20 bg-[#0d121d] border border-slate-700 rounded-xl shadow-2xl overflow-hidden">
                    {caseMatches.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setCustomAlg(item.alg);
                          setCaseSearch('');
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-slate-800 flex items-center justify-between gap-2 text-xs border-b border-slate-800/80 last:border-b-0 cursor-pointer"
                      >
                        <span className="font-bold text-cyan-300 shrink-0">{item.name}</span>
                        <span className="font-mono text-[11px] text-slate-400 truncate">
                          {item.alg}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Quick Pro Presets */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-400 mr-1">Mẫu Pro nhanh:</span>
              {QUICK_ANALYZE_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setCustomAlg(p.alg)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                    customAlg.trim() === p.alg
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-[#0b0e14] border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* 4 Live Fingertrick Scorecards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-[#111622] border border-slate-800 rounded-2xl p-3.5">
              <div className="text-[11px] text-slate-400 font-semibold">Độ mượt Fingertrick</div>
              <div
                className={`text-2xl font-black mt-0.5 ${
                  anAnalysis.smoothnessScore >= 85
                    ? 'text-emerald-300'
                    : anAnalysis.smoothnessScore >= 65
                    ? 'text-cyan-300'
                    : 'text-amber-300'
                }`}
              >
                {anAnalysis.smoothnessScore}/100
              </div>
            </div>
            <div className="bg-[#111622] border border-slate-800 rounded-2xl p-3.5">
              <div className="text-[11px] text-slate-400 font-semibold">Số lần Regrip / Xoay khối</div>
              <div
                className={`text-2xl font-black mt-0.5 ${
                  anAnalysis.regripCount === 0 ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {anAnalysis.regripCount}
              </div>
            </div>
            <div className="bg-[#111622] border border-slate-800 rounded-2xl p-3.5">
              <div className="text-[11px] text-slate-400 font-semibold">Kỹ thuật Pro (Push/Pinch/Kép)</div>
              <div className="text-2xl font-black text-cyan-300 mt-0.5">
                {anAnalysis.proTrickCount}
              </div>
            </div>
            <div className="bg-[#111622] border border-slate-800 rounded-2xl p-3.5">
              <div className="text-[11px] text-slate-400 font-semibold">Cặp xoay kép đồng thời</div>
              <div className="text-2xl font-black text-amber-300 mt-0.5">
                {anAnalysis.simultaneousCount}
              </div>
            </div>
          </div>

          {/* 3D + 10-Finger Visualizer + Advice */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 bg-[#111622] border border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="rounded-xl bg-[#090c12] border border-slate-800 overflow-hidden">
                <div className="px-2.5 py-2 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-1.5 bg-[#0c1018]">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setShow3DHands((v) => !v)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-extrabold border transition-colors cursor-pointer ${
                        show3DHands
                          ? 'bg-cyan-500/20 border-cyan-400/55 text-cyan-200'
                          : 'bg-slate-800/80 border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      🖐️ Tay 3D: {show3DHands ? 'BẬT' : 'TẮT'}
                    </button>
                    {show3DHands && (
                      <button
                        type="button"
                        onClick={() => setHandsXRay((v) => !v)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                          handsXRay
                            ? 'bg-amber-500/20 border-amber-400/55 text-amber-200'
                            : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white'
                        }`}
                      >
                        {handsXRay ? '👁️ X-Ray' : '👁️ Da thật'}
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'hands', label: 'Chuẩn' },
                        { id: 'back', label: 'Sau (B)' },
                        { id: 'top', label: 'Đỉnh (U)' },
                        { id: 'bottom', label: 'Đáy (D)' },
                      ] as Array<{ id: CubeViewPreset; label: string }>
                    ).map((vp) => (
                      <button
                        key={vp.id}
                        type="button"
                        onClick={() => setCubeViewPreset(vp.id)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer transition-colors ${
                          cubeViewPreset === vp.id
                            ? 'bg-cyan-500 text-slate-950'
                            : 'bg-slate-800/80 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {vp.label}
                      </button>
                    ))}
                  </div>
                </div>
                <Cube3D
                  stickers={anStickers}
                  activeMove={anAnim}
                  animationDurationMs={Math.max(130, Math.min(680, Math.round(anSpeedMs * 0.76)))}
                  show3DHands={show3DHands}
                  handDimensions={handDimensions}
                  handsOpacity={handsOpacity}
                  fingerStep={anActiveStep}
                  viewPreset={cubeViewPreset}
                  height={300}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAnPlaying(false);
                      setAnCursor(-1);
                      setAnAnim(null);
                    }}
                    className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAnPlaying(false);
                      setAnAnim(null);
                      setAnCursor((c) => Math.max(-1, c - 1));
                    }}
                    className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (anPlaying) setAnPlaying(false);
                      else {
                        if (anCursor >= anTimeline.moves.length - 1) setAnCursor(-1);
                        setAnPlaying(true);
                      }
                    }}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs cursor-pointer"
                  >
                    {anPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {anPlaying ? 'Dừng' : 'Chạy 3D + Ngón'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAnPlaying(false);
                      const next = Math.min(anTimeline.moves.length - 1, anCursor + 1);
                      setAnCursor(next);
                      if (next >= 0) setAnAnim({ move: anTimeline.moves[next], nonce: Date.now() });
                    }}
                    className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  {SPEED_PRESETS.map((sp) => (
                    <button
                      key={sp.label}
                      type="button"
                      onClick={() => setAnSpeedMs(sp.ms)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold cursor-pointer ${
                        anSpeedMs === sp.ms
                          ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/45'
                          : 'text-slate-400 hover:bg-slate-800'
                      }`}
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-[#0b0e14] border border-slate-800 rounded-xl p-3 space-y-1.5 text-xs">
                <div className="font-bold text-cyan-300">
                  🎯 Thế cầm khởi đầu gợi ý:
                </div>
                <p className="text-slate-300 leading-relaxed">{anAnalysis.recommendedStartGrip}</p>
                {anAnalysis.adviceVi.map((adv, idx) => (
                  <p key={idx} className="text-slate-400 leading-relaxed pt-1 border-t border-slate-800/80">
                    {adv}
                  </p>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7 space-y-3">
              <HandVisualizer
                step={anActiveStep}
                idleLabel="Bấm 'Chạy 3D + Ngón' hoặc chạm bất kỳ hàng nào bên dưới để soi từng ngón!"
              />

              {/* Move-by-move Finger Table */}
              <div className="bg-[#111622] border border-slate-800 rounded-2xl overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between text-xs font-bold text-slate-300">
                  <span>Phân rã ngón tay từng nước ({anAnalysis.steps.length} bước · {anAnalysis.htm} HTM)</span>
                  <span className="text-[11px] text-slate-500">Chạm từng dòng để nhảy tới bước đó</span>
                </div>
                <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-800/70">
                  {anAnalysis.steps.map((st) => {
                    const active = anCursor === st.index;
                    return (
                      <button
                        key={st.index}
                        type="button"
                        onClick={() => {
                          setAnPlaying(false);
                          setAnCursor(st.index);
                          setAnAnim({ move: st.move, nonce: Date.now() });
                        }}
                        className={`w-full text-left px-3.5 py-2.5 flex items-center gap-3 transition-colors cursor-pointer ${
                          active ? 'bg-cyan-500/15' : 'hover:bg-slate-800/50'
                        }`}
                      >
                        <span className="text-[10px] font-mono text-slate-500 w-5">
                          #{st.index + 1}
                        </span>
                        <span
                          className={`w-10 text-center py-0.5 rounded font-mono text-xs font-black shrink-0 ${
                            st.isRegrip
                              ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                              : st.hand === 'L'
                              ? 'bg-violet-500/20 text-violet-200 border border-violet-500/40'
                              : 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                          }`}
                        >
                          {st.move}
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-bold text-slate-100 flex flex-wrap items-center gap-1.5">
                            <span>{st.techniqueName}</span>
                            {(st.isSimultaneousWithNext || st.isSimultaneousWithPrev) && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200">
                                ⚡ Kép
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">{st.detailVi}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 3: TPS DRILL TIMER & WEBAUDIO METRONOME                       */}
      {/* ===================================================================== */}
      {subTab === 'drills' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: 16 Self-Resetting Drills Selector */}
          <div className="lg:col-span-5 bg-[#111622] border border-slate-800/90 rounded-2xl p-3 space-y-2 max-h-[820px] overflow-y-auto">
            <div className="px-1 flex items-center justify-between text-xs font-bold text-slate-300">
              <span>16 Bài Drill Lặp Tự Hồi (100% về khối giải)</span>
              <span className="text-[10px] text-slate-500">Bấm chọn để tập</span>
            </div>
            {FINGERTRICK_DRILLS.map((drill) => {
              const active = selectedDrill.id === drill.id;
              const rec = drillStats[drill.id];
              const meta = TIER_META[drill.tier];
              return (
                <button
                  key={drill.id}
                  type="button"
                  onClick={() => setSelectedDrill(drill)}
                  className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                    active
                      ? 'bg-cyan-500/12 border-cyan-400/60'
                      : 'bg-[#0b0e14] border-slate-800/80 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-extrabold text-white">
                      {drill.name}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${meta.badgeClass}`}>
                      Cấp {drill.tier}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-cyan-300 truncate">
                    ({drill.unitAlg}) × {drill.reps} · {drill.totalMoves} nước
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>{drill.focusTag}</span>
                    {rec ? (
                      <span className="text-emerald-300 font-mono font-bold">
                        🏆 PB: {rec.bestTps.toFixed(2)} TPS ({formatDurationMs(rec.bestMs)})
                      </span>
                    ) : (
                      <span className="text-slate-500">Chưa có PB</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Metronome + Spacebar TPS Timer + Live 3D/Hand Reference */}
          <div className="lg:col-span-7 space-y-4">
            {/* WebAudio Metronome Bar */}
            <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-amber-400" />
                  <span className="text-sm font-extrabold text-white">
                    Metronome Gõ Nhịp TPS (Luyện tay đều không lockup)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMetroSound((s) => !s)}
                    className="p-2 rounded-lg bg-[#0b0e14] border border-slate-800 text-slate-300 hover:text-white cursor-pointer"
                    title="Bật/tắt tiếng gõ nhịp"
                  >
                    {metroSound ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMetroActive((v) => !v)}
                    className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer ${
                      metroActive
                        ? 'bg-rose-500 hover:bg-rose-400 text-white'
                        : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    }`}
                  >
                    {metroActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {metroActive ? 'Tắt Nhịp' : 'Bật Metronome'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-mono font-bold text-amber-300 w-20">
                  {metroTps.toFixed(1)} TPS
                </span>
                <input
                  type="range"
                  min={2}
                  max={12}
                  step={0.5}
                  value={metroTps}
                  onChange={(e) => setMetroTps(Number(e.target.value))}
                  className="flex-1 accent-amber-400 cursor-pointer"
                />
                {/* 4-beat visual LED bar */}
                <div className="flex items-center gap-1.5">
                  {[0, 1, 2, 3].map((b) => (
                    <span
                      key={b}
                      className={`w-3.5 h-3.5 rounded-full transition-all ${
                        metroActive && metroBeat === b
                          ? b === 0
                            ? 'bg-amber-400 scale-125 shadow-[0_0_10px_#fbbf24]'
                            : 'bg-cyan-400 scale-115 shadow-[0_0_8px_#22d3ee]'
                          : 'bg-slate-800'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* WCA Spacebar TPS Timer Pad */}
            <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-base sm:text-lg font-black text-white">
                    {selectedDrill.name}
                  </h3>
                  <p className="text-xs font-mono text-cyan-300 mt-0.5">
                    ({selectedDrill.unitAlg}) × {selectedDrill.reps} = {selectedDrill.totalMoves} nước
                  </p>
                  <p className="text-xs text-slate-400 mt-1">{selectedDrill.tipVi}</p>
                </div>
                {currentDrillRecord && (
                  <div className="bg-emerald-500/10 border border-emerald-500/35 rounded-xl px-3 py-1.5 text-right">
                    <div className="text-[10px] font-bold text-emerald-300 uppercase">Kỷ lục PB</div>
                    <div className="text-sm font-black font-mono text-white">
                      {currentDrillRecord.bestTps.toFixed(2)} TPS
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">
                      {formatDurationMs(currentDrillRecord.bestMs)} · {currentDrillRecord.attempts} lượt
                    </div>
                  </div>
                )}
              </div>

              {/* Interactive Hold-Space / Hold-Touch Timer Surface */}
              <div
                role="button"
                tabIndex={0}
                onMouseDown={beginHold}
                onMouseUp={releaseHold}
                onTouchStart={(e) => {
                  e.preventDefault();
                  beginHold();
                }}
                onTouchEnd={(e) => {
                  e.preventDefault();
                  releaseHold();
                }}
                className={`rounded-2xl border-2 p-6 text-center select-none cursor-pointer transition-all ${
                  timerPhase === 'ready'
                    ? 'bg-emerald-500/15 border-emerald-400 shadow-[0_0_25px_rgba(52,211,153,0.2)]'
                    : timerPhase === 'holding'
                    ? 'bg-rose-500/15 border-rose-400'
                    : timerPhase === 'running'
                    ? 'bg-cyan-500/12 border-cyan-400'
                    : 'bg-[#090d16] border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400 mb-1">
                  <Timer className="w-3.5 h-3.5" />
                  <span>
                    {timerPhase === 'ready'
                      ? 'SẴN SÀNG — THẢ TAY ĐỂ BẮT ĐẦU!'
                      : timerPhase === 'holding'
                      ? 'GIỮ YÊN...'
                      : timerPhase === 'running'
                      ? 'ĐANG XẢ DRILL — BẤM PHÍM BẤT KỲ ĐỂ DỪNG!'
                      : 'Giữ phím SPACE (hoặc nhấn giữ vào đây) để đo TPS thực'}
                  </span>
                </div>

                <div
                  className={`text-4xl sm:text-5xl font-black font-mono tracking-tight ${
                    timerPhase === 'ready'
                      ? 'text-emerald-300'
                      : timerPhase === 'holding'
                      ? 'text-rose-300'
                      : timerPhase === 'running'
                      ? 'text-cyan-300'
                      : 'text-white'
                  }`}
                >
                  {formatDurationMs(elapsedMs)}
                </div>

                {lastRun && timerPhase === 'idle' && (
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                    <span className="px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-400/45 text-cyan-200 font-mono text-sm font-black">
                      ⚡ {lastRun.tps.toFixed(2)} TPS
                    </span>
                    <span
                      className={`px-3 py-1 rounded-full border text-xs font-extrabold ${
                        getTpsRank(lastRun.tps, selectedDrill).badgeClass
                      }`}
                    >
                      {getTpsRank(lastRun.tps, selectedDrill).label}
                    </span>
                    {lastRun.isNewPb && (
                      <span className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-200 text-xs font-extrabold flex items-center gap-1">
                        <Award className="w-3.5 h-3.5" /> Kỷ lục PB mới!
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Target TPS Benchmarks */}
              <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                <div className="bg-[#0b0e14] border border-slate-800 rounded-xl p-2">
                  <div className="text-slate-400">⚡ Khá (Sub-15)</div>
                  <div className="font-mono font-bold text-cyan-300 mt-0.5">
                    ≥ {selectedDrill.targetTpsGood} TPS
                  </div>
                </div>
                <div className="bg-[#0b0e14] border border-slate-800 rounded-xl p-2">
                  <div className="text-slate-400">🔥 Cao thủ (Sub-10)</div>
                  <div className="font-mono font-bold text-amber-300 mt-0.5">
                    ≥ {selectedDrill.targetTpsPro} TPS
                  </div>
                </div>
                <div className="bg-[#0b0e14] border border-rose-500/30 rounded-xl p-2">
                  <div className="text-rose-300 font-bold flex items-center justify-center gap-1">
                    <Flame className="w-3 h-3" /> Difficulty: Asian
                  </div>
                  <div className="font-mono font-black text-rose-200 mt-0.5">
                    ≥ {selectedDrill.targetTpsAsian} TPS
                  </div>
                </div>
              </div>
            </div>

            {/* Live 3D & Hand Preview of the Selected Drill Unit */}
            <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  Xem mẫu ngón tay 1 chu kỳ ({selectedDrill.unitAlg})
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (drillPlaying) {
                      setDrillPlaying(false);
                    } else {
                      if (drillCursor >= drillTimeline.moves.length - 1) setDrillCursor(-1);
                      setDrillPlaying(true);
                    }
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 text-xs font-bold cursor-pointer"
                >
                  {drillPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {drillPlaying ? 'Dừng mẫu' : 'Chạy mẫu 3D + Ngón'}
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-6 rounded-xl bg-[#090c12] border border-slate-800 overflow-hidden">
                  <div className="px-2.5 py-1.5 border-b border-slate-800/80 flex items-center justify-between gap-1.5 bg-[#0c1018]">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setShow3DHands((v) => !v)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border transition-colors cursor-pointer ${
                          show3DHands
                            ? 'bg-cyan-500/20 border-cyan-400/55 text-cyan-200'
                            : 'bg-slate-800/80 border-slate-700 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        🖐️ Tay 3D: {show3DHands ? 'BẬT' : 'TẮT'}
                      </button>
                      {show3DHands && (
                        <button
                          type="button"
                          onClick={() => setHandsXRay((v) => !v)}
                          className={`px-1.5 py-0.5 rounded-lg text-[10px] font-bold border cursor-pointer ${
                            handsXRay
                              ? 'bg-amber-500/20 border-amber-400/55 text-amber-200'
                              : 'bg-slate-800/80 border-slate-700 text-slate-300'
                          }`}
                        >
                          {handsXRay ? 'X-Ray' : 'Da thật'}
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      {(
                        [
                          { id: 'hands', label: 'Chuẩn' },
                          { id: 'back', label: 'Sau' },
                          { id: 'top', label: 'Đỉnh' },
                        ] as Array<{ id: CubeViewPreset; label: string }>
                      ).map((vp) => (
                        <button
                          key={vp.id}
                          type="button"
                          onClick={() => setCubeViewPreset(vp.id)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                            cubeViewPreset === vp.id
                              ? 'bg-cyan-500 text-slate-950'
                              : 'bg-slate-800/80 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {vp.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <Cube3D
                    stickers={drillStickers}
                    activeMove={drillAnim}
                    animationDurationMs={235}
                    show3DHands={show3DHands}
                    handDimensions={handDimensions}
                    handsOpacity={handsOpacity}
                    fingerStep={drillActiveStep}
                    viewPreset={cubeViewPreset}
                    height={265}
                  />
                </div>
                <div className="md:col-span-6">
                  <HandVisualizer
                    step={drillActiveStep}
                    idleLabel="Bấm 'Chạy mẫu 3D + Ngón' để xem đúng ngón tay cho bài drill này!"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
