import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Cpu,
  Crown,
  Eye,
  Flame,
  Medal,
  RefreshCw,
  RotateCcw,
  Shield,
  Sparkles,
  Swords,
  Trophy,
  User,
  Zap,
} from 'lucide-react';
import { CubeState, generateScramble } from '../cube/cubeState';
import { AI_OPPONENTS, planAISolveForScramble } from '../solver/aiOpponents';
import type { AIDifficultyId, AIOpponentProfile, PlannedAISolve } from '../solver/aiOpponents';
import { formatDurationMs } from '../store/progressStore';
import { Cube3D } from './Cube3D';
import { TriggerDisplay } from './TriggerDisplay';

interface AIBattleArenaProps {
  battleStats: Record<string, { wins: number; losses: number; bestWinMs?: number }>;
  onRecordBattle: (opponentId: AIDifficultyId, userWon: boolean, userTimeMs: number) => void;
  onInspectSolveInAnalyzer: (cube: CubeState, label: string) => void;
}

type MatchFormat = 'bo3' | 'bo5' | 'ao5' | 'single';
type Penalty = 'ok' | '+2' | 'dnf';
type RacePhase = 'prep' | 'inspecting' | 'ready' | 'racing' | 'finished';

interface RoundRecord {
  roundNum: number;
  scramble: string;
  userRawMs: number;
  userPenalty: Penalty;
  aiTimeMs: number;
  aiHtm: number;
  aiTps: number;
  aiTricks: string[];
}

function getEffectiveMs(rawMs: number, pen: Penalty): number {
  if (pen === 'dnf') return Infinity;
  return pen === '+2' ? rawMs + 2000 : rawMs;
}

function formatWcaTime(rawMs: number, pen: Penalty): string {
  if (pen === 'dnf') return 'DNF';
  if (pen === '+2') return `${formatDurationMs(rawMs + 2000)}+`;
  return formatDurationMs(rawMs);
}

/**
 * Official WCA Ao5 calculator: drops 1 best & 1 worst (2+ DNFs => DNF).
 * Returns average in ms (or null if <5 rounds, Infinity if DNF) plus best/worst indices.
 */
function computeWcaAo5(timesMs: number[]): {
  ao5Ms: number | null;
  bestIdx: number;
  worstIdx: number;
} {
  if (timesMs.length < 5) return { ao5Ms: null, bestIdx: -1, worstIdx: -1 };
  const slice = timesMs.slice(0, 5);
  let bestIdx = 0;
  let worstIdx = 0;
  let dnfCount = 0;
  for (let i = 0; i < 5; i++) {
    if (!Number.isFinite(slice[i])) dnfCount++;
    if (slice[i] < slice[bestIdx]) bestIdx = i;
    if (slice[i] > slice[worstIdx]) worstIdx = i;
  }
  if (worstIdx === bestIdx) worstIdx = (bestIdx + 1) % 5;
  if (dnfCount >= 2) return { ao5Ms: Infinity, bestIdx, worstIdx };
  let sum = 0;
  for (let i = 0; i < 5; i++) {
    if (i === bestIdx || i === worstIdx) continue;
    sum += slice[i];
  }
  return { ao5Ms: Math.round(sum / 3), bestIdx, worstIdx };
}

export const AIBattleArena: React.FC<AIBattleArenaProps> = ({
  battleStats,
  onRecordBattle,
  onInspectSolveInAnalyzer,
}) => {
  const [selectedId, setSelectedId] = useState<AIDifficultyId>('hard');
  const [format, setFormat] = useState<MatchFormat>('bo5');
  const [useInspection, setUseInspection] = useState(true);

  const opponent: AIOpponentProfile = useMemo(
    () => AI_OPPONENTS.find((o) => o.id === selectedId) ?? AI_OPPONENTS[2],
    [selectedId]
  );

  const nextTierOpponent = useMemo(() => {
    const idx = AI_OPPONENTS.findIndex((o) => o.id === selectedId);
    return idx >= 0 && idx < AI_OPPONENTS.length - 1 ? AI_OPPONENTS[idx + 1] : null;
  }, [selectedId]);

  // Match rounds
  const [rounds, setRounds] = useState<RoundRecord[]>([]);

  // Derived scoreboard & official WCA Ao5 calculations
  const userWins = rounds.filter(
    (r) => getEffectiveMs(r.userRawMs, r.userPenalty) < r.aiTimeMs
  ).length;
  const aiWins = rounds.length - userWins;

  const targetWins = format === 'single' ? 1 : format === 'bo3' ? 2 : format === 'bo5' ? 3 : 5;
  const maxSlots = format === 'single' ? 1 : format === 'bo3' ? 3 : 5;

  const userAo5 = useMemo(
    () => computeWcaAo5(rounds.map((r) => getEffectiveMs(r.userRawMs, r.userPenalty))),
    [rounds]
  );
  const aiAo5 = useMemo(
    () => computeWcaAo5(rounds.map((r) => r.aiTimeMs)),
    [rounds]
  );

  const matchOver =
    format === 'ao5'
      ? rounds.length >= 5
      : userWins >= targetWins || aiWins >= targetWins;

  const userWonMatch =
    format === 'ao5'
      ? userAo5.ao5Ms !== null &&
        aiAo5.ao5Ms !== null &&
        userAo5.ao5Ms < aiAo5.ao5Ms
      : userWins > aiWins;

  // Current round scramble + real planned AI solve!
  const [scramble, setScramble] = useState<string>(() => generateScramble(20));
  const scrambledWcaCube = useMemo(
    () => CubeState.solvedWCA().applyAlg(scramble),
    [scramble]
  );
  const [plannedAI, setPlannedAI] = useState<PlannedAISolve>(() =>
    planAISolveForScramble(CubeState.solvedWCA().applyAlg(scramble), AI_OPPONENTS[2])
  );

  // Live Race State
  const [phase, setPhase] = useState<RacePhase>('prep');
  const [inspectionSec, setInspectionSec] = useState<number>(0); // counts UP 0 -> 17s (official WCA!)
  const [inspectionPenalty, setInspectionPenalty] = useState<Penalty>('ok');
  const [userElapsedMs, setUserElapsedMs] = useState<number>(0);
  const [aiElapsedMs, setAiElapsedMs] = useState<number>(0);
  const [aiMoveIdx, setAiMoveIdx] = useState<number>(-1);
  const [aiAnim, setAiAnim] = useState<{ move: string; nonce: number } | null>(null);
  const [aiFinishedLive, setAiFinishedLive] = useState(false);

  const raceStartRef = useRef<number>(0);
  const rafRef = useRef<number>(0);
  const aiMoveIdxRef = useRef<number>(-1);
  const matchRecordedRef = useRef<boolean>(false);

  const lastRound = rounds.length > 0 && phase === 'finished' ? rounds[rounds.length - 1] : null;

  const prepareNewRound = useCallback(
    (opp = opponent, resetMatch = false) => {
      cancelAnimationFrame(rafRef.current);
      const nextSc = generateScramble(20);
      const cube = CubeState.solvedWCA().applyAlg(nextSc);
      const plan = planAISolveForScramble(cube, opp);
      setScramble(nextSc);
      setPlannedAI(plan);
      setPhase('prep');
      setInspectionSec(0);
      setInspectionPenalty('ok');
      setUserElapsedMs(0);
      setAiElapsedMs(0);
      setAiMoveIdx(-1);
      aiMoveIdxRef.current = -1;
      setAiAnim(null);
      setAiFinishedLive(false);
      if (resetMatch) {
        setRounds([]);
        matchRecordedRef.current = false;
      }
    },
    [opponent]
  );

  const handleSelectOpponent = (id: AIDifficultyId) => {
    setSelectedId(id);
    const nextOpp = AI_OPPONENTS.find((o) => o.id === id) ?? AI_OPPONENTS[2];
    prepareNewRound(nextOpp, true);
  };

  // Official WCA 15s Inspection timer (8s warning, 12s warning, 15-17s => +2, >17s => DNF!)
  useEffect(() => {
    if (phase !== 'inspecting') return;
    if (inspectionSec >= 17) {
      setInspectionPenalty('dnf');
      // Auto DNF round
      const rec: RoundRecord = {
        roundNum: rounds.length + 1,
        scramble,
        userRawMs: 0,
        userPenalty: 'dnf',
        aiTimeMs: plannedAI.totalTimeMs,
        aiHtm: plannedAI.solveResult.totalHTM,
        aiTps: plannedAI.effectiveTps,
        aiTricks: plannedAI.solveResult.tricksUsed,
      };
      setRounds((prev) => [...prev, rec]);
      setAiElapsedMs(plannedAI.totalTimeMs);
      setAiMoveIdx(plannedAI.schedule.length - 1);
      setAiFinishedLive(true);
      setPhase('finished');
      return;
    }
    const timer = window.setTimeout(() => {
      const next = inspectionSec + 1;
      setInspectionSec(next);
      if (next >= 15) setInspectionPenalty('+2');
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [phase, inspectionSec, rounds.length, scramble, plannedAI]);

  const startRace = useCallback(() => {
    raceStartRef.current = performance.now();
    aiMoveIdxRef.current = -1;
    setAiMoveIdx(-1);
    setAiFinishedLive(false);
    setPhase('racing');

    const sched = plannedAI.schedule;
    const aiTotal = plannedAI.totalTimeMs;

    const tick = () => {
      const nowMs = Math.round(performance.now() - raceStartRef.current);
      setUserElapsedMs(nowMs);
      setAiElapsedMs(Math.min(nowMs, aiTotal));

      let idx = aiMoveIdxRef.current;
      let latestMove: string | null = null;
      while (idx + 1 < sched.length && sched[idx + 1].atMs <= nowMs) {
        idx++;
        latestMove = sched[idx].move;
      }
      if (idx !== aiMoveIdxRef.current) {
        aiMoveIdxRef.current = idx;
        setAiMoveIdx(idx);
        if (latestMove && nowMs > 10) {
          setAiAnim({ move: latestMove, nonce: Date.now() + idx });
        }
      }
      if (nowMs >= aiTotal) {
        setAiFinishedLive(true);
      }

      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [plannedAI]);

  const finishUserRace = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    const finalUserMs = Math.max(200, Math.round(performance.now() - raceStartRef.current));
    const finalAiMs = plannedAI.totalTimeMs;
    const pen: Penalty = inspectionPenalty;

    setUserElapsedMs(finalUserMs);
    setAiElapsedMs(finalAiMs);
    setAiMoveIdx(plannedAI.schedule.length - 1);
    setAiFinishedLive(true);
    setPhase('finished');

    const rec: RoundRecord = {
      roundNum: rounds.length + 1,
      scramble,
      userRawMs: finalUserMs,
      userPenalty: pen,
      aiTimeMs: finalAiMs,
      aiHtm: plannedAI.solveResult.totalHTM,
      aiTps: plannedAI.effectiveTps,
      aiTricks: plannedAI.solveResult.tricksUsed,
    };
    setRounds((prev) => [...prev, rec]);
  }, [plannedAI, inspectionPenalty, rounds.length, scramble]);

  // Record overall match win/loss once when a match finishes!
  useEffect(() => {
    if (!matchOver || matchRecordedRef.current || rounds.length === 0) return;
    matchRecordedRef.current = true;
    const bestUser = Math.min(
      ...rounds.map((r) => getEffectiveMs(r.userRawMs, r.userPenalty))
    );
    onRecordBattle(opponent.id, userWonMatch, Number.isFinite(bestUser) ? bestUser : 0);
  }, [matchOver, rounds, opponent.id, userWonMatch, onRecordBattle]);

  // Allow applying WCA +2s or DNF penalty to the just-finished round!
  const setLastRoundPenalty = (pen: Penalty) => {
    if (rounds.length === 0) return;
    setRounds((prev) => {
      const next = prev.slice();
      next[next.length - 1] = { ...next[next.length - 1], userPenalty: pen };
      return next;
    });
  };

  // Watch-only AI showcase
  const watchAIOnly = () => {
    raceStartRef.current = performance.now();
    aiMoveIdxRef.current = -1;
    setAiMoveIdx(-1);
    setAiFinishedLive(false);
    setPhase('racing');

    const sched = plannedAI.schedule;
    const aiTotal = plannedAI.totalTimeMs;
    const tick = () => {
      const nowMs = Math.round(performance.now() - raceStartRef.current);
      setUserElapsedMs(nowMs);
      setAiElapsedMs(Math.min(nowMs, aiTotal));
      let idx = aiMoveIdxRef.current;
      let latestMove: string | null = null;
      while (idx + 1 < sched.length && sched[idx + 1].atMs <= nowMs) {
        idx++;
        latestMove = sched[idx].move;
      }
      if (idx !== aiMoveIdxRef.current) {
        aiMoveIdxRef.current = idx;
        setAiMoveIdx(idx);
        if (latestMove && nowMs > 10) setAiAnim({ move: latestMove, nonce: Date.now() + idx });
      }
      if (nowMs >= aiTotal) {
        cancelAnimationFrame(rafRef.current);
        setAiFinishedLive(true);
        setPhase('prep');
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  // Spacebar WCA Timer Controls!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (phase === 'racing') {
        e.preventDefault();
        finishUserRace();
        return;
      }
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        if (phase === 'prep') {
          if (useInspection) {
            setInspectionSec(0);
            setInspectionPenalty('ok');
            setPhase('inspecting');
          } else {
            setPhase('ready');
          }
        } else if (phase === 'inspecting') {
          setPhase('ready');
        } else if (phase === 'finished' && !matchOver) {
          prepareNewRound(opponent, false);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === 'Space' && phase === 'ready') {
        e.preventDefault();
        startRace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [phase, useInspection, matchOver, finishUserRace, startRace, prepareNewRound, opponent]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const aiStickers =
    aiMoveIdx >= 0 && aiMoveIdx < plannedAI.schedule.length
      ? plannedAI.schedule[aiMoveIdx].stickersAfter
      : scrambledWcaCube.stickers;
  const currentAIStage =
    phase === 'prep' || phase === 'inspecting' || phase === 'ready'
      ? 'Sẵn sàng trên vạch xuất phát'
      : aiFinishedLive
      ? 'HOÀN THÀNH ✓'
      : aiMoveIdx >= 0 && plannedAI.schedule[aiMoveIdx]
      ? `${plannedAI.schedule[aiMoveIdx].stage} · ${plannedAI.schedule[aiMoveIdx].stepTitle}`
      : 'Đang nhìn Cross...';

  const aiProgressPct =
    plannedAI.schedule.length > 0
      ? Math.min(100, Math.round(((aiMoveIdx + 1) / plannedAI.schedule.length) * 100))
      : 0;

  const oppRecord = battleStats[opponent.id] ?? { wins: 0, losses: 0 };
  const lastRoundUserWon = lastRound
    ? getEffectiveMs(lastRound.userRawMs, lastRound.userPenalty) < lastRound.aiTimeMs
    : false;

  const formatLabel =
    format === 'bo3'
      ? 'Bo3 (Chạm 2)'
      : format === 'bo5'
      ? 'Bo5 (Chạm 3 · Chung kết)'
      : format === 'ao5'
      ? 'WCA Ao5 (5 lượt cắt Best/Worst)'
      : '1 Ván giao hữu';

  return (
    <div className="space-y-5">
      {/* Top Bar: Format Selector + 6 AI Opponents */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Swords className="w-5 h-5 text-cyan-400" />
            <h2 className="text-lg font-extrabold text-white">
              Đấu Giải Rubik vs AI — Chuẩn WCA &amp; Đối Kháng
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-slate-400 font-semibold mr-0.5">Thể thức giải:</span>
            {(
              [
                ['bo3', 'Bo3 (Chạm 2)'],
                ['bo5', 'Bo5 (Chạm 3)'],
                ['ao5', '🏆 WCA Ao5'],
                ['single', '1 Ván'],
              ] as const
            ).map(([f, lbl]) => (
              <button
                key={f}
                type="button"
                onClick={() => {
                  setFormat(f);
                  prepareNewRound(opponent, true);
                }}
                className={`px-2.5 py-1 rounded-lg border font-bold cursor-pointer transition-colors ${
                  format === f
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                    : 'bg-[#111622] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {lbl}
              </button>
            ))}

            <label className="flex items-center gap-1.5 ml-2 text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useInspection}
                onChange={(e) => setUseInspection(e.target.checked)}
                className="accent-cyan-500"
              />
              <span>Inspection 15s (luật WCA)</span>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5">
          {AI_OPPONENTS.map((opp) => {
            const active = opp.id === selectedId;
            const st = battleStats[opp.id];
            const isBoss = opp.id.startsWith('asian_');
            // Split optional trailing (Chinese) cleanly onto its own span so parentheses never break awkwardly
            const nameMatch = opp.name.match(/^(.+?)\s*(\(.+\))$/);
            const mainName = nameMatch ? nameMatch[1] : opp.name;
            const subParen = nameMatch ? nameMatch[2] : null;
            return (
              <button
                key={opp.id}
                type="button"
                onClick={() => handleSelectOpponent(opp.id)}
                className={`text-left p-3 rounded-2xl border bg-gradient-to-br transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                  active
                    ? `${opp.colorClass} ring-2 ring-cyan-400/60 scale-[1.01]`
                    : 'from-[#111622] to-[#0e131d] border-slate-800/90 hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${opp.badgeClass}`}>
                      {opp.tierLabel}
                    </span>
                    <span className="text-lg">{opp.avatarEmoji}</span>
                  </div>
                  <div className={`text-xs font-extrabold mt-2 leading-snug ${isBoss ? 'text-amber-200' : 'text-white'}`}>
                    {mainName}{' '}
                    {subParen && (
                      <span className="whitespace-nowrap font-semibold opacity-80">{subParen}</span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5 leading-snug">{opp.subtitle}</div>
                </div>
                <div className="flex items-center justify-between pt-1.5 border-t border-white/5 text-[10px]">
                  <span className="font-mono text-cyan-300 font-bold">{opp.targetRange}</span>
                  {st && (st.wins > 0 || st.losses > 0) && (
                    <span className="font-mono text-slate-400">
                      {st.wins}W-{st.losses}L
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tournament Match Bracket / Round Progress Bar */}
      <div className={`rounded-2xl border bg-gradient-to-r p-4 space-y-3.5 ${opponent.colorClass}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5 flex-1 min-w-[260px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xl">{opponent.avatarEmoji}</span>
              <h3 className="text-base font-extrabold text-white">{opponent.name}</h3>
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${opponent.badgeClass}`}>
                {formatLabel}
              </span>
              <span className="text-xs font-mono text-slate-300">
                Tổng đối đầu: <strong className="text-emerald-300">{oppRecord.wins} Thắng</strong> -{' '}
                <strong className="text-rose-300">{oppRecord.losses} Thua</strong>
              </span>
            </div>
            <p className="text-xs text-slate-200/90 leading-relaxed">{opponent.thinkingStyle}</p>
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {opponent.algArsenal.map((a, i) => (
                <span
                  key={i}
                  className="text-[11px] px-2 py-0.5 rounded-lg bg-black/35 border border-white/10 text-slate-100 font-medium"
                >
                  ✓ {a}
                </span>
              ))}
            </div>
          </div>

          {/* Official Match Scoreboard (Head-to-Head Bo3/Bo5 OR WCA Ao5!) */}
          <div className="flex items-center gap-3.5 bg-[#090d15]/90 border border-slate-700/80 rounded-2xl px-4 py-2.5 shrink-0">
            {format === 'ao5' ? (
              <>
                <div className="text-center">
                  <div className="text-[10px] text-cyan-300 font-bold uppercase">Ao5 Bạn</div>
                  <div className="text-xl font-black font-mono text-white">
                    {userAo5.ao5Ms === null
                      ? `${rounds.length}/5`
                      : userAo5.ao5Ms === Infinity
                      ? 'DNF'
                      : formatDurationMs(userAo5.ao5Ms)}
                  </div>
                </div>
                <div className="text-slate-600 font-black">vs</div>
                <div className="text-center">
                  <div className="text-[10px] text-rose-300 font-bold uppercase">Ao5 AI</div>
                  <div className="text-xl font-black font-mono text-amber-300">
                    {aiAo5.ao5Ms === null ? `${rounds.length}/5` : formatDurationMs(aiAo5.ao5Ms)}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="text-center">
                  <div className="text-[10px] text-cyan-300 font-bold uppercase flex items-center gap-1">
                    <User className="w-3 h-3" /> Bạn
                  </div>
                  <div className="text-2xl font-black font-mono text-white">{userWins}</div>
                </div>
                <div className="text-slate-600 font-black text-lg">:</div>
                <div className="text-center">
                  <div className="text-[10px] text-rose-300 font-bold uppercase flex items-center gap-1">
                    <Bot className="w-3 h-3" /> AI
                  </div>
                  <div className="text-2xl font-black font-mono text-white">{aiWins}</div>
                </div>
                <div className="pl-2.5 border-l border-slate-800 text-[10px] text-slate-400">
                  <div className="font-bold text-slate-200">{format.toUpperCase()}</div>
                  <div>Chạm {targetWins}</div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Visual Round-by-Round Match Bracket Slots */}
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
          {Array.from({ length: maxSlots }, (_, idx) => {
            const rec = rounds[idx];
            const isCurrent = !matchOver && idx === rounds.length;
            const userWonSlot = rec
              ? getEffectiveMs(rec.userRawMs, rec.userPenalty) < rec.aiTimeMs
              : false;
            const isUserTrimmed =
              format === 'ao5' &&
              rounds.length >= 5 &&
              (idx === userAo5.bestIdx || idx === userAo5.worstIdx);
            const isAiTrimmed =
              format === 'ao5' &&
              rounds.length >= 5 &&
              (idx === aiAo5.bestIdx || idx === aiAo5.worstIdx);

            return (
              <div
                key={idx}
                className={`rounded-xl border px-2.5 py-2 text-xs transition-all ${
                  rec
                    ? userWonSlot
                      ? 'bg-emerald-500/12 border-emerald-500/40'
                      : 'bg-rose-500/12 border-rose-500/40'
                    : isCurrent
                    ? 'bg-cyan-500/15 border-cyan-400/70 ring-1 ring-cyan-400/30'
                    : 'bg-black/25 border-white/10 opacity-60'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] font-bold">
                  <span className={isCurrent ? 'text-cyan-200' : 'text-slate-400'}>
                    Lượt {idx + 1}
                  </span>
                  {rec ? (
                    <span className={userWonSlot ? 'text-emerald-300' : 'text-rose-300'}>
                      {userWonSlot ? 'THẮNG' : 'THUA'}
                    </span>
                  ) : isCurrent ? (
                    <span className="text-cyan-300">● ĐANG ĐẤU</span>
                  ) : (
                    <span className="text-slate-500">Chờ</span>
                  )}
                </div>
                {rec ? (
                  <div className="mt-1 font-mono text-[11px] flex items-center justify-between gap-1">
                    <span className={isUserTrimmed ? 'text-slate-400 line-through' : 'text-cyan-200 font-bold'}>
                      {isUserTrimmed
                        ? `(${formatWcaTime(rec.userRawMs, rec.userPenalty)})`
                        : formatWcaTime(rec.userRawMs, rec.userPenalty)}
                    </span>
                    <span className={isAiTrimmed ? 'text-slate-500 line-through' : 'text-amber-300'}>
                      {isAiTrimmed ? `(${formatDurationMs(rec.aiTimeMs)})` : formatDurationMs(rec.aiTimeMs)}
                    </span>
                  </div>
                ) : (
                  <div className="mt-1 font-mono text-[11px] text-slate-600">-- vs --</div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Tournament Podium Banner when Bo3 / Bo5 / WCA Ao5 completes! */}
      {matchOver && (
        <div
          className={`rounded-2xl border-2 p-5 flex flex-wrap items-center justify-between gap-4 ${
            userWonMatch
              ? 'bg-gradient-to-r from-emerald-500/15 via-cyan-500/10 to-amber-500/15 border-emerald-400/70'
              : 'bg-gradient-to-r from-rose-500/15 via-slate-900 to-amber-500/10 border-rose-500/60'
          }`}
        >
          <div className="flex items-center gap-3.5">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center ${
                userWonMatch ? 'bg-amber-400/20 text-amber-300' : 'bg-rose-500/20 text-rose-300'
              }`}
            >
              {userWonMatch ? <Trophy className="w-7 h-7" /> : <Medal className="w-7 h-7" />}
            </div>
            <div>
              <div className="text-base sm:text-lg font-black text-white">
                {userWonMatch
                  ? `🏆 VÔ ĐỊCH ${format.toUpperCase()}! Bạn đã đánh bại ${opponent.name}!`
                  : `💀 KẾT THÚC ${format.toUpperCase()} — ${opponent.name} giành chiến thắng!`}
              </div>
              <div className="text-xs text-slate-300 mt-0.5 flex flex-wrap items-center gap-3 font-mono">
                {format === 'ao5' ? (
                  <>
                    <span>
                      WCA Ao5 Bạn:{' '}
                      <strong className="text-cyan-300">
                        {userAo5.ao5Ms === Infinity
                          ? 'DNF'
                          : userAo5.ao5Ms
                          ? formatDurationMs(userAo5.ao5Ms)
                          : '--'}
                      </strong>
                    </span>
                    <span>
                      WCA Ao5 AI:{' '}
                      <strong className="text-amber-300">
                        {aiAo5.ao5Ms ? formatDurationMs(aiAo5.ao5Ms) : '--'}
                      </strong>
                    </span>
                  </>
                ) : (
                  <span>
                    Tỉ số chung cuộc: <strong className="text-cyan-300">{userWins}</strong> -{' '}
                    <strong className="text-amber-300">{aiWins}</strong>
                  </span>
                )}
                <span>
                  Best Single Bạn:{' '}
                  <strong className="text-emerald-300">
                    {(() => {
                      const b = Math.min(...rounds.map((r) => getEffectiveMs(r.userRawMs, r.userPenalty)));
                      return Number.isFinite(b) ? formatDurationMs(b) : 'DNF';
                    })()}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => prepareNewRound(opponent, true)}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Tái đấu {format.toUpperCase()}
            </button>
            {userWonMatch && nextTierOpponent && (
              <button
                type="button"
                onClick={() => handleSelectOpponent(nextTierOpponent.id)}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-rose-500 hover:from-amber-300 hover:to-rose-400 text-slate-950 font-extrabold text-xs cursor-pointer"
              >
                Lên độ khó: {nextTierOpponent.tierLabel} ({nextTierOpponent.name})
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Shared Competition Scramble Banner */}
      <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1 flex-1 min-w-[260px]">
          <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5" />
            Scramble chung lượt #{matchOver ? rounds.length : rounds.length + 1} (Chuẩn WCA: Trắng trên U, Xanh lá trước F):
          </div>
          <div className="font-mono text-sm sm:text-base font-extrabold text-white tracking-wide">
            {scramble}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {phase === 'prep' && (
            <button
              type="button"
              onClick={watchAIOnly}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              Xem thử AI chạy
            </button>
          )}
          <button
            type="button"
            onClick={() => prepareNewRound(opponent, matchOver)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 text-xs font-bold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {matchOver ? 'Đấu trận mới' : 'Đổi Scramble'}
          </button>
        </div>
      </div>

      {/* Main Split-Screen Battle Arena */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* LEFT: PLAYER ARENA */}
        <div className="lg:col-span-6 bg-[#111622] border border-slate-800/90 rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-300">
                <User className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-extrabold text-white">BẠN (Rubik thật trên tay)</div>
                <div className="text-[11px] text-slate-400">
                  {useInspection
                    ? 'Space lần 1: Bắt đầu 15s Inspection · Giữ Space → Thả: Đua!'
                    : 'Giữ Space → Thả: Xuất phát ngay cùng AI!'}
                </div>
              </div>
            </div>
            {phase === 'inspecting' && (
              <span
                className={`px-3 py-1 rounded-full font-mono text-sm font-black border ${
                  inspectionSec >= 15
                    ? 'bg-rose-500/25 border-rose-400 text-rose-200 animate-pulse'
                    : inspectionSec >= 12
                    ? 'bg-rose-500/20 border-rose-400/70 text-rose-200 animate-pulse'
                    : inspectionSec >= 8
                    ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                    : 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                }`}
              >
                {inspectionSec >= 15
                  ? `Quá 15s (+2s) · ${inspectionSec}s`
                  : inspectionSec >= 12
                  ? `12 GIÂY! (${15 - inspectionSec}s)`
                  : inspectionSec >= 8
                  ? `8 GIÂY! (${15 - inspectionSec}s)`
                  : `Inspection: ${15 - inspectionSec}s`}
              </span>
            )}
          </div>

          {/* Interactive WCA Race Timer Pad */}
          <div
            role="button"
            tabIndex={0}
            onMouseDown={() => {
              if (phase === 'racing') finishUserRace();
              else if (phase === 'prep') {
                if (useInspection) {
                  setInspectionSec(0);
                  setInspectionPenalty('ok');
                  setPhase('inspecting');
                } else {
                  setPhase('ready');
                }
              } else if (phase === 'inspecting') {
                setPhase('ready');
              }
            }}
            onMouseUp={() => {
              if (phase === 'ready') startRace();
            }}
            className={`flex-1 min-h-[235px] rounded-2xl border-2 p-6 flex flex-col items-center justify-center text-center select-none transition-all cursor-pointer ${
              phase === 'ready'
                ? 'bg-emerald-500/15 border-emerald-400 text-emerald-300'
                : phase === 'inspecting'
                ? inspectionSec >= 12
                  ? 'bg-rose-500/12 border-rose-400 text-rose-200'
                  : 'bg-amber-500/10 border-amber-400/80 text-amber-200'
                : phase === 'racing'
                ? 'bg-cyan-500/12 border-cyan-400 text-cyan-200'
                : phase === 'finished'
                ? lastRoundUserWon
                  ? 'bg-emerald-500/12 border-emerald-400/70 text-emerald-200'
                  : 'bg-rose-500/10 border-rose-500/50 text-rose-200'
                : 'bg-[#090d14] border-slate-800 hover:border-slate-700 text-slate-100'
            }`}
          >
            {phase === 'finished' && lastRound && (
              <div className="mb-2 flex items-center gap-2 text-sm font-extrabold">
                {lastRoundUserWon ? (
                  <>
                    <Trophy className="w-5 h-5 text-amber-400" />
                    <span className="text-emerald-300">
                      THẮNG LƯỢT #{lastRound.roundNum}! (Nhanh hơn{' '}
                      {formatDurationMs(
                        lastRound.aiTimeMs - getEffectiveMs(lastRound.userRawMs, lastRound.userPenalty)
                      )}
                      )
                    </span>
                  </>
                ) : (
                  <>
                    <Crown className="w-5 h-5 text-rose-400" />
                    <span className="text-rose-300">
                      AI THẮNG LƯỢT #{lastRound.roundNum}!
                      {lastRound.userPenalty === 'dnf'
                        ? ' (DNF)'
                        : ` (Nhanh hơn ${formatDurationMs(
                            getEffectiveMs(lastRound.userRawMs, lastRound.userPenalty) - lastRound.aiTimeMs
                          )})`}
                    </span>
                  </>
                )}
              </div>
            )}

            <div className="font-mono text-6xl font-black tracking-tight">
              {phase === 'inspecting'
                ? `${Math.max(0, 15 - inspectionSec)}s`
                : phase === 'finished' && lastRound
                ? formatWcaTime(lastRound.userRawMs, lastRound.userPenalty)
                : formatDurationMs(userElapsedMs)}
            </div>

            <p className="text-xs sm:text-sm mt-3 opacity-85 max-w-sm">
              {phase === 'racing'
                ? 'ĐANG ĐUA! Giải xong bấm PHÍM BẤT KỲ hoặc click vào đây để dừng!'
                : phase === 'ready'
                ? 'SẴN SÀNG! Thả phím SPACE (hoặc nhả chuột) — cả Bạn và AI cùng xuất phát!'
                : phase === 'inspecting'
                ? 'Đang quan sát Cross/X-Cross... Nhấn giữ SPACE đến khi đèn XANH rồi thả để bắt đầu giải!'
                : phase === 'finished'
                ? matchOver
                  ? 'Trận đấu đã kết thúc — xem bảng tổng kết phía trên hoặc bấm Tái đấu!'
                  : 'Nhấn SPACE hoặc nút bên dưới để sang lượt tiếp theo!'
                : useInspection
                ? 'Bấm SPACE (hoặc click vào đây) để bắt đầu 15s Inspection chuẩn WCA'
                : 'Giữ SPACE (hoặc nhấn giữ vào đây) đến khi đèn XANH rồi thả để đua với AI'}
            </p>
          </div>

          {/* Post-Round WCA Penalty Controls (+2s / DNF) & Actions */}
          {phase === 'finished' && lastRound && (
            <div className="space-y-2.5">
              {/* Official WCA Judge Penalty Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0b0e14] border border-slate-800 rounded-xl px-3 py-2 text-xs">
                <span className="text-slate-400 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
                  Chấm luật WCA lượt #{lastRound.roundNum}:
                </span>
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      ['ok', 'Hợp lệ (OK)'],
                      ['+2', 'Phạt +2s'],
                      ['dnf', 'DNF'],
                    ] as const
                  ).map(([p, lbl]) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setLastRoundPenalty(p)}
                      className={`px-2.5 py-1 rounded-lg font-bold border cursor-pointer ${
                        lastRound.userPenalty === p
                          ? p === 'ok'
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : p === '+2'
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                            : 'bg-rose-500/20 border-rose-400 text-rose-200'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-[#0b0e14] border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 italic">
                {opponent.avatarEmoji} <strong>{opponent.name}:</strong> &ldquo;
                {lastRoundUserWon ? opponent.tauntLose : opponent.tauntWin}&rdquo;
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => prepareNewRound(opponent, matchOver)}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs cursor-pointer"
                >
                  <Zap className="w-4 h-4" />
                  {matchOver ? `Đấu lại trận ${format.toUpperCase()} mới` : `Lượt #${rounds.length + 1} (Space)`}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onInspectSolveInAnalyzer(
                      scrambledWcaCube.clone(),
                      `Đấu AI (${opponent.name} · ${formatDurationMs(lastRound.aiTimeMs)})`
                    )
                  }
                  className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 font-bold text-xs cursor-pointer"
                >
                  <Cpu className="w-4 h-4" />
                  Nghiệm lời giải 3D của AI
                </button>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT: LIVE 3D AI OPPONENT ARENA */}
        <div className="lg:col-span-6 bg-[#111622] border border-slate-800/90 rounded-2xl p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-lg">
                {opponent.avatarEmoji}
              </div>
              <div>
                <div className="text-sm font-extrabold text-white">{opponent.name}</div>
                <div className="text-[11px] text-slate-400">{currentAIStage}</div>
              </div>
            </div>

            <div className="text-right">
              <div
                className={`font-mono text-2xl font-black ${
                  aiFinishedLive ? 'text-amber-300' : 'text-rose-300'
                }`}
              >
                {formatDurationMs(aiElapsedMs)}
              </div>
              <div className="text-[10px] font-mono text-slate-400">
                {phase === 'finished' || aiFinishedLive
                  ? `${plannedAI.solveResult.totalHTM} HTM · ${plannedAI.effectiveTps} TPS`
                  : `${aiProgressPct}% tiến độ`}
              </div>
            </div>
          </div>

          <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-100 ${
                aiFinishedLive
                  ? 'bg-gradient-to-r from-amber-400 to-emerald-400'
                  : 'bg-gradient-to-r from-rose-500 to-amber-400'
              }`}
              style={{ width: `${aiFinishedLive ? 100 : aiProgressPct}%` }}
            />
          </div>

          <div className="relative rounded-xl bg-[#080b11] border border-slate-800 overflow-hidden">
            <Cube3D
              stickers={aiStickers}
              activeMove={aiAnim}
              animationDurationMs={Math.max(55, Math.min(200, Math.floor(750 / opponent.tpsMax)))}
              height={250}
            />
            {aiFinishedLive && phase === 'racing' && (
              <div className="absolute inset-x-3 bottom-3 bg-amber-500/20 backdrop-blur-md border border-amber-400/60 rounded-xl px-3 py-2 text-center text-xs font-extrabold text-amber-200 flex items-center justify-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                {opponent.name} đã giải xong ở {formatDurationMs(plannedAI.totalTimeMs)}! Cố lên!
              </div>
            )}
          </div>

          {phase === 'finished' ? (
            <div className="bg-[#0b0e14] border border-slate-800 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-amber-300 flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5" />
                  Cách {opponent.name} vừa giải ({plannedAI.solveResult.totalHTM} HTM):
                </span>
                <span className="font-mono text-cyan-300">{plannedAI.effectiveTps} TPS</span>
              </div>
              <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                {plannedAI.solveResult.steps.map((s) => (
                  <div key={s.id} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-400 shrink-0">
                      <strong className="text-cyan-300">{s.stage}</strong>
                      {s.trickBadge ? ` (${s.trickBadge})` : ''}:
                    </span>
                    <span className="font-mono text-slate-200 truncate">{s.moves}</span>
                  </div>
                ))}
              </div>
              <div className="pt-1 border-t border-slate-800/80">
                <TriggerDisplay alg={plannedAI.solveResult.fullAlg} compact copyable />
              </div>
            </div>
          ) : (
            <div className="bg-[#0b0e14] border border-slate-800 rounded-xl p-3 text-xs text-slate-400 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                Lời giải thật của AI (từng bước &amp; trick) sẽ mở khóa ngay khi bạn dừng đồng hồ!
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
