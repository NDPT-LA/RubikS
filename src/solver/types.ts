import type { ColorCode } from '../cube/types';

export type SolveMethod = 'cfop_2look' | 'cfop_full' | 'cfop_tricks' | 'cfop_coll' | 'zbls_zbll';
export type CrossColorMode = 'white' | 'yellow' | 'dual' | 'cn';

export interface SolverOptions {
  method: SolveMethod;
  crossMode: CrossColorMode;
  allowXCross: boolean;
  preferBackSlots: boolean;
}

export interface AlternativeAlg {
  label: string;
  alg: string;
  htm: number;
  rotations: number;
  note: string;
}

export interface SolveStep {
  id: string;
  stage: 'Inspection' | 'Cross' | 'X-Cross' | 'F2L' | 'ZBLS' | 'WV' | 'OLL' | 'COLL' | 'PLL' | 'ZBLL' | 'AUF';
  title: string;
  caseId?: string;
  caseName?: string;
  slot?: 'FR' | 'FL' | 'BR' | 'BL';
  moves: string;
  htm: number;
  rotations: number;
  trickBadge?: string;
  explanation: string;
  alternatives: AlternativeAlg[];
  setupForPractice?: string; // Clean setup from solved cube to drill this exact case!
  stateBefore: ColorCode[];
  stateAfter: ColorCode[];
}

export interface CrossColorOption {
  color: ColorCode;
  colorNameVi: string;
  moves: string;
  htm: number;
  isXCross: boolean;
  xcrossSlot?: 'FR' | 'FL' | 'BR' | 'BL';
}

export interface FullSolveResult {
  method: SolveMethod;
  crossColor: ColorCode;
  inspectionRotation: string;
  steps: SolveStep[];
  fullAlg: string;
  totalHTM: number;
  totalSTM: number;
  totalRotations: number;
  verifiedSolved: boolean;
  solveTimeMs: number;
  crossComparison: CrossColorOption[];
  tricksUsed: string[];
  insights: string[];
  initialStickers: ColorCode[];
}
