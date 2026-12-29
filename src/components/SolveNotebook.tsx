import React, { useMemo } from 'react';
import {
  BarChart3,
  BookOpen,
  Clock,
  Eye,
  Flame,
  Target,
  Trash2,
  Trophy,
} from 'lucide-react';
import { ALG_COUNTS, getAllUnifiedAlgs } from '../data/algDb';
import type { AlgCategory } from '../data/algDb';
import type { ProgressState, SavedSolveRecord } from '../store/progressStore';

interface SolveNotebookProps {
  progress: ProgressState;
  onOpenSolve: (rec: SavedSolveRecord) => void;
  onDeleteSolve: (id: string) => void;
  onInspectCase: (caseId: string) => void;
  onPracticeCaseIds: (caseIds: string[], title: string) => void;
}

const CAT_LIST: AlgCategory[] = ['F2L', 'OLL', 'PLL', 'COLL', 'WV', 'VHLS', 'ZBLS', 'ZBLL'];

export const SolveNotebook: React.FC<SolveNotebookProps> = ({
  progress,
  onOpenSolve,
  onDeleteSolve,
  onInspectCase,
  onPracticeCaseIds,
}) => {
  const allAlgs = useMemo(() => getAllUnifiedAlgs(), []);
  const algById = useMemo(() => new Map(allAlgs.map((a) => [a.id, a])), [allAlgs]);

  // Aggregate mastery stats by category
  const masteryByCat = useMemo(() => {
    return CAT_LIST.map((cat) => {
      const items = allAlgs.filter((a) => a.category === cat);
      const mastered = items.filter((a) => progress.mastery[a.id] === 'mastered').length;
      const learning = items.filter((a) => progress.mastery[a.id] === 'learning').length;
      return { cat, total: items.length, mastered, learning };
    });
  }, [allAlgs, progress.mastery]);

  // Aggregate case frequency from saved real solves!
  const frequentCases = useMemo(() => {
    const counts = new Map<string, number>();
    for (const solve of progress.solves) {
      for (const cid of solve.caseIds) {
        if (!algById.has(cid)) continue;
        counts.set(cid, (counts.get(cid) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([id, count]) => ({ item: algById.get(id)!, count }));
  }, [progress.solves, algById]);

  const avgHTM =
    progress.solves.length > 0
      ? (progress.solves.reduce((s, r) => s + r.totalHTM, 0) / progress.solves.length).toFixed(1)
      : '--';
  const bestHTM =
    progress.solves.length > 0 ? Math.min(...progress.solves.map((r) => r.totalHTM)) : '--';
  const totalMastered = Object.values(progress.mastery).filter((v) => v === 'mastered').length;

  return (
    <div className="space-y-5">
      {/* Top KPI Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <BookOpen className="w-4 h-4 text-cyan-400" />
            Lần giải đã lưu
          </div>
          <div className="text-2xl font-black font-mono text-white mt-1">{progress.solves.length}</div>
        </div>
        <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <BarChart3 className="w-4 h-4 text-emerald-400" />
            HTM trung bình
          </div>
          <div className="text-2xl font-black font-mono text-emerald-300 mt-1">{avgHTM}</div>
        </div>
        <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Trophy className="w-4 h-4 text-amber-400" />
            HTM tốt nhất
          </div>
          <div className="text-2xl font-black font-mono text-amber-300 mt-1">{bestHTM}</div>
        </div>
        <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Flame className="w-4 h-4 text-rose-400" />
            Công thức đã thuộc
          </div>
          <div className="text-2xl font-black font-mono text-cyan-300 mt-1">
            {totalMastered} <span className="text-xs font-normal text-slate-500">/ {ALG_COUNTS.TOTAL}</span>
          </div>
        </div>
      </div>

      {/* Mastery Bars across all 8 sets */}
      <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-3">
        <h3 className="text-sm font-bold text-slate-100">Tiến độ học công thức toàn diện</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {masteryByCat.map((m) => {
            const pctM = Math.round((m.mastered / m.total) * 100);
            const pctL = Math.round((m.learning / m.total) * 100);
            return (
              <div key={m.cat} className="bg-[#0b0e14] border border-slate-800 rounded-xl p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-extrabold text-slate-100">{m.cat}</span>
                  <span className="font-mono text-slate-400">
                    <span className="text-emerald-300 font-bold">{m.mastered}</span>/{m.total}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden flex">
                  <div className="bg-emerald-400 h-full" style={{ width: `${pctM}%` }} />
                  <div className="bg-amber-400/80 h-full" style={{ width: `${pctL}%` }} />
                </div>
                <div className="text-[10px] text-slate-500">
                  {m.learning > 0 ? `Đang tập: ${m.learning} case` : 'Chọn case trong Thư viện để đánh dấu'}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Frequent Cases Encountered in Real Solves */}
        <div className="lg:col-span-5 bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-100">Case hay gặp trong các lần giải thực tế</h3>
            {frequentCases.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onPracticeCaseIds(
                    frequentCases.map((f) => f.item.id),
                    'Top case hay gặp nhất của tôi'
                  )
                }
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 text-xs font-bold cursor-pointer"
              >
                <Target className="w-3.5 h-3.5" />
                Luyện top này
              </button>
            )}
          </div>

          {frequentCases.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Khi bạn bấm <strong>"Lưu vào Nhật ký"</strong> ở trang Phân tích lời giải, hệ thống sẽ tự thống kê những case F2L/OLL/PLL/ZBLL bạn hay gặp nhất để ưu tiên luyện!
            </p>
          ) : (
            <div className="space-y-1.5">
              {frequentCases.map(({ item, count }) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between bg-[#0b0e14] border border-slate-800 rounded-xl px-3 py-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => onInspectCase(item.id)}
                    className="flex items-center gap-2 text-left hover:text-cyan-300 cursor-pointer"
                  >
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300 font-bold text-[10px]">
                      {item.category}
                    </span>
                    <span className="font-semibold text-slate-200">{item.name}</span>
                  </button>
                  <span className="font-mono text-amber-300 font-bold">×{count} lần</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Saved Solves History */}
        <div className="lg:col-span-7 bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-3">
          <h3 className="text-sm font-bold text-slate-100">Lịch sử giải thực tế đã lưu</h3>

          {progress.solves.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Chưa có lần giải nào được lưu. Hãy quét camera hoặc tạo scramble ở tab đầu tiên rồi bấm Lưu vào Nhật ký!
            </p>
          ) : (
            <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
              {progress.solves.map((rec) => (
                <div
                  key={rec.id}
                  className="bg-[#0b0e14] border border-slate-800 rounded-xl p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-slate-100">{rec.sourceLabel}</div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                        <Clock className="w-3 h-3" />
                        <span>{new Date(rec.timestamp).toLocaleString('vi-VN')}</span>
                        <span>·</span>
                        <span className="text-cyan-300 font-semibold">{rec.method.toUpperCase()}</span>
                        <span>·</span>
                        <span className="font-mono text-emerald-300 font-bold">{rec.totalHTM} HTM</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenSolve(rec)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 text-xs font-semibold cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Mở 3D
                      </button>
                      {rec.caseIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onPracticeCaseIds(rec.caseIds, rec.sourceLabel)}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-xs font-semibold cursor-pointer"
                        >
                          <Target className="w-3.5 h-3.5" />
                          Luyện
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteSolve(rec.id)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {rec.tricksUsed.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {rec.tricksUsed.map((t, i) => (
                        <span
                          key={i}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-300 border border-amber-500/25"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
