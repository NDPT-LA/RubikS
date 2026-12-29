import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  Check,
  Copy,
  Play,
  RotateCcw,
  Search,
  Shuffle,
  Sparkles,
  Target,
} from 'lucide-react';
import { CubeState, getAlgOrder, invertAlg, parseAlg, simplifyAlg } from '../cube/cubeState';
import { getFingertrickSummary } from '../cube/triggers';
import { ALG_COUNTS, getAllUnifiedAlgs } from '../data/algDb';
import type { AlgCategory, UnifiedAlgItem } from '../data/algDb';
import type { MasteryLevel } from '../store/progressStore';
import { Cube3D } from './Cube3D';
import { F2LDiagramSVG, LLDiagramSVG } from './CaseDiagrams';
import { TriggerDisplay } from './TriggerDisplay';

interface AlgLibraryProps {
  initialCaseId?: string | null;
  mastery: Record<string, MasteryLevel>;
  bookmarks: string[];
  notes: Record<string, string>;
  onSetMastery: (caseId: string, level: MasteryLevel) => void;
  onToggleBookmark: (caseId: string) => void;
  onSetNote: (caseId: string, note: string) => void;
  onTrainSingle: (caseId: string) => void;
  onTrainCategory: (caseIds: string[], title: string) => void;
}

const CATEGORIES: Array<{ id: AlgCategory; label: string; desc: string }> = [
  { id: 'F2L', label: 'F2L', desc: '41 case chuẩn + tricks' },
  { id: 'OLL', label: 'OLL', desc: '57 case đầy đủ' },
  { id: 'PLL', label: 'PLL', desc: '21 case đầy đủ' },
  { id: 'ZBLS', label: 'ZBLS', desc: '302 case EO slot cuối' },
  { id: 'ZBLL', label: 'ZBLL', desc: '472 case 1-Look LL' },
  { id: 'COLL', label: 'COLL', desc: '40 case góc LL' },
  { id: 'WV', label: 'WV', desc: '27 case Skip OLL' },
  { id: 'VHLS', label: 'VHLS', desc: '32 case EO thực chiến' },
];

const MASTERY_BADGE: Record<MasteryLevel, { label: string; cls: string }> = {
  unlearned: { label: 'Chưa học', cls: 'bg-slate-800 text-slate-400 border-slate-700' },
  learning: { label: 'Đang tập', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
  mastered: { label: 'Thành thạo', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' },
};

const AUF_CHOICES = ['', 'U', "U'", 'U2'] as const;

export const AlgLibrary: React.FC<AlgLibraryProps> = ({
  initialCaseId = null,
  mastery,
  bookmarks,
  notes,
  onSetMastery,
  onToggleBookmark,
  onSetNote,
  onTrainSingle,
  onTrainCategory,
}) => {
  const allAlgs = useMemo(() => getAllUnifiedAlgs(), []);
  const [category, setCategory] = useState<AlgCategory>('F2L');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [onlyBookmarked, setOnlyBookmarked] = useState(false);
  const [selectedId, setSelectedId] = useState<string>('F2L-1');

  // Interactive Inspector 3D animation state
  const [selectedAlgVariant, setSelectedAlgVariant] = useState<string>('');
  const [randomAuf, setRandomAuf] = useState<string>('');
  const [previewStickers, setPreviewStickers] = useState(() => CubeState.solvedCFOP().stickers);
  const [animMove, setAnimMove] = useState<{ move: string; nonce: number } | null>(null);
  const [isAnimating, setIsAnimating] = useState(false);
  const [copiedSetup, setCopiedSetup] = useState(false);

  // Sync if user jumped here from a SolveAnalyzer step!
  useEffect(() => {
    if (!initialCaseId) return;
    const found = allAlgs.find((a) => a.id === initialCaseId);
    if (found) {
      setCategory(found.category);
      setGroupFilter('ALL');
      setSearch('');
      setOnlyBookmarked(false);
      setSelectedId(found.id);
    }
  }, [initialCaseId, allAlgs]);

  const catItems = useMemo(() => allAlgs.filter((a) => a.category === category), [allAlgs, category]);
  const groups = useMemo(() => {
    const set = new Set<string>();
    for (const item of catItems) set.add(item.group);
    return Array.from(set);
  }, [catItems]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catItems.filter((item) => {
      if (onlyBookmarked && !bookmarks.includes(item.id)) return false;
      if (groupFilter !== 'ALL' && item.group !== groupFilter) return false;
      if (q) {
        return (
          item.name.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q) ||
          item.group.toLowerCase().includes(q) ||
          item.alg.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [catItems, onlyBookmarked, bookmarks, groupFilter, search]);

  const selectedItem: UnifiedAlgItem = useMemo(() => {
    return (
      allAlgs.find((a) => a.id === selectedId) ??
      filteredItems[0] ??
      catItems[0]
    );
  }, [allAlgs, selectedId, filteredItems, catItems]);

  // Reset variant & preview when selected item changes
  useEffect(() => {
    if (!selectedItem) return;
    setSelectedAlgVariant(selectedItem.alg);
    setRandomAuf('');
    setIsAnimating(false);
    setAnimMove(null);
    const setupState = CubeState.solvedCFOP().applyAlg(selectedItem.setup);
    setPreviewStickers(setupState.stickers);
  }, [selectedItem]);

  const effectiveSetup = useMemo(() => {
    if (!selectedItem) return '';
    const baseSetup = simplifyAlg(invertAlg(selectedAlgVariant || selectedItem.alg));
    return simplifyAlg(`${baseSetup} ${randomAuf}`);
  }, [selectedItem, selectedAlgVariant, randomAuf]);

  const effectiveSolveAlg = useMemo(() => {
    if (!selectedItem) return '';
    const preAuf = randomAuf ? invertAlg(randomAuf) : '';
    return simplifyAlg(`${preAuf} ${selectedAlgVariant || selectedItem.alg}`);
  }, [selectedItem, selectedAlgVariant, randomAuf]);

  const cycleOrder = useMemo(
    () => (selectedAlgVariant ? getAlgOrder(selectedAlgVariant) : 0),
    [selectedAlgVariant]
  );

  const fingerTips = useMemo(
    () => (selectedAlgVariant ? getFingertrickSummary(selectedAlgVariant) : []),
    [selectedAlgVariant]
  );

  // Animate executing the solution algorithm on the 3D cube!
  const playSolution3D = () => {
    if (!selectedItem || isAnimating) return;
    const start = CubeState.solvedCFOP().applyAlg(effectiveSetup);
    setPreviewStickers(start.stickers);
    const moves = parseAlg(effectiveSolveAlg);
    if (moves.length === 0) return;

    setIsAnimating(true);
    let idx = 0;
    const cur = start.clone();

    const tick = () => {
      if (idx >= moves.length) {
        setIsAnimating(false);
        return;
      }
      const m = moves[idx];
      cur.applyMove(m.base, m.amount);
      setPreviewStickers(cur.stickers.slice());
      setAnimMove({ move: m.raw, nonce: Date.now() + idx });
      idx++;
      window.setTimeout(tick, 340);
    };
    window.setTimeout(tick, 180);
  };

  const resetToSetup = () => {
    setIsAnimating(false);
    setAnimMove(null);
    setPreviewStickers(CubeState.solvedCFOP().applyAlg(effectiveSetup).stickers);
  };

  const randomizeAuf = () => {
    const next = AUF_CHOICES[Math.floor(Math.random() * AUF_CHOICES.length)];
    setRandomAuf(next);
    const st = CubeState.solvedCFOP().applyAlg(
      simplifyAlg(`${invertAlg(selectedAlgVariant || selectedItem.alg)} ${next}`)
    );
    setPreviewStickers(st.stickers);
  };

  const renderDiagram = (item: UnifiedAlgItem, size = 68) => {
    if (item.category === 'OLL') return <LLDiagramSVG setup={item.setup} mode="oll" size={size} />;
    if (item.category === 'PLL') return <LLDiagramSVG setup={item.setup} mode="pll" size={size} />;
    if (item.category === 'ZBLL') return <LLDiagramSVG setup={item.setup} mode="zbll" size={size} />;
    if (item.category === 'COLL') return <LLDiagramSVG setup={item.setup} mode="coll" size={size} />;
    return (
      <F2LDiagramSVG
        setup={item.setup}
        size={size}
        highlightEO={item.category === 'ZBLS' || item.category === 'VHLS'}
      />
    );
  };

  const masteredInCat = catItems.filter((i) => mastery[i.id] === 'mastered').length;

  return (
    <div className="space-y-5">
      {/* Category Selector Pills */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        {CATEGORIES.map((c) => {
          const active = category === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setCategory(c.id);
                setGroupFilter('ALL');
                setSearch('');
              }}
              className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                active
                  ? 'bg-cyan-500/15 border-cyan-400 ring-1 ring-cyan-400/35'
                  : 'bg-[#111622] border-slate-800/90 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className={`text-sm font-extrabold ${active ? 'text-cyan-200' : 'text-slate-100'}`}>
                  {c.label}
                </span>
                <span className="text-[11px] font-mono text-cyan-400">{ALG_COUNTS[c.id]}</span>
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5 truncate">{c.desc}</div>
            </button>
          );
        })}
      </div>

      {/* Main Split: Left Filter + Grid | Right Setup & 3D Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left List */}
        <div className="lg:col-span-7 space-y-3">
          {/* Search & Filter Bar */}
          <div className="bg-[#111622] border border-slate-800/90 rounded-2xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={`Tìm trong ${ALG_COUNTS[category]} case ${category} (tên, nhóm, công thức)...`}
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#0b0e14] border border-slate-800 focus:border-cyan-400 focus:outline-none text-xs text-slate-100"
                />
              </div>

              <button
                type="button"
                onClick={() => setOnlyBookmarked((b) => !b)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                  onlyBookmarked
                    ? 'bg-amber-500/20 border-amber-500/45 text-amber-300'
                    : 'bg-[#0b0e14] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Bookmark className="w-3.5 h-3.5" />
                Đã lưu
              </button>

              <button
                type="button"
                onClick={() =>
                  onTrainCategory(
                    filteredItems.map((x) => x.id),
                    `${category}${groupFilter !== 'ALL' ? ` · ${groupFilter}` : ''} (${filteredItems.length} case)`
                  )
                }
                disabled={filteredItems.length === 0}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 text-xs font-bold cursor-pointer"
              >
                <Target className="w-3.5 h-3.5" />
                Luyện bộ lọc này ({filteredItems.length})
              </button>
            </div>

            {/* Subgroup Chips */}
            <div className="flex flex-wrap items-center gap-1.5 max-h-24 overflow-y-auto pr-1">
              <button
                type="button"
                onClick={() => setGroupFilter('ALL')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                  groupFilter === 'ALL'
                    ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                    : 'bg-[#0b0e14] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                Tất cả ({catItems.length})
              </button>
              {groups.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGroupFilter(g)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    groupFilter === g
                      ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                      : 'bg-[#0b0e14] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-slate-800/70">
              <span>
                Hiển thị <strong className="text-slate-200">{filteredItems.length}</strong> / {catItems.length} case {category}
              </span>
              <span>
                Thành thạo: <strong className="text-emerald-300">{masteredInCat}/{catItems.length}</strong>
              </span>
            </div>
          </div>

          {/* Case Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[680px] overflow-y-auto pr-1">
            {filteredItems.slice(0, 120).map((item) => {
              const isSel = selectedItem?.id === item.id;
              const lvl = mastery[item.id] ?? 'unlearned';
              const isBm = bookmarks.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`flex items-center gap-3 p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                    isSel
                      ? 'bg-cyan-500/12 border-cyan-400 ring-1 ring-cyan-400/35'
                      : 'bg-[#111622] border-slate-800/90 hover:border-slate-700'
                  }`}
                >
                  {renderDiagram(item, 60)}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm font-bold text-slate-100 truncate">{item.name}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        {isBm && <BookmarkCheck className="w-3.5 h-3.5 text-amber-400" />}
                        <span className={`text-[10px] px-1.5 py-0.5 rounded border ${MASTERY_BADGE[lvl].cls}`}>
                          {MASTERY_BADGE[lvl].label}
                        </span>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">{item.group}</div>
                    <div className="font-mono text-[11px] text-cyan-200/90 truncate mt-1">
                      {item.alg}
                    </div>
                  </div>
                </button>
              );
            })}
            {filteredItems.length > 120 && (
              <div className="sm:col-span-2 text-center text-xs text-slate-400 py-2">
                Đang hiện 120/{filteredItems.length} kết quả — hãy chọn nhóm con hoặc nhập từ khóa để thu hẹp.
              </div>
            )}
          </div>
        </div>

        {/* Right Sticky Case & Setup Inspector */}
        {selectedItem && (
          <div className="lg:col-span-5 lg:sticky lg:top-20 bg-[#111622] border border-slate-800/90 rounded-2xl p-4 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/35">
                    {selectedItem.category}
                  </span>
                  <h3 className="text-lg font-extrabold text-white">{selectedItem.name}</h3>
                  {selectedItem.isTwoLook && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/35">
                      2-Look
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400 mt-0.5">{selectedItem.group}</p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onToggleBookmark(selectedItem.id)}
                  className={`p-2 rounded-xl border cursor-pointer ${
                    bookmarks.includes(selectedItem.id)
                      ? 'bg-amber-500/20 border-amber-500/45 text-amber-300'
                      : 'bg-[#0b0e14] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {bookmarks.includes(selectedItem.id) ? (
                    <BookmarkCheck className="w-4 h-4" />
                  ) : (
                    <Bookmark className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onTrainSingle(selectedItem.id)}
                  className="flex items-center gap-1 px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  <Target className="w-3.5 h-3.5" />
                  Luyện Timer
                </button>
              </div>
            </div>

            {/* 3D + 2D Visual Preview */}
            <div className="grid grid-cols-12 gap-2.5 items-center">
              <div className="col-span-8 rounded-xl bg-[#080b11] border border-slate-800 overflow-hidden">
                <Cube3D stickers={previewStickers} activeMove={animMove} height={210} />
              </div>
              <div className="col-span-4 flex flex-col items-center gap-2">
                {renderDiagram(selectedItem, 96)}
                <button
                  type="button"
                  onClick={playSolution3D}
                  disabled={isAnimating}
                  className="w-full flex items-center justify-center gap-1 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/35 text-xs font-bold cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Chạy 3D
                </button>
                <button
                  type="button"
                  onClick={resetToSetup}
                  className="w-full flex items-center justify-center gap-1 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Về Setup
                </button>
              </div>
            </div>

            {/* SETUP BOX — How to set up this exact case from a solved cube! */}
            <div className="bg-emerald-500/8 border border-emerald-500/30 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  Cách Setup từ cục đã giải (Vàng trên U, Xanh lá trước F):
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={randomizeAuf}
                    title="Thêm ngẫu nhiên góc U (AUF) để tập nhận diện mọi góc"
                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-[11px] font-semibold cursor-pointer"
                  >
                    <Shuffle className="w-3 h-3" />
                    +AUF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(effectiveSetup);
                      setCopiedSetup(true);
                      setTimeout(() => setCopiedSetup(false), 1400);
                    }}
                    className="p-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 cursor-pointer"
                  >
                    {copiedSetup ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <div className="font-mono text-sm font-bold text-emerald-100 bg-[#090d14] rounded-lg px-3 py-2 border border-emerald-500/20">
                {effectiveSetup}
              </div>
              {cycleOrder > 0 && cycleOrder <= 12 && (
                <div className="text-[11px] text-emerald-200/80">
                  🔁 <strong>Mẹo Drill nhanh:</strong> Lặp công thức giải đúng <strong>{cycleOrder} lần</strong> từ cục đã giải, Rubik sẽ tự quay về đã giải (không cần setup riêng)!
                </div>
              )}
            </div>

            {/* Solution & Trigger Breakdown */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-200">Công thức giải & Phân tích Trigger:</span>
                <span className="font-mono text-slate-400">{selectedItem.htm} HTM</span>
              </div>
              <TriggerDisplay alg={effectiveSolveAlg} showLabels copyable />
              {fingerTips.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {fingerTips.map((t, i) => (
                    <span
                      key={i}
                      className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800/90 text-slate-300 border border-slate-700/70"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              )}
              {selectedItem.note && (
                <p className="text-xs text-slate-300 bg-[#0b0e14] border border-slate-800 rounded-xl p-2.5 leading-relaxed">
                  💡 {selectedItem.note}
                </p>
              )}
            </div>

            {/* Alternative Pro Variants */}
            {selectedItem.alts.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-400">
                  Biến thể công thức khác (bấm để đổi & chạy thử 3D):
                </div>
                <div className="space-y-1.5">
                  {[selectedItem.alg, ...selectedItem.alts].map((alt, i) => {
                    const active = selectedAlgVariant === alt;
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          setSelectedAlgVariant(alt);
                          setRandomAuf('');
                          setPreviewStickers(CubeState.solvedCFOP().applyAlg(invertAlg(alt)).stickers);
                        }}
                        className={`w-full text-left px-3 py-2 rounded-xl border font-mono text-xs transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          active
                            ? 'bg-cyan-500/15 border-cyan-400/60 text-cyan-100'
                            : 'bg-[#0b0e14] border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <span className="truncate">{alt}</span>
                        <span className="text-[10px] font-sans text-slate-400 shrink-0">
                          {i === 0 ? 'Chính' : `Alt #${i}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Mastery & Personal Note */}
            <div className="pt-2 border-t border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-400">Mức độ thành thạo:</span>
                <div className="flex gap-1.5">
                  {(['unlearned', 'learning', 'mastered'] as MasteryLevel[]).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => onSetMastery(selectedItem.id, lvl)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                        (mastery[selectedItem.id] ?? 'unlearned') === lvl
                          ? MASTERY_BADGE[lvl].cls + ' ring-1 ring-current/40'
                          : 'bg-[#0b0e14] border-slate-800 text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      {MASTERY_BADGE[lvl].label}
                    </button>
                  ))}
                </div>
              </div>

              <input
                type="text"
                value={notes[selectedItem.id] ?? ''}
                onChange={(e) => onSetNote(selectedItem.id, e.target.value)}
                placeholder="Ghi chú cá nhân (VD: mẹo nhớ fingertrick tay trái, góc nhận diện...)"
                className="w-full px-3 py-2 rounded-xl bg-[#0b0e14] border border-slate-800 focus:border-cyan-400 focus:outline-none text-xs text-slate-200"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
