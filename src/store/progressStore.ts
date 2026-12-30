import type { ColorCode } from '../cube/types';
import { DEFAULT_HAND_DIMENSIONS } from '../data/handModel';
import type { HandDimensionsMm } from '../data/handModel';
import type { SolveMethod } from '../solver/types';

export type MasteryLevel = 'unlearned' | 'learning' | 'mastered';

export interface SavedSolveRecord {
  id: string;
  timestamp: number;
  sourceLabel: string;
  method: SolveMethod;
  totalHTM: number;
  totalRotations: number;
  fullAlg: string;
  initialStickers: ColorCode[];
  caseIds: string[];
  tricksUsed: string[];
}

export interface CasePracticeStats {
  attempts: number;
  timesMs: number[]; // latest 20 times
  bestMs: number;
}

export interface BattleOpponentRecord {
  wins: number;
  losses: number;
  bestWinMs?: number;
}

export interface DrillBestRecord {
  bestTps: number;
  bestMs: number;
  attempts: number;
}

export interface ProgressState {
  mastery: Record<string, MasteryLevel>;
  bookmarks: string[];
  notes: Record<string, string>;
  caseStats: Record<string, CasePracticeStats>;
  solves: SavedSolveRecord[];
  battleStats: Record<string, BattleOpponentRecord>;
  fingertrickMastery: Record<string, MasteryLevel>;
  drillStats: Record<string, DrillBestRecord>;
  handDimensions: HandDimensionsMm;
}

const STORAGE_KEY = 'rubiks_cfop_studio_progress_v1';

const DEFAULT_STATE: ProgressState = {
  mastery: {},
  bookmarks: [],
  notes: {},
  caseStats: {},
  solves: [],
  battleStats: {},
  fingertrickMastery: {},
  drillStats: {},
  handDimensions: { ...DEFAULT_HAND_DIMENSIONS },
};

export function loadProgress(): ProgressState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw) as Partial<ProgressState>;
    return {
      mastery: parsed.mastery ?? {},
      bookmarks: parsed.bookmarks ?? [],
      notes: parsed.notes ?? {},
      caseStats: parsed.caseStats ?? {},
      solves: parsed.solves ?? [],
      battleStats: parsed.battleStats ?? {},
      fingertrickMastery: parsed.fingertrickMastery ?? {},
      drillStats: parsed.drillStats ?? {},
      handDimensions: parsed.handDimensions
        ? { ...DEFAULT_HAND_DIMENSIONS, ...parsed.handDimensions }
        : { ...DEFAULT_HAND_DIMENSIONS },
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function saveProgress(state: ProgressState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0.00s';
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(2)}s`;
  const m = Math.floor(sec / 60);
  const rem = (sec - m * 60).toFixed(2).padStart(5, '0');
  return `${m}:${rem}`;
}

export function computeTrimmedAvg(times: number[], n: number): number | null {
  if (times.length < n) return null;
  const slice = times.slice(-n).sort((a, b) => a - b);
  const trimmed = slice.slice(1, -1);
  return trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
}
