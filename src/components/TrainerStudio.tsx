import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Flame,
  Layers,
  Play,
  RefreshCw,
  Repeat,
  RotateCcw,
  Shuffle,
  Sparkles,
  Timer,
  Trash2,
} from 'lucide-react';
import { CubeState, invertAlg, parseAlg, simplifyAlg } from '../cube/cubeState';
import {
  COLL_CASES,
  F2L_CASES,
  FINGERTRICK_DRILLS,
  OLL_CASES,
  PLL_CASES,
  VHLS_CASES,
  WV_CASES,
  ZBLL_CASES,
  ZBLS_CASES,
  getAllUnifiedAlgs,
} from '../data/algDb';
import type { UnifiedAlgItem } from '../data/algDb';
import { PRO_SIGNATURE_ALGS } from '../data/proStars';
import {
  computeTrimmedAvg,
  formatDurationMs,
} from '../store/progressStore';
import type { CasePracticeStats, MasteryLevel } from '../store/progressStore';
import { Cube3D } from './Cube3D';
import { F2LDiagramSVG, LLDiagramSVG } from './CaseDiagrams';
import { TriggerDisplay } from './TriggerDisplay';

interface TrainerStudioProps {
  customPool: { title: string; caseIds: string[] } | null;
  bookmarks: string[];
  mastery: Record<string, MasteryLevel>;
  caseStats: Record<string, CasePracticeStats>;
  onRecordCaseTime: (caseId: string, timeMs: number) => void;
  onSetMastery: (caseId: string, level: MasteryLevel) => void;
  onInspectCase: (caseId: string) => void;
}

type TrainerSubTab = 'timer' | 'combo' | 'loops';
type DeckOrderMode = 'random' | 'weak' | 'sequential';
type ComboKind = 'f2l_oll_pll' | 'zbls_zbll' | 'oll_pll';

interface ComboDrillItem {
  id: string;
  kind: ComboKind;
  title: string;
  setup: string;
  steps: Array<{ label: string; caseId: string; caseName: string; alg: string }>;
  verified: boolean;
}

const AUFS = ['', 'U', "U'", 'U2'] as const;

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * Generates a mathematically verified 1-Setup Combo starting from a solved cube!
 */
function generateVerifiedCombo(kind: ComboKind, zbllOcllFilter: string): ComboDrillItem {
  const randAuf = () => AUFS[Math.floor(Math.random() * AUFS.length)];

  if (kind === 'oll_pll') {
    const oll = pickRandom(OLL_CASES);
    const pll = pickRandom(PLL_CASES);
    const midAuf = randAuf();
    const postAuf = randAuf();
    // Apply solution forward: OLL -> midAuf -> PLL -> postAuf
    // So setup from solved = invert(OLL -> midAuf -> PLL -> postAuf)
    const fullSolve = simplifyAlg(`${oll.alg} ${midAuf} ${pll.alg} ${postAuf}`);
    const setup = simplifyAlg(invertAlg(fullSolve));
    const check = CubeState.solvedCFOP().applyAlg(setup).applyAlg(fullSolve).isSolved();

    return {
      id: `combo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind,
      title: `${oll.name} → ${pll.name}`,
      setup,
      steps: [
        { label: 'Bước 1 · OLL', caseId: oll.id, caseName: oll.name, alg: oll.alg },
        {
          label: 'Bước 2 · PLL',
          caseId: pll.id,
          caseName: pll.name,
          alg: simplifyAlg(`${midAuf} ${pll.alg} ${postAuf}`),
        },
      ],
      verified: check,
    };
  }

  if (kind === 'zbls_zbll') {
    const zbls = pickRandom(ZBLS_CASES);
    const zbllPool =
      zbllOcllFilter === 'ALL'
        ? ZBLL_CASES
        : ZBLL_CASES.filter((z) => z.ocll === zbllOcllFilter);
    const zbll = pickRandom(zbllPool.length > 0 ? zbllPool : ZBLL_CASES);
    const midAuf = randAuf();
    const postAuf = randAuf();
    // Crucial: ZBLS may include y rotation!
    // If we compose forward: start from a state where doing `zbls.alg` -> `midAuf` -> `zbll.alg` -> `postAuf` ends SOLVED,
    // its inverse `setup = invert(zbls + midAuf + zbll + postAuf)` applied to a solved cube puts us in the EXACT ZBLS state!
    // Wait: ZBLS solves FR and orients LL edges; starting from solved, applying invert(zbll + postAuf) leaves F2L solved & LL edges oriented!
    // Then applying invert(zbls + midAuf) unsolves FR cleanly while keeping FL/BR/BL/Cross solved!!
    // Because ZBLS preserves FL/BR/BL/Cross, its inverse ALSO preserves FL/BR/BL/Cross!!
    const fullSolve = simplifyAlg(`${zbls.alg} ${midAuf} ${zbll.alg} ${postAuf}`);
    const setup = simplifyAlg(invertAlg(fullSolve));
    const check = CubeState.solvedCFOP().applyAlg(setup).applyAlg(fullSolve).isSolved();

    return {
      id: `combo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind,
      title: `${zbls.name} → ${zbll.name}`,
      setup,
      steps: [
        { label: 'Bước 1 · ZBLS (Slot cuối + EO)', caseId: zbls.id, caseName: zbls.name, alg: zbls.alg },
        {
          label: 'Bước 2 · 1-Look ZBLL',
          caseId: zbll.id,
          caseName: zbll.name,
          alg: simplifyAlg(`${midAuf} ${zbll.alg} ${postAuf}`),
        },
      ],
      verified: check,
    };
  }

  // f2l_oll_pll: Last Slot F2L -> OLL -> PLL
  const f2l = pickRandom(F2L_CASES);
  const oll = pickRandom(OLL_CASES);
  const pll = pickRandom(PLL_CASES);
  const auf1 = randAuf();
  const auf2 = randAuf();
  const postAuf = randAuf();
  const fullSolve = simplifyAlg(`${f2l.alg} ${auf1} ${oll.alg} ${auf2} ${pll.alg} ${postAuf}`);
  const setup = simplifyAlg(invertAlg(fullSolve));
  const check = CubeState.solvedCFOP().applyAlg(setup).applyAlg(fullSolve).isSolved();

  return {
    id: `combo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind,
    title: `${f2l.name} → ${oll.name} → ${pll.name}`,
    setup,
    steps: [
      { label: 'Bước 1 · F2L Slot cuối', caseId: f2l.id, caseName: f2l.name, alg: f2l.alg },
      { label: 'Bước 2 · OLL', caseId: oll.id, caseName: oll.name, alg: simplifyAlg(`${auf1} ${oll.alg}`) },
      {
        label: 'Bước 3 · PLL',
        caseId: pll.id,
        caseName: pll.name,
        alg: simplifyAlg(`${auf2} ${pll.alg} ${postAuf}`),
      },
    ],
    verified: check,
  };
}

export const TrainerStudio: React.FC<TrainerStudioProps> = ({
  customPool,
  bookmarks,
  mastery,
  caseStats,
  onRecordCaseTime,
  onSetMastery,
  onInspectCase,
}) => {
  const allAlgs = useMemo<UnifiedAlgItem[]>(() => {
    const proItems: UnifiedAlgItem[] = PRO_SIGNATURE_ALGS.map((p) => ({
      id: p.id,
      category: p.category,
      name: p.title,
      group: p.speedTag,
      alg: p.alg,
      alts: [],
      setup: p.setup,
      htm: p.htm,
      note: p.whyBetter,
    }));
    return [...getAllUnifiedAlgs(), ...proItems];
  }, []);
  const algById = useMemo(() => new Map(allAlgs.map((a) => [a.id, a])), [allAlgs]);

  const [subTab, setSubTab] = useState<TrainerSubTab>('timer');

  // Built-in preset pools
  const presetPools = useMemo(() => {
    const map: Record<string, { label: string; ids: string[] }> = {
      pro_stars: {
        label: `⭐ Công thức Pro (Yiheng / Xuanyi / Tymon · ${PRO_SIGNATURE_ALGS.length})`,
        ids: PRO_SIGNATURE_ALGS.map((p) => p.id),
      },
      f2l_all: { label: 'F2L Đầy đủ (41)', ids: F2L_CASES.map((c) => c.id) },
      f2l_basic: { label: 'F2L Cơ bản 1–16', ids: F2L_CASES.slice(0, 16).map((c) => c.id) },
      oll_2look: { label: '2-Look OLL (10)', ids: OLL_CASES.filter((c) => c.isTwoLook).map((c) => c.id) },
      oll_all: { label: 'Full OLL (57)', ids: OLL_CASES.map((c) => c.id) },
      pll_2look: { label: '2-Look PLL (6)', ids: PLL_CASES.filter((c) => c.isTwoLook).map((c) => c.id) },
      pll_all: { label: 'Full PLL (21)', ids: PLL_CASES.map((c) => c.id) },
      pll_g: { label: 'PLL G-Perms (4)', ids: PLL_CASES.filter((c) => c.group === 'G-Perms').map((c) => c.id) },
      coll_all: { label: 'COLL (40)', ids: COLL_CASES.map((c) => c.id) },
      wv_all: { label: 'Winter Variation (27)', ids: WV_CASES.map((c) => c.id) },
      vhls_all: { label: 'VHLS (32)', ids: VHLS_CASES.map((c) => c.id) },
      zbls_all: { label: 'ZBLS Đầy đủ (302)', ids: ZBLS_CASES.map((c) => c.id) },
      zbll_T: { label: 'ZBLL Nhóm T (72)', ids: ZBLL_CASES.filter((c) => c.ocll === 'T').map((c) => c.id) },
      zbll_U: { label: 'ZBLL Nhóm U (72)', ids: ZBLL_CASES.filter((c) => c.ocll === 'U').map((c) => c.id) },
      zbll_L: { label: 'ZBLL Nhóm L (72)', ids: ZBLL_CASES.filter((c) => c.ocll === 'L').map((c) => c.id) },
      zbll_H: { label: 'ZBLL Nhóm H (40)', ids: ZBLL_CASES.filter((c) => c.ocll === 'H').map((c) => c.id) },
      zbll_Pi: { label: 'ZBLL Nhóm Pi (72)', ids: ZBLL_CASES.filter((c) => c.ocll === 'Pi').map((c) => c.id) },
      zbll_S: { label: 'ZBLL Nhóm Sune (72)', ids: ZBLL_CASES.filter((c) => c.ocll === 'S').map((c) => c.id) },
      zbll_AS: { label: 'ZBLL Nhóm AntiSune (72)', ids: ZBLL_CASES.filter((c) => c.ocll === 'AS').map((c) => c.id) },
      bookmarks: { label: `Case đã lưu ★ (${bookmarks.length})`, ids: bookmarks },
    };
    if (customPool && customPool.caseIds.length > 0) {
      map.custom = { label: `🎯 ${customPool.title}`, ids: customPool.caseIds };
    }
    return map;
  }, [bookmarks, customPool]);

  const [selectedPoolKey, setSelectedPoolKey] = useState<string>(customPool ? 'custom' : 'pll_all');
  const [orderMode, setOrderMode] = useState<DeckOrderMode>('weak');
  const [addRandomAuf, setAddRandomAuf] = useState(true);
  const [showHint, setShowHint] = useState(true);

  useEffect(() => {
    if (customPool && customPool.caseIds.length > 0) {
      setSelectedPoolKey('custom');
      setSubTab('timer');
    }
  }, [customPool]);

  const activeItems = useMemo<UnifiedAlgItem[]>(() => {
    const pool = presetPools[selectedPoolKey] ?? presetPools.pll_all;
    const list = pool.ids.map((id) => algById.get(id)).filter((x): x is UnifiedAlgItem => Boolean(x));
    return list.length > 0 ? list : PLL_CASES.map((c) => algById.get(c.id)!);
  }, [presetPools, selectedPoolKey, algById]);

  const [seqIndex, setSeqIndex] = useState(0);
  const [currentCase, setCurrentCase] = useState<UnifiedAlgItem>(() => activeItems[0]);
  const [currentAuf, setCurrentAuf] = useState<string>('');
  const [sessionSolves, setSessionSolves] = useState<
    Array<{ caseId: string; caseName: string; timeMs: number }>
  >([]);

  const pickNextCase = useCallback(
    (avoidId?: string) => {
      if (activeItems.length === 0) return;
      let chosen: UnifiedAlgItem;
      if (orderMode === 'sequential') {
        const nextIdx = (seqIndex + 1) % activeItems.length;
        setSeqIndex(nextIdx);
        chosen = activeItems[nextIdx];
      } else if (orderMode === 'weak') {
        // Weighted random: unlearned > learning > slowest average > mastered
        const weighted = activeItems.map((item) => {
          const lvl = mastery[item.id] ?? 'unlearned';
          const st = caseStats[item.id];
          const avg =
            st && st.timesMs.length > 0
              ? st.timesMs.reduce((a, b) => a + b, 0) / st.timesMs.length
              : 4500;
          let w = lvl === 'unlearned' ? 4 : lvl === 'learning' ? 3 : 1;
          w *= Math.max(0.8, Math.min(3.5, avg / 2000));
          if (item.id === avoidId && activeItems.length > 1) w *= 0.1;
          return { item, w };
        });
        const totalW = weighted.reduce((s, x) => s + x.w, 0);
        let r = Math.random() * totalW;
        chosen = weighted[0].item;
        for (const x of weighted) {
          r -= x.w;
          if (r <= 0) {
            chosen = x.item;
            break;
          }
        }
      } else {
        const candidates =
          activeItems.length > 1 ? activeItems.filter((i) => i.id !== avoidId) : activeItems;
        chosen = pickRandom(candidates);
      }

      setCurrentCase(chosen);
      setCurrentAuf(addRandomAuf ? pickRandom([...AUFS]) : '');
    },
    [activeItems, orderMode, seqIndex, mastery, caseStats, addRandomAuf]
  );

  // Reset current case when pool changes
  useEffect(() => {
    setSeqIndex(0);
    if (activeItems.length > 0) {
      setCurrentCase(activeItems[0]);
      setCurrentAuf(addRandomAuf ? pickRandom([...AUFS]) : '');
    }
  }, [selectedPoolKey, activeItems, addRandomAuf]);

  // WCA Spacebar Timer State
  const [timerState, setTimerState] = useState<'idle' | 'ready' | 'running'>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const startTimeRef = useRef<number>(0);
  const rafRef = useRef<number>(0);

  const stopTimer = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    const dt = Math.round(performance.now() - startTimeRef.current);
    setElapsedMs(dt);
    setTimerState('idle');
    if (dt >= 150 && currentCase) {
      onRecordCaseTime(currentCase.id, dt);
      setSessionSolves((prev) => [
        ...prev,
        { caseId: currentCase.id, caseName: currentCase.name, timeMs: dt },
      ]);
      pickNextCase(currentCase.id);
    }
  }, [currentCase, onRecordCaseTime, pickNextCase]);

  const startTimer = useCallback(() => {
    startTimeRef.current = performance.now();
    setTimerState('running');
    const loop = () => {
      setElapsedMs(Math.round(performance.now() - startTimeRef.current));
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
  }, []);

  useEffect(() => {
    if (subTab !== 'timer') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (timerState === 'running') {
        e.preventDefault();
        stopTimer();
        return;
      }
      if (e.code === 'Space' && !e.repeat && timerState === 'idle') {
        e.preventDefault();
        setTimerState('ready');
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === 'Space' && timerState === 'ready') {
        e.preventDefault();
        startTimer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [subTab, timerState, startTimer, stopTimer]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const currentSetup = useMemo(
    () => (currentCase ? simplifyAlg(`${currentCase.setup} ${currentAuf}`) : ''),
    [currentCase, currentAuf]
  );
  const currentSolution = useMemo(() => {
    if (!currentCase) return '';
    const pre = currentAuf ? invertAlg(currentAuf) : '';
    return simplifyAlg(`${pre} ${currentCase.alg}`);
  }, [currentCase, currentAuf]);

  const sessionTimes = sessionSolves.map((s) => s.timeMs);
  const ao5 = computeTrimmedAvg(sessionTimes, 5);
  const ao12 = computeTrimmedAvg(sessionTimes, 12);
  const sessionBest = sessionTimes.length > 0 ? Math.min(...sessionTimes) : null;

  // =========================================================================
  // COMBO WORKOUT GENERATOR STATE
  // =========================================================================
  const [comboKind, setComboKind] = useState<ComboKind>('f2l_oll_pll');
  const [comboCount, setComboCount] = useState<number>(6);
  const [comboZbllGroup, setComboZbllGroup] = useState<string>('ALL');
  const [comboSheet, setComboSheet] = useState<ComboDrillItem[]>(() =>
    Array.from({ length: 5 }, () => generateVerifiedCombo('f2l_oll_pll', 'ALL'))
  );
  const [activeComboIdx, setActiveComboIdx] = useState<number>(0);
  const [comboStickers, setComboStickers] = useState(() => CubeState.solvedCFOP().stickers);
  const [comboAnim, setComboAnim] = useState<{ move: string; nonce: number } | null>(null);
  const [copiedSheet, setCopiedSheet] = useState(false);

  const regenerateCombos = (kind = comboKind, count = comboCount, zGrp = comboZbllGroup) => {
    const next = Array.from({ length: count }, () => generateVerifiedCombo(kind, zGrp));
    setComboSheet(next);
    setActiveComboIdx(0);
    if (next[0]) {
      setComboStickers(CubeState.solvedCFOP().applyAlg(next[0].setup).stickers);
    }
  };

  useEffect(() => {
    const item = comboSheet[activeComboIdx];
    if (item) {
      setComboStickers(CubeState.solvedCFOP().applyAlg(item.setup).stickers);
      setComboAnim(null);
    }
  }, [activeComboIdx, comboSheet]);

  const playComboStep3D = (setupAlg: string, solveStepsAlg: string) => {
    const start = CubeState.solvedCFOP().applyAlg(setupAlg);
    setComboStickers(start.stickers);
    const moves = parseAlg(solveStepsAlg);
    let idx = 0;
    const cur = start.clone();
    const tick = () => {
      if (idx >= moves.length) return;
      const m = moves[idx];
      cur.applyMove(m.base, m.amount);
      setComboStickers(cur.stickers.slice());
      setComboAnim({ move: m.raw, nonce: Date.now() + idx });
      idx++;
      window.setTimeout(tick, 270);
    };
    window.setTimeout(tick, 150);
  };

  const copyWorkoutSheet = () => {
    const lines = comboSheet.map(
      (c, i) =>
        `#${i + 1} ${c.title}\n  Setup từ đã giải: ${c.setup}\n` +
        c.steps.map((s) => `  - ${s.label} (${s.caseName}): ${s.alg}`).join('\n')
    );
    navigator.clipboard?.writeText(lines.join('\n\n'));
    setCopiedSheet(true);
    setTimeout(() => setCopiedSheet(false), 1600);
  };

  // =========================================================================
  // FINGERTRICK LOOP DRILLS STATE
  // =========================================================================
  const [selectedLoop, setSelectedLoop] = useState(FINGERTRICK_DRILLS[0]);
  const [loopStickers, setLoopStickers] = useState(() => CubeState.solvedCFOP().stickers);
  const [loopAnim, setLoopAnim] = useState<{ move: string; nonce: number } | null>(null);

  const playLoopOnce = (alg: string) => {
    const cur = CubeState.solvedCFOP();
    setLoopStickers(cur.stickers);
    const moves = parseAlg(alg);
    let idx = 0;
    const tick = () => {
      if (idx >= moves.length) return;
      const m = moves[idx];
      cur.applyMove(m.base, m.amount);
      setLoopStickers(cur.stickers.slice());
      setLoopAnim({ move: m.raw, nonce: Date.now() + idx });
      idx++;
      window.setTimeout(tick, 240);
    };
    window.setTimeout(tick, 120);
  };

  const renderCaseDiagram = (item: UnifiedAlgItem, setupStr: string, size = 94) => {
    if (item.category === 'OLL') return <LLDiagramSVG setup={setupStr} mode="oll" size={size} />;
    if (item.category === 'PLL') return <LLDiagramSVG setup={setupStr} mode="pll" size={size} />;
    if (item.category === 'ZBLL') return <LLDiagramSVG setup={setupStr} mode="zbll" size={size} />;
    if (item.category === 'COLL') return <LLDiagramSVG setup={setupStr} mode="coll" size={size} />;
    return <F2LDiagramSVG setup={setupStr} size={size} highlightEO={item.category === 'ZBLS' || item.category === 'VHLS'} />;
  };

  return (
    <div className="space-y-5">
      {/* Sub-mode tabs */}
      <div className="flex flex-wrap items-center gap-2 bg-[#111622] border border-slate-800/90 rounded-2xl p-2">
        <button
          type="button"
          onClick={() => setSubTab('timer')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer transition-all ${
            subTab === 'timer'
              ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Timer className="w-4 h-4" />
          Timer Luyện Case & Setup (WCA)
        </button>
        <button
          type="button"
          onClick={() => setSubTab('combo')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer transition-all ${
            subTab === 'combo'
              ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Layers className="w-4 h-4" />
          Tạo Combo F2L→OLL→PLL & ZBLS→ZBLL
        </button>
        <button
          type="button"
          onClick={() => setSubTab('loops')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer transition-all ${
            subTab === 'loops'
              ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Repeat className="w-4 h-4" />
          Bài tập Lặp Tự Hồi (Fingertrick Drills)
        </button>
      </div>

      {/* =================================================================== */}
      {/* SUB-TAB 1: WCA DRILL TIMER                                          */}
      {/* =================================================================== */}
      {subTab === 'timer' && currentCase && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Pool Controls + Main Setup + Timer Arena */}
          <div className="lg:col-span-8 space-y-4">
            {/* Deck Controls */}
            <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs font-semibold text-slate-400">Bộ case luyện:</label>
                <select
                  value={selectedPoolKey}
                  onChange={(e) => setSelectedPoolKey(e.target.value)}
                  className="bg-[#0b0e14] border border-slate-700 rounded-xl px-3 py-1.5 text-xs font-semibold text-cyan-200 focus:border-cyan-400 focus:outline-none"
                >
                  {Object.entries(presetPools).map(([k, p]) => (
                    <option key={k} value={k}>
                      {p.label}
                    </option>
                  ))}
                </select>

                <select
                  value={orderMode}
                  onChange={(e) => setOrderMode(e.target.value as DeckOrderMode)}
                  className="bg-[#0b0e14] border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
                >
                  <option value="weak">Ưu tiên case yếu / chậm</option>
                  <option value="random">Ngẫu nhiên hoàn toàn</option>
                  <option value="sequential">Lần lượt từng case</option>
                </select>
              </div>

              <div className="flex items-center gap-3 text-xs text-slate-300">
                <label className="flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={addRandomAuf}
                    onChange={(e) => setAddRandomAuf(e.target.checked)}
                    className="accent-cyan-500"
                  />
                  <span>Random AUF</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowHint((h) => !h)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  {showHint ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showHint ? 'Ẩn gợi ý' : 'Hiện gợi ý'}
                </button>
              </div>
            </div>

            {/* Giant Setup Banner */}
            <div className="bg-gradient-to-br from-[#121a2a] to-[#0f1522] border border-emerald-500/35 rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  CÁCH SETUP TỪ CỤC ĐÃ GIẢI (Cầm mặt Vàng trên U, Xanh lá trước F):
                </span>
                <button
                  type="button"
                  onClick={() => pickNextCase(currentCase.id)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  Đổi case khác
                </button>
              </div>

              <div className="font-mono text-lg sm:text-xl font-extrabold text-white tracking-wide bg-[#080c13] border border-emerald-500/25 rounded-xl px-4 py-3 text-center">
                {currentSetup}
              </div>

              {showHint && (
                <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-800/80">
                  {renderCaseDiagram(currentCase, currentSetup, 82)}
                  <div className="flex-1 min-w-[200px] space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300">
                        {currentCase.category}
                      </span>
                      <span className="text-sm font-extrabold text-white">{currentCase.name}</span>
                      <span className="text-xs text-slate-400">({currentCase.group})</span>
                    </div>
                    <TriggerDisplay alg={currentSolution} compact copyable />
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onInspectCase(currentCase.id)}
                        className="text-xs text-cyan-300 hover:underline cursor-pointer"
                      >
                        Xem chi tiết 3D & các biến thể →
                      </button>
                      <span className="text-slate-600">|</span>
                      <button
                        type="button"
                        onClick={() =>
                          onSetMastery(
                            currentCase.id,
                            mastery[currentCase.id] === 'mastered' ? 'learning' : 'mastered'
                          )
                        }
                        className="text-xs text-emerald-300 hover:underline cursor-pointer"
                      >
                        {mastery[currentCase.id] === 'mastered'
                          ? '✓ Đã thành thạo'
                          : 'Đánh dấu đã thuộc'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Interactive WCA Timer Pad */}
            <div
              role="button"
              tabIndex={0}
              onMouseDown={() => {
                if (timerState === 'running') stopTimer();
                else setTimerState('ready');
              }}
              onMouseUp={() => {
                if (timerState === 'ready') startTimer();
              }}
              className={`rounded-2xl border-2 p-8 sm:p-10 text-center select-none transition-all cursor-pointer ${
                timerState === 'ready'
                  ? 'bg-emerald-500/15 border-emerald-400 text-emerald-300'
                  : timerState === 'running'
                  ? 'bg-cyan-500/12 border-cyan-400 text-cyan-200'
                  : 'bg-[#111622] border-slate-800 hover:border-slate-700 text-slate-100'
              }`}
            >
              <div className="font-mono text-5xl sm:text-6xl font-black tracking-tight">
                {formatDurationMs(elapsedMs)}
              </div>
              <p className="text-xs sm:text-sm mt-3 opacity-80">
                {timerState === 'running'
                  ? 'Đang chạy — bấm phím bất kỳ hoặc click để DỪNG!'
                  : timerState === 'ready'
                  ? 'Sẵn sàng! Thả phím Space (hoặc nhả chuột) để BẮT ĐẦU!'
                  : 'Giữ phím SPACE (hoặc nhấn giữ vào đây) đến khi chuyển XANH rồi thả tay để bắt đầu giải'}
              </p>
            </div>
          </div>

          {/* Right: Session Stats & Solve Log */}
          <div className="lg:col-span-4 bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100">Thống kê phiên tập</h3>
              {sessionSolves.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSessionSolves([])}
                  className="text-xs text-slate-400 hover:text-rose-300 flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Xóa phiên
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="bg-[#0b0e14] border border-slate-800 rounded-xl p-2.5 text-center">
                <div className="text-base font-extrabold font-mono text-cyan-300">
                  {sessionBest ? formatDurationMs(sessionBest) : '--'}
                </div>
                <div className="text-[11px] text-slate-400">Best</div>
              </div>
              <div className="bg-[#0b0e14] border border-slate-800 rounded-xl p-2.5 text-center">
                <div className="text-base font-extrabold font-mono text-emerald-300">
                  {ao5 ? formatDurationMs(ao5) : '--'}
                </div>
                <div className="text-[11px] text-slate-400">Ao5</div>
              </div>
              <div className="bg-[#0b0e14] border border-slate-800 rounded-xl p-2.5 text-center">
                <div className="text-base font-extrabold font-mono text-amber-300">
                  {ao12 ? formatDurationMs(ao12) : '--'}
                </div>
                <div className="text-[11px] text-slate-400">Ao12</div>
              </div>
              <div className="bg-[#0b0e14] border border-slate-800 rounded-xl p-2.5 text-center">
                <div className="text-base font-extrabold font-mono text-slate-200">
                  {sessionSolves.length}
                </div>
                <div className="text-[11px] text-slate-400">Lượt tập</div>
              </div>
            </div>

            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {sessionSolves.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  Setup Rubik theo công thức bên trái rồi bấm Space để ghi lại tốc độ nhận diện & thực thi của bạn!
                </p>
              ) : (
                sessionSolves
                  .slice()
                  .reverse()
                  .map((s, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between bg-[#0b0e14] border border-slate-800/80 rounded-lg px-3 py-1.5 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => onInspectCase(s.caseId)}
                        className="font-semibold text-slate-200 hover:text-cyan-300 cursor-pointer"
                      >
                        #{sessionSolves.length - idx} · {s.caseName}
                      </button>
                      <span className="font-mono font-bold text-cyan-300">
                        {formatDurationMs(s.timeMs)}
                      </span>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 2: COMBO WORKOUT & SETUP GENERATOR                          */}
      {/* =================================================================== */}
      {subTab === 'combo' && (
        <div className="space-y-4">
          {/* Controls */}
          <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ['f2l_oll_pll', 'Combo F2L → OLL → PLL'],
                  ['zbls_zbll', 'Combo ZBLS → ZBLL (1-Look)'],
                  ['oll_pll', 'Combo OLL → PLL'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setComboKind(id);
                    regenerateCombos(id, comboCount, comboZbllGroup);
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                    comboKind === id
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-[#0b0e14] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}

              {comboKind === 'zbls_zbll' && (
                <select
                  value={comboZbllGroup}
                  onChange={(e) => {
                    setComboZbllGroup(e.target.value);
                    regenerateCombos(comboKind, comboCount, e.target.value);
                  }}
                  className="bg-[#0b0e14] border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-slate-200"
                >
                  <option value="ALL">ZBLL: Tất cả 472 case</option>
                  {['T', 'U', 'L', 'H', 'Pi', 'S', 'AS'].map((g) => (
                    <option key={g} value={g}>
                      ZBLL: Nhóm {g}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={comboCount}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  setComboCount(n);
                  regenerateCombos(comboKind, n, comboZbllGroup);
                }}
                className="bg-[#0b0e14] border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-slate-200"
              >
                {[5, 8, 12, 20].map((n) => (
                  <option key={n} value={n}>
                    Tạo {n} bài tập
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => regenerateCombos()}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Tạo giáo án mới
              </button>
              <button
                type="button"
                onClick={copyWorkoutSheet}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                {copiedSheet ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedSheet ? 'Đã copy giáo án!' : 'Copy toàn bộ giáo án'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Sheet List */}
            <div className="lg:col-span-7 space-y-3">
              {comboSheet.map((item, idx) => {
                const active = idx === activeComboIdx;
                return (
                  <div
                    key={item.id}
                    onClick={() => setActiveComboIdx(idx)}
                    className={`bg-[#111622] border rounded-2xl p-4 space-y-2.5 cursor-pointer transition-all ${
                      active
                        ? 'border-cyan-400 ring-1 ring-cyan-400/35'
                        : 'border-slate-800/90 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-lg bg-cyan-500/20 text-cyan-300 font-mono text-xs font-bold flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <h4 className="text-sm font-bold text-white">{item.title}</h4>
                      </div>
                      <span className="text-[11px] text-emerald-300 font-semibold">
                        {item.verified ? '✓ 1-Setup chính xác' : ''}
                      </span>
                    </div>

                    <div className="bg-emerald-500/8 border border-emerald-500/25 rounded-xl px-3 py-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 mb-0.5">
                        Setup từ cục đã giải (làm 1 chuỗi duy nhất này):
                      </div>
                      <div className="font-mono text-xs sm:text-sm font-bold text-emerald-100">
                        {item.setup}
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-1">
                      {item.steps.map((st, si) => (
                        <div
                          key={si}
                          className="flex flex-wrap items-center justify-between gap-2 bg-[#0b0e14] border border-slate-800/80 rounded-xl px-3 py-2 text-xs"
                        >
                          <span className="font-semibold text-slate-300">
                            {st.label}:{' '}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onInspectCase(st.caseId);
                              }}
                              className="text-cyan-300 hover:underline cursor-pointer"
                            >
                              {st.caseName}
                            </button>
                          </span>
                          <span className="font-mono text-slate-100">{st.alg}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right 3D Live Demo for Active Combo */}
            {comboSheet[activeComboIdx] && (
              <div className="lg:col-span-5 lg:sticky lg:top-20 bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                    Mô phỏng 3D · Bài #{activeComboIdx + 1}
                  </span>
                  <span className="text-xs text-slate-400">{comboSheet[activeComboIdx].title}</span>
                </div>

                <div className="rounded-xl bg-[#080b11] border border-slate-800 overflow-hidden">
                  <Cube3D stickers={comboStickers} activeMove={comboAnim} height={260} />
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const c = comboSheet[activeComboIdx];
                      playComboStep3D(c.setup, c.steps.map((s) => s.alg).join(' '));
                    }}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    Chạy trọn bộ Combo 3D
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const c = comboSheet[activeComboIdx];
                      setComboStickers(CubeState.solvedCFOP().applyAlg(c.setup).stickers);
                      setComboAnim(null);
                    }}
                    className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-xs text-slate-400 leading-relaxed">
                  💡 <strong>Cách tập siêu hiệu quả:</strong> Cầm Rubik đã giải (Vàng trên, Xanh lá trước) → thực hiện đúng dòng <em>Setup</em> màu xanh lá → ngay lập tức cục Rubik rơi vào đúng tình huống nối tiếp {comboSheet[activeComboIdx].title} để luyện chuyển nhịp không khựng (Zero-Pause Lookahead)!
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 3: SELF-RESETTING FINGERTRICK LOOP DRILLS                   */}
      {/* =================================================================== */}
      {subTab === 'loops' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 space-y-2.5">
            {FINGERTRICK_DRILLS.map((drill) => {
              const active = selectedLoop.id === drill.id;
              return (
                <button
                  key={drill.id}
                  type="button"
                  onClick={() => {
                    setSelectedLoop(drill);
                    setLoopStickers(CubeState.solvedCFOP().stickers);
                    setLoopAnim(null);
                  }}
                  className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer space-y-2 ${
                    active
                      ? 'bg-cyan-500/12 border-cyan-400 ring-1 ring-cyan-400/35'
                      : 'bg-[#111622] border-slate-800/90 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/35">
                        {drill.category}
                      </span>
                      <span className="text-sm font-bold text-white">{drill.title}</span>
                    </div>
                    <span className="text-xs font-mono text-emerald-300 font-bold">
                      Chu kỳ ×{drill.cycleCount}
                    </span>
                  </div>
                  <TriggerDisplay alg={drill.alg} compact />
                  <p className="text-xs text-slate-400">{drill.focus}</p>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-5 lg:sticky lg:top-20 bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-4">
            <div className="flex items-center gap-2">
              <Flame className="w-5 h-5 text-amber-400" />
              <div>
                <h3 className="text-base font-extrabold text-white">{selectedLoop.title}</h3>
                <p className="text-xs text-slate-400">Lặp {selectedLoop.cycleCount} lần tự quay về cục đã giải</p>
              </div>
            </div>

            <div className="rounded-xl bg-[#080b11] border border-slate-800 overflow-hidden">
              <Cube3D stickers={loopStickers} activeMove={loopAnim} height={245} />
            </div>

            <TriggerDisplay alg={selectedLoop.alg} showLabels copyable />

            <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 text-xs text-emerald-200">
              🔁 <strong>Cách tập:</strong> {selectedLoop.setupNote}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => playLoopOnce(selectedLoop.alg)}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                <Play className="w-4 h-4" />
                Xem mô phỏng 1 nhịp 3D
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoopStickers(CubeState.solvedCFOP().stickers);
                  setLoopAnim(null);
                }}
                className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
