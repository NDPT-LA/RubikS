import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  Copy,
  Cpu,
  Flame,
  Hand,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  Star,
  Target,
  Trophy,
} from 'lucide-react';
import { CubeState, parseAlg } from '../cube/cubeState';
import {
  FINGERTRICK_MECHANICS,
  PRO_SIGNATURE_ALGS,
  PRO_STARS,
  WR_RECONSTRUCTIONS,
} from '../data/proStars';
import type { ProSignatureAlg, ProStarId, WRReconstruction } from '../data/proStars';
import { Cube3D } from './Cube3D';
import { F2LDiagramSVG, LLDiagramSVG } from './CaseDiagrams';
import { TriggerDisplay } from './TriggerDisplay';

interface ProStarsStudioProps {
  onCompareWRWithSolver: (cube: CubeState, label: string) => void;
  onPracticeProAlg: (algId: string, title: string) => void;
  onPracticeAllProAlgs: () => void;
}

type ProSubTab = 'algs' | 'wrs' | 'mechanics';

export const ProStarsStudio: React.FC<ProStarsStudioProps> = ({
  onCompareWRWithSolver,
  onPracticeProAlg,
  onPracticeAllProAlgs,
}) => {
  const [subTab, setSubTab] = useState<ProSubTab>('algs');
  const [starFilter, setStarFilter] = useState<ProStarId | 'all'>('all');
  const [catFilter, setCatFilter] = useState<'ALL' | 'F2L' | 'OLL' | 'PLL' | 'ZBLL'>('ALL');

  // ================= SUB-TAB 1: PRO SIGNATURE ALGS =================
  const filteredAlgs = useMemo(() => {
    return PRO_SIGNATURE_ALGS.filter((a) => {
      if (starFilter !== 'all' && !a.stars.includes(starFilter)) return false;
      if (catFilter !== 'ALL' && a.category !== catFilter) return false;
      return true;
    });
  }, [starFilter, catFilter]);

  const [selectedAlg, setSelectedAlg] = useState<ProSignatureAlg>(PRO_SIGNATURE_ALGS[0]);
  const [algStickers, setAlgStickers] = useState(() =>
    CubeState.solvedCFOP().applyAlg(PRO_SIGNATURE_ALGS[0].setup).stickers
  );
  const [algAnim, setAlgAnim] = useState<{ move: string; nonce: number } | null>(null);
  const [algPlaying, setAlgPlaying] = useState(false);
  const [algSpeedMs, setAlgSpeedMs] = useState(420);
  const [copiedSetup, setCopiedSetup] = useState(false);

  useEffect(() => {
    setAlgPlaying(false);
    setAlgAnim(null);
    setAlgStickers(CubeState.solvedCFOP().applyAlg(selectedAlg.setup).stickers);
  }, [selectedAlg]);

  const playProAlg3D = (speed = algSpeedMs) => {
    if (algPlaying) return;
    const start = CubeState.solvedCFOP().applyAlg(selectedAlg.setup);
    setAlgStickers(start.stickers);
    const moves = parseAlg(selectedAlg.alg);
    if (moves.length === 0) return;

    setAlgPlaying(true);
    let idx = 0;
    const cur = start.clone();
    const tick = () => {
      if (idx >= moves.length) {
        setAlgPlaying(false);
        return;
      }
      const m = moves[idx];
      cur.applyMove(m.base, m.amount);
      setAlgStickers(cur.stickers.slice());
      setAlgAnim({ move: m.raw, nonce: Date.now() + idx });
      idx++;
      window.setTimeout(tick, speed);
    };
    window.setTimeout(tick, 140);
  };

  // ================= SUB-TAB 2: WR RECONSTRUCTIONS 3D =================
  const [selectedWR, setSelectedWR] = useState<WRReconstruction>(WR_RECONSTRUCTIONS[0]);
  const wrInitialCube = useMemo(
    () => CubeState.solvedWCA().applyAlg(selectedWR.scramble),
    [selectedWR]
  );

  const wrTimeline = useMemo(() => {
    const list: Array<{
      move: string;
      stepIdx: number;
      stickersAfter: ReturnType<CubeState['clone']>['stickers'];
    }> = [];
    const cur = wrInitialCube.clone();
    selectedWR.steps.forEach((step, stepIdx) => {
      for (const m of parseAlg(step.moves)) {
        cur.applyMove(m.base, m.amount);
        list.push({ move: m.raw, stepIdx, stickersAfter: cur.stickers.slice() });
      }
    });
    return list;
  }, [wrInitialCube, selectedWR]);

  const wrStepBounds = useMemo(() => {
    const map = new Map<number, { start: number; end: number }>();
    wrTimeline.forEach((item, i) => {
      const prev = map.get(item.stepIdx);
      if (!prev) map.set(item.stepIdx, { start: i, end: i });
      else prev.end = i;
    });
    return map;
  }, [wrTimeline]);

  const [wrCursor, setWrCursor] = useState(-1);
  const [wrPlaying, setWrPlaying] = useState(false);
  const [wrAnim, setWrAnim] = useState<{ move: string; nonce: number } | null>(null);
  const [wrSpeedMs, setWrSpeedMs] = useState(440);

  useEffect(() => {
    setWrCursor(-1);
    setWrPlaying(false);
    setWrAnim(null);
  }, [selectedWR]);

  useEffect(() => {
    if (!wrPlaying) return;
    if (wrCursor >= wrTimeline.length - 1) {
      setWrPlaying(false);
      return;
    }
    const t = window.setTimeout(() => {
      const next = wrCursor + 1;
      setWrCursor(next);
      setWrAnim({ move: wrTimeline[next].move, nonce: Date.now() + next });
    }, wrSpeedMs);
    return () => window.clearTimeout(t);
  }, [wrPlaying, wrCursor, wrTimeline, wrSpeedMs]);

  const wrStickers =
    wrCursor >= 0 && wrCursor < wrTimeline.length
      ? wrTimeline[wrCursor].stickersAfter
      : wrInitialCube.stickers;
  const wrActiveStepIdx =
    wrCursor >= 0 && wrCursor < wrTimeline.length ? wrTimeline[wrCursor].stepIdx : -1;

  // ================= SUB-TAB 3: FINGERTRICK MECHANICS =================
  const [selectedMech, setSelectedMech] = useState(FINGERTRICK_MECHANICS[0]);
  const [mechStickers, setMechStickers] = useState(() => CubeState.solvedCFOP().stickers);
  const [mechAnim, setMechAnim] = useState<{ move: string; nonce: number } | null>(null);
  const [mechPlaying, setMechPlaying] = useState(false);

  const playMechDrill = () => {
    if (mechPlaying) return;
    const cur = CubeState.solvedCFOP();
    setMechStickers(cur.stickers);
    const moves = parseAlg(selectedMech.drillAlg);
    setMechPlaying(true);
    let idx = 0;
    const tick = () => {
      if (idx >= moves.length) {
        setMechPlaying(false);
        return;
      }
      const m = moves[idx];
      cur.applyMove(m.base, m.amount);
      setMechStickers(cur.stickers.slice());
      setMechAnim({ move: m.raw, nonce: Date.now() + idx });
      idx++;
      window.setTimeout(tick, 320);
    };
    window.setTimeout(tick, 140);
  };

  const starById = useMemo(() => new Map(PRO_STARS.map((s) => [s.id, s])), []);

  const renderAlgMiniDiagram = (item: ProSignatureAlg, size = 62) => {
    if (item.category === 'PLL') return <LLDiagramSVG setup={item.setup} mode="pll" size={size} />;
    if (item.category === 'OLL') return <LLDiagramSVG setup={item.setup} mode="oll" size={size} />;
    if (item.category === 'ZBLL') return <LLDiagramSVG setup={item.setup} mode="zbll" size={size} />;
    return <F2LDiagramSVG setup={item.setup} size={size} />;
  };

  return (
    <div className="space-y-5">
      {/* Star Profiles Horizontal Showcase */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        {PRO_STARS.map((star) => {
          const active = starFilter === star.id;
          return (
            <button
              key={star.id}
              type="button"
              onClick={() => setStarFilter(active ? 'all' : star.id)}
              className={`text-left p-3.5 rounded-2xl border bg-gradient-to-br transition-all cursor-pointer ${
                active
                  ? `${star.accentClass} ring-2 ring-cyan-400/50 scale-[1.01]`
                  : 'from-[#111622] to-[#0e131d] border-slate-800/90 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <div className="font-extrabold text-sm text-white truncate">
                  {star.name}
                  {star.nativeName && (
                    <span className="text-xs font-normal text-slate-400 ml-1">{star.nativeName}</span>
                  )}
                </div>
                <Star
                  className={`w-3.5 h-3.5 shrink-0 ${
                    active ? 'text-amber-300 fill-amber-300' : 'text-slate-600'
                  }`}
                />
              </div>
              <div className="text-[11px] font-semibold text-amber-300 mt-1">{star.badge}</div>
              <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">{star.styleTag}</div>
            </button>
          );
        })}
      </div>

      {/* Focused Star Detail Banner (when a specific star is selected) */}
      {starFilter !== 'all' && starById.get(starFilter) && (
        <div className="bg-[#111622] border border-cyan-500/30 rounded-2xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Award className="w-5 h-5 text-amber-400" />
              <h3 className="text-base font-extrabold text-white">
                Phong cách thi đấu của {starById.get(starFilter)!.name}
              </h3>
              <span className="text-xs px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-semibold">
                {starById.get(starFilter)!.styleTag}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setStarFilter('all')}
              className="text-xs text-slate-400 hover:text-cyan-300 cursor-pointer"
            >
              Xem tất cả 5 sao ×
            </button>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            {starById.get(starFilter)!.summary}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
            {starById.get(starFilter)!.signatureTraits.map((tr, i) => (
              <div
                key={i}
                className="flex items-start gap-2 text-xs text-slate-200 bg-[#0b0e14] border border-slate-800 rounded-xl px-3 py-2"
              >
                <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                <span>{tr}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sub-Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#111622] border border-slate-800/90 rounded-2xl p-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('algs')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold cursor-pointer transition-all ${
              subTab === 'algs'
                ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Flame className="w-4 h-4" />
            Công thức "Tủ" của Sao ({PRO_SIGNATURE_ALGS.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('wrs')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold cursor-pointer transition-all ${
              subTab === 'wrs'
                ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Trophy className="w-4 h-4" />
            Tái hiện Kỷ lục Thế giới 3D ({WR_RECONSTRUCTIONS.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('mechanics')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold cursor-pointer transition-all ${
              subTab === 'mechanics'
                ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Hand className="w-4 h-4" />
            8 Kỹ thuật Fingertrick Pro
          </button>
        </div>

        <button
          type="button"
          onClick={onPracticeAllProAlgs}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 text-xs font-bold cursor-pointer"
        >
          <Target className="w-3.5 h-3.5" />
          Luyện trọn bộ công thức Pro trên Timer
        </button>
      </div>

      {/* =================================================================== */}
      {/* SUB-TAB 1: PRO SIGNATURE ALGS                                       */}
      {/* =================================================================== */}
      {subTab === 'algs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left list */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['ALL', 'PLL', 'F2L', 'OLL', 'ZBLL'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCatFilter(c)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                    catFilter === c
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-[#111622] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {c === 'ALL' ? `Tất cả (${filteredAlgs.length})` : c}
                </button>
              ))}
            </div>

            <div className="space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
              {filteredAlgs.map((item) => {
                const active = selectedAlg.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedAlg(item)}
                    className={`w-full flex items-center gap-3.5 p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      active
                        ? 'bg-cyan-500/12 border-cyan-400 ring-1 ring-cyan-400/35'
                        : 'bg-[#111622] border-slate-800/90 hover:border-slate-700'
                    }`}
                  >
                    {renderAlgMiniDiagram(item, 60)}
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-sm font-bold text-white truncate">{item.title}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
                          {item.speedTag}
                        </span>
                      </div>
                      <div className="font-mono text-xs text-cyan-200 truncate">{item.alg}</div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {item.stars.map((sid) => (
                          <span
                            key={sid}
                            className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-semibold"
                          >
                            ★ {starById.get(sid)?.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Sticky 3D Fingertrick Lab */}
          <div className="lg:col-span-5 lg:sticky lg:top-20 bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300">
                    {selectedAlg.category}
                  </span>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">
                    {selectedAlg.speedTag}
                  </span>
                </div>
                <h3 className="text-base font-extrabold text-white mt-1.5">{selectedAlg.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => onPracticeProAlg(selectedAlg.id, selectedAlg.title)}
                className="flex items-center gap-1 px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs shrink-0 cursor-pointer"
              >
                <Target className="w-3.5 h-3.5" />
                Luyện Timer
              </button>
            </div>

            <div className="rounded-xl bg-[#080b11] border border-slate-800 overflow-hidden">
              <Cube3D
                stickers={algStickers}
                activeMove={algAnim}
                animationDurationMs={Math.floor(algSpeedMs * 0.72)}
                height={230}
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={algPlaying}
                  onClick={() => playProAlg3D(algSpeedMs)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Chạy 3D
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAlgPlaying(false);
                    setAlgAnim(null);
                    setAlgStickers(CubeState.solvedCFOP().applyAlg(selectedAlg.setup).stickers);
                  }}
                  className="flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Về Setup
                </button>
              </div>
              <div className="flex items-center gap-1 text-[11px]">
                {[
                  { label: 'Chậm (học ngón)', ms: 650 },
                  { label: 'Nhanh', ms: 260 },
                ].map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => setAlgSpeedMs(s.ms)}
                    className={`px-2 py-1 rounded-lg border cursor-pointer ${
                      algSpeedMs === s.ms
                        ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200 font-bold'
                        : 'bg-[#0b0e14] border-slate-800 text-slate-400'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Setup */}
            <div className="bg-emerald-500/8 border border-emerald-500/30 rounded-xl p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-emerald-300">
                <span>Cách Setup từ cục đã giải:</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(selectedAlg.setup);
                    setCopiedSetup(true);
                    setTimeout(() => setCopiedSetup(false), 1400);
                  }}
                  className="flex items-center gap-1 text-[11px] hover:underline cursor-pointer"
                >
                  {copiedSetup ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedSetup ? 'Đã copy' : 'Copy'}
                </button>
              </div>
              <div className="font-mono text-xs sm:text-sm font-bold text-emerald-100 bg-[#090d14] rounded-lg px-3 py-2 border border-emerald-500/20">
                {selectedAlg.setup}
              </div>
              {selectedAlg.order > 0 && selectedAlg.order <= 12 && (
                <div className="text-[11px] text-emerald-200/80">
                  🔁 Lặp công thức này <strong>{selectedAlg.order} lần</strong> từ cục đã giải sẽ tự quay về đã giải!
                </div>
              )}
            </div>

            {/* Triggers */}
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-slate-300">Công thức & cụm Trigger ({selectedAlg.htm} HTM):</div>
              <TriggerDisplay alg={selectedAlg.alg} showLabels copyable />
            </div>

            {/* Why Better */}
            <div className="bg-amber-500/8 border border-amber-500/25 rounded-xl p-3 text-xs text-amber-100/95 leading-relaxed">
              💡 <strong>Vì sao sao hàng đầu dùng cách này?</strong> {selectedAlg.whyBetter}
            </div>

            {/* Exact Fingertrick Breakdown */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                <Hand className="w-4 h-4" />
                Chi tiết thao tác từng ngón tay (Fingertricks):
              </div>
              <ul className="space-y-1.5 text-xs text-slate-200">
                {selectedAlg.fingertrickNotes.map((note, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 bg-[#0b0e14] border border-slate-800 rounded-xl px-3 py-2 leading-relaxed"
                  >
                    <span className="font-mono text-cyan-400 font-bold">{idx + 1}.</span>
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 2: VERIFIED WR / ER RECONSTRUCTIONS 3D                      */}
      {/* =================================================================== */}
      {subTab === 'wrs' && (
        <div className="space-y-4">
          {/* WR Selector Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {WR_RECONSTRUCTIONS.map((wr) => {
              const active = selectedWR.id === wr.id;
              return (
                <button
                  key={wr.id}
                  type="button"
                  onClick={() => setSelectedWR(wr)}
                  className={`text-left p-3 rounded-2xl border transition-all cursor-pointer ${
                    active
                      ? 'bg-cyan-500/15 border-cyan-400 ring-1 ring-cyan-400/40'
                      : 'bg-[#111622] border-slate-800/90 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-lg font-black font-mono text-amber-300">{wr.timeStr}</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200">
                      {wr.year}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-white mt-0.5 truncate">{wr.playerName}</div>
                  <div className="text-[10px] text-cyan-300 mt-0.5 truncate">{wr.methodTag}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">{wr.tps}</div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left 3D WR Replay Player */}
            <div className="lg:col-span-5 lg:sticky lg:top-20 bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-xs font-bold text-amber-300">{selectedWR.recordBadge}</span>
                  <h3 className="text-base font-extrabold text-white">{selectedWR.playerName}</h3>
                  <p className="text-[11px] text-slate-400">
                    {selectedWR.competition} · {selectedWR.tps}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onCompareWRWithSolver(
                      wrInitialCube.clone(),
                      `WR Scramble: ${selectedWR.playerName} ${selectedWR.timeStr}`
                    )
                  }
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs shrink-0 cursor-pointer"
                >
                  <Cpu className="w-3.5 h-3.5" />
                  So sánh với AI Solver
                </button>
              </div>

              <div className="bg-[#0b0e14] border border-slate-800 rounded-xl px-3 py-2 text-[11px]">
                <span className="text-slate-400 font-semibold">Scramble chính thức WCA: </span>
                <span className="font-mono text-cyan-200">{selectedWR.scramble}</span>
              </div>

              <div className="relative rounded-xl bg-[#080b11] border border-slate-800 overflow-hidden">
                <Cube3D
                  stickers={wrStickers}
                  activeMove={wrAnim}
                  animationDurationMs={Math.floor(wrSpeedMs * 0.72)}
                  height={275}
                />
                <div className="absolute top-2.5 left-2.5 bg-black/65 backdrop-blur px-2.5 py-1 rounded-full text-xs font-mono text-slate-200 border border-slate-700/70">
                  Nước {wrCursor + 1} / {wrTimeline.length}
                  {wrCursor >= 0 && wrTimeline[wrCursor] && (
                    <span className="text-cyan-300 font-bold ml-1.5">{wrTimeline[wrCursor].move}</span>
                  )}
                </div>
              </div>

              {/* Playback controls */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setWrPlaying(false);
                      setWrCursor(-1);
                      setWrAnim(null);
                    }}
                    className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWrPlaying(false);
                      if (wrCursor >= 0) {
                        setWrCursor(wrCursor - 1);
                        setWrAnim(null);
                      }
                    }}
                    className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  >
                    <SkipBack className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (wrCursor >= wrTimeline.length - 1) setWrCursor(-1);
                      setWrPlaying((p) => !p);
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    {wrPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    {wrPlaying ? 'Dừng' : 'Phát lại WR'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWrPlaying(false);
                      if (wrCursor < wrTimeline.length - 1) {
                        const n = wrCursor + 1;
                        setWrCursor(n);
                        setWrAnim({ move: wrTimeline[n].move, nonce: Date.now() });
                      }
                    }}
                    className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  >
                    <SkipForward className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-1 text-[11px]">
                  {[
                    { label: 'Chậm', ms: 650 },
                    { label: 'Vừa', ms: 440 },
                    { label: 'Nhanh', ms: 220 },
                  ].map((sp) => (
                    <button
                      key={sp.label}
                      type="button"
                      onClick={() => setWrSpeedMs(sp.ms)}
                      className={`px-2 py-1 rounded-lg border cursor-pointer ${
                        wrSpeedMs === sp.ms
                          ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200 font-bold'
                          : 'bg-[#0b0e14] border-slate-800 text-slate-400'
                      }`}
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 text-xs text-amber-100 leading-relaxed">
                🧠 <strong>Đúc kết cần học:</strong> {selectedWR.takeaway}
              </div>
            </div>

            {/* Right Step-by-Step WR Breakdown */}
            <div className="lg:col-span-7 space-y-3">
              {selectedWR.steps.map((st, idx) => {
                const isActive = idx === wrActiveStepIdx;
                const bounds = wrStepBounds.get(idx);
                return (
                  <div
                    key={idx}
                    onClick={() => {
                      if (!bounds) return;
                      setWrCursor(bounds.start - 1);
                      setWrAnim(null);
                      setWrPlaying(true);
                    }}
                    className={`bg-[#111622] border rounded-2xl p-4 space-y-2.5 cursor-pointer transition-all ${
                      isActive
                        ? 'border-cyan-400 ring-1 ring-cyan-400/35'
                        : st.highlight
                        ? 'border-amber-500/35 hover:border-amber-400/60'
                        : 'border-slate-800/90 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-xs font-bold px-2.5 py-0.5 rounded-md border ${
                            st.highlight
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                              : 'bg-slate-800 text-cyan-200 border-slate-700'
                          }`}
                        >
                          {st.stage}
                        </span>
                        {st.highlight && (
                          <span className="text-[10px] font-bold text-amber-300">★ Điểm ăn tiền</span>
                        )}
                      </div>
                      <span className="text-xs text-cyan-400 font-semibold">▶ Chạy từ bước này</span>
                    </div>

                    <TriggerDisplay alg={st.moves} copyable />
                    <p className="text-xs text-slate-300 leading-relaxed">{st.note}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 3: 8 CORE PRO FINGERTRICK MECHANICS                         */}
      {/* =================================================================== */}
      {subTab === 'mechanics' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 space-y-2.5">
            {FINGERTRICK_MECHANICS.map((mech) => {
              const active = selectedMech.id === mech.id;
              return (
                <button
                  key={mech.id}
                  type="button"
                  onClick={() => {
                    setSelectedMech(mech);
                    setMechStickers(CubeState.solvedCFOP().stickers);
                    setMechAnim(null);
                  }}
                  className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer space-y-2 ${
                    active
                      ? 'bg-cyan-500/12 border-cyan-400 ring-1 ring-cyan-400/35'
                      : 'bg-[#111622] border-slate-800/90 hover:border-slate-700'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-extrabold text-white">{mech.name}</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/35">
                      {mech.level}
                    </span>
                  </div>
                  <div className="text-xs text-cyan-300 font-semibold">🖐️ {mech.fingerMap}</div>
                  <p className="text-xs text-slate-400 line-clamp-2">{mech.description}</p>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-5 lg:sticky lg:top-20 bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-4">
            <div>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300">
                {selectedMech.level}
              </span>
              <h3 className="text-base font-extrabold text-white mt-1.5">{selectedMech.name}</h3>
            </div>

            <div className="rounded-xl bg-[#080b11] border border-slate-800 overflow-hidden">
              <Cube3D stickers={mechStickers} activeMove={mechAnim} height={225} />
            </div>

            <div className="bg-cyan-500/10 border border-cyan-500/30 rounded-xl p-3 text-xs text-cyan-100">
              🖐️ <strong>Vị trí ngón tay:</strong> {selectedMech.fingerMap}
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">{selectedMech.description}</p>

            <div className="space-y-1.5">
              <div className="text-xs font-bold text-slate-300">
                Chuỗi bài tập tay (lặp ×{selectedMech.cycleCount} tự quay về cục đã giải):
              </div>
              <TriggerDisplay alg={selectedMech.drillAlg} showLabels copyable />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={mechPlaying}
                onClick={playMechDrill}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                <Play className="w-4 h-4" />
                Xem mô phỏng 3D bài tập
              </button>
              <button
                type="button"
                onClick={() => {
                  setMechPlaying(false);
                  setMechStickers(CubeState.solvedCFOP().stickers);
                  setMechAnim(null);
                }}
                className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-2.5 text-rose-200">
                ⚠️ <strong>Lỗi hay gặp:</strong> {selectedMech.commonMistake}
              </div>
              <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-2.5 text-emerald-200">
                ✨ <strong>Mẹo từ Pro:</strong> {selectedMech.proTip}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
