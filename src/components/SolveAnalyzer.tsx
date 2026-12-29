import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  Flame,
  Lightbulb,
  Pause,
  Play,
  RotateCcw,
  Save,
  SkipBack,
  SkipForward,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react';
import { CubeState, parseAlg } from '../cube/cubeState';
import { COLORS } from '../cube/types';
import { solveCubeCFOP } from '../solver/cfopSolver';
import type { CrossColorMode, FullSolveResult, SolveMethod, SolveStep, SolverOptions } from '../solver/types';
import { Cube3D } from './Cube3D';
import { F2LDiagramSVG, LLDiagramSVG } from './CaseDiagrams';
import { TriggerDisplay } from './TriggerDisplay';

interface SolveAnalyzerProps {
  cube: CubeState;
  sourceLabel: string;
  bookmarks: string[];
  onToggleBookmark: (caseId: string) => void;
  onPracticeCase: (caseId: string) => void;
  onPracticeSolveCases: (caseIds: string[], title: string) => void;
  onSaveSolve: (res: FullSolveResult, sourceLabel: string) => void;
  onBackToScan: () => void;
}

const METHOD_CARDS: Array<{ id: SolveMethod; title: string; subtitle: string; badge?: string }> = [
  { id: 'cfop_2look', title: 'CFOP 2-Look', subtitle: 'Cơ bản (dễ so sánh)' },
  { id: 'cfop_full', title: 'CFOP Full', subtitle: '57 OLL + 21 PLL' },
  { id: 'cfop_tricks', title: 'CFOP + Tricks', subtitle: 'X-Cross, Keyhole, WV, EC', badge: 'Khuyên dùng' },
  { id: 'cfop_coll', title: 'CFOP + COLL', subtitle: 'ZBLS + 40 COLL + EPLL' },
  { id: 'zbls_zbll', title: 'ZBLS → ZBLL', subtitle: '302 ZBLS + 472 ZBLL (+21 PLL)', badge: '1-Look LL' },
];

const CROSS_MODES: Array<{ id: CrossColorMode; label: string }> = [
  { id: 'white', label: 'Đáy Trắng' },
  { id: 'yellow', label: 'Đáy Vàng' },
  { id: 'dual', label: 'Dual CN (Trắng/Vàng)' },
  { id: 'cn', label: 'Full Color Neutral (6 màu)' },
];

const STAGE_COLORS: Record<SolveStep['stage'], string> = {
  Inspection: 'bg-slate-700/60 text-slate-200 border-slate-600/50',
  Cross: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
  'X-Cross': 'bg-orange-500/20 text-orange-300 border-orange-500/45',
  F2L: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35',
  ZBLS: 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/40',
  WV: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/45',
  OLL: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  COLL: 'bg-violet-500/20 text-violet-300 border-violet-500/40',
  PLL: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
  ZBLL: 'bg-rose-500/20 text-rose-200 border-rose-500/45',
  AUF: 'bg-teal-500/15 text-teal-300 border-teal-500/35',
};

interface FlatMoveItem {
  move: string;
  stepIdx: number;
  stage: SolveStep['stage'];
  stickersAfter: ReturnType<CubeState['clone']>['stickers'];
}

export const SolveAnalyzer: React.FC<SolveAnalyzerProps> = ({
  cube,
  sourceLabel,
  bookmarks,
  onToggleBookmark,
  onPracticeCase,
  onPracticeSolveCases,
  onSaveSolve,
  onBackToScan,
}) => {
  const [options, setOptions] = useState<SolverOptions>({
    method: 'cfop_tricks',
    crossMode: 'white',
    allowXCross: true,
    preferBackSlots: true,
  });

  // Compute main solve
  const solveResult = useMemo(() => solveCubeCFOP(cube, options), [cube, options]);

  // Compute quick side-by-side comparison across ALL 5 methods on this EXACT cube!
  const methodComparison = useMemo(() => {
    const compareMethods: SolveMethod[] = ['cfop_2look', 'cfop_full', 'cfop_tricks', 'cfop_coll', 'zbls_zbll'];
    return compareMethods.map((m) => {
      const r =
        m === options.method
          ? solveResult
          : solveCubeCFOP(cube, { ...options, method: m });
      return { method: m, htm: r.totalHTM, rots: r.totalRotations };
    });
  }, [cube, options, solveResult]);

  // Flatten all moves across steps into a smooth step-by-step playback timeline
  const timeline = useMemo<FlatMoveItem[]>(() => {
    const list: FlatMoveItem[] = [];
    const cur = cube.clone();
    solveResult.steps.forEach((step, stepIdx) => {
      if (!step.moves || step.moves === '(Đã sẵn)') return;
      const parsed = parseAlg(step.moves);
      for (const m of parsed) {
        cur.applyMove(m.base, m.amount);
        list.push({
          move: m.raw,
          stepIdx,
          stage: step.stage,
          stickersAfter: cur.stickers.slice(),
        });
      }
    });
    return list;
  }, [cube, solveResult]);

  // Map stepIdx -> start & end move indices in timeline
  const stepBounds = useMemo(() => {
    const bounds = new Map<number, { start: number; end: number }>();
    timeline.forEach((item, i) => {
      const prev = bounds.get(item.stepIdx);
      if (!prev) bounds.set(item.stepIdx, { start: i, end: i });
      else prev.end = i;
    });
    return bounds;
  }, [timeline]);

  // Playback state: cursor = -1 means initial state, 0..timeline.length-1 means after move[cursor]
  const [cursor, setCursor] = useState<number>(-1);
  const [playing, setPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(420);
  const [activeAnim, setActiveAnim] = useState<{ move: string; nonce: number } | null>(null);
  const [viewPreset, setViewPreset] = useState<'cfop' | 'top' | 'bottom' | 'back' | null>(null);
  const [expandedStep, setExpandedStep] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);
  const [copiedFull, setCopiedFull] = useState(false);

  // Reset playback whenever cube or solveResult changes
  useEffect(() => {
    setCursor(-1);
    setPlaying(false);
    setActiveAnim(null);
  }, [solveResult]);

  // Autoplay loop
  useEffect(() => {
    if (!playing) return;
    if (cursor >= timeline.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      const nextIdx = cursor + 1;
      setCursor(nextIdx);
      setActiveAnim({ move: timeline[nextIdx].move, nonce: Date.now() + nextIdx });
    }, speedMs);
    return () => window.clearTimeout(timer);
  }, [playing, cursor, timeline, speedMs]);

  const displayedStickers =
    cursor >= 0 && cursor < timeline.length ? timeline[cursor].stickersAfter : cube.stickers;
  const activeStepIdx = cursor >= 0 && cursor < timeline.length ? timeline[cursor].stepIdx : -1;

  const stepForward = () => {
    setPlaying(false);
    if (cursor < timeline.length - 1) {
      const nextIdx = cursor + 1;
      setCursor(nextIdx);
      setActiveAnim({ move: timeline[nextIdx].move, nonce: Date.now() });
    }
  };

  const stepBackward = () => {
    setPlaying(false);
    if (cursor >= 0) {
      setCursor(cursor - 1);
      setActiveAnim(null);
    }
  };

  const jumpToStep = (stepIdx: number, autoPlayStep = false) => {
    const b = stepBounds.get(stepIdx);
    if (!b) return;
    setCursor(b.start - 1);
    setActiveAnim(null);
    setPlaying(autoPlayStep);
  };

  const trainableCaseIds = useMemo(
    () =>
      solveResult.steps
        .map((s) => s.caseId)
        .filter((id): id is string => Boolean(id) && !id!.startsWith('KEYHOLE-')),
    [solveResult]
  );

  const handleSave = () => {
    onSaveSolve(solveResult, sourceLabel);
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2000);
  };

  const handleCopyFull = () => {
    navigator.clipboard?.writeText(solveResult.fullAlg);
    setCopiedFull(true);
    setTimeout(() => setCopiedFull(false), 1500);
  };

  return (
    <div className="space-y-5">
      {/* Method & Strategy Control Bar */}
      <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-extrabold text-white">Phân tích & Học lời giải thực chiến</h2>
              <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold">
                {solveResult.verifiedSolved ? `✓ Xác thực 100% · ${solveResult.solveTimeMs}ms` : 'Lỗi'}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Nguồn: <span className="text-slate-200 font-medium">{sourceLabel}</span> · Chuyển phương pháp ngay lập tức để so sánh số nước và trick trên cùng 1 cục Rubik!
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSave}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold cursor-pointer"
            >
              {savedToast ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Save className="w-3.5 h-3.5" />}
              {savedToast ? 'Đã lưu Nhật ký!' : 'Lưu vào Nhật ký'}
            </button>
            {trainableCaseIds.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onPracticeSolveCases(trainableCaseIds, `Các case từ lần giải (${sourceLabel})`)
                }
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                <Target className="w-3.5 h-3.5" />
                Luyện {trainableCaseIds.length} case trong lần giải này
              </button>
            )}
            <button
              type="button"
              onClick={onBackToScan}
              className="px-3 py-2 rounded-xl border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs font-medium cursor-pointer"
            >
              Quét cục khác
            </button>
          </div>
        </div>

        {/* 5 Method Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          {METHOD_CARDS.map((mc) => {
            const active = options.method === mc.id;
            const comp = methodComparison.find((c) => c.method === mc.id);
            return (
              <button
                key={mc.id}
                type="button"
                onClick={() => setOptions((o) => ({ ...o, method: mc.id }))}
                className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                  active
                    ? 'bg-cyan-500/15 border-cyan-400 ring-1 ring-cyan-400/40'
                    : 'bg-[#0b0e14] border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-xs font-bold ${active ? 'text-cyan-200' : 'text-slate-200'}`}>
                    {mc.title}
                  </span>
                  {mc.badge && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-semibold">
                      {mc.badge}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">{mc.subtitle}</div>
                {comp && (
                  <div className="mt-1.5 text-[11px] font-mono text-emerald-300">
                    {comp.htm} HTM · {comp.rots} rot
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Cross color & trick toggles */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-800/80">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-400 mr-1">Màu đáy Cross:</span>
            {CROSS_MODES.map((cm) => (
              <button
                key={cm.id}
                type="button"
                onClick={() => setOptions((o) => ({ ...o, crossMode: cm.id }))}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                  options.crossMode === cm.id
                    ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                    : 'bg-[#0b0e14] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {cm.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <label className="flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={options.allowXCross}
                onChange={(e) => setOptions((o) => ({ ...o, allowXCross: e.target.checked }))}
                className="accent-cyan-500"
              />
              <span>Tìm X-Cross tự động</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={options.preferBackSlots}
                onChange={(e) => setOptions((o) => ({ ...o, preferBackSlots: e.target.checked }))}
                className="accent-cyan-500"
              />
              <span>Ưu tiên Back-Slot (Lookahead)</span>
            </label>
          </div>
        </div>

        {/* Color Neutral Cross Comparison Strip */}
        {solveResult.crossComparison.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 bg-[#0b0e14] border border-slate-800 rounded-xl px-3 py-2 text-xs">
            <span className="text-slate-400 font-semibold">So sánh các màu Cross:</span>
            {solveResult.crossComparison.map((cc) => {
              const isSelected = cc.color === solveResult.crossColor;
              return (
                <span
                  key={cc.color}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border ${
                    isSelected
                      ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-200 font-bold'
                      : 'bg-slate-900 border-slate-800 text-slate-400'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-sm border border-black/30"
                    style={{ backgroundColor: COLORS[cc.color].hex }}
                  />
                  {cc.colorNameVi}: {cc.htm} HTM{cc.isXCross ? ' 🔥X-Cross' : ''}
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Split: Left 3D Player + Insights | Right Step-by-Step Study Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Sticky 3D Player */}
        <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-4">
          <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-3.5">
            {/* KPI Stats */}
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-[#0b0e14] border border-slate-800 rounded-xl p-2.5 text-center">
                <div className="text-xl font-extrabold font-mono text-cyan-300">{solveResult.totalHTM}</div>
                <div className="text-[11px] text-slate-400">Tổng nước (HTM)</div>
              </div>
              <div className="bg-[#0b0e14] border border-slate-800 rounded-xl p-2.5 text-center">
                <div className="text-xl font-extrabold font-mono text-amber-300">
                  {solveResult.totalRotations}
                </div>
                <div className="text-[11px] text-slate-400">Lần xoay cube</div>
              </div>
              <div className="bg-[#0b0e14] border border-slate-800 rounded-xl p-2.5 text-center">
                <div className="text-xl font-extrabold font-mono text-emerald-300">
                  {solveResult.tricksUsed.length}
                </div>
                <div className="text-[11px] text-slate-400">Trick áp dụng</div>
              </div>
            </div>

            {/* 3D Viewport */}
            <div className="relative rounded-xl bg-[#080b11] border border-slate-800/90 overflow-hidden">
              <Cube3D
                stickers={displayedStickers}
                activeMove={activeAnim}
                animationDurationMs={Math.max(120, Math.floor(speedMs * 0.72))}
                height={285}
                viewPreset={viewPreset}
              />
              <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 bg-black/60 backdrop-blur px-2.5 py-1 rounded-full text-xs font-mono text-slate-200 border border-slate-700/60">
                <span>
                  Nước {cursor + 1} / {timeline.length}
                </span>
                {cursor >= 0 && timeline[cursor] && (
                  <span className="text-cyan-300 font-bold ml-1">{timeline[cursor].move}</span>
                )}
              </div>
              <div className="absolute bottom-2.5 right-2.5 flex gap-1">
                {(
                  [
                    ['cfop', 'CFOP'],
                    ['top', 'Đỉnh U'],
                    ['bottom', 'Đáy D'],
                    ['back', 'Sau'],
                  ] as const
                ).map(([preset, lbl]) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setViewPreset(null)}
                    onMouseDown={() => setViewPreset(preset)}
                    className="px-2 py-0.5 rounded bg-black/65 hover:bg-slate-800 text-[10px] text-slate-300 border border-slate-700/70 cursor-pointer"
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            {/* Playback Controls */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setCursor(-1);
                    setActiveAnim(null);
                  }}
                  title="Về trạng thái ban đầu"
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={stepBackward}
                  title="Lùi 1 nước"
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  <SkipBack className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (cursor >= timeline.length - 1) setCursor(-1);
                    setPlaying((p) => !p);
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  {playing ? 'Tạm dừng' : 'Phát 3D'}
                </button>
                <button
                  type="button"
                  onClick={stepForward}
                  title="Tiến 1 nước"
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>

              {/* Speed pills */}
              <div className="flex items-center gap-1 text-[11px]">
                {[
                  { label: 'Chậm', ms: 680 },
                  { label: 'Vừa', ms: 420 },
                  { label: 'Nhanh', ms: 210 },
                ].map((sp) => (
                  <button
                    key={sp.label}
                    type="button"
                    onClick={() => setSpeedMs(sp.ms)}
                    className={`px-2 py-1 rounded-lg border cursor-pointer ${
                      speedMs === sp.ms
                        ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200 font-bold'
                        : 'bg-[#0b0e14] border-slate-800 text-slate-400'
                    }`}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Interactive Move Strip */}
            <div className="bg-[#0b0e14] border border-slate-800 rounded-xl p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Toàn bộ lời giải (bấm từng nước để nhảy tới trạng thái đó)</span>
                <button
                  type="button"
                  onClick={handleCopyFull}
                  className="flex items-center gap-1 text-cyan-300 hover:text-cyan-200 cursor-pointer"
                >
                  {copiedFull ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedFull ? 'Đã copy' : 'Copy full'}
                </button>
              </div>
              <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto pr-1">
                {timeline.map((item, idx) => {
                  const isCurrent = idx === cursor;
                  const isDone = idx < cursor;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setPlaying(false);
                        setCursor(idx);
                        setActiveAnim(null);
                      }}
                      className={`px-1.5 py-0.5 rounded font-mono text-xs font-semibold transition-all cursor-pointer ${
                        isCurrent
                          ? 'bg-cyan-500 text-slate-950 scale-105 shadow'
                          : isDone
                          ? 'bg-slate-800/80 text-slate-400'
                          : 'bg-slate-900 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      {item.move}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Learning Insights Box */}
          {solveResult.insights.length > 0 && (
            <div className="bg-gradient-to-br from-[#131b2c] to-[#101622] border border-cyan-500/25 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-cyan-300 text-xs font-bold uppercase tracking-wider">
                <Lightbulb className="w-4 h-4" />
                Đúc kết & Điểm tối ưu từ lần giải này
              </div>
              <ul className="space-y-2 text-xs text-slate-200 leading-relaxed">
                {solveResult.insights.map((ins, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                    <span>{ins}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Right: Step-by-Step Study Cards */}
        <div className="lg:col-span-7 space-y-3">
          {solveResult.steps.map((step, idx) => {
            const isActive = idx === activeStepIdx;
            const isExpanded = expandedStep === step.id;
            const isBookmarked = step.caseId ? bookmarks.includes(step.caseId) : false;
            const isTrainable = Boolean(step.caseId && !step.caseId.startsWith('KEYHOLE-'));

            return (
              <div
                key={step.id}
                className={`bg-[#111622] border rounded-2xl p-4 transition-all ${
                  isActive
                    ? 'border-cyan-400 ring-1 ring-cyan-400/35 shadow-lg shadow-cyan-500/10'
                    : 'border-slate-800/90 hover:border-slate-700'
                }`}
              >
                <div className="flex items-start gap-3.5">
                  {/* Mini 2D Diagram matching the exact stage before this step! */}
                  {(step.stage === 'F2L' ||
                    step.stage === 'ZBLS' ||
                    step.stage === 'WV' ||
                    step.stage === 'OLL' ||
                    step.stage === 'PLL' ||
                    step.stage === 'ZBLL' ||
                    step.stage === 'COLL') && (
                    <div className="shrink-0">
                      {(step.stage === 'F2L' || step.stage === 'ZBLS' || step.stage === 'WV') && (
                        <F2LDiagramSVG
                          stickers={step.stateBefore}
                          size={68}
                          highlightEO={step.stage === 'ZBLS'}
                        />
                      )}
                      {step.stage === 'OLL' && (
                        <LLDiagramSVG stickers={step.stateBefore} mode="oll" size={68} />
                      )}
                      {step.stage === 'PLL' && (
                        <LLDiagramSVG stickers={step.stateBefore} mode="pll" size={68} />
                      )}
                      {(step.stage === 'ZBLL' || step.stage === 'COLL') && (
                        <LLDiagramSVG
                          stickers={step.stateBefore}
                          mode={step.stage === 'ZBLL' ? 'zbll' : 'coll'}
                          size={68}
                        />
                      )}
                    </div>
                  )}

                  {/* Card Body */}
                  <div className="flex-1 min-w-0 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${STAGE_COLORS[step.stage]}`}
                        >
                          {step.stage}
                        </span>
                        <h3 className="text-sm font-bold text-slate-100">{step.title}</h3>
                        {step.trickBadge && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/35">
                            {step.trickBadge}
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-mono text-slate-400">
                        {step.htm} HTM{step.rotations > 0 ? ` · ${step.rotations} rot` : ''}
                      </span>
                    </div>

                    {/* Color-coded Trigger Algorithm */}
                    <TriggerDisplay alg={step.moves} copyable />

                    {/* Explanation */}
                    <p className="text-xs text-slate-300/95 leading-relaxed">{step.explanation}</p>

                    {/* Action Footer */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {stepBounds.has(idx) && (
                          <button
                            type="button"
                            onClick={() => jumpToStep(idx, true)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-xs font-semibold border border-cyan-500/30 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Xem 3D bước này
                          </button>
                        )}
                        {isTrainable && step.caseId && (
                          <>
                            <button
                              type="button"
                              onClick={() => onPracticeCase(step.caseId!)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-semibold border border-emerald-500/30 cursor-pointer"
                            >
                              <Target className="w-3.5 h-3.5" />
                              Xem Setup & Luyện case này
                            </button>
                            <button
                              type="button"
                              onClick={() => onToggleBookmark(step.caseId!)}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs border cursor-pointer ${
                                isBookmarked
                                  ? 'bg-amber-500/20 border-amber-500/45 text-amber-300'
                                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {isBookmarked ? (
                                <BookmarkCheck className="w-3.5 h-3.5" />
                              ) : (
                                <Bookmark className="w-3.5 h-3.5" />
                              )}
                              {isBookmarked ? 'Đã lưu' : 'Lưu case'}
                            </button>
                          </>
                        )}
                      </div>

                      {step.alternatives.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpandedStep(isExpanded ? null : step.id)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-400 hover:text-cyan-300 cursor-pointer"
                        >
                          <Zap className="w-3.5 h-3.5" />
                          {step.alternatives.length} cách giải khác
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>

                    {/* Expanded Alternatives Drawer */}
                    {isExpanded && step.alternatives.length > 0 && (
                      <div className="mt-2 pt-2.5 border-t border-slate-800 space-y-2">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                          <Flame className="w-3.5 h-3.5 text-amber-400" />
                          So sánh các biến thể công thức & trick khác:
                        </div>
                        {step.alternatives.map((alt, ai) => (
                          <div
                            key={ai}
                            className="bg-[#0b0e14] border border-slate-800 rounded-xl p-2.5 space-y-1"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-slate-200">{alt.label}</span>
                              <span className="font-mono text-slate-400">
                                {alt.htm} HTM{alt.rotations > 0 ? ` · ${alt.rotations} rot` : ' · 0 rot'}
                              </span>
                            </div>
                            <div className="font-mono text-xs text-cyan-200">{alt.alg}</div>
                            <div className="text-[11px] text-slate-400">{alt.note}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
