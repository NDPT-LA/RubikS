import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Box,
  Camera,
  Cpu,
  Dumbbell,
  Hand,
  NotebookPen,
  Star,
  Swords,
} from 'lucide-react';
import { CubeState, generateScramble } from './cube/cubeState';
import { ALG_COUNTS } from './data/algDb';
import type { FullSolveResult } from './solver/types';
import { loadProgress, saveProgress } from './store/progressStore';
import type { MasteryLevel, ProgressState, SavedSolveRecord } from './store/progressStore';
import { CameraScanner } from './components/CameraScanner';
import { SolveAnalyzer } from './components/SolveAnalyzer';
import { AlgLibrary } from './components/AlgLibrary';
import { TrainerStudio } from './components/TrainerStudio';
import { SolveNotebook } from './components/SolveNotebook';
import { ProStarsStudio } from './components/ProStarsStudio';
import { AIBattleArena } from './components/AIBattleArena';
import { FingertrickStudio } from './components/FingertrickStudio';
import { PRO_SIGNATURE_ALGS } from './data/proStars';
import type { HandDimensionsMm } from './data/handModel';
import type { AIDifficultyId } from './solver/aiOpponents';

type AppTab = 'scan' | 'solve' | 'library' | 'trainer' | 'fingertricks' | 'pro' | 'battle' | 'notebook';

const NAV_ITEMS: Array<{ id: AppTab; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'scan', label: 'Quét Cam', shortLabel: 'Cam', icon: <Camera className="w-3.5 h-3.5" /> },
  { id: 'solve', label: 'Giải CFOP', shortLabel: 'CFOP', icon: <Cpu className="w-3.5 h-3.5" /> },
  { id: 'library', label: `Thư viện (${ALG_COUNTS.TOTAL})`, shortLabel: 'Thư viện', icon: <BookOpen className="w-3.5 h-3.5" /> },
  { id: 'trainer', label: 'Luyện tập', shortLabel: 'Luyện', icon: <Dumbbell className="w-3.5 h-3.5" /> },
  { id: 'fingertricks', label: 'Fingertrick', shortLabel: 'Ngón', icon: <Hand className="w-3.5 h-3.5" /> },
  { id: 'pro', label: 'Sao & Tricks', shortLabel: 'Sao', icon: <Star className="w-3.5 h-3.5" /> },
  { id: 'battle', label: 'Đấu AI', shortLabel: 'Đấu AI', icon: <Swords className="w-3.5 h-3.5" /> },
  { id: 'notebook', label: 'Nhật ký', shortLabel: 'Nhật ký', icon: <NotebookPen className="w-3.5 h-3.5" /> },
];

export default function App() {
  const [tab, setTab] = useState<AppTab>('scan');
  const [progress, setProgress] = useState<ProgressState>(() => loadProgress());

  // Active cube in the CFOP Solve Analyzer (initialized with a real scrambled cube so tab "Giải CFOP" works immediately!)
  const [activeCube, setActiveCube] = useState<CubeState>(() => {
    const sc = "R U2 B' D2 F R2 D2 B2 L2 F' R2 U' L' D2 U' F' D R' U2 F";
    return CubeState.solvedWCA().applyAlg(sc).applyAlg('z2');
  });
  const [activeSource, setActiveSource] = useState<string>('Scramble mẫu WCA');

  // Deep-link states between tabs
  const [inspectCaseId, setInspectCaseId] = useState<string | null>(null);
  const [customTrainPool, setCustomTrainPool] = useState<{ title: string; caseIds: string[] } | null>(null);

  useEffect(() => {
    saveProgress(progress);
  }, [progress]);

  const handleToggleBookmark = (caseId: string) => {
    setProgress((prev) => {
      const exists = prev.bookmarks.includes(caseId);
      return {
        ...prev,
        bookmarks: exists
          ? prev.bookmarks.filter((id) => id !== caseId)
          : [...prev.bookmarks, caseId],
      };
    });
  };

  const handleSetMastery = (caseId: string, level: MasteryLevel) => {
    setProgress((prev) => ({
      ...prev,
      mastery: { ...prev.mastery, [caseId]: level },
    }));
  };

  const handleSetNote = (caseId: string, note: string) => {
    setProgress((prev) => ({
      ...prev,
      notes: { ...prev.notes, [caseId]: note },
    }));
  };

  const handleRecordCaseTime = (caseId: string, timeMs: number) => {
    setProgress((prev) => {
      const existing = prev.caseStats[caseId] ?? { attempts: 0, timesMs: [], bestMs: Infinity };
      const timesMs = [...existing.timesMs, timeMs].slice(-20);
      return {
        ...prev,
        caseStats: {
          ...prev.caseStats,
          [caseId]: {
            attempts: existing.attempts + 1,
            timesMs,
            bestMs: Math.min(existing.bestMs, timeMs),
          },
        },
      };
    });
  };

  const handleSaveSolve = (res: FullSolveResult, sourceLabel: string) => {
    const caseIds = res.steps
      .map((s) => s.caseId)
      .filter((id): id is string => Boolean(id) && !id!.startsWith('KEYHOLE-'));
    const rec: SavedSolveRecord = {
      id: `solve-${Date.now()}`,
      timestamp: Date.now(),
      sourceLabel,
      method: res.method,
      totalHTM: res.totalHTM,
      totalRotations: res.totalRotations,
      fullAlg: res.fullAlg,
      initialStickers: res.initialStickers,
      caseIds,
      tricksUsed: res.tricksUsed,
    };
    setProgress((prev) => ({
      ...prev,
      solves: [rec, ...prev.solves].slice(0, 100),
    }));
  };

  const handleDeleteSolve = (id: string) => {
    setProgress((prev) => ({
      ...prev,
      solves: prev.solves.filter((s) => s.id !== id),
    }));
  };

  const handleCubeReady = (cube: CubeState, sourceLabel: string) => {
    setActiveCube(cube);
    setActiveSource(sourceLabel);
    setTab('solve');
  };

  const handleInspectCase = (caseId: string) => {
    if (caseId.startsWith('pro-')) {
      setTab('pro');
      return;
    }
    setInspectCaseId(caseId);
    setTab('library');
  };

  const handlePracticeCases = (caseIds: string[], title: string) => {
    setCustomTrainPool({ title, caseIds });
    setTab('trainer');
  };

  const handleRecordBattle = (opponentId: AIDifficultyId, userWon: boolean, userTimeMs: number) => {
    setProgress((prev) => {
      const cur = prev.battleStats[opponentId] ?? { wins: 0, losses: 0 };
      const bestWinMs = userWon
        ? cur.bestWinMs
          ? Math.min(cur.bestWinMs, userTimeMs)
          : userTimeMs
        : cur.bestWinMs;
      return {
        ...prev,
        battleStats: {
          ...prev.battleStats,
          [opponentId]: {
            wins: cur.wins + (userWon ? 1 : 0),
            losses: cur.losses + (userWon ? 0 : 1),
            bestWinMs,
          },
        },
      };
    });
  };

  const handleSetFingertrickMastery = (lessonId: string, level: MasteryLevel) => {
    setProgress((prev) => ({
      ...prev,
      fingertrickMastery: { ...prev.fingertrickMastery, [lessonId]: level },
    }));
  };

  const handleRecordDrillResult = (drillId: string, tps: number, ms: number) => {
    setProgress((prev) => {
      const cur = prev.drillStats[drillId];
      const isBest = !cur || tps > cur.bestTps;
      return {
        ...prev,
        drillStats: {
          ...prev.drillStats,
          [drillId]: {
            bestTps: isBest ? tps : cur.bestTps,
            bestMs: isBest ? ms : Math.min(cur.bestMs, ms),
            attempts: (cur?.attempts ?? 0) + 1,
          },
        },
      };
    });
  };

  const handleSetHandDimensions = (dim: HandDimensionsMm) => {
    setProgress((prev) => ({
      ...prev,
      handDimensions: dim,
    }));
  };

  const handleOpenSavedSolve = (rec: SavedSolveRecord) => {
    setActiveCube(new CubeState(rec.initialStickers));
    setActiveSource(rec.sourceLabel);
    setTab('solve');
  };

  return (
    <div className="min-h-screen bg-[#0b0e14] text-slate-100 flex flex-col">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-[#0b0e14]/90 backdrop-blur-md border-b border-slate-800/90">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setTab('scan')}
            className="flex items-center gap-2.5 text-left cursor-pointer group"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-cyan-500/20 group-hover:scale-105 transition-transform">
              <Box className="w-5 h-5 text-slate-950 stroke-[2.5]" />
            </div>
            <div>
              <div className="text-sm sm:text-base font-black tracking-tight text-white leading-none">
                RubikS <span className="text-cyan-400">CFOP · ZB</span>
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5 hidden sm:block">
                Cam Scanner · {ALG_COUNTS.F2L} F2L · {ALG_COUNTS.OLL} OLL · {ALG_COUNTS.PLL} PLL · {ALG_COUNTS.ZBLS} ZBLS · {ALG_COUNTS.ZBLL} ZBLL
              </div>
            </div>
          </button>

          {/* Navigation Tabs */}
          <nav className="flex items-center gap-1 overflow-x-auto max-w-full py-1">
            {NAV_ITEMS.map((item) => {
              const active = tab === item.id;
              const isBattle = item.id === 'battle';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    active
                      ? isBattle
                        ? 'bg-rose-500/20 text-rose-200 border border-rose-500/50'
                        : 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/40'
                      : isBattle
                      ? 'text-rose-300/90 hover:text-rose-200 hover:bg-rose-500/10 border border-rose-500/20'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 border border-transparent'
                  }`}
                >
                  {item.icon}
                  <span className="hidden lg:inline">{item.label}</span>
                  <span className="lg:hidden">{item.shortLabel}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-5">
        {tab === 'scan' && <CameraScanner onCubeReady={handleCubeReady} />}

        {tab === 'solve' && (
          <SolveAnalyzer
            cube={activeCube}
            sourceLabel={activeSource}
            bookmarks={progress.bookmarks}
            onToggleBookmark={handleToggleBookmark}
            onPracticeCase={handleInspectCase}
            onPracticeSolveCases={handlePracticeCases}
            onSaveSolve={handleSaveSolve}
            onBackToScan={() => setTab('scan')}
          />
        )}

        {tab === 'library' && (
          <AlgLibrary
            initialCaseId={inspectCaseId}
            mastery={progress.mastery}
            bookmarks={progress.bookmarks}
            notes={progress.notes}
            onSetMastery={handleSetMastery}
            onToggleBookmark={handleToggleBookmark}
            onSetNote={handleSetNote}
            onTrainSingle={(caseId) => handlePracticeCases([caseId], `Luyện riêng ${caseId}`)}
            onTrainCategory={handlePracticeCases}
          />
        )}

        {tab === 'trainer' && (
          <TrainerStudio
            customPool={customTrainPool}
            bookmarks={progress.bookmarks}
            mastery={progress.mastery}
            caseStats={progress.caseStats}
            onRecordCaseTime={handleRecordCaseTime}
            onSetMastery={handleSetMastery}
            onInspectCase={handleInspectCase}
          />
        )}

        {tab === 'fingertricks' && (
          <FingertrickStudio
            fingertrickMastery={progress.fingertrickMastery}
            drillStats={progress.drillStats}
            handDimensions={progress.handDimensions}
            onSetFingertrickMastery={handleSetFingertrickMastery}
            onRecordDrillResult={handleRecordDrillResult}
            onSetHandDimensions={handleSetHandDimensions}
          />
        )}

        {tab === 'pro' && (
          <ProStarsStudio
            onCompareWRWithSolver={(wrCube, label) => handleCubeReady(wrCube, label)}
            onPracticeProAlg={(algId, title) => handlePracticeCases([algId], `⭐ ${title}`)}
            onPracticeAllProAlgs={() =>
              handlePracticeCases(
                PRO_SIGNATURE_ALGS.map((p) => p.id),
                '⭐ Toàn bộ công thức Pro (Yiheng / Xuanyi / Tymon)'
              )
            }
          />
        )}

        {tab === 'battle' && (
          <AIBattleArena
            battleStats={progress.battleStats}
            onRecordBattle={handleRecordBattle}
            onInspectSolveInAnalyzer={(wrCube, label) => handleCubeReady(wrCube, label)}
          />
        )}

        {tab === 'notebook' && (
          <SolveNotebook
            progress={progress}
            onOpenSolve={handleOpenSavedSolve}
            onDeleteSolve={handleDeleteSolve}
            onInspectCase={handleInspectCase}
            onPracticeCaseIds={handlePracticeCases}
          />
        )}
      </main>

      {/* Clean Footer */}
      <footer className="border-t border-slate-800/70 py-3.5 px-4 text-center text-[11px] text-slate-500">
        RubikS Studio · {ALG_COUNTS.TOTAL} công thức F2L / OLL / PLL / COLL / WV / VHLS / ZBLS / ZBLL đã xác thực toán học 100% ·{' '}
        <button
          type="button"
          onClick={() => {
            const sc = generateScramble(20);
            handleCubeReady(CubeState.solvedWCA().applyAlg(sc).applyAlg('z2'), `Random: ${sc.slice(0, 24)}...`);
          }}
          className="text-cyan-400 hover:underline cursor-pointer"
        >
          Giải thử nhanh 1 scramble mới
        </button>
      </footer>
    </div>
  );
}
