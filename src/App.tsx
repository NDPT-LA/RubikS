import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Box,
  Camera,
  Cpu,
  Dumbbell,
  NotebookPen,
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

type AppTab = 'scan' | 'solve' | 'library' | 'trainer' | 'notebook';

const NAV_ITEMS: Array<{ id: AppTab; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'scan', label: 'Quét Cam / Nhập', shortLabel: 'Quét Cam', icon: <Camera className="w-4 h-4" /> },
  { id: 'solve', label: 'Giải CFOP & Tricks', shortLabel: 'Giải CFOP', icon: <Cpu className="w-4 h-4" /> },
  { id: 'library', label: `Thư viện (${ALG_COUNTS.TOTAL})`, shortLabel: 'Thư viện', icon: <BookOpen className="w-4 h-4" /> },
  { id: 'trainer', label: 'Luyện tập & Setup', shortLabel: 'Luyện tập', icon: <Dumbbell className="w-4 h-4" /> },
  { id: 'notebook', label: 'Nhật ký giải', shortLabel: 'Nhật ký', icon: <NotebookPen className="w-4 h-4" /> },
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
    setInspectCaseId(caseId);
    setTab('library');
  };

  const handlePracticeCases = (caseIds: string[], title: string) => {
    setCustomTrainPool({ title, caseIds });
    setTab('trainer');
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
          <nav className="flex items-center gap-1 overflow-x-auto">
            {NAV_ITEMS.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                    active
                      ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 border border-transparent'
                  }`}
                >
                  {item.icon}
                  <span className="hidden md:inline">{item.label}</span>
                  <span className="md:hidden">{item.shortLabel}</span>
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
